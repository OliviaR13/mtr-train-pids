'use strict';

const WEATHER_API = {
    HKO_RHRREAD: 'https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=en',
    HKO_WARNING_INFO: 'https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=warningInfo&lang=en'
};

export async function fetchWeatherData() {
    try {
        const [rhrRes, warnRes] = await Promise.allSettled([
            fetch(WEATHER_API.HKO_RHRREAD),
            fetch(WEATHER_API.HKO_WARNING_INFO)
        ]);

        if (rhrRes.status !== 'fulfilled' || !rhrRes.value.ok) {
            return null;
        }
        const rhrreadData = await rhrRes.value.json();
        let warningData = {};
        if (warnRes.status === 'fulfilled' && warnRes.value.ok) {
            try {
                warningData = await warnRes.value.json();
            } catch {
                warningData = {};
            }
        }

        const temps = rhrreadData?.temperature?.data ?? [];
        const avgTemp = temps.length > 0
            ? temps.reduce((sum, place) => sum + parseInt(place.value, 10), 0) / temps.length
            : NaN;

        return {
            rhrread: rhrreadData,
            warning: warningData,
            avgTemp
        };
    } catch {
        return null;
    }
}