import { MTR_STATIONS } from '../constants/mtrData';
import { MTR_STATION_COORDS } from '../constants/stationCoords';
import { haversineDistanceKm } from '../utils/geolocation';
import { formatEnglishTransitName } from '../utils/text';
import type { KmbStop } from './kmbCatalog';
import type { CtbStop } from './ctbApi';
import type { Station } from '../types/eta';

export interface PlannerPlace {
    id: string;
    kind: 'gps' | 'mtr' | 'stop' | 'favorite';
    nameEn: string;
    nameTc: string;
    subtitleEn?: string;
    subtitleTc?: string;
    lat: number;
    lng: number;
    mtrCode?: string;
    stopId?: string;
    operator?: 'MTR' | 'KMB' | 'CTB';
}

/**
 * Common Hong Kong commuter shorthands & venue names mapped to canonical stop-name tokens
 * so queries like "Kai Tak Arena", "TST Star Ferry", or "CWB" resolve against official KMB/CTB/MTR catalogs.
 */
const QUERY_ALIASES: ReadonlyArray<readonly [RegExp, string]> = [
    [/\bkai\s*tak\s*arena\b/gi, 'kai tak sports park'],
    [/啟德體藝館/g, '啟德體育園'],
    [/\btst\b/gi, 'tsim sha tsui'],
    [/\bcwb\b/gi, 'causeway bay'],
    [/\bntk\b/gi, 'ngau tau kok'],
    [/\bswh\b/gi, 'sai wan ho'],
    [/\btko\b/gi, 'tseung kwan o'],
    [/\btsw\b/gi, 'tsuen wan'],
    [/\bkt\b/gi, 'kwun tong'],
    [/\bmk\b/gi, 'mong kok'],
];

export function normalizePlaceSearchText(raw: string): string {
    let text = raw.trim();
    for (const [pattern, replacement] of QUERY_ALIASES) {
        text = text.replace(pattern, replacement);
    }
    return text.toLowerCase().replace(/\s+/g, ' ');
}

function normalizeStopDedupKey(nameEn: string): string {
    return nameEn
        .toLowerCase()
        .replace(/\([^)]*\)/g, '')
        .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
        .trim();
}

/**
 * Builds a unified, deduplicated client-side place index combining:
 * 1. All MTR stations with known coordinates
 * 2. Deduplicated KMB + Citybus stops (collapsed by normalized name within 350 m)
 */
export function buildPlannerPlaceIndex(
    kmbStops: Record<string, KmbStop>,
    ctbStops: Record<string, CtbStop>
): PlannerPlace[] {
    const places: PlannerPlace[] = [];

    // 1. MTR Stations first (highest priority in search results)
    for (const [code, coord] of Object.entries(MTR_STATION_COORDS)) {
        const names = MTR_STATIONS[code];
        if (!names) continue;
        places.push({
            id: `mtr:${code}`,
            kind: 'mtr',
            nameEn: `${names.en} Station`,
            nameTc: `${names.tc}站`,
            subtitleEn: `MTR · ${code}`,
            subtitleTc: `港鐵 · ${code}`,
            lat: coord.lat,
            lng: coord.lng,
            mtrCode: code,
            operator: 'MTR',
        });
    }

    // 2. Bus stops (KMB + CTB), deduplicated by normalized name within 350 m
    const seenByName = new Map<string, Array<{ lat: number; lng: number }>>();

    const addStop = (
        id: string,
        nameEnRaw: string,
        nameTcRaw: string,
        lat: number | undefined,
        lng: number | undefined,
        operator: 'KMB' | 'CTB'
    ) => {
        if (typeof lat !== 'number' || typeof lng !== 'number') return;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        if (!nameEnRaw && !nameTcRaw) return;

        const key = normalizeStopDedupKey(nameEnRaw || nameTcRaw);
        if (!key) return;

        const existingCoords = seenByName.get(key);
        if (existingCoords) {
            for (const c of existingCoords) {
                if (haversineDistanceKm(lat, lng, c.lat, c.lng) <= 0.35) {
                    return;
                }
            }
            existingCoords.push({ lat, lng });
        } else {
            seenByName.set(key, [{ lat, lng }]);
        }

        const displayEn = formatEnglishTransitName(nameEnRaw || nameTcRaw);
        const displayTc = nameTcRaw || displayEn;

        places.push({
            id: `${operator.toLowerCase()}:${id}`,
            kind: 'stop',
            nameEn: displayEn,
            nameTc: displayTc,
            subtitleEn: operator === 'KMB' ? 'KMB Bus Stop' : 'Citybus Stop',
            subtitleTc: operator === 'KMB' ? '九巴車站' : '城巴車站',
            lat,
            lng,
            stopId: id,
            operator,
        });
    };

    for (const s of Object.values(kmbStops)) {
        addStop(s.id, s.nameEn, s.nameTc, s.lat, s.lng, 'KMB');
    }
    for (const s of Object.values(ctbStops)) {
        addStop(s.id, s.nameEn, s.nameTc, s.lat, s.lng, 'CTB');
    }

    return places;
}

/**
 * Pure client-side search over the unified place index.
 * Supports multi-token matching across English + Traditional Chinese names and HK aliases.
 */
export function searchPlannerPlaces(
    places: PlannerPlace[],
    query: string,
    limit = 20
): PlannerPlace[] {
    const normalized = normalizePlaceSearchText(query);
    if (!normalized) return [];

    // Strip common filler words like "station", "mtr", "area" for resilient matching
    const rawTokens = normalized.split(' ').filter(Boolean);
    const tokens = rawTokens.filter((t) => t !== 'area' && t !== 'mtr');
    const effectiveTokens = tokens.length > 0 ? tokens : rawTokens;

    const scored: Array<{ place: PlannerPlace; score: number }> = [];

    for (const place of places) {
        const hayEn = `${place.nameEn} ${place.mtrCode ?? ''}`.toLowerCase();
        const hayTc = place.nameTc.toLowerCase();
        const combined = `${hayEn} ${hayTc}`;

        let allMatch = true;
        for (const tok of effectiveTokens) {
            if (!combined.includes(tok)) {
                allMatch = false;
                break;
            }
        }
        if (!allMatch) continue;

        let score = 0;
        // Prioritize MTR stations slightly when query matches well
        if (place.kind === 'mtr') score += 40;
        // Exact prefix match gets top priority
        if (hayEn.startsWith(normalized) || hayTc.startsWith(normalized)) {
            score += 120;
        } else if (hayEn.includes(normalized) || hayTc.includes(normalized)) {
            score += 70;
        }
        // Shorter cleaner stop names beat long compound names
        score -= Math.min(30, place.nameEn.length * 0.4);

        scored.push({ place, score });
    }

    scored.sort((a, b) => b.score - a.score || a.place.nameEn.localeCompare(b.place.nameEn));
    return scored.slice(0, limit).map((s) => s.place);
}

/**
 * Converts a saved Favorite Station into a PlannerPlace when coordinates are available
 * (directly on the favorite, from MTR_STATION_COORDS, or from KMB/CTB stop maps).
 */
export function favoriteToPlannerPlace(
    fav: Station,
    kmbStops?: Record<string, KmbStop>,
    ctbStops?: Record<string, CtbStop>
): PlannerPlace | null {
    let lat = fav.lat;
    let lng = fav.lng;
    let mtrCode: string | undefined;

    if (fav.mode === 'MTR') {
        const c = MTR_STATION_COORDS[fav.id.toUpperCase()];
        if (c) {
            lat = c.lat;
            lng = c.lng;
            mtrCode = fav.id.toUpperCase();
        }
    } else if (fav.mode === 'KMB' && (lat === undefined || lng === undefined)) {
        const s = kmbStops?.[fav.id];
        if (s) {
            lat = s.lat;
            lng = s.lng;
        }
    } else if (fav.mode === 'CTB' && (lat === undefined || lng === undefined)) {
        const s = ctbStops?.[fav.id];
        if (s && typeof s.lat === 'number' && typeof s.lng === 'number') {
            lat = s.lat;
            lng = s.lng;
        }
    }

    if (typeof lat !== 'number' || typeof lng !== 'number') return null;

    const nameEn = fav.mode === 'MTR'
        ? `${formatEnglishTransitName(fav.name)} Station`
        : formatEnglishTransitName(fav.name);
    const nameTc = fav.mode === 'MTR'
        ? `${fav.nameTc || fav.name}站`
        : (fav.nameTc || nameEn);

    return {
        id: `fav:${fav.mode}:${fav.id}`,
        kind: 'favorite',
        nameEn,
        nameTc,
        subtitleEn: fav.line ? `Favorite · ${fav.mode} ${fav.line}` : `Favorite · ${fav.mode}`,
        subtitleTc: fav.line ? `收藏 · ${fav.line}` : '收藏車站',
        lat,
        lng,
        mtrCode,
        stopId: fav.mode === 'KMB' || fav.mode === 'CTB' ? fav.id : undefined,
        operator: fav.mode === 'MTR' || fav.mode === 'KMB' || fav.mode === 'CTB' ? fav.mode : undefined,
    };
}
