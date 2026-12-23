'use strict';

import {
    JourneyPhase,
    getDefaultDestForDirection,
    getRoute,
    getSegmentDurationSec,
    getStationSequence
} from './static/data.js';
import { fetchStationSchedule } from './train_api.js';

const EARLY_APPROACH_SEC = 18;
const BRAKING_SEC = 17;
const DOOR_OPEN_DELAY_SEC = 3;
const STOP_INFER_ON_TTNT1_EDGE_SEC = EARLY_APPROACH_SEC + BRAKING_SEC + DOOR_OPEN_DELAY_SEC; // 38s: 20s Early + 18s Braking/DoorOpen -> DOCKED (~22s before ttnt=0!)
const STOP_INFER_ON_BOARD_TTNT1_SEC = 24; // Mid-ttnt=1 boarding: 6s Early + 18s Braking/DoorOpen -> DOCKED
const FINAL_APPROACH_THRESHOLD_SEC = 18;
const MIN_DOCK_BEFORE_DEPART_SEC = 5;
const DOOR_CLOSING_SEC = 6;
const OFFLINE_DOCK_DWELL_SEC = 20;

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
 * Estimates remaining seconds until full stop + doors open for a given integer `ttnt` (>= 2),
 * accounting for MTR API's 1-minute quantized `entry.time = curr_time + ttnt * 60s`.
 */
function estimateStopMsForTtnt(now, ttnt, isFreshStepEdge = false) {
    if (ttnt <= 0) return now;
    if (ttnt === 1) {
        return now + (isFreshStepEdge ? STOP_INFER_ON_TTNT1_EDGE_SEC : STOP_INFER_ON_BOARD_TTNT1_SEC) * 1000;
    }
    // Each ttnt minute above 1 is ~60s until ttnt drops to 1, plus STOP_INFER_ON_TTNT1_EDGE_SEC to stop & open doors
    const fullMinWait = (ttnt - 1) * 60;
    const offsetSec = isFreshStepEdge
        ? (fullMinWait + STOP_INFER_ON_TTNT1_EDGE_SEC)
        : Math.max(55, fullMinWait + STOP_INFER_ON_BOARD_TTNT1_SEC - 10);
    return now + offsetSec * 1000;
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
    maxLateMs = 80_000,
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
 * station-by-station along the line using multi-station schedule correlation.
 *
 * Physics-aware arrival/docking inference (synced with mtr-pids-zh-cn):
 * - MTR Open Data quantizes `entry.time = curr_time + ttnt * 60s`, so `ttnt=1` ("Arriving")
 *   persists ~60s until the train is already closing doors (`ttnt=0` = "Departing").
 * - On `ttnt` dropping to `1`, we infer Early Approach (~20s) -> Braking + Door Unlock (~18s)
 *   -> DOCKED ("現正停靠", ~20s before `ttnt=0`), holding in DOCKED while `ttnt=1`.
 * - When MTR flips `ttnt=1 -> 0` (same instant mtr-pids-zh-cn shows "正在離開") or clears the
 *   train from currSta, we transition cleanly to DEPARTING ("請勿靠近車門", ~6s) -> next station.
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
        this.targetArrivalMs = 0; // Estimated full-stop + doors-open timestamp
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
        this.lastApiTtnt = null;
        this.lastApiTimeType = '';
        this.lastApiIsDeparture = false;
        this.trainClearedFromCurr = false;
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
        this.lastApiTtnt = null;
        this.lastApiTimeType = '';
        this.lastApiIsDeparture = false;
        this.trainClearedFromCurr = false;
    }

    advancePhaseMonotonic(nextPhase) {
        const nextRank = PHASE_RANK[nextPhase] ?? 0;
        if (nextRank >= this.highestPhaseRank) {
            this.highestPhaseRank = nextRank;
            this.phase = nextPhase;
        }
    }

    /**
     * True while live MTR API still reports this train has NOT started departing (`ttnt >= 1` and `!isDeparture`).
     * Allows braking -> DOCKED inference during `ttnt === 1`, while strictly blocking premature DEPARTING / station handover!
     */
    isApiStillNotDeparting() {
        return this.liveConnected && !this.trainClearedFromCurr && this.lastApiTtnt != null && this.lastApiTtnt >= 1 && !this.lastApiIsDeparture;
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
                this.targetArrivalMs = estimateStopMsForTtnt(now, chosen.ttnt, false);
                this.legStartMs = this.targetArrivalMs - segSec * 1000;
                this.ttnt = chosen.ttnt;
                this.remainingSec = Math.max(0, Math.round((this.targetArrivalMs - now) / 1000));
                this.resetLegPhaseLock();
                this.lastApiTtnt = chosen.ttnt;
                this.lastApiTimeType = chosen.timeType || '';
                this.lastApiIsDeparture = Boolean(chosen.isDeparture);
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
        const apiConfirmedImminent = isImminentLocked && this.lastApiTtnt != null && this.lastApiTtnt <= 1;

        // Once live API has confirmed ttnt<=1 (ARRIVING/DOCKED/DEPARTING), forbid ttnt>=2 so a following train 2 min behind
        // can NEVER hijack, while allowing up to +85s late window so our own quantized ttnt=1 entry is still matched during DOCKED!
        const match = findMatchingTrain(currList, {
            dest: this.destCode,
            viaRoute: this.viaRoute,
            expectedArrivalMs: this.targetArrivalMs,
            maxEarlyMs: isImminentLocked ? 70_000 : 95_000,
            maxLateMs: apiConfirmedImminent ? 85_000 : 75_000,
            maxTtnt: apiConfirmedImminent ? 1 : Infinity
        });

        let stationChanged = false;

        if (match) {
            const entry = match.entry;
            const prevApiTtnt = this.lastApiTtnt;
            this.trainClearedFromCurr = false;
            this.lastApiTtnt = entry.ttnt;
            this.lastApiTimeType = entry.timeType || '';
            this.lastApiIsDeparture = Boolean(entry.isDeparture);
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

            // Edge-triggered anchoring against MTR's 1-minute quantized `ttnt` transitions:
            // Because MTR API sets `entry.time = curr_time + ttnt * 60s`, re-anchoring on unchanged `ttnt`
            // would keep resetting the countdown backward every 8s. Only re-anchor when `ttnt` actually steps!
            const ttntDropped = prevApiTtnt == null || entry.ttnt < prevApiTtnt;
            if (this.highestPhaseRank < PHASE_RANK[JourneyPhase.DOCKED]) {
                if (entry.ttnt === 0) {
                    this.targetArrivalMs = Math.min(this.targetArrivalMs, now);
                } else if (entry.ttnt === 1 && ttntDropped) {
                    // Fresh live edge `2 -> 1`: infer Early Approach + Braking + Door Open (~38s to DOCKED!)
                    const inferredStopMs = estimateStopMsForTtnt(now, 1, prevApiTtnt != null && prevApiTtnt >= 2);
                    const maxAllowedMs = this.enteredFinalApproach
                        ? now + (FINAL_APPROACH_THRESHOLD_SEC - 1) * 1000
                        : inferredStopMs;
                    this.targetArrivalMs = Math.min(inferredStopMs, maxAllowedMs);
                } else if (entry.ttnt >= 2 && ttntDropped) {
                    const estMs = estimateStopMsForTtnt(now, entry.ttnt, prevApiTtnt != null);
                    this.targetArrivalMs = Math.min(estMs, match.arrMs);
                }
            }

            this.remainingSec = Math.max(0, Math.round((this.targetArrivalMs - now) / 1000));
            this.syncPhaseFromCountdown(now, entry);

            // NEVER hand over to next station while live API still reports ttnt >= 1 (!isDeparture)!
            if (this.shouldHandoverByDwell(now, nextSta)) {
                stationChanged = this.handoverToNextStation(now, nextSched);
            }
        } else if (currSched.ok) {
            // Our tracked train is NO LONGER in currSta's upcoming list!
            const pastOrNearArrival = isImminentLocked || now >= this.targetArrivalMs - 75_000;
            if (pastOrNearArrival) {
                this.trainClearedFromCurr = true;
                this.lastApiTtnt = 0;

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
                    if ((now - this.dockedSinceMs) / 1000 >= OFFLINE_DOCK_DWELL_SEC) {
                        this.terminated = true;
                        this.statusNote = '已抵達終點站';
                    }
                } else if (this.shouldHandoverByDwell(now, nextSta) || this.highestPhaseRank >= PHASE_RANK[JourneyPhase.DEPARTING]) {
                    stationChanged = this.handoverToNextStation(now, nextSched);
                } else if (this.highestPhaseRank >= PHASE_RANK[JourneyPhase.DOCKED]) {
                    // Already DOCKED (thanks to braking+door-open inference!) and train just cleared currSta -> show doors closing then depart!
                    if (!this.departingSinceMs) this.departingSinceMs = now;
                    this.advancePhaseMonotonic(JourneyPhase.DEPARTING);
                    this.remainingSec = 0;
                    this.ttnt = 0;
                } else {
                    // Disappeared while still ARRIVING/CRUISING near station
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
     * 1-second tick for smooth real-time countdown and physics-inferred braking -> DOCKED -> DEPARTING progression.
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

        // Trigger a fresh poll when entering DEPARTING for handover check
        const enteredDeparting = prevPhase !== this.phase && this.phase === JourneyPhase.DEPARTING;
        return { needImmediatePoll: enteredDeparting, stationChanged: false };
    }

    /**
     * Physics-aware monotonic phase transition for the current target station:
     * 1) While live API says `ttnt >= 2`: stay CRUISING (smooth countdown; never prematurely enter ARRIVING/DOCKED).
     * 2) Once live API drops to `ttnt === 1` ("Arriving" on mtr-pids-zh-cn):
     *    - Early Approach (`remainingSec > 18s`) -> Braking / Final Approach (`18s..1s`)
     *    - At `remainingSec === 0` (after ~18s braking + ~3s door open): automatically enter **DOCKED** ("現正停靠")
     *      and **HOLD in DOCKED** while API still says `ttnt === 1` (never leave before mtr-pids-zh-cn says Departing!).
     * 3) Once live API flips to `ttnt === 0` ("正在離開" on mtr-pids-zh-cn) or train clears currSta:
     *    - Advance immediately from DOCKED -> **DEPARTING** ("請勿靠近車門", after >= 5s minimum dock if just docked)
     *    - After `DOOR_CLOSING_SEC` (6s), hand over cleanly to the next station!
     */
    syncPhaseFromCountdown(now, apiEntry = null) {
        const isTerminus = this.targetIdx >= this.stations.length - 1;
        const effTtnt = apiEntry ? apiEntry.ttnt : this.lastApiTtnt;
        const effIsDeparture = apiEntry ? Boolean(apiEntry.isDeparture) : this.lastApiIsDeparture;

        const apiStillCruising = this.liveConnected && !this.trainClearedFromCurr && effTtnt != null && effTtnt >= 2 && !effIsDeparture;
        const apiDeparting = this.trainClearedFromCurr || effTtnt === 0 || (effTtnt === 1 && effIsDeparture);
        const apiArriving = this.liveConnected && !this.trainClearedFromCurr && effTtnt === 1 && !effIsDeparture;

        // 1. Live API says train is cruising far out (`ttnt >= 2`) and we haven't locked into ARRIVING yet:
        // Keep countdown smoothly above arriving threshold instead of prematurely jumping to ARRIVING/DOCKED.
        if (apiStillCruising && this.highestPhaseRank < PHASE_RANK[JourneyPhase.ARRIVING]) {
            const minCruiseSec = Math.max(45, (effTtnt - 1) * 60 - 15);
            if (this.remainingSec < minCruiseSec) {
                this.remainingSec = minCruiseSec;
                this.targetArrivalMs = now + minCruiseSec * 1000;
            }
            this.phase = JourneyPhase.CRUISING;
            this.ttnt = Math.max(2, effTtnt);
            return;
        }

        // 2. DOCKED / DEPARTING:
        // Enter DOCKED either when braking + door-open countdown finishes (`remainingSec <= 0` during `ttnt === 1` or offline),
        // OR immediately when API already says `ttnt === 0` / cleared!
        const inferredStopped = (apiArriving || !this.liveConnected || effTtnt == null) && this.remainingSec <= 0;
        const shouldBeDockedOrDeparting =
            this.highestPhaseRank >= PHASE_RANK[JourneyPhase.DOCKED] ||
            apiDeparting ||
            inferredStopped;

        if (shouldBeDockedOrDeparting) {
            this.enteredFinalApproach = true;
            this.targetArrivalMs = Math.min(this.targetArrivalMs, now);
            if (!this.dockedSinceMs) this.dockedSinceMs = now;
            const dockedSec = (now - this.dockedSinceMs) / 1000;

            if (isTerminus) {
                this.advancePhaseMonotonic(JourneyPhase.DOCKED);
                this.remainingSec = 0;
                this.ttnt = 0;
                if (dockedSec >= OFFLINE_DOCK_DWELL_SEC && (apiDeparting || !this.liveConnected)) {
                    this.terminated = true;
                    this.statusNote = '已抵達終點站';
                }
                return;
            }

            // Transition DOCKED -> DEPARTING right when MTR API says `ttnt === 0` / cleared (syncs with mtr-pids-zh-cn "正在離開"!),
            // ensuring at least MIN_DOCK_BEFORE_DEPART_SEC (5s) of visible DOCKED if ttnt=0 arrived before stop inference finished.
            // While live API still says `ttnt === 1` (Arriving), HOLD cleanly in DOCKED!
            const readyToDepart = apiDeparting
                ? dockedSec >= MIN_DOCK_BEFORE_DEPART_SEC
                : (!this.liveConnected && dockedSec >= OFFLINE_DOCK_DWELL_SEC);

            if (readyToDepart) {
                if (!this.departingSinceMs) this.departingSinceMs = now;
                this.advancePhaseMonotonic(JourneyPhase.DEPARTING);
                this.ttnt = 0;
            } else {
                this.advancePhaseMonotonic(JourneyPhase.DOCKED);
                this.ttnt = apiDeparting ? 0 : 1;
            }
            this.remainingSec = 0;
            return;
        }

        // 3. ARRIVING (Early Approach > 18s -> Braking / Final Approach <= 18s -> down to 0s DOCKED)
        if (apiArriving || effTtnt === 1 || this.remainingSec <= STOP_INFER_ON_TTNT1_EDGE_SEC || this.highestPhaseRank >= PHASE_RANK[JourneyPhase.ARRIVING]) {
            this.advancePhaseMonotonic(JourneyPhase.ARRIVING);

            if (this.remainingSec <= FINAL_APPROACH_THRESHOLD_SEC) {
                this.enteredFinalApproach = true;
            } else if (this.enteredFinalApproach) {
                this.remainingSec = FINAL_APPROACH_THRESHOLD_SEC;
                this.targetArrivalMs = now + FINAL_APPROACH_THRESHOLD_SEC * 1000;
            }
            this.ttnt = 1;
            return;
        }

        // 4. CRUISING
        this.phase = JourneyPhase.CRUISING;
        this.ttnt = effTtnt != null ? Math.max(2, effTtnt) : Math.max(2, Math.ceil(this.remainingSec / 60));
    }

    shouldHandoverByDwell(now, nextSta) {
        if (!nextSta) return false;
        if (!this.departingSinceMs) return false;
        // Never leave the station while live MTR API still reports this train as Arriving (ttnt >= 1, !isDeparture)!
        if (this.isApiStillNotDeparting()) return false;

        const departingSec = (now - this.departingSinceMs) / 1000;
        return departingSec >= DOOR_CLOSING_SEC;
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
            this.lastApiTtnt = entry.ttnt;
            this.lastApiTimeType = entry.timeType || '';
            this.lastApiIsDeparture = Boolean(entry.isDeparture);
            this.targetArrivalMs = estimateStopMsForTtnt(now, entry.ttnt, false);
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
