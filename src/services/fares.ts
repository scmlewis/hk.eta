import type { TransportMode } from '../types/eta';
import type { GmbRegion } from './gmbApi';
import { MTR_LINE_GROUPS, LRT_GROUPS, type TransportGroup } from '../constants/transportData';

/** Compact boarding-stage segment: [fromStopSeq (1-based), adultOctopusFareHKD]. */
export type FareSegment = [number, number];

/** Multi-segment fare map keyed by TD ROUTE_SEQ ('1' = outbound/default, '2' = inbound). */
export interface SegmentedFare {
    '1'?: FareSegment[];
    '2'?: FareSegment[];
}

/** Single flat fare, range tuple, or multi-segment fare table by direction. */
export type FareValue = number | [number, number] | SegmentedFare;

export interface BusFaresCatalog {
    kmb: Record<string, FareValue>;
    ctb: Record<string, FareValue>;
    nlb: Record<string, FareValue>;
    mtrBus: Record<string, FareValue>;
    gmb: Record<string, FareValue>;
}

export interface MatrixFaresCatalog {
    stations: string[];
    fares: (number | null)[][];
}

let busPromise: Promise<BusFaresCatalog> | null = null;
let cachedBus: BusFaresCatalog | null = null;

let mtrPromise: Promise<MatrixFaresCatalog> | null = null;
let cachedMtr: MatrixFaresCatalog | null = null;
let mtrIndexMap: Map<string, number> | null = null;

let lrtPromise: Promise<MatrixFaresCatalog> | null = null;
let cachedLrt: MatrixFaresCatalog | null = null;
let lrtIndexMap: Map<string, number> | null = null;

function fareDataUrl(filename: string): string {
    const base = import.meta.env.BASE_URL || '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    return `${normalizedBase}data/fares/${filename}`;
}

export function loadBusFares(): Promise<BusFaresCatalog> {
    if (cachedBus) return Promise.resolve(cachedBus);
    if (!busPromise) {
        busPromise = fetch(fareDataUrl('bus.json'))
            .then(async (res) => {
                if (!res.ok) throw new Error(`Failed to load bus fares: HTTP ${res.status}`);
                const data = (await res.json()) as BusFaresCatalog;
                cachedBus = data;
                return data;
            })
            .catch((err) => {
                busPromise = null;
                throw err;
            });
    }
    return busPromise;
}

export function reloadBusFares(): Promise<BusFaresCatalog> {
    cachedBus = null;
    busPromise = fetch(fareDataUrl('bus.json'), { cache: 'reload' })
        .then(async (res) => {
            if (!res.ok) throw new Error(`Failed to load bus fares: HTTP ${res.status}`);
            const data = (await res.json()) as BusFaresCatalog;
            cachedBus = data;
            return data;
        })
        .catch((err) => {
            busPromise = null;
            throw err;
        });
    return busPromise;
}

export function loadMtrFares(): Promise<MatrixFaresCatalog> {
    if (cachedMtr) return Promise.resolve(cachedMtr);
    if (!mtrPromise) {
        mtrPromise = fetch(fareDataUrl('mtr.json'))
            .then(async (res) => {
                if (!res.ok) throw new Error(`Failed to load MTR fares: HTTP ${res.status}`);
                const data = (await res.json()) as MatrixFaresCatalog;
                cachedMtr = data;
                mtrIndexMap = new Map(data.stations.map((code, idx) => [code.toUpperCase(), idx]));
                return data;
            })
            .catch((err) => {
                mtrPromise = null;
                throw err;
            });
    }
    return mtrPromise;
}

export function loadLrtFares(): Promise<MatrixFaresCatalog> {
    if (cachedLrt) return Promise.resolve(cachedLrt);
    if (!lrtPromise) {
        lrtPromise = fetch(fareDataUrl('lrt.json'))
            .then(async (res) => {
                if (!res.ok) throw new Error(`Failed to load LRT fares: HTTP ${res.status}`);
                const data = (await res.json()) as MatrixFaresCatalog;
                cachedLrt = data;
                lrtIndexMap = new Map(data.stations.map((id, idx) => [String(id), idx]));
                return data;
            })
            .catch((err) => {
                lrtPromise = null;
                throw err;
            });
    }
    return lrtPromise;
}

export function lookupBusFare(
    catalog: BusFaresCatalog | undefined | null,
    mode: TransportMode,
    route: string | undefined | null,
    gmbRegion?: GmbRegion
): FareValue | undefined {
    if (!catalog || !route) return undefined;
    const key = route.trim().toUpperCase();
    if (!key) return undefined;

    if (mode === 'KMB') return catalog.kmb[key];
    if (mode === 'CTB') return catalog.ctb[key];
    if (mode === 'NLB') return catalog.nlb[key];
    if (mode === 'BUS') return catalog.mtrBus[key];
    if (mode === 'GMB') {
        if (gmbRegion) {
            return catalog.gmb[`${gmbRegion.toUpperCase()}_${key}`];
        }
        for (const r of ['HKI', 'KLN', 'NT'] as const) {
            const val = catalog.gmb[`${r}_${key}`];
            if (val !== undefined) return val;
        }
    }
    return undefined;
}

/** Returns the active segment array for a direction ('1' = outbound, '2' = inbound). */
export function getFareSegmentsForDirection(
    fare: FareValue | undefined | null,
    routeSeq: '1' | '2' = '1'
): FareSegment[] | undefined {
    if (!fare || typeof fare !== 'object' || Array.isArray(fare)) return undefined;
    return fare[routeSeq] ?? fare[routeSeq === '1' ? '2' : '1'];
}

/**
 * Resolves the Adult Octopus boarding fare for a specific 1-based stop sequence.
 * Uses the active segment whose starting stop <= stopSeq.
 */
export function resolveStopFare(
    fare: FareValue | undefined | null,
    stopSeq: number,
    routeSeq: '1' | '2' = '1'
): number | undefined {
    if (fare === undefined || fare === null) return undefined;
    if (typeof fare === 'number') return Number.isFinite(fare) ? fare : undefined;
    if (Array.isArray(fare)) return Number.isFinite(fare[1]) ? fare[1] : undefined;

    const segments = getFareSegmentsForDirection(fare, routeSeq);
    if (!segments || segments.length === 0) return undefined;

    let active = segments[0][1];
    for (const [fromSeq, price] of segments) {
        if (stopSeq >= fromSeq) {
            active = price;
        } else {
            break;
        }
    }
    return Number.isFinite(active) ? active : undefined;
}

/**
 * Returns [min, max] range for a route direction (or overall), or a single number if flat.
 */
export function getFareRange(
    fare: FareValue | undefined | null,
    routeSeq?: '1' | '2'
): number | [number, number] | undefined {
    if (fare === undefined || fare === null) return undefined;
    if (typeof fare === 'number') return Number.isFinite(fare) ? fare : undefined;
    if (Array.isArray(fare)) return fare;

    const segs = routeSeq
        ? getFareSegmentsForDirection(fare, routeSeq)
        : [...(fare['1'] ?? []), ...(fare['2'] ?? [])];

    if (!segs || segs.length === 0) return undefined;

    let min = Infinity;
    let max = -Infinity;
    for (const [, price] of segs) {
        if (!Number.isFinite(price)) continue;
        if (price < min) min = price;
        if (price > max) max = price;
    }
    if (!Number.isFinite(min)) return undefined;
    return min === max ? min : [min, max];
}

export function lookupMtrFare(
    catalog: MatrixFaresCatalog | undefined | null,
    fromCode: string | undefined | null,
    toCode: string | undefined | null
): number | undefined {
    if (!catalog || !fromCode || !toCode) return undefined;
    const from = fromCode.trim().toUpperCase();
    const to = toCode.trim().toUpperCase();
    const indexMap =
        catalog === cachedMtr && mtrIndexMap
            ? mtrIndexMap
            : new Map(catalog.stations.map((s, i) => [s.toUpperCase(), i]));
    const i = indexMap.get(from);
    const j = indexMap.get(to);
    if (i === undefined || j === undefined) return undefined;
    const val = catalog.fares[i]?.[j];
    return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

export function lookupLrtFare(
    catalog: MatrixFaresCatalog | undefined | null,
    fromStopId: string | undefined | null,
    toStopId: string | undefined | null
): number | undefined {
    if (!catalog || !fromStopId || !toStopId) return undefined;
    const from = String(fromStopId).trim();
    const to = String(toStopId).trim();
    const indexMap =
        catalog === cachedLrt && lrtIndexMap
            ? lrtIndexMap
            : new Map(catalog.stations.map((s, i) => [String(s), i]));
    const i = indexMap.get(from);
    const j = indexMap.get(to);
    if (i === undefined || j === undefined) return undefined;
    const val = catalog.fares[i]?.[j];
    return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

export function formatFare(fare: FareValue | string | undefined | null, routeSeq?: '1' | '2'): string | null {
    if (fare === undefined || fare === null) return null;
    if (typeof fare === 'string') {
        const n = Number(fare);
        if (!Number.isFinite(n) || n < 0) return null;
        return `$${n.toFixed(1)}`;
    }
    const range = getFareRange(fare, routeSeq);
    if (range === undefined) return null;
    if (Array.isArray(range)) {
        const [min, max] = range;
        if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
        if (min === max) return `$${min.toFixed(1)}`;
        return `$${min.toFixed(1)}–$${max.toFixed(1)}`;
    }
    if (!Number.isFinite(range) || range < 0) return null;
    return `$${range.toFixed(1)}`;
}

export interface RailDestinationGroup {
    label: string;
    options: { id: string; label: string }[];
}

function resolveGroupLabel(group: TransportGroup, lang: 'en' | 'tc'): string {
    if (typeof group.groupName === 'string') return group.groupName;
    return lang === 'tc'
        ? (group.groupName.tc || group.groupName.en)
        : (group.groupName.en || group.groupName.tc);
}

/**
 * Returns destinations grouped by line/route in actual station-sequence order,
 * with the current line (matching `activeLine` or containing `fromStationId`)
 * prioritized at the top and the origin station itself omitted.
 */
export function getRailDestinationGroups(
    mode: 'MTR' | 'LRT',
    lang: 'en' | 'tc',
    fromStationId?: string,
    activeLine?: string
): RailDestinationGroup[] {
    const groups = mode === 'MTR' ? MTR_LINE_GROUPS : LRT_GROUPS;
    const origin = fromStationId ? String(fromStationId).trim().toUpperCase() : '';
    const lineKey = activeLine ? activeLine.trim().toUpperCase() : '';

    const mapped = groups
        .map((g) => {
            const seenInGroup = new Set<string>();
            const options: { id: string; label: string }[] = [];
            let matchesActiveLine = false;
            let containsOrigin = false;

            for (const s of g.stations) {
                const id = String(s.id).trim();
                const upperId = id.toUpperCase();
                if (!id) continue;
                if (upperId === origin) containsOrigin = true;
                if (lineKey && s.line && s.line.toUpperCase() === lineKey) {
                    matchesActiveLine = true;
                }
                if (upperId === origin || seenInGroup.has(upperId)) continue;
                seenInGroup.add(upperId);
                const label =
                    typeof s.name === 'string'
                        ? s.name
                        : lang === 'tc'
                            ? (s.name.tc || s.name.en)
                            : (s.name.en || s.name.tc);
                options.push({ id, label });
            }

            if (lineKey && typeof g.groupName === 'string' && g.groupName.toUpperCase() === lineKey) {
                matchesActiveLine = true;
            }

            return {
                label: resolveGroupLabel(g, lang),
                options,
                priority: matchesActiveLine ? 0 : containsOrigin ? 1 : 2,
            };
        })
        .filter((g) => g.options.length > 0);

    // Stable sort: current line first, then other lines through the origin, then the rest in official order
    mapped.sort((a, b) => a.priority - b.priority);

    return mapped.map(({ label, options }) => ({ label, options }));
}

export function resetFaresCache(): void {
    busPromise = null;
    cachedBus = null;
    mtrPromise = null;
    cachedMtr = null;
    mtrIndexMap = null;
    lrtPromise = null;
    cachedLrt = null;
    lrtIndexMap = null;
}
