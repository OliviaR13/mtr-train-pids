'use strict';

import { DisplayView, MapStyle } from './data.js';

const settings = {
    mode: 'LIVE', // 'LIVE' (follow a real MTR train) | 'SIM' (built-in journey simulation)
    route: 'EAL',
    direction: 'UP',
    station: 'KOT', // Boarding station (LIVE) or starting station (SIM)
    selectedTrainIndex: 0, // Which real train at the boarding station to board & follow
    branchDest: '', // Optional branch terminus (used in SIM mode or fallback)
    carNumber: 4, // Current passenger car ("你在此車廂")
    mountedSide: 'LEFT', // 'LEFT' | 'RIGHT'
    displayView: DisplayView.AUTO, // AUTO | DRM | NEXT_STATION | INTERCHANGE | PAX_LOAD
    mapStyle: MapStyle.SMART, // SMART | FULL
    cabinBezel: false,
    showInterchangeEta: true,
    showWeather: true,
    routeColorHeader: false,
    simSpeed: 1, // 1 | 2 | 4
    adhoc: 'NONE',
    keepScreenOn: false,
    debugMode: false
};

export default settings;
