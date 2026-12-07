import { describe, it, expect, vi, beforeEach } from 'vitest';
import { normalizeKmbEta, fetchKmbEta, fetchKmbStopEta } from './kmbApi';
import type { RawKmbEtaResponse } from '../types/api';

describe('normalizeKmbEta', () => {
    it('normalizes live KMB departures with HKT time and minutes', () => {
        const payload: RawKmbEtaResponse = {
            generated_timestamp: '2026-12-07T19:00:00+08:00',
            data: [
                {
                    co: 'KMB',
                    route: '1A',
                    dir: 'O',
                    service_type: 1,
                    seq: 5,
                    dest_en: 'STAR FERRY',
                    dest_tc: '尖沙咀碼頭',
                    eta_seq: 1,
                    eta: '2026-12-07T19:05:00+08:00',
                    rmk_en: '',
                    rmk_tc: '',
                    data_timestamp: '2026-12-07T19:00:00+08:00',
                },
                {
                    co: 'KMB',
                    route: '1A',
                    dir: 'O',
                    service_type: 1,
                    seq: 5,
                    dest_en: 'STAR FERRY',
                    dest_tc: '尖沙咀碼頭',
                    eta_seq: 2,
                    eta: '2026-12-07T19:15:00+08:00',
                    rmk_en: 'Scheduled Bus',
                    rmk_tc: '原定班次',
                    data_timestamp: '2026-12-07T19:00:00+08:00',
                },
                {
                    co: 'KMB',
                    route: '1A',
                    dir: 'I',
                    service_type: 1,
                    seq: 5,
                    dest_en: 'SAU MAU PING',
                    dest_tc: '中秀茂坪',
                    eta_seq: 1,
                    eta: '2026-12-07T19:03:00+08:00',
                    data_timestamp: '2026-12-07T19:00:00+08:00',
                },
            ],
        };

        const en = normalizeKmbEta(payload, 'EN', { bound: 'O', route: '1A' });
        expect(en.etas).toHaveLength(2);
        expect(en.etas[0].destination).toBe('STAR FERRY');
        expect(en.etas[0].time).toBe('19:05');
        expect(en.etas[0].ttiMinutes).toBe(5);
        expect(en.etas[0].isScheduled).toBe(false);
        expect(en.etas[1].isScheduled).toBe(true);
        expect(en.etas[1].remark).toBe('Scheduled Bus');

        const tc = normalizeKmbEta(payload, 'TC', { bound: 'O', route: '1A' });
        expect(tc.etas[0].destination).toBe('尖沙咀碼頭');
        expect(tc.etas[0].tti).toBe('5 分鐘');
        expect(tc.etas[1].isScheduled).toBe(true);
    });

    it('marks 0-minute arrivals as ARRIVING and skips null ETAs without remarks', () => {
        const payload: RawKmbEtaResponse = {
            generated_timestamp: '2026-12-07T19:00:00+08:00',
            data: [
                {
                    route: '2A',
                    dir: 'O',
                    dest_en: 'MEI FOO',
                    dest_tc: '美孚',
                    eta_seq: 1,
                    eta: '2026-12-07T19:00:10+08:00',
                    data_timestamp: '2026-12-07T19:00:00+08:00',
                },
                {
                    route: '2A',
                    dir: 'O',
                    dest_en: 'MEI FOO',
                    dest_tc: '美孚',
                    eta_seq: 2,
                    eta: null,
                    rmk_en: '',
                },
                {
                    route: '2A',
                    dir: 'O',
                    dest_en: 'MEI FOO',
                    dest_tc: '美孚',
                    eta_seq: 3,
                    eta: null,
                    rmk_en: 'The final bus has departed',
                },
            ],
        };

        const result = normalizeKmbEta(payload, 'EN');
        expect(result.etas).toHaveLength(2);
        expect(result.etas[0].status).toBe('ARRIVING');
        expect(result.etas[0].ttiMinutes).toBe(0);
        expect(result.etas[1].tti).toBe('The final bus has departed');
        expect(result.etas[1].time).toBe('');
    });
});

describe('fetchKmbEta & fetchKmbStopEta', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it('fetches route-level KMB ETA from data.etabus.gov.hk', async () => {
        const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(JSON.stringify({
                generated_timestamp: '2026-12-07T19:00:00+08:00',
                data: [
                    {
                        route: '1A',
                        dir: 'O',
                        dest_en: 'STAR FERRY',
                        dest_tc: '尖沙咀碼頭',
                        eta_seq: 1,
                        eta: '2026-12-07T19:04:00+08:00',
                        data_timestamp: '2026-12-07T19:00:00+08:00',
                    },
                ],
            }), { status: 200 })
        );

        const res = await fetchKmbEta('STOP123', '1A', '1', 'O', 'EN');
        expect(mockFetch).toHaveBeenCalledWith(
            'https://data.etabus.gov.hk/v1/transport/kmb/eta/STOP123/1A/1',
            expect.objectContaining({ mode: 'cors' })
        );
        expect(res.etas).toHaveLength(1);
        expect(res.etas[0].ttiMinutes).toBe(4);
    });

    it('fetches stop-wide KMB ETA for Nearby stop lookups', async () => {
        const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(JSON.stringify({
                generated_timestamp: '2026-12-07T19:00:00+08:00',
                data: [
                    { route: '1A', dir: 'O', dest_en: 'STAR FERRY', eta_seq: 1, eta: '2026-12-07T19:03:00+08:00', data_timestamp: '2026-12-07T19:00:00+08:00' },
                    { route: '6', dir: 'O', dest_en: 'STAR FERRY', eta_seq: 1, eta: '2026-12-07T19:07:00+08:00', data_timestamp: '2026-12-07T19:00:00+08:00' },
                ],
            }), { status: 200 })
        );

        const res = await fetchKmbStopEta('STOP999', 'EN');
        expect(mockFetch).toHaveBeenCalledWith(
            'https://data.etabus.gov.hk/v1/transport/kmb/stop-eta/STOP999',
            expect.objectContaining({ mode: 'cors' })
        );
        expect(res.etas).toHaveLength(2);
    });
});
