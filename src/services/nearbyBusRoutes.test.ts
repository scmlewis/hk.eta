import { describe, it, expect } from 'vitest';
import { buildStopToRoutesIndex, computeNearbyKmbRoutes } from './nearbyBusRoutes';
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
});
