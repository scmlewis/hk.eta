export interface ValidNextChars {
    digits: Set<string>;
    letters: Set<string>;
    matchCount: number;
}

/**
 * Pure helper computing valid next digits & letters from a list of route codes
 * given the current typed prefix.
 */
export function getValidNextChars(routeCodes: string[], query: string): ValidNextChars {
    const prefix = query.trim().toUpperCase();
    const digits = new Set<string>();
    const letters = new Set<string>();
    const matchedRoutes = new Set<string>();

    for (const raw of routeCodes) {
        const code = raw.toUpperCase();
        if (!code.startsWith(prefix)) continue;
        matchedRoutes.add(code);
        if (code.length > prefix.length) {
            const nextCh = code[prefix.length];
            if (nextCh >= '0' && nextCh <= '9') {
                digits.add(nextCh);
            } else if (nextCh >= 'A' && nextCh <= 'Z') {
                letters.add(nextCh);
            }
        }
    }

    return { digits, letters, matchCount: matchedRoutes.size };
}
