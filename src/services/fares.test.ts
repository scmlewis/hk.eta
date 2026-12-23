import { describe, expect, it } from 'vitest';
import {
    formatFare,
    getFareRange,
    lookupBusFare,
    lookupLrtFare,
    lookupMtrFare,
    resolveStopFare,
    type BusFaresCatalog,
    type MatrixFaresCatalog,
} from './fares';

const busCatalog: BusFaresCatalog = {
    kmb: {
        '1': 6.7,
        '101': {
            '1': [
                [1, 12.1],
                [10, 8.9],
                [16, 6.4],
            ],
            '2': [
                [1, 12.1],
                [14, 6.4],
            ],
        },
    },
    ctb: { '10': 5.0 },
    nlb: { 'B2': 14.5 },
    mtrBus: { 'K65': 5.1 },
    gmb: { HKI_1: 11.4, KLN_1: 6.2 },
};

const mtrCatalog: MatrixFaresCatalog = {
    stations: ['ADM', 'CEN', 'TST'],
    fares: [
        [0, 4.9, 10.6],
        [4.9, 0, 10.6],
        [10.6, 10.6, 0],
    ],
};

const lrtCatalog: MatrixFaresCatalog = {
    stations: ['1', '10'],
    fares: [
        [0, 5.1],
        [5.1, 0],
    ],
};

describe('fares service', () => {
    it('looks up bus and GMB fares by mode and region', () => {
        expect(lookupBusFare(busCatalog, 'KMB', '1')).toBe(6.7);
        expect(lookupBusFare(busCatalog, 'CTB', '10')).toBe(5.0);
        expect(lookupBusFare(busCatalog, 'NLB', 'b2')).toBe(14.5);
        expect(lookupBusFare(busCatalog, 'BUS', 'k65')).toBe(5.1);
        expect(lookupBusFare(busCatalog, 'GMB', '1', 'HKI')).toBe(11.4);
        expect(lookupBusFare(busCatalog, 'GMB', '1', 'KLN')).toBe(6.2);
        expect(lookupBusFare(busCatalog, 'KMB', '999')).toBeUndefined();
    });

    it('resolves multi-segment boarding fares by stop sequence and direction', () => {
        const fare101 = lookupBusFare(busCatalog, 'KMB', '101');
        expect(getFareRange(fare101, '1')).toEqual([6.4, 12.1]);
        expect(formatFare(fare101, '1')).toBe('$6.4–$12.1');

        expect(resolveStopFare(fare101, 1, '1')).toBe(12.1);
        expect(resolveStopFare(fare101, 9, '1')).toBe(12.1);
        expect(resolveStopFare(fare101, 10, '1')).toBe(8.9);
        expect(resolveStopFare(fare101, 15, '1')).toBe(8.9);
        expect(resolveStopFare(fare101, 16, '1')).toBe(6.4);
        expect(resolveStopFare(fare101, 25, '1')).toBe(6.4);

        // Direction 2 has different breakpoints
        expect(resolveStopFare(fare101, 12, '2')).toBe(12.1);
        expect(resolveStopFare(fare101, 14, '2')).toBe(6.4);
    });

    it('looks up MTR and LRT point-to-point fares', () => {
        expect(lookupMtrFare(mtrCatalog, 'cen', 'adm')).toBe(4.9);
        expect(lookupMtrFare(mtrCatalog, 'CEN', 'TST')).toBe(10.6);
        expect(lookupMtrFare(mtrCatalog, 'CEN', 'UNKNOWN')).toBeUndefined();

        expect(lookupLrtFare(lrtCatalog, '1', '10')).toBe(5.1);
        expect(lookupLrtFare(lrtCatalog, '1', '999')).toBeUndefined();
    });

    it('formats single, string, and range fares cleanly', () => {
        expect(formatFare(4.9)).toBe('$4.9');
        expect(formatFare('10.60')).toBe('$10.6');
        expect(formatFare([5.0, 5.0])).toBe('$5.0');
        expect(formatFare([5.0, 7.5])).toBe('$5.0–$7.5');
        expect(formatFare(undefined)).toBeNull();
        expect(formatFare('bad')).toBeNull();
    });
});
