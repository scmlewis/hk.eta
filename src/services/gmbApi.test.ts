import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    normalizeGmbEta,
    fetchGmbEta,
    loadGmbRoutes,
    fetchGmbRouteVariants,
    fetchGmbRouteStops,
    resetGmbCatalogCache,
} from './gmbApi';
import type { RawGmbEtaResponse } from '../types/api';

describe('gmbApi', () => {
    beforeEach(() => {
        resetGmbCatalogCache();
        vi.restoreAllMocks();
    });

    it('normalizes live GMB ETAs and handles disabled/off-service responses', () => {
        const livePayload: RawGmbEtaResponse = {
            data: {
                enabled: true,
                stop_id: 20001234,
                eta: [
                    { eta_seq: 1, diff: 0, timestamp: '2026-12-07T20:00:00+08:00', remarks_en: null, remarks_tc: null },
                    { eta_seq: 2, diff: 8, timestamp: '2026-12-07T20:08:00+08:00', remarks_en: 'Scheduled', remarks_tc: '原定班次' },
                ],
            },
        };

        const en = normalizeGmbEta(livePayload, 'EN', { destination: 'Central', routeCode: '1' });
        expect(en.enabled).toBe(true);
        expect(en.etas).toHaveLength(2);
        expect(en.etas[0].id).toMatch(/^gmb-/);
        expect(en.etas[0].status).toBe('ARRIVING');
        expect(en.etas[1].time).toBe('20:08');
        expect(en.etas[1].isScheduled).toBe(true);

        const disabledPayload: RawGmbEtaResponse = {
            data: {
                enabled: false,
                description_en: 'Service hours ended',
                description_tc: '服務時間已過',
            },
        };
        const disabled = normalizeGmbEta(disabledPayload, 'TC');
        expect(disabled.enabled).toBe(false);
        expect(disabled.message).toBe('服務時間已過');
        expect(disabled.etas).toHaveLength(0);
    });

    it('fetches GMB routes, variants, stops, and live ETA', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
            const url = String(input);
            if (url.endsWith('data/gmb/routes.json')) {
                return Promise.resolve(new Response(JSON.stringify([['HKI', '1']]), { status: 200 }));
            }
            if (url.endsWith('/route/HKI/1')) {
                return Promise.resolve(new Response(JSON.stringify({
                    data: [{
                        route_id: 2000001,
                        description_en: 'Normal Route',
                        description_tc: '正常班次',
                        directions: [{ route_seq: 1, orig_en: 'Central', orig_tc: '中環', dest_en: 'The Peak', dest_tc: '山頂' }],
                    }],
                }), { status: 200 }));
            }
            if (url.endsWith('/route-stop/2000001/1')) {
                return Promise.resolve(new Response(JSON.stringify({
                    data: { route_stops: [{ stop_seq: 1, stop_id: 20001234, name_en: 'Central Station', name_tc: '中環站' }] },
                }), { status: 200 }));
            }
            if (url.endsWith('/eta/route-stop/2000001/1/1')) {
                return Promise.resolve(new Response(JSON.stringify({
                    data: { enabled: true, stop_id: 20001234, eta: [{ eta_seq: 1, diff: 4, timestamp: '2026-12-07T20:04:00+08:00' }] },
                }), { status: 200 }));
            }
            return Promise.resolve(new Response('Not found', { status: 404 }));
        });

        const routes = await loadGmbRoutes();
        expect(routes[0].key).toBe('HKI_1');

        const variants = await fetchGmbRouteVariants('HKI', '1');
        expect(variants[0].routeId).toBe(2000001);

        const stops = await fetchGmbRouteStops(2000001, 1);
        expect(stops[0].nameTc).toBe('中環站');

        const eta = await fetchGmbEta(2000001, 1, 1, 'TC', { destination: '山頂', routeCode: '1' });
        expect(eta.etas).toHaveLength(1);
        expect(eta.etas[0].tti).toBe('4 分鐘');
    });
});
