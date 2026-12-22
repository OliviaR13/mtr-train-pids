'use strict';

import SETTINGS from './static/settings.js';
import { getRoute } from './static/data.js';

const STORAGE_KEY = 'mtr_train_pids_config_v1';

export function sanitizeCarNumber(value, routeCode = SETTINGS.route) {
    const maxCars = getRoute(routeCode)?.carCount ?? 8;
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return 1;
    return Math.min(maxCars, Math.max(1, n));
}

export function save() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(SETTINGS));
    } catch {
        // Ignore storage quota errors
    }
}

function read() {
    let saved;
    try {
        saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    } catch {
        return;
    }
    if (!saved || typeof saved !== 'object') return;

    const allowedKeys = [
        'mode',
        'route',
        'direction',
        'station',
        'branchDest',
        'mountedSide',
        'displayView',
        'mapStyle',
        'cabinBezel',
        'showInterchangeEta',
        'showWeather',
        'routeColorHeader',
        'autoAdvanceLive',
        'simSpeed',
        'adhoc',
        'keepScreenOn'
    ];
    for (const key of allowedKeys) {
        if (saved[key] !== undefined) {
            SETTINGS[key] = saved[key];
        }
    }
    if (saved.carNumber !== undefined) {
        SETTINGS.carNumber = sanitizeCarNumber(saved.carNumber, SETTINGS.route);
    }
}

read();
