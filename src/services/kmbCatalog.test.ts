import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    loadKmbRoutes,
    loadKmbStops,
    getKmbStopsForRoute,
    getCachedKmbStops,
    resetKmbCatalogCache,
} from './kmbCatalog';

describe('kmbCatalog lazy loader', () => {
    beforeEach(() => {
        resetKmbCatalogCache();
        vi.restoreAllMocks();
    });

    it('loads and parses compact KMB routes and caches the result', async () => {
        const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(JSON.stringify([
                ['1A', 'O', '1', 'SAU MAU PING', '中秀茂坪', 'STAR FERRY', '尖沙咀碼頭'],
            ]), { status: 200 })
        );

        const first = await loadKmbRoutes();
        const second = await loadKmbRoutes();

        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(first).toBe(second);
        expect(first[0]).toEqual({
            route: '1A',
            bound: 'O',
            serviceType: '1',
            origEn: 'SAU MAU PING',
            origTc: '中秀茂坪',
            destEn: 'STAR FERRY',
            destTc: '尖沙咀碼頭',
            key: '1A_O_1',
        });
    });

    it('resolves ordered stops for a route-direction key and populates stop cache', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
            const url = String(input);
            if (url.endsWith('route-stops.json')) {
                return Promise.resolve(new Response(JSON.stringify({
                    '1A_O_1': ['STOP_A', 'STOP_B'],
                }), { status: 200 }));
            }
            if (url.endsWith('stops.json')) {
                return Promise.resolve(new Response(JSON.stringify({
                    STOP_A: ['Stop A', '車站甲', 22.3, 114.17],
                    STOP_B: ['Stop B', '車站乙', 22.31, 114.18],
                }), { status: 200 }));
            }
            return Promise.resolve(new Response('Not found', { status: 404 }));
        });

        expect(getCachedKmbStops()).toBeNull();
        const stops = await getKmbStopsForRoute('1A_O_1');
        expect(stops).toHaveLength(2);
        expect(stops[0].nameTc).toBe('車站甲');
        expect(stops[1].id).toBe('STOP_B');
        expect(getCachedKmbStops()?.STOP_A.nameEn).toBe('Stop A');

        // Calling loadKmbStops now returns cached map immediately
        const cached = await loadKmbStops();
        expect(Object.keys(cached)).toEqual(['STOP_A', 'STOP_B']);
    });
});
