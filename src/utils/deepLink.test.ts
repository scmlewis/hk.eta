import { describe, it, expect } from 'vitest';
import { buildDeepLinkQuery, parseDeepLink } from './deepLink';

describe('deepLink helpers', () => {
    it('builds and parses MTR deep links', () => {
        const query = buildDeepLinkQuery({
            selectedStation: {
                id: 'CEN',
                name: 'Central',
                nameTc: '中環',
                mode: 'MTR',
                line: 'TWL',
            },
            selectedBusRoute: null,
        });
        expect(query).toBe('?mtr=TWL%3ACEN');
        expect(parseDeepLink(query)).toEqual({ kind: 'mtr', line: 'TWL', id: 'CEN' });
    });

    it('builds and parses LRT deep links', () => {
        const query = buildDeepLinkQuery({
            selectedStation: {
                id: '100',
                name: 'Tuen Mun Pier',
                nameTc: '屯門碼頭',
                mode: 'LRT',
            },
            selectedBusRoute: null,
        });
        expect(query).toBe('?lrt=100');
        expect(parseDeepLink(query)).toEqual({ kind: 'lrt', id: '100' });
    });

    it('builds and parses KMB bus route deep links with optional stop id', () => {
        const query = buildDeepLinkQuery({
            selectedStation: null,
            selectedBusRoute: {
                mode: 'KMB',
                route: '1A',
                bound: 'I',
                serviceType: '1',
                initialStopId: 'STOP123',
            },
        });
        expect(parseDeepLink(query)).toEqual({
            kind: 'busRoute',
            mode: 'KMB',
            route: '1A',
            bound: 'I',
            serviceType: '1',
            initialStopId: 'STOP123',
        });
    });

    it('builds and parses CTB, GMB, NLB, and MTR Bus deep links', () => {
        const ctb = buildDeepLinkQuery({
            selectedStation: null,
            selectedBusRoute: { mode: 'CTB', route: 'A21', bound: 'O' },
        });
        expect(parseDeepLink(ctb)).toEqual({
            kind: 'busRoute',
            mode: 'CTB',
            route: 'A21',
            bound: 'O',
            initialStopId: undefined,
        });

        const gmb = buildDeepLinkQuery({
            selectedStation: null,
            selectedBusRoute: { mode: 'GMB', route: '403', gmbRegion: 'NT' },
        });
        expect(parseDeepLink(gmb)).toEqual({
            kind: 'busRoute',
            mode: 'GMB',
            route: '403',
            gmbRegion: 'NT',
            initialStopId: undefined,
        });

        const bus = buildDeepLinkQuery({
            selectedStation: null,
            selectedBusRoute: { mode: 'BUS', route: 'K51', mtrBusDir: 'U' },
        });
        expect(parseDeepLink(bus)).toEqual({
            kind: 'busRoute',
            mode: 'BUS',
            route: 'K51',
            mtrBusDir: 'U',
            initialStopId: undefined,
        });
    });

    it('returns empty string and null for empty state', () => {
        expect(buildDeepLinkQuery({ selectedStation: null, selectedBusRoute: null })).toBe('');
        expect(parseDeepLink('')).toBeNull();
        expect(parseDeepLink('?unknown=1')).toBeNull();
    });
});
