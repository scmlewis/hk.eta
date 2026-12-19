import { describe, it, expect } from 'vitest';
import {
    formatEtaText,
    formatUpdatedClock,
    getAutoCommuteGroup,
    getEtaUrgency,
    getHeadwayGapMinutes,
} from './etaFormat';

describe('formatEtaText', () => {
    const sampleEta = {
        tti: '5 min',
        ttiMinutes: 5,
        time: '19:42',
        status: 'IN_SERVICE' as const,
    };

    it('formats relative minutes in EN and TC', () => {
        expect(formatEtaText(sampleEta, 'relative', false)).toBe('5 min');
        expect(formatEtaText(sampleEta, 'relative', true)).toBe('5 分鐘');
        expect(formatEtaText(sampleEta, 'relative', false, true)).toBe('5m');
        expect(formatEtaText(sampleEta, 'relative', true, true)).toBe('5分');
    });

    it('formats clock time and falls back when clock time is absent', () => {
        expect(formatEtaText(sampleEta, 'clock', false)).toBe('19:42');
        expect(formatEtaText({ ...sampleEta, time: '' }, 'clock', false)).toBe('5 min');
    });

    it('formats both relative and clock time', () => {
        expect(formatEtaText(sampleEta, 'both', false)).toBe('5 min · 19:42');
        expect(formatEtaText(sampleEta, 'both', false, true)).toBe('5m (19:42)');
    });

    it('formats arriving/due departures cleanly', () => {
        const due = { tti: '0 min', ttiMinutes: 0, time: '19:37', status: 'ARRIVING' as const };
        expect(formatEtaText(due, 'relative', false)).toBe('Due');
        expect(formatEtaText(due, 'relative', true)).toBe('即將');
    });
});

describe('getEtaUrgency & getHeadwayGapMinutes', () => {
    it('classifies arriving, soon (1-3m), normal (4+m), and none', () => {
        expect(getEtaUrgency({ ttiMinutes: 0, status: 'ARRIVING' })).toBe('arriving');
        expect(getEtaUrgency({ ttiMinutes: 2, status: 'IN_SERVICE' })).toBe('soon');
        expect(getEtaUrgency({ ttiMinutes: 3, status: 'IN_SERVICE' })).toBe('soon');
        expect(getEtaUrgency({ ttiMinutes: 4, status: 'IN_SERVICE' })).toBe('normal');
        expect(getEtaUrgency({ ttiMinutes: null, status: 'UNKNOWN' })).toBe('none');
    });

    it('computes positive headway gaps between consecutive departures', () => {
        expect(getHeadwayGapMinutes({ ttiMinutes: 14 }, { ttiMinutes: 5 })).toBe(9);
        expect(getHeadwayGapMinutes({ ttiMinutes: 5 }, { ttiMinutes: 5 })).toBeNull();
        expect(getHeadwayGapMinutes({ ttiMinutes: null }, { ttiMinutes: 5 })).toBeNull();
    });

    it('formats HKT updated clock string', () => {
        expect(formatUpdatedClock(0)).toBe('');
        expect(formatUpdatedClock(Date.UTC(2026, 11, 19, 11, 31, 8))).toBe('19:31:08');
    });
});

describe('getAutoCommuteGroup', () => {
    it('returns MORNING in the morning, HOME in the evening, and ALL midday', () => {
        expect(getAutoCommuteGroup(new Date(2026, 5, 1, 8, 30))).toBe('MORNING');
        expect(getAutoCommuteGroup(new Date(2026, 5, 1, 14, 0))).toBe('ALL');
        expect(getAutoCommuteGroup(new Date(2026, 5, 1, 18, 45))).toBe('HOME');
    });
});
