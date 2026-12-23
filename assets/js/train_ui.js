'use strict';

import SETTINGS from './static/settings.js';
import {
    DisplayView,
    JourneyPhase,
    MapStyle,
    TRAIN_SPECIAL_MESSAGES,
    getDirectionalInterchanges,
    getDoorSide,
    getInterchanges,
    getRoute,
    getStation,
    isGapBlackSpot,
    isStandardTerminus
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
            <circle cx="32" cy="32" r="29" fill="#f3f4f6" stroke="#e03a1e" stroke-width="5.2"/>
            <g${transform}>
                <path d="M9 40 L25 40 L25 56 A26 26 0 0 1 9 44 Z" fill="#8b949e"/>
                <path d="M36 42 L55 42 A26 26 0 0 1 36 57 Z" fill="#8b949e"/>
                <rect x="44" y="13" width="9" height="27" rx="1.5" fill="#1b2a3d"/>
                <path d="M18 16 L25 16 L30 31 L42 35 C44 35.8 44.8 37.6 44 39.2 C43.2 40.7 41.3 41.2 39.5 40.5 L24 35.5 C22.2 34.8 21.2 33.4 20.6 31.5 L18 16 Z" fill="#1b2a3d"/>
                <circle cx="31" cy="46" r="10.5" fill="none" stroke="#e03a1e" stroke-width="2.4"/>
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
            zh: '請在這邊落車',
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
function svgStationLabel(x, y, code, isPassed, zhSize, enSize, anchor = 'middle', maxWidth = 0) {
    const st = getStation(code);
    const { zh, en } = splitBilingual(st?.name || code);
    const passedCls = isPassed ? ' svg-passed' : '';
    const estEnW = en.length * enSize * 0.56;
    const fitAttr = maxWidth > 0 && estEnW > maxWidth
        ? ` textLength="${Math.round(maxWidth)}" lengthAdjust="spacingAndGlyphs"`
        : '';
    return `
        <text x="${x}" y="${y}" text-anchor="${anchor}" class="svg-zh${passedCls}" font-size="${zhSize}">${escapeHtml(zh)}</text>
        <text x="${x}" y="${y + Math.round(enSize * 1.55)}" text-anchor="${anchor}" class="svg-en${passedCls}" font-size="${enSize}"${fitAttr}>${escapeHtml(en)}</text>
    `;
}

/**
 * Precomputes active interchange metadata & collision-free horizontal side (+1 right, -1 left)
 * for every station in a visible DRM slice.
 * - Single-line interchanges keep the classic vertical stem rising straight up.
 * - Multi-line interchanges (2+ lines, e.g. ADM / CEN / HOK) use the authentic MTR tall vertical
 *   rounded capsule with horizontal colored bars + bilingual labels stacked on the side (default RIGHT,
 *   flipped LEFT when the right neighbor also has active interchanges so adjacent hubs like CEN & ADM never collide).
 * - Passed stations NEVER show stems or tall capsules.
 */
function computeMultiInterchangeSides(stationList, offsetIdx, routeCode, nextIdx, isViaRac) {
    const meta = stationList.map((code, i) => {
        const globalIdx = offsetIdx + i;
        const isBypassedFot = isViaRac && code === 'FOT';
        const isPassed = globalIdx < nextIdx || isBypassedFot;
        const interchanges = isPassed ? [] : getInterchanges(routeCode, code).slice(0, 3);
        return {
            interchanges,
            isMulti: interchanges.length >= 2,
            side: 1,
            tightNeighbor: false,
            singleLabelAlign: 'middle'
        };
    });

    for (let i = 0; i < meta.length; i++) {
        if (!meta[i].isMulti) continue;
        const hasRightIc = i + 1 < meta.length && meta[i + 1].interchanges.length > 0;
        const hasLeftIc = i - 1 >= 0 && meta[i - 1].interchanges.length > 0;
        const rightIsMulti = i + 1 < meta.length && meta[i + 1].isMulti;
        const leftIsMulti = i - 1 >= 0 && meta[i - 1].isMulti;

        if (i === meta.length - 1) {
            // Rightmost terminus (e.g. ADM on EAL/SIL DOWN, CEN on TWL DOWN, HOK on TCL/AEL DOWN)
            meta[i].side = 1;
        } else if (hasRightIc && !hasLeftIc) {
            // Flip LEFT into empty space (e.g. CEN before ADM on ISL/TWL UP, ADM before CEN on ISL DOWN, HOK before KOW on TCL/AEL UP)
            meta[i].side = -1;
        } else if (rightIsMulti && !leftIsMulti) {
            // Between a single-line interchange on the left and a multi-line hub on the right (e.g. ADM on TWL DOWN)
            meta[i].side = -1;
            meta[i].tightNeighbor = hasLeftIc;
        } else if (hasRightIc && hasLeftIc) {
            // Sandwiched on both sides (e.g. ADM on TWL UP before leaving CEN)
            meta[i].side = 1;
            meta[i].tightNeighbor = true;
        } else {
            meta[i].side = 1;
        }
    }

    // Align single-line interchange labels away from any adjacent multi-line hub pointing toward them (e.g. TST beside ADM on TWL)
    for (let i = 0; i < meta.length; i++) {
        if (meta[i].interchanges.length !== 1) continue;
        if (i + 1 < meta.length && meta[i + 1].isMulti && meta[i + 1].side === -1) {
            meta[i].singleLabelAlign = 'end';
        } else if (i - 1 >= 0 && meta[i - 1].isMulti && meta[i - 1].side === 1) {
            meta[i].singleLabelAlign = 'start';
        }
    }

    return meta;
}

/**
 * Shared pixel geometry for a multi-line tall vertical interchange capsule and its horizontal colored bars.
 */
function getMultiInterchangeMetrics(count, trackY, isZoom, dotR, side, tightNeighbor, step) {
    if (isZoom) {
        const pillW = 36;
        const pillRx = pillW / 2;
        const stubH = 20;
        const rowStep = count >= 3 ? 40 : 46;
        const y0 = trackY - 35;
        const compact = tightNeighbor && step > 0 && step < 195;
        const stubExtend = compact ? 32 : 48;
        const labelGap = compact ? 5 : 8;
        const zhSize = compact ? 15.5 : 20;
        const enSize = compact ? 10 : 13;
        const maxLabelW = compact ? Math.max(48, step - stubExtend - labelGap - 20) : 0;
        const yTop = y0 - (count - 1) * rowStep;
        return {
            pillW,
            pillRx,
            pillTop: yTop - pillRx,
            pillBottom: trackY + 21,
            strokeW: 4.8,
            stubH,
            stubRx: stubH / 2,
            stubExtend,
            labelGap,
            rowStep,
            y0,
            zhSize,
            enSize,
            maxLabelW,
            side
        };
    }

    const pillW = Math.round(dotR * 1.85);
    const pillRx = pillW / 2;
    const stubH = dotR < 12 ? 11 : 14;
    const rowStep = count >= 3 ? 28 : 32;
    const y0 = trackY - 26;
    const compact = tightNeighbor && step > 0 && step < 130;
    const stubExtend = compact ? 20 : 32;
    const labelGap = compact ? 3 : 6;
    const zhSize = compact ? 11 : 14.5;
    const enSize = compact ? 7.6 : 9.5;
    const maxLabelW = compact ? Math.max(26, step - stubExtend - labelGap - 14) : 0;
    const yTop = y0 - (count - 1) * rowStep;
    return {
        pillW,
        pillRx,
        pillTop: yTop - pillRx,
        pillBottom: trackY + dotR,
        strokeW: 3.8,
        stubH,
        stubRx: stubH / 2,
        stubExtend,
        labelGap,
        rowStep,
        y0,
        zhSize,
        enSize,
        maxLabelW,
        side
    };
}

/**
 * Helper to draw authentic interchange stems/bars behind station dots/capsules.
 * - Single-line interchange: vertical colored rounded stem rising UP from behind the circular dot.
 * - Multi-line interchange (2+ lines, e.g. ADM): horizontal colored rounded stubs sticking out sideways
 *   from behind the tall vertical capsule, stacked bottom-to-top with bilingual line names beside each stub.
 * - Passed stations NEVER show interchange stems.
 */
function svgInterchangeStems(x, trackY, routeCode, code, isPassed, isZoom, icEntry = null, dotR = 14, step = 0) {
    if (isPassed) return '';

    const visible = icEntry ? icEntry.interchanges : getInterchanges(routeCode, code).slice(0, 3);
    if (visible.length === 0) return '';

    if (visible.length >= 2) {
        const side = icEntry ? icEntry.side : 1;
        const tightNeighbor = icEntry ? icEntry.tightNeighbor : false;
        const m = getMultiInterchangeMetrics(visible.length, trackY, isZoom, dotR, side, tightNeighbor, step);
        const anchor = side > 0 ? 'start' : 'end';
        const labelX = x + side * (m.stubExtend + m.labelGap);

        let bars = '';
        let labels = '';
        visible.forEach((ic, idx) => {
            const cy = m.y0 - idx * m.rowStep;
            const color = ic.isLRT ? '#d3a809' : getRoute(ic.line).color;
            const rectX = side > 0 ? x : x - m.stubExtend;
            bars += `<rect x="${rectX}" y="${cy - m.stubH / 2}" width="${m.stubExtend}" height="${m.stubH}" rx="${m.stubRx}" fill="${color}"/>`;

            const icRoute = ic.isLRT ? { name: '輕鐵|Light Rail' } : getRoute(ic.line);
            const { zh, en } = splitBilingual(icRoute.name);
            const zhY = cy - (isZoom ? 2 : 1);
            const enY = cy + (isZoom ? 14 : 10);

            const estZhW = zh.length * m.zhSize * 1.02;
            const estEnW = en.length * m.enSize * 0.56;
            const zhFit = m.maxLabelW > 0 && estZhW > m.maxLabelW ? ` textLength="${m.maxLabelW.toFixed(1)}" lengthAdjust="spacingAndGlyphs"` : '';
            const enFit = m.maxLabelW > 0 && estEnW > m.maxLabelW ? ` textLength="${m.maxLabelW.toFixed(1)}" lengthAdjust="spacingAndGlyphs"` : '';

            labels += `
                <text x="${labelX}" y="${zhY}" text-anchor="${anchor}" class="svg-ic-zh" font-size="${m.zhSize}"${zhFit}>${escapeHtml(zh)}</text>
                <text x="${labelX}" y="${enY}" text-anchor="${anchor}" class="svg-ic-en" font-size="${m.enSize}"${enFit}>${escapeHtml(en)}</text>
            `;
        });

        return `<g>${bars}${labels}</g>`;
    }

    // Single-line interchange: classic vertical rounded stem rising UP from behind the station dot
    const ic = visible[0];
    const stemW = isZoom ? 24 : 16;
    const stemH = isZoom ? 66 : 52;
    const stemTop = trackY - stemH;
    const color = ic.isLRT ? '#d3a809' : getRoute(ic.line).color;
    const stem = `<rect x="${x - stemW / 2}" y="${stemTop}" width="${stemW}" height="${stemH}" rx="${stemW / 2}" fill="${color}"/>`;

    const zhSize = isZoom ? 21 : 15.5;
    const enSize = isZoom ? 14.5 : 10.5;
    const baseY = stemTop - 8;
    const icRoute = ic.isLRT ? { name: '輕鐵|Light Rail' } : getRoute(ic.line);
    const { zh, en } = splitBilingual(icRoute.name);
    const align = icEntry?.singleLabelAlign || 'middle';
    const labelX = align === 'end' ? (x + stemW / 2) : (align === 'start' ? (x - stemW / 2) : x);
    const label = `
        <text x="${labelX}" y="${baseY - enSize - 2}" text-anchor="${align}" class="svg-ic-zh" font-size="${zhSize}">${escapeHtml(zh)}</text>
        <text x="${labelX}" y="${baseY}" text-anchor="${align}" class="svg-ic-en" font-size="${enSize}">${escapeHtml(en)}</text>
    `;

    return `<g>${stem}${label}</g>`;
}

/**
 * Draws the authentic tall vertical rounded station capsule for multi-line interchanges (e.g. ADM / CEN / HOK).
 */
function svgMultiInterchangePill(x, trackY, count, isZoom, dotR, isNext, isDocked) {
    const m = getMultiInterchangeMetrics(count, trackY, isZoom, dotR, 1, false, 0);
    const fillCol = isNext && isDocked ? '#ffffff' : '#ffd000';
    const flashCls = isNext && !isDocked ? 'svg-next-flash' : '';
    return `<rect x="${x - m.pillRx}" y="${m.pillTop}" width="${m.pillW}" height="${m.pillBottom - m.pillTop}" rx="${m.pillRx}" fill="${fillCol}" stroke="#000000" stroke-width="${m.strokeW}" class="${flashCls}"/>`;
}

/**
 * Draws the authentic MTR white-filled, black-outlined right-pointing block arrow (⇨).
 * Outer <g> positions & rotates along the track leg; inner <g class="svg-arrow-anim"> gently pulses forward.
 */
function svgDirectionArrow(cx, cy, angleDeg = 0, scale = 1) {
    return `
        <g transform="translate(${cx},${cy}) rotate(${angleDeg}) scale(${scale})">
            <g class="svg-arrow-anim">
                <path d="M-11,-3.6 L0.5,-3.6 L0.5,-8.6 L11.5,0 L0.5,8.6 L0.5,3.6 L-11,3.6 Z"
                      fill="#ffffff" stroke="#0f1419" stroke-width="2" stroke-linejoin="round"/>
            </g>
        </g>
    `;
}

/**
 * Draws the exact East Rail Line Racecourse (馬場 只限賽馬日) compact U-arch above Fo Tan.
 * Normalizes xLeft/xRight so it renders identically in both UP (SHT->FOT->UNI) and DOWN (UNI->FOT->SHT).
 * When `viaRac` is true, lights up the arch solid blue, marks passed half grey, flashes RAC dot when next,
 * and places the animated ⇨ block arrow on the active arch leg.
 */
function svgRacecourseArc(xLeftSta, xFot, xRightSta, trackY, opts) {
    const { viaRac, racState, isZoom, isDocked } = opts;
    // racState: 'upcoming' | 'at_rac' | 'leaving_rac' | 'passed'
    const xLeft = Math.min(xLeftSta, xRightSta);
    const xRight = Math.max(xLeftSta, xRightSta);
    const xL = (xLeft + xFot) / 2;
    const xR = (xFot + xRight) / 2;
    const arcY = trackY - (isZoom ? 80 : 50);
    const rCorner = Math.min(isZoom ? 22 : 14, Math.max(6, Math.floor((xR - xL) / 2) - 4));
    const strokeW = isZoom ? 21 : 16;
    const passedCol = '#939ca6';
    const activeCol = '#53b7e8';
    const isPassedArch = racState === 'passed';
    const isLeavingRac = racState === 'leaving_rac';
    const isAtRac = racState === 'at_rac';
    const r = isZoom ? 19 : 14;
    const zhSize = isZoom ? 28 : 20;
    const enSize = isZoom ? 15.5 : 11.5;

    let archPaths = '';
    let arrowSvg = '';
    if (viaRac) {
        const leftHalfCol = (isPassedArch || isLeavingRac) ? passedCol : activeCol;
        const rightHalfCol = isPassedArch ? passedCol : activeCol;
        archPaths = `
            <path d="M ${xL} ${trackY} L ${xL} ${arcY + rCorner} Q ${xL} ${arcY} ${xL + rCorner} ${arcY} L ${xFot} ${arcY}"
                  fill="none" stroke="${leftHalfCol}" stroke-width="${strokeW}" stroke-linecap="butt"/>
            <path d="M ${xFot} ${arcY} L ${xR - rCorner} ${arcY} Q ${xR} ${arcY} ${xR} ${arcY + rCorner} L ${xR} ${trackY}"
                  fill="none" stroke="${rightHalfCol}" stroke-width="${strokeW}" stroke-linecap="butt"/>
        `;
        if (isAtRac) {
            arrowSvg = svgDirectionArrow(xL, (trackY + arcY) / 2 + 2, -90, isZoom ? 1.05 : 0.8);
        } else if (isLeavingRac) {
            arrowSvg = svgDirectionArrow(xR, (trackY + arcY) / 2 + 2, 90, isZoom ? 1.05 : 0.8);
        }
    } else {
        // Authentic compact, chunky, symmetric 4-segment dashed U-arch (greyed out since this train does not stop at Racecourse)
        const stubBase = trackY - (isZoom ? 13 : 11);
        const stubTop = trackY - (isZoom ? 30 : 20);
        const elbowStart = stubTop - (isZoom ? 14 : 8);
        archPaths = `
            <path d="M ${xL} ${stubBase} L ${xL} ${stubTop}" fill="none" stroke="${passedCol}" stroke-width="${strokeW}" stroke-linecap="butt"/>
            <path d="M ${xL} ${elbowStart} L ${xL} ${arcY + rCorner} Q ${xL} ${arcY} ${xL + rCorner} ${arcY} L ${xFot} ${arcY}"
                  fill="none" stroke="${passedCol}" stroke-width="${strokeW}" stroke-linecap="butt"/>
            <path d="M ${xFot} ${arcY} L ${xR - rCorner} ${arcY} Q ${xR} ${arcY} ${xR} ${arcY + rCorner} L ${xR} ${elbowStart}"
                  fill="none" stroke="${passedCol}" stroke-width="${strokeW}" stroke-linecap="butt"/>
            <path d="M ${xR} ${stubTop} L ${xR} ${stubBase}" fill="none" stroke="${passedCol}" stroke-width="${strokeW}" stroke-linecap="butt"/>
        `;
    }

    const racDotInactive = !viaRac || isPassedArch || isLeavingRac;
    const racFill = viaRac && !racDotInactive
        ? (isAtRac && isDocked ? '#ffffff' : '#ffd000')
        : '#ffffff';
    const racStroke = racDotInactive ? '#7c8691' : '#0f1419';
    const racFlash = viaRac && isAtRac && !isDocked ? ' svg-next-flash' : '';
    const passedCls = racDotInactive ? ' svg-passed' : '';

    return {
        xL,
        xR,
        svg: `
            <g>
                ${archPaths}
                ${arrowSvg}
                <circle cx="${xFot}" cy="${arcY}" r="${r}" fill="${racFill}" stroke="${racStroke}" stroke-width="${isZoom ? 4.5 : 3.5}" class="${racFlash}"/>
                <text x="${xFot}" y="${arcY - r - (isZoom ? 28 : 18)}" text-anchor="middle" class="svg-zh${passedCls}" font-size="${zhSize}">馬場 <tspan font-size="${Math.round(zhSize * 0.72)}">(只限賽馬日)</tspan></text>
                <text x="${xFot}" y="${arcY - r - (isZoom ? 9 : 5)}" text-anchor="middle" class="svg-en${passedCls}" font-size="${enSize}">Racecourse (Race days only)</text>
            </g>
        `
    };
}

/**
 * Helper to draw a horizontal track bar from xA to xB while carving out a dashed bypassed segment [gapL, gapR]
 * (used for Fo Tan on EAL when viaRoute === 'RAC').
 */
function svgHorizontalTrackWithBypass(xA, xB, trackY, color, strokeW, linecap, bypassGap) {
    if (xB <= xA) return '';
    if (!bypassGap || xB <= bypassGap.xL || xA >= bypassGap.xR) {
        return `<line x1="${xA}" y1="${trackY}" x2="${xB}" y2="${trackY}" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="${linecap}"/>`;
    }
    let out = '';
    if (xA < bypassGap.xL) {
        out += `<line x1="${xA}" y1="${trackY}" x2="${bypassGap.xL}" y2="${trackY}" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="${linecap}"/>`;
    }
    if (xB > bypassGap.xR) {
        out += `<line x1="${bypassGap.xR}" y1="${trackY}" x2="${xB}" y2="${trackY}" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="${linecap}"/>`;
    }
    return out;
}

/**
 * Renders the authentic MTR R-Train / Q-Train precision vector SVG Dynamic Route Map
 * in exact 2x native LCD coordinates (1280 x 364 = 2x of 640 x 182):
 * - Mode A: 5-station Zoomed Departure view (clean, huge, full-bleed track bars, no top/bottom chrome)
 * - Mode B: Full-line / Smart DRM with exact Racecourse U-arch (incl. via-RAC bypass), Y-forks
 *   (greyed inactive branch once passed), passed stems hidden, and white-filled black-outlined block arrow ⇨.
 */
function buildDrmSvgContent(state, route, isZoomMode) {
    const stations = state.stations;
    const nextIdx = state.nextIndex;
    const routeColor = route.color;
    const passedColor = '#939ca6';
    const passedStroke = '#7c8691';
    const isDocked = state.phase === JourneyPhase.DOCKED;
    const W = 1280;

    // For EAL via Racecourse, keep FOT on the horizontal mainline slot while lighting up the upper RAC arch!
    const isViaRac = state.route === 'EAL' && (state.viaRoute === 'RAC' || stations.includes('RAC'));
    const racGlobalIdx = isViaRac ? stations.indexOf('RAC') : -1;
    const displayStations = isViaRac
        ? stations.map(c => (c === 'RAC' ? 'FOT' : c))
        : stations;

    // ------------------------------------------------------------
    // MODE A: 5-STATION ZOOMED DEPARTURE VIEW (Exact match to 01_zoom_exc.png & overview_01..03.png!)
    // ------------------------------------------------------------
    if (isZoomMode) {
        const trackY = 176;
        const barH = 26;
        // Real R-Train Zoom window: [0..4] while nextIdx <= 2, then nextIdx - 3 (3 passed + next + 1 upcoming), clamped to last 5
        let start = nextIdx <= 2 ? 0 : Math.max(0, nextIdx - 3);
        let end = Math.min(displayStations.length - 1, start + 4);
        if (end - start < 4) start = Math.max(0, end - 4);

        const slice = displayStations.slice(start, end + 1);
        const relNext = nextIdx - start;

        const hasEalUpFork =
            state.route === 'EAL' &&
            state.direction === 'UP' &&
            slice.includes('SHS') &&
            (slice[slice.length - 1] === 'LOW' || slice[slice.length - 1] === 'LMC');

        const hasEalDownFork =
            state.route === 'EAL' &&
            state.direction === 'DOWN' &&
            start === 0 &&
            slice.includes('SHS') &&
            (slice[0] === 'LOW' || slice[0] === 'LMC');

        const hasTklUpFork =
            state.route === 'TKL' &&
            state.direction === 'UP' &&
            slice.includes('TKO') &&
            (slice[slice.length - 1] === 'POA' || slice[slice.length - 1] === 'LHP');

        const hasTklDownFork =
            state.route === 'TKL' &&
            state.direction === 'DOWN' &&
            start === 0 &&
            slice.includes('TKO') &&
            (slice[0] === 'POA' || slice[0] === 'LHP');

        let mainSlice = slice;
        let mainStart = start;
        if (hasEalUpFork) {
            mainSlice = slice.slice(0, -1); // ends at SHS
        } else if (hasEalDownFork) {
            const shsPos = slice.indexOf('SHS');
            mainSlice = slice.slice(shsPos);
            mainStart = start + shsPos;
        } else if (hasTklUpFork) {
            const tkoPos = slice.indexOf('TKO');
            mainSlice = slice.slice(0, tkoPos + 1); // ends at TKO
        } else if (hasTklDownFork) {
            const tkoPos = slice.indexOf('TKO');
            mainSlice = slice.slice(tkoPos);
            mainStart = start + tkoPos;
        }

        const icMeta = computeMultiInterchangeSides(mainSlice, mainStart, state.route, nextIdx, isViaRac);
        let padL = hasEalDownFork ? 290 : (hasTklDownFork ? 340 : (mainSlice.length <= 2 ? 320 : 152));
        let padR = hasEalUpFork ? 290 : (hasTklUpFork ? 340 : (mainSlice.length <= 2 ? 320 : 152));
        if (icMeta[0]?.isMulti && icMeta[0].side === -1) padL = Math.max(padL, 215);
        if (icMeta[mainSlice.length - 1]?.isMulti && icMeta[mainSlice.length - 1].side === 1) padR = Math.max(padR, 215);
        const step = mainSlice.length > 1 ? (W - padL - padR) / (mainSlice.length - 1) : 0;
        const xs = mainSlice.map((_, i) => padL + i * step);
        const relNextMain = nextIdx - mainStart;

        let trackLayer = '';
        let overlayLayer = '';

        // Compute EAL Racecourse U-arch geometry first so horizontal track can carve out bypassed Fo Tan if viaRac
        let racBypassGap = null;
        let racArchSvg = '';
        if (state.route === 'EAL' && mainSlice.includes('SHT') && mainSlice.includes('FOT') && mainSlice.includes('UNI')) {
            const iS = mainSlice.indexOf('SHT');
            const iF = mainSlice.indexOf('FOT');
            const iU = mainSlice.indexOf('UNI');
            const fotGlobal = mainStart + iF;
            let racState = 'upcoming';
            if (isViaRac) {
                if (nextIdx === fotGlobal) racState = 'at_rac';
                else if (nextIdx === fotGlobal + 1) racState = 'leaving_rac';
                else if (nextIdx > fotGlobal + 1) racState = 'passed';
            } else if (nextIdx > fotGlobal) {
                racState = 'passed';
            }
            const archRes = svgRacecourseArc(xs[iS], xs[iF], xs[iU], trackY, {
                viaRac: isViaRac,
                racState,
                isZoom: true,
                isDocked
            });
            racArchSvg = archRes.svg;
            if (isViaRac) {
                racBypassGap = { xL: archRes.xL, xR: archRes.xR, fotGlobal, racState };
            }
        }

        // Track bars extending cleanly off-edge when more stations exist before/after window
        const leftTrackStart = (!hasEalDownFork && !hasTklDownFork && start > 0) ? 0 : (xs[0] ?? 0);
        const rightTrackEnd = (!hasEalUpFork && !hasTklUpFork && end < displayStations.length - 1) ? W : (xs[mainSlice.length - 1] ?? W);

        const prevIdxInMain = Math.min(Math.max(0, relNextMain - 1), mainSlice.length - 1);
        if (relNextMain > 0 && xs.length > 0) {
            const xEndPass = xs[prevIdxInMain];
            trackLayer += svgHorizontalTrackWithBypass(leftTrackStart, xEndPass, trackY, passedColor, barH, 'butt', racBypassGap);
        }
        if (relNextMain < mainSlice.length && xs.length > 0) {
            const xStartUp = relNextMain > 0 ? xs[relNextMain - 1] : leftTrackStart;
            trackLayer += svgHorizontalTrackWithBypass(xStartUp, rightTrackEnd, trackY, routeColor, barH, 'butt', racBypassGap);
            const arrowSuppressedByRac = isViaRac && (nextIdx === racGlobalIdx || nextIdx === racGlobalIdx + 1);
            if (relNextMain > 0 && !arrowSuppressedByRac) {
                const arrowX = (xs[relNextMain - 1] + xs[relNextMain]) / 2;
                overlayLayer += svgDirectionArrow(arrowX, trackY, 0, 1.35);
            }
        }

        // Dashed bypassed Fo Tan mainline segment + Racecourse U-arch
        if (racBypassGap) {
            trackLayer += `<line x1="${racBypassGap.xL}" y1="${trackY}" x2="${racBypassGap.xR}" y2="${trackY}" stroke="${passedColor}" stroke-width="${barH - 8}" stroke-dasharray="14 10" stroke-linecap="butt"/>`;
        }
        if (racArchSvg) {
            trackLayer += racArchSvg;
        }

        // EAL UP Y-fork at right end of zoomed window (SHS -> upper 落馬洲 LMC [west] / lower 羅湖 LOW [east])
        if (hasEalUpFork) {
            const xShs = xs[mainSlice.length - 1];
            const xBend = xShs + 96;
            const xForkEnd = W - 115;
            const yLmc = trackY - 76;
            const yLow = trackY + 76;
            const toLmc = state.destCode === 'LMC';
            const shsIdxGlobal = mainStart + mainSlice.length - 1;
            const atBranchLeg = nextIdx > shsIdxGlobal;

            const lowActive = !toLmc;
            const lmcActive = toLmc;
            const lowCol = lowActive ? routeColor : passedColor;
            const lmcCol = lmcActive ? routeColor : passedColor;

            trackLayer += `<path d="M ${xShs} ${trackY} L ${xBend} ${yLmc} L ${xForkEnd} ${yLmc}" fill="none" stroke="${lmcCol}" stroke-width="${barH - 4}" ${lmcActive ? 'stroke-linecap="round"' : 'stroke-dasharray="32 14" stroke-linecap="butt"'} stroke-linejoin="round"/>`;
            trackLayer += `<path d="M ${xShs} ${trackY} L ${xBend} ${yLow} L ${xForkEnd} ${yLow}" fill="none" stroke="${lowCol}" stroke-width="${barH - 4}" ${lowActive ? 'stroke-linecap="round"' : 'stroke-dasharray="32 14" stroke-linecap="butt"'} stroke-linejoin="round"/>`;

            if (atBranchLeg) {
                const targetY = toLmc ? yLmc : yLow;
                const angle = Math.atan2(targetY - trackY, xBend - xShs) * 180 / Math.PI;
                overlayLayer += svgDirectionArrow((xShs + xBend) / 2, (trackY + targetY) / 2, angle, 1.25);
            }

            const lmcDocked = lmcActive && atBranchLeg && isDocked;
            const lowDocked = lowActive && atBranchLeg && isDocked;
            const lowFlash = lowActive && atBranchLeg && !isDocked;
            const lmcFlash = lmcActive && atBranchLeg && !isDocked;
            overlayLayer += `<circle cx="${xForkEnd}" cy="${yLmc}" r="19" fill="${lmcActive && !lmcDocked ? '#ffd000' : '#ffffff'}" stroke="${lmcActive ? '#000000' : passedStroke}" stroke-width="4.5" class="${lmcFlash ? 'svg-next-flash' : ''}"/>`;
            overlayLayer += `<circle cx="${xForkEnd}" cy="${yLow}" r="19" fill="${lowActive && !lowDocked ? '#ffd000' : '#ffffff'}" stroke="${lowActive ? '#000000' : passedStroke}" stroke-width="4.5" class="${lowFlash ? 'svg-next-flash' : ''}"/>`;
            overlayLayer += svgStationLabel(xForkEnd, yLmc + 48, 'LMC', !lmcActive, 30, 17);
            overlayLayer += svgStationLabel(xForkEnd, yLow + 48, 'LOW', !lowActive, 30, 17);
        }

        // EAL DOWN Left-Side Mirrored Y-Fork in Zoom window (upper 羅湖 LOW / lower 落馬洲 LMC -> 上水 SHS)
        if (hasEalDownFork) {
            const xShs = xs[0];
            const xBend = xShs - 96;
            const xBranch = 115;
            const yLow = trackY - 76;
            const yLmc = trackY + 76;
            const fromLmc = stations[0] === 'LMC';
            const shsGlobalIdx = mainStart;
            const onForkLeg = nextIdx === shsGlobalIdx;
            const atOrigin = nextIdx === 0;

            const lowActive = !fromLmc;
            const lmcActive = fromLmc;
            const lowCol = (lowActive && (onForkLeg || atOrigin)) ? routeColor : passedColor;
            const lmcCol = (lmcActive && (onForkLeg || atOrigin)) ? routeColor : passedColor;

            trackLayer += `<path d="M ${xBranch} ${yLow} L ${xBend} ${yLow} L ${xShs} ${trackY - 10}" fill="none" stroke="${lowCol}" stroke-width="${barH - 4}" ${lowActive ? 'stroke-linecap="round"' : 'stroke-dasharray="32 14" stroke-linecap="butt"'} stroke-linejoin="round"/>`;
            trackLayer += `<path d="M ${xBranch} ${yLmc} L ${xBend} ${yLmc} L ${xShs} ${trackY + 10}" fill="none" stroke="${lmcCol}" stroke-width="${barH - 4}" ${lmcActive ? 'stroke-linecap="round"' : 'stroke-dasharray="32 14" stroke-linecap="butt"'} stroke-linejoin="round"/>`;

            if (onForkLeg) {
                const startY = fromLmc ? yLmc : yLow;
                const targetY = fromLmc ? trackY + 10 : trackY - 10;
                const angle = Math.atan2(targetY - startY, xShs - xBend) * 180 / Math.PI;
                overlayLayer += svgDirectionArrow((xBend + xShs) / 2, (startY + targetY) / 2, angle, 1.25);
            }

            const lowIsNext = lowActive && atOrigin;
            const lmcIsNext = lmcActive && atOrigin;
            overlayLayer += `<circle cx="${xBranch}" cy="${yLow}" r="19" fill="${lowIsNext && !isDocked ? '#ffd000' : '#ffffff'}" stroke="${lowIsNext ? '#000000' : passedStroke}" stroke-width="4.5" class="${lowIsNext && !isDocked ? 'svg-next-flash' : ''}"/>`;
            overlayLayer += `<circle cx="${xBranch}" cy="${yLmc}" r="19" fill="${lmcIsNext && !isDocked ? '#ffd000' : '#ffffff'}" stroke="${lmcIsNext ? '#000000' : passedStroke}" stroke-width="4.5" class="${lmcIsNext && !isDocked ? 'svg-next-flash' : ''}"/>`;
            overlayLayer += svgStationLabel(xBranch, yLow + 48, 'LOW', !lowIsNext, 30, 17);
            overlayLayer += svgStationLabel(xBranch, yLmc + 48, 'LMC', !lmcIsNext, 30, 17);
        }

        // TKL UP Right-Side Y-Fork in Zoom window (將軍澳 TKO -> upper 坑口 HAH -> 寶琳 POA / lower 康城 LHP)
        if (hasTklUpFork) {
            const xTko = xs[mainSlice.length - 1];
            const xBend = xTko + 72;
            const xHah = xTko + 148;
            const xPoa = W - 92;
            const yUp = trackY - 76;
            const yDn = trackY + 76;
            const toLhp = state.destCode === 'LHP';
            const tkoGlobalIdx = mainStart + mainSlice.length - 1;

            const poaActive = !toLhp;
            const lhpActive = toLhp;
            const poaCol = poaActive ? routeColor : passedColor;
            const lhpCol = lhpActive ? routeColor : passedColor;

            trackLayer += `<path d="M ${xTko} ${trackY - 8} L ${xBend} ${yUp} L ${xPoa} ${yUp}" fill="none" stroke="${poaCol}" stroke-width="${barH - 4}" ${poaActive ? 'stroke-linecap="round"' : 'stroke-dasharray="30 14" stroke-linecap="butt"'} stroke-linejoin="round"/>`;
            trackLayer += `<path d="M ${xTko} ${trackY + 8} L ${xBend} ${yDn} L ${xPoa} ${yDn}" fill="none" stroke="${lhpCol}" stroke-width="${barH - 4}" ${lhpActive ? 'stroke-linecap="round"' : 'stroke-dasharray="30 14" stroke-linecap="butt"'} stroke-linejoin="round"/>`;

            const hahPassed = poaActive && nextIdx > tkoGlobalIdx + 1;
            const hahNext = poaActive && nextIdx === tkoGlobalIdx + 1;
            const poaNext = poaActive && nextIdx === tkoGlobalIdx + 2;
            const lhpNext = lhpActive && nextIdx === tkoGlobalIdx + 1;
            if (hahPassed) {
                trackLayer += `<path d="M ${xTko} ${trackY - 8} L ${xBend} ${yUp} L ${xHah} ${yUp}" fill="none" stroke="${passedColor}" stroke-width="${barH - 4}" stroke-linecap="round" stroke-linejoin="round"/>`;
            }

            if (hahNext || lhpNext) {
                const startY = lhpNext ? trackY + 8 : trackY - 8;
                const targetY = lhpNext ? yDn : yUp;
                const angle = Math.atan2(targetY - startY, xBend - xTko) * 180 / Math.PI;
                overlayLayer += svgDirectionArrow((xTko + xBend) / 2, (startY + targetY) / 2, angle, 1.15);
            } else if (poaNext) {
                overlayLayer += svgDirectionArrow((xHah + xPoa) / 2, yUp, 0, 1.15);
            }

            overlayLayer += `<circle cx="${xHah}" cy="${yUp}" r="18" fill="${!poaActive || hahPassed || (hahNext && isDocked) ? '#ffffff' : '#ffd000'}" stroke="${poaActive && !hahPassed ? '#000000' : passedStroke}" stroke-width="4.2" class="${hahNext && !isDocked ? 'svg-next-flash' : ''}"/>`;
            overlayLayer += `<circle cx="${xPoa}" cy="${yUp}" r="18" fill="${poaActive && !(poaNext && isDocked) ? '#ffd000' : '#ffffff'}" stroke="${poaActive ? '#000000' : passedStroke}" stroke-width="4.2" class="${poaNext && !isDocked ? 'svg-next-flash' : ''}"/>`;
            overlayLayer += `<circle cx="${xPoa}" cy="${yDn}" r="18" fill="${lhpActive && !(lhpNext && isDocked) ? '#ffd000' : '#ffffff'}" stroke="${lhpActive ? '#000000' : passedStroke}" stroke-width="4.2" class="${lhpNext && !isDocked ? 'svg-next-flash' : ''}"/>`;
            overlayLayer += svgStationLabel(xHah, yUp + 46, 'HAH', !poaActive || hahPassed, 26, 15);
            overlayLayer += svgStationLabel(xPoa, yUp + 46, 'POA', !poaActive, 26, 15);
            overlayLayer += svgStationLabel(xPoa, yDn + 46, 'LHP', !lhpActive, 26, 15);
        }

        // TKL DOWN Left-Side Mirrored Y-Fork in Zoom window (upper 寶琳 POA -> 坑口 HAH / lower 康城 LHP -> 將軍澳 TKO)
        if (hasTklDownFork) {
            const xTko = xs[0];
            const xBend = xTko - 72;
            const xHah = xTko - 148;
            const xPoa = 92;
            const yUp = trackY - 76;
            const yDn = trackY + 76;
            const fromLhp = stations[0] === 'LHP';
            const tkoGlobalIdx = mainStart;

            const poaActive = !fromLhp;
            const lhpActive = fromLhp;
            const atOrigin = nextIdx === 0;
            const onHahLeg = poaActive && nextIdx === 1;
            const onTkoFromHah = poaActive && nextIdx === tkoGlobalIdx;
            const onTkoFromLhp = lhpActive && nextIdx === tkoGlobalIdx;

            const poaCol = (poaActive && nextIdx <= tkoGlobalIdx) ? routeColor : passedColor;
            const lhpCol = (lhpActive && nextIdx <= tkoGlobalIdx) ? routeColor : passedColor;

            trackLayer += `<path d="M ${xPoa} ${yUp} L ${xBend} ${yUp} L ${xTko} ${trackY - 8}" fill="none" stroke="${poaCol}" stroke-width="${barH - 4}" ${poaActive ? 'stroke-linecap="round"' : 'stroke-dasharray="34 16" stroke-linecap="butt"'} stroke-linejoin="round"/>`;
            if (poaActive && onTkoFromHah) {
                trackLayer += `<line x1="${xPoa}" y1="${yUp}" x2="${xHah}" y2="${yUp}" stroke="${passedColor}" stroke-width="${barH - 4}" stroke-linecap="round"/>`;
            }
            trackLayer += `<path d="M ${xPoa} ${yDn} L ${xBend} ${yDn} L ${xTko} ${trackY + 8}" fill="none" stroke="${lhpCol}" stroke-width="${barH - 4}" ${lhpActive ? 'stroke-linecap="round"' : 'stroke-dasharray="34 16" stroke-linecap="butt"'} stroke-linejoin="round"/>`;

            if (onHahLeg) {
                overlayLayer += svgDirectionArrow((xPoa + xHah) / 2, yUp, 0, 1.15);
            } else if (onTkoFromHah || onTkoFromLhp) {
                const startY = onTkoFromLhp ? yDn : yUp;
                const targetY = onTkoFromLhp ? trackY + 8 : trackY - 8;
                const angle = Math.atan2(targetY - startY, xTko - xBend) * 180 / Math.PI;
                overlayLayer += svgDirectionArrow((xBend + xTko) / 2, (startY + targetY) / 2, angle, 1.15);
            }

            const poaIsNext = poaActive && atOrigin;
            const lhpIsNext = lhpActive && atOrigin;
            const hahPassed = !poaActive || nextIdx > 1;
            overlayLayer += `<circle cx="${xPoa}" cy="${yUp}" r="18" fill="${poaIsNext && !isDocked ? '#ffd000' : '#ffffff'}" stroke="${poaIsNext ? '#000000' : passedStroke}" stroke-width="4.2" class="${poaIsNext && !isDocked ? 'svg-next-flash' : ''}"/>`;
            overlayLayer += `<circle cx="${xHah}" cy="${yUp}" r="18" fill="${poaActive && !hahPassed && !(onHahLeg && isDocked) ? '#ffd000' : '#ffffff'}" stroke="${poaActive && !hahPassed ? '#000000' : passedStroke}" stroke-width="4.2" class="${onHahLeg && !isDocked ? 'svg-next-flash' : ''}"/>`;
            overlayLayer += `<circle cx="${xPoa}" cy="${yDn}" r="18" fill="${lhpIsNext && !isDocked ? '#ffd000' : '#ffffff'}" stroke="${lhpIsNext ? '#000000' : passedStroke}" stroke-width="4.2" class="${lhpIsNext && !isDocked ? 'svg-next-flash' : ''}"/>`;
            overlayLayer += svgStationLabel(xPoa, yUp + 46, 'POA', !poaIsNext, 26, 15);
            overlayLayer += svgStationLabel(xHah, yUp + 46, 'HAH', hahPassed, 26, 15);
            overlayLayer += svgStationLabel(xPoa, yDn + 46, 'LHP', !lhpIsNext, 26, 15);
        }

        // Interchange stems/bars behind station circles/capsules
        mainSlice.forEach((code, i) => {
            const globalIdx = mainStart + i;
            const isBypassedFot = isViaRac && code === 'FOT';
            const isPassed = globalIdx < nextIdx || isBypassedFot;
            trackLayer += svgInterchangeStems(xs[i], trackY, state.route, code, isPassed, true, icMeta[i], 21, step);
        });

        // Station dots/capsules & labels
        mainSlice.forEach((code, i) => {
            const globalIdx = mainStart + i;
            const isBypassedFot = isViaRac && code === 'FOT';
            const isPassed = globalIdx < nextIdx || isBypassedFot;
            const isNext = !isBypassedFot && globalIdx === nextIdx;
            const x = xs[i];

            const isJunctionPill =
                ((hasEalUpFork || hasEalDownFork) && code === 'SHS') ||
                ((hasTklUpFork || hasTklDownFork) && code === 'TKO');

            if (isJunctionPill) {
                const fillCol = isPassed ? '#faf8ef' : (isNext && isDocked ? '#ffffff' : '#ffd000');
                const flashCls = isNext && !isDocked ? 'svg-next-flash' : '';
                overlayLayer += `<rect x="${x - 16}" y="${trackY - 40}" width="32" height="76" rx="16" fill="${fillCol}" stroke="${isPassed ? passedStroke : '#000000'}" stroke-width="4.5" class="${flashCls}"/>`;
                overlayLayer += svgStationLabel(x, trackY + 66, code, isPassed, 34, 18.5);
            } else if (icMeta[i]?.isMulti) {
                overlayLayer += svgMultiInterchangePill(x, trackY, icMeta[i].interchanges.length, true, 21, isNext, isDocked);
                overlayLayer += svgStationLabel(x, trackY + 56, code, isPassed, 36, 19.5);
            } else {
                const r = 21;
                const fillCol = isPassed ? '#ffffff' : (isNext && isDocked ? '#ffffff' : '#ffd000');
                const strokeCol = isPassed ? passedStroke : '#000000';
                const flashCls = isNext && !isDocked ? 'svg-next-flash' : '';
                overlayLayer += `<circle cx="${x}" cy="${trackY}" r="${r}" fill="${fillCol}" stroke="${strokeCol}" stroke-width="4.8" class="${flashCls}"/>`;
                overlayLayer += svgStationLabel(x, trackY + 56, code, isPassed, 36, 19.5);
            }
        });

        return trackLayer + overlayLayer;
    }

    // ------------------------------------------------------------
    // MODE B: AUTHENTIC FULL-LINE / SMART DRM VIEW (Exact match to 02_cruise_exc_clean.png & 12_terminus_lmc.png!)
    // ------------------------------------------------------------
    const trackY = 184;
    const isEalFullFork =
        state.route === 'EAL' &&
        state.direction === 'UP' &&
        displayStations.includes('SHS') &&
        (displayStations[displayStations.length - 1] === 'LOW' || displayStations[displayStations.length - 1] === 'LMC');

    const isEalDownFork =
        state.route === 'EAL' &&
        state.direction === 'DOWN' &&
        displayStations.includes('SHS') &&
        (displayStations[0] === 'LOW' || displayStations[0] === 'LMC');

    const isTklFullFork =
        state.route === 'TKL' &&
        state.direction === 'UP' &&
        displayStations.includes('TKO') &&
        (displayStations[displayStations.length - 1] === 'POA' || displayStations[displayStations.length - 1] === 'LHP');

    const isTklDownFork =
        state.route === 'TKL' &&
        state.direction === 'DOWN' &&
        displayStations.includes('TKO') &&
        (displayStations[0] === 'POA' || displayStations[0] === 'LHP');

    // Determine visible main stations
    let visibleStations = displayStations;
    let offsetIdx = 0;
    const useSmartSlice = SETTINGS.mapStyle === MapStyle.SMART && !isEalFullFork && !isEalDownFork && displayStations.length > 14;
    if (useSmartSlice) {
        const maxSlots = 11;
        let s = Math.max(0, nextIdx - 3);
        let e = Math.min(displayStations.length - 1, s + maxSlots - 1);
        if (e - s + 1 < maxSlots) s = Math.max(0, e - maxSlots + 1);
        visibleStations = displayStations.slice(s, e + 1);
        offsetIdx = s;
    }

    let mainList = visibleStations;
    let mainOffset = offsetIdx;
    if (isEalFullFork) {
        mainList = visibleStations.slice(0, -1); // ends at SHS
    } else if (isEalDownFork) {
        const shsPos = visibleStations.indexOf('SHS');
        mainList = visibleStations.slice(shsPos); // starts at SHS
        mainOffset = offsetIdx + shsPos;
    } else if (isTklFullFork) {
        const tkoPos = visibleStations.indexOf('TKO');
        mainList = visibleStations.slice(0, tkoPos + 1); // ends at TKO
    } else if (isTklDownFork) {
        const tkoPos = visibleStations.indexOf('TKO');
        mainList = visibleStations.slice(tkoPos); // starts at TKO
        mainOffset = offsetIdx + tkoPos;
    }

    const n = mainList.length;
    const icMeta = computeMultiInterchangeSides(mainList, mainOffset, state.route, nextIdx, isViaRac);
    let padL = isEalDownFork ? 206 : (isTklDownFork ? 250 : (n <= 2 ? 260 : (n > 16 ? 38 : 56)));
    let padR = isEalFullFork ? 206 : (isTklFullFork ? 250 : (n <= 2 ? 260 : (n > 16 ? 38 : 56)));
    if (icMeta[0]?.isMulti && icMeta[0].side === -1) padL = Math.max(padL, 156);
    if (icMeta[n - 1]?.isMulti && icMeta[n - 1].side === 1) padR = Math.max(padR, 156);
    const step = n > 1 ? (W - padL - padR) / (n - 1) : 0;
    const xs = mainList.map((_, i) => padL + i * step);

    const barH = n > 18 ? 16 : 22;
    const dotR = n > 18 ? 10.5 : 14;
    const zhSize = n > 18 ? 16 : (n > 12 ? 21.5 : 26);
    const enSize = n > 18 ? 9 : (n > 12 ? 10.6 : 13.8);
    const labelMaxW = step > 0 ? Math.max(48, step * 0.88) : 0;

    let trackLayer = '';
    let overlayLayer = '';

    // Compute EAL Racecourse compact U-arch geometry first so horizontal track carves out bypassed Fo Tan if viaRac
    let racBypassGap = null;
    let racArchSvg = '';
    if (state.route === 'EAL' && mainList.includes('SHT') && mainList.includes('FOT') && mainList.includes('UNI')) {
        const iS = mainList.indexOf('SHT');
        const iF = mainList.indexOf('FOT');
        const iU = mainList.indexOf('UNI');
        const fotGlobal = mainOffset + iF;
        let racState = 'upcoming';
        if (isViaRac) {
            if (nextIdx === fotGlobal) racState = 'at_rac';
            else if (nextIdx === fotGlobal + 1) racState = 'leaving_rac';
            else if (nextIdx > fotGlobal + 1) racState = 'passed';
        } else if (nextIdx > fotGlobal) {
            racState = 'passed';
        }
        const archRes = svgRacecourseArc(xs[iS], xs[iF], xs[iU], trackY, {
            viaRac: isViaRac,
            racState,
            isZoom: false,
            isDocked
        });
        racArchSvg = archRes.svg;
        if (isViaRac) {
            racBypassGap = { xL: archRes.xL, xR: archRes.xR, fotGlobal, racState };
        }
    }

    // Main horizontal track bars (passed grey + upcoming route-colored)
    const relNext = nextIdx - mainOffset;

    if (relNext > 0 && n > 1) {
        const passedEndIdx = Math.min(relNext - 1, n - 1);
        trackLayer += svgHorizontalTrackWithBypass(xs[0], xs[passedEndIdx], trackY, passedColor, barH, 'round', racBypassGap);
    }

    if (relNext < n && n > 1) {
        const startUpIdx = Math.max(0, relNext - 1);
        trackLayer += svgHorizontalTrackWithBypass(xs[startUpIdx], xs[n - 1], trackY, routeColor, barH, 'round', racBypassGap);
        const arrowSuppressedByRac = isViaRac && (nextIdx === racGlobalIdx || nextIdx === racGlobalIdx + 1);
        if (relNext > 0 && !arrowSuppressedByRac) {
            const arrowX = (xs[relNext - 1] + xs[relNext]) / 2;
            overlayLayer += svgDirectionArrow(arrowX, trackY, 0, n > 16 ? 0.85 : 1.05);
        }
    }

    // Dashed bypassed Fo Tan horizontal segment + Racecourse U-arch
    if (racBypassGap) {
        trackLayer += `<line x1="${racBypassGap.xL}" y1="${trackY}" x2="${racBypassGap.xR}" y2="${trackY}" stroke="${passedColor}" stroke-width="${barH - 8}" stroke-dasharray="8 6" stroke-linecap="butt"/>`;
    }
    if (racArchSvg) {
        trackLayer += racArchSvg;
    }

    // EAL UP Right-Side Y-Fork (上水 SHS -> upper 落馬洲 LMC [west] / lower 羅湖 LOW [east])
    if (isEalFullFork) {
        const xShs = xs[n - 1];
        const xBend = xShs + 104;
        const xBranch = W - 56;
        const yLmc = 104;
        const yLow = 238;
        const toLmc = state.destCode === 'LMC';
        const shsGlobalIdx = mainOffset + n - 1;
        const atBranchLeg = nextIdx > shsGlobalIdx;

        const lowActive = !toLmc;
        const lmcActive = toLmc;
        const lowCol = lowActive ? routeColor : passedColor;
        const lmcCol = lmcActive ? routeColor : passedColor;

        trackLayer += `<path d="M ${xShs} ${trackY - 10} L ${xBend} ${yLmc} L ${xBranch} ${yLmc}" fill="none" stroke="${lmcCol}" stroke-width="${barH - 2}" ${lmcActive ? 'stroke-linecap="round"' : 'stroke-dasharray="28 12" stroke-linecap="butt"'} stroke-linejoin="round"/>`;
        trackLayer += `<path d="M ${xShs} ${trackY + 10} L ${xBend} ${yLow} L ${xBranch} ${yLow}" fill="none" stroke="${lowCol}" stroke-width="${barH - 2}" ${lowActive ? 'stroke-linecap="round"' : 'stroke-dasharray="28 12" stroke-linecap="butt"'} stroke-linejoin="round"/>`;

        if (atBranchLeg) {
            const startY = toLmc ? trackY - 10 : trackY + 10;
            const targetY = toLmc ? yLmc : yLow;
            const midX = (xShs + xBend) / 2 + 4;
            const midY = (startY + targetY) / 2;
            const angle = Math.atan2(targetY - startY, xBend - xShs) * 180 / Math.PI;
            overlayLayer += svgDirectionArrow(midX, midY, angle, 1.0);
        }

        const lmcDocked = lmcActive && atBranchLeg && isDocked;
        const lowDocked = lowActive && atBranchLeg && isDocked;
        const lowFlash = lowActive && atBranchLeg && !isDocked;
        const lmcFlash = lmcActive && atBranchLeg && !isDocked;
        overlayLayer += `<circle cx="${xBranch}" cy="${yLmc}" r="${dotR}" fill="${lmcActive && !lmcDocked ? '#ffd000' : '#ffffff'}" stroke="${lmcActive ? '#000000' : passedStroke}" stroke-width="3.8" class="${lmcFlash ? 'svg-next-flash' : ''}"/>`;
        overlayLayer += `<circle cx="${xBranch}" cy="${yLow}" r="${dotR}" fill="${lowActive && !lowDocked ? '#ffd000' : '#ffffff'}" stroke="${lowActive ? '#000000' : passedStroke}" stroke-width="3.8" class="${lowFlash ? 'svg-next-flash' : ''}"/>`;
        overlayLayer += svgStationLabel(xBranch, yLmc + 38, 'LMC', !lmcActive, 22, 12);
        overlayLayer += svgStationLabel(xBranch, yLow + 38, 'LOW', !lowActive, 22, 12);
    }

    // EAL DOWN Left-Side Mirrored Y-Fork (upper 羅湖 LOW / lower 落馬洲 LMC -> 上水 SHS)
    if (isEalDownFork) {
        const xShs = xs[0];
        const xBend = xShs - 104;
        const xBranch = 56;
        const yLow = 114;
        const yLmc = 240;
        const fromLmc = stations[0] === 'LMC';
        const shsGlobalIdx = mainOffset;
        const passedFork = nextIdx > shsGlobalIdx;
        const onForkLeg = nextIdx === shsGlobalIdx;
        const atOrigin = nextIdx === 0;

        const lowActive = !fromLmc;
        const lmcActive = fromLmc;
        const lowCol = (lowActive && (onForkLeg || atOrigin)) ? routeColor : passedColor;
        const lmcCol = (lmcActive && (onForkLeg || atOrigin)) ? routeColor : passedColor;

        trackLayer += `<path d="M ${xBranch} ${yLow} L ${xBend} ${yLow} L ${xShs} ${trackY - 10}" fill="none" stroke="${lowCol}" stroke-width="${barH - 2}" ${lowActive ? 'stroke-linecap="round"' : 'stroke-dasharray="28 12" stroke-linecap="butt"'} stroke-linejoin="round"/>`;
        trackLayer += `<path d="M ${xBranch} ${yLmc} L ${xBend} ${yLmc} L ${xShs} ${trackY + 10}" fill="none" stroke="${lmcCol}" stroke-width="${barH - 2}" ${lmcActive ? 'stroke-linecap="round"' : 'stroke-dasharray="28 12" stroke-linecap="butt"'} stroke-linejoin="round"/>`;

        if (onForkLeg) {
            const startY = fromLmc ? yLmc : yLow;
            const targetY = fromLmc ? trackY + 10 : trackY - 10;
            const midX = (xBend + xShs) / 2 - 4;
            const midY = (startY + targetY) / 2;
            const angle = Math.atan2(targetY - startY, xShs - xBend) * 180 / Math.PI;
            overlayLayer += svgDirectionArrow(midX, midY, angle, 1.0);
        }

        const lowIsNext = lowActive && atOrigin;
        const lmcIsNext = lmcActive && atOrigin;
        const lowPassed = passedFork || onForkLeg || !lowActive;
        const lmcPassed = passedFork || onForkLeg || !lmcActive;
        overlayLayer += `<circle cx="${xBranch}" cy="${yLow}" r="${dotR}" fill="${lowIsNext && !isDocked ? '#ffd000' : '#ffffff'}" stroke="${lowIsNext ? '#000000' : passedStroke}" stroke-width="3.8" class="${lowIsNext && !isDocked ? 'svg-next-flash' : ''}"/>`;
        overlayLayer += `<circle cx="${xBranch}" cy="${yLmc}" r="${dotR}" fill="${lmcIsNext && !isDocked ? '#ffd000' : '#ffffff'}" stroke="${lmcIsNext ? '#000000' : passedStroke}" stroke-width="3.8" class="${lmcIsNext && !isDocked ? 'svg-next-flash' : ''}"/>`;
        overlayLayer += svgStationLabel(xBranch, yLow + 36, 'LOW', lowPassed, 22, 12);
        overlayLayer += svgStationLabel(xBranch, yLmc + 36, 'LMC', lmcPassed, 22, 12);
    }

    // TKL UP Right-Side Y-Fork (將軍澳 TKO -> upper 坑口 HAH -> 寶琳 POA / lower 康城 LHP)
    if (isTklFullFork) {
        const xTko = xs[n - 1];
        const xBend = xTko + 56;
        const xHah = xTko + 108;
        const xPoa = W - 56;
        const yUp = 114;
        const yDn = 238;
        const toLhp = state.destCode === 'LHP';
        const tkoGlobalIdx = mainOffset + n - 1;

        const poaActive = !toLhp;
        const lhpActive = toLhp;
        const poaCol = poaActive ? routeColor : passedColor;
        const lhpCol = lhpActive ? routeColor : passedColor;

        trackLayer += `<path d="M ${xTko} ${trackY - 8} L ${xBend} ${yUp} L ${xPoa} ${yUp}" fill="none" stroke="${poaCol}" stroke-width="${barH - 2}" ${poaActive ? 'stroke-linecap="round"' : 'stroke-dasharray="26 12" stroke-linecap="butt"'} stroke-linejoin="round"/>`;
        trackLayer += `<path d="M ${xTko} ${trackY + 8} L ${xBend} ${yDn} L ${xPoa} ${yDn}" fill="none" stroke="${lhpCol}" stroke-width="${barH - 2}" ${lhpActive ? 'stroke-linecap="round"' : 'stroke-dasharray="26 12" stroke-linecap="butt"'} stroke-linejoin="round"/>`;

        const hahPassed = poaActive && nextIdx > tkoGlobalIdx + 1;
        const hahNext = poaActive && nextIdx === tkoGlobalIdx + 1;
        const poaNext = poaActive && nextIdx === tkoGlobalIdx + 2;
        const lhpNext = lhpActive && nextIdx === tkoGlobalIdx + 1;

        if (hahPassed) {
            trackLayer += `<path d="M ${xTko} ${trackY - 8} L ${xBend} ${yUp} L ${xHah} ${yUp}" fill="none" stroke="${passedColor}" stroke-width="${barH - 2}" stroke-linecap="round" stroke-linejoin="round"/>`;
        }

        if (hahNext || lhpNext) {
            const startY = lhpNext ? trackY + 8 : trackY - 8;
            const targetY = lhpNext ? yDn : yUp;
            const angle = Math.atan2(targetY - startY, xBend - xTko) * 180 / Math.PI;
            overlayLayer += svgDirectionArrow((xTko + xBend) / 2, (startY + targetY) / 2, angle, 0.95);
        } else if (poaNext) {
            overlayLayer += svgDirectionArrow((xHah + xPoa) / 2, yUp, 0, 0.95);
        }

        overlayLayer += `<circle cx="${xHah}" cy="${yUp}" r="${dotR}" fill="${!poaActive || hahPassed || (hahNext && isDocked) ? '#ffffff' : '#ffd000'}" stroke="${poaActive && !hahPassed ? '#000000' : passedStroke}" stroke-width="3.6" class="${hahNext && !isDocked ? 'svg-next-flash' : ''}"/>`;
        overlayLayer += `<circle cx="${xPoa}" cy="${yUp}" r="${dotR}" fill="${poaActive && !(poaNext && isDocked) ? '#ffd000' : '#ffffff'}" stroke="${poaActive ? '#000000' : passedStroke}" stroke-width="3.6" class="${poaNext && !isDocked ? 'svg-next-flash' : ''}"/>`;
        overlayLayer += `<circle cx="${xPoa}" cy="${yDn}" r="${dotR}" fill="${lhpActive && !(lhpNext && isDocked) ? '#ffd000' : '#ffffff'}" stroke="${lhpActive ? '#000000' : passedStroke}" stroke-width="3.6" class="${lhpNext && !isDocked ? 'svg-next-flash' : ''}"/>`;

        overlayLayer += svgStationLabel(xHah, yUp + 36, 'HAH', !poaActive || hahPassed, 20, 11);
        overlayLayer += svgStationLabel(xPoa, yUp + 36, 'POA', !poaActive, 20, 11);
        overlayLayer += svgStationLabel(xPoa, yDn + 36, 'LHP', !lhpActive, 20, 11);
    }

    // TKL DOWN Left-Side Mirrored Y-Fork (upper 寶琳 POA -> 坑口 HAH / lower 康城 LHP -> 將軍澳 TKO)
    if (isTklDownFork) {
        const xTko = xs[0];
        const xBend = xTko - 56;
        const xHah = xTko - 108;
        const xPoa = 56;
        const yUp = 114;
        const yDn = 240;
        const fromLhp = stations[0] === 'LHP';
        const tkoGlobalIdx = mainOffset;

        const poaActive = !fromLhp;
        const lhpActive = fromLhp;
        const atOrigin = nextIdx === 0;
        const onHahLeg = poaActive && nextIdx === 1;
        const onTkoFromHah = poaActive && nextIdx === tkoGlobalIdx;
        const onTkoFromLhp = lhpActive && nextIdx === tkoGlobalIdx;

        const poaCol = (poaActive && nextIdx <= tkoGlobalIdx) ? routeColor : passedColor;
        const lhpCol = (lhpActive && nextIdx <= tkoGlobalIdx) ? routeColor : passedColor;

        trackLayer += `<path d="M ${xPoa} ${yUp} L ${xBend} ${yUp} L ${xTko} ${trackY - 8}" fill="none" stroke="${poaCol}" stroke-width="${barH - 2}" ${poaActive ? 'stroke-linecap="round"' : 'stroke-dasharray="30 14" stroke-linecap="butt"'} stroke-linejoin="round"/>`;
        if (poaActive && onTkoFromHah) {
            trackLayer += `<line x1="${xPoa}" y1="${yUp}" x2="${xHah}" y2="${yUp}" stroke="${passedColor}" stroke-width="${barH - 2}" stroke-linecap="round"/>`;
        }
        trackLayer += `<path d="M ${xPoa} ${yDn} L ${xBend} ${yDn} L ${xTko} ${trackY + 8}" fill="none" stroke="${lhpCol}" stroke-width="${barH - 2}" ${lhpActive ? 'stroke-linecap="round"' : 'stroke-dasharray="30 14" stroke-linecap="butt"'} stroke-linejoin="round"/>`;

        if (onHahLeg) {
            overlayLayer += svgDirectionArrow((xPoa + xHah) / 2, yUp, 0, 0.95);
        } else if (onTkoFromHah || onTkoFromLhp) {
            const startY = onTkoFromLhp ? yDn : yUp;
            const targetY = onTkoFromLhp ? trackY + 8 : trackY - 8;
            const angle = Math.atan2(targetY - startY, xTko - xBend) * 180 / Math.PI;
            overlayLayer += svgDirectionArrow((xBend + xTko) / 2, (startY + targetY) / 2, angle, 0.95);
        }

        const poaIsNext = poaActive && atOrigin;
        const lhpIsNext = lhpActive && atOrigin;
        const hahPassed = !poaActive || nextIdx > 1;
        overlayLayer += `<circle cx="${xPoa}" cy="${yUp}" r="${dotR}" fill="${poaIsNext && !isDocked ? '#ffd000' : '#ffffff'}" stroke="${poaIsNext ? '#000000' : passedStroke}" stroke-width="3.6" class="${poaIsNext && !isDocked ? 'svg-next-flash' : ''}"/>`;
        overlayLayer += `<circle cx="${xHah}" cy="${yUp}" r="${dotR}" fill="${poaActive && !hahPassed && !(onHahLeg && isDocked) ? '#ffd000' : '#ffffff'}" stroke="${poaActive && !hahPassed ? '#000000' : passedStroke}" stroke-width="3.6" class="${onHahLeg && !isDocked ? 'svg-next-flash' : ''}"/>`;
        overlayLayer += `<circle cx="${xPoa}" cy="${yDn}" r="${dotR}" fill="${lhpIsNext && !isDocked ? '#ffd000' : '#ffffff'}" stroke="${lhpIsNext ? '#000000' : passedStroke}" stroke-width="3.6" class="${lhpIsNext && !isDocked ? 'svg-next-flash' : ''}"/>`;

        overlayLayer += svgStationLabel(xPoa, yUp + 36, 'POA', !poaIsNext, 20, 11);
        overlayLayer += svgStationLabel(xHah, yUp + 36, 'HAH', hahPassed, 20, 11);
        overlayLayer += svgStationLabel(xPoa, yDn + 36, 'LHP', !lhpIsNext, 20, 11);
    }

    // Interchange stems/bars drawn behind station circles/capsules (skipped automatically for passed/bypassed stations!)
    mainList.forEach((code, i) => {
        const globalIdx = mainOffset + i;
        const isBypassedFot = isViaRac && code === 'FOT';
        const isPassed = globalIdx < nextIdx || isBypassedFot;
        trackLayer += svgInterchangeStems(xs[i], trackY, state.route, code, isPassed, false, icMeta[i], dotR, step);
    });

    // Main-line station dots/capsules & labels
    mainList.forEach((code, i) => {
        const globalIdx = mainOffset + i;
        const isBypassedFot = isViaRac && code === 'FOT';
        const isPassed = globalIdx < nextIdx || isBypassedFot;
        const isNext = !isBypassedFot && globalIdx === nextIdx;
        const x = xs[i];

        const isJunctionPill =
            ((isEalFullFork || isEalDownFork) && code === 'SHS') ||
            ((isTklFullFork || isTklDownFork) && code === 'TKO');
        if (isJunctionPill) {
            const fillCol = isPassed ? '#faf8ef' : (isNext && isDocked ? '#ffffff' : '#ffd000');
            const flashCls = isNext && !isDocked ? 'svg-next-flash' : '';
            overlayLayer += `<rect x="${x - 13}" y="${trackY - 40}" width="26" height="64" rx="13" fill="${fillCol}" stroke="${isPassed ? passedStroke : '#000000'}" stroke-width="3.8" class="${flashCls}"/>`;
            overlayLayer += svgStationLabel(x, trackY + 46, code, isPassed, zhSize, enSize, 'middle', labelMaxW);
        } else if (icMeta[i]?.isMulti) {
            overlayLayer += svgMultiInterchangePill(x, trackY, icMeta[i].interchanges.length, false, dotR, isNext, isDocked);
            const yOffset = n > 19 && i % 2 === 1 ? 64 : 42;
            overlayLayer += svgStationLabel(x, trackY + yOffset, code, isPassed, zhSize, enSize, 'middle', labelMaxW);
        } else {
            const fillCol = isPassed ? '#ffffff' : (isNext && isDocked ? '#ffffff' : '#ffd000');
            const strokeCol = isPassed ? passedStroke : '#000000';
            const flashCls = isNext && !isDocked ? 'svg-next-flash' : '';
            overlayLayer += `<circle cx="${x}" cy="${trackY}" r="${dotR}" fill="${fillCol}" stroke="${strokeCol}" stroke-width="3.8" class="${flashCls}"/>`;

            // Stagger slightly on ultra-dense 20+ station TML full view so adjacent Chinese names never touch
            const yOffset = n > 19 && i % 2 === 1 ? 64 : 42;
            overlayLayer += svgStationLabel(x, trackY + yOffset, code, isPassed, zhSize, enSize, 'middle', labelMaxW);
        }
    });

    return trackLayer + overlayLayer;
}

/**
 * Returns a contextual MTR route/train operational notice for the approaching station, if any.
 * Verified verbatim against MTR R-Train / Q-Train LCDs, official PA recordings, and hkrail.fandom.com.
 */
function buildOperationalNotice(state, route, nextStation) {
    const nextCode = nextStation?.initials;
    if (!nextCode) return null;

    const isTerminus = state.nextIndex >= state.stations.length - 1;
    const destCode = state.destCode || state.stations[state.stations.length - 1];
    const destNames = splitBilingual(getStation(destCode)?.name || destCode);
    const nextNames = splitBilingual(nextStation?.name || nextCode);
    const routeNames = splitBilingual(route.name);
    const stdTerminus = isStandardTerminus(state.route, state.direction, destCode);
    const stopsLeft = (state.stations.length - 1) - state.nextIndex;

    // 1. Terminus arrival (short-turn vs standard line terminus)
    if (isTerminus) {
        if (state.route === 'KTL' && destCode === 'HOM') {
            return {
                zh: '何文田，本班列車已抵達終點站。往黃埔的乘客，請轉乘下一班車',
                en: 'Ho Man Tin, this train now stops service. Passengers for Whampoa, please change to the next train.'
            };
        }
        if (state.route === 'EAL' && destCode === 'SHS') {
            return {
                zh: '上水，本班列車已抵達終點站。往羅湖或落馬洲的乘客，請在上水站轉車',
                en: 'Sheung Shui, this train now stops service. Please change trains at Sheung Shui for Lo Wu or Lok Ma Chau.'
            };
        }
        if (!stdTerminus) {
            return {
                zh: `${nextNames.zh}，本班列車已抵達終點站，請所有乘客落車並轉乘下一班車`,
                en: `${nextNames.en}, this train now stops service. Please exit from the train and change to the next train.`
            };
        }
        return {
            zh: `這是${routeNames.zh}的終點站，多謝乘搭港鐵，請所有乘客落車`,
            en: `End of the ${routeNames.en}. Thank you for travelling on the MTR. Please exit from the train.`
        };
    }

    // 2. EAL via Racecourse (skipping Fo Tan)
    if (state.route === 'EAL' && state.viaRoute === 'RAC' && ['SHT', 'RAC', 'UNI'].includes(nextCode)) {
        if (state.direction === 'UP') {
            return {
                zh: '本班列車將途經馬場，不停火炭。往火炭的乘客，請在沙田或大學轉車',
                en: 'This train will travel via Racecourse and will not stop at Fo Tan. Please change trains at Sha Tin or University for Fo Tan.'
            };
        }
        return {
            zh: '本班列車將途經馬場，不停火炭。往火炭的乘客，請在大學或沙田轉車',
            en: 'This train will travel via Racecourse and will not stop at Fo Tan. Please change trains at University or Sha Tin for Fo Tan.'
        };
    }

    // 3. EAL UP Sheung Shui short-turn & Lo Wu / Lok Ma Chau branch notices
    if (state.route === 'EAL' && state.direction === 'UP') {
        if (destCode === 'SHS' && ['TAP', 'TWO', 'FAN'].includes(nextCode)) {
            return {
                zh: '本班列車以上水為終點站。往羅湖或落馬洲的乘客，請在上水站轉車',
                en: 'This train will stop service at Sheung Shui. Please change trains at Sheung Shui for Lo Wu or Lok Ma Chau.'
            };
        }
        if ((destCode === 'LOW' || destCode === 'LMC') && (nextCode === 'FAN' || nextCode === 'SHS')) {
            // Exact verbatim text from R-Train overhead LCD video (00:02:03 - 00:02:44)
            return {
                zh: '往羅湖或落馬洲的乘客，請留意本班列車的終點站，如有需要請在上水轉車',
                en: 'Passengers going to Lo Wu or Lok Ma Chau, should check the destination of this train and if necessary change trains at Sheung Shui'
            };
        }
    }

    // 4. TKL UP Po Lam / LOHAS Park / Tseung Kwan O branch notices
    if (state.route === 'TKL' && state.direction === 'UP' && ['YAT', 'TIK', 'TKO'].includes(nextCode)) {
        if (destCode === 'POA') {
            return {
                zh: '本班列車以寶琳為終點站。往康城的乘客，請在將軍澳站轉車',
                en: 'This train will stop service at Po Lam. Passengers for LOHAS Park should change trains at Tseung Kwan O.'
            };
        }
        if (destCode === 'LHP') {
            return {
                zh: '本班列車以康城為終點站。往坑口或寶琳的乘客，請在將軍澳站轉車',
                en: 'This train will stop service at LOHAS Park. Passengers for Hang Hau or Po Lam should change trains at Tseung Kwan O.'
            };
        }
        if (destCode === 'TKO' || destCode === 'TIK') {
            return {
                zh: `本班列車以${destNames.zh}為終點站。往康城、坑口或寶琳的乘客，請在${destNames.zh}站轉車`,
                en: `This train will stop service at ${destNames.en}. Passengers for LOHAS Park, Hang Hau or Po Lam should change trains at ${destNames.en}.`
            };
        }
    }

    // 5. KTL DOWN Ho Man Tin short-turn (verbatim from hkrail.fandom.com/wiki/報站系統)
    if (state.route === 'KTL' && state.direction === 'DOWN' && destCode === 'HOM' && ['YAT', 'LAT', 'SKM', 'PRE', 'MOK', 'YMT'].includes(nextCode)) {
        return {
            zh: '本班列車以何文田為終點站。往黃埔的乘客，請在何文田站轉乘下一班車',
            en: 'This train will stop service at Ho Man Tin. Passengers for Whampoa should change to the next train at Ho Man Tin.'
        };
    }

    // 6. General short-turn service reminder (within 2 stops of short-turn terminus)
    if (!stdTerminus && stopsLeft <= 2) {
        return {
            zh: `本班列車以${destNames.zh}為終點站，往前方各站的乘客請在${destNames.zh}站轉乘下一班車`,
            en: `This train will stop service at ${destNames.en}. Passengers continuing onwards should change to the next train at ${destNames.en}.`
        };
    }

    // 7. Live service delay notice
    if (state.isDelay) {
        return {
            zh: '列車服務受阻，行車時間預計需要額外時間，不便之處，敬請原諒',
            en: 'Train service is disrupted. Please allow extra travelling time. We apologise for the inconvenience.'
        };
    }

    return null;
}

/**
 * Builds approaching-only messages for the authentic dark navy bottom bar (#07233a) on DRM.
 * NEVER shown during cruising (CRUISING) and NEVER shows Mind-the-Gap while cruising!
 */
function buildNavyTickerSlides(state, route, nextStation) {
    const slides = [];
    const nextCode = nextStation?.initials;
    const isTerminus = state.nextIndex >= state.stations.length - 1;
    const destCode = state.destCode || state.stations[state.stations.length - 1];
    const nextNames = splitBilingual(nextStation?.name || nextCode);
    const routeNames = splitBilingual(route.name);
    const stdTerminus = isStandardTerminus(state.route, state.direction, destCode);

    // 1. Directional interchange approach slides ([white vertical capsule]—color—[flashing circle] 觀塘綫（往調景嶺）)
    const interchanges = getDirectionalInterchanges(state.route, state.direction, nextCode);
    for (const ic of interchanges) {
        const icRoute = ic.isLRT ? { name: '輕鐵|Light Rail', color: '#d3a809' } : getRoute(ic.line);
        const icNames = splitBilingual(icRoute.name);
        const zhText = ic.towardsZh ? `${icNames.zh}（${ic.towardsZh}）` : icNames.zh;
        const enText = ic.towardsEn ? `${icNames.en} (${ic.towardsEn})` : icNames.en;
        const lrtRoutes = ic.isLRT ? (ic.lrtRoutes ?? []) : [];
        slides.push({ type: 'interchange', color: icRoute.color, text: zhText, isEn: false, lrtRoutes });
        slides.push({ type: 'interchange', color: icRoute.color, text: enText, isEn: true, lrtRoutes });
    }

    // 2. Terminus approach sequence (short-turn vs standard line terminus; matches R-Train video & hkrail.fandom.com)
    if (isTerminus) {
        if (state.route === 'KTL' && destCode === 'HOM') {
            slides.push({ type: 'text', text: '何文田，本班列車已抵達終點站', isEn: false });
            slides.push({ type: 'text', text: 'Ho Man Tin, this train now stops service', isEn: true });
            slides.push({ type: 'text', text: '往黃埔的乘客，請轉乘下一班車', isEn: false });
            slides.push({ type: 'text', text: 'Passengers for Whampoa, please change to the next train', isEn: true });
            slides.push({ type: 'text', text: '請所有乘客落車', isEn: false });
            slides.push({ type: 'text', text: 'Please exit from the train', isEn: true });
            return slides;
        }
        if (state.route === 'EAL' && destCode === 'SHS') {
            slides.push({ type: 'text', text: '上水，本班列車已抵達終點站', isEn: false });
            slides.push({ type: 'text', text: 'Sheung Shui, this train now stops service', isEn: true });
            slides.push({ type: 'text', text: '往羅湖或落馬洲的乘客，請在上水站轉車', isEn: false });
            slides.push({ type: 'text', text: 'Please change trains at Sheung Shui for Lo Wu or Lok Ma Chau', isEn: true });
            slides.push({ type: 'text', text: '請所有乘客落車', isEn: false });
            slides.push({ type: 'text', text: 'Please exit from the train', isEn: true });
            return slides;
        }
        if (!stdTerminus) {
            slides.push({ type: 'text', text: `${nextNames.zh}，本班列車已抵達終點站`, isEn: false });
            slides.push({ type: 'text', text: `${nextNames.en}, this train now stops service`, isEn: true });
            slides.push({ type: 'text', text: '請所有乘客落車，並轉乘下一班車', isEn: false });
            slides.push({ type: 'text', text: 'Please exit from the train and change to the next train', isEn: true });
            slides.push({ type: 'text', text: '多謝乘搭港鐵', isEn: false });
            slides.push({ type: 'text', text: 'Thank you for travelling on the MTR', isEn: true });
            return slides;
        }

        slides.push({ type: 'text', text: `這是${routeNames.zh}的終點站`, isEn: false });
        slides.push({ type: 'text', text: `End of the ${routeNames.en}`, isEn: true });
        if ((state.route === 'EAL' && (nextCode === 'LOW' || nextCode === 'LMC')) || (state.route === 'AEL' && (nextCode === 'AIR' || nextCode === 'AWE'))) {
            slides.push({ type: 'text', text: '請不要忘記帶走您的行李', isEn: false });
            slides.push({ type: 'text', text: 'Please remember to take your belongings', isEn: true });
        }
        slides.push({ type: 'text', text: '多謝乘搭港鐵', isEn: false });
        slides.push({ type: 'text', text: 'Thank you for travelling on the MTR', isEn: true });
        slides.push({ type: 'text', text: '請所有乘客落車', isEn: false });
        slides.push({ type: 'text', text: 'Please exit from the train', isEn: true });
        return slides;
    }

    // 3. Route / branch / short-turn / Racecourse / delay operational notice
    const opNotice = buildOperationalNotice(state, route, nextStation);
    if (opNotice) {
        slides.push({ type: 'bilingual-stack', zh: opNotice.zh, en: opNotice.en });
    }

    // 4. EAL First Class car reminder when passenger is riding inside First Class car
    if (state.route === 'EAL' && state.firstClassCar != null && SETTINGS.carNumber === state.firstClassCar) {
        slides.push({
            type: 'bilingual-stack',
            zh: '頭等車廂 — 進入前請於頭等核准器拍卡確認或持有效頭等車票',
            en: 'First Class — Please validate your card at the First Class Processor or hold a valid First Class ticket'
        });
    }

    // 5. Authentic Gap Black Spot approaching prompt (matches R-Train video at MKK, KOT, TAW, SHT, UNI, LOW & hkrail list)
    if (isGapBlackSpot(state.route, state.direction, nextCode)) {
        slides.push({ type: 'text', text: '請小心月台空隙', isEn: false });
        slides.push({ type: 'text', text: 'Please mind the gap', isEn: true });
    }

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

        this.renderHeader(state, route, destStation, nextStation);
        this.renderDRM(state, route, nextStation);
        this.renderArrivalScreen(state, route, nextStation, destStation);
        this.renderInterchangeBoard(state, route, nextStation);
        this.renderPaxLoad(state, route);
        this.renderSpecialBanner(state);
        this.syncActiveView(state);
        this.syncQuickDock(state);
    }

    renderHeader(state, route, destStation, nextStation) {
        const header = document.getElementById('train-header');
        if (!header) return;

        header.classList.toggle('route-colored', Boolean(SETTINGS.routeColorHeader));
        header.classList.toggle('dark-text', Boolean(SETTINGS.routeColorHeader && route.darkText));

        const routeName = splitBilingual(route.name);
        const destName = splitBilingual(destStation?.name);
        const nextName = splitBilingual(nextStation?.name);
        const etaInfo = formatEtaLabel(state.ttnt, state.phase, state.remainingSec, state.terminated);

        const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
        setTxt('hdr-line-zh', routeName.zh);
        setTxt('hdr-line-en', routeName.en);
        setTxt('hdr-dest-zh', destName.zh);
        setTxt('hdr-dest-en', destName.en);

        const elVia = document.getElementById('hdr-via-tag');
        if (elVia) elVia.style.display = (state.route === 'EAL' && state.viaRoute === 'RAC') ? 'inline-flex' : 'none';
        const elDelay = document.getElementById('hdr-delay-tag');
        if (elDelay) elDelay.style.display = state.isDelay ? 'inline-flex' : 'none';

        // Compact live next-station ETA pill in #train-header (keeps the 3.516:1 LCD 100% pure MTR)
        const elEta = document.getElementById('hdr-next-eta');
        if (elEta) {
            const platHtml = state.plat
                ? `<span class="header-eta-plat${route.darkText ? ' dark-text' : ''}">${escapeHtml(state.plat)}</span>`
                : '';
            const staPrefix = nextName.zh ? `${nextName.zh} · ` : '';
            elEta.innerHTML = `${platHtml}<span>${escapeHtml(staPrefix + etaInfo.zh)}</span>`;
            elEta.style.display = 'inline-flex';
        }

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
        const isZoomMode = Boolean(state.isZoomIntro);
        const isDocked = state.phase === JourneyPhase.DOCKED;
        const isDeparting = state.phase === JourneyPhase.DEPARTING;

        // Top row hidden during the 5-station Zoomed Departure intro (exact match to 01_zoom_exc.png)
        const topRow = document.getElementById('drm-top-row');
        if (topRow) topRow.classList.toggle('zoom-clean', isZoomMode);

        // Top-left Green/Yellow exit-side pill
        const capsule = document.getElementById('drm-door-capsule');
        if (capsule) {
            const cls = [
                'exit-side-pill',
                doorInfo.isThisSide ? 'this-side' : 'opposite-side',
                isDocked ? 'plain-docked' : '',
                isDeparting ? 'is-hidden' : ''
            ].filter(Boolean).join(' ');
            capsule.className = cls;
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

        // Precision Vector SVG Map (1280 x 364 = exact 2x of 640 x 182 R-Train LCD)
        const svgEl = document.getElementById('drm-svg-canvas');
        if (svgEl) {
            svgEl.innerHTML = buildDrmSvgContent(state, route, isZoomMode);
        }

        // Authentic Dark Navy Bottom Bar (#07233a):
        // STRICTLY HIDDEN while cruising toward next station (exact match to 02_cruise_exc_clean.png & user feedback!)
        // Shown ONLY when approaching (ARRIVING) an interchange, branch junction, or terminus.
        const navyBar = document.getElementById('drm-navy-ticker');
        if (navyBar) {
            const slides = (!isZoomMode && state.phase === JourneyPhase.ARRIVING)
                ? buildNavyTickerSlides(state, route, nextStation)
                : [];

            if (slides.length === 0) {
                navyBar.classList.add('is-hidden');
            } else {
                navyBar.classList.remove('is-hidden');
                const centerEl = document.getElementById('ticker-center-msg');
                if (centerEl) {
                    const slideIdx = Math.floor(Date.now() / 4000) % slides.length;
                    const slide = slides[slideIdx];

                    if (slide.type === 'interchange') {
                        const lrtHtml = slide.lrtRoutes?.length
                            ? `<span class="lrt-route-pills">${slide.lrtRoutes.map(r => `<span class="lrt-route-pill">${escapeHtml(r)}</span>`).join('')}</span>`
                            : '';
                        centerEl.innerHTML = `
                            <span class="ticker-ic-symbol" style="--ic-color:${slide.color}">
                                <span class="ticker-ic-pill-w"></span>
                                <span class="ticker-ic-bar"></span>
                                <span class="ticker-ic-circle"></span>
                            </span>
                            <span class="ticker-main-text${slide.isEn ? ' is-en' : ''}">${escapeHtml(slide.text)}</span>
                            ${lrtHtml}
                        `;
                    } else if (slide.type === 'bilingual-stack') {
                        centerEl.innerHTML = `
                            <div class="ticker-main-text is-bilingual-stack">
                                <span class="ticker-stack-zh">${escapeHtml(slide.zh)}</span>
                                <span class="ticker-stack-en">${escapeHtml(slide.en)}</span>
                            </div>
                        `;
                    } else {
                        centerEl.innerHTML = `<span class="ticker-main-text${slide.isEn ? ' is-en' : ''}">${escapeHtml(slide.text)}</span>`;
                    }
                }
            }
        }
    }

    /**
     * Renders the iconic R-Train / Q-Train Station Arrival & Mind-the-Gap / Doors-Closing Screen
     * (pixel-faithful to photo-1.jpg AND the uploaded R-Train video!)
     * - Upper 70%: pure #e5e5e5 with top-left exit pill + giant `站名 ○ Station Name`
     * - Lower 30%: ALWAYS yellow (#ffd000) bottom strip with crisp black ink;
     *   cycles directly on that yellow strip between Mind-the-Gap, Interchange prompts, and operational notices.
     */
    renderArrivalScreen(state, route, nextStation, destStation) {
        const nextName = splitBilingual(nextStation?.name);
        const doorInfo = getDoorOpenRelationship(state.route, nextStation?.initials, state.direction);
        const isDeparting = state.phase === JourneyPhase.DEPARTING;
        const isDocked = state.phase === JourneyPhase.DOCKED;

        // Top-left Exit-Side pill:
        // - Approaching: Green (#1ba81a) or Yellow (#ffd000) capsule
        // - Docked: plain black text without capsule (matches kot_arrival.png, huh_arrival.png & photo-1.jpg)
        // - Departing / doors closing: hidden
        const exitPill = document.getElementById('arrival-exit-pill');
        if (exitPill) {
            const cls = [
                'exit-side-pill',
                doorInfo.isThisSide ? 'this-side' : 'opposite-side',
                isDocked ? 'plain-docked' : '',
                isDeparting ? 'is-hidden' : ''
            ].filter(Boolean).join(' ');
            exitPill.className = cls;
            exitPill.innerHTML = `
                <span class="exit-pill-zh">${escapeHtml(doorInfo.zh)}</span>
                <span class="exit-pill-en">${escapeHtml(doorInfo.en)}</span>
            `;
        }

        // Center hero: pure clean `九龍塘 ○ Kowloon Tong` / `落馬洲 ○ Lok Ma Chau`
        const heroZh = document.getElementById('arrival-hero-zh');
        const heroCircle = document.getElementById('arrival-hero-circle');
        const heroEn = document.getElementById('arrival-hero-en');

        if (heroZh) heroZh.textContent = nextName.zh;
        if (heroEn) heroEn.textContent = nextName.en;
        if (heroCircle) {
            heroCircle.className = 'arrival-hero-circle';
            if (state.phase === JourneyPhase.ARRIVING || state.phase === JourneyPhase.CRUISING) {
                heroCircle.classList.add('flashing');
            }
            // DOCKED & DEPARTING => crisp white hollow circle `○` (matches kot_arrival.png 00:00:08 - 00:00:17!)
        }

        // Lower 30% YELLOW (#ffd000) bottom strip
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

            // Build yellow-strip rotation: Mind the Gap + directional interchanges + operational notice (if any)
            const interchanges = getDirectionalInterchanges(state.route, state.direction, nextStation?.initials);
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
                        towardsZh: ic.towardsZh || '',
                        towardsEn: ic.towardsEn || '',
                        crossPlatform: Boolean(ic.crossPlatform),
                        isLRT: Boolean(ic.isLRT),
                        lrtRoutes: ic.isLRT ? (ic.lrtRoutes ?? []) : [],
                        trains: SETTINGS.showInterchangeEta ? (liveSched?.trains ?? []) : []
                    });
                }
            }

            const opNotice = buildOperationalNotice(state, route, nextStation);
            if (opNotice) {
                bottomSlides.push({
                    type: 'notice',
                    zh: opNotice.zh,
                    en: opNotice.en
                });
            }

            // Rotate every 4.5s on the yellow bottom strip
            const activeSlide = bottomSlides[Math.floor(Date.now() / 4500) % bottomSlides.length];

            if (activeSlide.type === 'interchange') {
                const towardsZhHtml = activeSlide.towardsZh
                    ? `<span class="arrival-ic-towards-zh">${escapeHtml(activeSlide.towardsZh)}</span>`
                    : '';
                const towardsEnText = activeSlide.towardsEn
                    ? `${activeSlide.en} (${activeSlide.towardsEn})`
                    : activeSlide.en;

                let etasHtml = '';
                if (activeSlide.isLRT && activeSlide.lrtRoutes?.length > 0) {
                    etasHtml = `
                        <div class="lrt-route-pills">
                            ${activeSlide.lrtRoutes.map(r => `<span class="lrt-route-pill">${escapeHtml(r)}</span>`).join('')}
                        </div>
                    `;
                } else if (!activeSlide.isLRT && activeSlide.trains.length > 0) {
                    const t0 = activeSlide.trains[0];
                    const dName = splitBilingual(t0.destStation?.name || t0.dest);
                    etasHtml = `
                        <div class="arrival-ic-bar-etas">
                            <span class="arrival-ic-bar-eta-pill">
                                <span>往${escapeHtml(dName.zh)}</span>
                                <span class="arrival-ic-bar-eta-time">${escapeHtml(formatInterchangeEta(t0))}</span>
                            </span>
                        </div>
                    `;
                }

                strip.className = 'arrival-yellow-strip is-interchange';
                strip.innerHTML = `
                    <div class="arrival-ic-bar-main">
                        <span class="ticker-ic-symbol" style="--ic-color:${activeSlide.color}">
                            <span class="ticker-ic-pill-w"></span>
                            <span class="ticker-ic-bar"></span>
                            <span class="ticker-ic-circle"></span>
                        </span>
                        <div class="arrival-ic-bar-name">
                            <span class="arrival-ic-bar-zh">轉乘 ${escapeHtml(activeSlide.zh)}${towardsZhHtml}</span>
                            <span class="arrival-ic-bar-en">${escapeHtml(towardsEnText)}</span>
                        </div>
                        ${etasHtml}
                    </div>
                `;
            } else if (activeSlide.type === 'notice') {
                strip.className = 'arrival-yellow-strip is-notice';
                strip.innerHTML = `
                    <div class="arrival-strip-notice">
                        <span class="arrival-notice-zh">${escapeHtml(activeSlide.zh)}</span>
                        <span class="arrival-notice-en">${escapeHtml(activeSlide.en)}</span>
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
                const dirZh = ic.towardsZh ? `（${ic.towardsZh}）` : '';
                const dirEn = ic.towardsEn ? ` · ${ic.towardsEn}` : '';
                const walkBadge = ic.walk ? `<span class="ic-walk-pill">步行轉乘 Walking</span>` : '';
                let rowsHtml = '';
                if (ic.isLRT) {
                    const routePills = ic.lrtRoutes?.length
                        ? `<div class="lrt-route-pills" style="margin-top:6px">${ic.lrtRoutes.map(r => `<span class="lrt-route-pill">${escapeHtml(r)}</span>`).join('')}</div>`
                        : '';
                    rowsHtml = `<div class="ic-train-item"><div class="ic-train-left"><div><span class="ic-train-dest-zh">可轉乘輕鐵路綫</span><span class="ic-train-dest-en">Interchange to Light Rail</span>${routePills}</div></div></div>`;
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
                                <span class="ic-line-name-zh">${escapeHtml(icName.zh + dirZh)}</span>
                                <span class="ic-line-name-en">${escapeHtml(icName.en + dirEn)}</span>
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
                const icList = getDirectionalInterchanges(state.route, state.direction, code);
                const icBadges = icList.map((ic) => {
                    const r = ic.isLRT ? { name: '輕鐵|LRT', color: '#d3a809', darkText: true } : getRoute(ic.line);
                    const suffix = ic.towardsZh ? ` ${ic.towardsZh}` : '';
                    return `<span class="ic-walk-pill" style="background:${r.color};color:${r.darkText ? '#11161d' : '#fff'}">${escapeHtml(splitBilingual(r.name).zh + suffix)}</span>`;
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
            } else if (state.apiSource === 'data.gov.hk') {
                note.textContent = '目前使用 data.gov.hk 後備源（未含載客量，請於 Worker CORS 白名單加入目前網域）';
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

        const lenClass = (msg.zh.length > 24 || msg.en.length > 78)
            ? ' is-xlong'
            : ((msg.zh.length > 13 || msg.en.length > 44) ? ' is-long' : '');

        banner.className = `visible tone-${msg.tone}${lenClass}`;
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
