import { MTR_LINE_GROUPS } from '../constants/transportData';
import { MTR_LINE_COLORS, MTR_STATIONS } from '../constants/mtrData';
import { lookupMtrFare, type MatrixFaresCatalog } from './fares';
import { PLANNER_CONFIG } from './plannerConfig';
import type { ETA } from '../types/eta';

export interface MtrJourneyLeg {
    lineCode: string;
    lineNameEn: string;
    lineNameTc: string;
    lineColor: string;
    fromCode: string;
    fromNameEn: string;
    fromNameTc: string;
    toCode: string;
    toNameEn: string;
    toNameTc: string;
    /** Direction terminus code on this line (for cross-checking platform direction & live ETA). */
    directionTerminusCode: string;
    directionTerminusEn: string;
    directionTerminusTc: string;
    /** Matches MTR API 'UP' vs 'DOWN' array direction. */
    apiDirection: 'up' | 'down';
    stopsCount: number;
}

export interface MtrJourneyPlan {
    fromCode: string;
    toCode: string;
    legs: MtrJourneyLeg[];
    interchangeCodes: string[];
    totalStops: number;
    interchangeCount: number;
    hasLinkTransfer: boolean;
    rideMinLow: number;
    rideMinHigh: number;
    fareHkd?: number;
}

interface GraphEdge {
    toKey: string;
    cost: number;
    kind: 'ride' | 'interchange' | 'link';
    lineCode?: string;
    /** Index delta (+1 or -1) along MTR_LINE_GROUPS[lineCode].stations. */
    dirSign?: 1 | -1;
}

/** Official MTR walking-link interchange pairs (same fare journey). */
const MTR_LINK_PAIRS: ReadonlyArray<readonly [string, string]> = [
    ['CEN', 'HOK'],
    ['TST', 'ETS'],
];

interface LineMeta {
    code: string;
    nameEn: string;
    nameTc: string;
    color: string;
    stationCodes: string[];
}

let cachedGraph: {
    adj: Map<string, GraphEdge[]>;
    stationLines: Map<string, string[]>;
    lineMetas: Map<string, LineMeta>;
} | null = null;

function getMtrGraph() {
    if (cachedGraph) return cachedGraph;

    const adj = new Map<string, GraphEdge[]>();
    const stationLines = new Map<string, string[]>();
    const lineMetas = new Map<string, LineMeta>();

    const addEdge = (fromKey: string, edge: GraphEdge) => {
        let list = adj.get(fromKey);
        if (!list) {
            list = [];
            adj.set(fromKey, list);
        }
        list.push(edge);
    };

    for (const group of MTR_LINE_GROUPS) {
        const lineCode = group.stations[0]?.line;
        if (!lineCode) continue;
        // Skip Airport Express from standard urban commuter matrix routing when fares are missing,
        // still keep it in graph so AEL stations (AIR/AWE) can route with an honest `—` fare.
        const nameEn = typeof group.groupName === 'string' ? group.groupName : group.groupName.en;
        const nameTc = typeof group.groupName === 'string' ? group.groupName : group.groupName.tc;
        const stationCodes = group.stations.map((s) => s.id);
        lineMetas.set(lineCode, {
            code: lineCode,
            nameEn,
            nameTc,
            color: MTR_LINE_COLORS[lineCode] || group.color,
            stationCodes,
        });

        for (let i = 0; i < stationCodes.length; i++) {
            const code = stationCodes[i];
            const lines = stationLines.get(code) ?? [];
            if (!lines.includes(lineCode)) {
                lines.push(lineCode);
                stationLines.set(code, lines);
            }

            if (i + 1 < stationCodes.length) {
                const nextCode = stationCodes[i + 1];
                // Skip fake direct link between branched termini (e.g. LOW <-> LMC, LHP <-> HAH)
                if (
                    (lineCode === 'EAL' && code === 'LOW' && nextCode === 'LMC') ||
                    (lineCode === 'TKL' && code === 'LHP' && nextCode === 'HAH')
                ) {
                    continue;
                }
                const rideCost = (PLANNER_CONFIG.MTR_MIN_PER_STOP_FAST + PLANNER_CONFIG.MTR_MIN_PER_STOP_SLOW) / 2;
                addEdge(`${code}:${lineCode}`, {
                    toKey: `${nextCode}:${lineCode}`,
                    cost: rideCost,
                    kind: 'ride',
                    lineCode,
                    dirSign: 1,
                });
                addEdge(`${nextCode}:${lineCode}`, {
                    toKey: `${code}:${lineCode}`,
                    cost: rideCost,
                    kind: 'ride',
                    lineCode,
                    dirSign: -1,
                });
            }
        }

        // Branch junctions that aren't adjacent in the flat array:
        // EAL: SHS <-> LMC (in addition to SHS <-> LOW)
        if (lineCode === 'EAL') {
            const rideCost = (PLANNER_CONFIG.MTR_MIN_PER_STOP_FAST + PLANNER_CONFIG.MTR_MIN_PER_STOP_SLOW) / 2;
            addEdge('SHS:EAL', { toKey: 'LMC:EAL', cost: rideCost, kind: 'ride', lineCode: 'EAL', dirSign: 1 });
            addEdge('LMC:EAL', { toKey: 'SHS:EAL', cost: rideCost, kind: 'ride', lineCode: 'EAL', dirSign: -1 });
        }
        // TKL: TKO <-> HAH (in addition to TKO <-> LHP)
        if (lineCode === 'TKL') {
            const rideCost = (PLANNER_CONFIG.MTR_MIN_PER_STOP_FAST + PLANNER_CONFIG.MTR_MIN_PER_STOP_SLOW) / 2;
            addEdge('TKO:TKL', { toKey: 'HAH:TKL', cost: rideCost, kind: 'ride', lineCode: 'TKL', dirSign: 1 });
            addEdge('HAH:TKL', { toKey: 'TKO:TKL', cost: rideCost, kind: 'ride', lineCode: 'TKL', dirSign: -1 });
        }
    }

    // Same-station interchange edges between lines
    const interchangeCost =
        (PLANNER_CONFIG.MTR_INTERCHANGE_MIN_FAST + PLANNER_CONFIG.MTR_INTERCHANGE_MIN_SLOW) / 2 +
        PLANNER_CONFIG.WEIGHT_INTERCHANGE_MIN;

    for (const [code, lines] of stationLines.entries()) {
        if (lines.length < 2) continue;
        for (let i = 0; i < lines.length; i++) {
            for (let j = i + 1; j < lines.length; j++) {
                // Avoid transferring onto AEL inside urban Hong Kong/Kowloon/Tsing Yi unless destination is AIR/AWE
                if (lines[i] === 'AEL' || lines[j] === 'AEL') continue;
                addEdge(`${code}:${lines[i]}`, {
                    toKey: `${code}:${lines[j]}`,
                    cost: interchangeCost,
                    kind: 'interchange',
                });
                addEdge(`${code}:${lines[j]}`, {
                    toKey: `${code}:${lines[i]}`,
                    cost: interchangeCost,
                    kind: 'interchange',
                });
            }
        }
    }

    // Walking-link interchange edges (CEN <-> HOK, TST <-> ETS)
    const linkCost =
        (PLANNER_CONFIG.MTR_LINK_TRANSFER_MIN_FAST + PLANNER_CONFIG.MTR_LINK_TRANSFER_MIN_SLOW) / 2 +
        PLANNER_CONFIG.WEIGHT_INTERCHANGE_MIN;

    for (const [a, b] of MTR_LINK_PAIRS) {
        const linesA = (stationLines.get(a) ?? []).filter((l) => l !== 'AEL');
        const linesB = (stationLines.get(b) ?? []).filter((l) => l !== 'AEL');
        for (const la of linesA) {
            for (const lb of linesB) {
                addEdge(`${a}:${la}`, { toKey: `${b}:${lb}`, cost: linkCost, kind: 'link' });
                addEdge(`${b}:${lb}`, { toKey: `${a}:${la}`, cost: linkCost, kind: 'link' });
            }
        }
    }

    cachedGraph = { adj, stationLines, lineMetas };
    return cachedGraph;
}

function stationLabel(code: string): { en: string; tc: string } {
    return MTR_STATIONS[code] ?? { en: code, tc: code };
}

/**
 * Pure Dijkstra shortest-path solver on the static MTR graph (~98 stations).
 * Supports both same-line direct trips and in-station / linked-station interchanges.
 */
export function findMtrJourney(
    fromCode: string,
    toCode: string,
    mtrFares?: MatrixFaresCatalog | null
): MtrJourneyPlan | null {
    const start = fromCode.trim().toUpperCase();
    const end = toCode.trim().toUpperCase();
    if (!start || !end || start === end) return null;

    const { adj, stationLines, lineMetas } = getMtrGraph();
    const startLines = stationLines.get(start);
    const endLines = stationLines.get(end);
    if (!startLines?.length || !endLines?.length) return null;

    // Allow AEL only when origin or destination is AIR/AWE
    const allowAel = start === 'AIR' || start === 'AWE' || end === 'AIR' || end === 'AWE';

    const dist = new Map<string, number>();
    const prev = new Map<string, { fromKey: string; edge: GraphEdge }>();
    const visited = new Set<string>();
    const queue: Array<{ key: string; cost: number }> = [];

    for (const line of startLines) {
        if (line === 'AEL' && !allowAel) continue;
        const key = `${start}:${line}`;
        dist.set(key, 0);
        queue.push({ key, cost: 0 });
    }

    let bestEndKey: string | null = null;
    let bestEndCost = Infinity;

    while (queue.length > 0) {
        // Tiny graph (~130 state nodes) — simple min-extract is <0.2ms
        let minIdx = 0;
        for (let i = 1; i < queue.length; i++) {
            if (queue[i].cost < queue[minIdx].cost) minIdx = i;
        }
        const current = queue.splice(minIdx, 1)[0];
        if (visited.has(current.key)) continue;
        visited.add(current.key);

        const [curStation] = current.key.split(':');
        if (curStation === end) {
            bestEndKey = current.key;
            bestEndCost = current.cost;
            break;
        }

        const edges = adj.get(current.key);
        if (!edges) continue;
        for (const edge of edges) {
            if (visited.has(edge.toKey)) continue;
            const [, nextLine] = edge.toKey.split(':');
            if (nextLine === 'AEL' && !allowAel) continue;
            const nextCost = current.cost + edge.cost;
            if (nextCost < (dist.get(edge.toKey) ?? Infinity)) {
                dist.set(edge.toKey, nextCost);
                prev.set(edge.toKey, { fromKey: current.key, edge });
                queue.push({ key: edge.toKey, cost: nextCost });
            }
        }
    }

    if (!bestEndKey || !Number.isFinite(bestEndCost)) return null;

    // Reconstruct path of edges
    const pathEdges: Array<{ fromKey: string; toKey: string; edge: GraphEdge }> = [];
    let cursor = bestEndKey;
    while (prev.has(cursor)) {
        const step = prev.get(cursor)!;
        pathEdges.push({ fromKey: step.fromKey, toKey: cursor, edge: step.edge });
        cursor = step.fromKey;
    }
    pathEdges.reverse();

    // Collapse consecutive ride edges on the same line into legs
    const legs: MtrJourneyLeg[] = [];
    const interchangeCodes: string[] = [];
    let hasLinkTransfer = false;
    let sameStationInterchanges = 0;
    let linkInterchanges = 0;

    let activeLeg: {
        lineCode: string;
        fromCode: string;
        toCode: string;
        stopsCount: number;
        dirSign: 1 | -1;
    } | null = null;

    const flushLeg = () => {
        if (!activeLeg) return;
        const meta = lineMetas.get(activeLeg.lineCode);
        const codes = meta?.stationCodes ?? [];
        const terminusCode =
            activeLeg.dirSign === 1
                ? (codes[codes.length - 1] ?? activeLeg.toCode)
                : (codes[0] ?? activeLeg.toCode);
        // Special branch terminus labels on TKL (LHP branch) & EAL (LMC branch)
        const resolvedTerminus =
            activeLeg.lineCode === 'TKL' && activeLeg.toCode === 'LHP'
                ? 'LHP'
                : activeLeg.lineCode === 'EAL' && activeLeg.toCode === 'LMC'
                    ? 'LMC'
                    : terminusCode;

        const fromLbl = stationLabel(activeLeg.fromCode);
        const toLbl = stationLabel(activeLeg.toCode);
        const termLbl = stationLabel(resolvedTerminus);
        legs.push({
            lineCode: activeLeg.lineCode,
            lineNameEn: meta?.nameEn ?? activeLeg.lineCode,
            lineNameTc: meta?.nameTc ?? activeLeg.lineCode,
            lineColor: meta?.color ?? '#e11d48',
            fromCode: activeLeg.fromCode,
            fromNameEn: fromLbl.en,
            fromNameTc: fromLbl.tc,
            toCode: activeLeg.toCode,
            toNameEn: toLbl.en,
            toNameTc: toLbl.tc,
            directionTerminusCode: resolvedTerminus,
            directionTerminusEn: termLbl.en,
            directionTerminusTc: termLbl.tc,
            apiDirection: activeLeg.dirSign === 1 ? 'up' : 'down',
            stopsCount: activeLeg.stopsCount,
        });
        activeLeg = null;
    };

    for (const step of pathEdges) {
        const [fCode, fLine] = step.fromKey.split(':');
        const [tCode] = step.toKey.split(':');
        if (step.edge.kind === 'ride') {
            const lineCode = step.edge.lineCode ?? fLine;
            if (activeLeg && activeLeg.lineCode === lineCode) {
                activeLeg.toCode = tCode;
                activeLeg.stopsCount += 1;
            } else {
                flushLeg();
                activeLeg = {
                    lineCode,
                    fromCode: fCode,
                    toCode: tCode,
                    stopsCount: 1,
                    dirSign: step.edge.dirSign ?? 1,
                };
            }
        } else {
            flushLeg();
            if (step.edge.kind === 'link') {
                hasLinkTransfer = true;
                linkInterchanges += 1;
                if (!interchangeCodes.includes(fCode)) interchangeCodes.push(fCode);
            } else {
                sameStationInterchanges += 1;
                if (!interchangeCodes.includes(fCode)) interchangeCodes.push(fCode);
            }
        }
    }
    flushLeg();

    if (legs.length === 0) return null;

    const totalStops = legs.reduce((acc, l) => acc + l.stopsCount, 0);
    const interchangeCount = sameStationInterchanges + linkInterchanges;

    const rideMinLow = Math.max(
        2,
        Math.round(
            totalStops * PLANNER_CONFIG.MTR_MIN_PER_STOP_FAST +
                sameStationInterchanges * PLANNER_CONFIG.MTR_INTERCHANGE_MIN_FAST +
                linkInterchanges * PLANNER_CONFIG.MTR_LINK_TRANSFER_MIN_FAST +
                PLANNER_CONFIG.MTR_GATE_BUFFER_MIN_FAST
        )
    );
    const rideMinHigh = Math.max(
        rideMinLow + 2,
        Math.round(
            totalStops * PLANNER_CONFIG.MTR_MIN_PER_STOP_SLOW +
                sameStationInterchanges * PLANNER_CONFIG.MTR_INTERCHANGE_MIN_SLOW +
                linkInterchanges * PLANNER_CONFIG.MTR_LINK_TRANSFER_MIN_SLOW +
                PLANNER_CONFIG.MTR_GATE_BUFFER_MIN_SLOW
        )
    );

    const fareHkd = lookupMtrFare(mtrFares, start, end);

    return {
        fromCode: start,
        toCode: end,
        legs,
        interchangeCodes,
        totalStops,
        interchangeCount,
        hasLinkTransfer,
        rideMinLow,
        rideMinHigh,
        fareHkd,
    };
}

/**
 * Selects the matching directional ETAs from an MTR API response (up/down) for a planned MTR leg.
 * Matches by station sequence downstream of `leg.fromCode` so short-turns and branched lines
 * (EAL Lo Wu / Lok Ma Chau, TKL Po Lam / LOHAS Park) always resolve accurately.
 */
export function selectMtrLegEtas(up: ETA[], down: ETA[], leg: MtrJourneyLeg): ETA[] {
    const { lineMetas } = getMtrGraph();
    const meta = lineMetas.get(leg.lineCode);
    const codes = meta?.stationCodes ?? [];
    const fromIdx = codes.indexOf(leg.fromCode);
    const toIdx = codes.indexOf(leg.toCode);

    if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
        const downstream = new Set<string>(
            toIdx > fromIdx ? codes.slice(fromIdx + 1) : codes.slice(0, fromIdx)
        );
        const upMatches = up.filter((e) => downstream.has(e.destination.toUpperCase()));
        const downMatches = down.filter((e) => downstream.has(e.destination.toUpperCase()));
        if (upMatches.length > 0 && downMatches.length === 0) return upMatches;
        if (downMatches.length > 0 && upMatches.length === 0) return downMatches;
        if (upMatches.length > 0 || downMatches.length > 0) {
            return upMatches.length >= downMatches.length ? upMatches : downMatches;
        }
    }

    const term = leg.directionTerminusCode.toUpperCase();
    const upTerm = up.filter((e) => e.destination.toUpperCase() === term);
    if (upTerm.length > 0) return upTerm;
    const downTerm = down.filter((e) => e.destination.toUpperCase() === term);
    if (downTerm.length > 0) return downTerm;

    return leg.apiDirection === 'up' ? up : down;
}

