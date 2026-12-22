'use strict';

import SETTINGS from './static/settings.js';
import {
    DisplayView,
    JourneyPhase,
    MapStyle,
    TRAIN_SPECIAL_MESSAGES,
    getDoorSide,
    getInterchanges,
    getRoute,
    getStation
} from './static/data.js';
import { fetchWeatherData } from './weather_controller.js';

function splitBilingual(str) {
    if (!str) return { zh: '', en: '' };
    const [zh = '', en = ''] = String(str).split('|');
    return { zh: zh.trim(), en: en.trim() };
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/* Authentic HK MTR circular red-bordered "Mind the Gap" warning icon (seen in user's photo-1.jpg) */
function renderMindGapIconSvg(mirrored = false) {
    const transform = mirrored ? ' transform="translate(64,0) scale(-1,1)"' : '';
    return `
        <svg class="gap-icon-svg" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <circle cx="32" cy="32" r="29" fill="#ffffff" stroke="#c81e2b" stroke-width="5"/>
            <g${transform}>
                <!-- Train floor left & platform right with gap -->
                <rect x="8" y="42" width="17" height="10" rx="1.5" fill="#16283f"/>
                <rect x="37" y="44" width="19" height="8" rx="1.5" fill="#16283f"/>
                <!-- Gap highlight arrows -->
                <path d="M26 49 L35 49" stroke="#c81e2b" stroke-width="2.6" stroke-linecap="round"/>
                <!-- Stepping shoe / foot over gap -->
                <path d="M22 14 L29 14 L33 32 L45 36 C47 36.7 48 38.5 47.4 40.3 C46.8 42 44.8 42.6 42.8 42 L26.5 37.5 C24.6 37 23.5 35.5 23 33.4 L22 14 Z" fill="#16283f"/>
                <!-- Caution exclamation / motion lines -->
                <path d="M38 22 L44 18 M40 27 L47 25" stroke="#c81e2b" stroke-width="2.4" stroke-linecap="round"/>
            </g>
        </svg>
    `;
}

function getDoorOpenRelationship(routeCode, stationCode, direction) {
    const openSide = getDoorSide(routeCode, stationCode, direction); // 'LEFT' | 'RIGHT' | 'BOTH'
    if (openSide === 'BOTH') {
        return {
            openSide,
            isThisSide: true,
            zh: '兩邊車門將會打開',
            en: 'Doors will open on both sides',
            topZh: '請由此門或對面車門落車',
            topEn: 'Please exit on either side'
        };
    }
    const isThisSide = openSide === SETTINGS.mountedSide;
    if (isThisSide) {
        return {
            openSide,
            isThisSide: true,
            zh: '請由此門落車',
            en: 'Please exit this side',
            topZh: '請由此門落車',
            topEn: 'Please exit this side'
        };
    }
    return {
        openSide,
        isThisSide: false,
        zh: '請往另一邊落車',
        en: 'Please exit from the opposite side',
        topZh: '請往另一邊落車',
        topEn: 'Please exit from the opposite side'
    };
}

function formatCountdownSec(sec) {
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
}

function formatEtaLabel(ttnt, phase, remainingSec = null, terminated = false) {
    if (terminated) return { zh: '已抵達終點站', en: 'Terminus' };
    if (phase === JourneyPhase.DOCKED) return { zh: '現正停靠', en: 'Now at' };
    if (phase === JourneyPhase.DEPARTING) return { zh: '正在開出', en: 'Departing' };
    if (phase === JourneyPhase.ARRIVING || ttnt <= 1 && (remainingSec == null || remainingSec <= 42)) {
        return { zh: '即將抵達', en: 'Arriving' };
    }
    if (remainingSec != null && remainingSec > 42) {
        const mmss = formatCountdownSec(remainingSec);
        return { zh: `約 ${mmss}`, en: `~${mmss}` };
    }
    return { zh: `約 ${ttnt} 分鐘`, en: `~${ttnt} min` };
}

function formatInterchangeEta(train) {
    if (!train) return '--';
    if (train.ttnt === 0) return train.timeType === 'D' ? '正在離開' : '即將抵達';
    if (train.ttnt === 1) return train.timeType === 'D' ? '正在離開' : '即將抵達';
    return `${train.ttnt} 分鐘`;
}

/**
 * Compute visible station slice for Smart Window vs Full Line DRM.
 */
function buildDisplayStops(stations, nextIndex, mapStyle) {
    const total = stations.length;
    if (mapStyle === MapStyle.FULL || total <= 9) {
        return stations.map((code, idx) => ({
            type: 'station',
            code,
            realIndex: idx,
            state: idx < nextIndex ? 'passed' : (idx === nextIndex ? 'next' : 'upcoming')
        }));
    }

    // Smart Window: show up to 2 passed stations, the next station, and up to 5 upcoming stations (+ terminus if more)
    const maxSlots = 9;
    let start = Math.max(0, nextIndex - 2);
    let end = Math.min(total - 1, start + maxSlots - 1);

    // If near the end of line, shift window left so we keep showing a full, balanced set of stops
    if (end - start + 1 < maxSlots) {
        start = Math.max(0, end - maxSlots + 1);
    }

    const items = [];
    for (let i = start; i <= end; i++) {
        // If there are remaining stations beyond window, replace second-to-last with ellipsis and last with terminus
        if (end < total - 1 && i === end - 1) {
            items.push({ type: 'ellipsis', code: '...', realIndex: -1, state: 'ellipsis' });
            items.push({
                type: 'station',
                code: stations[total - 1],
                realIndex: total - 1,
                state: 'upcoming'
            });
            break;
        }
        items.push({
            type: 'station',
            code: stations[i],
            realIndex: i,
            state: i < nextIndex ? 'passed' : (i === nextIndex ? 'next' : 'upcoming')
        });
    }
    return items;
}

class TrainPidsUI {
    constructor() {
        this.clockTimer = null;
        this.weatherTimer = null;
        this.dockHideTimer = null;
    }

    setup(handlers) {
        this.handlers = handlers;

        // Click top header bar to open Settings Overlay (same UX as mtr-pids-zh-cn)
        const headerEl = document.getElementById('train-header');
        if (headerEl) {
            headerEl.addEventListener('click', () => {
                document.getElementById('overlay')?.classList.remove('hidden');
            });
        }

        // Bind quick dock controls
        document.querySelectorAll('[data-dock-action]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const action = btn.dataset.dockAction;
                const val = btn.dataset.dockValue;
                this.handlers?.onDockAction?.(action, val);
            });
        });

        // Reveal quick dock briefly on pointer tap/move near bottom
        const stage = document.getElementById('pids-stage');
        if (stage) {
            stage.addEventListener('click', () => {
                const dock = document.getElementById('quick-dock');
                if (!dock) return;
                dock.classList.add('dock-visible');
                clearTimeout(this.dockHideTimer);
                this.dockHideTimer = setTimeout(() => {
                    dock.classList.remove('dock-visible');
                }, 4200);
            });
        }

        this.updateClock();
        this.clockTimer = setInterval(() => this.updateClock(), 1000);

        this.updateWeather();
        this.weatherTimer = setInterval(() => this.updateWeather(), 60 * 1000);
    }

    updateClock() {
        const el = document.getElementById('header-clock');
        if (!el) return;
        el.textContent = new Date().toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
            timeZone: 'Asia/Hong_Kong'
        });
    }

    async updateWeather() {
        const iconContainer = document.getElementById('weather-icon');
        const tempEl = document.getElementById('temperature');
        if (!iconContainer || !tempEl) return;

        const data = await fetchWeatherData();
        if (!data) return;

        iconContainer.innerHTML = '';
        let count = 0;
        for (const iconId of data.rhrread?.icon ?? []) {
            if (count >= 3) break;
            const img = document.createElement('img');
            img.src = `./assets/img/w_icon/${iconId}.png`;
            img.alt = '';
            iconContainer.appendChild(img);
            count++;
        }

        for (const warn of data.warning?.details ?? []) {
            const code = warn.subtype || warn.warningStatementCode;
            if (!code || code === 'CANCEL' || count >= 4) continue;
            const img = document.createElement('img');
            img.src = `./assets/img/w_icon/${code}.png`;
            img.alt = '';
            iconContainer.appendChild(img);
            count++;
        }

        if (Number.isFinite(data.avgTemp)) {
            tempEl.textContent = `${Math.round(data.avgTemp)}°C`;
        }
    }

    render(state) {
        const route = getRoute(state.route);
        const destStation = getStation(state.destCode) ?? getStation(state.stations[state.stations.length - 1]);
        const nextStation = getStation(state.stations[state.nextIndex]) ?? destStation;

        const root = document.documentElement;
        root.style.setProperty('--route-color', route.color);
        root.style.setProperty('--station-color', nextStation?.color || route.color);

        // Cabin bezel toggle
        const appShell = document.getElementById('train-pids-app');
        if (appShell) {
            appShell.classList.toggle('cabin-bezel', Boolean(SETTINGS.cabinBezel));
        }

        this.renderHeader(state, route, destStation);
        this.renderDRM(state, route, nextStation);
        this.renderArrivalScreen(state, route, nextStation, destStation);
        this.renderInterchangeBoard(state, route, nextStation);
        this.renderPaxLoad(state, route);
        this.renderSpecialBanner(state);
        this.syncActiveView(state);
        this.syncQuickDock(state);
    }

    renderHeader(state, route, destStation) {
        const header = document.getElementById('train-header');
        if (!header) return;

        header.classList.toggle('route-colored', Boolean(SETTINGS.routeColorHeader));
        header.classList.toggle('dark-text', Boolean(SETTINGS.routeColorHeader && route.darkText));

        const routeName = splitBilingual(route.name);
        const destName = splitBilingual(destStation?.name);

        const elLineZh = document.getElementById('hdr-line-zh');
        const elLineEn = document.getElementById('hdr-line-en');
        const elDestZh = document.getElementById('hdr-dest-zh');
        const elDestEn = document.getElementById('hdr-dest-en');
        const elVia = document.getElementById('hdr-via-tag');
        const elDelay = document.getElementById('hdr-delay-tag');
        const elCarBadge = document.getElementById('hdr-car-badge');
        const elCarNum = document.getElementById('hdr-car-num');
        const elCarText = document.getElementById('hdr-car-label');
        const elModePill = document.getElementById('hdr-mode-pill');
        const elModeText = document.getElementById('hdr-mode-text');
        const elWeather = document.getElementById('hdr-weather');

        if (elLineZh) elLineZh.textContent = routeName.zh;
        if (elLineEn) elLineEn.textContent = routeName.en;
        if (elDestZh) elDestZh.textContent = destName.zh;
        if (elDestEn) elDestEn.textContent = destName.en;

        if (elVia) {
            const isRac = state.route === 'EAL' && state.viaRoute === 'RAC';
            elVia.style.display = isRac ? 'inline-flex' : 'none';
        }
        if (elDelay) {
            elDelay.style.display = state.isDelay ? 'inline-flex' : 'none';
        }

        const isFirstClass = state.firstClassCar != null && SETTINGS.carNumber === state.firstClassCar;
        if (elCarBadge) elCarBadge.classList.toggle('first-class', isFirstClass);
        if (elCarNum) elCarNum.textContent = String(SETTINGS.carNumber);
        if (elCarText) {
            elCarText.textContent = isFirstClass ? '頭等 First Class' : `第 ${SETTINGS.carNumber} 卡 · Car ${SETTINGS.carNumber}`;
        }

        if (elModePill && elModeText) {
            elModePill.classList.remove('is-live', 'is-sim', 'is-offline');
            const stepText = state.stations.length > 0
                ? `${state.nextIndex + 1}/${state.stations.length}`
                : '';
            if (SETTINGS.mode === 'SIM') {
                elModePill.classList.add('is-sim');
                elModeText.textContent = state.simPaused ? `SIM · 暫停` : `SIM ${stepText}`;
            } else if (state.terminated) {
                elModePill.classList.add('is-live');
                elModeText.textContent = `已抵終點`;
            } else if (state.liveConnected) {
                elModePill.classList.add('is-live');
                elModeText.textContent = `跟車中 · ${stepText}`;
            } else {
                elModePill.classList.add('is-offline');
                elModeText.textContent = `跟車同步 · ${stepText}`;
            }
        }

        if (elWeather) {
            elWeather.classList.toggle('hidden-weather', !SETTINGS.showWeather);
        }
    }

    renderDRM(state, route, nextStation) {
        const routeName = splitBilingual(route.name);
        const nextName = splitBilingual(nextStation?.name);
        const doorInfo = getDoorOpenRelationship(state.route, nextStation?.initials, state.direction);
        const etaInfo = formatEtaLabel(state.ttnt, state.phase, state.remainingSec, state.terminated);

        const legendZh = document.getElementById('drm-legend-zh');
        const legendEn = document.getElementById('drm-legend-en');
        if (legendZh) legendZh.textContent = routeName.zh;
        if (legendEn) legendEn.textContent = routeName.en;

        // Top-right yellow exit-side capsule (Q-Train / R-Train signature)
        const capsule = document.getElementById('drm-door-capsule');
        if (capsule) {
            capsule.classList.toggle('is-this-side', doorInfo.isThisSide);
            capsule.innerHTML = `
                <span class="drm-door-capsule-zh">${escapeHtml(doorInfo.zh)}</span>
                <span class="drm-door-capsule-en">${escapeHtml(doorInfo.en)}</span>
            `;
        }

        // Route Rail
        const railWrap = document.getElementById('drm-stations-row');
        if (railWrap) {
            const stops = buildDisplayStops(state.stations, state.nextIndex, SETTINGS.mapStyle);
            const isDense = stops.length >= 13;
            railWrap.classList.toggle('is-dense', isDense);

            const n = stops.length;
            const nextPosIdx = stops.findIndex(s => s.state === 'next');
            const halfStep = n > 0 ? 50 / n : 0;
            const centerPct = (idx) => (n > 0 ? ((idx + 0.5) / n) * 100 : 50);

            const firstCenter = centerPct(0);
            const lastCenter = centerPct(n - 1);
            const nextCenter = nextPosIdx >= 0 ? centerPct(nextPosIdx) : firstCenter;
            const prevCenter = nextPosIdx > 0 ? centerPct(nextPosIdx - 1) : firstCenter;

            // Track segments: passed (first -> prev), active arrow (prev -> next), upcoming (next -> last)
            let tracksHtml = '';
            if (nextPosIdx > 0) {
                const passedWidth = Math.max(0, prevCenter - firstCenter);
                if (passedWidth > 0) {
                    tracksHtml += `<div class="drm-line-passed" style="left:${firstCenter}%;width:${passedWidth}%"></div>`;
                }
                const activeWidth = Math.max(0, nextCenter - prevCenter);
                tracksHtml += `
                    <div class="drm-line-active" style="left:${prevCenter}%;width:${activeWidth}%">
                        <span class="drm-active-arrow">→</span>
                    </div>
                `;
            }

            const upcomingWidth = Math.max(0, lastCenter - nextCenter);
            if (upcomingWidth > 0) {
                tracksHtml += `<div class="drm-line-upcoming" style="left:${nextCenter}%;width:${upcomingWidth}%"></div>`;
            } else if (nextPosIdx === 0 && n > 1) {
                tracksHtml += `<div class="drm-line-upcoming" style="left:${firstCenter}%;width:${lastCenter - firstCenter}%"></div>`;
            }

            // Station columns
            let colsHtml = '';
            for (const item of stops) {
                if (item.type === 'ellipsis') {
                    colsHtml += `
                        <div class="drm-stop state-ellipsis">
                            <div class="drm-stop-upper"></div>
                            <div class="drm-dot-anchor"><div class="drm-dot"></div></div>
                            <div class="drm-stop-lower">
                                <span class="drm-stop-zh">⋯</span>
                            </div>
                        </div>
                    `;
                    continue;
                }

                const st = getStation(item.code);
                const stName = splitBilingual(st?.name);
                const interchanges = getInterchanges(state.route, item.code);
                const dockedClass = item.state === 'next' && state.phase === JourneyPhase.DOCKED ? ' is-docked' : '';

                // Vertical colored interchange stems ABOVE station dot (authentic Q-Train / R-Train!)
                let icHtml = '';
                if (interchanges.length > 0) {
                    const visibleIc = interchanges.slice(0, 3);
                    const labelsHtml = visibleIc.map((ic) => {
                        const icRoute = ic.isLRT ? { name: '輕鐵|Light Rail' } : getRoute(ic.line);
                        const icNames = splitBilingual(icRoute.name);
                        return `
                            <div class="drm-ic-labels">
                                <span class="drm-ic-zh">${escapeHtml(icNames.zh)}</span>
                                <span class="drm-ic-en">${escapeHtml(icNames.en)}</span>
                            </div>
                        `;
                    }).join('');
                    const stemsHtml = visibleIc.map((ic) => {
                        const color = ic.isLRT ? '#d3a809' : getRoute(ic.line).color;
                        return `<span class="drm-ic-stem" style="--ic-color:${color}"></span>`;
                    }).join('');

                    icHtml = `
                        <div class="drm-ic-group">
                            ${labelsHtml}
                            <div class="drm-ic-stems">${stemsHtml}</div>
                        </div>
                    `;
                }

                const nextPillHtml = item.state === 'next'
                    ? `<span class="drm-next-pill">${escapeHtml(etaInfo.zh)}</span>`
                    : '';

                colsHtml += `
                    <div class="drm-stop state-${item.state}${dockedClass}" data-station="${escapeHtml(item.code)}">
                        <div class="drm-stop-upper">${icHtml}</div>
                        <div class="drm-dot-anchor"><div class="drm-dot"></div></div>
                        <div class="drm-stop-lower">
                            <span class="drm-stop-zh">${escapeHtml(stName.zh)}</span>
                            <span class="drm-stop-en">${escapeHtml(stName.en)}</span>
                            ${nextPillHtml}
                        </div>
                    </div>
                `;
            }

            railWrap.style.setProperty('--track-y', isDense ? '38%' : '46%');
            railWrap.innerHTML = tracksHtml + colsHtml;
        }

        // Bottom live telemetry strip (next station + platform + mini car load)
        const metaNext = document.getElementById('drm-meta-next');
        if (metaNext) {
            const phaseLabel = state.phase === JourneyPhase.DOCKED
                ? '現正停靠 Now at'
                : (state.phase === JourneyPhase.ARRIVING ? '即將抵達 Arriving' : '下一站 Next Station');
            const platHtml = state.plat
                ? `<span class="drm-meta-plat${route.darkText ? ' dark-text' : ''}">${escapeHtml(state.plat)}</span>`
                : '';
            metaNext.innerHTML = `
                <span class="drm-meta-next-badge">${phaseLabel}</span>
                <span>${escapeHtml(nextName.zh)} ${escapeHtml(nextName.en)}</span>
                ${platHtml}
                <span>· ${escapeHtml(etaInfo.zh)}</span>
            `;
        }

        // Mini paxLoad bar
        const miniPax = document.getElementById('drm-mini-pax');
        if (miniPax) {
            const count = state.carCount || route.carCount;
            const loadMap = new Map();
            if (state.hasFullPaxLoad && Array.isArray(state.paxLoad)) {
                for (const item of state.paxLoad) {
                    loadMap.set(parseInt(item.car, 10), item.availability);
                }
            }
            let html = '';
            for (let c = 1; c <= count; c++) {
                const avail = loadMap.get(c) || 'U';
                const cls = [
                    'mini-pax-cell',
                    `load-${avail}`,
                    c === 1 ? 'is-head' : '',
                    c === state.firstClassCar ? 'is-first-class' : '',
                    c === SETTINGS.carNumber ? 'is-current' : ''
                ].filter(Boolean).join(' ');
                const label = c === state.firstClassCar ? '頭' : String(c);
                html += `<span class="${cls}" title="Car ${c}">${label}</span>`;
            }
            miniPax.innerHTML = html;
        }
    }

    /**
     * Renders the iconic MTR R-Train / Q-Train Station Arrival & Mind-the-Gap Screen
     * (pixel-faithful to user's photo-1.jpg & Q-Train_door.jpg!)
     */
    renderArrivalScreen(state, route, nextStation, destStation) {
        const nextName = splitBilingual(nextStation?.name);
        const doorInfo = getDoorOpenRelationship(state.route, nextStation?.initials, state.direction);
        const etaInfo = formatEtaLabel(state.ttnt, state.phase, state.remainingSec, state.terminated);
        const isTerminus = state.nextIndex >= state.stations.length - 1 || nextStation?.initials === destStation?.initials;

        // Top subtle door-side caption (top-left of photo-1.jpg: "Please exit this side")
        const exitTag = document.getElementById('arrival-exit-tag');
        if (exitTag) {
            exitTag.className = `arrival-exit-side-tag${doorInfo.isThisSide ? '' : ' opposite'}`;
            exitTag.textContent = `${doorInfo.topZh}  ${doorInfo.topEn}`;
        }

        const topRight = document.getElementById('arrival-top-right');
        if (topRight) {
            const platText = state.plat ? `${state.plat}號月台 · Platform ${state.plat}` : '';
            topRight.textContent = [platText, `${etaInfo.zh} ${etaInfo.en}`].filter(Boolean).join('  |  ');
        }

        // Center hero: `落馬洲 ○ Lok Ma Chau`
        const heroZh = document.getElementById('arrival-hero-zh');
        const heroCircle = document.getElementById('arrival-hero-circle');
        const heroEn = document.getElementById('arrival-hero-en');

        if (heroZh) heroZh.textContent = nextName.zh;
        if (heroEn) heroEn.textContent = nextName.en;
        if (heroCircle) {
            heroCircle.className = 'arrival-hero-circle';
            if (state.phase === JourneyPhase.DEPARTING) {
                heroCircle.classList.add('filled-yellow');
            } else if (state.phase === JourneyPhase.ARRIVING || state.phase === JourneyPhase.CRUISING) {
                heroCircle.classList.add('flashing');
            }
            // DOCKED => hollow ring `○`, matching photo-1.jpg!
        }

        // Live interchange chips beneath station hero (when next station is an interchange)
        const icStrip = document.getElementById('arrival-ic-strip');
        if (icStrip) {
            if (!SETTINGS.showInterchangeEta || !state.interchangeSchedules || state.interchangeSchedules.length === 0) {
                icStrip.innerHTML = '';
                icStrip.style.display = 'none';
            } else {
                icStrip.style.display = 'flex';
                icStrip.innerHTML = state.interchangeSchedules.slice(0, 3).map((ic) => {
                    const icName = splitBilingual(ic.name);
                    let trainsHtml = '';
                    if (ic.isLRT) {
                        trainsHtml = `<span class="arrival-ic-eta-pill">轉乘輕鐵 Light Rail</span>`;
                    } else if (ic.trains && ic.trains.length > 0) {
                        trainsHtml = ic.trains.slice(0, 2).map((t) => {
                            const dName = splitBilingual(t.destStation?.name || t.dest);
                            return `
                                <span class="arrival-ic-eta-pill">
                                    <span>往${escapeHtml(dName.zh)}</span>
                                    <span class="arrival-ic-eta-time">${escapeHtml(formatInterchangeEta(t))}</span>
                                </span>
                            `;
                        }).join('');
                    } else {
                        trainsHtml = `<span class="arrival-ic-eta-pill">轉乘 Interchange</span>`;
                    }
                    return `
                        <div class="arrival-ic-chip" style="--ic-color:${ic.color}">
                            <span class="arrival-ic-line">${escapeHtml(icName.zh)}</span>
                            <div class="arrival-ic-etas">${trainsHtml}</div>
                        </div>
                    `;
                }).join('');
            }
        }

        // Bottom iconic yellow safety strip (photo-1.jpg vs Q-Train_door.jpg!)
        const strip = document.getElementById('arrival-yellow-strip');
        if (strip) {
            if (state.phase === JourneyPhase.DEPARTING) {
                // Q-Train_door.jpg: solid yellow strip "請勿靠近車門 Please stand back from the doors"
                strip.className = 'arrival-yellow-strip no-icons';
                strip.innerHTML = `
                    <div class="arrival-strip-text">
                        <span class="arrival-strip-zh">請勿靠近車門</span>
                        <span class="arrival-strip-en">Please stand back from the doors</span>
                    </div>
                `;
            } else if (isTerminus && state.phase === JourneyPhase.DOCKED) {
                strip.className = 'arrival-yellow-strip';
                strip.innerHTML = `
                    ${renderMindGapIconSvg(false)}
                    <div class="arrival-strip-text">
                        <span class="arrival-strip-zh">請小心月台空隙 · 終點站請落車</span>
                        <span class="arrival-strip-en">Please mind the gap · Terminus</span>
                    </div>
                    ${renderMindGapIconSvg(true)}
                `;
            } else {
                // photo-1.jpg exact match: two circular red-ringed mind-the-gap icons + "請小心月台空隙 Please mind the gap"
                strip.className = 'arrival-yellow-strip';
                strip.innerHTML = `
                    ${renderMindGapIconSvg(false)}
                    <div class="arrival-strip-text">
                        <span class="arrival-strip-zh">請小心月台空隙</span>
                        <span class="arrival-strip-en">Please mind the gap</span>
                    </div>
                    ${renderMindGapIconSvg(true)}
                `;
            }
        }
    }

    renderInterchangeBoard(state, route, nextStation) {
        const nextName = splitBilingual(nextStation?.name);
        const titleZh = document.getElementById('ic-board-zh');
        const titleEn = document.getElementById('ic-board-en');
        const grid = document.getElementById('ic-board-grid');
        if (!grid) return;

        const list = state.interchangeSchedules ?? [];
        if (list.length > 0) {
            if (titleZh) titleZh.textContent = `${nextName.zh} · 轉乘列車實時資訊`;
            if (titleEn) titleEn.textContent = `${nextName.en} · Live Interchange Connections`;

            grid.innerHTML = list.map((ic) => {
                const icName = splitBilingual(ic.name);
                const walkBadge = ic.walk ? `<span class="ic-walk-pill">步行轉乘 Walking</span>` : '';
                let rowsHtml = '';
                if (ic.isLRT) {
                    rowsHtml = `
                        <div class="ic-train-item">
                            <div class="ic-train-left">
                                <span class="ic-train-dest-zh">可轉乘輕鐵路綫</span>
                                <span class="ic-train-dest-en">Interchange to Light Rail</span>
                            </div>
                        </div>
                    `;
                } else if (ic.trains.length === 0) {
                    rowsHtml = `
                        <div class="ic-train-item">
                            <div class="ic-train-left">
                                <span class="ic-train-dest-zh">暫無班次資料</span>
                                <span class="ic-train-dest-en">No live trains available</span>
                            </div>
                        </div>
                    `;
                } else {
                    rowsHtml = ic.trains.map((t) => {
                        const dest = splitBilingual(t.destStation?.name || t.dest);
                        const etaStr = formatInterchangeEta(t);
                        const imminent = t.ttnt <= 1 ? ' imminent' : '';
                        const darkTxt = ic.darkText ? ' dark-text' : '';
                        return `
                            <div class="ic-train-item">
                                <div class="ic-train-left">
                                    <span class="ic-plat-badge${darkTxt}">${escapeHtml(t.plat || '-')}</span>
                                    <div>
                                        <span class="ic-train-dest-zh">往 ${escapeHtml(dest.zh)}</span>
                                        <span class="ic-train-dest-en">To ${escapeHtml(dest.en)}</span>
                                    </div>
                                </div>
                                <span class="ic-train-min${imminent}">${escapeHtml(etaStr)}</span>
                            </div>
                        `;
                    }).join('');
                }

                return `
                    <article class="ic-line-card" style="--ic-color:${ic.color}">
                        <div class="ic-line-card-head">
                            <div>
                                <span class="ic-line-name-zh">${escapeHtml(icName.zh)}</span>
                                <span class="ic-line-name-en">${escapeHtml(icName.en)}</span>
                            </div>
                            ${walkBadge}
                        </div>
                        <div class="ic-train-list">${rowsHtml}</div>
                    </article>
                `;
            }).join('');
        } else {
            // Non-interchange station: show upcoming stops with estimated arrival minutes
            if (titleZh) titleZh.textContent = '前方途經車站';
            if (titleEn) titleEn.textContent = 'Upcoming Stations';

            const upcoming = state.stations.slice(state.nextIndex, state.nextIndex + 6);
            const stepMin = Math.max(1, Math.round((route.avgRunSeconds || 120) / 60));
            const baseMin = Math.max(0, state.ttnt || 0);

            grid.innerHTML = upcoming.map((code, idx) => {
                const st = getStation(code);
                const stName = splitBilingual(st?.name);
                const etaMin = baseMin + idx * stepMin;
                const icList = getInterchanges(state.route, code);
                const icBadges = icList.map((ic) => {
                    const r = ic.isLRT ? { name: '輕鐵|LRT', color: '#d3a809' } : getRoute(ic.line);
                    return `<span class="ic-walk-pill" style="background:${r.color};color:${r.darkText ? '#0d1d30' : '#fff'}">${escapeHtml(splitBilingual(r.name).zh)}</span>`;
                }).join(' ');
                return `
                    <article class="ic-line-card" style="--ic-color:${st?.color || route.color}">
                        <div class="ic-line-card-head">
                            <div>
                                <span class="ic-line-name-zh">${escapeHtml(stName.zh)}</span>
                                <span class="ic-line-name-en">${escapeHtml(stName.en)}</span>
                            </div>
                            <span class="ic-train-min${etaMin <= 1 ? ' imminent' : ''}">${etaMin <= 1 ? '即將抵達' : `約 ${etaMin} 分鐘`}</span>
                        </div>
                        ${icBadges ? `<div style="display:flex;gap:6px;flex-wrap:wrap">${icBadges}</div>` : ''}
                    </article>
                `;
            }).join('');
        }
    }

    renderPaxLoad(state, route) {
        const consist = document.getElementById('pax-consist');
        const note = document.getElementById('pax-source-note');
        if (!consist) return;

        const carCount = state.carCount || route.carCount;
        const loadMap = new Map();
        if (state.hasFullPaxLoad && Array.isArray(state.paxLoad)) {
            for (const item of state.paxLoad) {
                loadMap.set(parseInt(item.car, 10), item.availability);
            }
        }

        let html = '';
        for (let car = 1; car <= carCount; car++) {
            const avail = loadMap.get(car);
            const hasLoad = avail === 'L' || avail === 'M' || avail === 'H';
            const imgKey = hasLoad ? avail : 'L';
            const imgFile = car === 1 ? `./assets/img/pax/Pax${imgKey}H.png` : `./assets/img/pax/Pax${imgKey}.png`;
            const isCurrent = car === SETTINGS.carNumber;
            const isFirstClass = state.firstClassCar != null && car === state.firstClassCar;

            const hereHtml = isCurrent
                ? `<div class="pax-here-badge">你在這裏 · Here</div>`
                : `<div class="pax-here-empty"></div>`;

            const numHtml = isFirstClass
                ? `<div class="pax-fc"><span class="pax-fc-zh">頭等</span><span class="pax-fc-en">First Class</span></div>`
                : `<span class="pax-num">${car}</span>`;

            html += `
                <div class="pax-car${car === 1 ? ' is-head' : ''}${isCurrent ? ' is-current' : ''}">
                    ${hereHtml}
                    <div class="pax-img-frame">
                        <img class="pax-img${hasLoad ? '' : ' is-unknown'}" src="${imgFile}" alt="Car ${car}">
                    </div>
                    ${numHtml}
                </div>
            `;
        }
        consist.innerHTML = html;

        if (note) {
            if (state.hasFullPaxLoad) {
                note.textContent = SETTINGS.mode === 'SIM' && state.paxIsSimulated
                    ? '模擬載客量數據 · Simulated car loading'
                    : '實時載客量 · mtr-paxload-proxy.oliviar.workers.dev';
            } else {
                note.textContent = '此路綫或班次暫未提供實時載客量資料 · Car loading unavailable';
            }
        }
    }

    renderSpecialBanner(state) {
        const banner = document.getElementById('special-banner');
        if (!banner) return;

        const msg = TRAIN_SPECIAL_MESSAGES.find(m => m.id === SETTINGS.adhoc);
        if (!msg || msg.id === 'NONE') {
            banner.className = '';
            banner.innerHTML = '';
            return;
        }

        banner.className = `visible tone-${msg.tone}`;
        banner.innerHTML = `
            <div class="special-zh">${escapeHtml(msg.zh)}</div>
            <div class="special-en">${escapeHtml(msg.en)}</div>
        `;
    }

    syncActiveView(state) {
        const views = {
            [DisplayView.DRM]: document.getElementById('view-drm'),
            [DisplayView.NEXT_STATION]: document.getElementById('view-arrival'),
            [DisplayView.INTERCHANGE]: document.getElementById('view-interchange'),
            [DisplayView.PAX_LOAD]: document.getElementById('view-pax')
        };

        for (const [key, el] of Object.entries(views)) {
            if (!el) continue;
            el.classList.toggle('active', state.activeView === key);
        }
    }

    syncQuickDock(state) {
        document.querySelectorAll('[data-dock-action="view"]').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.dockValue === SETTINGS.displayView);
        });
        const bezelBtn = document.querySelector('[data-dock-action="bezel"]');
        if (bezelBtn) {
            bezelBtn.classList.toggle('active', Boolean(SETTINGS.cabinBezel));
        }
        const pauseBtn = document.querySelector('[data-dock-action="toggle-pause"]');
        if (pauseBtn) {
            pauseBtn.style.display = SETTINGS.mode === 'SIM' ? 'inline-flex' : 'none';
            pauseBtn.textContent = state.simPaused ? '▶ 繼續' : '⏸ 暫停';
        }
    }
}

export default new TrainPidsUI();
