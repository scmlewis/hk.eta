/**
 * Formats all-uppercase HK bus stop/terminus English names (e.g. KMB API data)
 * into readable Title Case while preserving common HK transit acronyms.
 */
const PRESERVED_ACRONYMS = new Set([
    'MTR', 'LRT', 'KMB', 'CTB', 'LWB', 'NLB', 'GMB', 'BBI', 'HK', 'HKU', 'CUHK',
    'HKUST', 'PolyU', 'CityU', 'BU', 'HKSAR', 'HZMB', 'CE', 'NW', 'SE', 'SW',
    'NE', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'A', 'B', 'C', 'D',
]);

export function formatEnglishTransitName(raw: string): string {
    if (!raw) return raw;
    // Only normalize if the string has at least 4 letters and is predominantly uppercase
    const letters = raw.replace(/[^A-Za-z]/g, '');
    if (letters.length < 4 || letters !== letters.toUpperCase()) {
        return raw;
    }

    return raw.replace(/[A-Za-z]+(?:'[A-Za-z]+)?/g, (word) => {
        if (PRESERVED_ACRONYMS.has(word)) return word;
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    });
}
