import { BUS_STOP_NAMES } from '../constants/busStopNames';
import { BUS_STOP_COORDS } from '../constants/stationCoords';
import { isCircularRoute } from './busStops';

export interface MtrBusStopItem {
    id: string;
    seq: number;
    nameEn: string;
    nameTc: string;
    lat?: number;
    lng?: number;
}

export interface MtrBusDirectionSummary {
    dir: string; // 'U' | 'D' | 'CIRCULAR'
    isCircular: boolean;
    origEn: string;
    origTc: string;
    destEn: string;
    destTc: string;
    stops: MtrBusStopItem[];
}

function toStopItem(id: string, seq: number): MtrBusStopItem {
    const names = BUS_STOP_NAMES[id] ?? { en: id, tc: id };
    const coords = BUS_STOP_COORDS[id];
    return {
        id,
        seq,
        nameEn: names.en,
        nameTc: names.tc,
        lat: coords?.lat,
        lng: coords?.lng,
    };
}

/**
 * Builds structured direction(s) and ordered stop lists (with GPS coordinates)
 * for an MTR Bus route from the static catalog.
 */
export function getMtrBusDirections(
    routeCode: string,
    desc?: string | { en: string; tc: string }
): MtrBusDirectionSummary[] {
    const prefix = `${routeCode}-`;
    const byDir: Record<string, string[]> = {};

    for (const id of Object.keys(BUS_STOP_NAMES)) {
        if (!id.startsWith(prefix)) continue;
        const m = id.match(/-(?:n)?([A-Z])\d/i);
        if (!m) continue;
        const dir = m[1].toUpperCase();
        if (!byDir[dir]) byDir[dir] = [];
        byDir[dir].push(id);
    }

    for (const ids of Object.values(byDir)) {
        ids.sort((a, b) => a.localeCompare(b));
    }

    const dirs = Object.keys(byDir).sort();
    if (dirs.length === 0) return [];

    const circular = isCircularRoute(routeCode, desc);

    if (circular) {
        const primaryDir = byDir.U ? 'U' : (byDir.D ? 'D' : dirs[0]);
        const secondaryDir = dirs.find((d) => d !== primaryDir);
        const rawIds = [
            ...(byDir[primaryDir] ?? []),
            ...(secondaryDir ? (byDir[secondaryDir] ?? []) : []),
        ];

        const uniqueIds: string[] = [];
        const seenNames = new Set<string>();
        for (const id of rawIds) {
            const nameKey = BUS_STOP_NAMES[id]?.tc || BUS_STOP_NAMES[id]?.en || id;
            if (!seenNames.has(nameKey)) {
                seenNames.add(nameKey);
                uniqueIds.push(id);
            }
        }
        if (uniqueIds.length > 0) {
            uniqueIds.push(uniqueIds[0]);
        }

        const stops = uniqueIds.map((id, idx) => toStopItem(id, idx + 1));
        const first = stops[0];
        return [
            {
                dir: 'CIRCULAR',
                isCircular: true,
                origEn: first?.nameEn ?? routeCode,
                origTc: first?.nameTc ?? routeCode,
                destEn: `${first?.nameEn ?? routeCode} (Circular)`,
                destTc: `${first?.nameTc ?? routeCode}（循環線）`,
                stops,
            },
        ];
    }

    return dirs.map((dir) => {
        const stops = byDir[dir].map((id, idx) => toStopItem(id, idx + 1));
        const first = stops[0];
        const last = stops[stops.length - 1];
        return {
            dir,
            isCircular: false,
            origEn: first?.nameEn ?? routeCode,
            origTc: first?.nameTc ?? routeCode,
            destEn: last?.nameEn ?? `Direction ${dir}`,
            destTc: last?.nameTc ?? `方向 ${dir}`,
            stops,
        };
    });
}
