import type { ETA } from '../types/eta';
import type { RawCtbEtaEntry, RawCtbEtaResponse } from '../types/api';
import { API_ENDPOINTS } from '../constants/config';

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

function parseTimestamp(ts?: string | null): Date | null {
    if (!ts) return null;
    const parsed = new Date(ts);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Compact tuple in public/data/ctb/routes.json: [route, origEn, origTc, destEn, destTc] */
export type RawCtbRouteTuple = [string, string, string, string, string];
/** Compact tuple in public/data/ctb/stops.json: [nameEn, nameTc, lat, lng] */
export type RawCtbStopTuple = [string, string, number, number];

export interface CtbRoute {
    route: string;
    origEn: string;
    origTc: string;
    destEn: string;
    destTc: string;
}

export interface CtbStop {
    id: string;
    nameEn: string;
    nameTc: string;
    lat?: number;
    lng?: number;
}

export interface CtbEtaResult {
    etas: ETA[];
    route?: string;
    destEn?: string;
    destTc?: string;
}

let routesPromise: Promise<CtbRoute[]> | null = null;
let cachedRoutes: CtbRoute[] | null = null;
let stopsPromise: Promise<Record<string, CtbStop>> | null = null;
let cachedStops: Record<string, CtbStop> | null = null;
let routeStopsPromise: Promise<Record<string, string[]>> | null = null;
let cachedRouteStops: Record<string, string[]> | null = null;
const stopCache = new Map<string, CtbStop>();

function catalogUrl(filename: string): string {
    const base = import.meta.env.BASE_URL || '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    return `${normalizedBase}data/ctb/${filename}`;
}

async function fetchJsonWithTimeout<T>(url: string): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            mode: 'cors',
            credentials: 'omit',
        });
        clearTimeout(timer);
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            throw new Error(`Citybus API responded with ${res.status}: ${text.slice(0, 100)}`);
        }
        return (await res.json()) as T;
    } catch (err) {
        clearTimeout(timer);
        throw err;
    }
}

/** Lazy-loads the synced Citybus route catalog from public/data/ctb/routes.json. */
export function loadCtbRoutes(): Promise<CtbRoute[]> {
    if (cachedRoutes) return Promise.resolve(cachedRoutes);
    if (!routesPromise) {
        routesPromise = fetch(catalogUrl('routes.json'))
            .then(async (res) => {
                if (!res.ok) throw new Error(`Failed to load Citybus catalog: HTTP ${res.status}`);
                const tuples = (await res.json()) as RawCtbRouteTuple[];
                const parsed: CtbRoute[] = tuples.map(([route, origEn, origTc, destEn, destTc]) => ({
                    route,
                    origEn,
                    origTc,
                    destEn,
                    destTc,
                }));
                cachedRoutes = parsed;
                return parsed;
            })
            .catch((err) => {
                routesPromise = null;
                throw err;
            });
    }
    return routesPromise;
}

/** Lazy-loads the synced Citybus stop catalog from public/data/ctb/stops.json. */
export function loadCtbStops(): Promise<Record<string, CtbStop>> {
    if (cachedStops) return Promise.resolve(cachedStops);
    if (!stopsPromise) {
        stopsPromise = fetch(catalogUrl('stops.json'))
            .then(async (res) => {
                if (!res.ok) throw new Error(`Failed to load Citybus stops: HTTP ${res.status}`);
                const raw = (await res.json()) as Record<string, RawCtbStopTuple>;
                const parsed: Record<string, CtbStop> = {};
                for (const [id, [nameEn, nameTc, lat, lng]] of Object.entries(raw)) {
                    const stop: CtbStop = { id, nameEn, nameTc, lat, lng };
                    parsed[id] = stop;
                    stopCache.set(id, stop);
                }
                cachedStops = parsed;
                return parsed;
            })
            .catch((err) => {
                stopsPromise = null;
                throw err;
            });
    }
    return stopsPromise;
}

/** Lazy-loads the synced Citybus route-stop index from public/data/ctb/route-stops.json. */
export function loadCtbRouteStops(): Promise<Record<string, string[]>> {
    if (cachedRouteStops) return Promise.resolve(cachedRouteStops);
    if (!routeStopsPromise) {
        routeStopsPromise = fetch(catalogUrl('route-stops.json'))
            .then(async (res) => {
                if (!res.ok) throw new Error(`Failed to load Citybus route-stops: HTTP ${res.status}`);
                const data = (await res.json()) as Record<string, string[]>;
                cachedRouteStops = data;
                return data;
            })
            .catch((err) => {
                routeStopsPromise = null;
                throw err;
            });
    }
    return routeStopsPromise;
}

async function fetchCtbStopMeta(stopId: string): Promise<CtbStop> {
    const cached = stopCache.get(stopId);
    if (cached) return cached;

    try {
        const url = `${API_ENDPOINTS.CTB}/stop/${encodeURIComponent(stopId)}`;
        const payload = await fetchJsonWithTimeout<{
            data?: { stop?: string; name_en?: string; name_tc?: string; lat?: string; long?: string };
        }>(url);
        const d = payload?.data;
        const stop: CtbStop = {
            id: stopId,
            nameEn: d?.name_en?.trim() || stopId,
            nameTc: d?.name_tc?.trim() || d?.name_en?.trim() || stopId,
            lat: d?.lat ? Number(d.lat) : undefined,
            lng: d?.long ? Number(d.long) : undefined,
        };
        stopCache.set(stopId, stop);
        return stop;
    } catch {
        return { id: stopId, nameEn: stopId, nameTc: stopId };
    }
}

/**
 * Fetches ordered stops for a Citybus route & direction (`O` = outbound, `I` = inbound).
 * Uses the static synced catalog when available for instant rendering, falling back to live API.
 */
export async function fetchCtbRouteStops(route: string, bound: 'O' | 'I'): Promise<CtbStop[]> {
    // Fast path: static synced catalog
    try {
        const [routeStops, stopsMap] = await Promise.all([loadCtbRouteStops(), loadCtbStops()]);
        const ids = routeStops[`${route}_${bound}`];
        if (ids && ids.length > 0) {
            return ids.map(
                (id) => stopsMap[id] ?? { id, nameEn: id, nameTc: id }
            );
        }
    } catch {
        // Fall through to live API
    }

    const dirSlug = bound === 'O' ? 'outbound' : 'inbound';
    const url = `${API_ENDPOINTS.CTB}/route-stop/CTB/${encodeURIComponent(route)}/${dirSlug}`;
    const payload = await fetchJsonWithTimeout<{
        data?: Array<{ seq?: number; stop?: string }>;
    }>(url);

    const ordered = [...(payload?.data ?? [])]
        .filter((item) => Boolean(item.stop))
        .sort((a, b) => (Number(a.seq) || 0) - (Number(b.seq) || 0));

    const stopIds = ordered.map((item) => String(item.stop));
    const results: CtbStop[] = new Array(stopIds.length);
    const BATCH = 10;

    for (let i = 0; i < stopIds.length; i += BATCH) {
        const slice = stopIds.slice(i, i + BATCH);
        const resolved = await Promise.all(slice.map((id) => fetchCtbStopMeta(id)));
        for (let j = 0; j < resolved.length; j++) {
            results[i + j] = resolved[j];
        }
    }

    return results;
}

const CYCLE_PLACEHOLDER_RE = /\b(kmb|ctb|nwfb)\s*(cycle|shift|departure)\b|九巴時段|城巴時段|新巴時段/i;

/** Pure normalizer for Citybus ETA payloads (`eta/CTB/{stop}/{route}`). */
export function normalizeCtbEta(
    payload: RawCtbEtaResponse,
    lang: 'EN' | 'TC' = 'EN',
    options?: { bound?: 'O' | 'I'; route?: string; now?: Date }
): CtbEtaResult {
    const entries = Array.isArray(payload?.data) ? payload.data : [];
    const isTC = lang === 'TC';

    const filtered = entries.filter((entry: RawCtbEtaEntry) => {
        if (options?.bound && entry.dir && entry.dir.toUpperCase() !== options.bound) {
            return false;
        }
        return true;
    });

    const first = filtered[0];
    const generatedBase = parseTimestamp(payload?.generated_timestamp) ?? options?.now ?? new Date();

    const etas: ETA[] = [];
    for (let i = 0; i < filtered.length; i++) {
        const entry = filtered[i];
        const etaDate = parseTimestamp(entry.eta);
        const remark = (isTC ? entry.rmk_tc : entry.rmk_en)?.trim() || undefined;

        if (!etaDate) {
            if (!remark || CYCLE_PLACEHOLDER_RE.test(remark)) continue;
            etas.push({
                id: `ctb-${entry.route ?? 'r'}-${entry.dir ?? 'd'}-${entry.eta_seq ?? i}-${i}`,
                destination: (isTC ? entry.dest_tc : entry.dest_en)?.trim() || '',
                time: '',
                routeNo: entry.route,
                tti: remark,
                ttiMinutes: null,
                status: 'UNKNOWN',
                isScheduled: /scheduled|原定班次/i.test(remark),
                remark,
            });
            continue;
        }

        const base = parseTimestamp(entry.data_timestamp) ?? generatedBase;
        const diffMs = etaDate.getTime() - base.getTime();
        const diffMins = Math.max(0, Math.round(diffMs / 60_000));
        const absTime = formatHKT(etaDate);

        const status: ETA['status'] = diffMins <= 0 ? 'ARRIVING' : 'IN_SERVICE';
        const isScheduled = Boolean(remark && /scheduled|原定班次/i.test(remark));

        etas.push({
            id: `ctb-${entry.route ?? 'r'}-${entry.dir ?? 'd'}-${entry.eta_seq ?? i}-${i}`,
            destination: (isTC ? entry.dest_tc : entry.dest_en)?.trim() || '',
            time: absTime,
            routeNo: entry.route,
            tti: isTC ? `${diffMins} 分鐘` : `${diffMins} min`,
            ttiMinutes: diffMins,
            status,
            isScheduled,
            remark,
        });
    }

    return {
        etas,
        route: options?.route ?? first?.route,
        destEn: first?.dest_en?.trim() || undefined,
        destTc: first?.dest_tc?.trim() || undefined,
    };
}

/** Fetches live Citybus ETAs for a route at a stop. */
export async function fetchCtbEta(
    stopId: string,
    route: string,
    bound?: 'O' | 'I',
    lang: 'EN' | 'TC' = 'EN'
): Promise<CtbEtaResult> {
    const url = `${API_ENDPOINTS.CTB}/eta/CTB/${encodeURIComponent(stopId)}/${encodeURIComponent(route)}`;
    const data = await fetchJsonWithTimeout<RawCtbEtaResponse>(url);
    return normalizeCtbEta(data, lang, { bound, route });
}

export function resetCtbCatalogCache(): void {
    routesPromise = null;
    cachedRoutes = null;
    stopsPromise = null;
    cachedStops = null;
    routeStopsPromise = null;
    cachedRouteStops = null;
    stopCache.clear();
}
