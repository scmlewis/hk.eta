import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    normalizeNlbEta,
    fetchNlbEta,
    loadNlbRoutes,
    fetchNlbRouteStops,
    resetNlbCatalogCache,
} from './nlbApi';
import type { RawNlbEtaResponse } from '../types/api';

describe('nlbApi', () => {
    beforeEach(() => {
        resetNlbCatalogCache();
        vi.restoreAllMocks();
    });

    it('normalizes NLB ETA entries with HKT formatting and noGPS scheduled detection', () => {
        const payload: RawNlbEtaResponse = {
            estimatedArrivals: [
                {
                    estimatedArrivalTime: '2026-12-07 21:05:00',
                    generateTime: '2026-12-07 21:00:00',
                    noGPS: '0',
                    routeVariantName: '',
                },
                {
                    estimatedArrivalTime: '2026-12-07 21:20:00',
                    generateTime: '2026-12-07 21:00:00',
                    noGPS: '1',
                    routeVariantName: 'Via Airport',
                },
            ],
            message: '',
        };

        const en = normalizeNlbEta(payload, 'EN', { destination: 'Tai O', routeNo: '11' });
        expect(en.etas).toHaveLength(2);
        expect(en.etas[0].id).toMatch(/^nlb-/);
        expect(en.etas[0].time).toBe('21:05');
        expect(en.etas[0].ttiMinutes).toBe(5);
        expect(en.etas[0].isScheduled).toBe(false);
        expect(en.etas[1].isScheduled).toBe(true);
        expect(en.etas[1].remark).toBe('Via Airport');

        const tc = normalizeNlbEta(payload, 'TC', { destination: '大澳', routeNo: '11' });
        expect(tc.etas[0].tti).toBe('5 分鐘');
    });

    it('fetches NLB routes, stops, and live ETAs', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
            const url = String(input);
            if (url.endsWith('data/nlb/routes.json')) {
                return Promise.resolve(new Response(JSON.stringify([
                    ['15', '11', 'Tung Chung Station > Tai O', '東涌站 > 大澳', 0, 0],
                ]), { status: 200 }));
            }
            if (url.includes('stop.php?action=list&routeId=15')) {
                return Promise.resolve(new Response(JSON.stringify({
                    stops: [{ stopId: '100', stopName_e: 'Tung Chung Station', stopName_c: '東涌站', latitude: '22.289', longitude: '113.941' }],
                }), { status: 200 }));
            }
            if (url.includes('stop.php?action=estimatedArrivals&routeId=15&stopId=100')) {
                return Promise.resolve(new Response(JSON.stringify({
                    estimatedArrivals: [{ estimatedArrivalTime: '2026-12-07 21:07:00', generateTime: '2026-12-07 21:00:00', noGPS: '0' }],
                }), { status: 200 }));
            }
            return Promise.resolve(new Response('Not found', { status: 404 }));
        });

        const routes = await loadNlbRoutes();
        expect(routes[0].routeNo).toBe('11');

        const stops = await fetchNlbRouteStops('15');
        expect(stops[0].nameTc).toBe('東涌站');

        const eta = await fetchNlbEta('15', '100', 'EN', { destination: 'Tai O', routeNo: '11' });
        expect(eta.etas).toHaveLength(1);
        expect(eta.etas[0].ttiMinutes).toBe(7);
    });
});
