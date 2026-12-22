import LANG_EN from './lang/en.js';
import LANG_ZH from './lang/zh.js';
import SETTINGS from '../static/settings.js';
import {
    DisplayView,
    MapStyle,
    RouteList,
    TRAIN_SPECIAL_MESSAGES,
    getRoute,
    getSelectableStations,
    getStation
} from '../static/data.js';
import { save, sanitizeCarNumber } from '../local_storage.js';
import LiquidToggle from './liquid_toggle.js';
import GlassTabs from './glass_tabs.js';

const { createApp, ref, computed, watch, watchEffect, onMounted, onUnmounted } = Vue;

const i18n = VueI18n.createI18n({
    legacy: false,
    locale: localStorage.getItem('train_pids_ui_lang') ?? 'zh',
    fallbackLocale: 'en',
    messages: {
        zh: LANG_ZH,
        en: LANG_EN
    }
});

const app = createApp({
    setup() {
        const { locale, t } = VueI18n.useI18n();

        const modeRef = ref(SETTINGS.mode);
        const routeRef = ref(SETTINGS.route);
        const directionRef = ref(SETTINGS.direction);
        const branchDestRef = ref(SETTINGS.branchDest);
        const stationRef = ref(SETTINGS.station);
        const carNumberRef = ref(SETTINGS.carNumber);
        const mountedSideRef = ref(SETTINGS.mountedSide);
        const displayViewRef = ref(SETTINGS.displayView);
        const mapStyleRef = ref(SETTINGS.mapStyle);
        const cabinBezelRef = ref(SETTINGS.cabinBezel);
        const showInterchangeEtaRef = ref(SETTINGS.showInterchangeEta);
        const routeColorHeaderRef = ref(SETTINGS.routeColorHeader);
        const showWeatherRef = ref(SETTINGS.showWeather);
        const autoAdvanceLiveRef = ref(SETTINGS.autoAdvanceLive);
        const simSpeedRef = ref(SETTINGS.simSpeed);
        const adhocRef = ref(SETTINGS.adhoc);
        const keepScreenOnRef = ref(SETTINGS.keepScreenOn);
        const isFullscreen = ref(document.fullscreenElement != null);

        let wakeLockSentinel = null;
        let noSleepVideo = null;
        const isIOSStandalone = window.navigator.standalone === true;

        const activeRoute = computed(() => getRoute(routeRef.value));

        const modeOptions = computed(() => [
            { value: 'LIVE', label: t('settings.sections.train.mode.live') },
            { value: 'SIM', label: t('settings.sections.train.mode.sim') }
        ]);

        const mountedSideOptions = computed(() => [
            { value: 'LEFT', label: t('settings.sections.train.mounted_side.left') },
            { value: 'RIGHT', label: t('settings.sections.train.mounted_side.right') }
        ]);

        const branchOptions = computed(() => {
            if (routeRef.value === 'EAL' && directionRef.value === 'UP') {
                return ['LOW', 'LMC'];
            }
            if (routeRef.value === 'TKL' && directionRef.value === 'UP') {
                return ['POA', 'LHP'];
            }
            return [];
        });

        const selectableStations = computed(() => {
            return getSelectableStations(routeRef.value, directionRef.value, branchDestRef.value);
        });

        const carOptions = computed(() => {
            const count = activeRoute.value?.carCount ?? 8;
            const fc = activeRoute.value?.firstClassCar?.[directionRef.value] ?? null;
            const arr = [];
            for (let n = 1; n <= count; n++) {
                arr.push({
                    value: n,
                    label: n === fc
                        ? t('settings.sections.train.car_first_class', { n })
                        : t('settings.sections.train.car_item', { n })
                });
            }
            return arr;
        });

        const activeAccentColor = computed(() => activeRoute.value?.color || '#002b54');

        const activeRouteLabel = computed(() => t(`data.routes.${routeRef.value}`));

        const activeStationSummary = computed(() => {
            const stName = t(`data.stations.${stationRef.value}`);
            const dirInfo = activeRoute.value?.directionInfo;
            const dirCodes = (directionRef.value === 'UP' ? dirInfo?.[0] : dirInfo?.[1]) || '';
            const dirStr = dirCodes.split(';').filter(Boolean).map(c => t(`data.stations.${c}`)).join('/');
            const dirLabel = t('settings.sections.train.direction.to', { dir: dirStr });
            return `${stName} · ${dirLabel}`;
        });

        const previewStationZh = computed(() => {
            const st = getStation(stationRef.value);
            return (st?.name || '落馬洲|Lok Ma Chau').split('|')[0];
        });

        const previewStationEn = computed(() => {
            const st = getStation(stationRef.value);
            return (st?.name || '落馬洲|Lok Ma Chau').split('|')[1] || '';
        });

        function notifyConfigChanged() {
            window.dispatchEvent(new CustomEvent('pids-config-changed'));
        }

        watch(routeRef, (newRoute) => {
            SETTINGS.route = newRoute;
            const route = getRoute(newRoute);
            branchDestRef.value = '';
            const list = getSelectableStations(newRoute, directionRef.value, '');
            stationRef.value = list[Math.min(1, list.length - 1)] || list[0];
            carNumberRef.value = sanitizeCarNumber(carNumberRef.value, newRoute);
            SETTINGS.branchDest = '';
            SETTINGS.station = stationRef.value;
            SETTINGS.carNumber = carNumberRef.value;
            save();
            notifyConfigChanged();
        });

        watch([directionRef, branchDestRef], () => {
            SETTINGS.direction = directionRef.value;
            SETTINGS.branchDest = branchDestRef.value;
            const list = selectableStations.value;
            if (!list.includes(stationRef.value)) {
                stationRef.value = list[Math.min(1, list.length - 1)] || list[0];
            }
            SETTINGS.station = stationRef.value;
            save();
            notifyConfigChanged();
        });

        watchEffect(() => {
            SETTINGS.mode = modeRef.value;
            SETTINGS.station = stationRef.value;
            SETTINGS.carNumber = sanitizeCarNumber(carNumberRef.value, routeRef.value);
            SETTINGS.mountedSide = mountedSideRef.value;
            SETTINGS.displayView = displayViewRef.value;
            SETTINGS.mapStyle = mapStyleRef.value;
            SETTINGS.cabinBezel = cabinBezelRef.value;
            SETTINGS.showInterchangeEta = showInterchangeEtaRef.value;
            SETTINGS.routeColorHeader = routeColorHeaderRef.value;
            SETTINGS.showWeather = showWeatherRef.value;
            SETTINGS.autoAdvanceLive = autoAdvanceLiveRef.value;
            SETTINGS.simSpeed = Number(simSpeedRef.value) || 1;
            SETTINGS.adhoc = adhocRef.value;
            SETTINGS.keepScreenOn = keepScreenOnRef.value;
            save();
            notifyConfigChanged();
        });

        function syncFromExternalState() {
            stationRef.value = SETTINGS.station;
            directionRef.value = SETTINGS.direction;
            displayViewRef.value = SETTINGS.displayView;
            cabinBezelRef.value = SETTINGS.cabinBezel;
        }

        function ensureNoSleepVideo() {
            if (noSleepVideo) return noSleepVideo;
            const v = document.createElement('video');
            v.src = './assets/media/nosleep.mp4';
            v.muted = true;
            v.loop = true;
            v.playsInline = true;
            v.setAttribute('playsinline', '');
            v.setAttribute('webkit-playsinline', '');
            v.setAttribute('muted', '');
            v.setAttribute('aria-hidden', 'true');
            v.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:0.01;pointer-events:none;z-index:-1;';
            document.body.appendChild(v);
            noSleepVideo = v;
            return v;
        }

        async function requestWakeLock() {
            if (!keepScreenOnRef.value || document.visibilityState !== 'visible') return;
            let nativeOk = false;
            if ('wakeLock' in navigator) {
                try {
                    if (!wakeLockSentinel || wakeLockSentinel.released) {
                        wakeLockSentinel = await navigator.wakeLock.request('screen');
                        wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
                    }
                    nativeOk = true;
                } catch {
                    wakeLockSentinel = null;
                }
            }
            if (!nativeOk || isIOSStandalone) {
                const v = ensureNoSleepVideo();
                if (v.paused) v.play().catch(() => {});
            } else if (noSleepVideo && !noSleepVideo.paused) {
                noSleepVideo.pause();
            }
        }

        async function releaseWakeLock() {
            if (noSleepVideo && !noSleepVideo.paused) noSleepVideo.pause();
            if (wakeLockSentinel) {
                try { await wakeLockSentinel.release(); } catch {}
                wakeLockSentinel = null;
            }
        }

        watch(keepScreenOnRef, (enabled) => {
            if (enabled) requestWakeLock();
            else releaseWakeLock();
        });

        function handleFullscreenChange() {
            isFullscreen.value = document.fullscreenElement != null;
        }

        function handleVisibilityChange() {
            if (document.visibilityState === 'visible' && keepScreenOnRef.value) requestWakeLock();
        }

        onMounted(() => {
            document.addEventListener('fullscreenchange', handleFullscreenChange);
            document.addEventListener('visibilitychange', handleVisibilityChange);
            window.addEventListener('train-state-synced', syncFromExternalState);
            if (keepScreenOnRef.value) requestWakeLock();
        });

        onUnmounted(() => {
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('train-state-synced', syncFromExternalState);
            releaseWakeLock();
        });

        function toggleFullscreen(e) {
            e.preventDefault();
            if (document.fullscreenElement) {
                document.exitFullscreen().catch(() => {});
            } else {
                document.documentElement.requestFullscreen().catch(() => {});
            }
        }

        function close(e) {
            e.preventDefault();
            if (keepScreenOnRef.value) requestWakeLock();
            document.getElementById('overlay')?.classList.add('hidden');
            localStorage.setItem('train_pids_ui_lang', locale.value);
            save();
            notifyConfigChanged();
        }

        return {
            RouteList,
            DisplayView,
            MapStyle,
            TRAIN_SPECIAL_MESSAGES,
            getRoute,
            modeRef,
            routeRef,
            directionRef,
            branchDestRef,
            stationRef,
            carNumberRef,
            mountedSideRef,
            displayViewRef,
            mapStyleRef,
            cabinBezelRef,
            showInterchangeEtaRef,
            routeColorHeaderRef,
            showWeatherRef,
            autoAdvanceLiveRef,
            simSpeedRef,
            adhocRef,
            keepScreenOnRef,
            isFullscreen,
            modeOptions,
            mountedSideOptions,
            branchOptions,
            selectableStations,
            carOptions,
            activeAccentColor,
            activeRouteLabel,
            activeStationSummary,
            previewStationZh,
            previewStationEn,
            toggleFullscreen,
            close
        };
    },
    mounted() {
        const params = new URL(document.location).searchParams;
        if (!params.has('autostart')) {
            document.getElementById('overlay')?.classList.remove('hidden');
        }
    }
});

app.component('liquid-toggle', LiquidToggle);
app.component('glass-tabs', GlassTabs);
app.use(i18n);
app.mount('#overlay');
