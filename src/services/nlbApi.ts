import type { ETA } from '../types/eta';
import type { RawNlbEtaEntry, RawNlbEtaResponse } from '../types/api';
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

/** Parses an HKT timestamp like "2026-12-07 20:55:00" explicitly as UTC+8. */
function parseHKTTimestamp(ts?: string | null): Date | null {
    if (!ts) return null;
    const trimmed = String(ts).trim();
    const iso = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
    const withOffset = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : `${iso}+08:00`;
    const parsed = new Date(withOffset);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Compact tuple in public/data/nlb/routes.json: [routeId, routeNo, nameEn, nameTc, overnight, special] */
export type RawNlbRouteTuple = [string, string, string, string, 0 | 1, 0 | 1];

export interface NlbRoute {
    routeId: string;
    routeNo: string;
    nameEn: string;
    nameTc: string;
    overnight: boolean;
    special: boolean;
}

export interface NlbStop {
    stopId: string;
    nameEn: string;
    nameTc: string;
    lat?: number;
    lng?: number;
    fare?: string;
}

export interface NlbEtaResult {
    etas: ETA[];
    message?: string;
}

let routesPromise: Promise<NlbRoute[]> | null = null;
let cachedRoutes: NlbRoute[] | null = null;

function catalogUrl(filename: string): string {
    const base = import.meta.env.BASE_URL || '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    return `${normalizedBase}data/nlb/${filename}`;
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
            throw new Error(`NLB API responded with ${res.status}: ${text.slice(0, 100)}`);
        }
        return (await res.json()) as T;
    } catch (err) {
        clearTimeout(timer);
        throw err;
    }
}

/** Lazy-loads the synced NLB route catalog from public/data/nlb/routes.json. */
export function loadNlbRoutes(): Promise<NlbRoute[]> {
    if (cachedRoutes) return Promise.resolve(cachedRoutes);
    if (!routesPromise) {
        routesPromise = fetch(catalogUrl('routes.json'))
            .then(async (res) => {
                if (!res.ok) throw new Error(`Failed to load NLB catalog: HTTP ${res.status}`);
                const tuples = (await res.json()) as RawNlbRouteTuple[];
                const parsed: NlbRoute[] = tuples.map(
                    ([routeId, routeNo, nameEn, nameTc, overnight, special]) => ({
                        routeId,
                        routeNo,
                        nameEn,
                        nameTc,
                        overnight: overnight === 1,
                        special: special === 1,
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

/** Fetches ordered stops for an NLB routeId. */
export async function fetchNlbRouteStops(routeId: string): Promise<NlbStop[]> {
    const url = `${API_ENDPOINTS.NLB}/stop.php?action=list&routeId=${encodeURIComponent(routeId)}`;
    const payload = await fetchJsonWithTimeout<{
        stops?: Array<{
            stopId?: string;
            stopName_e?: string;
            stopName_c?: string;
            latitude?: string;
            longitude?: string;
            fare?: string;
        }>;
    }>(url);

    return (payload?.stops ?? [])
        .filter((s) => Boolean(s.stopId))
        .map((s) => ({
            stopId: String(s.stopId),
            nameEn: s.stopName_e?.trim() || String(s.stopId),
            nameTc: s.stopName_c?.trim() || s.stopName_e?.trim() || String(s.stopId),
            lat: s.latitude ? Number(s.latitude) : undefined,
            lng: s.longitude ? Number(s.longitude) : undefined,
            fare: s.fare,
        }));
}

/** Pure normalizer for NLB ETA payloads (`stop.php?action=estimatedArrivals`). */
export function normalizeNlbEta(
    payload: RawNlbEtaResponse,
    lang: 'EN' | 'TC' = 'EN',
    options?: { destination?: string; routeNo?: string; now?: Date }
): NlbEtaResult {
    const isTC = lang === 'TC';
    const entries = Array.isArray(payload?.estimatedArrivals) ? payload.estimatedArrivals : [];
    const fallbackNow = options?.now ?? new Date();

    const etas: ETA[] = [];
    for (let i = 0; i < entries.length; i++) {
        const entry: RawNlbEtaEntry = entries[i];
        const etaDate = parseHKTTimestamp(entry.estimatedArrivalTime);
        if (!etaDate) continue;

        const base = parseHKTTimestamp(entry.generateTime) ?? fallbackNow;
        const diffMs = etaDate.getTime() - base.getTime();
        const diffMins = Math.max(0, Math.round(diffMs / 60_000));
        const absTime = formatHKT(etaDate);
        const noGps = String(entry.noGPS ?? '0') === '1';
        const variant = entry.routeVariantName?.trim() || undefined;

        etas.push({
            id: `nlb-${options?.routeNo ?? 'r'}-${i}`,
            destination: options?.destination ?? '',
            time: absTime,
            routeNo: options?.routeNo,
            tti: isTC ? `${diffMins} 分鐘` : `${diffMins} min`,
            ttiMinutes: diffMins,
            status: diffMins <= 0 ? 'ARRIVING' : 'IN_SERVICE',
            isScheduled: noGps,
            remark: variant,
        });
    }

    const message = payload?.message && !/ok|success/i.test(payload.message)
        ? payload.message.trim()
        : undefined;

    return { etas, message };
}

/** Fetches live NLB ETAs for a routeId & stopId. */
export async function fetchNlbEta(
    routeId: string,
    stopId: string,
    lang: 'EN' | 'TC' = 'EN',
    options?: { destination?: string; routeNo?: string }
): Promise<NlbEtaResult> {
    const apiLang = lang === 'TC' ? 'zh' : 'en';
    const url = `${API_ENDPOINTS.NLB}/stop.php?action=estimatedArrivals&routeId=${encodeURIComponent(routeId)}&stopId=${encodeURIComponent(stopId)}&language=${apiLang}`;
    const data = await fetchJsonWithTimeout<RawNlbEtaResponse>(url);
    return normalizeNlbEta(data, lang, options);
}

export function resetNlbCatalogCache(): void {
    routesPromise = null;
    cachedRoutes = null;
}
