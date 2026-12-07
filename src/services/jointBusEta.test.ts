import { describe, it, expect } from 'vitest';
import { matchNearestStopByCoord, mergeChronologicalEtas, buildJointKmbCtbRouteSet } from './jointBusEta';
import { normalizeCtbEta } from './ctbApi';
import { formatEnglishTransitName } from '../utils/text';
import type { ETA } from '../types/eta';

describe('jointBusEta', () => {
    it('matches the closest stop within distance threshold and rejects far stops', () => {
        const candidates = [
            { id: 'FAR', lat: 22.35, lng: 114.2 },
            { id: 'NEAR', lat: 22.2801, lng: 114.1852 },
        ];

        const matched = matchNearestStopByCoord(22.28, 114.185, candidates);
        expect(matched?.id).toBe('NEAR');

        const none = matchNearestStopByCoord(22.4, 114.0, candidates);
        expect(none).toBeNull();
    });

    it('merges KMB and Citybus ETAs in chronological order with operator tags', () => {
        const kmb: ETA[] = [
            { id: 'kmb-1', destination: 'Kwun Tong', time: '22:15', ttiMinutes: 5 },
            { id: 'kmb-2', destination: 'Kwun Tong', time: '22:25', ttiMinutes: 15 },
        ];
        const ctb: ETA[] = [
            { id: 'ctb-1', destination: 'Kwun Tong', time: '22:12', ttiMinutes: 2 },
            { id: 'ctb-2', destination: 'Kwun Tong', time: '22:20', ttiMinutes: 10 },
            { id: 'ctb-3', destination: 'Kwun Tong', time: '', ttiMinutes: null, tti: 'Final bus departed' },
        ];

        const merged = mergeChronologicalEtas(kmb, ctb);
        expect(merged.map((e) => `${e.operator}:${e.ttiMinutes}`)).toEqual([
            'CTB:2',
            'KMB:5',
            'CTB:10',
            'KMB:15',
            'CTB:null',
        ]);
    });

    it('detects true joint KMB+CTB routes and rejects unrelated same-number routes (1, 10)', () => {
        const kmbRoutes = [
            { route: '1', bound: 'O' as const, serviceType: '1', origEn: 'CHUK YUEN ESTATE', origTc: '竹園邨', destEn: 'STAR FERRY', destTc: '尖沙咀碼頭', key: '1_O_1' },
            { route: '10', bound: 'O' as const, serviceType: '1', origEn: 'CHOI WAN', origTc: '彩雲', destEn: 'TAI KOK TSUI', destTc: '大角咀', key: '10_O_1' },
            { route: '101', bound: 'O' as const, serviceType: '1', origEn: 'KWUN TONG (YUE MAN SQUARE)', origTc: '觀塘(裕民坊)', destEn: 'KENNEDY TOWN', destTc: '堅尼地城', key: '101_O_1' },
        ];
        const ctbRoutes = [
            { route: '1', origEn: 'Felix Villas', origTc: '摩星嶺', destEn: 'Happy Valley (Upper)', destTc: '跑馬地(上)', },
            { route: '10', origEn: 'Kennedy Town', origTc: '堅尼地城', destEn: 'North Point Ferry Pier', destTc: '北角碼頭', },
            { route: '101', origEn: 'Kennedy Town', origTc: '堅尼地城', destEn: 'Kwun Tong (Yue Man Square)', destTc: '觀塘(裕民坊)', },
        ];

        const joint = buildJointKmbCtbRouteSet(kmbRoutes, ctbRoutes);
        expect(joint.has('101')).toBe(true);
        expect(joint.has('1')).toBe(false);
        expect(joint.has('10')).toBe(false);
    });

    it('strips cross-operator cycle placeholders like "KMB Cycle" from CTB ETAs', () => {
        const res = normalizeCtbEta({
            generated_timestamp: '2026-12-07T22:00:00+08:00',
            data: [
                { route: '101', dir: 'O', dest_en: 'KWUN TONG', eta_seq: 1, eta: null, rmk_en: 'KMB Cycle', rmk_tc: '九巴時段' },
                { route: '101', dir: 'O', dest_en: 'KWUN TONG', eta_seq: 2, eta: '2026-12-07T22:08:00+08:00', data_timestamp: '2026-12-07T22:00:00+08:00' },
            ],
        }, 'EN');

        expect(res.etas).toHaveLength(1);
        expect(res.etas[0].ttiMinutes).toBe(8);
    });

    it('formats all-caps KMB strings to Title Case while preserving HK acronyms', () => {
        expect(formatEnglishTransitName('KWUN TONG (YUE MAN SQUARE)')).toBe('Kwun Tong (Yue Man Square)');
        expect(formatEnglishTransitName('CROSS HARBOUR TUNNEL BBI')).toBe('Cross Harbour Tunnel BBI');
        expect(formatEnglishTransitName('Kennedy Town')).toBe('Kennedy Town');
    });
});
