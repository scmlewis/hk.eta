import {
    loadKmbRoutes,
    loadKmbRouteStops,
    loadKmbStops,
    type KmbBound,
    type KmbRoute,
    type KmbStop,
} from './kmbCatalog';
import { loadCtbRoutes } from './ctbApi';
import { buildJointKmbCtbRouteSet } from './jointBusEta';
import { getMtrBusDirections } from './mtrBusRoute';
import { BUS_GROUPS } from '../constants/transportData';
import { haversineDistanceKm } from '../utils/geolocation';

export interface NearbyBusRouteItem {
    mode: 'KMB' | 'BUS';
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

/** Loads KMB & CTB catalogs on demand and returns unified nearby KMB + MTR Bus routes. */
export async function findNearbyBusRoutes(
    userLat: number,
    userLng: number
): Promise<NearbyBusRouteItem[]> {
    const [kmb, mtrBus] = await Promise.all([
        findNearbyKmbRoutes(userLat, userLng).catch(() => [] as NearbyBusRouteItem[]),
        Promise.resolve(findNearbyMtrBusRoutes(userLat, userLng)),
    ]);

    return [...kmb, ...mtrBus]
        .sort((a, b) => {
            const distDiff = Math.round(a.distanceKm * 20) - Math.round(b.distanceKm * 20);
            if (distDiff !== 0) return distDiff;
            return a.route.localeCompare(b.route, undefined, { numeric: true, sensitivity: 'base' });
        })
        .slice(0, 30);
}

export function resetNearbyBusIndex(): void {
    stopToRoutesIndex = null;
}
