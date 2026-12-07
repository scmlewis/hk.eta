import { describe, it, expect } from 'vitest';
import { getMtrBusDirections } from './mtrBusRoute';

describe('mtrBusRoute', () => {
    it('builds two-way directional stop lists with coordinates for regular MTR Bus routes (K51)', () => {
        const dirs = getMtrBusDirections('K51');
        expect(dirs.length).toBe(2);
        expect(dirs.every((d) => !d.isCircular)).toBe(true);
        expect(dirs[0].stops.length).toBeGreaterThan(5);
        expect(dirs[0].stops.some((s) => typeof s.lat === 'number' && typeof s.lng === 'number')).toBe(true);
    });

    it('builds a single closed-loop circular stop list for circular MTR Bus routes (K75S)', () => {
        const dirs = getMtrBusDirections('K75S');
        expect(dirs).toHaveLength(1);
        expect(dirs[0].isCircular).toBe(true);
        expect(dirs[0].dir).toBe('CIRCULAR');
        const namesTc = dirs[0].stops.map((s) => s.nameTc);
        expect(namesTc[0]).toBe(namesTc[namesTc.length - 1]);
        expect(namesTc[0]).toBe('天水圍站');
    });
});
