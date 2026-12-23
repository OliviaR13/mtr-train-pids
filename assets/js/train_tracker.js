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
const ARRIVING_THRESHOLD_SEC = 42;
const FINAL_APPROACH_THRESHOLD_SEC = 18;
const DOCKED_THRESHOLD_SEC = 10;

const PHASE_RANK = {
    [JourneyPhase.CRUISING]: 0,
    [JourneyPhase.ARRIVING]: 1,
    [JourneyPhase.DOCKED]: 2,
    [JourneyPhase.DEPARTING]: 3
};

function getCandidateArrivalMs(cand, fallbackNow = Date.now()) {
    if (Number.isFinite(cand.localArrMs)) return cand.localArrMs;
    if (cand.arrTime) return cand.arrTime.getTime();
    return fallbackNow + cand.ttnt * 60_000;
}

/**
 * Matches a specific tracked train inside a station's schedule list by destination,
 * via-route, and asymmetric time tolerance (prevents hijacking by the next train 2 min behind!).
 */
function findMatchingTrain(candidates, {
    dest,
    viaRoute,
    expectedArrivalMs,
    maxEarlyMs = 95_000,
    maxLateMs = 70_000,
    minArrivalMs = 0,
    maxTtnt = Infinity
}) {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;

    const pool = candidates.filter((t) => {
        if (dest && t.dest !== dest) return false;
        if (viaRoute && t.route && t.route !== viaRoute) return false;
        if (Number.isFinite(maxTtnt) && t.ttnt > maxTtnt) return false;
        return true;
    });

    if (pool.length === 0) return null;

    const now = Date.now();
    let best = null;
    let bestDiff = Infinity;

    for (const cand of pool) {
        const candMs = getCandidateArrivalMs(cand, now);
        if (minArrivalMs && candMs < minArrivalMs) continue;
        const signedDiff = candMs - expectedArrivalMs;
        if (signedDiff < -maxEarlyMs || signedDiff > maxLateMs) continue;
        const absDiff = Math.abs(signedDiff);
        if (absDiff < bestDiff) {
            bestDiff = absDiff;
            best = { entry: cand, arrMs: candMs, diffMs: absDiff, signedDiff };
        }
    }

    return best;
}

/**
 * Real-time MTR Train Follower:
 * Locks onto ONE live train at the boarding station and follows that exact train
 * station-by-station along the line using multi-station schedule correlation
 * with strict monotonic arrival phase locking (aligned with mtr-pids-zh-cn ttnt=0/1 rules).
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
        this.highestPhaseRank = 0;
        this.enteredFinalApproach = false;
        this.dockedSinceMs = null;
        this.departingSinceMs = null;
        this.terminated = false;
        this.statusNote = '';
        this.boardedFromStation = '';
        this.stationsPassedCount = 0;
    }

    resetLegPhaseLock() {
        this.phase = JourneyPhase.CRUISING;
        this.highestPhaseRank = PHASE_RANK[JourneyPhase.CRUISING];
        this.enteredFinalApproach = false;
        this.dockedSinceMs = null;
        this.departingSinceMs = null;
    }

    advancePhaseMonotonic(nextPhase) {
        const nextRank = PHASE_RANK[nextPhase] ?? 0;
        if (nextRank >= this.highestPhaseRank) {
            this.highestPhaseRank = nextRank;
            this.phase = nextPhase;
        }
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

            const arrMs = getCandidateArrivalMs(chosen, now);
            // Match mtr-pids-zh-cn (b9f508a): on heavy rail, ttnt === 0 is always Departing even when EAL sends timetype='A'
            const isDepartingNow = chosen.ttnt === 0 || (chosen.ttnt === 1 && chosen.isDeparture);

            if (isDepartingNow && boardIdx < this.stations.length - 1) {
                // Train is already leaving the boarding station — immediately follow it toward the next station!
                this.targetIdx = boardIdx + 1;
                const segSec = getSegmentDurationSec(routeCode, this.stations[boardIdx], this.stations[this.targetIdx]);
                this.legStartMs = now;
                this.legDurationSec = segSec;
                this.targetArrivalMs = now + segSec * 1000;
                this.resetLegPhaseLock();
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
                this.resetLegPhaseLock();
                this.syncPhaseFromCountdown(now, chosen);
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
            this.ttnt = Math.max(2, Math.ceil(segSec / 60));
            this.remainingSec = segSec;
            this.resetLegPhaseLock();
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
        const isImminentLocked = this.highestPhaseRank >= PHASE_RANK[JourneyPhase.ARRIVING];

        // Once ARRIVING/DOCKED/DEPARTING, tighten tolerance & forbid ttnt>=2 so a following train 2 min behind can NEVER hijack!
        const match = findMatchingTrain(currList, {
            dest: this.destCode,
            viaRoute: this.viaRoute,
            expectedArrivalMs: this.targetArrivalMs,
            maxEarlyMs: isImminentLocked ? 60_000 : 95_000,
            maxLateMs: isImminentLocked ? 30_000 : 70_000,
            maxTtnt: isImminentLocked ? 1 : Infinity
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

            // Monotonic targetArrivalMs anchoring:
            // - Never jump backward once DOCKED or DEPARTING.
            // - Once ARRIVING, allow moving earlier smoothly, but NEVER let API jitter push remainingSec
            //   back above ARRIVING (42s) or back out of FINAL_APPROACH (18s)!
            if (this.highestPhaseRank < PHASE_RANK[JourneyPhase.DOCKED]) {
                if (this.highestPhaseRank >= PHASE_RANK[JourneyPhase.ARRIVING]) {
                    const maxAllowedMs = this.enteredFinalApproach
                        ? now + (FINAL_APPROACH_THRESHOLD_SEC - 1) * 1000
                        : now + (ARRIVING_THRESHOLD_SEC - 2) * 1000;
                    const dampedMs = Math.min(match.arrMs, this.targetArrivalMs + 5_000, maxAllowedMs);
                    if (dampedMs > now - 10_000) {
                        this.targetArrivalMs = dampedMs;
                    }
                } else if (match.arrMs > now - 15_000) {
                    this.targetArrivalMs = match.arrMs;
                }
            }

            this.remainingSec = Math.max(0, Math.round((this.targetArrivalMs - now) / 1000));
            this.syncPhaseFromCountdown(now, entry);

            // Check if dwell + door-closing completed and train is ready to hand over to next station
            if (this.shouldHandoverByDwell(now, nextSta)) {
                stationChanged = this.handoverToNextStation(now, nextSched);
            }
        } else if (currSched.ok) {
            // Our tracked train is NO LONGER in currSta's upcoming list!
            const pastOrNearArrival = isImminentLocked || now >= this.targetArrivalMs - 75_000;
            if (pastOrNearArrival) {
                const segSec = nextSta ? getSegmentDurationSec(this.route, currSta, nextSta) : 120;
                const nextList = nextSched?.ok ? (nextSched[this.direction] ?? []) : [];
                const alreadyPastCurr = nextSta ? findMatchingTrain(nextList, {
                    dest: this.destCode,
                    viaRoute: this.viaRoute,
                    expectedArrivalMs: now + Math.max(25, segSec - 25) * 1000,
                    maxEarlyMs: Math.max(45_000, (segSec - 15) * 1000),
                    maxLateMs: 35_000,
                    minArrivalMs: now + 10_000
                }) : null;

                if (!nextSta) {
                    // Reached final terminus!
                    this.targetArrivalMs = Math.min(this.targetArrivalMs, now);
                    this.remainingSec = 0;
                    this.ttnt = 0;
                    this.advancePhaseMonotonic(JourneyPhase.DOCKED);
                    if (!this.dockedSinceMs) this.dockedSinceMs = now;
                    if ((now - this.dockedSinceMs) / 1000 >= DOCK_DWELL_SEC) {
                        this.terminated = true;
                        this.statusNote = '已抵達終點站';
                    }
                } else if (this.shouldHandoverByDwell(now, nextSta) || (alreadyPastCurr && this.highestPhaseRank >= PHASE_RANK[JourneyPhase.DOCKED])) {
                    stationChanged = this.handoverToNextStation(now, nextSched);
                } else if (this.highestPhaseRank >= PHASE_RANK[JourneyPhase.DOCKED]) {
                    // Already docked and disappeared from currSta -> accelerate smoothly into DEPARTING so handover happens cleanly
                    if (!this.departingSinceMs) this.departingSinceMs = now;
                    this.advancePhaseMonotonic(JourneyPhase.DEPARTING);
                    this.remainingSec = 0;
                    this.ttnt = 0;
                } else {
                    // Disappeared while ARRIVING/CRUISING near station: train just pulled in!
                    // Dock briefly (unless nextSta confirms it already departed well ahead) instead of reverting or skipping stop.
                    if (alreadyPastCurr && (alreadyPastCurr.arrMs - now) < (segSec - 25) * 1000) {
                        stationChanged = this.handoverToNextStation(now, nextSched);
                    } else {
                        this.targetArrivalMs = Math.min(this.targetArrivalMs, now);
                        this.remainingSec = 0;
                        this.ttnt = 0;
                        this.enteredFinalApproach = true;
                        if (!this.dockedSinceMs) this.dockedSinceMs = now;
                        this.advancePhaseMonotonic(JourneyPhase.DOCKED);
                    }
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

        const prevPhase = this.phase;
        this.syncPhaseFromCountdown(now, null);

        const hasNext = this.targetIdx < this.stations.length - 1;
        if (this.shouldHandoverByDwell(now, hasNext ? this.stations[this.targetIdx + 1] : null)) {
            return { needImmediatePoll: true, stationChanged: false };
        }

        // Trigger a fresh poll when entering DOCKED or DEPARTING for live paxLoad & handover check
        const enteredArrivalEdge = prevPhase !== this.phase && (this.phase === JourneyPhase.DOCKED || this.phase === JourneyPhase.DEPARTING);
        return { needImmediatePoll: enteredArrivalEdge, stationChanged: false };
    }

    /**
     * Strictly monotonic phase transition for the current target station.
     * Aligned with mtr-pids-zh-cn heavy-rail semantics:
     * - API ttnt === 0 => DOCKED / DEPARTING (never reverts to ARRIVING/CRUISING, even when EAL timetype='A')
     * - API ttnt === 1 => ARRIVING (or DEPARTING when API explicitly marks departure at origin/terminus)
     * - Once ARRIVING is entered, phase NEVER regresses back to CRUISING until handoverToNextStation().
     */
    syncPhaseFromCountdown(now, apiEntry = null) {
        const isTerminus = this.targetIdx >= this.stations.length - 1;
        const apiTtnt = apiEntry ? apiEntry.ttnt : null;
        const apiTimeType = apiEntry ? apiEntry.timeType : '';
        const apiIsDeparture = apiEntry ? Boolean(apiEntry.isDeparture) : false;

        // 1. Official MTR ttnt === 0 (or countdown <= 10s): Train is at platform (DOCKED) -> DEPARTING
        if (apiTtnt === 0 || this.remainingSec <= DOCKED_THRESHOLD_SEC) {
            this.enteredFinalApproach = true;
            this.targetArrivalMs = Math.min(this.targetArrivalMs, now + DOCKED_THRESHOLD_SEC * 1000);
            if (!this.dockedSinceMs) this.dockedSinceMs = now;
            const dockedSec = (now - this.dockedSinceMs) / 1000;

            if (isTerminus) {
                this.advancePhaseMonotonic(JourneyPhase.DOCKED);
                this.remainingSec = 0;
                this.ttnt = 0;
                if (dockedSec >= DOCK_DWELL_SEC) {
                    this.terminated = true;
                    this.statusNote = '已抵達終點站';
                }
                return;
            }

            if ((apiTimeType === 'D' && dockedSec >= 6) || dockedSec >= DOCK_DWELL_SEC) {
                if (!this.departingSinceMs) this.departingSinceMs = now;
                this.advancePhaseMonotonic(JourneyPhase.DEPARTING);
            } else {
                this.advancePhaseMonotonic(JourneyPhase.DOCKED);
            }
            this.remainingSec = 0;
            this.ttnt = 0;
            return;
        }

        // 2. Official MTR ttnt === 1 (or countdown <= 42s) OR already locked into ARRIVING:
        if (apiTtnt === 1 || this.remainingSec <= ARRIVING_THRESHOLD_SEC || this.highestPhaseRank >= PHASE_RANK[JourneyPhase.ARRIVING]) {
            if (apiTtnt === 1 && apiIsDeparture && !isTerminus && this.targetIdx === 0) {
                if (!this.departingSinceMs) this.departingSinceMs = now;
                this.advancePhaseMonotonic(JourneyPhase.DEPARTING);
                this.ttnt = 0;
                return;
            }

            this.advancePhaseMonotonic(JourneyPhase.ARRIVING);

            // Clamp remainingSec inside ARRIVING / FINAL_APPROACH so UI never flickers backward
            if (this.remainingSec > ARRIVING_THRESHOLD_SEC) {
                this.remainingSec = ARRIVING_THRESHOLD_SEC;
                this.targetArrivalMs = now + ARRIVING_THRESHOLD_SEC * 1000;
            }
            if (this.remainingSec <= FINAL_APPROACH_THRESHOLD_SEC) {
                this.enteredFinalApproach = true;
            } else if (this.enteredFinalApproach) {
                this.remainingSec = FINAL_APPROACH_THRESHOLD_SEC;
                this.targetArrivalMs = now + FINAL_APPROACH_THRESHOLD_SEC * 1000;
            }
            this.ttnt = 1;
            return;
        }

        // 3. CRUISING (only reachable before ARRIVING has ever started on this leg)
        this.phase = JourneyPhase.CRUISING;
        this.ttnt = apiTtnt != null ? Math.max(2, apiTtnt) : Math.max(2, Math.ceil(this.remainingSec / 60));
    }

    shouldHandoverByDwell(now, nextSta) {
        if (!nextSta) return false;
        if (!this.departingSinceMs) return false;
        return (now - this.departingSinceMs) / 1000 >= DOOR_CLOSING_SEC;
    }

    handoverToNextStation(now, nextSched) {
        const prevSta = this.stations[this.targetIdx];
        if (this.targetIdx >= this.stations.length - 1) {
            this.advancePhaseMonotonic(JourneyPhase.DOCKED);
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
        this.resetLegPhaseLock();

        const nextList = nextSched?.ok ? (nextSched[this.direction] ?? []) : [];
        const matchedNext = findMatchingTrain(nextList, {
            dest: this.destCode,
            viaRoute: this.viaRoute,
            expectedArrivalMs: expectedNextMs,
            maxEarlyMs: Math.max(60_000, segSec * 700),
            maxLateMs: 90_000,
            minArrivalMs: now + 15_000
        });

        if (matchedNext) {
            const entry = matchedNext.entry;
            this.targetArrivalMs = matchedNext.arrMs;
            this.plat = entry.plat || this.plat;
            if (entry.hasFullPaxLoad) {
                this.paxLoad = entry.paxLoad;
                this.hasFullPaxLoad = true;
                this.lastKnownFullPax = entry.paxLoad;
            }
            this.remainingSec = Math.max(0, Math.round((this.targetArrivalMs - now) / 1000));
            this.syncPhaseFromCountdown(now, entry);
            this.statusNote = '已跟隨列車駛往下一站';
        } else {
            this.targetArrivalMs = expectedNextMs;
            this.remainingSec = Math.max(0, Math.round((this.targetArrivalMs - now) / 1000));
            this.ttnt = Math.max(2, Math.round(segSec / 60));
            this.statusNote = '正駛往下一站（同步實時數據中）';
        }

        return true;
    }

    /**
     * Manual station jump while keeping train-following alive on the same line.
     */
    async jumpToIndex(newIdx) {
        const clamped = Math.max(0, Math.min(this.stations.length - 1, newIdx));
        this.targetIdx = clamped;
        this.terminated = false;
        this.resetLegPhaseLock();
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
