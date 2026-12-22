'use strict';

import { DisplayView, MapStyle } from './data.js';

const settings = {
    mode: 'LIVE', // 'LIVE' (real-time MTR API) | 'SIM' (built-in journey simulation)
    route: 'EAL', // Default East Rail Line (matching user photo!)
    direction: 'UP',
    station: 'KOT', // Target next station (LIVE) or starting station (SIM)
    branchDest: 'LMC', // Optional branch terminus (EAL: LOW/LMC, TKL: POA/LHP)
    carNumber: 4, // Current passenger car ("你在此車廂")
    mountedSide: 'LEFT', // Which train door this LCD screen is mounted above ('LEFT' | 'RIGHT')
    displayView: DisplayView.AUTO, // AUTO | DRM | NEXT_STATION | INTERCHANGE | PAX_LOAD
    mapStyle: MapStyle.SMART, // SMART | FULL
    cabinBezel: false, // Authentic overhead train-door bezel frame vs full-bleed LCD
    showInterchangeEta: true,
    showWeather: true,
    routeColorHeader: false,
    autoAdvanceLive: true,
    simSpeed: 1, // 1 | 2 | 4
    adhoc: 'NONE',
    keepScreenOn: false,
    debugMode: false
};

export default settings;
