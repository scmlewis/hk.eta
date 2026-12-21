import type { ETA, MTRServiceStatus } from '../types/eta';
import { API_ENDPOINTS } from '../constants/config';
import type { RawMTRResponse, RawMTRTrain, RawLRTResponse, RawLRTPlatform, RawLRTRoute, RawBusResponse, RawBusStop, RawBusEntry } from '../types/api';

const API_TIMEOUT = 10000;

const HKT_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Hong_Kong',
};

function formatHKT(date: Date): string {
    return date.toLocaleTimeString('en-GB', HKT_TIME_OPTIONS);
}

/** Parses an HKT timestamp string like "2026-12-06 15:17:00" explicitly as UTC+8. */
function parseHKTTimestamp(ts?: string): Date | null {
    if (!ts) return null;
    const trimmed = String(ts).trim();
    const iso = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
    const withOffset = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : `${iso}+08:00`;
    const parsed = new Date(withOffset);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const LEGACY_MTR_STATION_ALIASES: Record<string, string> = {
    PEK: 'PRE',
    SAW: 'SWH',
    LUM: 'LOP',
    SHF: 'SHM'
};

/**
 * Extracts the bus route name from a stop ID or falls back to the explicit
 * line prop.  Stop IDs are always formatted as ROUTE-DIRECTION### (e.g.
 * 'K51A-D010', '506-D020'), so everything before the first dash is the route.
 */
export function extractBusRoute(stationId: string, lineProp?: string): string {
    if (lineProp) return lineProp;
    const dashIdx = stationId.indexOf('-');
    return dashIdx !== -1 ? stationId.slice(0, dashIdx) : stationId;
}

function errorMessage(err: unknown, fallback = 'Unknown error'): string {
    if (err instanceof Error && err.message) return err.message;
    if (typeof err === 'string' && err) return err;
    return fallback;
}

interface FetchWithTimeoutOptions extends RequestInit {
    timeout?: number;
}

const fetchWithTimeout = async (resource: string, options: FetchWithTimeoutOptions = {}) => {
    const { timeout = API_TIMEOUT, ...fetchOptions } = options;
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(resource, {
            ...fetchOptions,
            signal: controller.signal,
            mode: 'cors',
            credentials: 'omit'
        });
        clearTimeout(id);
        return response;
    } catch (err) {
        clearTimeout(id);
        throw err;
    }
};

// Normalize Functions

export type MTRResult = { up: ETA[], down: ETA[], offline?: boolean, noData?: boolean, delayed?: boolean, message?: string, serviceStatus?: MTRServiceStatus };

// Provider messages that mean "there is simply no data right now" (outside
// service hours, or a station with no scheduled trains) rather than a disruption.
const GENERIC_EMPTY_MESSAGE = /contents are empty|no data|no service|not available/i;

export function normalizeMTR(data: RawMTRResponse, stationCode: string, lineCode: string): MTRResult {
    try {
        // status=0 means no data is currently available: outside operating hours,
        // between services, or (rarely) a genuine disruption. Distinguish the two so
        // the provider's generic "The contents are empty!" is not shown as an alert.
        if (data?.status === 0) {
            const rawMessage = typeof data.message === 'string' ? data.message.trim() : '';
            const alertUrl = typeof data.url === 'string' && data.url.trim() ? data.url.trim() : undefined;
            const isGenericEmpty = !rawMessage || GENERIC_EMPTY_MESSAGE.test(rawMessage);
            const isSpecial = Boolean(alertUrl) || !isGenericEmpty;
            return {
                up: [],
                down: [],
                offline: true,
                ...(isSpecial ? {} : { noData: true }),
                ...(isSpecial ? { message: rawMessage } : {}),
                serviceStatus: {
                    isDelayed: data.isdelay === 'Y',
                    isSpecial,
                    message: isSpecial ? rawMessage : undefined,
                    alertUrl,
                },
            };
        }
        // If API explicitly indicates empty contents for this station, treat as no arrivals rather than a hard error.
        if (data && data.message && String(data.message).toLowerCase().includes('empty')) {
            return { up: [], down: [] };
        }
        // isdelay=Y means delay but service is still running – log it as a warning but keep showing trains.
        const delayed = data.isdelay === 'Y';
        let stationData = data.data ? data.data[`${lineCode}-${stationCode}`] : undefined;
        // Fallback: sometimes API keys may use different ordering or station codes; try to find a matching key
        if (!stationData && data.data && typeof data.data === 'object') {
            const keys = Object.keys(data.data);
            const match = keys.find(k => {
                if (!k) return false;
                const parts = k.split('-');
                // match by exact station code part
                if (parts[1] && parts[1].toUpperCase() === String(stationCode).toUpperCase()) return true;
                // match by ending with stationCode
                if (k.toUpperCase().endsWith(`-${String(stationCode).toUpperCase()}`)) return true;
                return false;
            });
            if (match) {
                stationData = data.data[match];
            }
        }
        if (!stationData) {
            return { up: [], down: [] };
        }

        const mapEtas = (list: RawMTRTrain[] = []) => list.map((item, idx) => ({
            id: `mtr-${item.seq}-${idx}`,
            destination: item.dest ?? '',
            time: item.time ?? '',
            platform: item.plat,
            tti: item.ttnt ? `${item.ttnt} min` : undefined
        }));

        return {
            up: mapEtas(stationData.UP),
            down: mapEtas(stationData.DOWN),
            ...(delayed && { delayed: true, message: data.message || 'Service delay reported' }),
            serviceStatus: {
                isDelayed: delayed,
                isSpecial: false,
                message: data.message,
            },
        };
    } catch (error) {
        console.error("MTR Normalization Error:", error);
        throw error;
    }
}

export function normalizeLRT(data: RawLRTResponse, lang: 'EN' | 'TC' = 'EN'): { platform: string, etas: ETA[] }[]  {
    try {
        if (!data.platform_list || data.platform_list.length === 0) return [];

        const isTC = lang === 'TC';
        const systemTime = data.system_time as string | undefined;

        return data.platform_list.map((plat: RawLRTPlatform) => {
            const etas = (plat.route_list || []).map((route: RawLRTRoute, idx: number) => {
                const rawTime = isTC ? route.time_ch : route.time_en;
                // Parse time/status information from provider. We will:
                // - keep `tti` as the raw string for debugging
                // - set `ttiMinutes` when numeric minutes are present (may be 0)
                // - derive `status` for 'DEPARTING'/'DEPARTED' where applicable
                // - compute an absolute HH:MM `time` only when ttiMinutes > 0 or when a HH:MM timestamp exists
                const raw = String(rawTime || '').trim();
                let ttiMinutes: number | undefined = undefined;
                let status: ETA['status'] = 'UNKNOWN';
                let absTime: string | undefined = undefined;

                // Numeric minutes (EN/TC)
                const relMatch = raw.match(/(\d+)\s*(min|mins|分鐘)/i);
                if (relMatch) {
                    const mins = parseInt(relMatch[1], 10);
                    if (!Number.isNaN(mins)) {
                        ttiMinutes = mins;
                        status = mins === 0 ? 'DEPARTING' : 'IN_SERVICE';
                        if (mins > 0) {
                            // Use API system_time as the clock base in HKT so the computed HH:MM
                            // stays consistent with Hong Kong time regardless of device timezone.
                            const base = parseHKTTimestamp(systemTime) ?? new Date();
                            const arrival = new Date(base.getTime() + mins * 60_000);
                            absTime = formatHKT(arrival);
                        } else {
                            // Departing (0 min): use API system_time as the clock reference (option B)
                            const base = parseHKTTimestamp(systemTime) ?? new Date();
                            absTime = formatHKT(base);
                        }
                    }
                } else {
                    // look for explicit HH:MM
                    const dtMatch = raw.match(/(\d{2}:\d{2})/);
                    if (dtMatch) {
                        absTime = dtMatch[1];
                        status = 'IN_SERVICE';
                    }
                    // Detect arriving before departing so TC "即將抵達" is not misclassified as departing.
                    const arriveMatch = raw.match(/arriving|即將抵達|正在抵站/i);
                    const departMatch = raw.match(/departing|departed|即將開出|已離開/i);
                    const isDash = /^-+$/.test(raw);
                    if (arriveMatch) {
                        status = 'ARRIVING';
                        const base = parseHKTTimestamp(systemTime) ?? new Date();
                        absTime = formatHKT(base);
                    } else if (departMatch || isDash) {
                        status = 'DEPARTING';
                        // Use API system_time as the reference clock (option B) when available
                        const base = parseHKTTimestamp(systemTime) ?? new Date();
                        absTime = formatHKT(base);
                    }
                }

                // Normalize train length: treat 0 or missing as 1, cap to 2 (LRT uses up to 2 cars)
                let tl = Number(route.train_length) || 0;
                if (tl <= 0) tl = 1;
                tl = Math.min(2, tl);

                return {
                    id: `lrt-${plat.platform_id}-${idx}`,
                    destination: isTC ? route.dest_ch : route.dest_en,
                    // `time` is HH:MM when meaningful; otherwise undefined/empty string
                    time: absTime || '',
                    platform: String(plat.platform_id),
                    tti: raw, // keep raw text for backwards compatibility
                    ttiMinutes: typeof ttiMinutes === 'number' ? ttiMinutes : null,
                    status: status,
                    routeNo: route.route_no,
                    trainLength: tl
                } as ETA;
            });
            return { platform: String(plat.platform_id), etas };
        });
    } catch (error) {
        console.error("LRT Normalization Error:", error);
        throw error;
    }
}

export function normalizeBus(data: RawBusResponse, lang: 'EN' | 'TC' = 'EN'): (ETA & { stopId: string })[] {
    try {
        if (!data || !data.busStop) return [];
        let allBusEtas: (ETA & { stopId: string })[] = [];
        const now = new Date();
        const isTC = lang === 'TC';

        data.busStop.forEach((stop: RawBusStop) => {
            if (stop.bus && Array.isArray(stop.bus)) {
                allBusEtas = [...allBusEtas, ...stop.bus.map((b: RawBusEntry, idx: number) => {
                    // Prefer departureTimeInSecond, falling back to arrivalTimeInSecond for intermediate stops.
                    const rawSecs = (b.departureTimeInSecond !== undefined && b.departureTimeInSecond !== null && String(b.departureTimeInSecond).trim() !== '')
                        ? b.departureTimeInSecond
                        : b.arrivalTimeInSecond;
                    // Clamp to 0 so overdue/negative values don't produce a past absolute time.
                    const departureSecs = Math.max(0, parseInt(String(rawSecs), 10) || 0);
                    const arrivalDate = new Date(now.getTime() + departureSecs * 1000);
                    const absTime = formatHKT(arrivalDate);

                    // Prioritize b.destCh/b.destEn if available, otherwise fallback to data.routeName
                    const destination = isTC
                        ? (b.destCh || data.routeName)
                        : (b.destEn || data.routeName);

                    const rawText = (b.departureTimeText || b.arrivalTimeText || '').trim();
                    const normalizedTti = rawText
                        ? rawText
                            .replace(/\s*minutes?\b/gi, ' min')
                            .replace(/\s*分鐘/g, isTC ? ' 分鐘' : ' min')
                        : undefined;

                    let status: ETA['status'] = undefined;
                    if (/arriving|less than a minute|即將抵達/i.test(rawText)) {
                        status = 'ARRIVING';
                    } else if (/departing|departed|即將開出|已離開/i.test(rawText) || /^0\s*(min|mins|分鐘)$/i.test(normalizedTti ?? '')) {
                        status = 'DEPARTING';
                    }

                    return {
                        id: `bus-${stop.busStopId}-${b.busId || idx}`,
                        destination: destination ?? '',
                        time: absTime,
                        tti: normalizedTti,
                        ttiMinutes: Math.round(departureSecs / 60),
                        ...(status ? { status } : {}),
                        platform: stop.busStopId,
                        stopId: stop.busStopId ?? '',
                        isScheduled: b.isScheduled === '1'
                    };
                })];
            }
        });
        return allBusEtas;
    } catch (error) {
        console.error("Bus Normalization Error:", error);
        throw error;
    }
}

// Fetchers
export const fetchMTR = async (line: string, station: string) => {
    const normalizedStation = LEGACY_MTR_STATION_ALIASES[station] || station;
    const url = `${API_ENDPOINTS.MTR}?line=${encodeURIComponent(line)}&sta=${encodeURIComponent(normalizedStation)}`;
    try {
        const response = await fetchWithTimeout(url);
        if (!response.ok) {
            const text = await response.text();
            throw new Error(`MTR API responded with ${response.status}: ${text.slice(0, 100)}`);
        }
        const data = await response.json();
        return normalizeMTR(data, normalizedStation, line);
    } catch (err) {
        console.error('MTR fetch error:', err);
        throw new Error(`Failed to fetch MTR data: ${errorMessage(err)}`);
    }
};

export const fetchLRT = async (stationId: string, lang: 'EN' | 'TC' = 'EN') => {
    const url = `${API_ENDPOINTS.LRT}?station_id=${encodeURIComponent(stationId)}`;
    try {
        const response = await fetchWithTimeout(url);
        if (!response.ok) {
            const text = await response.text();
            throw new Error(`LRT API responded with ${response.status}: ${text.slice(0, 100)}`);
        }
        const data = await response.json();
        return normalizeLRT(data, lang);
    } catch (err) {
        console.error('LRT fetch error:', err);
        throw new Error(`Failed to fetch LRT data: ${errorMessage(err)}`);
    }
};

export const fetchBus = async (route: string, lang: 'EN' | 'TC' = 'EN') => {
    const params = { language: lang === 'TC' ? 'zh' : 'en', routeName: route };
    const url = API_ENDPOINTS.BUS;

    let lastErrMsg = '';

    // API contract (revised Jan 2026): POST JSON payload to base endpoint
    try {
        const response = await fetchWithTimeout(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(params)
        });
        if (response.ok) {
            const rawData = await response.text();
            const cleanData = rawData.replace(/^\uFEFF/, '');
            try {
                const data = JSON.parse(cleanData);
                return normalizeBus(data, lang);
            } catch (parseErr) {
                lastErrMsg = `POST parse error: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`;
            }
        } else {
            const txt = await response.text().catch(() => '<no body>');
            lastErrMsg = `POST status ${response.status}: ${txt.slice(0,100)}`;
        }
    } catch (err) {
        lastErrMsg = `POST request error: ${errorMessage(err)}`;
    }

    throw new Error(`Failed to fetch Bus data (${lastErrMsg || 'unknown error'})`);
};
