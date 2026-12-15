import type { ETA } from '../types/eta';
import type { RawGmbEtaItem, RawGmbEtaResponse } from '../types/api';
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

export type GmbRegion = 'HKI' | 'KLN' | 'NT';

/** Compact tuple in public/data/gmb/routes.json: [region, routeCode, origEn?, origTc?, destEn?, destTc?] */
export type RawGmbRouteTuple = [GmbRegion, string, string?, string?, string?, string?];

export interface GmbRouteIndexItem {
    region: GmbRegion;
    routeCode: string;
    key: string; // `${region}_${routeCode}`
    origEn?: string;
    origTc?: string;
    destEn?: string;
    destTc?: string;
}

export interface GmbDirection {
    routeSeq: number;
    origEn: string;
    origTc: string;
    destEn: string;
    destTc: string;
}

export interface GmbRouteVariant {
    routeId: number;
    region: GmbRegion;
    routeCode: string;
    descriptionEn: string;
    descriptionTc: string;
    directions: GmbDirection[];
}

export interface GmbStop {
    stopId: number;
    stopSeq: number;
    nameEn: string;
    nameTc: string;
}

export interface GmbEtaResult {
    etas: ETA[];
    enabled: boolean;
    message?: string;
}

let routesPromise: Promise<GmbRouteIndexItem[]> | null = null;
let cachedRoutes: GmbRouteIndexItem[] | null = null;

function catalogUrl(filename: string): string {
    const base = import.meta.env.BASE_URL || '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    return `${normalizedBase}data/gmb/${filename}`;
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
            throw new Error(`GMB API responded with ${res.status}: ${text.slice(0, 100)}`);
        }
        return (await res.json()) as T;
    } catch (err) {
        clearTimeout(timer);
        throw err;
    }
}

/** Lazy-loads the synced Green Minibus route index from public/data/gmb/routes.json. */
export function loadGmbRoutes(): Promise<GmbRouteIndexItem[]> {
    if (cachedRoutes) return Promise.resolve(cachedRoutes);
    if (!routesPromise) {
        routesPromise = fetch(catalogUrl('routes.json'))
            .then(async (res) => {
                if (!res.ok) throw new Error(`Failed to load GMB catalog: HTTP ${res.status}`);
                const tuples = (await res.json()) as RawGmbRouteTuple[];
                const parsed: GmbRouteIndexItem[] = tuples.map(
                    ([region, routeCode, origEn, origTc, destEn, destTc]) => ({
                        region,
                        routeCode,
                        key: `${region}_${routeCode}`,
                        origEn: origEn || undefined,
                        origTc: origTc || undefined,
                        destEn: destEn || undefined,
                        destTc: destTc || undefined,
                    })
                );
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

/** Fetches route variants & directions for a given region + routeCode (e.g. HKI / 1). */
export async function fetchGmbRouteVariants(
    region: GmbRegion,
    routeCode: string
): Promise<GmbRouteVariant[]> {
    const url = `${API_ENDPOINTS.GMB}/route/${encodeURIComponent(region)}/${encodeURIComponent(routeCode)}`;
    const payload = await fetchJsonWithTimeout<{
        data?: Array<{
            route_id?: number;
            description_en?: string;
            description_tc?: string;
            directions?: Array<{
                route_seq?: number;
                orig_en?: string;
                orig_tc?: string;
                dest_en?: string;
                dest_tc?: string;
            }>;
        }>;
    }>(url);

    return (payload?.data ?? [])
        .filter((v) => typeof v.route_id === 'number')
        .map((v) => ({
            routeId: v.route_id!,
            region,
            routeCode,
            descriptionEn: v.description_en?.trim() || '',
            descriptionTc: v.description_tc?.trim() || '',
            directions: (v.directions ?? []).map((d) => ({
                routeSeq: Number(d.route_seq) || 1,
                origEn: d.orig_en?.trim() || '',
                origTc: d.orig_tc?.trim() || '',
                destEn: d.dest_en?.trim() || '',
                destTc: d.dest_tc?.trim() || '',
            })),
        }));
}

/** Fetches ordered stops for a GMB route_id and direction route_seq. */
export async function fetchGmbRouteStops(
    routeId: number,
    routeSeq: number
): Promise<GmbStop[]> {
    const url = `${API_ENDPOINTS.GMB}/route-stop/${routeId}/${routeSeq}`;
    const payload = await fetchJsonWithTimeout<{
        data?: {
            route_stops?: Array<{
                stop_seq?: number;
                stop_id?: number;
                name_en?: string;
                name_tc?: string;
            }>;
        };
    }>(url);

    return (payload?.data?.route_stops ?? [])
        .filter((s) => typeof s.stop_id === 'number' && typeof s.stop_seq === 'number')
        .sort((a, b) => (a.stop_seq ?? 0) - (b.stop_seq ?? 0))
        .map((s) => ({
            stopId: s.stop_id!,
            stopSeq: s.stop_seq!,
            nameEn: s.name_en?.trim() || `Stop ${s.stop_seq}`,
            nameTc: s.name_tc?.trim() || s.name_en?.trim() || `第 ${s.stop_seq} 站`,
        }));
}

const gmbStopCoordCache = new Map<string, { lat: number; lng: number }>();

/**
 * Lazily resolves WGS84 coordinates for a list of GMB stop IDs (cached in memory).
 * Called on demand only when the user opens the interactive route map on a GMB route.
 */
export async function fetchGmbStopCoords(
    stopIds: string[]
): Promise<Record<string, { lat: number; lng: number }>> {
    const result: Record<string, { lat: number; lng: number }> = {};
    const missing: string[] = [];

    for (const id of stopIds) {
        const cached = gmbStopCoordCache.get(id);
        if (cached) {
            result[id] = cached;
        } else if (!missing.includes(id)) {
            missing.push(id);
        }
    }

    const BATCH = 10;
    for (let i = 0; i < missing.length; i += BATCH) {
        const slice = missing.slice(i, i + BATCH);
        await Promise.all(
            slice.map(async (id) => {
                try {
                    const url = `${API_ENDPOINTS.GMB}/stop/${encodeURIComponent(id)}`;
                    const payload = await fetchJsonWithTimeout<{
                        data?: {
                            coordinates?: {
                                wgs84?: { latitude?: number; longitude?: number };
                            };
                        };
                    }>(url);
                    const lat = Number(payload?.data?.coordinates?.wgs84?.latitude);
                    const lng = Number(payload?.data?.coordinates?.wgs84?.longitude);
                    if (Number.isFinite(lat) && Number.isFinite(lng)) {
                        const coord = { lat, lng };
                        gmbStopCoordCache.set(id, coord);
                        result[id] = coord;
                    }
                } catch {
                    // ignore individual stop coordinate fetch errors
                }
            })
        );
    }

    return result;
}

/** Pure normalizer for GMB ETA payloads (`/eta/route-stop/{routeId}/{routeSeq}/{stopSeq}`). */
export function normalizeGmbEta(
    payload: RawGmbEtaResponse,
    lang: 'EN' | 'TC' = 'EN',
    options?: { destination?: string; routeCode?: string }
): GmbEtaResult {
    const isTC = lang === 'TC';
    const data = payload?.data;
    if (!data) return { etas: [], enabled: false };

    if (data.enabled === false) {
        const msg = (isTC ? data.description_tc : data.description_en)?.trim() || undefined;
        return { etas: [], enabled: false, message: msg };
    }

    const items = Array.isArray(data.eta) ? data.eta : [];
    const etas: ETA[] = items.map((item: RawGmbEtaItem, idx: number) => {
        const diffMins = Math.max(0, Number(item.diff ?? 0));
        const ts = parseTimestamp(item.timestamp);
        const absTime = ts ? formatHKT(ts) : '';
        const remark = (isTC ? item.remarks_tc : item.remarks_en)?.trim() || undefined;
        const status: ETA['status'] = diffMins <= 0 ? 'ARRIVING' : 'IN_SERVICE';

        return {
            id: `gmb-${data.stop_id ?? 's'}-${item.eta_seq ?? idx}-${idx}`,
            destination: options?.destination ?? '',
            time: absTime,
            routeNo: options?.routeCode,
            tti: isTC ? `${diffMins} 分鐘` : `${diffMins} min`,
            ttiMinutes: diffMins,
            status,
            isScheduled: Boolean(remark && /scheduled|原定班次/i.test(remark)),
            remark,
        };
    });

    return { etas, enabled: true };
}

/** Fetches live GMB ETAs for a specific route_id, route_seq, and stop_seq. */
export async function fetchGmbEta(
    routeId: number,
    routeSeq: number,
    stopSeq: number,
    lang: 'EN' | 'TC' = 'EN',
    options?: { destination?: string; routeCode?: string }
): Promise<GmbEtaResult> {
    const url = `${API_ENDPOINTS.GMB}/eta/route-stop/${routeId}/${routeSeq}/${stopSeq}`;
    const data = await fetchJsonWithTimeout<RawGmbEtaResponse>(url);
    return normalizeGmbEta(data, lang, options);
}

export function resetGmbCatalogCache(): void {
    routesPromise = null;
    cachedRoutes = null;
    gmbStopCoordCache.clear();
}
