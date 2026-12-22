'use strict';

import SETTINGS from './static/settings.js';
import {
    DisplayView,
    JourneyPhase,
    getDefaultDestForDirection,
    getDirectionalInterchanges,
    getRoute,
    getStationSequence
} from './static/data.js';
import { fetchInterchangeSchedules } from './train_api.js';
import { LiveTrainFollower } from './train_tracker.js';
import { save, sanitizeCarNumber } from './local_storage.js';
import UI from './train_ui.js';

const AUTO_CYCLE_MS = {
    [DisplayView.DRM]: 13000,
    [DisplayView.PAX_LOAD]: 7000,
    [DisplayView.INTERCHANGE]: 7500,
    [DisplayView.NEXT_STATION]: 9000
};

const follower = new LiveTrainFollower();

const state = {
    route: SETTINGS.route,
    direction: SETTINGS.direction,
    destCode: '',
    viaRoute: '',
    stations: [],
    nextIndex: 1,
    phase: JourneyPhase.CRUISING,
    ttnt: 2,
    remainingSec: 120,
    progressRatio: 0,
    plat: '1',
    paxLoad: null,
    hasFullPaxLoad: false,
    paxIsSimulated: false,
    carCount: 8,
    firstClassCar: null,
    isDelay: false,
    liveConnected: false,
    apiSource: null,
    terminated: false,
    statusNote: '',
    isZoomIntro: false,
    zoomIntroUntilMs: 0,
    interchangeSchedules: [],
    activeView: DisplayView.DRM,
    lastViewSwitchAt: Date.now(),
    // Simulation state
    simPaused: false,
    simElapsedSec: 0,
    manualPhaseOverride: null
};

let opSeq = 0;
let lastInterchangeKey = '';
let pollInFlight = false;

function applySnapshot(snap) {
    state.route = snap.route;
    state.direction = snap.direction;
    state.destCode = snap.destCode;
    state.viaRoute = snap.viaRoute;
    state.stations = snap.stations;
    state.nextIndex = snap.nextIndex;
    if (!state.manualPhaseOverride) {
        state.phase = snap.phase;
    }
    state.ttnt = snap.ttnt;
    state.remainingSec = snap.remainingSec;
    state.progressRatio = snap.progressRatio;
    state.plat = snap.plat;
    state.paxLoad = snap.paxLoad;
    state.hasFullPaxLoad = snap.hasFullPaxLoad;
    state.paxIsSimulated = false;
    state.carCount = snap.carCount;
    state.firstClassCar = snap.firstClassCar;
    state.isDelay = snap.isDelay;
    state.liveConnected = snap.liveConnected;
    state.apiSource = snap.apiSource;
    state.terminated = snap.terminated;
    state.statusNote = snap.statusNote;
    SETTINGS.carNumber = sanitizeCarNumber(SETTINGS.carNumber, snap.route);
}

const FINAL_APPROACH_SEC = 18;

function rebuildSimSequence(preferredStation = SETTINGS.station, preferredDest = SETTINGS.branchDest, viaRoute = state.viaRoute || '') {
    const route = getRoute(SETTINGS.route);
    const dest = preferredDest || getDefaultDestForDirection(SETTINGS.route, SETTINGS.direction);
    const effectiveVia = (viaRoute || (preferredStation === 'RAC' ? 'RAC' : '')).toUpperCase();
    const seq = getStationSequence(SETTINGS.route, SETTINGS.direction, dest, effectiveVia, preferredStation);

    state.route = SETTINGS.route;
    state.direction = SETTINGS.direction;
    state.viaRoute = effectiveVia;
    state.stations = seq;
    state.destCode = seq[seq.length - 1];
    state.carCount = route.carCount;
    state.firstClassCar = route.firstClassCar ? route.firstClassCar[SETTINGS.direction] ?? null : null;
    state.terminated = false;
    SETTINGS.carNumber = sanitizeCarNumber(SETTINGS.carNumber, SETTINGS.route);

    let idx = seq.indexOf(preferredStation);
    if (idx < 0) idx = Math.min(1, seq.length - 1);
    state.nextIndex = idx;
}

function generateSimPaxLoad(carCount) {
    const levels = ['L', 'L', 'M', 'M', 'M', 'H'];
    const arr = [];
    for (let c = 1; c <= carCount; c++) {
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

    const interchanges = getDirectionalInterchanges(state.route, state.direction, nextStationCode);
    if (interchanges.length === 0) {
        state.interchangeSchedules = [];
        lastInterchangeKey = '';
        return;
    }

    const key = `${state.route}-${state.direction}-${nextStationCode}`;
    if (!force && key === lastInterchangeKey && state.interchangeSchedules.length > 0) {
        return;
    }
    lastInterchangeKey = key;

    const mySeq = opSeq;
    const results = await fetchInterchangeSchedules(state.route, nextStationCode, state.direction);
    if (mySeq !== opSeq) return;
    state.interchangeSchedules = results;
    UI.render(state);
}

async function startLiveFollowing() {
    const mySeq = ++opSeq;
    state.manualPhaseOverride = null;
    const snap = await follower.board(
        SETTINGS.route,
        SETTINGS.direction,
        SETTINGS.station,
        SETTINGS.selectedTrainIndex || 0,
        SETTINGS.branchDest || ''
    );
    if (mySeq !== opSeq) return;

    applySnapshot(snap);
    updateAutoView(true);
    UI.render(state);
    await refreshInterchangesIfNeeded(true);
}

async function pollLiveFollower(force = false) {
    if (SETTINGS.mode !== 'LIVE' || pollInFlight) return;
    const mySeq = opSeq;
    pollInFlight = true;
    try {
        const { snapshot, stationChanged } = await follower.poll(force);
        if (mySeq !== opSeq) return;

        applySnapshot(snapshot);
        if (stationChanged) {
            state.manualPhaseOverride = null;
            state.zoomIntroUntilMs = Date.now() + 5500;
            state.isZoomIntro = true;
            SETTINGS.station = state.stations[state.nextIndex];
            save();
            window.dispatchEvent(new CustomEvent('train-state-synced'));
            updateAutoView(true);
            await refreshInterchangesIfNeeded(true);
        } else {
            updateAutoView(false);
        }
        UI.render(state);
    } finally {
        pollInFlight = false;
    }
}

function tickSimulation() {
    if (SETTINGS.mode !== 'SIM' || state.simPaused || state.manualPhaseOverride) return;

    const speed = Math.max(1, Number(SETTINGS.simSpeed) || 1);
    state.simElapsedSec += speed;

    if (state.simElapsedSec < 5) {
        // Phase 1: 5-station Zoomed Departure view (clean, no top/bottom chrome)
        state.phase = JourneyPhase.CRUISING;
        state.isZoomIntro = true;
        state.zoomIntroUntilMs = Date.now() + 2000;
        state.remainingSec = Math.max(60, Math.round((16 - state.simElapsedSec) * 8));
        state.ttnt = Math.ceil(state.remainingSec / 60);
    } else if (state.simElapsedSec < 16) {
        // Phase 2: Mid-journey Full-Line DRM (100% clean, zero bottom bar)
        state.phase = JourneyPhase.CRUISING;
        state.isZoomIntro = false;
        state.zoomIntroUntilMs = 0;
        state.remainingSec = Math.max(45, Math.round((16 - state.simElapsedSec) * 8));
        state.ttnt = Math.ceil(state.remainingSec / 60);
    } else if (state.simElapsedSec < 24) {
        // Phase 3a: Early Approaching — stays on Full-Line DRM WITH #07233a dark navy bar!
        state.phase = JourneyPhase.ARRIVING;
        state.isZoomIntro = false;
        state.remainingSec = Math.max(20, Math.round(35 - (state.simElapsedSec - 16) * 2));
        state.ttnt = 1;
    } else if (state.simElapsedSec < 30) {
        // Phase 3b: Final Approach — switches to #view-arrival with flashing yellow/white circle
        state.phase = JourneyPhase.ARRIVING;
        state.isZoomIntro = false;
        state.remainingSec = Math.max(11, Math.round(17 - (state.simElapsedSec - 24)));
        state.ttnt = 1;
    } else if (state.simElapsedSec < 37) {
        // Phase 4: Docked at platform — solid white hollow circle + plain black exit text
        state.phase = JourneyPhase.DOCKED;
        state.isZoomIntro = false;
        state.remainingSec = 0;
        state.ttnt = 0;
    } else if (state.simElapsedSec < 42) {
        // Phase 5: Doors closing — yellow strip switches to "請勿靠近車門"
        state.phase = JourneyPhase.DEPARTING;
        state.isZoomIntro = false;
        state.remainingSec = 0;
        state.ttnt = 0;
    } else {
        state.simElapsedSec = 0;
        if (state.nextIndex < state.stations.length - 1) {
            state.nextIndex += 1;
        } else {
            SETTINGS.direction = SETTINGS.direction === 'UP' ? 'DOWN' : 'UP';
            state.direction = SETTINGS.direction;
            rebuildSimSequence(null, '');
            state.nextIndex = Math.min(1, state.stations.length - 1);
        }
        SETTINGS.station = state.stations[state.nextIndex];
        state.phase = JourneyPhase.CRUISING;
        state.isZoomIntro = true;
        state.zoomIntroUntilMs = Date.now() + 5500;
        state.remainingSec = 120;
        state.ttnt = 2;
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

    // Authentic MTR R-Train / Q-Train LCD transition sequence:
    // 1) Departing previous station (isZoomIntro): locked on Mode A 5-Station Zoomed DRM
    // 2) Cruising: cycles Mode B Full-Line DRM -> Pax Load -> Interchange
    // 3) Early Approaching (ARRIVING, remainingSec > 18s): stays on Mode B Full-Line DRM WITH dark navy bar
    // 4) Final Approach (ARRIVING, remainingSec <= 18s) -> DOCKED -> DEPARTING: full-screen Arrival Screen
    if (state.phase === JourneyPhase.DOCKED || state.phase === JourneyPhase.DEPARTING) {
        state.activeView = DisplayView.NEXT_STATION;
        state.lastViewSwitchAt = Date.now();
        return;
    }

    if (state.phase === JourneyPhase.ARRIVING) {
        state.activeView = (state.remainingSec > FINAL_APPROACH_SEC)
            ? DisplayView.DRM
            : DisplayView.NEXT_STATION;
        state.lastViewSwitchAt = Date.now();
        return;
    }

    if (state.isZoomIntro) {
        state.activeView = DisplayView.DRM;
        state.lastViewSwitchAt = Date.now();
        return;
    }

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

async function stepStation(delta) {
    const target = Math.max(0, Math.min(state.stations.length - 1, state.nextIndex + delta));
    if (target === state.nextIndex) return;
    state.manualPhaseOverride = null;
    state.isZoomIntro = true;
    state.zoomIntroUntilMs = Date.now() + 5000;
    SETTINGS.station = state.stations[target];
    save();
    window.dispatchEvent(new CustomEvent('train-state-synced'));

    if (SETTINGS.mode === 'LIVE') {
        const mySeq = ++opSeq;
        const snap = await follower.jumpToIndex(target);
        if (mySeq !== opSeq) return;
        applySnapshot(snap);
        updateAutoView(true);
        UI.render(state);
        await refreshInterchangesIfNeeded(true);
    } else {
        state.nextIndex = target;
        state.simElapsedSec = 0;
        state.phase = JourneyPhase.CRUISING;
        state.remainingSec = 110;
        state.ttnt = 2;
        updateAutoView(true);
        UI.render(state);
        await refreshInterchangesIfNeeded(true);
    }
}

async function boardReturnTrip() {
    const currentSta = state.stations[state.nextIndex] || SETTINGS.station;
    SETTINGS.direction = SETTINGS.direction === 'UP' ? 'DOWN' : 'UP';
    SETTINGS.station = currentSta;
    SETTINGS.branchDest = '';
    SETTINGS.selectedTrainIndex = 0;
    save();
    window.dispatchEvent(new CustomEvent('train-state-synced'));
    await onJourneyConfigChanged();
}

function cycleManualPhase() {
    const steps = [
        { phase: JourneyPhase.CRUISING, ttnt: 2, remainingSec: 110 },
        { phase: JourneyPhase.ARRIVING, ttnt: 1, remainingSec: 28 }, // Early Approach: DRM + Dark Navy Bar
        { phase: JourneyPhase.ARRIVING, ttnt: 1, remainingSec: 14 }, // Final Approach: Arrival Screen
        { phase: JourneyPhase.DOCKED, ttnt: 0, remainingSec: 0 },
        { phase: JourneyPhase.DEPARTING, ttnt: 0, remainingSec: 0 }
    ];

    let curStepIdx = 0;
    if (state.phase === JourneyPhase.CRUISING) curStepIdx = 0;
    else if (state.phase === JourneyPhase.ARRIVING) curStepIdx = state.remainingSec > FINAL_APPROACH_SEC ? 1 : 2;
    else if (state.phase === JourneyPhase.DOCKED) curStepIdx = 3;
    else if (state.phase === JourneyPhase.DEPARTING) curStepIdx = 4;

    const next = steps[(curStepIdx + 1) % steps.length];
    state.phase = next.phase;
    state.manualPhaseOverride = next.phase;
    state.isZoomIntro = false;
    state.zoomIntroUntilMs = 0;
    state.ttnt = next.ttnt;
    state.remainingSec = next.remainingSec;

    updateAutoView(true);
    UI.render(state);
}

function handleDockAction(action, value) {
    if (action === 'prev-station') {
        stepStation(-1);
    } else if (action === 'next-station') {
        stepStation(1);
    } else if (action === 'return-trip') {
        boardReturnTrip();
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
            if (e.key === 'Escape') overlay.classList.add('hidden');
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
        else if (e.key.toLowerCase() === 'r') boardReturnTrip();
        else if (e.key.toLowerCase() === 'z') {
            state.isZoomIntro = !state.isZoomIntro;
            state.zoomIntroUntilMs = state.isZoomIntro ? Date.now() + 60000 : 0;
            UI.render(state);
        }
        else if (e.key.toLowerCase() === 'b') handleDockAction('bezel');
        else if (e.key.toLowerCase() === 's' || e.key === ',') handleDockAction('settings');
    });
}

async function onJourneyConfigChanged() {
    state.manualPhaseOverride = null;
    state.simElapsedSec = 0;
    state.isZoomIntro = false;
    state.zoomIntroUntilMs = 0;

    if (SETTINGS.mode === 'LIVE') {
        await startLiveFollowing();
    } else {
        rebuildSimSequence(SETTINGS.station, SETTINGS.branchDest);
        state.paxLoad = generateSimPaxLoad(state.carCount);
        state.hasFullPaxLoad = true;
        state.paxIsSimulated = true;
        state.phase = JourneyPhase.CRUISING;
        state.isZoomIntro = true;
        state.zoomIntroUntilMs = Date.now() + 5000;
        state.remainingSec = 110;
        state.ttnt = 2;
        updateAutoView(true);
        UI.render(state);
        await refreshInterchangesIfNeeded(true);
    }
}

function onDisplayConfigChanged() {
    updateAutoView(true);
    UI.render(state);
}

function init() {
    const params = new URL(document.location).searchParams;
    if (params.has('debug')) SETTINGS.debugMode = true;
    if (params.has('route')) SETTINGS.route = params.get('route').toUpperCase();
    if (params.has('sta')) SETTINGS.station = params.get('sta').toUpperCase();
    if (params.has('dir')) SETTINGS.direction = params.get('dir').toUpperCase();
    if (params.has('branch')) SETTINGS.branchDest = params.get('branch').toUpperCase();
    if (params.has('side')) SETTINGS.mountedSide = params.get('side').toUpperCase();
    if (params.has('mode')) SETTINGS.mode = params.get('mode').toUpperCase();
    if (params.has('view')) SETTINGS.displayView = params.get('view').toUpperCase();
    if (params.has('adhoc')) SETTINGS.adhoc = params.get('adhoc').toUpperCase();
    if (params.has('car')) SETTINGS.carNumber = sanitizeCarNumber(params.get('car'), SETTINGS.route);
    if (params.has('via')) state.viaRoute = params.get('via').toUpperCase();
    if (params.has('train')) SETTINGS.selectedTrainIndex = Math.max(0, parseInt(params.get('train'), 10) || 0);
    if (params.has('bezel')) SETTINGS.cabinBezel = params.get('bezel') === '1';
    const zoomParam = params.has('zoom') ? params.get('zoom') : null;
    const remParam = params.has('rem') ? Math.max(0, parseInt(params.get('rem'), 10) || 0) : null;
    const initialPhaseParam = params.has('phase') ? params.get('phase').toUpperCase() : null;
    const validInitialPhase = initialPhaseParam && Object.values(JourneyPhase).includes(initialPhaseParam)
        ? initialPhaseParam
        : null;

    UI.setup({ onDockAction: handleDockAction });
    setupKeyboardShortcuts();
    window.dispatchEvent(new CustomEvent('train-state-synced'));

    // Start immediately
    onJourneyConfigChanged().then(() => {
        let needsRerender = false;
        if (validInitialPhase) {
            state.phase = validInitialPhase;
            state.manualPhaseOverride = validInitialPhase;
            state.isZoomIntro = false;
            state.zoomIntroUntilMs = 0;
            if (remParam != null) {
                state.remainingSec = remParam;
            } else if (validInitialPhase === JourneyPhase.ARRIVING) {
                state.remainingSec = 28;
                state.ttnt = 1;
            } else if (validInitialPhase === JourneyPhase.DOCKED || validInitialPhase === JourneyPhase.DEPARTING) {
                state.remainingSec = 0;
                state.ttnt = 0;
            }
            needsRerender = true;
        }
        if (zoomParam !== null) {
            state.isZoomIntro = zoomParam === '1';
            state.zoomIntroUntilMs = state.isZoomIntro ? Date.now() + 60000 : 0;
            needsRerender = true;
        }
        if (needsRerender) {
            updateAutoView(true);
            UI.render(state);
        }
    });

    window.addEventListener('pids-journey-changed', () => { onJourneyConfigChanged(); });
    window.addEventListener('pids-display-changed', () => { onDisplayConfigChanged(); });

    // 1-second tick for real-time sub-minute countdown + automatic door cycle & handover
    setInterval(() => {
        if (SETTINGS.mode === 'LIVE') {
            if (state.isZoomIntro && state.zoomIntroUntilMs > 0 && Date.now() >= state.zoomIntroUntilMs) {
                state.isZoomIntro = false;
                state.zoomIntroUntilMs = 0;
            }
            if (!state.manualPhaseOverride) {
                const { needImmediatePoll } = follower.tick();
                applySnapshot(follower.getSnapshot());
                if (needImmediatePoll) {
                    pollLiveFollower(true);
                }
            }
        } else {
            tickSimulation();
        }
        updateAutoView(false);
        UI.render(state);
    }, 1000);

    // 8-second multi-station live train correlation poll
    setInterval(() => {
        if (SETTINGS.mode === 'LIVE') {
            pollLiveFollower(false);
        }
    }, 8000);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
