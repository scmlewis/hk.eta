import type { ETA } from '../types/eta';
import { fetchKmbEta } from './kmbApi';
import { fetchCtbEta, fetchCtbRouteStops, type CtbRoute, type CtbStop } from './ctbApi';
import type { KmbRoute } from './kmbCatalog';
import { haversineDistanceKm } from '../utils/geolocation';

/** Maximum distance (km) to consider a KMB stop and Citybus stop as the same physical stop. */
const JOINT_STOP_MATCH_KM = 0.15;

function normalizeTerminusCore(text: string): string {
    return text
        .toLowerCase()
        .replace(/\(.*?\)|（.*?）/g, ' ')
        .replace(/\b(bus terminus|public transport interchange|ferry pier|station|estate|court|garden|centre|center|road|street|b\/t|pti|bbi)\b/g, ' ')
        .replace(/總站|公共運輸交匯處|公共交通交匯處|碼頭|鐵路站|港鐵站|站|邨|苑|花園|中心/g, '')
        .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
        .trim();
}

function terminiOverlap(a1: string, a2: string, b1: string, b2: string): boolean {
    const aSet = [normalizeTerminusCore(a1), normalizeTerminusCore(a2)].filter((s) => s.length >= 2);
    const bSet = [normalizeTerminusCore(b1), normalizeTerminusCore(b2)].filter((s) => s.length >= 2);
    for (const a of aSet) {
        for (const b of bSet) {
            if (a === b || a.includes(b) || b.includes(a)) return true;
        }
    }
    return false;
}

/**
 * Returns the set of route numbers that are genuinely jointly operated by KMB and Citybus
 * (matching both route number AND overlapping origin/destination termini, so unrelated
 * Kowloon KMB routes like 1/2/10 don't falsely match HK Island Citybus routes 1/2/10).
 */
export function buildJointKmbCtbRouteSet(
    kmbRoutes?: KmbRoute[],
    ctbRoutes?: CtbRoute[]
): Set<string> {
    const joint = new Set<string>();
    if (!kmbRoutes?.length || !ctbRoutes?.length) return joint;

    const ctbByNo = new Map<string, CtbRoute[]>();
    for (const r of ctbRoutes) {
        const key = r.route.toUpperCase();
        const list = ctbByNo.get(key) ?? [];
        list.push(r);
        ctbByNo.set(key, list);
    }

    for (const k of kmbRoutes) {
        const key = k.route.toUpperCase();
        if (joint.has(key)) continue;
        const ctbList = ctbByNo.get(key);
        if (!ctbList) continue;
        for (const c of ctbList) {
            if (
                terminiOverlap(k.origTc, k.destTc, c.origTc, c.destTc) ||
                terminiOverlap(k.origEn, k.destEn, c.origEn, c.destEn)
            ) {
                joint.add(key);
                break;
            }
        }
    }

    return joint;
}

const ctbStopsMemo = new Map<string, Promise<CtbStop[]>>();

function getCachedCtbRouteStops(route: string, bound: 'O' | 'I'): Promise<CtbStop[]> {
    const key = `${route.toUpperCase()}_${bound}`;
    let p = ctbStopsMemo.get(key);
    if (!p) {
        p = fetchCtbRouteStops(route, bound).catch((err) => {
            ctbStopsMemo.delete(key);
            throw err;
        });
        ctbStopsMemo.set(key, p);
    }
    return p;
}

/** Finds the closest Citybus stop to a given coordinate within JOINT_STOP_MATCH_KM. */
export function matchNearestStopByCoord<T extends { lat?: number; lng?: number }>(
    targetLat: number | undefined,
    targetLng: number | undefined,
    candidates: T[],
    maxKm = JOINT_STOP_MATCH_KM
): T | null {
    if (typeof targetLat !== 'number' || typeof targetLng !== 'number') return null;
    if (!Number.isFinite(targetLat) || !Number.isFinite(targetLng)) return null;

    let best: T | null = null;
    let bestDist = maxKm;
    for (const c of candidates) {
        if (typeof c.lat !== 'number' || typeof c.lng !== 'number') continue;
        const dist = haversineDistanceKm(targetLat, targetLng, c.lat, c.lng);
        if (dist <= bestDist) {
            bestDist = dist;
            best = c;
        }
    }
    return best;
}

/** Pure merger that combines KMB and Citybus ETA lists in chronological order. */
export function mergeChronologicalEtas(kmbEtas: ETA[], ctbEtas: ETA[]): ETA[] {
    const taggedKmb = kmbEtas.map((e) => ({ ...e, operator: 'KMB' as const }));
    const taggedCtb = ctbEtas.map((e) => ({ ...e, operator: 'CTB' as const }));

    return [...taggedKmb, ...taggedCtb].sort((a, b) => {
        const aHasMin = typeof a.ttiMinutes === 'number';
        const bHasMin = typeof b.ttiMinutes === 'number';
        if (aHasMin && bHasMin) return (a.ttiMinutes as number) - (b.ttiMinutes as number);
        if (aHasMin) return -1;
        if (bHasMin) return 1;
        return 0;
    });
}

/**
 * Resolves the Citybus counterpart stop for a jointly operated KMB·CTB route by coordinate
 * (trying the requested bound first, then the opposite bound if KMB/CTB invert O/I) and fetches live CTB ETAs.
 */
export async function fetchCtbCounterpartEta(
    route: string,
    bound: 'O' | 'I',
    lat: number | undefined,
    lng: number | undefined,
    lang: 'EN' | 'TC'
): Promise<ETA[]> {
    try {
        const primaryStops = await getCachedCtbRouteStops(route, bound);
        const matchedPrimary = matchNearestStopByCoord(lat, lng, primaryStops);
        if (matchedPrimary) {
            const res = await fetchCtbEta(matchedPrimary.id, route, bound, lang);
            return res.etas;
        }
        const altBound: 'O' | 'I' = bound === 'O' ? 'I' : 'O';
        const altStops = await getCachedCtbRouteStops(route, altBound);
        const matchedAlt = matchNearestStopByCoord(lat, lng, altStops);
        if (matchedAlt) {
            const res = await fetchCtbEta(matchedAlt.id, route, altBound, lang);
            return res.etas;
        }
        return [];
    } catch {
        return [];
    }
}

/**
 * Fetches live ETAs from BOTH KMB and Citybus for a jointly operated route at a given stop,
 * returning a single chronologically sorted queue with operator badges.
 */
export async function fetchMergedJointEta(params: {
    primaryOperator: 'KMB' | 'CTB';
    stopId: string;
    route: string;
    bound: 'O' | 'I';
    serviceType?: string;
    lat?: number;
    lng?: number;
    lang: 'EN' | 'TC';
    kmbStopCandidates?: Array<{ id: string; lat?: number; lng?: number }>;
}): Promise<{ etas: ETA[]; isMerged: boolean }> {
    const {
        primaryOperator,
        stopId,
        route,
        bound,
        serviceType = '1',
        lat,
        lng,
        lang,
        kmbStopCandidates,
    } = params;

    if (primaryOperator === 'KMB') {
        const [kmbRes, ctbEtas] = await Promise.all([
            fetchKmbEta(stopId, route, serviceType, bound, lang).catch(() => ({ etas: [] as ETA[] })),
            fetchCtbCounterpartEta(route, bound, lat, lng, lang),
        ]);

        const merged = mergeChronologicalEtas(kmbRes.etas, ctbEtas);
        return { etas: merged, isMerged: ctbEtas.length > 0 };
    }

    // Primary operator is Citybus — try matching KMB stop if candidates provided
    const [ctbRes, kmbRes] = await Promise.all([
        fetchCtbEta(stopId, route, bound, lang).catch(() => ({ etas: [] as ETA[] })),
        (async () => {
            try {
                if (!kmbStopCandidates || kmbStopCandidates.length === 0) return { etas: [] as ETA[] };
                const matched = matchNearestStopByCoord(lat, lng, kmbStopCandidates);
                if (!matched) return { etas: [] as ETA[] };
                return await fetchKmbEta(matched.id, route, '1', bound, lang);
            } catch {
                return { etas: [] as ETA[] };
            }
        })(),
    ]);

    const merged = mergeChronologicalEtas(kmbRes.etas, ctbRes.etas);
    return { etas: merged, isMerged: kmbRes.etas.length > 0 };
}

export function resetJointStopCache(): void {
    ctbStopsMemo.clear();
}
