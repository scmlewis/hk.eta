import { describe, it, expect } from 'vitest';
import { getValidNextChars } from '../utils/keypad';

describe('getValidNextChars', () => {
    const sampleRoutes = ['1', '1A', '101', '101X', '269D', 'A21', 'E33', 'K51', 'N269'];

    it('returns all valid starting characters when query is empty', () => {
        const { digits, letters, matchCount } = getValidNextChars(sampleRoutes, '');
        expect(matchCount).toBe(sampleRoutes.length);
        expect(digits.has('1')).toBe(true);
        expect(digits.has('2')).toBe(true);
        expect(digits.has('9')).toBe(false);
        expect(letters.has('A')).toBe(true);
        expect(letters.has('K')).toBe(true);
        expect(letters.has('N')).toBe(true);
        expect(letters.has('Z')).toBe(false);
    });

    it('narrows valid next characters as user types', () => {
        const res1 = getValidNextChars(sampleRoutes, '1');
        expect(res1.matchCount).toBe(4); // 1, 1A, 101, 101X
        expect(Array.from(res1.digits)).toEqual(['0']);
        expect(Array.from(res1.letters)).toEqual(['A']);

        const res101 = getValidNextChars(sampleRoutes, '101');
        expect(res101.matchCount).toBe(2); // 101, 101X
        expect(res101.digits.size).toBe(0);
        expect(Array.from(res101.letters)).toEqual(['X']);
    });

    it('is case-insensitive and handles non-matching queries cleanly', () => {
        const res = getValidNextChars(sampleRoutes, 'k5');
        expect(res.matchCount).toBe(1);
        expect(Array.from(res.digits)).toEqual(['1']);
        expect(res.letters.size).toBe(0);

        const none = getValidNextChars(sampleRoutes, '999');
        expect(none.matchCount).toBe(0);
        expect(none.digits.size).toBe(0);
        expect(none.letters.size).toBe(0);
    });
});
