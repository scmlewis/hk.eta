import { API_ENDPOINTS } from '../constants/config';

export type WeatherSeverity = 'severe' | 'high' | 'advisory';

export type WeatherIconKind =
    | 'sun'
    | 'moon'
    | 'partly-cloudy'
    | 'cloudy'
    | 'rain'
    | 'heavy-rain'
    | 'thunderstorm'
    | 'wind'
    | 'fog'
    | 'hot'
    | 'cold';

export interface HkoWarningSignal {
    /** HKO warning key in warnsum (e.g. WTCSGNL, WRAIN, WTS) */
    key: string;
    /** HKO warning code (e.g. TC8NE, WRAINB, WTS) */
    code: string;
    /** Localized full warning name from HKO */
    name: string;
    /** Short badge label for the compact header pill */
    shortEn: string;
    shortTc: string;
    severity: WeatherSeverity;
    /** Optional transit-specific advisory shown for severe/high warnings */
    transitNoteEn?: string;
    transitNoteTc?: string;
    issueTime?: string;
    updateTime?: string;
}

export interface HkoWeatherData {
    temperature: number | null;
    stationName: string | null;
    humidity: number | null;
    iconCode: number | null;
    iconKind: WeatherIconKind;
    warnings: HkoWarningSignal[];
    warningMessages: string[];
    updateTime: string | null;
    /** Max district rainfall in mm during the past hour, if > 0 */
    maxRainfallMm: number | null;
}

interface RhrreadResponse {
    icon?: number[];
    iconUpdateTime?: string;
    updateTime?: string;
    warningMessage?: string[] | string;
    temperature?: {
        data?: Array<{ place: string; value: number; unit: string }>;
        recordTime?: string;
    };
    humidity?: {
        data?: Array<{ place: string; value: number; unit: string }>;
        recordTime?: string;
    };
    rainfall?: {
        data?: Array<{ place: string; max?: number; unit?: string; main?: string }>;
    };
}

interface WarnsumEntry {
    name?: string;
    code?: string;
    actionCode?: string;
    issueTime?: string;
    updateTime?: string;
    type?: string;
}

type WarnsumResponse = Record<string, WarnsumEntry>;

/**
 * Approximate coordinates of major HKO automatic weather stations so that when
 * the user already has geolocation active (from the Nearby tab), we can pick
 * their closest district temperature without extra prompts or API calls.
 */
const HKO_STATION_COORDS: Array<{ en: string; tc: string; lat: number; lng: number }> = [
    { en: 'Hong Kong Observatory', tc: '香港天文台', lat: 22.3019, lng: 114.1742 },
    { en: 'King\'s Park', tc: '京士柏', lat: 22.3119, lng: 114.1728 },
    { en: 'Wong Chuk Hang', tc: '黃竹坑', lat: 22.2478, lng: 114.1736 },
    { en: 'Ta Kwu Ling', tc: '打鼓嶺', lat: 22.5286, lng: 114.1567 },
    { en: 'Lau Fau Shan', tc: '流浮山', lat: 22.4689, lng: 113.9836 },
    { en: 'Tai Po', tc: '大埔', lat: 22.4461, lng: 114.1789 },
    { en: 'Sha Tin', tc: '沙田', lat: 22.4025, lng: 114.2100 },
    { en: 'Tuen Mun', tc: '屯門', lat: 22.3858, lng: 113.9642 },
    { en: 'Tseung Kwan O', tc: '將軍澳', lat: 22.3158, lng: 114.2556 },
    { en: 'Sai Kung', tc: '西貢', lat: 22.3756, lng: 114.2744 },
    { en: 'Cheung Chau', tc: '長洲', lat: 22.2011, lng: 114.0267 },
    { en: 'Chek Lap Kok', tc: '赤鱲角', lat: 22.3094, lng: 113.9219 },
    { en: 'Tsing Yi', tc: '青衣', lat: 22.3442, lng: 114.1100 },
    { en: 'Shek Kong', tc: '石崗', lat: 22.4361, lng: 114.0847 },
    { en: 'Tsuen Wan Ho Koon', tc: '荃灣可觀', lat: 22.3836, lng: 114.1078 },
    { en: 'Tsuen Wan Shing Mun Valley', tc: '荃灣城門谷', lat: 22.3756, lng: 114.1267 },
    { en: 'Hong Kong Park', tc: '香港公園', lat: 22.2783, lng: 114.1622 },
    { en: 'Shau Kei Wan', tc: '筲箕灣', lat: 22.2817, lng: 114.2361 },
    { en: 'Kowloon City', tc: '九龍城', lat: 22.3350, lng: 114.1847 },
    { en: 'Happy Valley', tc: '跑馬地', lat: 22.2706, lng: 114.1836 },
    { en: 'Wong Tai Sin', tc: '黃大仙', lat: 22.3394, lng: 114.2053 },
    { en: 'Stanley', tc: '赤柱', lat: 22.2142, lng: 114.2186 },
    { en: 'Kwun Tong', tc: '觀塘', lat: 22.3186, lng: 114.2247 },
    { en: 'Sham Shui Po', tc: '深水埗', lat: 22.3358, lng: 114.1369 },
    { en: 'Kai Tak Runway Park', tc: '啟德跑道公園', lat: 22.3097, lng: 114.2133 },
    { en: 'Yuen Long Park', tc: '元朗公園', lat: 22.4408, lng: 114.0183 },
    { en: 'Tai Mei Tuk', tc: '大美督', lat: 22.4753, lng: 114.2375 },
];

interface SignalMeta {
    shortEn: string;
    shortTc: string;
    severity: WeatherSeverity;
    transitNoteEn?: string;
    transitNoteTc?: string;
}

const SIGNAL_META_BY_CODE: Record<string, SignalMeta> = {
    // Tropical Cyclone Signals
    TC10: {
        shortEn: 'T10',
        shortTc: '10號',
        severity: 'severe',
        transitNoteEn: 'Most buses, minibuses & open-air rail sections are suspended.',
        transitNoteTc: '絕大部分巴士、小巴及港鐵露天路段暫停服務。',
    },
    TC9: {
        shortEn: 'T9',
        shortTc: '9號',
        severity: 'severe',
        transitNoteEn: 'Buses suspended; MTR open-air sections & Light Rail suspending.',
        transitNoteTc: '巴士暫停；港鐵露天路段及輕鐵即時暫停服務。',
    },
    TC8NE: {
        shortEn: 'T8',
        shortTc: '8號',
        severity: 'severe',
        transitNoteEn: 'Bus & minibus services suspended or limited; check MTR underground lines.',
        transitNoteTc: '巴士及小巴陸續暫停或維持有限度服務；港鐵地底路段維持服務。',
    },
    TC8NW: {
        shortEn: 'T8',
        shortTc: '8號',
        severity: 'severe',
        transitNoteEn: 'Bus & minibus services suspended or limited; check MTR underground lines.',
        transitNoteTc: '巴士及小巴陸續暫停或維持有限度服務；港鐵地底路段維持服務。',
    },
    TC8SE: {
        shortEn: 'T8',
        shortTc: '8號',
        severity: 'severe',
        transitNoteEn: 'Bus & minibus services suspended or limited; check MTR underground lines.',
        transitNoteTc: '巴士及小巴陸續暫停或維持有限度服務；港鐵地底路段維持服務。',
    },
    TC8SW: {
        shortEn: 'T8',
        shortTc: '8號',
        severity: 'severe',
        transitNoteEn: 'Bus & minibus services suspended or limited; check MTR underground lines.',
        transitNoteTc: '巴士及小巴陸續暫停或維持有限度服務；港鐵地底路段維持服務。',
    },
    TC3: {
        shortEn: 'T3',
        shortTc: '3號',
        severity: 'high',
        transitNoteEn: 'Strong winds; ferry & exposed bus routes may face delays.',
        transitNoteTc: '強風吹襲；渡輪及高架路段巴士可能受影響。',
    },
    TC1: {
        shortEn: 'T1',
        shortTc: '1號',
        severity: 'advisory',
    },
    // Rainstorm Signals
    WRAINB: {
        shortEn: 'BLACK',
        shortTc: '黑雨',
        severity: 'severe',
        transitNoteEn: 'Severe flooding risk; bus diversions & MTR exit closures possible.',
        transitNoteTc: '嚴重水浸風險；巴士或改道／暫停，部分港鐵出入口可能關閉。',
    },
    WRAINR: {
        shortEn: 'RED',
        shortTc: '紅雨',
        severity: 'high',
        transitNoteEn: 'Heavy rain; expect road traffic delays and slower bus arrivals.',
        transitNoteTc: '大雨影響路面交通，巴士及小巴班次可能延誤。',
    },
    WRAINA: {
        shortEn: 'AMBER',
        shortTc: '黃雨',
        severity: 'advisory',
    },
    // Other HKO Warnings
    WTS: { shortEn: 'TS', shortTc: '雷暴', severity: 'advisory' },
    WMSGNL: { shortEn: 'WIND', shortTc: '季候風', severity: 'advisory' },
    WFNTSA: {
        shortEn: 'FLOOD',
        shortTc: '水浸',
        severity: 'high',
        transitNoteEn: 'Flooding in Northern NT; nearby bus & minibus routes may divert.',
        transitNoteTc: '新界北部水浸；鄰近巴士及小巴路線或需改道。',
    },
    WL: { shortEn: 'SLIP', shortTc: '山泥', severity: 'high' },
    WHOT: { shortEn: 'HOT', shortTc: '酷熱', severity: 'advisory' },
    WCOLD: { shortEn: 'COLD', shortTc: '寒冷', severity: 'advisory' },
    WFROST: { shortEn: 'FROST', shortTc: '霜凍', severity: 'advisory' },
    WFIREY: { shortEn: 'FIRE', shortTc: '黃火', severity: 'advisory' },
    WFIRER: { shortEn: 'FIRE', shortTc: '紅火', severity: 'advisory' },
    WTMW: { shortEn: 'TSUNAMI', shortTc: '海嘯', severity: 'severe' },
};

const SEVERITY_RANK: Record<WeatherSeverity, number> = {
    severe: 0,
    high: 1,
    advisory: 2,
};

/** Maps HKO official weather icon numbers (50–93) to a semantic icon kind. */
export function mapHkoIconCode(code: number | null | undefined): WeatherIconKind {
    if (typeof code !== 'number') return 'cloudy';
    if (code === 50) return 'sun';
    if (code === 51 || code === 52) return 'partly-cloudy';
    if (code === 53 || code === 54) return 'rain';
    if (code === 60 || code === 61) return 'cloudy';
    if (code === 62 || code === 63) return 'rain';
    if (code === 64) return 'heavy-rain';
    if (code === 65) return 'thunderstorm';
    if (code >= 70 && code <= 77) return 'moon';
    if (code === 80) return 'wind';
    if (code === 81 || code === 82 || code === 83 || code === 84 || code === 85) return 'fog';
    if (code === 90 || code === 91) return 'hot';
    if (code === 92 || code === 93) return 'cold';
    return 'cloudy';
}

function squaredDist(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const dLat = lat1 - lat2;
    const dLng = (lng1 - lng2) * Math.cos((lat1 * Math.PI) / 180);
    return dLat * dLat + dLng * dLng;
}

export function pickTemperatureReading(
    readings: Array<{ place: string; value: number; unit: string }> | undefined,
    coords?: { lat: number; lng: number } | null
): { value: number; place: string } | null {
    if (!readings || readings.length === 0) return null;

    if (coords) {
        let bestReading: { place: string; value: number } | null = null;
        let bestDist = Infinity;

        for (const r of readings) {
            if (typeof r.value !== 'number' || Number.isNaN(r.value)) continue;
            const match = HKO_STATION_COORDS.find(
                (s) => s.en.toLowerCase() === r.place.toLowerCase() || s.tc === r.place
            );
            if (!match) continue;
            const d = squaredDist(coords.lat, coords.lng, match.lat, match.lng);
            if (d < bestDist) {
                bestDist = d;
                bestReading = { place: r.place, value: r.value };
            }
        }
        if (bestReading) return bestReading;
    }

    const hkoHq = readings.find(
        (r) =>
            r.place === 'Hong Kong Observatory' ||
            r.place === '香港天文台'
    );
    if (hkoHq && typeof hkoHq.value === 'number') {
        return { place: hkoHq.place, value: hkoHq.value };
    }

    const firstValid = readings.find((r) => typeof r.value === 'number' && !Number.isNaN(r.value));
    return firstValid ? { place: firstValid.place, value: firstValid.value } : null;
}

export function parseWarnsum(warnsum: WarnsumResponse | null | undefined): HkoWarningSignal[] {
    if (!warnsum || typeof warnsum !== 'object') return [];

    const signals: HkoWarningSignal[] = [];

    for (const [key, entry] of Object.entries(warnsum)) {
        if (!entry || typeof entry !== 'object') continue;
        // HKO sets actionCode to 'CANCEL' when a signal has just been cancelled
        if (entry.actionCode && entry.actionCode.toUpperCase() === 'CANCEL') continue;

        const code = (entry.code || key).toUpperCase();
        const meta = SIGNAL_META_BY_CODE[code] ?? {
            shortEn: code.slice(0, 5),
            shortTc: entry.name ? entry.name.slice(0, 2) : code.slice(0, 4),
            severity: 'advisory' as WeatherSeverity,
        };

        const fullName = entry.type
            ? `${entry.name ?? code} (${entry.type})`
            : (entry.name ?? code);

        signals.push({
            key,
            code,
            name: fullName,
            shortEn: meta.shortEn,
            shortTc: meta.shortTc,
            severity: meta.severity,
            transitNoteEn: meta.transitNoteEn,
            transitNoteTc: meta.transitNoteTc,
            issueTime: entry.issueTime,
            updateTime: entry.updateTime,
        });
    }

    return signals.sort((a, b) => {
        const diff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
        if (diff !== 0) return diff;
        // Prioritize Tropical Cyclone > Rainstorm > others within same tier
        const priority = (k: string) => (k === 'WTCSGNL' ? 0 : k === 'WRAIN' ? 1 : 2);
        return priority(a.key) - priority(b.key);
    });
}

export function parseRhrreadAndWarnsum(
    rhrread: RhrreadResponse | null,
    warnsum: WarnsumResponse | null,
    coords?: { lat: number; lng: number } | null
): HkoWeatherData {
    const temp = pickTemperatureReading(rhrread?.temperature?.data, coords);
    const humidityRaw = rhrread?.humidity?.data?.[0]?.value;
    const humidity = typeof humidityRaw === 'number' && !Number.isNaN(humidityRaw) ? humidityRaw : null;

    const iconCode = Array.isArray(rhrread?.icon) && typeof rhrread.icon[0] === 'number'
        ? rhrread.icon[0]
        : null;

    const warnings = parseWarnsum(warnsum);

    const rawMsg = rhrread?.warningMessage;
    const warningMessages = Array.isArray(rawMsg)
        ? rawMsg.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
        : typeof rawMsg === 'string' && rawMsg.trim().length > 0
            ? [rawMsg.trim()]
            : [];

    let maxRainfallMm: number | null = null;
    if (Array.isArray(rhrread?.rainfall?.data)) {
        for (const item of rhrread.rainfall.data) {
            if (typeof item.max === 'number' && item.max > 0) {
                if (maxRainfallMm === null || item.max > maxRainfallMm) {
                    maxRainfallMm = item.max;
                }
            }
        }
    }

    return {
        temperature: temp ? Math.round(temp.value) : null,
        stationName: temp?.place ?? null,
        humidity,
        iconCode,
        iconKind: mapHkoIconCode(iconCode),
        warnings,
        warningMessages,
        updateTime: rhrread?.updateTime ?? rhrread?.temperature?.recordTime ?? null,
        maxRainfallMm,
    };
}

export async function fetchHkoWeather(
    language: 'EN' | 'TC',
    coords?: { lat: number; lng: number } | null
): Promise<HkoWeatherData> {
    const langParam = language === 'TC' ? 'tc' : 'en';
    const rhrreadUrl = `${API_ENDPOINTS.HKO}?dataType=rhrread&lang=${langParam}`;
    const warnsumUrl = `${API_ENDPOINTS.HKO}?dataType=warnsum&lang=${langParam}`;

    const [rhrreadRes, warnsumRes] = await Promise.allSettled([
        fetch(rhrreadUrl),
        fetch(warnsumUrl),
    ]);

    let rhrread: RhrreadResponse | null = null;
    if (rhrreadRes.status === 'fulfilled' && rhrreadRes.value.ok) {
        rhrread = (await rhrreadRes.value.json()) as RhrreadResponse;
    }

    let warnsum: WarnsumResponse | null = null;
    if (warnsumRes.status === 'fulfilled' && warnsumRes.value.ok) {
        warnsum = (await warnsumRes.value.json()) as WarnsumResponse;
    }

    if (!rhrread && !warnsum) {
        throw new Error('Failed to fetch HKO weather data');
    }

    return parseRhrreadAndWarnsum(rhrread, warnsum, coords);
}

/**
 * Returns the primary transit-impacting signal (severe or Red Rainstorm) that
 * warrants a slim alert banner below the header, or null if none.
 */
export function getBannerSignal(warnings: HkoWarningSignal[]): HkoWarningSignal | null {
    return (
        warnings.find(
            (w) => w.severity === 'severe' || w.code === 'WRAINR'
        ) ?? null
    );
}

export function getSeverityColors(severity: WeatherSeverity): { bg: string; text: string; border: string } {
    if (severity === 'severe') {
        return {
            bg: 'var(--error-bg)',
            text: 'var(--error-text)',
            border: 'rgba(255, 69, 58, 0.35)',
        };
    }
    if (severity === 'high') {
        return {
            bg: 'var(--warning-bg)',
            text: 'var(--warning-text)',
            border: 'rgba(255, 159, 10, 0.35)',
        };
    }
    return {
        bg: 'var(--highlight-row-bg)',
        text: 'var(--primary-color)',
        border: 'var(--highlight-row-border)',
    };
}
