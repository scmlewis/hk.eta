import { describe, expect, it } from 'vitest';
import { getRailDestinationGroups } from '../services/fares';

describe('getRailDestinationGroups', () => {
    it('groups MTR stations by line in route order and puts active line first', () => {
        const groups = getRailDestinationGroups('MTR', 'en', 'CEN', 'TWL');
        expect(groups[0].label).toBe('Tsuen Wan Line');
        // Origin station (CEN) is excluded from its own line options
        expect(groups[0].options.some((o) => o.id === 'CEN')).toBe(false);
        // Stations follow route order along TWL (ADM, TST, JOR, ...)
        expect(groups[0].options.slice(0, 3).map((o) => o.id)).toEqual(['ADM', 'TST', 'JOR']);
        // Other lines through the origin (ISL) appear right after active line
        expect(groups[1].label).toBe('Island Line');
    });

    it('uses Traditional Chinese group and station names when lang is tc', () => {
        const groups = getRailDestinationGroups('MTR', 'tc', 'CEN', 'ISL');
        expect(groups[0].label).toBe('港島綫');
        expect(groups[0].options[0].label).toBe('堅尼地城');
    });

    it('groups LRT stops by route number and omits the origin stop', () => {
        const groups = getRailDestinationGroups('LRT', 'en', '1', '507');
        expect(groups[0].label).toBe('507');
        expect(groups[0].options.some((o) => o.id === '1')).toBe(false);
    });
});
