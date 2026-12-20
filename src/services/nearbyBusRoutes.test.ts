import { describe, it, expect } from 'vitest';
import {
    buildStopToRoutesIndex,
    computeNearbyKmbRoutes,
    findNearestReachableStop,
    MAX_ROUTE_REACH_KM,
} from './nearbyBusRoutes';
import type { KmbRoute, KmbStop } from './kmbCatalog';

describe('nearbyBusRoutes', () => {
    it('deduplicates nearby bus routes by (route, bound), keeping closest physical stop', () => {
        const routes: KmbRoute[] = [
            { route: '102', bound: 'O', serviceType: '1', origEn: 'SHAU KEI WAN', origTc: '筲箕灣', destEn: 'MEI FOO', destTc: '美孚', key: '102_O_1' },
            { route: '106', bound: 'O', serviceType: '1', origEn: 'SIU SAI WAN', origTc: '小西灣', destEn: 'WONG TAI SIN', destTc: '黃大仙', key: '106_O_1' },
        ];
        const stops: Record<string, KmbStop> = {
            STOP_NEAR: { id: 'STOP_NEAR', nameEn: 'HOI AN STREET', nameTc: '海晏街', lat: 22.2815, lng: 114.222 },
            STOP_NEXT: { id: 'STOP_NEXT', nameEn: 'SAI WAN HO CIVIC CENTRE', nameTc: '西灣河文娛中心', lat: 22.2825, lng: 114.221 },
            STOP_FAR: { id: 'STOP_FAR', nameEn: 'CENTRAL', nameTc: '中環', lat: 22.282, lng: 114.158 },
        };
        const routeStops = {
            '102_O_1': ['STOP_NEAR', 'STOP_NEXT'],
            '106_O_1': ['STOP_NEXT', 'STOP_FAR'],
        };

        const index = buildStopToRoutesIndex(routes, routeStops);
        const nearby = computeNearbyKmbRoutes(22.2814, 114.222, stops, index, new Set(['102', '106']));

        expect(nearby).toHaveLength(2);
        // 102 serves both STOP_NEAR and STOP_NEXT — should keep only STOP_NEAR
        const r102 = nearby.find((r) => r.route === '102');
        expect(r102?.stopId).toBe('STOP_NEAR');
        expect(r102?.isJointKmbCtb).toBe(true);
        // 106 serves STOP_NEXT
        const r106 = nearby.find((r) => r.route === '106');
        expect(r106?.stopId).toBe('STOP_NEXT');
    });

    it('marks a route as out of reach when its closest stop exceeds MAX_ROUTE_REACH_KM', () => {
        const tswStops = [
            { id: 'TSW_1', lat: 22.4586, lng: 114.0021 },
            { id: 'TSW_2', lat: 22.4622, lng: 114.0048 },
        ];
        // User is in Sai Wan Ho (~29 km from Tin Shui Wai)
        const outOfReach = findNearestReachableStop(22.2814, 114.222, tswStops, MAX_ROUTE_REACH_KM);
        expect(outOfReach).not.toBeNull();
        expect(outOfReach?.withinReach).toBe(false);
        expect(outOfReach!.distKm).toBeGreaterThan(20);

        // User is right next to TSW_1
        const reachable = findNearestReachableStop(22.459, 114.0025, tswStops, MAX_ROUTE_REACH_KM);
        expect(reachable?.withinReach).toBe(true);
        expect(reachable?.stop.id).toBe('TSW_1');
        expect(reachable!.distKm).toBeLessThan(0.2);
    });

    it('does not return far routes when strict radius options exclude them', () => {
        const routes: KmbRoute[] = [
            { route: '102', bound: 'O', serviceType: '1', origEn: 'SHAU KEI WAN', origTc: '筲箕灣', destEn: 'MEI FOO', destTc: '美孚', key: '102_O_1' },
        ];
        const stops: Record<string, KmbStop> = {
            STOP_800M: { id: 'STOP_800M', nameEn: 'QUARRY BAY', nameTc: '鰂魚涌', lat: 22.2886, lng: 114.222 },
        };
        const index = buildStopToRoutesIndex(routes, { '102_O_1': ['STOP_800M'] });
        const strict = computeNearbyKmbRoutes(22.2814, 114.222, stops, index, new Set(), {
            primaryRadiusKm: 0.25,
            fallbackRadiusKm: 0.25,
        });
        expect(strict).toHaveLength(0);
    });
});
