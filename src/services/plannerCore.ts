import { MTR_STATIONS } from '../constants/mtrData';
import { MTR_STATION_COORDS } from '../constants/stationCoords';
import { haversineDistanceKm } from '../utils/geolocation';
import { formatEnglishTransitName } from '../utils/text';
import { buildJointKmbCtbRouteSet } from './jointBusEta';
import { lookupBusFare, resolveStopFare, type BusFaresCatalog, type MatrixFaresCatalog } from './fares';
import { findMtrJourney, type MtrJourneyLeg } from './plannerMtr';
import { PLANNER_CONFIG } from './plannerConfig';
import type { KmbBound, KmbRoute, KmbStop } from './kmbCatalog';
import type { CtbRoute, CtbStop } from './ctbApi';
import type { PlannerPlace } from './plannerPlaces';

export type PlannerSortMode = 'fastest' | 'cheapest' | 'least-walking';

export type LiveEtaState =
    | { status: 'loading' }
    | { status: 'live'; nextMinutes: number; nextLabelEn: string; nextLabelTc: string; secondMinutes?: number; fetchedAt?: number }
    | { status: 'no-departures' }
    | { status: 'unavailable' };

export interface WalkEstimate {
    /** Raw haversine straight-line distance in km. */
    straightKm: number;
    /** Estimated footpath distance in meters (haversine * WALK_ROUTE_FACTOR). */
    estimatedMeters: number;
    /** Lower bound walking minutes (brisk pace). */
    minMinutes: number;
    /** Upper bound walking minutes (unhurried / crossings / slopes). */
    maxMinutes: number;
    /** Rounded midpoint minutes for compact leg summary. */
    displayMinutes: number;
    /** Always true: derived from haversine estimate, not street-routing graph. */
    isEstimate: true;
}

export interface PlannerOption {
    id: string;
    kind: 'bus' | 'mtr' | 'walk';
    /** Operator tag: KMB, CTB, MTR, or WALK. */
    operator: 'KMB' | 'CTB' | 'MTR' | 'WALK';
    /** True when KMB + Citybus jointly operate this route (deduplicated into one card). */
    isJointKmbCtb?: boolean;
    /** Route code for bus (e.g. '606'), or primary line code for MTR (e.g. 'ISL'). */
    routeCode?: string;
    bound?: KmbBound;
    serviceType?: string;
    /** Direction destination matching existing BusRouteView / MTR labels. */
    directionDestEn?: string;
    directionDestTc?: string;
    origEn?: string;
    origTc?: string;
    /** Exact boarding stop/station info (for cross-checking & tap-through). */
    boardStopId?: string;
    boardStopSeq?: number;
    boardStopNameEn?: string;
    boardStopNameTc?: string;
    boardLat?: number;
    boardLng?: number;
    /** Exact alighting stop/station info. */
    alightStopId?: string;
    alightStopSeq?: number;
    alightStopNameEn?: string;
    alightStopNameTc?: string;
    /** Stops travelled in-vehicle. */
    stopsCount: number;
    /** MTR legs when kind === 'mtr'. */
    mtrLegs?: MtrJourneyLeg[];
    interchangeCodes?: string[];
    /** Walking legs (walkToBoard is the entire trip when kind === 'walk'). */
    walkToBoard: WalkEstimate;
    walkFromAlight?: WalkEstimate;
    totalWalkMeters: number;
    totalWalkMinLow: number;
    totalWalkMinHigh: number;
    /** In-vehicle estimated ride duration range (0 for direct walk). */
    rideMinLow: number;
    rideMinHigh: number;
    /** Adult Octopus fare in HKD (0 for walk, undefined if missing from catalog). */
    fareHkd?: number;
    /** Live ETA status at the boarding stop/station. */
    liveEta: LiveEtaState;
    /** Honest total door-to-door time RANGE in minutes [min, max]. */
    totalMinLow: number;
    totalMinHigh: number;
    /** Perceived-minutes ranking score using PLANNER_CONFIG weights. */
    perceivedScore: number;
    /** True when route is a non-regular special variant (e.g. KMB serviceType !== '1' or peak *P/*S). */
    isSpecialVariant?: boolean;
    /** True when route is an overnight N* / NA* service. */
    isNightRoute?: boolean;
    /** True when static planning occurred outside night service hours (06:00–22:59 HKT). */
    plannedDuringDaytime?: boolean;
}

/** Returns the current hour (0–23) in Hong Kong Time (UTC+8). */
export function getHongKongHour(now: Date = new Date()): number {
    return (now.getUTCHours() + 8) % 24;
}

/** Returns true when `now` falls within HKT overnight service hours (23:00–05:59). */
export function isHongKongNightHours(now: Date = new Date()): boolean {
    const hour = getHongKongHour(now);
    return hour >= PLANNER_CONFIG.NIGHT_SERVICE_START_HOUR || hour < PLANNER_CONFIG.NIGHT_SERVICE_END_HOUR;
}

/** True for Hong Kong overnight bus route codes (e.g. N21, N21A, N121, NA20). */
export function isNightRouteCode(routeCode?: string): boolean {
    if (!routeCode) return false;
    return /^N(?:A)?\d/i.test(routeCode.trim());
}

/** True for Hong Kong franchised Airport Express bus routes (2-digit A10–A47X, NA10–NA52). */
export function isAirportRouteCode(routeCode?: string): boolean {
    if (!routeCode) return false;
    return /^(?:A|NA)\d{2}/i.test(routeCode.trim());
}

/** True for likely peak-only 2–3 digit *P / *S bus route suffixes (e.g. 234P, 271P, 261S). */
export function isPeakSuffixRouteCode(routeCode?: string): boolean {
    if (!routeCode) return false;
    return /^\d{2,3}[PS]$/i.test(routeCode.trim());
}

/** True when a place is Hong Kong International Airport / SkyCity / HZMB HK Port related. */
export function isAirportRelatedPlace(place: PlannerPlace): boolean {
    if (place.mtrCode === 'AIR' || place.mtrCode === 'AWE') return true;
    const text = `${place.nameEn} ${place.nameTc}`;
    if (/airport|hzmb|skycity|asiaworld|機場|港珠澳|博覽館/i.test(text)) return true;
    const distToAirportKm = haversineDistanceKm(
        place.lat,
        place.lng,
        PLANNER_CONFIG.AIRPORT_COORD_LAT,
        PLANNER_CONFIG.AIRPORT_COORD_LNG
    );
    return distToAirportKm <= PLANNER_CONFIG.AIRPORT_ENDPOINT_RADIUS_KM;
}

export interface PlannerCatalogData {
    kmbRoutes: KmbRoute[];
    kmbStops: Record<string, KmbStop>;
    kmbRouteStops: Record<string, string[]>;
    ctbRoutes: CtbRoute[];
    ctbStops: Record<string, CtbStop>;
    ctbRouteStops: Record<string, string[]>;
    busFares?: BusFaresCatalog | null;
    mtrFares?: MatrixFaresCatalog | null;
}

export type PlannerStatus = 'ok' | 'same-place' | 'no-options';

export interface PlannerResult {
    status: PlannerStatus;
    directDistanceKm: number;
    options: PlannerOption[];
    hasNearbyOriginStops: boolean;
    hasNearbyDestStops: boolean;
}

/**
 * Pure helper converting haversine straight-line distance into an honest HK walking estimate range.
 */
export function estimateWalkLeg(straightKm: number): WalkEstimate {
    const safeKm = Math.max(0, straightKm);
    const estKm = safeKm * PLANNER_CONFIG.WALK_ROUTE_FACTOR;
    const estimatedMeters = Math.round(estKm * 1000);
    if (estimatedMeters < 25) {
        return {
            straightKm: safeKm,
            estimatedMeters: 0,
            minMinutes: 0,
            maxMinutes: 1,
            displayMinutes: 0,
            isEstimate: true,
        };
    }
    const minMinutes = Math.max(1, Math.round((estKm / PLANNER_CONFIG.WALK_SPEED_KMH_FAST) * 60));
    const maxMinutes = Math.max(minMinutes + 1, Math.ceil((estKm / PLANNER_CONFIG.WALK_SPEED_KMH_SLOW) * 60));
    const displayMinutes = Math.max(1, Math.round((estKm / PLANNER_CONFIG.WALK_DISPLAY_SPEED_KMH) * 60));
    return {
        straightKm: safeKm,
        estimatedMeters,
        minMinutes,
        maxMinutes,
        displayMinutes,
        isEstimate: true,
    };
}

interface CandidateStop {
    id: string;
    nameEn: string;
    nameTc: string;
    lat: number;
    lng: number;
    distKm: number;
}

/**
 * Finds candidate bus stops around a point within primaryRadiusKm (or fallbackRadiusKm if none),
 * sorted closest-first and capped at maxStops.
 */
export function findCandidateBusStops(
    lat: number,
    lng: number,
    stopsMap: Record<string, { id: string; nameEn: string; nameTc: string; lat?: number; lng?: number }>,
    primaryRadiusKm: number = PLANNER_CONFIG.BUS_CANDIDATE_RADIUS_KM,
    fallbackRadiusKm: number = PLANNER_CONFIG.BUS_FALLBACK_RADIUS_KM,
    maxStops: number = PLANNER_CONFIG.MAX_CANDIDATE_BUS_STOPS
): CandidateStop[] {
    const scan = (radiusKm: number): CandidateStop[] => {
        const latDelta = radiusKm / 111 + 0.004;
        const lngDelta = radiusKm / 100 + 0.004;
        const hits: CandidateStop[] = [];
        for (const s of Object.values(stopsMap)) {
            if (typeof s.lat !== 'number' || typeof s.lng !== 'number') continue;
            if (Math.abs(s.lat - lat) > latDelta || Math.abs(s.lng - lng) > lngDelta) continue;
            const d = haversineDistanceKm(lat, lng, s.lat, s.lng);
            if (d <= radiusKm) {
                hits.push({
                    id: s.id,
                    nameEn: s.nameEn,
                    nameTc: s.nameTc,
                    lat: s.lat,
                    lng: s.lng,
                    distKm: d,
                });
            }
        }
        hits.sort((a, b) => a.distKm - b.distKm);
        return hits.slice(0, maxStops);
    };

    const primary = scan(primaryRadiusKm);
    if (primary.length > 0 || fallbackRadiusKm <= primaryRadiusKm) return primary;
    return scan(fallbackRadiusKm);
}

export interface CandidateMtrStation {
    code: string;
    nameEn: string;
    nameTc: string;
    lat: number;
    lng: number;
    distKm: number;
}

/** Finds nearest MTR stations within maxRadiusKm of a point. */
export function findCandidateMtrStations(
    lat: number,
    lng: number,
    maxRadiusKm: number = PLANNER_CONFIG.MTR_CANDIDATE_RADIUS_KM,
    maxStations: number = PLANNER_CONFIG.MAX_CANDIDATE_MTR_STATIONS
): CandidateMtrStation[] {
    const hits: CandidateMtrStation[] = [];
    for (const [code, coord] of Object.entries(MTR_STATION_COORDS)) {
        const names = MTR_STATIONS[code];
        if (!names) continue;
        const distKm = haversineDistanceKm(lat, lng, coord.lat, coord.lng);
        if (distKm <= maxRadiusKm) {
            hits.push({
                code,
                nameEn: names.en,
                nameTc: names.tc,
                lat: coord.lat,
                lng: coord.lng,
                distKm,
            });
        }
    }
    hits.sort((a, b) => a.distKm - b.distKm);
    return hits.slice(0, maxStations);
}

/** Computes cumulative stop-to-stop distance along a bus route slice [boardIdx..alightIdx]. */
function computeRouteSliceDistanceKm(
    stopIds: string[],
    boardIdx: number,
    alightIdx: number,
    stopsMap: Record<string, { lat?: number; lng?: number }>
): number {
    let totalKm = 0;
    let prevLat: number | undefined;
    let prevLng: number | undefined;

    for (let i = boardIdx; i <= alightIdx; i++) {
        const st = stopsMap[stopIds[i]];
        if (!st || typeof st.lat !== 'number' || typeof st.lng !== 'number') continue;
        if (prevLat !== undefined && prevLng !== undefined) {
            totalKm += haversineDistanceKm(prevLat, prevLng, st.lat, st.lng);
        }
        prevLat = st.lat;
        prevLng = st.lng;
    }
    return totalKm;
}

function estimateBusRideRange(routeSliceKm: number, stopsCount: number): { low: number; high: number } {
    const effectiveKm = routeSliceKm * 1.12; // road curvature between stop pins
    const low = Math.max(
        2,
        Math.round((effectiveKm / PLANNER_CONFIG.BUS_SPEED_KMH_FAST) * 60 + stopsCount * PLANNER_CONFIG.BUS_DWELL_MIN_FAST)
    );
    const high = Math.max(
        low + 3,
        Math.ceil((effectiveKm / PLANNER_CONFIG.BUS_SPEED_KMH_SLOW) * 60 + stopsCount * PLANNER_CONFIG.BUS_DWELL_MIN_SLOW)
    );
    return { low, high };
}

/**
 * Computes total door-to-door time range and perceived-minutes ranking score
 * using PLANNER_CONFIG weights.
 */
export function computeTotalsAndScore(option: Omit<PlannerOption, 'totalMinLow' | 'totalMinHigh' | 'perceivedScore'>): {
    totalMinLow: number;
    totalMinHigh: number;
    perceivedScore: number;
} {
    if (option.kind === 'walk') {
        const low = option.walkToBoard.minMinutes;
        const high = option.walkToBoard.maxMinutes;
        const midWalk = (low + high) / 2;
        return {
            totalMinLow: low,
            totalMinHigh: high,
            perceivedScore: midWalk * PLANNER_CONFIG.WEIGHT_DIRECT_WALK,
        };
    }

    const walkLow = option.totalWalkMinLow;
    const walkHigh = option.totalWalkMinHigh;
    const rideLow = option.rideMinLow;
    const rideHigh = option.rideMinHigh;

    let waitLow: number;
    let waitHigh: number;
    let extraPenalty = 0;

    if (option.liveEta.status === 'live') {
        // If user takes walkToBoard to reach the stop, and next bus is sooner than walk,
        // use the second bus if available, else keep wait honest around walk arrival.
        const nextMin = option.liveEta.nextMinutes;
        const walkMid = option.walkToBoard.displayMinutes;
        if (nextMin >= walkMid) {
            const waitAtStop = Math.max(0, nextMin - walkMid);
            waitLow = Math.max(0, waitAtStop - 1);
            waitHigh = waitAtStop + 2;
        } else if (option.liveEta.secondMinutes !== undefined && option.liveEta.secondMinutes >= walkMid) {
            const waitAtStop = Math.max(0, option.liveEta.secondMinutes - walkMid);
            waitLow = Math.max(0, waitAtStop - 1);
            waitHigh = waitAtStop + 2;
        } else {
            // Very tight connection: show modest buffer rather than 0
            waitLow = 1;
            waitHigh = option.kind === 'mtr' ? PLANNER_CONFIG.MTR_WAIT_MIN_SLOW : 6;
        }
    } else if (option.liveEta.status === 'no-departures') {
        waitLow = PLANNER_CONFIG.BUS_FALLBACK_WAIT_MIN_LOW;
        waitHigh = PLANNER_CONFIG.BUS_FALLBACK_WAIT_MIN_HIGH;
        extraPenalty = PLANNER_CONFIG.WEIGHT_NO_LIVE_ETA_PENALTY_MIN;
    } else {
        // 'loading' or 'unavailable' (offline/API error): honest timetable-less range without extra off-hours penalty
        waitLow = option.kind === 'mtr' ? PLANNER_CONFIG.MTR_WAIT_MIN_FAST : PLANNER_CONFIG.BUS_FALLBACK_WAIT_MIN_LOW;
        waitHigh = option.kind === 'mtr' ? PLANNER_CONFIG.MTR_WAIT_MIN_SLOW : PLANNER_CONFIG.BUS_FALLBACK_WAIT_MIN_HIGH;
    }

    const totalMinLow = Math.max(1, Math.round(walkLow + waitLow + rideLow));
    const totalMinHigh = Math.max(totalMinLow + 2, Math.round(walkHigh + waitHigh + rideHigh));

    const midWalk = (walkLow + walkHigh) / 2;
    const midWait = (waitLow + waitHigh) / 2;
    const midRide = (rideLow + rideHigh) / 2;
    const interchangePenalty = (option.interchangeCodes?.length ?? 0) * PLANNER_CONFIG.WEIGHT_INTERCHANGE_MIN;
    const isConfirmedLive = option.liveEta.status === 'live';
    const nightDaytimePenalty =
        option.isNightRoute && option.plannedDuringDaytime && !isConfirmedLive
            ? PLANNER_CONFIG.NIGHT_ROUTE_DAYTIME_PENALTY_MIN
            : 0;
    const specialPenalty =
        option.isSpecialVariant && !isConfirmedLive
            ? PLANNER_CONFIG.SPECIAL_VARIANT_STATIC_PENALTY_MIN
            : 0;

    const perceivedScore =
        midWalk * PLANNER_CONFIG.WEIGHT_WALKING +
        midWait * PLANNER_CONFIG.WEIGHT_WAITING +
        midRide * PLANNER_CONFIG.WEIGHT_RIDING +
        interchangePenalty +
        nightDaytimePenalty +
        specialPenalty +
        extraPenalty;

    return { totalMinLow, totalMinHigh, perceivedScore };
}

/**
 * Pure helper to attach a fetched live ETA state to an option and recompute its range & ranking score.
 */
export function applyLiveEtaToOption(option: PlannerOption, liveEta: LiveEtaState): PlannerOption {
    if (option.kind === 'walk') return option;
    const base = { ...option, liveEta };
    const totals = computeTotalsAndScore(base);
    return { ...base, ...totals };
}

/**
 * Matches direct KMB & Citybus routes between origin and destination.
 * Deduplicates joint KMB·Citybus routes into one card so merged ETAs and clean ranking apply.
 */
export function findDirectBusOptions(
    origin: PlannerPlace,
    destination: PlannerPlace,
    catalog: PlannerCatalogData,
    now: Date = new Date()
): { options: PlannerOption[]; hasNearbyOriginStops: boolean; hasNearbyDestStops: boolean } {
    const jointSet = buildJointKmbCtbRouteSet(catalog.kmbRoutes, catalog.ctbRoutes);
    const isAirportTrip = isAirportRelatedPlace(origin) || isAirportRelatedPlace(destination);
    const plannedDuringDaytime = !isHongKongNightHours(now);

    const kmbOrigStops = findCandidateBusStops(origin.lat, origin.lng, catalog.kmbStops);
    const kmbDestStops = findCandidateBusStops(destination.lat, destination.lng, catalog.kmbStops);
    const ctbOrigStops = findCandidateBusStops(origin.lat, origin.lng, catalog.ctbStops);
    const ctbDestStops = findCandidateBusStops(destination.lat, destination.lng, catalog.ctbStops);

    const hasNearbyOriginStops = kmbOrigStops.length > 0 || ctbOrigStops.length > 0;
    const hasNearbyDestStops = kmbDestStops.length > 0 || ctbDestStops.length > 0;

    if (!hasNearbyOriginStops || !hasNearbyDestStops) {
        return { options: [], hasNearbyOriginStops, hasNearbyDestStops };
    }

    const kmbOrigMap = new Map(kmbOrigStops.map((s) => [s.id, s]));
    const kmbDestMap = new Map(kmbDestStops.map((s) => [s.id, s]));
    const ctbOrigMap = new Map(ctbOrigStops.map((s) => [s.id, s]));
    const ctbDestMap = new Map(ctbDestStops.map((s) => [s.id, s]));

    // Deduplicate by (operator-or-joint + routeCode), keeping the single best direction & boarding/alighting pair
    const bestByRoute = new Map<string, PlannerOption>();

    const evaluateRoute = (params: {
        operator: 'KMB' | 'CTB';
        routeCode: string;
        bound: KmbBound;
        serviceType?: string;
        origEn: string;
        origTc: string;
        destEn: string;
        destTc: string;
        stopIds: string[];
        origCandidates: Map<string, CandidateStop>;
        destCandidates: Map<string, CandidateStop>;
        stopsMap: Record<string, { lat?: number; lng?: number }>;
        isJoint: boolean;
    }) => {
        const {
            operator,
            routeCode,
            bound,
            serviceType,
            origEn,
            origTc,
            destEn,
            destTc,
            stopIds,
            origCandidates,
            destCandidates,
            stopsMap,
            isJoint,
        } = params;

        // Exclude A* / NA* Airport Express bus routes for non-airport urban trips
        if (isAirportRouteCode(routeCode) && !isAirportTrip) return;

        const boardHits: Array<{ idx: number; stop: CandidateStop }> = [];
        const alightHits: Array<{ idx: number; stop: CandidateStop }> = [];

        for (let i = 0; i < stopIds.length; i++) {
            const id = stopIds[i];
            const b = origCandidates.get(id);
            if (b) boardHits.push({ idx: i, stop: b });
            const a = destCandidates.get(id);
            if (a) alightHits.push({ idx: i, stop: a });
        }

        if (boardHits.length === 0 || alightHits.length === 0) return;

        // Find the best (boardIdx < alightIdx) pair minimizing weighted walk + stops
        let bestPair: { board: { idx: number; stop: CandidateStop }; alight: { idx: number; stop: CandidateStop }; pairCost: number } | null = null;
        for (const b of boardHits) {
            for (const a of alightHits) {
                if (a.idx <= b.idx) continue;
                const walkKm = b.stop.distKm + a.stop.distKm;
                const stopsCount = a.idx - b.idx;
                const pairCost =
                    walkKm * PLANNER_CONFIG.WALK_ROUTE_FACTOR * (60 / PLANNER_CONFIG.WALK_DISPLAY_SPEED_KMH) * PLANNER_CONFIG.WEIGHT_WALKING +
                    stopsCount * 1.4;
                if (!bestPair || pairCost < bestPair.pairCost) {
                    bestPair = { board: b, alight: a, pairCost };
                }
            }
        }

        if (!bestPair) return;

        const stopsCount = bestPair.alight.idx - bestPair.board.idx;
        const sliceKm = computeRouteSliceDistanceKm(stopIds, bestPair.board.idx, bestPair.alight.idx, stopsMap);
        const walkToBoard = estimateWalkLeg(bestPair.board.stop.distKm);
        const walkFromAlight = estimateWalkLeg(bestPair.alight.stop.distKm);
        const rideRange = estimateBusRideRange(sliceKm, stopsCount);

        const fareRouteSeq: '1' | '2' = bound === 'I' ? '2' : '1';
        const fareValue = lookupBusFare(catalog.busFares, operator, routeCode);
        const boardSeq = bestPair.board.idx + 1;
        const fareHkd = resolveStopFare(fareValue, boardSeq, fareRouteSeq);

        const baseOption: Omit<PlannerOption, 'totalMinLow' | 'totalMinHigh' | 'perceivedScore'> = {
            id: `bus:${isJoint ? 'JOINT' : operator}:${routeCode}:${bound}:${serviceType ?? '1'}`,
            kind: 'bus',
            operator,
            isJointKmbCtb: isJoint,
            routeCode,
            bound,
            serviceType: serviceType ?? (operator === 'KMB' ? '1' : undefined),
            directionDestEn: formatEnglishTransitName(destEn),
            directionDestTc: destTc,
            origEn: formatEnglishTransitName(origEn),
            origTc,
            boardStopId: bestPair.board.stop.id,
            boardStopSeq: boardSeq,
            boardStopNameEn: formatEnglishTransitName(bestPair.board.stop.nameEn),
            boardStopNameTc: bestPair.board.stop.nameTc,
            boardLat: bestPair.board.stop.lat,
            boardLng: bestPair.board.stop.lng,
            alightStopId: bestPair.alight.stop.id,
            alightStopSeq: bestPair.alight.idx + 1,
            alightStopNameEn: formatEnglishTransitName(bestPair.alight.stop.nameEn),
            alightStopNameTc: bestPair.alight.stop.nameTc,
            stopsCount,
            walkToBoard,
            walkFromAlight,
            totalWalkMeters: walkToBoard.estimatedMeters + walkFromAlight.estimatedMeters,
            totalWalkMinLow: walkToBoard.minMinutes + walkFromAlight.minMinutes,
            totalWalkMinHigh: walkToBoard.maxMinutes + walkFromAlight.maxMinutes,
            rideMinLow: rideRange.low,
            rideMinHigh: rideRange.high,
            fareHkd,
            liveEta: { status: 'loading' },
            isNightRoute: isNightRouteCode(routeCode),
            plannedDuringDaytime,
            isSpecialVariant:
                (operator === 'KMB' && serviceType !== undefined && serviceType !== '1') ||
                isPeakSuffixRouteCode(routeCode),
        };

        const totals = computeTotalsAndScore(baseOption);
        const fullOption: PlannerOption = { ...baseOption, ...totals };

        const dedupKey = `${isJoint ? 'JOINT' : operator}:${routeCode.toUpperCase()}`;
        const existing = bestByRoute.get(dedupKey);
        if (!existing) {
            bestByRoute.set(dedupKey, fullOption);
        } else {
            // Prefer regular serviceType '1' over special variant if scores are close; otherwise keep lower perceived score
            const existingSpecial = Boolean(existing.isSpecialVariant);
            const currentSpecial = Boolean(fullOption.isSpecialVariant);
            if (existingSpecial && !currentSpecial && fullOption.perceivedScore <= existing.perceivedScore + 6) {
                bestByRoute.set(dedupKey, fullOption);
            } else if (!existingSpecial && currentSpecial && existing.perceivedScore <= fullOption.perceivedScore + 6) {
                // keep regular existing
            } else if (fullOption.perceivedScore < existing.perceivedScore) {
                bestByRoute.set(dedupKey, fullOption);
            }
        }
    };

    // 1. Evaluate KMB routes
    for (const r of catalog.kmbRoutes) {
        const stopIds = catalog.kmbRouteStops[r.key];
        if (!stopIds || stopIds.length < 2) continue;
        evaluateRoute({
            operator: 'KMB',
            routeCode: r.route,
            bound: r.bound,
            serviceType: r.serviceType,
            origEn: r.origEn,
            origTc: r.origTc,
            destEn: r.destEn,
            destTc: r.destTc,
            stopIds,
            origCandidates: kmbOrigMap,
            destCandidates: kmbDestMap,
            stopsMap: catalog.kmbStops,
            isJoint: jointSet.has(r.route.toUpperCase()),
        });
    }

    // 2. Evaluate Citybus routes (skip joint KMB·CTB routes already matched via KMB)
    for (const r of catalog.ctbRoutes) {
        const isJoint = jointSet.has(r.route.toUpperCase());
        if (isJoint && bestByRoute.has(`JOINT:${r.route.toUpperCase()}`)) continue;
        for (const bound of ['O', 'I'] as const) {
            const stopIds = catalog.ctbRouteStops[`${r.route}_${bound}`];
            if (!stopIds || stopIds.length < 2) continue;
            const isInbound = bound === 'I';
            evaluateRoute({
                operator: 'CTB',
                routeCode: r.route,
                bound,
                origEn: isInbound ? r.destEn : r.origEn,
                origTc: isInbound ? r.destTc : r.origTc,
                destEn: isInbound ? r.origEn : r.destEn,
                destTc: isInbound ? r.origTc : r.destTc,
                stopIds,
                origCandidates: ctbOrigMap,
                destCandidates: ctbDestMap,
                stopsMap: catalog.ctbStops,
                isJoint,
            });
        }
    }

    const sorted = Array.from(bestByRoute.values())
        .sort((a, b) => a.perceivedScore - b.perceivedScore)
        .slice(0, PLANNER_CONFIG.MAX_BUS_RESULTS);

    return { options: sorted, hasNearbyOriginStops, hasNearbyDestStops };
}

/**
 * Builds MTR journey options (same-line & interchange) between candidate MTR stations
 * near origin and destination.
 */
export function buildMtrOptions(
    origin: PlannerPlace,
    destination: PlannerPlace,
    mtrFares?: MatrixFaresCatalog | null
): { options: PlannerOption[]; hasNearbyOriginMtr: boolean; hasNearbyDestMtr: boolean } {
    const origStations = origin.mtrCode
        ? findCandidateMtrStations(origin.lat, origin.lng, 0.35, 1)
        : findCandidateMtrStations(origin.lat, origin.lng);
    const destStations = destination.mtrCode
        ? findCandidateMtrStations(destination.lat, destination.lng, 0.35, 1)
        : findCandidateMtrStations(destination.lat, destination.lng);

    const hasNearbyOriginMtr = origStations.length > 0;
    const hasNearbyDestMtr = destStations.length > 0;

    if (!hasNearbyOriginMtr || !hasNearbyDestMtr) {
        return { options: [], hasNearbyOriginMtr, hasNearbyDestMtr };
    }

    const candidates: PlannerOption[] = [];

    for (const o of origStations) {
        for (const d of destStations) {
            if (o.code === d.code) continue;
            const journey = findMtrJourney(o.code, d.code, mtrFares);
            if (!journey || journey.legs.length === 0) continue;

            const walkToBoard = estimateWalkLeg(o.distKm);
            const walkFromAlight = estimateWalkLeg(d.distKm);
            const firstLeg = journey.legs[0];

            const base: Omit<PlannerOption, 'totalMinLow' | 'totalMinHigh' | 'perceivedScore'> = {
                id: `mtr:${o.code}:${d.code}`,
                kind: 'mtr',
                operator: 'MTR',
                routeCode: firstLeg.lineCode,
                directionDestEn: firstLeg.directionTerminusEn,
                directionDestTc: firstLeg.directionTerminusTc,
                boardStopId: o.code,
                boardStopNameEn: `${o.nameEn} Station`,
                boardStopNameTc: `${o.nameTc}站`,
                boardLat: o.lat,
                boardLng: o.lng,
                alightStopId: d.code,
                alightStopNameEn: `${d.nameEn} Station`,
                alightStopNameTc: `${d.nameTc}站`,
                stopsCount: journey.totalStops,
                mtrLegs: journey.legs,
                interchangeCodes: journey.interchangeCodes,
                walkToBoard,
                walkFromAlight,
                totalWalkMeters: walkToBoard.estimatedMeters + walkFromAlight.estimatedMeters,
                totalWalkMinLow: walkToBoard.minMinutes + walkFromAlight.minMinutes,
                totalWalkMinHigh: walkToBoard.maxMinutes + walkFromAlight.maxMinutes,
                rideMinLow: journey.rideMinLow,
                rideMinHigh: journey.rideMinHigh,
                fareHkd: journey.fareHkd,
                liveEta: { status: 'loading' },
            };

            const totals = computeTotalsAndScore(base);
            candidates.push({ ...base, ...totals });
        }
    }

    // Keep up to 2 best distinct MTR station-pair options (usually 1 is clearly best)
    candidates.sort((a, b) => a.perceivedScore - b.perceivedScore);
    const top = candidates.slice(0, 2);
    // Drop a secondary MTR option if it's > 8 perceived minutes worse than the best MTR option
    const filtered = top.filter((opt, idx) => idx === 0 || opt.perceivedScore <= top[0].perceivedScore + 8);
    return { options: filtered, hasNearbyOriginMtr, hasNearbyDestMtr };
}

/**
 * Builds a direct walking option when straight-line distance <= MAX_DIRECT_WALK_KM.
 */
export function buildDirectWalkOption(origin: PlannerPlace, destination: PlannerPlace): PlannerOption | null {
    const straightKm = haversineDistanceKm(origin.lat, origin.lng, destination.lat, destination.lng);
    if (straightKm <= PLANNER_CONFIG.SAME_POINT_THRESHOLD_KM) return null;
    if (straightKm > PLANNER_CONFIG.MAX_DIRECT_WALK_KM) return null;

    const walk = estimateWalkLeg(straightKm);
    const base: Omit<PlannerOption, 'totalMinLow' | 'totalMinHigh' | 'perceivedScore'> = {
        id: 'walk:direct',
        kind: 'walk',
        operator: 'WALK',
        stopsCount: 0,
        walkToBoard: walk,
        totalWalkMeters: walk.estimatedMeters,
        totalWalkMinLow: walk.minMinutes,
        totalWalkMinHigh: walk.maxMinutes,
        rideMinLow: 0,
        rideMinHigh: 0,
        fareHkd: 0,
        liveEta: { status: 'unavailable' },
    };
    const totals = computeTotalsAndScore(base);
    return { ...base, ...totals };
}

/**
 * Deterministic sorter for planner options:
 * - 'fastest': perceived-minutes score (walking & waiting weighted per PLANNER_CONFIG)
 * - 'cheapest': lowest Adult Octopus fare first (free walk = $0; unknown fare last), tie-break by fastest
 * - 'least-walking': shortest estimated total walking meters, tie-break by fastest
 */
export function sortPlannerOptions(options: PlannerOption[], sortBy: PlannerSortMode): PlannerOption[] {
    const copy = [...options];
    copy.sort((a, b) => {
        if (sortBy === 'cheapest') {
            const fareA = a.fareHkd ?? Number.POSITIVE_INFINITY;
            const fareB = b.fareHkd ?? Number.POSITIVE_INFINITY;
            if (fareA !== fareB) return fareA - fareB;
            return a.perceivedScore - b.perceivedScore;
        }
        if (sortBy === 'least-walking') {
            if (a.totalWalkMeters !== b.totalWalkMeters) return a.totalWalkMeters - b.totalWalkMeters;
            return a.perceivedScore - b.perceivedScore;
        }
        // 'fastest'
        if (a.perceivedScore !== b.perceivedScore) return a.perceivedScore - b.perceivedScore;
        return a.totalMinLow - b.totalMinLow;
    });
    return copy;
}

/**
 * Main pure entry point for Phase 1 Direct Journey Planning.
 */
export function planDirectJourneys(
    origin: PlannerPlace,
    destination: PlannerPlace,
    catalog: PlannerCatalogData,
    sortBy: PlannerSortMode = 'fastest',
    now: Date = new Date()
): PlannerResult {
    const directDistanceKm = haversineDistanceKm(origin.lat, origin.lng, destination.lat, destination.lng);

    if (
        origin.id === destination.id ||
        directDistanceKm <= PLANNER_CONFIG.SAME_POINT_THRESHOLD_KM
    ) {
        return {
            status: 'same-place',
            directDistanceKm,
            options: [],
            hasNearbyOriginStops: true,
            hasNearbyDestStops: true,
        };
    }

    const busRes = findDirectBusOptions(origin, destination, catalog, now);
    const mtrRes = buildMtrOptions(origin, destination, catalog.mtrFares);
    const walkOpt = buildDirectWalkOption(origin, destination);

    const all: PlannerOption[] = [
        ...mtrRes.options,
        ...busRes.options,
        ...(walkOpt ? [walkOpt] : []),
    ];

    const hasNearbyOriginStops = busRes.hasNearbyOriginStops || mtrRes.hasNearbyOriginMtr;
    const hasNearbyDestStops = busRes.hasNearbyDestStops || mtrRes.hasNearbyDestMtr;

    if (all.length === 0) {
        return {
            status: 'no-options',
            directDistanceKm,
            options: [],
            hasNearbyOriginStops,
            hasNearbyDestStops,
        };
    }

    return {
        status: 'ok',
        directDistanceKm,
        options: sortPlannerOptions(all, sortBy),
        hasNearbyOriginStops,
        hasNearbyDestStops,
    };
}
