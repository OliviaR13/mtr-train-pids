'use strict';

import {
    JourneyPhase,
    getDefaultDestForDirection,
    getRoute,
    getSegmentDurationSec,
    getStationSequence
} from './static/data.js';
import { fetchStationSchedule } from './train_api.js';

const DOCK_DWELL_SEC = 22;
const DOOR_CLOSING_SEC = 6;

/**
 * Matches a specific tracked train inside a station's schedule list by destination,
 * via-route, and closest predicted arrival timestamp.
 */
function findMatchingTrain(candidates, { dest, viaRoute, expectedArrivalMs, maxDiffMs = 180_000, minArrivalMs = 0 }) {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;

    // First try exact destination (+ viaRoute if present) match
    let pool = candidates.filter((t) => {
        if (dest && t.dest !== dest) return false;
        if (viaRoute && t.route && t.route !== viaRoute) return false;
        return true;
    });

    if (pool.length === 0) return null;

    let best = null;
    let bestDiff = Infinity;

    for (const cand of pool) {
        const candMs = cand.arrTime ? cand.arrTime.getTime() : (Date.now() + cand.ttnt * 60_000);
        if (minArrivalMs && candMs < minArrivalMs) continue;
        const diff = Math.abs(candMs - expectedArrivalMs);
        if (diff < bestDiff) {
            bestDiff = diff;
            best = { entry: cand, arrMs: candMs, diffMs: diff };
        }
    }

    if (!best || best.diffMs > maxDiffMs) return null;
    return best;
}

/**
 * Real-time MTR Train Follower:
 * Locks onto ONE live train at the boarding station and follows that exact train
 * station-by-station along the line using multi-station schedule correlation.
 */
export class LiveTrainFollower {
    constructor() {
        this.reset();
    }

    reset() {
        this.active = false;
        this.route = 'EAL';
        this.direction = 'UP';
        this.destCode = '';
        this.viaRoute = '';
        this.stations = [];
        this.targetIdx = 0; // Index in `stations` that the train is currently approaching or stopped at
        this.targetArrivalMs = 0;
        this.legStartMs = 0;
        this.legDurationSec = 120;
        this.ttnt = 0;
        this.remainingSec = 0;
        this.plat = '';
        this.paxLoad = null;
        this.hasFullPaxLoad = false;
        this.lastKnownFullPax = null;
        this.carCount = 8;
        this.firstClassCar = null;
        this.isDelay = false;
        this.liveConnected = false;
        this.apiSource = null;
        this.phase = JourneyPhase.CRUISING;
        this.dockedSinceMs = null;
        this.departingSinceMs = null;
        this.terminated = false;
        this.statusNote = '';
        this.boardedFromStation = '';
        this.stationsPassedCount = 0;
    }

    /**
     * Fetches current live departures at a station so the user can choose which train to board.
     */
    async listBoardableTrains(routeCode, direction, stationCode) {
        const sched = await fetchStationSchedule(routeCode, stationCode, { ttl: 8000, includeDelayCheck: true });
        if (!sched.ok) return { ok: false, trains: [], message: sched.message };
        return {
            ok: true,
            source: sched.source,
            isDelay: sched.isDelay,
            trains: sched[direction] ?? []
        };
    }

    /**
     * Boards and locks onto a specific live train at `boardingStation` (by index in live list, default 0).
     */
    async board(routeCode, direction, boardingStation, preferredIndex = 0, branchHint = '') {
        this.reset();
        const route = getRoute(routeCode);
        this.route = routeCode;
        this.direction = direction;
        this.boardedFromStation = boardingStation;
        this.carCount = route.carCount;
        this.firstClassCar = route.firstClassCar ? route.firstClassCar[direction] ?? null : null;

        const sched = await fetchStationSchedule(routeCode, boardingStation, { ttl: 0, includeDelayCheck: true });
        this.liveConnected = sched.ok;
        this.apiSource = sched.source;
        this.isDelay = Boolean(sched.isDelay);

        const list = sched.ok ? (sched[direction] ?? []) : [];
        let chosen = list[preferredIndex] ?? null;
        if (!chosen && branchHint) {
            chosen = list.find(t => t.dest === branchHint) ?? list[0] ?? null;
        }
        if (!chosen) {
            chosen = list[0] ?? null;
        }

        const fallbackDest = branchHint || getDefaultDestForDirection(routeCode, direction);
        this.destCode = chosen?.dest || fallbackDest;
        this.viaRoute = chosen?.route || (boardingStation === 'RAC' ? 'RAC' : '');
        this.stations = getStationSequence(routeCode, direction, this.destCode, this.viaRoute, boardingStation);

        let boardIdx = this.stations.indexOf(boardingStation);
        if (boardIdx < 0) boardIdx = 0;

        const now = Date.now();
        this.active = true;

        if (chosen) {
            this.plat = chosen.plat || '';
            this.carCount = chosen.carCount || route.carCount;
            this.firstClassCar = chosen.firstClassCar ?? this.firstClassCar;
            if (chosen.hasFullPaxLoad) {
                this.paxLoad = chosen.paxLoad;
                this.hasFullPaxLoad = true;
                this.lastKnownFullPax = chosen.paxLoad;
            }

            const arrMs = chosen.arrTime ? chosen.arrTime.getTime() : (now + chosen.ttnt * 60_000);
            const isDepartingNow = (chosen.timeType === 'D' && chosen.ttnt === 0) || (boardIdx === 0 && chosen.ttnt === 0);

            if (isDepartingNow && boardIdx < this.stations.length - 1) {
                // Train is already leaving the boarding station — immediately follow it toward the next station!
                this.targetIdx = boardIdx + 1;
                const segSec = getSegmentDurationSec(routeCode, this.stations[boardIdx], this.stations[this.targetIdx]);
                this.legStartMs = now;
                this.legDurationSec = segSec;
                this.targetArrivalMs = now + segSec * 1000;
                this.phase = JourneyPhase.CRUISING;
                this.statusNote = '已上車，正前往下一站';
                // Refine arrival time against S_next immediately
                await this.poll(true);
            } else {
                this.targetIdx = boardIdx;
                const prevSta = boardIdx > 0 ? this.stations[boardIdx - 1] : null;
                const segSec = getSegmentDurationSec(routeCode, prevSta, this.stations[boardIdx]);
                this.legDurationSec = segSec;
                this.targetArrivalMs = Math.max(now, arrMs);
                this.legStartMs = this.targetArrivalMs - segSec * 1000;
                this.ttnt = chosen.ttnt;
                this.remainingSec = Math.max(0, Math.round((this.targetArrivalMs - now) / 1000));
                this.syncPhaseFromCountdown(now, chosen.timeType);
                this.statusNote = chosen.ttnt <= 1 ? '列車即將到達上車站' : '已鎖定實時列車';
            }
        } else {
            // No live train currently reported at boardingStation (e.g. terminus or end of service)
            this.targetIdx = Math.min(boardIdx + (boardIdx === 0 ? 1 : 0), this.stations.length - 1);
            const prevSta = this.targetIdx > 0 ? this.stations[this.targetIdx - 1] : null;
            const segSec = getSegmentDurationSec(routeCode, prevSta, this.stations[this.targetIdx]);
            this.legDurationSec = segSec;
            this.legStartMs = now;
            this.targetArrivalMs = now + segSec * 1000;
            this.ttnt = Math.ceil(segSec / 60);
            this.remainingSec = segSec;
            this.phase = JourneyPhase.CRUISING;
            this.statusNote = '等待港鐵實時班次';
        }

        return this.getSnapshot();
    }

    /**
     * Polls current target station AND next station ahead to keep our exact train locked
     * and seamlessly hand over when the train departs for the next station.
     */
    async poll(force = false) {
        if (!this.active || this.terminated) return { snapshot: this.getSnapshot(), stationChanged: false };

        const currSta = this.stations[this.targetIdx];
        const nextSta = this.targetIdx < this.stations.length - 1 ? this.stations[this.targetIdx + 1] : null;
        if (!currSta) return { snapshot: this.getSnapshot(), stationChanged: false };

        const ttl = force ? 0 : 8000;
        const [currSched, nextSched] = await Promise.all([
            fetchStationSchedule(this.route, currSta, { ttl, includeDelayCheck: true }),
            nextSta ? fetchStationSchedule(this.route, nextSta, { ttl, includeDelayCheck: false }) : Promise.resolve(null)
        ]);

        const now = Date.now();
        this.liveConnected = currSched.ok || Boolean(nextSched?.ok);
        if (currSched.ok) {
            this.apiSource = currSched.source;
            this.isDelay = Boolean(currSched.isDelay);
        }

        const currList = currSched.ok ? (currSched[this.direction] ?? []) : [];
        const match = findMatchingTrain(currList, {
            dest: this.destCode,
            viaRoute: this.viaRoute,
            expectedArrivalMs: this.targetArrivalMs,
            maxDiffMs: 160_000
        });

        let stationChanged = false;

        if (match) {
            const entry = match.entry;
            this.plat = entry.plat || this.plat;
            this.carCount = entry.carCount || this.carCount;
            this.firstClassCar = entry.firstClassCar ?? this.firstClassCar;

            if (entry.hasFullPaxLoad) {
                this.paxLoad = entry.paxLoad;
                this.hasFullPaxLoad = true;
                this.lastKnownFullPax = entry.paxLoad;
            } else if (this.lastKnownFullPax) {
                this.paxLoad = this.lastKnownFullPax;
                this.hasFullPaxLoad = true;
            }

            // Smoothly anchor targetArrivalMs to real API time (avoid jumping backward once docked)
            if (this.phase !== JourneyPhase.DOCKED && this.phase !== JourneyPhase.DEPARTING) {
                // Only adjust if API gives a fresher timestamp (within reason)
                if (match.arrMs > now - 15_000) {
                    this.targetArrivalMs = match.arrMs;
                }
            }

            this.ttnt = entry.ttnt;
            this.remainingSec = Math.max(0, Math.round((this.targetArrivalMs - now) / 1000));
            this.syncPhaseFromCountdown(now, entry.timeType);

            // Check if dwell + door-closing completed and train is ready to hand over to next station
            if (this.shouldHandoverByDwell(now, nextSta)) {
                stationChanged = this.handoverToNextStation(now, nextSched);
            }
        } else if (currSched.ok) {
            // Our tracked train is NO LONGER in currSta's upcoming list!
            // If we were already near/at currSta (within 75s of arrival or past arrival), our train departed!
            const pastOrNearArrival = now >= this.targetArrivalMs - 75_000;
            if (pastOrNearArrival) {
                if (nextSta) {
                    stationChanged = this.handoverToNextStation(now, nextSched);
                } else {
                    // Reached final terminus!
                    this.phase = JourneyPhase.DOCKED;
                    this.terminated = true;
                    this.remainingSec = 0;
                    this.ttnt = 0;
                    this.statusNote = '已抵達終點站';
                }
            }
        }

        return { snapshot: this.getSnapshot(), stationChanged };
    }

    /**
     * 1-second tick for smooth real-time countdown and automatic door-open / door-close progression.
     * Returns { needImmediatePoll, stationChanged }.
     */
    tick() {
        if (!this.active || this.terminated) {
            return { needImmediatePoll: false, stationChanged: false };
        }

        const now = Date.now();
        this.remainingSec = Math.max(0, Math.round((this.targetArrivalMs - now) / 1000));
        this.ttnt = this.remainingSec <= 30 ? 0 : Math.ceil(this.remainingSec / 60);

        const prevPhase = this.phase;
        this.syncPhaseFromCountdown(now, '');

        const hasNext = this.targetIdx < this.stations.length - 1;
        if (this.shouldHandoverByDwell(now, hasNext ? this.stations[this.targetIdx + 1] : null)) {
            return { needImmediatePoll: true, stationChanged: false };
        }

        // Trigger a fresh poll when entering DOCKED or DEPARTING for live paxLoad & handover check
        const enteredArrivalEdge = prevPhase !== this.phase && (this.phase === JourneyPhase.DOCKED || this.phase === JourneyPhase.DEPARTING);
        return { needImmediatePoll: enteredArrivalEdge, stationChanged: false };
    }

    syncPhaseFromCountdown(now, apiTimeType = '') {
        const isTerminus = this.targetIdx >= this.stations.length - 1;

        if (apiTimeType === 'D' && this.remainingSec <= 15 && !isTerminus) {
            if (!this.departingSinceMs) this.departingSinceMs = now;
            this.phase = JourneyPhase.DEPARTING;
            return;
        }

        if (this.remainingSec <= 10) {
            if (!this.dockedSinceMs) this.dockedSinceMs = now;
            const dockedSec = (now - this.dockedSinceMs) / 1000;

            if (isTerminus) {
                this.phase = JourneyPhase.DOCKED;
                if (dockedSec >= DOCK_DWELL_SEC) {
                    this.terminated = true;
                    this.statusNote = '已抵達終點站';
                }
                return;
            }

            if (dockedSec >= DOCK_DWELL_SEC) {
                if (!this.departingSinceMs) this.departingSinceMs = now;
                this.phase = JourneyPhase.DEPARTING;
            } else {
                this.phase = JourneyPhase.DOCKED;
            }
        } else if (this.remainingSec <= 42) {
            this.phase = JourneyPhase.ARRIVING;
            this.dockedSinceMs = null;
            this.departingSinceMs = null;
        } else {
            this.phase = JourneyPhase.CRUISING;
            this.dockedSinceMs = null;
            this.departingSinceMs = null;
        }
    }

    shouldHandoverByDwell(now, nextSta) {
        if (!nextSta) return false;
        if (!this.departingSinceMs) return false;
        return (now - this.departingSinceMs) / 1000 >= DOOR_CLOSING_SEC;
    }

    handoverToNextStation(now, nextSched) {
        const prevSta = this.stations[this.targetIdx];
        if (this.targetIdx >= this.stations.length - 1) {
            this.phase = JourneyPhase.DOCKED;
            this.terminated = true;
            this.statusNote = '已抵達終點站';
            return false;
        }

        this.targetIdx += 1;
        this.stationsPassedCount += 1;
        const newTargetSta = this.stations[this.targetIdx];
        const segSec = getSegmentDurationSec(this.route, prevSta, newTargetSta);
        const expectedNextMs = now + segSec * 1000;

        this.legStartMs = now;
        this.legDurationSec = segSec;
        this.dockedSinceMs = null;
        this.departingSinceMs = null;
        this.phase = JourneyPhase.CRUISING;

        const nextList = nextSched?.ok ? (nextSched[this.direction] ?? []) : [];
        const matchedNext = findMatchingTrain(nextList, {
            dest: this.destCode,
            viaRoute: this.viaRoute,
            expectedArrivalMs: expectedNextMs,
            maxDiffMs: 210_000,
            minArrivalMs: now + 15_000
        });

        if (matchedNext) {
            const entry = matchedNext.entry;
            this.targetArrivalMs = matchedNext.arrMs;
            this.ttnt = entry.ttnt;
            this.plat = entry.plat || this.plat;
            if (entry.hasFullPaxLoad) {
                this.paxLoad = entry.paxLoad;
                this.hasFullPaxLoad = true;
                this.lastKnownFullPax = entry.paxLoad;
            }
            this.statusNote = '已跟隨列車駛往下一站';
        } else {
            this.targetArrivalMs = expectedNextMs;
            this.ttnt = Math.max(1, Math.round(segSec / 60));
            this.statusNote = '正駛往下一站（同步實時數據中）';
        }

        this.remainingSec = Math.max(0, Math.round((this.targetArrivalMs - now) / 1000));
        return true;
    }

    /**
     * Manual station jump while keeping train-following alive on the same line.
     */
    async jumpToIndex(newIdx) {
        const clamped = Math.max(0, Math.min(this.stations.length - 1, newIdx));
        this.targetIdx = clamped;
        this.terminated = false;
        this.dockedSinceMs = null;
        this.departingSinceMs = null;
        this.lastKnownFullPax = null;
        const sta = this.stations[clamped];
        return this.board(this.route, this.direction, sta, 0, this.destCode);
    }

    getProgressRatio() {
        const total = Math.max(15, this.legDurationSec);
        return Math.max(0, Math.min(1, 1 - this.remainingSec / total));
    }

    getSnapshot() {
        return {
            route: this.route,
            direction: this.direction,
            destCode: this.destCode,
            viaRoute: this.viaRoute,
            stations: this.stations,
            nextIndex: this.targetIdx,
            phase: this.phase,
            ttnt: this.ttnt,
            remainingSec: this.remainingSec,
            progressRatio: this.getProgressRatio(),
            plat: this.plat,
            paxLoad: this.paxLoad,
            hasFullPaxLoad: this.hasFullPaxLoad,
            carCount: this.carCount,
            firstClassCar: this.firstClassCar,
            isDelay: this.isDelay,
            liveConnected: this.liveConnected,
            apiSource: this.apiSource,
            terminated: this.terminated,
            statusNote: this.statusNote,
            stationsPassedCount: this.stationsPassedCount
        };
    }
}
