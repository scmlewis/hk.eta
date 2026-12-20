/**
 * Compute WCAG-friendly text color (#0f172a vs #ffffff) for any #RRGGBB background fill.
 * Guarantees crisp readability on bright HK line colors (e.g. SIL #fbbf24, LRT 614 #ffd400, 705 #93c01f, CTB #eab308).
 */
export function getContrastTextColor(bgColor?: string): '#0f172a' | '#ffffff' {
    if (!bgColor || !bgColor.startsWith('#')) return '#ffffff';
    const hex = bgColor.slice(1);
    const full = hex.length === 3
        ? hex.split('').map((c) => c + c).join('')
        : hex.slice(0, 6);
    if (full.length !== 6) return '#ffffff';
    const r = parseInt(full.slice(0, 2), 16) / 255;
    const g = parseInt(full.slice(2, 4), 16) / 255;
    const b = parseInt(full.slice(4, 6), 16) / 255;
    const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    return luminance > 0.42 ? '#0f172a' : '#ffffff';
}
