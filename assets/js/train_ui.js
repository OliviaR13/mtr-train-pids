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
    if (phase === JourneyPhase.ARRIVING || (ttnt <= 1 && (remainingSec == null || remainingSec <= 42))) {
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
    if (train.ttnt <= 1) return train.timeType === 'D' ? '正在離開' : '即將抵達';
    return `${train.ttnt} 分鐘`;
}

/* Authentic HK MTR circular red-bordered "Mind the Gap" warning icon (from photo-1.jpg & uploaded video) */
function renderMindGapIconSvg(mirrored = false) {
    const transform = mirrored ? ' transform="translate(64,0) scale(-1,1)"' : '';
    return `
        <svg class="gap-icon-svg" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <circle cx="32" cy="32" r="29" fill="#ffffff" stroke="#c81e2b" stroke-width="5"/>
            <g${transform}>
                <rect x="8" y="42" width="17" height="10" rx="1.5" fill="#16283f"/>
                <rect x="37" y="44" width="19" height="8" rx="1.5" fill="#16283f"/>
                <path d="M26 49 L35 49" stroke="#c81e2b" stroke-width="2.6" stroke-linecap="round"/>
                <path d="M22 14 L29 14 L33 32 L45 36 C47 36.7 48 38.5 47.4 40.3 C46.8 42 44.8 42.6 42.8 42 L26.5 37.5 C24.6 37 23.5 35.5 23 33.4 L22 14 Z" fill="#16283f"/>
                <path d="M38 22 L44 18 M40 27 L47 25" stroke="#c81e2b" stroke-width="2.4" stroke-linecap="round"/>
            </g>
        </svg>
    `;
}

function getDoorOpenRelationship(routeCode, stationCode, direction) {
    const openSide = getDoorSide(routeCode, stationCode, direction);
    if (openSide === 'BOTH') {
        return {
            isThisSide: true,
            zh: '兩邊車門將會打開',
            en: 'Doors will open on both sides'
        };
    }
    const isThisSide = openSide === SETTINGS.mountedSide;
    if (isThisSide) {
        return {
            isThisSide: true,
            zh: '請由此門落車',
            en: 'Please exit this side'
        };
    }
    return {
        isThisSide: false,
        zh: '請往另一邊落車',
        en: 'Please exit from the opposite side'
    };
}

/**
 * Helper to draw an SVG bilingual station label cleanly below a coordinate (x, y).
 */
function svgStationLabel(x, y, code, isPassed, zhSize, enSize, anchor = 'middle') {
    const st = getStation(code);
    const { zh, en } = splitBilingual(st?.name || code);
    const passedCls = isPassed ? ' svg-passed' : '';
    return `
        <text x="${x}" y="${y}" text-anchor="${anchor}" class="svg-zh${passedCls}" font-size="${zhSize}">${escapeHtml(zh)}</text>
        <text x="${x}" y="${y + Math.round(enSize * 1.32)}" text-anchor="${anchor}" class="svg-en${passedCls}" font-size="${enSize}">${escapeHtml(en)}</text>
    `;
}

/**
 * Helper to draw authentic vertical colored interchange stem(s) rising UP from (x, trackY).
 */
function svgInterchangeStems(x, trackY, routeCode, code, isPassed, isZoom) {
    const interchanges = getInterchanges(routeCode, code);
    if (interchanges.length === 0) return '';

    const visible = interchanges.slice(0, 3);
    const stemW = isZoom ? 14 : 9;
    const stemH = isZoom ? 44 : 30;
    const gap = isZoom ? 4 : 3;
    const totalW = visible.length * stemW + (visible.length - 1) * gap;
    const startX = x - totalW / 2;
    const stemTop = trackY - stemH - (isZoom ? 10 : 6);
    const opacity = isPassed ? 0.35 : 1;

    let stems = '';
    visible.forEach((ic, idx) => {
        const color = ic.isLRT ? '#d3a809' : getRoute(ic.line).color;
        const sx = startX + idx * (stemW + gap);
        stems += `<rect x="${sx}" y="${stemTop}" width="${stemW}" height="${stemH}" rx="${stemW / 2}" fill="${color}"/>`;
    });

    // Bilingual label stack above stem (extra spacing when 3 lines stack, e.g. Admiralty!)
    const multi = visible.length >= 3;
    const zhSize = isZoom ? (multi ? 13 : 15) : (multi ? 9.5 : 11);
    const enSize = isZoom ? (multi ? 9.5 : 11) : (multi ? 7 : 8);
    const lineStep = isZoom ? (multi ? 26 : 29) : (multi ? 20 : 22);
    let labels = '';
    visible.forEach((ic, idx) => {
        const icRoute = ic.isLRT ? { name: '輕鐵|Light Rail' } : getRoute(ic.line);
        const { zh, en } = splitBilingual(icRoute.name);
        const baseY = stemTop - 6 - (visible.length - 1 - idx) * lineStep;
        labels += `
            <text x="${x}" y="${baseY - enSize - 2}" text-anchor="middle" class="svg-ic-zh" font-size="${zhSize}">${escapeHtml(zh)}</text>
            <text x="${x}" y="${baseY}" text-anchor="middle" class="svg-ic-en" font-size="${enSize}">${escapeHtml(en)}</text>
        `;
    });

    return `<g opacity="${opacity}">${stems}${labels}</g>`;
}

/**
 * Draws an animated crisp moving arrow `→` at (cx, cy).
 * Outer <g> positions on the track; inner <g class="svg-arrow-anim"> animates relative translateX.
 */
function svgDirectionArrow(cx, cy, color = '#4b5563', scale = 1) {
    return `
        <g transform="translate(${cx},${cy}) scale(${scale})">
            <g class="svg-arrow-anim">
                <path d="M-11,0 L7,0 M2,-6 L9,0 L2,6" fill="none" stroke="${color}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
            </g>
        </g>
    `;
}

/**
 * Draws the East Rail Line Racecourse (馬場 只限賽馬日) curved bypass arc between SHT and UNI above FOT.
 */
function svgRacecourseArc(xSht, xFot, xUni, trackY, viaRac, isPassedAll, isZoom) {
    const arcY = trackY - (isZoom ? 66 : 48);
    const strokeW = isZoom ? 10 : 7;
    const activeColor = '#53b7e8';
    const passedColor = '#b0b8c1';
    const strokeCol = isPassedAll ? passedColor : activeColor;
    const dashAttr = viaRac ? '' : (isZoom ? 'stroke-dasharray="12 10" stroke-linecap="butt"' : 'stroke-dasharray="8 7" stroke-linecap="butt"');
    const r = isZoom ? 13 : 9;
    const zhSize = isZoom ? 16 : 11.5;
    const enSize = isZoom ? 11.5 : 8;

    return `
        <g opacity="${isPassedAll ? 0.55 : 1}">
            <path d="M ${xSht} ${trackY} Q ${(xSht + xFot) / 2} ${arcY} ${xFot} ${arcY} Q ${(xFot + xUni) / 2} ${arcY} ${xUni} ${trackY}"
                  fill="none" stroke="${strokeCol}" stroke-width="${strokeW}" ${dashAttr}/>
            <circle cx="${xFot}" cy="${arcY}" r="${r}" fill="${viaRac && !isPassedAll ? '#ffd000' : '#ffffff'}" stroke="${isPassedAll ? '#94a3b8' : '#11161d'}" stroke-width="${isZoom ? 3.5 : 2.5}"/>
            <text x="${xFot}" y="${arcY - r - (isZoom ? 20 : 14)}" text-anchor="middle" class="svg-zh${isPassedAll ? ' svg-passed' : ''}" font-size="${zhSize}">馬場 <tspan font-size="${Math.round(zhSize * 0.78)}">(只限賽馬日)</tspan></text>
            <text x="${xFot}" y="${arcY - r - (isZoom ? 6 : 4)}" text-anchor="middle" class="svg-en${isPassedAll ? ' svg-passed' : ''}" font-size="${enSize}">Racecourse (Race days only)</text>
        </g>
    `;
}

/**
 * Renders the authentic MTR R-Train / Q-Train precision vector SVG Dynamic Route Map:
 * - Supports 5-station Zoomed Departure view (clean, huge, no top pill / navy bar)
 * - Supports Full-line EAL (with Racecourse arc + Sheung Shui Y-fork LOW/LMC with dashed inactive branch!)
 * - Supports Full-line TKL (with Tseung Kwan O Y-fork POA/LHP!)
 * - Supports Smart Focus or Full Overview for all 10 MTR heavy rail lines!
 */
function buildDrmSvgContent(state, route, isZoomMode) {
    const stations = state.stations;
    const nextIdx = state.nextIndex;
    const routeColor = route.color;
    const passedColor = '#b4bcc5';
    const W = 1280;

    // ------------------------------------------------------------
    // MODE A: 5-STATION ZOOMED DEPARTURE VIEW (Matches video 00:00:14, 00:00:52, 00:01:18...)
    // ------------------------------------------------------------
    if (isZoomMode) {
        const trackY = 152;
        const barH = 19;
        // Choose up to 5 stops centered around prev -> NEXT -> upcoming
        let start = Math.max(0, nextIdx - 2);
        if (nextIdx === 1) start = 0;
        let end = Math.min(stations.length - 1, start + 4);
        if (end - start < 4) start = Math.max(0, end - 4);

        const slice = stations.slice(start, end + 1);
        const relNext = nextIdx - start;
        const hasEalForkInWindow =
            state.route === 'EAL' &&
            state.direction === 'UP' &&
            slice.includes('SHS') &&
            (slice.includes('LOW') || slice.includes('LMC'));

        const padL = 115;
        const padR = hasEalForkInWindow ? 245 : 115;
        const mainSlice = hasEalForkInWindow ? slice.slice(0, -1) : slice;
        const step = mainSlice.length > 1 ? (W - padL - padR) / (mainSlice.length - 1) : 0;
        const xs = mainSlice.map((_, i) => padL + i * step);

        let svg = '';

        // EAL Racecourse arc if SHT & FOT & UNI appear in zoomed window
        if (state.route === 'EAL' && mainSlice.includes('SHT') && mainSlice.includes('FOT') && mainSlice.includes('UNI')) {
            const iS = mainSlice.indexOf('SHT');
            const iF = mainSlice.indexOf('FOT');
            const iU = mainSlice.indexOf('UNI');
            const passedRac = nextIdx > start + iU;
            svg += svgRacecourseArc(xs[iS], xs[iF], xs[iU], trackY, state.viaRoute === 'RAC', passedRac, true);
        }

        // Track bars
        const prevIdxInMain = Math.min(Math.max(0, relNext - 1), mainSlice.length - 1);
        if (relNext > 0 && xs.length > 1) {
            const xEndPass = xs[prevIdxInMain];
            svg += `<line x1="${xs[0]}" y1="${trackY}" x2="${xEndPass}" y2="${trackY}" stroke="${passedColor}" stroke-width="${barH}" stroke-linecap="round"/>`;
        }
        if (relNext < mainSlice.length) {
            const xStartUp = relNext > 0 ? xs[relNext - 1] : xs[0];
            const xEndUp = xs[mainSlice.length - 1];
            svg += `<line x1="${xStartUp}" y1="${trackY}" x2="${xEndUp}" y2="${trackY}" stroke="${routeColor}" stroke-width="${barH}" stroke-linecap="round"/>`;
            if (relNext > 0) {
                const arrowX = (xs[relNext - 1] + xs[relNext]) / 2;
                svg += svgDirectionArrow(arrowX, trackY, '#1f2937', 1.15);
            }
        }

        // EAL Y-fork at right end of zoomed window (SHS -> LOW / LMC)
        if (hasEalForkInWindow) {
            const xShs = xs[mainSlice.length - 1];
            const xForkEnd = W - 110;
            const yLow = trackY - 52;
            const yLmc = trackY + 52;
            const toLmc = state.destCode === 'LMC';
            const shsIdxGlobal = start + mainSlice.length - 1;
            const passedShs = nextIdx > shsIdxGlobal;

            const lowActive = !toLmc;
            const lmcActive = toLmc;
            svg += `<path d="M ${xShs} ${trackY} L ${xShs + 58} ${yLow} L ${xForkEnd} ${yLow}" fill="none" stroke="${lowActive ? routeColor : routeColor}" stroke-width="${barH - 3}" ${lowActive ? '' : 'stroke-dasharray="14 9"'} stroke-linejoin="round" stroke-linecap="round"/>`;
            svg += `<path d="M ${xShs} ${trackY} L ${xShs + 58} ${yLmc} L ${xForkEnd} ${yLmc}" fill="none" stroke="${lmcActive ? routeColor : routeColor}" stroke-width="${barH - 3}" ${lmcActive ? '' : 'stroke-dasharray="14 9"'} stroke-linejoin="round" stroke-linecap="round"/>`;

            if (passedShs) {
                svg += svgDirectionArrow((xShs + 58 + xForkEnd) / 2, toLmc ? yLmc : yLow, '#1f2937', 1.1);
            }

            // LOW & LMC dots & labels
            const lowFlash = lowActive && nextIdx === stations.length - 1 && state.phase !== JourneyPhase.DOCKED;
            const lmcFlash = lmcActive && nextIdx === stations.length - 1 && state.phase !== JourneyPhase.DOCKED;
            svg += `<circle cx="${xForkEnd}" cy="${yLow}" r="15" fill="${lowActive ? '#ffd000' : '#ffffff'}" stroke="#11161d" stroke-width="4" class="${lowFlash ? 'svg-next-flash' : ''}"/>`;
            svg += `<circle cx="${xForkEnd}" cy="${yLmc}" r="15" fill="${lmcActive ? '#ffd000' : '#ffffff'}" stroke="#11161d" stroke-width="4" class="${lmcFlash ? 'svg-next-flash' : ''}"/>`;
            svg += svgStationLabel(xForkEnd, yLow + 34, 'LOW', !lowActive, 22, 13);
            svg += svgStationLabel(xForkEnd, yLmc + 34, 'LMC', !lmcActive, 22, 13);
        }

        // Stations & interchange stems
        mainSlice.forEach((code, i) => {
            const globalIdx = start + i;
            const isPassed = globalIdx < nextIdx;
            const isNext = globalIdx === nextIdx;
            const x = xs[i];

            svg += svgInterchangeStems(x, trackY, state.route, code, isPassed, true);

            if (hasEalForkInWindow && code === 'SHS') {
                // Authentic tall vertical Sheung Shui junction pill!
                const fillCol = isPassed ? '#ffffff' : (isNext ? '#ffd000' : '#ffd000');
                const flashCls = isNext && state.phase !== JourneyPhase.DOCKED ? 'svg-next-flash' : '';
                svg += `<rect x="${x - 13}" y="${trackY - 26}" width="26" height="52" rx="13" fill="${fillCol}" stroke="${isPassed ? '#94a3b8' : '#11161d'}" stroke-width="4" class="${flashCls}"/>`;
                svg += svgStationLabel(x, trackY + 52, code, isPassed, 24, 14);
            } else {
                const r = isNext ? 17 : 15;
                const fillCol = isPassed ? '#ffffff' : (isNext && state.phase === JourneyPhase.DOCKED ? '#ffffff' : '#ffd000');
                const strokeCol = isPassed ? '#94a3b8' : '#11161d';
                const flashCls = isNext && state.phase !== JourneyPhase.DOCKED ? 'svg-next-flash' : '';
                svg += `<circle cx="${x}" cy="${trackY}" r="${r}" fill="${fillCol}" stroke="${strokeCol}" stroke-width="4.2" class="${flashCls}"/>`;
                svg += svgStationLabel(x, trackY + 44, code, isPassed, 25, 14.5);
            }
        });

        return svg;
    }

    // ------------------------------------------------------------
    // MODE B: AUTHENTIC FULL-LINE / SMART DRM VIEW (Matches video 00:00:19 - 00:03:58!)
    // ------------------------------------------------------------
    const trackY = 152;
    const isEalFullFork =
        state.route === 'EAL' &&
        state.direction === 'UP' &&
        stations.includes('SHS') &&
        (stations[stations.length - 1] === 'LOW' || stations[stations.length - 1] === 'LMC');

    const isTklFullFork =
        state.route === 'TKL' &&
        state.direction === 'UP' &&
        stations.includes('TKO') &&
        (stations[stations.length - 1] === 'POA' || stations[stations.length - 1] === 'LHP');

    // Determine visible main stations
    let visibleStations = stations;
    let offsetIdx = 0;
    const useSmartSlice = SETTINGS.mapStyle === MapStyle.SMART && !isEalFullFork && stations.length > 14;
    if (useSmartSlice) {
        const maxSlots = 11;
        let s = Math.max(0, nextIdx - 3);
        let e = Math.min(stations.length - 1, s + maxSlots - 1);
        if (e - s + 1 < maxSlots) s = Math.max(0, e - maxSlots + 1);
        visibleStations = stations.slice(s, e + 1);
        offsetIdx = s;
    }

    // Strip branch terminus for special Y-fork rendering at right side
    let mainList = visibleStations;
    if (isEalFullFork) {
        mainList = visibleStations.slice(0, -1); // ends at SHS
    } else if (isTklFullFork) {
        const tkoPos = visibleStations.indexOf('TKO');
        mainList = visibleStations.slice(0, tkoPos + 1); // ends at TKO
    }

    const n = mainList.length;
    const padL = n > 16 ? 34 : 50;
    const padR = isEalFullFork ? 132 : (isTklFullFork ? 210 : (n > 16 ? 34 : 50));
    const step = n > 1 ? (W - padL - padR) / (n - 1) : 0;
    const xs = mainList.map((_, i) => padL + i * step);

    const barH = n > 18 ? 10 : 14;
    const dotR = n > 18 ? 8.5 : 11;
    const zhSize = n > 18 ? 13 : (n > 12 ? 16 : 19);
    const enSize = n > 18 ? 8 : (n > 12 ? 9.5 : 11.5);

    let svg = '';

    // EAL Racecourse arc above Fo Tan (exact video look!)
    if (state.route === 'EAL' && mainList.includes('SHT') && mainList.includes('FOT') && mainList.includes('UNI')) {
        const iS = mainList.indexOf('SHT');
        const iF = mainList.indexOf('FOT');
        const iU = mainList.indexOf('UNI');
        const passedRac = nextIdx > offsetIdx + iU;
        svg += svgRacecourseArc(xs[iS], xs[iF], xs[iU], trackY, state.viaRoute === 'RAC', passedRac, false);
    }

    // Main horizontal track bars (passed grey + upcoming route-colored)
    const relNext = nextIdx - offsetIdx;
    const clampedNextInMain = Math.min(Math.max(0, relNext), n - 1);

    if (relNext > 0 && n > 1) {
        const passedEndIdx = Math.min(relNext - 1, n - 1);
        svg += `<line x1="${xs[0]}" y1="${trackY}" x2="${xs[passedEndIdx]}" y2="${trackY}" stroke="${passedColor}" stroke-width="${barH}" stroke-linecap="round"/>`;
    }

    if (relNext < n && n > 1) {
        const startUpIdx = Math.max(0, relNext - 1);
        svg += `<line x1="${xs[startUpIdx]}" y1="${trackY}" x2="${xs[n - 1]}" y2="${trackY}" stroke="${routeColor}" stroke-width="${barH}" stroke-linecap="round"/>`;
        if (relNext > 0) {
            const arrowX = (xs[relNext - 1] + xs[relNext]) / 2;
            svg += svgDirectionArrow(arrowX, trackY, '#1f2937', n > 16 ? 0.72 : 0.88);
        }
    } else if (n === 1) {
        // Single point safety
    }

    // EAL Y-Fork (上水 SHS -> upper 羅湖 LOW / lower 落馬洲 LMC, matching video 100%!)
    if (isEalFullFork) {
        const xShs = xs[n - 1];
        const xBranch = W - 46;
        const yLow = trackY - 46;
        const yLmc = trackY + 46;
        const toLmc = state.destCode === 'LMC';
        const shsGlobalIdx = offsetIdx + n - 1;
        const atBranchLeg = nextIdx > shsGlobalIdx;

        // Upper branch: LOW (sky-blue dashed when inactive, solid when active — exact video match!)
        const lowActive = !toLmc;
        svg += `<path d="M ${xShs} ${trackY} L ${xShs + 46} ${yLow} L ${xBranch} ${yLow}" fill="none" stroke="${routeColor}" stroke-width="${barH - 2}" ${lowActive ? 'stroke-linecap="round"' : 'stroke-dasharray="10 9" stroke-linecap="butt"'} stroke-linejoin="round"/>`;
        // Lower branch: LMC
        const lmcActive = toLmc;
        svg += `<path d="M ${xShs} ${trackY} L ${xShs + 46} ${yLmc} L ${xBranch} ${yLmc}" fill="none" stroke="${routeColor}" stroke-width="${barH - 2}" ${lmcActive ? 'stroke-linecap="round"' : 'stroke-dasharray="10 9" stroke-linecap="butt"'} stroke-linejoin="round"/>`;

        if (atBranchLeg) {
            const midX = xShs + 26;
            const midY = toLmc ? trackY + 25 : trackY - 25;
            svg += svgDirectionArrow(midX, midY, '#1f2937', 0.8);
        }

        const lowFlash = lowActive && atBranchLeg && state.phase !== JourneyPhase.DOCKED;
        const lmcFlash = lmcActive && atBranchLeg && state.phase !== JourneyPhase.DOCKED;
        svg += `<circle cx="${xBranch}" cy="${yLow}" r="${dotR}" fill="${lowActive ? '#ffd000' : '#ffffff'}" stroke="${lowActive ? '#11161d' : '#64748b'}" stroke-width="3" class="${lowFlash ? 'svg-next-flash' : ''}"/>`;
        svg += `<circle cx="${xBranch}" cy="${yLmc}" r="${dotR}" fill="${lmcActive ? '#ffd000' : '#ffffff'}" stroke="${lmcActive ? '#11161d' : '#64748b'}" stroke-width="3" class="${lmcFlash ? 'svg-next-flash' : ''}"/>`;
        svg += svgStationLabel(xBranch, yLow + 24, 'LOW', !lowActive, 15, 9);
        svg += svgStationLabel(xBranch, yLmc + 24, 'LMC', !lmcActive, 15, 9);
    }

    // TKL Y-Fork (將軍澳 TKO -> upper 坑口 HAH -> 寶琳 POA / lower 康城 LHP)
    if (isTklFullFork) {
        const xTko = xs[n - 1];
        const xHah = xTko + 76;
        const xPoa = W - 46;
        const yUp = trackY - 40;
        const yDn = trackY + 40;
        const toLhp = state.destCode === 'LHP';
        const tkoGlobalIdx = offsetIdx + n - 1;

        const poaActive = !toLhp;
        const lhpActive = toLhp;

        // Upper POA branch
        svg += `<path d="M ${xTko} ${trackY} L ${xTko + 38} ${yUp} L ${xPoa} ${yUp}" fill="none" stroke="${routeColor}" stroke-width="${barH - 2}" ${poaActive ? 'stroke-linecap="round"' : 'stroke-dasharray="10 9" stroke-linecap="butt"'} stroke-linejoin="round"/>`;
        // Lower LHP branch
        svg += `<path d="M ${xTko} ${trackY} L ${xTko + 38} ${yDn} L ${xPoa} ${yDn}" fill="none" stroke="${routeColor}" stroke-width="${barH - 2}" ${lhpActive ? 'stroke-linecap="round"' : 'stroke-dasharray="10 9" stroke-linecap="butt"'} stroke-linejoin="round"/>`;

        const hahPassed = poaActive && nextIdx > tkoGlobalIdx + 1;
        const hahNext = poaActive && nextIdx === tkoGlobalIdx + 1;
        const poaNext = poaActive && nextIdx === tkoGlobalIdx + 2;
        const lhpNext = lhpActive && nextIdx === tkoGlobalIdx + 1;

        svg += `<circle cx="${xHah}" cy="${yUp}" r="${dotR}" fill="${!poaActive || hahPassed ? '#ffffff' : '#ffd000'}" stroke="${poaActive && !hahPassed ? '#11161d' : '#64748b'}" stroke-width="3" class="${hahNext && state.phase !== JourneyPhase.DOCKED ? 'svg-next-flash' : ''}"/>`;
        svg += `<circle cx="${xPoa}" cy="${yUp}" r="${dotR}" fill="${poaActive ? '#ffd000' : '#ffffff'}" stroke="${poaActive ? '#11161d' : '#64748b'}" stroke-width="3" class="${poaNext && state.phase !== JourneyPhase.DOCKED ? 'svg-next-flash' : ''}"/>`;
        svg += `<circle cx="${xPoa}" cy="${yDn}" r="${dotR}" fill="${lhpActive ? '#ffd000' : '#ffffff'}" stroke="${lhpActive ? '#11161d' : '#64748b'}" stroke-width="3" class="${lhpNext && state.phase !== JourneyPhase.DOCKED ? 'svg-next-flash' : ''}"/>`;

        svg += svgStationLabel(xHah, yUp + 24, 'HAH', !poaActive || hahPassed, 15, 9);
        svg += svgStationLabel(xPoa, yUp + 24, 'POA', !poaActive, 15, 9);
        svg += svgStationLabel(xPoa, yDn + 24, 'LHP', !lhpActive, 15, 9);
    }

    // Draw main-line station dots, interchange stems & labels
    mainList.forEach((code, i) => {
        const globalIdx = offsetIdx + i;
        const isPassed = globalIdx < nextIdx;
        const isNext = globalIdx === nextIdx;
        const x = xs[i];

        svg += svgInterchangeStems(x, trackY, state.route, code, isPassed, false);

        const isJunctionPill = (isEalFullFork && code === 'SHS') || (isTklFullFork && code === 'TKO');
        if (isJunctionPill) {
            const fillCol = isPassed ? '#ffffff' : (isNext && state.phase === JourneyPhase.DOCKED ? '#ffffff' : '#ffd000');
            const flashCls = isNext && state.phase !== JourneyPhase.DOCKED ? 'svg-next-flash' : '';
            svg += `<rect x="${x - 10}" y="${trackY - 22}" width="20" height="44" rx="10" fill="${fillCol}" stroke="${isPassed ? '#94a3b8' : '#11161d'}" stroke-width="3.2" class="${flashCls}"/>`;
            svg += svgStationLabel(x, trackY + 42, code, isPassed, zhSize, enSize);
        } else {
            const r = isNext ? dotR + 2 : dotR;
            const fillCol = isPassed ? '#ffffff' : (isNext && state.phase === JourneyPhase.DOCKED ? '#ffffff' : '#ffd000');
            const strokeCol = isPassed ? '#94a3b8' : '#11161d';
            const flashCls = isNext && state.phase !== JourneyPhase.DOCKED ? 'svg-next-flash' : '';
            svg += `<circle cx="${x}" cy="${trackY}" r="${r}" fill="${fillCol}" stroke="${strokeCol}" stroke-width="3.2" class="${flashCls}"/>`;

            // Stagger slightly on ultra-dense 20+ station TML full view so adjacent Chinese names never touch
            const yOffset = n > 19 && i % 2 === 1 ? 56 : 34;
            svg += svgStationLabel(x, trackY + yOffset, code, isPassed, zhSize, enSize);
        }
    });

    return svg;
}

/**
 * Builds the contextual cycling messages for the authentic dark navy bottom bar (#07233a)
 * exactly matching the uploaded R-Train video!
 */
function buildNavyTickerSlides(state, route, nextStation) {
    const slides = [];
    const nextCode = nextStation?.initials;
    const isTerminus = state.nextIndex >= state.stations.length - 1;
    const routeNames = splitBilingual(route.name);

    // 1. Terminus sequence (exact match to video 00:09:25 - 00:10:05!)
    if (isTerminus) {
        slides.push({ type: 'text', text: `這是${routeNames.zh}的終點站`, isEn: false });
        slides.push({ type: 'text', text: `End of the ${routeNames.en}`, isEn: true });
        slides.push({ type: 'text', text: '多謝乘搭港鐵', isEn: false });
        slides.push({ type: 'text', text: 'Thank you for travelling on the MTR', isEn: true });
        slides.push({ type: 'text', text: '請落車', isEn: false });
        slides.push({ type: 'text', text: 'Please exit from the train', isEn: true });
        return slides;
    }

    // 2. Interchange line slides ([white pill]—color—[yellow pill] 屯馬綫 / Tuen Ma Line + live ETA!)
    const interchanges = getInterchanges(state.route, nextCode);
    for (const ic of interchanges) {
        const icRoute = ic.isLRT ? { name: '輕鐵|Light Rail', color: '#d3a809' } : getRoute(ic.line);
        const icNames = splitBilingual(icRoute.name);
        const liveSched = state.interchangeSchedules?.find(s => s.line === ic.line);
        let liveSnippet = '';
        if (SETTINGS.showInterchangeEta && liveSched?.trains?.length > 0) {
            const t0 = liveSched.trains[0];
            const dName = splitBilingual(t0.destStation?.name || t0.dest);
            liveSnippet = `往${dName.zh} ${formatInterchangeEta(t0)}`;
        }
        slides.push({ type: 'interchange', color: icRoute.color, text: icNames.zh, isEn: false, liveSnippet });
        slides.push({ type: 'interchange', color: icRoute.color, text: icNames.en, isEn: true, liveSnippet });
    }

    // 3. EAL Fanling / Sheung Shui branch notice (exact match to video 00:08:03 - 00:08:45!)
    if (state.route === 'EAL' && state.direction === 'UP' && (nextCode === 'FAN' || nextCode === 'SHS')) {
        slides.push({
            type: 'bilingual-stack',
            zh: '往羅湖或落馬洲的乘客，請留意本班列車的終點站，如有需要請在上水轉車',
            en: 'Passengers going to Lo Wu or Lok Ma Chau, should check the destination of this train and if necessary change trains at Sheung Shui'
        });
    }

    // 4. TKL Tseung Kwan O branch notice
    if (state.route === 'TKL' && state.direction === 'UP' && (nextCode === 'TIK' || nextCode === 'TKO')) {
        slides.push({
            type: 'bilingual-stack',
            zh: '往康城或寶琳的乘客，請留意本班列車的終點站，如有需要請在將軍澳轉車',
            en: 'Passengers going to LOHAS Park or Po Lam, please check train destination and interchange at Tseung Kwan O if necessary'
        });
    }

    // 5. Standard Mind-the-Gap bilingual cycle (exact match to video!)
    slides.push({ type: 'text', text: '請小心月台空隙', isEn: false });
    slides.push({ type: 'text', text: 'Please mind the gap', isEn: true });

    return slides;
}

class TrainPidsUI {
    constructor() {
        this.clockTimer = null;
        this.weatherTimer = null;
        this.dockHideTimer = null;
    }

    setup(handlers) {
        this.handlers = handlers;

        const headerEl = document.getElementById('train-header');
        if (headerEl) {
            headerEl.addEventListener('click', () => {
                document.getElementById('overlay')?.classList.remove('hidden');
            });
        }

        document.querySelectorAll('[data-dock-action]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.handlers?.onDockAction?.(btn.dataset.dockAction, btn.dataset.dockValue);
            });
        });

        const stage = document.getElementById('pids-stage');
        if (stage) {
            stage.addEventListener('click', () => {
                const dock = document.getElementById('quick-dock');
                if (!dock) return;
                dock.classList.add('dock-visible');
                clearTimeout(this.dockHideTimer);
                this.dockHideTimer = setTimeout(() => dock.classList.remove('dock-visible'), 4200);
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

        const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
        setTxt('hdr-line-zh', routeName.zh);
        setTxt('hdr-line-en', routeName.en);
        setTxt('hdr-dest-zh', destName.zh);
        setTxt('hdr-dest-en', destName.en);

        const elVia = document.getElementById('hdr-via-tag');
        if (elVia) elVia.style.display = (state.route === 'EAL' && state.viaRoute === 'RAC') ? 'inline-flex' : 'none';
        const elDelay = document.getElementById('hdr-delay-tag');
        if (elDelay) elDelay.style.display = state.isDelay ? 'inline-flex' : 'none';

        const isFirstClass = state.firstClassCar != null && SETTINGS.carNumber === state.firstClassCar;
        document.getElementById('hdr-car-badge')?.classList.toggle('first-class', isFirstClass);
        setTxt('hdr-car-num', String(SETTINGS.carNumber));
        setTxt('hdr-car-label', isFirstClass ? '頭等 First Class' : `第 ${SETTINGS.carNumber} 卡 · Car ${SETTINGS.carNumber}`);

        const elModePill = document.getElementById('hdr-mode-pill');
        const elModeText = document.getElementById('hdr-mode-text');
        if (elModePill && elModeText) {
            elModePill.classList.remove('is-live', 'is-sim', 'is-offline');
            const stepText = state.stations.length > 0 ? `${state.nextIndex + 1}/${state.stations.length}` : '';
            if (SETTINGS.mode === 'SIM') {
                elModePill.classList.add('is-sim');
                elModeText.textContent = state.simPaused ? 'SIM · 暫停' : `SIM ${stepText}`;
            } else if (state.terminated) {
                elModePill.classList.add('is-live');
                elModeText.textContent = '已抵終點';
            } else if (state.liveConnected) {
                elModePill.classList.add('is-live');
                elModeText.textContent = `跟車中 · ${stepText}`;
            } else {
                elModePill.classList.add('is-offline');
                elModeText.textContent = `跟車同步 · ${stepText}`;
            }
        }

        document.getElementById('hdr-weather')?.classList.toggle('hidden-weather', !SETTINGS.showWeather);
    }

    renderDRM(state, route, nextStation) {
        const routeName = splitBilingual(route.name);
        const doorInfo = getDoorOpenRelationship(state.route, nextStation?.initials, state.direction);
        const etaInfo = formatEtaLabel(state.ttnt, state.phase, state.remainingSec, state.terminated);
        const isZoomMode = Boolean(state.isZoomIntro);

        // Top row hidden during the 5-station Zoomed Departure intro (exact match to video!)
        const topRow = document.getElementById('drm-top-row');
        if (topRow) topRow.classList.toggle('zoom-clean', isZoomMode);

        // Top-left Green/Yellow exit-side pill
        const capsule = document.getElementById('drm-door-capsule');
        if (capsule) {
            capsule.className = `exit-side-pill ${doorInfo.isThisSide ? 'this-side' : 'opposite-side'}`;
            capsule.innerHTML = `
                <span class="exit-pill-zh">${escapeHtml(doorInfo.zh)}</span>
                <span class="exit-pill-en">${escapeHtml(doorInfo.en)}</span>
            `;
        }

        // Top-right Line Name
        const lZh = document.getElementById('drm-legend-zh');
        const lEn = document.getElementById('drm-legend-en');
        if (lZh) lZh.textContent = routeName.zh;
        if (lEn) lEn.textContent = routeName.en;

        // Precision Vector SVG Map
        const svgEl = document.getElementById('drm-svg-canvas');
        if (svgEl) {
            svgEl.innerHTML = buildDrmSvgContent(state, route, isZoomMode);
        }

        // Authentic Dark Navy Bottom Ticker Bar (#07233a)
        const navyBar = document.getElementById('drm-navy-ticker');
        if (navyBar) {
            navyBar.classList.toggle('is-hidden', isZoomMode);
            if (!isZoomMode) {
                // Left: Platform circle + live sub-minute countdown
                const leftEl = document.getElementById('ticker-left-eta');
                if (leftEl) {
                    const platHtml = state.plat
                        ? `<span class="ticker-plat-dot${route.darkText ? ' dark-text' : ''}">${escapeHtml(state.plat)}</span>`
                        : '';
                    leftEl.innerHTML = `${platHtml}<span>${escapeHtml(etaInfo.zh)}</span>`;
                }

                // Center: Cycling authentic MTR message (Interchange / Mind the Gap / Branch / Terminus)
                const centerEl = document.getElementById('ticker-center-msg');
                if (centerEl) {
                    const slides = buildNavyTickerSlides(state, route, nextStation);
                    const slideIdx = Math.floor(Date.now() / 4000) % slides.length;
                    const slide = slides[slideIdx];

                    if (slide.type === 'interchange') {
                        const liveChip = slide.liveSnippet
                            ? `<span class="ticker-live-ic-eta">${escapeHtml(slide.liveSnippet)}</span>`
                            : '';
                        centerEl.innerHTML = `
                            <span class="ticker-ic-symbol" style="--ic-color:${slide.color}">
                                <span class="ticker-ic-pill-w"></span>
                                <span class="ticker-ic-bar"></span>
                                <span class="ticker-ic-pill-y"></span>
                            </span>
                            <span class="ticker-main-text${slide.isEn ? ' is-en' : ''}">${escapeHtml(slide.text)}</span>
                            ${liveChip}
                        `;
                    } else if (slide.type === 'bilingual-stack') {
                        centerEl.innerHTML = `
                            <div class="ticker-main-text is-bilingual-stack">
                                <span>${escapeHtml(slide.zh)}</span>
                                <span>${escapeHtml(slide.en)}</span>
                            </div>
                        `;
                    } else {
                        centerEl.innerHTML = `<span class="ticker-main-text${slide.isEn ? ' is-en' : ''}">${escapeHtml(slide.text)}</span>`;
                    }
                }

                // Right: Compact live Car Loading strip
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
                        html += `<span class="${cls}" title="Car ${c}">${c === state.firstClassCar ? '頭' : c}</span>`;
                    }
                    miniPax.innerHTML = html;
                }
            }
        }
    }

    /**
     * Renders the iconic R-Train / Q-Train Station Arrival & Mind-the-Gap / Doors-Closing Screen
     * (pixel-faithful to photo-1.jpg AND the uploaded R-Train video!)
     * Upper stage shows ONLY the clean bilingual station name; at interchange stations,
     * the bottom strip cycles between the yellow Mind-the-Gap bar and the dark-navy Interchange bar.
     */
    renderArrivalScreen(state, route, nextStation, destStation) {
        const nextName = splitBilingual(nextStation?.name);
        const doorInfo = getDoorOpenRelationship(state.route, nextStation?.initials, state.direction);
        const etaInfo = formatEtaLabel(state.ttnt, state.phase, state.remainingSec, state.terminated);
        const isDeparting = state.phase === JourneyPhase.DEPARTING;
        const isDockedThisSide = state.phase === JourneyPhase.DOCKED && doorInfo.isThisSide;

        // Top-left Exit-Side pill:
        // - Approaching: Green (this side) / Yellow (opposite side) capsule
        // - Docked on this side: clean text-only "請由此門落車 Please exit this side" (matching video & photo-1.jpg!)
        // - Departing / doors closing: hidden
        const exitPill = document.getElementById('arrival-exit-pill');
        if (exitPill) {
            const cls = [
                'exit-side-pill',
                doorInfo.isThisSide ? 'this-side' : 'opposite-side',
                isDockedThisSide ? 'plain-docked' : '',
                isDeparting ? 'is-hidden' : ''
            ].filter(Boolean).join(' ');
            exitPill.className = cls;
            exitPill.innerHTML = `
                <span class="exit-pill-zh">${escapeHtml(doorInfo.zh)}</span>
                <span class="exit-pill-en">${escapeHtml(doorInfo.en)}</span>
            `;
        }

        const topRight = document.getElementById('arrival-top-right');
        if (topRight) {
            const platText = state.plat ? `${state.plat}號月台 · Plat ${state.plat}` : '';
            topRight.textContent = [platText, `${etaInfo.zh}`].filter(Boolean).join(' · ');
        }

        // Center hero: pure clean `金鐘 ○ Admiralty` / `九龍塘 ○ Kowloon Tong` / `落馬洲 ○ Lok Ma Chau`
        const heroZh = document.getElementById('arrival-hero-zh');
        const heroCircle = document.getElementById('arrival-hero-circle');
        const heroEn = document.getElementById('arrival-hero-en');

        if (heroZh) heroZh.textContent = nextName.zh;
        if (heroEn) heroEn.textContent = nextName.en;
        if (heroCircle) {
            heroCircle.className = 'arrival-hero-circle';
            if (isDeparting) {
                heroCircle.classList.add('filled-yellow');
            } else if (state.phase === JourneyPhase.ARRIVING || state.phase === JourneyPhase.CRUISING) {
                heroCircle.classList.add('flashing');
            }
            // DOCKED => crisp white hollow circle `○`!
        }

        // Bottom strip slot (Mind the Gap <-> Interchange Prompt <-> Stand back from train doors)
        const strip = document.getElementById('arrival-yellow-strip');
        if (strip) {
            if (isDeparting) {
                // Doors closing: solid yellow strip without gap icons
                strip.className = 'arrival-yellow-strip no-icons';
                strip.innerHTML = `
                    <div class="arrival-strip-text">
                        <span class="arrival-strip-zh">請勿靠近車門</span>
                        <span class="arrival-strip-en">Please stand back from the train doors</span>
                    </div>
                `;
                return;
            }

            // Build bottom-strip rotation: Mind the Gap + each connecting interchange line (if any)
            const interchanges = getInterchanges(state.route, nextStation?.initials);
            const bottomSlides = [{ type: 'gap' }];

            if (interchanges.length > 0) {
                for (const ic of interchanges) {
                    const icRoute = ic.isLRT ? { name: '輕鐵|Light Rail', color: '#d3a809' } : getRoute(ic.line);
                    const icNames = splitBilingual(icRoute.name);
                    const liveSched = state.interchangeSchedules?.find(s => s.line === ic.line);
                    bottomSlides.push({
                        type: 'interchange',
                        color: icRoute.color,
                        zh: icNames.zh,
                        en: icNames.en,
                        isLRT: Boolean(ic.isLRT),
                        trains: SETTINGS.showInterchangeEta ? (liveSched?.trains ?? []) : []
                    });
                }
            }

            // Rotate every 4.5s in the bottom strip slot
            const activeSlide = bottomSlides[Math.floor(Date.now() / 4500) % bottomSlides.length];

            if (activeSlide.type === 'interchange') {
                let etasHtml = '';
                if (!activeSlide.isLRT && activeSlide.trains.length > 0) {
                    etasHtml = `
                        <div class="arrival-ic-bar-etas">
                            ${activeSlide.trains.slice(0, 2).map((t) => {
                                const dName = splitBilingual(t.destStation?.name || t.dest);
                                return `
                                    <span class="arrival-ic-bar-eta-pill">
                                        <span>往${escapeHtml(dName.zh)}</span>
                                        <span class="arrival-ic-bar-eta-time">${escapeHtml(formatInterchangeEta(t))}</span>
                                    </span>
                                `;
                            }).join('')}
                        </div>
                    `;
                }

                strip.className = 'arrival-yellow-strip is-interchange';
                strip.innerHTML = `
                    <div class="arrival-ic-bar-main">
                        <span class="ticker-ic-symbol" style="--ic-color:${activeSlide.color}">
                            <span class="ticker-ic-pill-w"></span>
                            <span class="ticker-ic-bar"></span>
                            <span class="ticker-ic-pill-y"></span>
                        </span>
                        <div class="arrival-ic-bar-name">
                            <span class="arrival-ic-bar-zh">${escapeHtml(activeSlide.zh)}</span>
                            <span class="arrival-ic-bar-en">${escapeHtml(activeSlide.en)}</span>
                        </div>
                        ${etasHtml}
                    </div>
                `;
            } else {
                // Iconic yellow Mind-the-Gap bar with left & right circular red-ringed icons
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
                    rowsHtml = `<div class="ic-train-item"><div class="ic-train-left"><span class="ic-train-dest-zh">可轉乘輕鐵路綫</span><span class="ic-train-dest-en">Interchange to Light Rail</span></div></div>`;
                } else if (ic.trains.length === 0) {
                    rowsHtml = `<div class="ic-train-item"><div class="ic-train-left"><span class="ic-train-dest-zh">暫無班次資料</span><span class="ic-train-dest-en">No live trains available</span></div></div>`;
                } else {
                    rowsHtml = ic.trains.map((t) => {
                        const dest = splitBilingual(t.destStation?.name || t.dest);
                        const etaStr = formatInterchangeEta(t);
                        return `
                            <div class="ic-train-item">
                                <div class="ic-train-left">
                                    <span class="ic-plat-badge${ic.darkText ? ' dark-text' : ''}">${escapeHtml(t.plat || '-')}</span>
                                    <div>
                                        <span class="ic-train-dest-zh">往 ${escapeHtml(dest.zh)}</span>
                                        <span class="ic-train-dest-en">To ${escapeHtml(dest.en)}</span>
                                    </div>
                                </div>
                                <span class="ic-train-min${t.ttnt <= 1 ? ' imminent' : ''}">${escapeHtml(etaStr)}</span>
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
                    const r = ic.isLRT ? { name: '輕鐵|LRT', color: '#d3a809', darkText: true } : getRoute(ic.line);
                    return `<span class="ic-walk-pill" style="background:${r.color};color:${r.darkText ? '#11161d' : '#fff'}">${escapeHtml(splitBilingual(r.name).zh)}</span>`;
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

            html += `
                <div class="pax-car${car === 1 ? ' is-head' : ''}${isCurrent ? ' is-current' : ''}">
                    ${isCurrent ? '<div class="pax-here-badge">你在這裏 · Here</div>' : '<div class="pax-here-empty"></div>'}
                    <div class="pax-img-frame">
                        <img class="pax-img${hasLoad ? '' : ' is-unknown'}" src="${imgFile}" alt="Car ${car}">
                    </div>
                    ${isFirstClass
                        ? '<div class="pax-fc"><span class="pax-fc-zh">頭等</span><span class="pax-fc-en">First Class</span></div>'
                        : `<span class="pax-num">${car}</span>`}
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
        document.querySelector('[data-dock-action="bezel"]')?.classList.toggle('active', Boolean(SETTINGS.cabinBezel));
        const pauseBtn = document.querySelector('[data-dock-action="toggle-pause"]');
        if (pauseBtn) {
            pauseBtn.style.display = SETTINGS.mode === 'SIM' ? 'inline-flex' : 'none';
            pauseBtn.textContent = state.simPaused ? '▶ 繼續' : '⏸ 暫停';
        }
    }
}

export default new TrainPidsUI();
