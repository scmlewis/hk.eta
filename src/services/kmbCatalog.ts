/**
 * Lazy-loaded client catalog for KMB / Long Win Bus (LWB) static route & stop data.
 *
 * Files live under `public/data/kmb/` and are fetched on demand so the initial
 * JS bundle stays tiny. Promises are deduplicated and cached in memory.
 */

export type KmbBound = 'O' | 'I';

/** Compact tuple stored in routes.json: [route, bound, serviceType, origEn, origTc, destEn, destTc] */
export type RawKmbRouteTuple = [
    string,
    KmbBound,
    string,
    string,
    string,
    string,
    string,
];

/** Compact tuple stored in stops.json: [nameEn, nameTc, lat, lng] */
export type RawKmbStopTuple = [string, string, number, number];

export interface KmbRoute {
    route: string;
    bound: KmbBound;
    serviceType: string;
    origEn: string;
    origTc: string;
    destEn: string;
    destTc: string;
    key: string; // `${route}_${bound}_${serviceType}`
}

export interface KmbStop {
    id: string;
    nameEn: string;
    nameTc: string;
    lat: number;
    lng: number;
}

export interface KmbCatalogMeta {
    generatedAt: string;
    routeCount: number;
    stopCount: number;
    routeStopGroupCount: number;
    source: string;
}

let routesPromise: Promise<KmbRoute[]> | null = null;
let stopsPromise: Promise<Record<string, KmbStop>> | null = null;
let routeStopsPromise: Promise<Record<string, string[]>> | null = null;

let cachedRoutes: KmbRoute[] | null = null;
let cachedStops: Record<string, KmbStop> | null = null;
let cachedRouteStops: Record<string, string[]> | null = null;

function dataUrl(filename: string): string {
    const base = import.meta.env.BASE_URL || '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    return `${normalizedBase}data/kmb/${filename}`;
}

async function fetchCatalogJson<T>(filename: string): Promise<T> {
    const res = await fetch(dataUrl(filename));
    if (!res.ok) {
        throw new Error(`Failed to load KMB catalog (${filename}): HTTP ${res.status}`);
    }
    return (await res.json()) as T;
}

export function loadKmbRoutes(): Promise<KmbRoute[]> {
    if (cachedRoutes) return Promise.resolve(cachedRoutes);
    if (!routesPromise) {
        routesPromise = fetchCatalogJson<RawKmbRouteTuple[]>('routes.json')
            .then((tuples) => {
                const parsed: KmbRoute[] = tuples.map(
                    ([route, bound, serviceType, origEn, origTc, destEn, destTc]) => ({
                        route,
                        bound,
                        serviceType,
                        origEn,
                        origTc,
                        destEn,
                        destTc,
                        key: `${route}_${bound}_${serviceType}`,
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

export function loadKmbStops(): Promise<Record<string, KmbStop>> {
    if (cachedStops) return Promise.resolve(cachedStops);
    if (!stopsPromise) {
        stopsPromise = fetchCatalogJson<Record<string, RawKmbStopTuple>>('stops.json')
            .then((raw) => {
                const map: Record<string, KmbStop> = {};
                for (const [id, [nameEn, nameTc, lat, lng]] of Object.entries(raw)) {
                    map[id] = { id, nameEn, nameTc, lat, lng };
                }
                cachedStops = map;
                return map;
            })
            .catch((err) => {
                stopsPromise = null;
                throw err;
            });
    }
    return stopsPromise;
}

export function loadKmbRouteStops(): Promise<Record<string, string[]>> {
    if (cachedRouteStops) return Promise.resolve(cachedRouteStops);
    if (!routeStopsPromise) {
        routeStopsPromise = fetchCatalogJson<Record<string, string[]>>('route-stops.json')
            .then((raw) => {
                cachedRouteStops = raw;
                return raw;
            })
            .catch((err) => {
                routeStopsPromise = null;
                throw err;
            });
    }
    return routeStopsPromise;
}

/** Loads stops for a single KMB route-direction key (`${route}_${bound}_${serviceType}`). */
export async function getKmbStopsForRoute(routeKey: string): Promise<KmbStop[]> {
    const [routeStops, stopsMap] = await Promise.all([loadKmbRouteStops(), loadKmbStops()]);
    const stopIds = routeStops[routeKey] ?? [];
    const result: KmbStop[] = [];
    for (const id of stopIds) {
        const stop = stopsMap[id];
        if (stop) result.push(stop);
    }
    return result;
}

/** Synchronous accessor for already-loaded KMB stops (used by nearby search when available). */
export function getCachedKmbStops(): Record<string, KmbStop> | null {
    return cachedStops;
}

/** Test-only helper to clear in-memory caches between tests. */
export function resetKmbCatalogCache(): void {
    routesPromise = null;
    stopsPromise = null;
    routeStopsPromise = null;
    cachedRoutes = null;
    cachedStops = null;
    cachedRouteStops = null;
}
