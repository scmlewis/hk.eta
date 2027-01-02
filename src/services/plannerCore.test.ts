import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
    estimateWalkLeg,
    findCandidateBusStops,
    findCandidateMtrStations,
    findDirectBusOptions,
    buildDirectWalkOption,
    applyLiveEtaToOption,
    sortPlannerOptions,
    planDirectJourneys,
    isHongKongNightHours,
    isNightRouteCode,
    isAirportRouteCode,
    isPeakSuffixRouteCode,
    isAirportRelatedPlace,
    type PlannerCatalogData,
} from './plannerCore';
import { findMtrJourney, selectMtrLegEtas } from './plannerMtr';
import { buildPlannerPlaceIndex, searchPlannerPlaces, type PlannerPlace } from './plannerPlaces';
import { PLANNER_CONFIG } from './plannerConfig';
import type { KmbRoute, KmbStop } from './kmbCatalog';
import type { CtbRoute, CtbStop } from './ctbApi';
import type { BusFaresCatalog, MatrixFaresCatalog } from './fares';

/** Helper to load actual static JSON files from public/data/ for realistic HK scenario checks. */
function loadRealCatalogFixture(): PlannerCatalogData {
    const readJson = <T,>(rel: string): T =>
        JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/data', rel), 'utf8')) as T;

    type CompactKmbRoute = [string, 'O' | 'I', string, string, string, string, string];
    type CompactStop = [string, string, number, number];
    type CompactCtbRoute = [string, string, string, string, string];

    const kmbRoutesRaw = readJson<CompactKmbRoute[]>('kmb/routes.json');
    const kmbStopsRaw = readJson<Record<string, CompactStop>>('kmb/stops.json');
    const kmbRouteStops = readJson<Record<string, string[]>>('kmb/route-stops.json');

    const ctbRoutesRaw = readJson<CompactCtbRoute[]>('ctb/routes.json');
    const ctbStopsRaw = readJson<Record<string, CompactStop>>('ctb/stops.json');
    const ctbRouteStops = readJson<Record<string, string[]>>('ctb/route-stops.json');

    const busFares = readJson<BusFaresCatalog>('fares/bus.json');
    const mtrFares = readJson<MatrixFaresCatalog>('fares/mtr.json');

    const kmbRoutes: KmbRoute[] = kmbRoutesRaw.map(([route, bound, serviceType, origEn, origTc, destEn, destTc]) => ({
        route,
        bound,
        serviceType,
        origEn,
        origTc,
        destEn,
        destTc,
        key: `${route}_${bound}_${serviceType}`,
    }));
    const kmbStops: Record<string, KmbStop> = {};
    for (const [id, [nameEn, nameTc, lat, lng]] of Object.entries(kmbStopsRaw)) {
        kmbStops[id] = { id, nameEn, nameTc, lat, lng };
    }

    const ctbRoutes: CtbRoute[] = ctbRoutesRaw.map(([route, origEn, origTc, destEn, destTc]) => ({
        route,
        origEn,
        origTc,
        destEn,
        destTc,
    }));
    const ctbStops: Record<string, CtbStop> = {};
    for (const [id, [nameEn, nameTc, lat, lng]] of Object.entries(ctbStopsRaw)) {
        ctbStops[id] = { id, nameEn, nameTc, lat, lng };
    }

    return {
        kmbRoutes,
        kmbStops,
        kmbRouteStops,
        ctbRoutes,
        ctbStops,
        ctbRouteStops,
        busFares,
        mtrFares,
    };
}

describe('plannerCore — pure unit tests', () => {
    it('estimates walking distance and honest min–max time range from haversine distance', () => {
        const short = estimateWalkLeg(0.5);
        expect(short.isEstimate).toBe(true);
        expect(short.estimatedMeters).toBe(Math.round(0.5 * PLANNER_CONFIG.WALK_ROUTE_FACTOR * 1000));
        expect(short.minMinutes).toBeGreaterThanOrEqual(1);
        expect(short.maxMinutes).toBeGreaterThan(short.minMinutes);

        const tiny = estimateWalkLeg(0.005);
        expect(tiny.estimatedMeters).toBe(0);
        expect(tiny.displayMinutes).toBe(0);
    });

    it('shows direct walking option only when distance <= MAX_DIRECT_WALK_KM and > SAME_POINT_THRESHOLD_KM', () => {
        const a: PlannerPlace = { id: 'a', kind: 'mtr', nameEn: 'Jordan', nameTc: '佐敦', lat: 22.305, lng: 114.1719 };
        const near: PlannerPlace = { id: 'b', kind: 'stop', nameEn: 'Star Ferry', nameTc: '尖沙咀碼頭', lat: 22.2939, lng: 114.1695 };
        const far: PlannerPlace = { id: 'c', kind: 'mtr', nameEn: 'Sai Wan Ho', nameTc: '西灣河', lat: 22.2814, lng: 114.2221 };

        const walkNear = buildDirectWalkOption(a, near);
        expect(walkNear).not.toBeNull();
        expect(walkNear?.fareHkd).toBe(0);
        expect(walkNear?.totalMinHigh).toBeGreaterThan(walkNear!.totalMinLow);

        expect(buildDirectWalkOption(a, far)).toBeNull();
        expect(buildDirectWalkOption(a, a)).toBeNull();
    });

    it('selects candidate bus stops within primary radius and falls back when empty', () => {
        const stops: Record<string, KmbStop> = {
            S_CLOSE: { id: 'S_CLOSE', nameEn: 'Close', nameTc: '近', lat: 22.3005, lng: 114.17 },
            S_MID: { id: 'S_MID', nameEn: 'Mid', nameTc: '中', lat: 22.3075, lng: 114.17 }, // ~0.83 km
            S_FAR: { id: 'S_FAR', nameEn: 'Far', nameTc: '遠', lat: 22.35, lng: 114.17 },
        };

        const primary = findCandidateBusStops(22.3, 114.17, stops, 0.5, 1.0, 10);
        expect(primary.map((s) => s.id)).toEqual(['S_CLOSE']);

        const fallback = findCandidateBusStops(22.3, 114.17, { S_MID: stops.S_MID, S_FAR: stops.S_FAR }, 0.5, 1.0, 10);
        expect(fallback.map((s) => s.id)).toEqual(['S_MID']);
    });

    it('matches only forward-direction direct bus routes, deduplicates joint KMB·CTB, and resolves segmented fares', () => {
        const stops: Record<string, KmbStop> = {
            O1: { id: 'O1', nameEn: 'Origin Stop', nameTc: '起點站', lat: 22.2814, lng: 114.2221 },
            M1: { id: 'M1', nameEn: 'Mid Stop', nameTc: '中途站', lat: 22.295, lng: 114.22 },
            D1: { id: 'D1', nameEn: 'Dest Stop', nameTc: '終點站', lat: 22.3153, lng: 114.219 },
        };
        const ctbStops: Record<string, CtbStop> = {
            C_O1: { id: 'C_O1', nameEn: 'Origin Stop', nameTc: '起點站', lat: 22.2814, lng: 114.2221 },
            C_D1: { id: 'C_D1', nameEn: 'Dest Stop', nameTc: '終點站', lat: 22.3153, lng: 114.219 },
        };

        const catalog: PlannerCatalogData = {
            kmbRoutes: [
                { route: '606', bound: 'O', serviceType: '1', origEn: 'SIU SAI WAN', origTc: '小西灣', destEn: 'CHOI WAN', destTc: '彩雲', key: '606_O_1' },
                // Reverse direction should NOT match (dest appears before origin)
                { route: '606', bound: 'I', serviceType: '1', origEn: 'CHOI WAN', origTc: '彩雲', destEn: 'SIU SAI WAN', destTc: '小西灣', key: '606_I_1' },
            ],
            kmbStops: stops,
            kmbRouteStops: {
                '606_O_1': ['PREV_1', 'O1', 'M1', 'D1'],
                '606_I_1': ['D1', 'M1', 'O1'],
            },
            ctbRoutes: [
                { route: '606', origEn: 'SIU SAI WAN', origTc: '小西灣', destEn: 'CHOI WAN', destTc: '彩雲' },
            ],
            ctbStops,
            ctbRouteStops: {
                '606_O': ['C_O1', 'C_D1'],
            },
            busFares: {
                kmb: { '606': { '1': [[1, 12.9], [2, 7.7]], '2': [[1, 12.9]] } },
                ctb: { '606': { '1': [[1, 12.9], [2, 7.7]] } },
                nlb: {},
                mtrBus: {},
                gmb: {},
            },
        };

        const origin: PlannerPlace = { id: 'o', kind: 'stop', nameEn: 'O', nameTc: 'O', lat: 22.2814, lng: 114.2221 };
        const dest: PlannerPlace = { id: 'd', kind: 'stop', nameEn: 'D', nameTc: 'D', lat: 22.3153, lng: 114.219 };

        const { options } = findDirectBusOptions(origin, dest, catalog);
        expect(options).toHaveLength(1);
        expect(options[0].routeCode).toBe('606');
        expect(options[0].bound).toBe('O');
        expect(options[0].isJointKmbCtb).toBe(true);
        expect(options[0].boardStopSeq).toBe(2);
        // Segmented fare at stop seq 2 is $7.7 (not full fare $12.9)
        expect(options[0].fareHkd).toBe(7.7);
        expect(options[0].stopsCount).toBe(2);
    });

    it('sorts cleanly by fastest, cheapest, and least-walking, and penalizes no-departures routes', () => {
        const baseCatalog: PlannerCatalogData = {
            kmbRoutes: [
                { route: 'A1', bound: 'O', serviceType: '1', origEn: 'A', origTc: 'A', destEn: 'B', destTc: 'B', key: 'A1_O_1' },
                { route: 'B2', bound: 'O', serviceType: '1', origEn: 'A', origTc: 'A', destEn: 'B', destTc: 'B', key: 'B2_O_1' },
            ],
            kmbStops: {
                S1: { id: 'S1', nameEn: 'Near Start', nameTc: '近起點', lat: 22.3051, lng: 114.1719 },
                S2: { id: 'S2', nameEn: 'Farther Start', nameTc: '稍遠起點', lat: 22.3085, lng: 114.1719 }, // ~390m walk
                E1: { id: 'E1', nameEn: 'Near End', nameTc: '近終點', lat: 22.294, lng: 114.1695 },
            },
            kmbRouteStops: {
                'A1_O_1': ['S1', 'E1'],
                'B2_O_1': ['S2', 'E1'],
            },
            ctbRoutes: [],
            ctbStops: {},
            ctbRouteStops: {},
            busFares: { kmb: { A1: 8.6, B2: 5.1 }, ctb: {}, nlb: {}, mtrBus: {}, gmb: {} },
        };

        const origin: PlannerPlace = { id: 'o', kind: 'stop', nameEn: 'Jordan', nameTc: '佐敦', lat: 22.305, lng: 114.1719 };
        const dest: PlannerPlace = { id: 'd', kind: 'stop', nameEn: 'Star Ferry', nameTc: '尖沙咀碼頭', lat: 22.294, lng: 114.1695 };

        const { options } = findDirectBusOptions(origin, dest, baseCatalog);
        const a1Live = applyLiveEtaToOption(options.find((o) => o.routeCode === 'A1')!, {
            status: 'live',
            nextMinutes: 3,
            nextLabelEn: '3 min',
            nextLabelTc: '3 分鐘',
        });
        const b2NoDep = applyLiveEtaToOption(options.find((o) => o.routeCode === 'B2')!, {
            status: 'no-departures',
        });
        const walk = buildDirectWalkOption(origin, dest)!;

        // Cheapest: Walk ($0) < B2 ($5.1) < A1 ($8.6)
        const byCheap = sortPlannerOptions([a1Live, b2NoDep, walk], 'cheapest');
        expect(byCheap.map((o) => o.routeCode ?? 'WALK')).toEqual(['WALK', 'B2', 'A1']);

        // Least walking: A1 (~0m) < B2 (~500m) < WALK (~1.5km)
        const byWalk = sortPlannerOptions([walk, b2NoDep, a1Live], 'least-walking');
        expect(byWalk.map((o) => o.routeCode ?? 'WALK')).toEqual(['A1', 'B2', 'WALK']);

        // Fastest: active A1 beats off-hours B2
        const byFast = sortPlannerOptions([b2NoDep, a1Live], 'fastest');
        expect(byFast[0].routeCode).toBe('A1');
    });

    it('degrades gracefully when live ETA is unavailable (offline/API error) without inventing a departure', () => {
        const opt = buildDirectWalkOption(
            { id: 'o', kind: 'stop', nameEn: 'A', nameTc: 'A', lat: 22.3, lng: 114.17 },
            { id: 'd', kind: 'stop', nameEn: 'B', nameTc: 'B', lat: 22.305, lng: 114.17 }
        )!;
        const busLike = {
            ...opt,
            id: 'bus:KMB:1:O:1',
            kind: 'bus' as const,
            operator: 'KMB' as const,
            routeCode: '1',
            rideMinLow: 6,
            rideMinHigh: 10,
            totalWalkMinLow: 2,
            totalWalkMinHigh: 3,
        };
        const degraded = applyLiveEtaToOption(busLike, { status: 'unavailable' });
        expect(degraded.liveEta.status).toBe('unavailable');
        expect(degraded.totalMinLow).toBe(2 + PLANNER_CONFIG.BUS_FALLBACK_WAIT_MIN_LOW + 6);
        expect(degraded.totalMinHigh).toBe(3 + PLANNER_CONFIG.BUS_FALLBACK_WAIT_MIN_HIGH + 10);
    });
});

describe('plannerMtr — graph, interchanges & ETA direction matching', () => {
    it('routes direct same-line MTR journey (JOR -> TST) with 0 interchanges', () => {
        const journey = findMtrJourney('JOR', 'TST');
        expect(journey).not.toBeNull();
        expect(journey?.legs).toHaveLength(1);
        expect(journey?.legs[0].lineCode).toBe('TWL');
        expect(journey?.totalStops).toBe(1);
        expect(journey?.interchangeCount).toBe(0);
    });

    it('routes multi-line cross-harbour MTR journey (SWH -> NTK) via QUB and YAT', () => {
        const journey = findMtrJourney('SWH', 'NTK');
        expect(journey).not.toBeNull();
        expect(journey?.legs.map((l) => l.lineCode)).toEqual(['ISL', 'TKL', 'KTL']);
        expect(journey?.interchangeCodes).toEqual(['QUB', 'YAT']);
        expect(journey?.rideMinHigh).toBeGreaterThan(journey!.rideMinLow);
    });

    it('supports walking-link interchange (CEN <-> HOK) for Central -> Tung Chung', () => {
        const journey = findMtrJourney('CEN', 'TUC');
        expect(journey).not.toBeNull();
        expect(journey?.hasLinkTransfer).toBe(true);
        expect(journey?.legs.some((l) => l.lineCode === 'TCL')).toBe(true);
    });

    it('selects matching MTR direction ETAs regardless of UP/DOWN orientation', () => {
        const journey = findMtrJourney('SWH', 'QUB')!;
        const leg = journey.legs[0]; // ISL SWH -> QUB (towards KET)
        const selected = selectMtrLegEtas(
            [{ id: '1', destination: 'CHW', time: '12:05', tti: '2 min', ttiMinutes: 2 }],
            [{ id: '2', destination: 'KET', time: '12:06', tti: '3 min', ttiMinutes: 3 }],
            leg
        );
        expect(selected).toHaveLength(1);
        expect(selected[0].destination).toBe('KET');
    });
});

describe('plannerCore — Fix Round 1 regression tests (night/peak, airport, direct walk)', () => {
    const DAYTIME_HKT = new Date('2027-01-02T06:00:00Z'); // 14:00 HKT
    const NIGHTTIME_HKT = new Date('2027-01-02T18:00:00Z'); // 02:00 HKT

    it('detects HKT night hours, night routes, airport routes, and peak suffixes accurately', () => {
        expect(isHongKongNightHours(DAYTIME_HKT)).toBe(false);
        expect(isHongKongNightHours(NIGHTTIME_HKT)).toBe(true);

        expect(isNightRouteCode('N21')).toBe(true);
        expect(isNightRouteCode('N21A')).toBe(true);
        expect(isNightRouteCode('NA20')).toBe(true);
        expect(isNightRouteCode('1A')).toBe(false);

        expect(isAirportRouteCode('A22')).toBe(true);
        expect(isAirportRouteCode('NA29')).toBe(true);
        expect(isAirportRouteCode('11B')).toBe(false);

        expect(isPeakSuffixRouteCode('234P')).toBe(true);
        expect(isPeakSuffixRouteCode('271P')).toBe(true);
        expect(isPeakSuffixRouteCode('8P')).toBe(false); // single-digit trunk route
        expect(isPeakSuffixRouteCode('1A')).toBe(false);

        expect(
            isAirportRelatedPlace({
                id: 'mtr:AIR',
                kind: 'mtr',
                nameEn: 'Airport Station',
                nameTc: '機場站',
                lat: 22.3155,
                lng: 113.9356,
                mtrCode: 'AIR',
            })
        ).toBe(true);
        expect(
            isAirportRelatedPlace({
                id: 'mtr:NTK',
                kind: 'mtr',
                nameEn: 'Ngau Tau Kok Station',
                nameTc: '牛頭角站',
                lat: 22.3153,
                lng: 114.219,
                mtrCode: 'NTK',
            })
        ).toBe(false);
    });
});

describe('plannerCore — acceptance scenarios against real public/data catalogs', () => {
    const catalog = loadRealCatalogFixture();
    const places = buildPlannerPlaceIndex(catalog.kmbStops, catalog.ctbStops);
    const DAYTIME_HKT = new Date('2027-01-02T06:00:00Z'); // 14:00 HKT
    const NIGHTTIME_HKT = new Date('2027-01-02T18:00:00Z'); // 02:00 HKT

    it('Acceptance #1 + Defect 2: Ngau Tau Kok Station -> Kai Tak Arena has MTR & 11B and NO A* airport routes', () => {
        const ntk = searchPlannerPlaces(places, 'Ngau Tau Kok Station')[0];
        const kaiTak = searchPlannerPlaces(places, 'Kai Tak Arena')[0];
        expect(ntk?.mtrCode).toBe('NTK');
        expect(kaiTak).toBeDefined();

        const result = planDirectJourneys(ntk, kaiTak, catalog, 'fastest', DAYTIME_HKT);
        expect(result.status).toBe('ok');
        expect(result.options.length).toBeGreaterThan(0);

        // Defect 2: No A* / A22 airport express bus on a short urban Kowloon trip
        expect(result.options.some((o) => isAirportRouteCode(o.routeCode))).toBe(false);

        // MTR and 11B remain present with accurate fares
        const mtr = result.options.find((o) => o.kind === 'mtr');
        const bus11b = result.options.find((o) => o.routeCode === '11B');
        expect(mtr?.fareHkd).toBe(7.4);
        expect(bus11b?.fareHkd).toBe(5.8);

        const transitOptions = result.options.filter((o) => o.kind !== 'walk');
        for (const opt of transitOptions) {
            expect(opt.walkToBoard.isEstimate).toBe(true);
            expect(opt.walkFromAlight?.isEstimate).toBe(true);
            expect(opt.totalMinHigh).toBeGreaterThan(opt.totalMinLow);
            expect(opt.fareHkd).toBeDefined();
            expect(opt.fareHkd!).toBeGreaterThan(0);
        }
    });

    it('Defect 2: journeys to/from Hong Kong International Airport still surface A* airport routes', () => {
        const ntk = searchPlannerPlaces(places, 'Ngau Tau Kok Station')[0];
        const airport = searchPlannerPlaces(places, 'Airport Station')[0];
        expect(ntk?.mtrCode).toBe('NTK');
        expect(airport?.mtrCode).toBe('AIR');

        const result = planDirectJourneys(ntk, airport, catalog, 'fastest', DAYTIME_HKT);
        expect(result.status).toBe('ok');
        expect(result.options.some((o) => o.routeCode === 'A22')).toBe(true);
    });

    it('Acceptance #2: Sai Wan Ho Station -> Ngau Tau Kok Station shows cross-harbour options & NO walk card', () => {
        const swh = searchPlannerPlaces(places, 'Sai Wan Ho Station')[0];
        const ntk = searchPlannerPlaces(places, 'Ngau Tau Kok Station')[0];
        expect(swh?.mtrCode).toBe('SWH');
        expect(ntk?.mtrCode).toBe('NTK');

        const result = planDirectJourneys(swh, ntk, catalog, 'fastest', DAYTIME_HKT);
        expect(result.status).toBe('ok');
        expect(result.options.some((o) => o.kind === 'walk')).toBe(false);
        expect(result.options.some((o) => o.kind === 'mtr')).toBe(true);
        // Direct cross-harbour buses (e.g. 606) should be matched and deduplicated
        const busOptions = result.options.filter((o) => o.kind === 'bus');
        expect(busOptions.length).toBeGreaterThan(0);
        expect(busOptions.some((b) => b.routeCode === '606')).toBe(true);
        const routeCodes = busOptions.map((b) => b.routeCode);
        expect(new Set(routeCodes).size).toBe(routeCodes.length);
    });

    it('Acceptance #3 + Defects 1 & 3: Jordan -> Star Ferry daytime static has no N* in top 3 and Walk in top half; night-time allows N21/N21A', () => {
        const jor = searchPlannerPlaces(places, 'Jordan Station')[0];
        const starFerry = searchPlannerPlaces(places, 'Tsim Sha Tsui Star Ferry')[0];
        expect(jor?.mtrCode).toBe('JOR');
        expect(starFerry).toBeDefined();

        // Daytime static ranking (14:00 HKT)
        const daytime = planDirectJourneys(jor, starFerry, catalog, 'fastest', DAYTIME_HKT);
        expect(daytime.status).toBe('ok');

        // Defect 1: top 3 during daytime contains NO overnight N* route
        const top3 = daytime.options.slice(0, 3);
        expect(top3.some((o) => isNightRouteCode(o.routeCode))).toBe(false);

        // Defect 3: Direct walking ranks in the top half of results (competes fairly, not last)
        const walkIdx = daytime.options.findIndex((o) => o.kind === 'walk');
        expect(walkIdx).toBeGreaterThanOrEqual(0);
        expect(walkIdx).toBeLessThan(Math.ceil(daytime.options.length / 2));
        expect(daytime.options[walkIdx].fareHkd).toBe(0);

        const buses = daytime.options.filter((o) => o.kind === 'bus');
        expect(buses.some((b) => ['1', '1A', '2', '6', '7'].includes(b.routeCode ?? ''))).toBe(true);

        // Night-time static ranking (02:00 HKT): overnight routes N21 / N21A can surface near the top
        const nighttime = planDirectJourneys(jor, starFerry, catalog, 'fastest', NIGHTTIME_HKT);
        expect(nighttime.status).toBe('ok');
        expect(nighttime.options.slice(0, 5).some((o) => o.routeCode === 'N21' || o.routeCode === 'N21A')).toBe(true);
    });

    it('Acceptance #4: Same origin/destination and out-of-coverage origin return honest empty states without crashing', () => {
        const ntk = searchPlannerPlaces(places, 'Ngau Tau Kok Station')[0];
        const sameRes = planDirectJourneys(ntk, ntk, catalog);
        expect(sameRes.status).toBe('same-place');
        expect(sameRes.options).toEqual([]);

        const middleOfSea: PlannerPlace = {
            id: 'sea',
            kind: 'gps',
            nameEn: 'South China Sea',
            nameTc: '南海',
            lat: 21.8,
            lng: 114.6,
        };
        const noStops = planDirectJourneys(middleOfSea, ntk, catalog);
        expect(noStops.status).toBe('no-options');
        expect(noStops.hasNearbyOriginStops).toBe(false);
        expect(noStops.options).toEqual([]);
        expect(findCandidateMtrStations(middleOfSea.lat, middleOfSea.lng)).toEqual([]);
    });
});
