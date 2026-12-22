'use strict';

import SETTINGS from './static/settings.js';
import {
    DisplayView,
    JourneyPhase,
    getDefaultDestForDirection,
    getInterchanges,
    getRoute,
    getStationSequence
} from './static/data.js';
import { fetchInterchangeSchedules, fetchStationSchedule } from './train_api.js';
import { save, sanitizeCarNumber } from './local_storage.js';
import UI from './train_ui.js';

const AUTO_CYCLE_MS = {
    [DisplayView.DRM]: 13000,
    [DisplayView.PAX_LOAD]: 7000,
    [DisplayView.INTERCHANGE]: 7500,
    [DisplayView.NEXT_STATION]: 9000
};

const state = {
    route: SETTINGS.route,
    direction: SETTINGS.direction,
    destCode: '',
    viaRoute: '',
    stations: [],
    nextIndex: 1,
    phase: JourneyPhase.CRUISING,
    ttnt: 2,
    plat: '1',
    paxLoad: null,
    hasFullPaxLoad: false,
    paxIsSimulated: false,
    carCount: 8,
    firstClassCar: null,
    isDelay: false,
    liveConnected: false,
    apiSource: null,
    interchangeSchedules: [],
    activeView: DisplayView.DRM,
    lastViewSwitchAt: Date.now(),
    lastKnownFullPax: null,
    lastLiveTtnt: null,
    lastLivePhase: null,
    // Simulation state
    simPaused: false,
    simElapsedSec: 0,
    manualPhaseOverride: null
};

let fetchSeq = 0;
let lastInterchangeKey = '';

function rebuildRouteSequence(preferredStation = SETTINGS.station, preferredDest = SETTINGS.branchDest) {
    const route = getRoute(SETTINGS.route);
    const dest = preferredDest || getDefaultDestForDirection(SETTINGS.route, SETTINGS.direction);
    const seq = getStationSequence(SETTINGS.route, SETTINGS.direction, dest, state.viaRoute);

    state.route = SETTINGS.route;
    state.direction = SETTINGS.direction;
    state.stations = seq;
    state.destCode = seq[seq.length - 1];
    state.carCount = route.carCount;
    state.firstClassCar = route.firstClassCar ? route.firstClassCar[SETTINGS.direction] ?? null : null;
    SETTINGS.carNumber = sanitizeCarNumber(SETTINGS.carNumber, SETTINGS.route);

    let idx = seq.indexOf(preferredStation);
    if (idx < 0) {
        idx = Math.min(1, seq.length - 1);
    }
    state.nextIndex = idx;
}

function generateSimPaxLoad(carCount) {
    const levels = ['L', 'L', 'M', 'M', 'M', 'H'];
    const arr = [];
    for (let c = 1; c <= carCount; c++) {
        // Middle cars slightly busier like real MTR trains
        const midWeight = Math.abs(c - (carCount + 1) / 2) < carCount * 0.25 ? 2 : 0;
        const idx = Math.min(levels.length - 1, Math.floor(Math.random() * 4) + midWeight);
        arr.push({ car: String(c), availability: levels[idx] });
    }
    return arr;
}

async function refreshInterchangesIfNeeded(force = false) {
    const nextStationCode = state.stations[state.nextIndex];
    if (!nextStationCode || !SETTINGS.showInterchangeEta) {
        state.interchangeSchedules = [];
        return;
    }

    const interchanges = getInterchanges(state.route, nextStationCode);
    if (interchanges.length === 0) {
        state.interchangeSchedules = [];
        lastInterchangeKey = '';
        return;
    }

    const key = `${state.route}-${nextStationCode}`;
    if (!force && key === lastInterchangeKey && state.interchangeSchedules.length > 0) {
        return;
    }
    lastInterchangeKey = key;

    const mySeq = fetchSeq;
    const results = await fetchInterchangeSchedules(state.route, nextStationCode);
    if (mySeq !== fetchSeq) return;
    state.interchangeSchedules = results;
    UI.render(state);
}

async function pollLiveTrainData(force = false) {
    const nextStationCode = state.stations[state.nextIndex];
    if (!nextStationCode) return;

    const mySeq = force ? ++fetchSeq : fetchSeq;
    const sched = await fetchStationSchedule(state.route, nextStationCode, {
        ttl: force ? 0 : 10000,
        includeDelayCheck: true
    });

    if (mySeq !== fetchSeq) return;

    state.liveConnected = sched.ok;
    state.apiSource = sched.source;
    state.isDelay = Boolean(sched.isDelay);

    const list = sched.ok ? (sched[state.direction] ?? []) : [];

    // Prefer a train matching selected branch terminus (if EAL/TKL), otherwise first live train
    let train = null;
    if (SETTINGS.branchDest) {
        train = list.find(t => t.dest === SETTINGS.branchDest) || list[0] || null;
    } else {
        train = list[0] || null;
    }

    if (train) {
        // Update sequence if live train reveals a specific branch or via-Racecourse routing
        const needsRebuild =
            (train.route && train.route !== state.viaRoute) ||
            (train.dest && state.stations[state.stations.length - 1] !== train.dest &&
                (state.route === 'EAL' || state.route === 'TKL'));

        if (needsRebuild) {
            state.viaRoute = train.route || '';
            const newSeq = getStationSequence(state.route, state.direction, train.dest, state.viaRoute);
            const newIdx = newSeq.indexOf(nextStationCode);
            if (newIdx >= 0) {
                state.stations = newSeq;
                state.nextIndex = newIdx;
                state.destCode = train.dest;
            }
        } else if (train.dest) {
            state.destCode = train.dest;
        }

        // Auto-advance when tracked train departs the current station in LIVE mode
        if (
            SETTINGS.mode === 'LIVE' &&
            SETTINGS.autoAdvanceLive &&
            !state.manualPhaseOverride &&
            state.lastLiveTtnt !== null &&
            state.lastLiveTtnt <= 1 &&
            train.ttnt >= 3 &&
            state.nextIndex < state.stations.length - 1
        ) {
            state.nextIndex += 1;
            SETTINGS.station = state.stations[state.nextIndex];
            state.lastLiveTtnt = null;
            state.lastKnownFullPax = null;
            save();
            await pollLiveTrainData(true);
            return;
        }

        state.ttnt = train.ttnt;
        state.plat = train.plat || state.plat;
        state.carCount = train.carCount || state.carCount;
        state.firstClassCar = train.firstClassCar;
        state.lastLiveTtnt = train.ttnt;

        if (train.hasFullPaxLoad) {
            state.paxLoad = train.paxLoad;
            state.hasFullPaxLoad = true;
            state.paxIsSimulated = false;
            state.lastKnownFullPax = train.paxLoad;
        } else if (state.lastKnownFullPax) {
            state.paxLoad = state.lastKnownFullPax;
            state.hasFullPaxLoad = true;
            state.paxIsSimulated = false;
        } else if (SETTINGS.mode === 'SIM') {
            state.paxLoad = generateSimPaxLoad(state.carCount);
            state.hasFullPaxLoad = true;
            state.paxIsSimulated = true;
        } else {
            state.paxLoad = null;
            state.hasFullPaxLoad = false;
        }

        if (SETTINGS.mode === 'LIVE' && !state.manualPhaseOverride) {
            if (train.timeType === 'D' && train.ttnt <= 1) {
                state.phase = JourneyPhase.DEPARTING;
            } else if (train.ttnt === 0) {
                state.phase = JourneyPhase.DOCKED;
            } else if (train.ttnt === 1) {
                state.phase = JourneyPhase.ARRIVING;
            } else {
                state.phase = JourneyPhase.CRUISING;
            }
        }
    } else if (SETTINGS.mode === 'SIM' && !state.hasFullPaxLoad) {
        state.paxLoad = generateSimPaxLoad(state.carCount);
        state.hasFullPaxLoad = true;
        state.paxIsSimulated = true;
    }

    await refreshInterchangesIfNeeded(force);
    updateAutoView(false);
    UI.render(state);
}

/**
 * Built-in Journey Simulator tick (runs every 1s in SIM mode).
 * Phase timeline per station (at 1x speed):
 *   0..14s  CRUISING (ttnt counts down 3 -> 2)
 *   14..22s ARRIVING (ttnt = 1)
 *   22..31s DOCKED   (ttnt = 0, doors open — photo-1.jpg!)
 *   31..36s DEPARTING (doors closing — Q-Train_door.jpg!)
 *   36s -> advance to next station (or turn around at terminus)
 */
function tickSimulation() {
    if (SETTINGS.mode !== 'SIM' || state.simPaused || state.manualPhaseOverride) return;

    const speed = Math.max(1, Number(SETTINGS.simSpeed) || 1);
    state.simElapsedSec += speed;

    if (state.simElapsedSec < 14) {
        state.phase = JourneyPhase.CRUISING;
        state.ttnt = state.simElapsedSec < 7 ? 3 : 2;
    } else if (state.simElapsedSec < 22) {
        state.phase = JourneyPhase.ARRIVING;
        state.ttnt = 1;
    } else if (state.simElapsedSec < 31) {
        state.phase = JourneyPhase.DOCKED;
        state.ttnt = 0;
    } else if (state.simElapsedSec < 36) {
        state.phase = JourneyPhase.DEPARTING;
        state.ttnt = 0;
    } else {
        state.simElapsedSec = 0;
        if (state.nextIndex < state.stations.length - 1) {
            state.nextIndex += 1;
        } else {
            // Reached terminus: turn around!
            SETTINGS.direction = SETTINGS.direction === 'UP' ? 'DOWN' : 'UP';
            state.direction = SETTINGS.direction;
            rebuildRouteSequence(null, '');
            state.nextIndex = Math.min(1, state.stations.length - 1);
        }
        SETTINGS.station = state.stations[state.nextIndex];
        state.phase = JourneyPhase.CRUISING;
        state.ttnt = 3;
        state.paxLoad = generateSimPaxLoad(state.carCount);
        state.hasFullPaxLoad = true;
        state.paxIsSimulated = true;
        refreshInterchangesIfNeeded(true);
    }
}

function updateAutoView(force = false) {
    if (SETTINGS.displayView !== DisplayView.AUTO) {
        state.activeView = SETTINGS.displayView;
        return;
    }

    // In ARRIVING / DOCKED / DEPARTING phases, immediately show the authentic Station Arrival / Mind-the-Gap / Doors-Closing LCD!
    if (
        state.phase === JourneyPhase.ARRIVING ||
        state.phase === JourneyPhase.DOCKED ||
        state.phase === JourneyPhase.DEPARTING
    ) {
        // When arriving at an interchange station, show Arrival hero first, then briefly glance at Interchange ETAs if cruising->arriving
        state.activeView = DisplayView.NEXT_STATION;
        state.lastViewSwitchAt = Date.now();
        return;
    }

    // While CRUISING, smoothly rotate: DRM -> (PaxLoad if available) -> (Interchange if interchange station) -> DRM
    const playlist = [DisplayView.DRM];
    if (state.hasFullPaxLoad) {
        playlist.push(DisplayView.PAX_LOAD);
    }
    if (SETTINGS.showInterchangeEta && state.interchangeSchedules.length > 0) {
        playlist.push(DisplayView.INTERCHANGE);
    }

    if (force || !playlist.includes(state.activeView)) {
        state.activeView = playlist[0];
        state.lastViewSwitchAt = Date.now();
        return;
    }

    const elapsed = Date.now() - state.lastViewSwitchAt;
    const duration = AUTO_CYCLE_MS[state.activeView] || 10000;
    if (elapsed >= duration && playlist.length > 1) {
        const nextIdx = (playlist.indexOf(state.activeView) + 1) % playlist.length;
        state.activeView = playlist[nextIdx];
        state.lastViewSwitchAt = Date.now();
    }
}

function stepStation(delta) {
    const target = Math.max(0, Math.min(state.stations.length - 1, state.nextIndex + delta));
    if (target === state.nextIndex) return;
    state.nextIndex = target;
    SETTINGS.station = state.stations[target];
    state.simElapsedSec = 0;
    state.manualPhaseOverride = null;
    state.lastLiveTtnt = null;
    state.lastKnownFullPax = null;
    save();
    window.dispatchEvent(new CustomEvent('train-state-synced'));
    pollLiveTrainData(true);
}

function cycleManualPhase() {
    const order = [
        JourneyPhase.CRUISING,
        JourneyPhase.ARRIVING,
        JourneyPhase.DOCKED,
        JourneyPhase.DEPARTING
    ];
    const next = order[(order.indexOf(state.phase) + 1) % order.length];
    state.phase = next;
    state.manualPhaseOverride = next;
    if (next === JourneyPhase.CRUISING) state.ttnt = 2;
    else if (next === JourneyPhase.ARRIVING) state.ttnt = 1;
    else state.ttnt = 0;

    updateAutoView(true);
    UI.render(state);
}

function handleDockAction(action, value) {
    if (action === 'prev-station') {
        stepStation(-1);
    } else if (action === 'next-station') {
        stepStation(1);
    } else if (action === 'cycle-phase') {
        cycleManualPhase();
    } else if (action === 'view') {
        SETTINGS.displayView = value;
        save();
        updateAutoView(true);
        UI.render(state);
        window.dispatchEvent(new CustomEvent('train-state-synced'));
    } else if (action === 'toggle-pause') {
        state.simPaused = !state.simPaused;
        state.manualPhaseOverride = null;
        UI.render(state);
    } else if (action === 'bezel') {
        SETTINGS.cabinBezel = !SETTINGS.cabinBezel;
        save();
        UI.render(state);
        window.dispatchEvent(new CustomEvent('train-state-synced'));
    } else if (action === 'settings') {
        document.getElementById('overlay')?.classList.remove('hidden');
    } else if (action === 'fullscreen') {
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
        } else {
            document.documentElement.requestFullscreen().catch(() => {});
        }
    }
}

function setupKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
        const overlay = document.getElementById('overlay');
        const overlayOpen = overlay && !overlay.classList.contains('hidden');
        if (overlayOpen) {
            if (e.key === 'Escape') {
                overlay.classList.add('hidden');
            }
            return;
        }
        if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;

        if (e.key === 'ArrowRight') stepStation(1);
        else if (e.key === 'ArrowLeft') stepStation(-1);
        else if (e.key === '0') handleDockAction('view', DisplayView.AUTO);
        else if (e.key === '1') handleDockAction('view', DisplayView.DRM);
        else if (e.key === '2') handleDockAction('view', DisplayView.NEXT_STATION);
        else if (e.key === '3') handleDockAction('view', DisplayView.INTERCHANGE);
        else if (e.key === '4') handleDockAction('view', DisplayView.PAX_LOAD);
        else if (e.key === ' ') {
            e.preventDefault();
            if (SETTINGS.mode === 'SIM') handleDockAction('toggle-pause');
            else cycleManualPhase();
        } else if (e.key.toLowerCase() === 'p') cycleManualPhase();
        else if (e.key.toLowerCase() === 'b') handleDockAction('bezel');
        else if (e.key.toLowerCase() === 's' || e.key === ',') handleDockAction('settings');
    });
}

function onConfigChanged() {
    state.viaRoute = '';
    state.manualPhaseOverride = null;
    state.lastLiveTtnt = null;
    state.lastKnownFullPax = null;
    state.simElapsedSec = 0;
    rebuildRouteSequence(SETTINGS.station, SETTINGS.branchDest);

    if (SETTINGS.mode === 'SIM') {
        state.paxLoad = generateSimPaxLoad(state.carCount);
        state.hasFullPaxLoad = true;
        state.paxIsSimulated = true;
        state.phase = JourneyPhase.CRUISING;
        state.ttnt = 2;
    }

    updateAutoView(true);
    UI.render(state);
    pollLiveTrainData(true);
}

function init() {
    const params = new URL(document.location).searchParams;
    if (params.has('debug')) SETTINGS.debugMode = true;
    if (params.has('route')) SETTINGS.route = params.get('route').toUpperCase();
    if (params.has('sta')) SETTINGS.station = params.get('sta').toUpperCase();
    if (params.has('dir')) SETTINGS.direction = params.get('dir').toUpperCase();
    if (params.has('mode')) SETTINGS.mode = params.get('mode').toUpperCase();
    if (params.has('view')) SETTINGS.displayView = params.get('view').toUpperCase();
    if (params.has('bezel')) SETTINGS.cabinBezel = params.get('bezel') === '1';

    UI.setup({ onDockAction: handleDockAction });
    setupKeyboardShortcuts();
    rebuildRouteSequence(SETTINGS.station, SETTINGS.branchDest);

    if (SETTINGS.mode === 'SIM') {
        state.paxLoad = generateSimPaxLoad(state.carCount);
        state.hasFullPaxLoad = true;
        state.paxIsSimulated = true;
    }

    updateAutoView(true);
    UI.render(state);
    pollLiveTrainData(true);

    window.addEventListener('pids-config-changed', onConfigChanged);

    // 1s UI + Simulation tick
    setInterval(() => {
        tickSimulation();
        updateAutoView(false);
        UI.render(state);
    }, 1000);

    // 10s Live API poll (in LIVE mode, and also refreshes real paxLoad / interchange ETAs in SIM mode)
    setInterval(() => {
        pollLiveTrainData(false);
    }, 10000);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
