import { describe, it, expect } from 'vitest';
import { API_ENDPOINTS, QUERY_CONFIG, TRANSPORT_MODES, TAB_IDS } from '../constants/config';

// ── API_ENDPOINTS ─────────────────────────────────────────────────────────────

describe('API_ENDPOINTS', () => {
    it('MTR URL matches the live government endpoint', () => {
        expect(API_ENDPOINTS.MTR).toBe(
            'https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php'
        );
    });

    it('LRT URL matches the live government endpoint', () => {
        expect(API_ENDPOINTS.LRT).toBe(
            'https://rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule'
        );
    });

    it('BUS URL matches the live government endpoint', () => {
        expect(API_ENDPOINTS.BUS).toBe(
            'https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule'
        );
    });

    it('KMB, CTB, GMB, and NLB URLs match live government endpoints', () => {
        expect(API_ENDPOINTS.KMB).toBe('https://data.etabus.gov.hk/v1/transport/kmb');
        expect(API_ENDPOINTS.CTB).toBe('https://rt.data.gov.hk/v2/transport/citybus');
        expect(API_ENDPOINTS.GMB).toBe('https://data.etagmb.gov.hk');
        expect(API_ENDPOINTS.NLB).toBe('https://rt.data.gov.hk/v2/transport/nlb');
    });

    it('MTR family endpoints share the same base domain', () => {
        const base = 'https://rt.data.gov.hk/v1/transport/mtr';
        expect(API_ENDPOINTS.MTR.startsWith(base)).toBe(true);
        expect(API_ENDPOINTS.LRT.startsWith(base)).toBe(true);
        expect(API_ENDPOINTS.BUS.startsWith(base)).toBe(true);
    });
});

// ── QUERY_CONFIG ─────────────────────────────────────────────────────────────

describe('QUERY_CONFIG', () => {
    it('REFETCH_INTERVAL is 30 seconds (30000 ms)', () => {
        expect(QUERY_CONFIG.REFETCH_INTERVAL).toBe(30000);
    });

    it('STALE_TIME is 15 seconds (15000 ms)', () => {
        expect(QUERY_CONFIG.STALE_TIME).toBe(15000);
    });

    it('STALE_TIME is less than REFETCH_INTERVAL (otherwise data is always fresh)', () => {
        expect(QUERY_CONFIG.STALE_TIME).toBeLessThan(QUERY_CONFIG.REFETCH_INTERVAL);
    });
});

// ── TRANSPORT_MODES ───────────────────────────────────────────────────────────

describe('TRANSPORT_MODES', () => {
    it('contains MTR, LRT, BUS, KMB, CTB, GMB, and NLB', () => {
        expect(TRANSPORT_MODES.MTR).toBe('MTR');
        expect(TRANSPORT_MODES.LRT).toBe('LRT');
        expect(TRANSPORT_MODES.BUS).toBe('BUS');
        expect(TRANSPORT_MODES.KMB).toBe('KMB');
        expect(TRANSPORT_MODES.CTB).toBe('CTB');
        expect(TRANSPORT_MODES.GMB).toBe('GMB');
        expect(TRANSPORT_MODES.NLB).toBe('NLB');
    });

    it('contains 7 modes (MTR, LRT, BUS, KMB, CTB, GMB, NLB)', () => {
        expect(Object.keys(TRANSPORT_MODES)).toHaveLength(7);
    });
});

// ── TAB_IDS ───────────────────────────────────────────────────────────────────

describe('TAB_IDS', () => {
    it('contains scalable navigation tab IDs', () => {
        expect(TAB_IDS.TRANSIT).toBe('TRANSIT');
        expect(TAB_IDS.NEARBY).toBe('NEARBY');
        expect(TAB_IDS.FAV).toBe('FAV');
        expect(TAB_IDS.SETTINGS).toBe('SETTINGS');
    });

    it('contains exactly 4 bottom-nav tabs', () => {
        expect(Object.keys(TAB_IDS)).toHaveLength(4);
    });
});
