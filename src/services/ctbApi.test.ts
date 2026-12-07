import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    normalizeCtbEta,
    fetchCtbEta,
    loadCtbRoutes,
    fetchCtbRouteStops,
    resetCtbCatalogCache,
} from './ctbApi';
import type { RawCtbEtaResponse } from '../types/api';

describe('ctbApi', () => {
    beforeEach(() => {
        resetCtbCatalogCache();
        vi.restoreAllMocks();
    });

    it('normalizes Citybus ETA entries with direction filtering and HKT formatting', () => {
        const payload: RawCtbEtaResponse = {
            generated_timestamp: '2026-12-07T20:00:00+08:00',
            data: [
                {
                    co: 'CTB',
                    route: '101',
                    dir: 'O',
                    dest_en: 'KWUN TONG (YUE MAN SQUARE)',
                    dest_tc: '觀塘 (裕民坊)',
                    eta_seq: 1,
                    eta: '2026-12-07T20:06:00+08:00',
                    rmk_en: '',
                    rmk_tc: '',
                    data_timestamp: '2026-12-07T20:00:00+08:00',
                },
                {
                    co: 'CTB',
                    route: '101',
                    dir: 'I',
                    dest_en: 'KENNEDY TOWN',
                    dest_tc: '堅尼地城',
                    eta_seq: 1,
                    eta: '2026-12-07T20:02:00+08:00',
                    data_timestamp: '2026-12-07T20:00:00+08:00',
                },
            ],
        };

        const en = normalizeCtbEta(payload, 'EN', { bound: 'O', route: '101' });
        expect(en.etas).toHaveLength(1);
        expect(en.etas[0].id).toMatch(/^ctb-/);
        expect(en.etas[0].time).toBe('20:06');
        expect(en.etas[0].ttiMinutes).toBe(6);

        const tc = normalizeCtbEta(payload, 'TC', { bound: 'O', route: '101' });
        expect(tc.etas[0].destination).toBe('觀塘 (裕民坊)');
        expect(tc.etas[0].tti).toBe('6 分鐘');
    });

    it('fetches live Citybus ETA from rt.data.gov.hk', async () => {
        const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(JSON.stringify({
                generated_timestamp: '2026-12-07T20:00:00+08:00',
                data: [
                    {
                        route: '10',
                        dir: 'O',
                        dest_en: 'NORTH POINT FERRY PIER',
                        eta_seq: 1,
                        eta: '2026-12-07T20:03:00+08:00',
                        data_timestamp: '2026-12-07T20:00:00+08:00',
                    },
                ],
            }), { status: 200 })
        );

        const res = await fetchCtbEta('001234', '10', 'O', 'EN');
        expect(mockFetch).toHaveBeenCalledWith(
            'https://rt.data.gov.hk/v2/transport/citybus/eta/CTB/001234/10',
            expect.objectContaining({ mode: 'cors' })
        );
        expect(res.etas).toHaveLength(1);
        expect(res.etas[0].ttiMinutes).toBe(3);
    });

    it('lazy-loads Citybus routes and resolves route stops with stop names', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
            const url = String(input);
            if (url.endsWith('data/ctb/routes.json')) {
                return Promise.resolve(new Response(JSON.stringify([
                    ['10', 'Kennedy Town', '堅尼地城', 'North Point Ferry Pier', '北角碼頭'],
                ]), { status: 200 }));
            }
            if (url.endsWith('/route-stop/CTB/10/outbound')) {
                return Promise.resolve(new Response(JSON.stringify({
                    data: [{ seq: 1, stop: '001111' }],
                }), { status: 200 }));
            }
            if (url.endsWith('/stop/001111')) {
                return Promise.resolve(new Response(JSON.stringify({
                    data: { stop: '001111', name_en: 'Kennedy Town', name_tc: '堅尼地城', lat: '22.28', long: '114.12' },
                }), { status: 200 }));
            }
            return Promise.resolve(new Response('Not found', { status: 404 }));
        });

        const routes = await loadCtbRoutes();
        expect(routes).toHaveLength(1);
        expect(routes[0].route).toBe('10');

        const stops = await fetchCtbRouteStops('10', 'O');
        expect(stops).toHaveLength(1);
        expect(stops[0].nameTc).toBe('堅尼地城');
    });
});
