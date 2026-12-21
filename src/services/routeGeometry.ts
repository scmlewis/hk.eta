import { haversineDistanceKm } from '../utils/geolocation';
import type { ActiveBusRoute } from '../store/useAppStore';

const CSDI_FB_ROUTE_URL =
    'https://portal.csdi.gov.hk/server/rest/services/common/td_rcd_1638844988873_41214/FeatureServer/0/query';
const CSDI_GMB_ROUTE_URL =
    'https://portal.csdi.gov.hk/server/rest/services/common/td_rcd_1697082463580_57453/FeatureServer/0/query';
const OSRM_ROUTE_URL = 'https://router.project-osrm.org/route/v1/driving';

const FETCH_TIMEOUT_MS = 6000;

export type LatLngTuple = [number, number]; // [lat, lng] for Leaflet
export type RoutePolylineSegments = LatLngTuple[][];

export interface RouteStopCoord {
    lat: number;
    lng: number;
}

interface GeoJsonLineFeature {
    properties?: {
        ROUTE_ID?: number;
        ROUTE_SEQ?: number;
        COMPANY_CODE?: string;
        ROUTE_NAMEE?: string;
        ROUTE_NAME?: string;
        ST_STOP_NAMEE?: string;
        ED_STOP_NAMEE?: string;
    };
    geometry?: {
        type?: 'LineString' | 'MultiLineString' | string;
        coordinates?: unknown;
    } | null;
}

interface GeoJsonFeatureCollection {
    features?: GeoJsonLineFeature[];
}

/** Converts a GeoJSON LineString or MultiLineString ([lng, lat]) into Leaflet [lat, lng] segments. */
export function extractGeoJsonSegments(geometry: GeoJsonLineFeature['geometry']): RoutePolylineSegments {
    if (!geometry || !geometry.coordinates) return [];

    const toLatLng = (coord: unknown): LatLngTuple | null => {
        if (!Array.isArray(coord) || coord.length < 2) return null;
        const lng = Number(coord[0]);
        const lat = Number(coord[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        return [lat, lng];
    };

    if (geometry.type === 'LineString' && Array.isArray(geometry.coordinates)) {
        const pts = geometry.coordinates
            .map(toLatLng)
            .filter((p): p is LatLngTuple => p !== null);
        return pts.length >= 2 ? [pts] : [];
    }

    if (geometry.type === 'MultiLineString' && Array.isArray(geometry.coordinates)) {
        const segments: RoutePolylineSegments = [];
        for (const rawSeg of geometry.coordinates) {
            if (!Array.isArray(rawSeg)) continue;
            const pts = rawSeg
                .map(toLatLng)
                .filter((p): p is LatLngTuple => p !== null);
            if (pts.length >= 2) segments.push(pts);
        }
        return segments;
    }

    return [];
}

function getSegmentsEndpoints(segments: RoutePolylineSegments): { start: LatLngTuple; end: LatLngTuple } | null {
    if (segments.length === 0) return null;
    const firstSeg = segments[0];
    const lastSeg = segments[segments.length - 1];
    if (firstSeg.length === 0 || lastSeg.length === 0) return null;
    return { start: firstSeg[0], end: lastSeg[lastSeg.length - 1] };
}

function matchesCompanyCode(mode: ActiveBusRoute['mode'], companyCode?: string): boolean {
    if (!companyCode) return false;
    const cc = companyCode.toUpperCase();
    if (mode === 'KMB') return cc.includes('KMB') || cc.includes('LWB');
    if (mode === 'CTB') return cc.includes('CTB') || cc.includes('NWFB');
    if (mode === 'NLB') return cc.includes('NLB');
    return false;
}

/**
 * Pure selector that picks the best matching CSDI GeoJSON feature for a given route
 * direction using operator match + physical start/end stop proximity.
 */
export function selectBestRouteFeature(
    features: GeoJsonLineFeature[],
    options: {
        mode: ActiveBusRoute['mode'];
        stops: RouteStopCoord[];
        preferredSeq?: number;
    }
): RoutePolylineSegments | null {
    if (!features || features.length === 0) return null;

    const firstStop = options.stops[0];
    const lastStop = options.stops[options.stops.length - 1];

    let bestSegments: RoutePolylineSegments | null = null;
    let bestScore = Infinity;

    for (const feature of features) {
        const segments = extractGeoJsonSegments(feature.geometry);
        if (segments.length === 0) continue;

        let score = 0;

        // Strong penalty if operator clearly disagrees (e.g. KMB route 1 vs Citybus route 1)
        const cc = feature.properties?.COMPANY_CODE;
        if (cc && options.mode !== 'GMB' && options.mode !== 'BUS' && !matchesCompanyCode(options.mode, cc)) {
            score += 50;
        }

        // Geometric endpoint alignment (in km) — disambiguates Outbound vs Inbound & special variants
        const endpoints = getSegmentsEndpoints(segments);
        if (endpoints && firstStop && lastStop) {
            const startDist = haversineDistanceKm(firstStop.lat, firstStop.lng, endpoints.start[0], endpoints.start[1]);
            const endDist = haversineDistanceKm(lastStop.lat, lastStop.lng, endpoints.end[0], endpoints.end[1]);
            score += startDist + endDist;
        } else if (options.preferredSeq && feature.properties?.ROUTE_SEQ === options.preferredSeq) {
            score -= 1;
        }

        if (score < bestScore) {
            bestScore = score;
            bestSegments = segments;
        }
    }

    // Reject obvious mismatches (e.g. > 6 km combined endpoint error) so we never draw the wrong route
    if (firstStop && lastStop && bestScore > 6) {
        return null;
    }

    return bestSegments;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            mode: 'cors',
            credentials: 'omit',
        });
        clearTimeout(timer);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as T;
    } catch (err) {
        clearTimeout(timer);
        throw err;
    }
}

function sanitizeRouteCode(val: string): string | null {
    const normalized = val.trim().toUpperCase();
    return /^[A-Z0-9-]+$/.test(normalized) ? normalized : null;
}

async function fetchCsdiFranchisedBusGeometry(
    route: ActiveBusRoute,
    stops: RouteStopCoord[]
): Promise<RoutePolylineSegments | null> {
    const safeRoute = sanitizeRouteCode(route.route);
    if (!safeRoute) return null;
    const params = new URLSearchParams({
        where: `ROUTE_NAMEE='${safeRoute}'`,
        outFields: 'ROUTE_ID,ROUTE_SEQ,COMPANY_CODE,ROUTE_NAMEE,ST_STOP_NAMEE,ED_STOP_NAMEE',
        maxAllowableOffset: '0.00005',
        outSR: '4326',
        f: 'geojson',
    });

    const data = await fetchJsonWithTimeout<GeoJsonFeatureCollection>(`${CSDI_FB_ROUTE_URL}?${params.toString()}`);
    const features = Array.isArray(data?.features) ? data.features : [];
    const preferredSeq = route.bound === 'I' ? 2 : 1;
    return selectBestRouteFeature(features, { mode: route.mode, stops, preferredSeq });
}

async function fetchCsdiGmbGeometry(
    route: ActiveBusRoute,
    stops: RouteStopCoord[]
): Promise<RoutePolylineSegments | null> {
    let where: string;
    if (
        typeof route.gmbRouteId === 'number' &&
        Number.isInteger(route.gmbRouteId) &&
        typeof route.gmbRouteSeq === 'number' &&
        Number.isInteger(route.gmbRouteSeq)
    ) {
        where = `ROUTE_ID=${route.gmbRouteId} AND ROUTE_SEQ=${route.gmbRouteSeq}`;
    } else {
        const safeRoute = sanitizeRouteCode(route.route);
        if (!safeRoute) return null;
        where = `ROUTE_NAME='${safeRoute}'`;
    }

    const params = new URLSearchParams({
        where,
        outFields: 'ROUTE_ID,ROUTE_SEQ,ROUTE_NAME,ST_STOP_NAMEE,ED_STOP_NAMEE',
        maxAllowableOffset: '0.00005',
        outSR: '4326',
        f: 'geojson',
    });

    const data = await fetchJsonWithTimeout<GeoJsonFeatureCollection>(`${CSDI_GMB_ROUTE_URL}?${params.toString()}`);
    const features = Array.isArray(data?.features) ? data.features : [];
    return selectBestRouteFeature(features, {
        mode: 'GMB',
        stops,
        preferredSeq: route.gmbRouteSeq,
    });
}

async function fetchOsrmRoadGeometry(stops: RouteStopCoord[]): Promise<RoutePolylineSegments | null> {
    if (stops.length < 2) return null;
    // Cap waypoints to 25 (preserving first & last) so public OSRM URLs stay fast and compact
    let sampled = stops;
    if (stops.length > 25) {
        const step = (stops.length - 1) / 24;
        sampled = [];
        for (let i = 0; i < 24; i++) {
            sampled.push(stops[Math.round(i * step)]);
        }
        sampled.push(stops[stops.length - 1]);
    }
    const coordStr = sampled.map((s) => `${s.lng.toFixed(5)},${s.lat.toFixed(5)}`).join(';');
    const url = `${OSRM_ROUTE_URL}/${coordStr}?overview=simplified&geometries=geojson`;
    const data = await fetchJsonWithTimeout<{
        routes?: Array<{ geometry?: { type?: string; coordinates?: unknown } }>;
    }>(url, 4500);
    const geom = data?.routes?.[0]?.geometry;
    const segments = extractGeoJsonSegments(geom);
    return segments.length > 0 ? segments : null;
}

/**
 * Fetches real road-following route geometry for a bus or minibus route:
 * 1. KMB / LWB / Citybus / NLB -> Official HK Transport Dept CSDI FB_ROUTE_LINE
 * 2. Green Minibus (GMB)       -> Official HK Transport Dept CSDI GMB_ROUTE_LINE
 * 3. MTR Bus (or fallback)     -> OSRM road-snapped polyline
 * Returns null if unavailable (caller falls back to straight stop-to-stop line).
 */
export async function fetchRealRouteGeometry(
    route: ActiveBusRoute,
    stops: RouteStopCoord[]
): Promise<RoutePolylineSegments | null> {
    if (route.mode === 'KMB' || route.mode === 'CTB' || route.mode === 'NLB') {
        try {
            const official = await fetchCsdiFranchisedBusGeometry(route, stops);
            if (official) return official;
        } catch {
            // Fall through to OSRM fallback
        }
    }

    if (route.mode === 'GMB') {
        try {
            const official = await fetchCsdiGmbGeometry(route, stops);
            if (official) return official;
        } catch {
            // Fall through to OSRM fallback
        }
    }

    // MTR Bus (non-franchised) or fallback when a brand-new route isn't yet in CSDI
    try {
        return await fetchOsrmRoadGeometry(stops);
    } catch {
        return null;
    }
}
