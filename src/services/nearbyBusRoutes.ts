import {
    loadKmbRoutes,
    loadKmbRouteStops,
    loadKmbStops,
    type KmbBound,
    type KmbRoute,
    type KmbStop,
} from './kmbCatalog';
import {
    loadCtbRoutes,
    loadCtbStops,
    loadCtbRouteStops,
    type CtbRoute,
    type CtbStop,
} from './ctbApi';
import { buildJointKmbCtbRouteSet } from './jointBusEta';
import { getMtrBusDirections } from './mtrBusRoute';
import { BUS_GROUPS } from '../constants/transportData';
import { haversineDistanceKm } from '../utils/geolocation';

export interface NearbyBusRouteItem {
    mode: 'KMB' | 'CTB' | 'BUS';
    route: string;
    bound?: KmbBound;
    serviceType?: string;
    mtrBusDir?: string;
    isCircular?: boolean;
    origEn: string;
    origTc: string;
    destEn: string;
    destTc: string;
    stopId: string;
    stopNameEn: string;
    stopNameTc: string;
    lat: number;
    lng: number;
    distanceKm: number;
    isJointKmbCtb: boolean;
}

let stopToRoutesIndex: Map<string, KmbRoute[]> | null = null;
let ctbStopToRoutesIndex: Map<string, Array<{ route: CtbRoute; bound: KmbBound }>> | null = null;

/** Pure helper to build a reverse index from stopId → serving KmbRoute[]. */
export function buildStopToRoutesIndex(
    routes: KmbRoute[],
    routeStops: Record<string, string[]>
): Map<string, KmbRoute[]> {
    const routeByKey = new Map<string, KmbRoute>();
    for (const r of routes) {
        routeByKey.set(r.key, r);
    }

    const index = new Map<string, KmbRoute[]>();
    for (const [routeKey, stopIds] of Object.entries(routeStops)) {
        const routeObj = routeByKey.get(routeKey);
        if (!routeObj) continue;
        for (const stopId of stopIds) {
            let list = index.get(stopId);
            if (!list) {
                list = [];
                index.set(stopId, list);
            }
            list.push(routeObj);
        }
    }
    return index;
}

/** Pure helper that finds nearby deduplicated KMB routes sorted by closest stop. */
export function computeNearbyKmbRoutes(
    userLat: number,
    userLng: number,
    stopsMap: Record<string, KmbStop>,
    index: Map<string, KmbRoute[]>,
    jointSet: Set<string>,
    options?: { primaryRadiusKm?: number; fallbackRadiusKm?: number; maxRoutes?: number }
): NearbyBusRouteItem[] {
    const primaryRadius = options?.primaryRadiusKm ?? 0.5;
    const fallbackRadius = options?.fallbackRadiusKm ?? 1.5;
    const maxRoutes = options?.maxRoutes ?? 25;

    const findWithin = (radiusKm: number): Array<{ stop: KmbStop; distKm: number }> => {
        const latDelta = radiusKm / 111 + 0.005;
        const lngDelta = radiusKm / 100 + 0.005;
        const hits: Array<{ stop: KmbStop; distKm: number }> = [];
        for (const stop of Object.values(stopsMap)) {
            if (
                Math.abs(stop.lat - userLat) > latDelta ||
                Math.abs(stop.lng - userLng) > lngDelta
            ) {
                continue;
            }
            const distKm = haversineDistanceKm(userLat, userLng, stop.lat, stop.lng);
            if (distKm <= radiusKm) {
                hits.push({ stop, distKm });
            }
        }
        hits.sort((a, b) => a.distKm - b.distKm);
        return hits;
    };

    let nearbyStops = findWithin(primaryRadius);
    if (nearbyStops.length === 0) {
        nearbyStops = findWithin(fallbackRadius);
    }

    // Deduplicate by (route + bound), keeping the closest physical stop & preferring regular serviceType '1'
    const bestByRouteDir = new Map<string, NearbyBusRouteItem>();

    for (const { stop, distKm } of nearbyStops) {
        const serving = index.get(stop.id);
        if (!serving) continue;

        for (const r of serving) {
            const dirKey = `${r.route}_${r.bound}`;
            const existing = bestByRouteDir.get(dirKey);

            // Prefer regular serviceType '1' over special variants when at similar distance;
            // otherwise keep the first (closest) stop seen.
            if (existing) {
                const existingIsRegular = existing.serviceType === '1';
                const currentIsRegular = r.serviceType === '1';
                if (!existingIsRegular && currentIsRegular && distKm - existing.distanceKm <= 0.15) {
                    bestByRouteDir.set(dirKey, {
                        mode: 'KMB',
                        route: r.route,
                        bound: r.bound,
                        serviceType: r.serviceType,
                        origEn: r.origEn,
                        origTc: r.origTc,
                        destEn: r.destEn,
                        destTc: r.destTc,
                        stopId: stop.id,
                        stopNameEn: stop.nameEn,
                        stopNameTc: stop.nameTc,
                        lat: stop.lat,
                        lng: stop.lng,
                        distanceKm: distKm,
                        isJointKmbCtb: jointSet.has(r.route.toUpperCase()),
                    });
                }
                continue;
            }

            bestByRouteDir.set(dirKey, {
                mode: 'KMB',
                route: r.route,
                bound: r.bound,
                serviceType: r.serviceType,
                origEn: r.origEn,
                origTc: r.origTc,
                destEn: r.destEn,
                destTc: r.destTc,
                stopId: stop.id,
                stopNameEn: stop.nameEn,
                stopNameTc: stop.nameTc,
                lat: stop.lat,
                lng: stop.lng,
                distanceKm: distKm,
                isJointKmbCtb: jointSet.has(r.route.toUpperCase()),
            });
        }
    }

    return Array.from(bestByRouteDir.values())
        .sort((a, b) => {
            // Sort by distance bucket (50m) then natural route number for clean visual grouping
            const distDiff = Math.round(a.distanceKm * 20) - Math.round(b.distanceKm * 20);
            if (distDiff !== 0) return distDiff;
            return a.route.localeCompare(b.route, undefined, { numeric: true, sensitivity: 'base' });
        })
        .slice(0, maxRoutes);
}

/** Loads KMB & CTB catalogs on demand and returns nearby deduplicated bus routes. */
export async function findNearbyKmbRoutes(
    userLat: number,
    userLng: number
): Promise<NearbyBusRouteItem[]> {
    const [routes, stopsMap, routeStops, ctbRoutes] = await Promise.all([
        loadKmbRoutes(),
        loadKmbStops(),
        loadKmbRouteStops(),
        loadCtbRoutes().catch(() => []),
    ]);

    if (!stopToRoutesIndex) {
        stopToRoutesIndex = buildStopToRoutesIndex(routes, routeStops);
    }

    const jointSet = buildJointKmbCtbRouteSet(routes, ctbRoutes);
    return computeNearbyKmbRoutes(userLat, userLng, stopsMap, stopToRoutesIndex, jointSet);
}

/** Finds nearby deduplicated MTR Bus routes (keeping closest stop per route+direction). */
export function findNearbyMtrBusRoutes(
    userLat: number,
    userLng: number,
    options?: { primaryRadiusKm?: number; fallbackRadiusKm?: number }
): NearbyBusRouteItem[] {
    const primaryRadius = options?.primaryRadiusKm ?? 0.5;
    const fallbackRadius = options?.fallbackRadiusKm ?? 1.5;

    const scan = (radiusKm: number): NearbyBusRouteItem[] => {
        const items: NearbyBusRouteItem[] = [];
        for (const g of BUS_GROUPS) {
            const routeNo = typeof g.groupName === 'string' ? g.groupName : g.groupName.en;
            const dirs = getMtrBusDirections(routeNo, g.desc);
            for (const d of dirs) {
                let bestStop: { id: string; nameEn: string; nameTc: string; lat: number; lng: number; distKm: number } | null = null;
                for (const s of d.stops) {
                    if (typeof s.lat !== 'number' || typeof s.lng !== 'number') continue;
                    const distKm = haversineDistanceKm(userLat, userLng, s.lat, s.lng);
                    if (distKm <= radiusKm && (!bestStop || distKm < bestStop.distKm)) {
                        bestStop = { id: s.id, nameEn: s.nameEn, nameTc: s.nameTc, lat: s.lat, lng: s.lng, distKm };
                    }
                }
                if (bestStop) {
                    items.push({
                        mode: 'BUS',
                        route: routeNo,
                        mtrBusDir: d.dir,
                        isCircular: d.isCircular,
                        origEn: d.origEn,
                        origTc: d.origTc,
                        destEn: d.destEn,
                        destTc: d.destTc,
                        stopId: bestStop.id,
                        stopNameEn: bestStop.nameEn,
                        stopNameTc: bestStop.nameTc,
                        lat: bestStop.lat,
                        lng: bestStop.lng,
                        distanceKm: bestStop.distKm,
                        isJointKmbCtb: false,
                    });
                }
            }
        }
        return items;
    };

    const primary = scan(primaryRadius);
    return primary.length > 0 ? primary : scan(fallbackRadius);
}

/** Pure helper to build a reverse index from CTB stopId → serving { route, bound }[]. */
export function buildCtbStopToRoutesIndex(
    routes: CtbRoute[],
    routeStops: Record<string, string[]>
): Map<string, Array<{ route: CtbRoute; bound: KmbBound }>> {
    const routeByNo = new Map<string, CtbRoute>();
    for (const r of routes) {
        routeByNo.set(r.route, r);
    }

    const index = new Map<string, Array<{ route: CtbRoute; bound: KmbBound }>>();
    for (const [key, stopIds] of Object.entries(routeStops)) {
        const sepIdx = key.lastIndexOf('_');
        if (sepIdx <= 0) continue;
        const routeNo = key.slice(0, sepIdx);
        const bound = key.slice(sepIdx + 1) as KmbBound;
        if (bound !== 'O' && bound !== 'I') continue;
        const routeObj = routeByNo.get(routeNo);
        if (!routeObj) continue;

        for (const stopId of stopIds) {
            let list = index.get(stopId);
            if (!list) {
                list = [];
                index.set(stopId, list);
            }
            list.push({ route: routeObj, bound });
        }
    }
    return index;
}

/** Pure helper that finds nearby deduplicated Citybus routes, skipping joint KMB·CTB routes already covered by KMB. */
export function computeNearbyCtbRoutes(
    userLat: number,
    userLng: number,
    stopsMap: Record<string, CtbStop>,
    index: Map<string, Array<{ route: CtbRoute; bound: KmbBound }>>,
    excludeJointSet?: Set<string>,
    options?: { primaryRadiusKm?: number; fallbackRadiusKm?: number; maxRoutes?: number }
): NearbyBusRouteItem[] {
    const primaryRadius = options?.primaryRadiusKm ?? 0.5;
    const fallbackRadius = options?.fallbackRadiusKm ?? 1.5;
    const maxRoutes = options?.maxRoutes ?? 20;

    const findWithin = (radiusKm: number): Array<{ stop: CtbStop; lat: number; lng: number; distKm: number }> => {
        const latDelta = radiusKm / 111 + 0.005;
        const lngDelta = radiusKm / 100 + 0.005;
        const hits: Array<{ stop: CtbStop; lat: number; lng: number; distKm: number }> = [];
        for (const stop of Object.values(stopsMap)) {
            if (typeof stop.lat !== 'number' || typeof stop.lng !== 'number') continue;
            if (
                Math.abs(stop.lat - userLat) > latDelta ||
                Math.abs(stop.lng - userLng) > lngDelta
            ) {
                continue;
            }
            const distKm = haversineDistanceKm(userLat, userLng, stop.lat, stop.lng);
            if (distKm <= radiusKm) {
                hits.push({ stop, lat: stop.lat, lng: stop.lng, distKm });
            }
        }
        hits.sort((a, b) => a.distKm - b.distKm);
        return hits;
    };

    let nearbyStops = findWithin(primaryRadius);
    if (nearbyStops.length === 0) {
        nearbyStops = findWithin(fallbackRadius);
    }

    const bestByRouteDir = new Map<string, NearbyBusRouteItem>();

    for (const { stop, lat, lng, distKm } of nearbyStops) {
        const serving = index.get(stop.id);
        if (!serving) continue;

        for (const { route: r, bound } of serving) {
            if (excludeJointSet?.has(r.route.toUpperCase())) continue;
            const dirKey = `${r.route}_${bound}`;
            if (bestByRouteDir.has(dirKey)) continue;

            const isInbound = bound === 'I';
            bestByRouteDir.set(dirKey, {
                mode: 'CTB',
                route: r.route,
                bound,
                origEn: isInbound ? r.destEn : r.origEn,
                origTc: isInbound ? r.destTc : r.origTc,
                destEn: isInbound ? r.origEn : r.destEn,
                destTc: isInbound ? r.origTc : r.destTc,
                stopId: stop.id,
                stopNameEn: stop.nameEn,
                stopNameTc: stop.nameTc,
                lat,
                lng,
                distanceKm: distKm,
                isJointKmbCtb: false,
            });
        }
    }

    return Array.from(bestByRouteDir.values())
        .sort((a, b) => {
            const distDiff = Math.round(a.distanceKm * 20) - Math.round(b.distanceKm * 20);
            if (distDiff !== 0) return distDiff;
            return a.route.localeCompare(b.route, undefined, { numeric: true, sensitivity: 'base' });
        })
        .slice(0, maxRoutes);
}

export const MAX_ROUTE_REACH_KM = 1.5;

export interface NearestStopMatch<T> {
    stop: T;
    distKm: number;
    withinReach: boolean;
}

/**
 * Finds the closest stop with valid coordinates and checks whether it is within
 * reasonable walking reach (default 1.5 km) of the user's current location.
 */
export function findNearestReachableStop<T extends { lat?: number; lng?: number }>(
    userLat: number,
    userLng: number,
    stops: T[],
    maxReachKm: number = MAX_ROUTE_REACH_KM
): NearestStopMatch<T> | null {
    let best: T | null = null;
    let bestDist = Infinity;
    for (const s of stops) {
        if (typeof s.lat !== 'number' || typeof s.lng !== 'number') continue;
        const d = haversineDistanceKm(userLat, userLng, s.lat, s.lng);
        if (d < bestDist) {
            bestDist = d;
            best = s;
        }
    }
    if (!best || !Number.isFinite(bestDist)) return null;
    return {
        stop: best,
        distKm: bestDist,
        withinReach: bestDist <= maxReachKm,
    };
}

/** Loads KMB & CTB catalogs on demand and returns unified nearby KMB + Citybus + MTR Bus routes. */
export async function findNearbyBusRoutes(
    userLat: number,
    userLng: number,
    radiusKm?: number
): Promise<NearbyBusRouteItem[]> {
    const [kmbRoutes, kmbStops, kmbRouteStops, ctbRoutes, ctbStops, ctbRouteStops] = await Promise.all([
        loadKmbRoutes().catch(() => [] as KmbRoute[]),
        loadKmbStops().catch(() => ({} as Record<string, KmbStop>)),
        loadKmbRouteStops().catch(() => ({} as Record<string, string[]>)),
        loadCtbRoutes().catch(() => [] as CtbRoute[]),
        loadCtbStops().catch(() => ({} as Record<string, CtbStop>)),
        loadCtbRouteStops().catch(() => ({} as Record<string, string[]>)),
    ]);

    const jointSet = buildJointKmbCtbRouteSet(kmbRoutes, ctbRoutes);
    // Respect explicit user-selected radius strictly (no silent expansion to 1.5 km)
    const radiusOpts = radiusKm
        ? { primaryRadiusKm: radiusKm, fallbackRadiusKm: radiusKm }
        : undefined;

    let kmb: NearbyBusRouteItem[] = [];
    if (kmbRoutes.length > 0 && Object.keys(kmbStops).length > 0) {
        if (!stopToRoutesIndex) {
            stopToRoutesIndex = buildStopToRoutesIndex(kmbRoutes, kmbRouteStops);
        }
        kmb = computeNearbyKmbRoutes(userLat, userLng, kmbStops, stopToRoutesIndex, jointSet, radiusOpts);
    }

    let ctb: NearbyBusRouteItem[] = [];
    if (ctbRoutes.length > 0 && Object.keys(ctbStops).length > 0) {
        if (!ctbStopToRoutesIndex) {
            ctbStopToRoutesIndex = buildCtbStopToRoutesIndex(ctbRoutes, ctbRouteStops);
        }
        ctb = computeNearbyCtbRoutes(userLat, userLng, ctbStops, ctbStopToRoutesIndex, jointSet, radiusOpts);
    }

    const mtrBus = findNearbyMtrBusRoutes(userLat, userLng, radiusOpts);

    return [...kmb, ...ctb, ...mtrBus]
        .sort((a, b) => {
            const distDiff = Math.round(a.distanceKm * 20) - Math.round(b.distanceKm * 20);
            if (distDiff !== 0) return distDiff;
            return a.route.localeCompare(b.route, undefined, { numeric: true, sensitivity: 'base' });
        })
        .slice(0, 35);
}

export interface StopRouteEntry {
    mode: 'KMB' | 'CTB' | 'BUS';
    route: string;
    bound?: KmbBound;
    serviceType?: string;
    mtrBusDir?: string;
    isCircular?: boolean;
    origEn: string;
    origTc: string;
    destEn: string;
    destTc: string;
    stopId: string;
    isJointKmbCtb: boolean;
}

/** Returns all routes serving a specific physical stop ID for KMB, CTB, or MTR Bus. */
export async function findRoutesAtStop(
    mode: 'KMB' | 'CTB' | 'BUS',
    stopId: string,
    stopNameEn?: string
): Promise<StopRouteEntry[]> {
    if (mode === 'KMB') {
        const [routes, routeStops, ctbRoutes] = await Promise.all([
            loadKmbRoutes(),
            loadKmbRouteStops(),
            loadCtbRoutes().catch(() => [] as CtbRoute[]),
        ]);
        if (!stopToRoutesIndex) {
            stopToRoutesIndex = buildStopToRoutesIndex(routes, routeStops);
        }
        const jointSet = buildJointKmbCtbRouteSet(routes, ctbRoutes);
        const serving = stopToRoutesIndex.get(stopId) ?? [];
        const dedup = new Map<string, StopRouteEntry>();
        for (const r of serving) {
            // Skip alighting-only final terminus (when stopId is only the last stop of that direction)
            const seqIds = routeStops[r.key];
            if (seqIds && seqIds.length > 1 && seqIds[seqIds.length - 1] === stopId && seqIds[0] !== stopId) {
                continue;
            }
            const key = `${r.route}_${r.bound}`;
            const existing = dedup.get(key);
            if (existing && existing.serviceType === '1') continue;
            dedup.set(key, {
                mode: 'KMB',
                route: r.route,
                bound: r.bound,
                serviceType: r.serviceType,
                origEn: r.origEn,
                origTc: r.origTc,
                destEn: r.destEn,
                destTc: r.destTc,
                stopId,
                isJointKmbCtb: jointSet.has(r.route.toUpperCase()),
            });
        }
        return Array.from(dedup.values()).sort((a, b) =>
            a.route.localeCompare(b.route, undefined, { numeric: true, sensitivity: 'base' })
        );
    }

    if (mode === 'CTB') {
        const [routes, routeStops] = await Promise.all([
            loadCtbRoutes(),
            loadCtbRouteStops(),
        ]);
        if (!ctbStopToRoutesIndex) {
            ctbStopToRoutesIndex = buildCtbStopToRoutesIndex(routes, routeStops);
        }
        const serving = ctbStopToRoutesIndex.get(stopId) ?? [];
        const dedup = new Map<string, StopRouteEntry>();
        for (const { route: r, bound } of serving) {
            const seqIds = routeStops[`${r.route}_${bound}`];
            if (seqIds && seqIds.length > 1 && seqIds[seqIds.length - 1] === stopId && seqIds[0] !== stopId) {
                continue;
            }
            const key = `${r.route}_${bound}`;
            if (dedup.has(key)) continue;
            const isIn = bound === 'I';
            dedup.set(key, {
                mode: 'CTB',
                route: r.route,
                bound,
                origEn: isIn ? r.destEn : r.origEn,
                origTc: isIn ? r.destTc : r.origTc,
                destEn: isIn ? r.origEn : r.destEn,
                destTc: isIn ? r.origTc : r.destTc,
                stopId,
                isJointKmbCtb: false,
            });
        }
        return Array.from(dedup.values()).sort((a, b) =>
            a.route.localeCompare(b.route, undefined, { numeric: true, sensitivity: 'base' })
        );
    }

    // MTR Bus: match by exact stopId or same stopNameEn across routes
    const targetName = stopNameEn?.trim().toLowerCase();
    const entries: StopRouteEntry[] = [];
    for (const g of BUS_GROUPS) {
        const routeNo = typeof g.groupName === 'string' ? g.groupName : g.groupName.en;
        const dirs = getMtrBusDirections(routeNo, g.desc);
        for (const d of dirs) {
            const matchedStop = d.stops.find(
                (s) => s.id === stopId || (targetName && s.nameEn.trim().toLowerCase() === targetName)
            );
            if (matchedStop) {
                entries.push({
                    mode: 'BUS',
                    route: routeNo,
                    mtrBusDir: d.dir,
                    isCircular: d.isCircular,
                    origEn: d.origEn,
                    origTc: d.origTc,
                    destEn: d.destEn,
                    destTc: d.destTc,
                    stopId: matchedStop.id,
                    isJointKmbCtb: false,
                });
            }
        }
    }
    return entries.sort((a, b) =>
        a.route.localeCompare(b.route, undefined, { numeric: true, sensitivity: 'base' })
    );
}

export function resetNearbyBusIndex(): void {
    stopToRoutesIndex = null;
    ctbStopToRoutesIndex = null;
}
