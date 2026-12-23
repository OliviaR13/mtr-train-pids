'use strict';

import { getDirectionalInterchanges, getInterchanges, getRoute, getStation } from './static/data.js';

const PRIMARY_URLS = [
    'https://mtr-paxload-proxy.oliviar.workers.dev?line={rt}&sta={stn}&lang=zh',
    'https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line={rt}&sta={stn}'
];

const DELAY_STATUS_URL = 'https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line={rt}&sta={stn}';

const CACHE_TTL_MS = 10 * 1000;
const INTERCHANGE_TTL_MS = 20 * 1000;

const scheduleCache = new Map();
const inFlightRequests = new Map();
let paxProxyBackoffUntil = 0;

function buildUrl(template, line, sta) {
    return template.replace('{rt}', encodeURIComponent(line)).replace('{stn}', encodeURIComponent(sta));
}

function parseTimestamp(str) {
    if (!str || typeof str !== 'string') return null;
    const trimmed = str.trim();
    if (!trimmed || trimmed === '-') return null;
    const d = new Date(`${trimmed.replace(' ', 'T')}+08:00`);
    return Number.isNaN(d.getTime()) ? null : d;
}

function compareScheduleEntries(a, b) {
    if (a.ttnt !== b.ttnt) return a.ttnt - b.ttnt;
    return a.seq - b.seq;
}

function isRouteTerminus(route, sta) {
    if (!route?.directionInfo) return false;
    for (const term of route.directionInfo) {
        if (String(term).split(';').includes(sta)) return true;
    }
    return false;
}

function normalizeEntries(rawList, routeCode, sta, direction, sysTime, isDelay, fetchedAt) {
    if (!Array.isArray(rawList)) return [];
    const route = getRoute(routeCode);
    const isTermini = isRouteTerminus(route, sta);

    return rawList
        .filter(entry => {
            if (!entry || !entry.dest) return false;
            if (typeof entry.valid === 'string' && entry.valid.trim().toUpperCase() !== 'Y') {
                return false;
            }
            return true;
        })
        .map(entry => {
            const arrTime = parseTimestamp(entry.time);
            const parsedTtnt = parseInt(entry.ttnt, 10);
            const ttnt = Number.isFinite(parsedTtnt) && parsedTtnt >= 0
                ? parsedTtnt
                : (arrTime && sysTime ? Math.max(Math.ceil((arrTime - sysTime) / 60000), 0) : 0);

            const paxLoad = Array.isArray(entry.paxLoad) ? entry.paxLoad : null;
            const parsedLength = parseInt(entry.length, 10);
            const carCount = Number.isFinite(parsedLength) && parsedLength > 0
                ? parsedLength
                : (paxLoad && paxLoad.length > 1 ? paxLoad.length : route.carCount);

            /* Official Open Data spec uses lowercase `timetype`; internal/proxy feed uses camelCase `timeType` */
            const rawTimeType = entry.timeType ?? entry.timetype;
            const timeType = typeof rawTimeType === 'string' ? rawTimeType.trim().toUpperCase() : '';
            let isDeparture = isTermini;
            if (timeType === 'A') {
                isDeparture = false;
            } else if (timeType === 'D') {
                isDeparture = true;
            }

            /* Server-clock-compensated arrival timestamp so device clock skew never disagrees with MTR ttnt */
            let deltaMs = (arrTime && sysTime)
                ? (arrTime.getTime() - sysTime.getTime())
                : (arrTime ? (arrTime.getTime() - fetchedAt) : ttnt * 60_000);
            if (ttnt === 0) {
                deltaMs = Math.min(Math.max(deltaMs, -10_000), 10_000);
            } else if (ttnt === 1) {
                // Keep ttnt=1 within imminent window even when feed timestamps are rounded to whole minutes
                if (deltaMs > 58_000) deltaMs = 42_000;
                else if (deltaMs < 12_000) deltaMs = 20_000;
            }
            const localArrMs = fetchedAt + deltaMs;

            const firstClassCar = route.firstClassCar ? route.firstClassCar[direction] ?? null : null;

            return {
                seq: parseInt(entry.seq, 10) || 1,
                dest: entry.dest,
                destStation: getStation(entry.dest),
                plat: String(entry.plat ?? ''),
                ttnt,
                arrTime,
                localArrMs,
                timeStr: entry.time ?? '',
                timeType, // 'A' = Arriving, 'D' = Departing, '' = unknown
                isDeparture,
                route: (entry.route ?? '').trim().toUpperCase(), // e.g. 'RAC' on EAL
                paxLoad,
                hasFullPaxLoad: Boolean(paxLoad && paxLoad.length >= Math.min(3, carCount)),
                carCount,
                firstClassCar,
                direction,
                isDelay,
                source: entry.source ?? '-'
            };
        })
        .sort(compareScheduleEntries);
}

/**
 * Fetches live schedule (with paxLoad + delay status) for a heavy rail line & station.
 */
export async function fetchStationSchedule(line, sta, { ttl = CACHE_TTL_MS, includeDelayCheck = true } = {}) {
    const key = `${line}-${sta}`;
    const now = Date.now();
    const cached = scheduleCache.get(key);
    if (cached && now < cached.expiry) {
        return cached.value;
    }

    if (inFlightRequests.has(key)) {
        return inFlightRequests.get(key);
    }

    const promise = (async () => {
        let delayPromise = null;
        if (includeDelayCheck) {
            const delayUrl = buildUrl(DELAY_STATUS_URL, line, sta);
            delayPromise = fetch(delayUrl, { cache: 'no-cache' })
                .then(res => (res.ok ? res.json() : null))
                .catch(() => null);
        }

        let rawData = null;
        let usedSource = null;

        for (const template of PRIMARY_URLS) {
            const isPaxProxy = template.includes('paxload-proxy');
            if (isPaxProxy && Date.now() < paxProxyBackoffUntil) {
                continue;
            }
            const url = buildUrl(template, line, sta);
            try {
                const res = await fetch(url, { cache: 'no-cache' });
                if (!res.ok) continue;
                const json = await res.json();
                if (json && typeof json === 'object') {
                    rawData = json;
                    usedSource = isPaxProxy
                        ? 'paxload-proxy'
                        : (template.includes('data.gov.hk') ? 'data.gov.hk' : 'fallback');
                    break;
                }
            } catch {
                if (isPaxProxy) {
                    paxProxyBackoffUntil = Date.now() + 60 * 1000;
                }
                continue;
            }
        }

        if (!rawData) {
            return {
                ok: false,
                line,
                sta,
                source: 'error',
                status: 0,
                isDelay: false,
                isPaxLoadEnabled: false,
                message: '無法連接港鐵實時數據|Unable to connect to MTR live feed',
                UP: [],
                DOWN: [],
                fetchedAt: Date.now()
            };
        }

        let isDelay = rawData.isdelay === 'Y';
        if (rawData.isdelay == null && delayPromise) {
            const delayJson = await delayPromise;
            if (delayJson && typeof delayJson.isdelay === 'string') {
                isDelay = delayJson.isdelay === 'Y';
            }
        }

        const fetchedAt = Date.now();
        const bucket = rawData.data?.[key] ?? null;
        const sysTime = parseTimestamp(rawData.sys_time) ?? parseTimestamp(bucket?.sys_time);
        const currTime = parseTimestamp(rawData.curr_time) ?? parseTimestamp(bucket?.curr_time);

        const result = {
            ok: rawData.status !== 0 && bucket != null,
            line,
            sta,
            source: usedSource,
            status: rawData.status ?? 1,
            isDelay,
            isPaxLoadEnabled: bucket?.isPaxLoadEnabled === 'Y',
            message: rawData.message ?? '',
            sysTime,
            currTime,
            UP: bucket ? normalizeEntries(bucket.UP, line, sta, 'UP', sysTime, isDelay, fetchedAt) : [],
            DOWN: bucket ? normalizeEntries(bucket.DOWN, line, sta, 'DOWN', sysTime, isDelay, fetchedAt) : [],
            fetchedAt
        };

        scheduleCache.set(key, {
            value: result,
            expiry: Date.now() + ttl
        });
        return result;
    })();

    inFlightRequests.set(key, promise);
    try {
        return await promise;
    } finally {
        inFlightRequests.delete(key);
    }
}

/**
 * Fetches live connecting train ETAs for all active directional interchange lines at a station.
 */
export async function fetchInterchangeSchedules(currentRoute, stationCode, direction = null) {
    const interchanges = direction
        ? getDirectionalInterchanges(currentRoute, direction, stationCode)
        : getInterchanges(currentRoute, stationCode);
    if (interchanges.length === 0) return [];

    const tasks = interchanges.map(async (item) => {
        if (item.isLRT) {
            return {
                line: 'LRT',
                name: '輕鐵|Light Rail',
                color: '#d3a809',
                darkText: true,
                walk: false,
                isLRT: true,
                lrtRoutes: item.lrtRoutes ?? [],
                targetDir: null,
                towardsZh: '',
                towardsEn: '',
                crossPlatform: false,
                trains: []
            };
        }

        const route = getRoute(item.line);
        const sched = await fetchStationSchedule(item.line, item.sta, {
            ttl: INTERCHANGE_TTL_MS,
            includeDelayCheck: false
        });

        const nextTrains = [];
        if (sched.ok) {
            if (item.targetDir === 'UP') {
                nextTrains.push(...sched.UP.slice(0, 2));
            } else if (item.targetDir === 'DOWN') {
                nextTrains.push(...sched.DOWN.slice(0, 2));
            } else {
                if (sched.UP.length > 0) nextTrains.push(sched.UP[0]);
                if (sched.DOWN.length > 0) nextTrains.push(sched.DOWN[0]);
            }
        }

        return {
            line: item.line,
            name: route.name,
            color: route.color,
            darkText: route.darkText,
            walk: Boolean(item.walk),
            isLRT: false,
            isDelay: sched.isDelay,
            targetDir: item.targetDir ?? null,
            towardsZh: item.towardsZh ?? '',
            towardsEn: item.towardsEn ?? '',
            crossPlatform: Boolean(item.crossPlatform),
            trains: nextTrains
        };
    });

    return Promise.all(tasks);
}

export function clearScheduleCache() {
    scheduleCache.clear();
}
