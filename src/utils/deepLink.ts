import type { Station } from '../types/eta';
import type { ActiveBusRoute } from '../store/useAppStore';
import { MTR_LINE_GROUPS, LRT_GROUPS, BUS_GROUPS } from '../constants/transportData';
import { getMtrBusDirections } from '../services/mtrBusRoute';
import { loadKmbRoutes } from '../services/kmbCatalog';
import { loadCtbRoutes } from '../services/ctbApi';
import { loadGmbRoutes } from '../services/gmbApi';
import { loadNlbRoutes } from '../services/nlbApi';

export type ParsedDeepLink =
    | { kind: 'mtr'; line: string; id: string }
    | { kind: 'lrt'; id: string }
    | {
        kind: 'busRoute';
        mode: ActiveBusRoute['mode'];
        route: string;
        bound?: 'O' | 'I';
        serviceType?: string;
        gmbRegion?: 'HKI' | 'KLN' | 'NT';
        nlbRouteId?: string;
        mtrBusDir?: string;
        initialStopId?: string;
    };

/** Builds a clean query string (e.g. "?mtr=TWL:CEN" or "?bus=KMB:1A:O:1") for the active view. */
export function buildDeepLinkQuery(state: {
    selectedStation: Station | null;
    selectedBusRoute: ActiveBusRoute | null;
}): string {
    const params = new URLSearchParams();
    const { selectedStation, selectedBusRoute } = state;

    if (selectedStation) {
        if (selectedStation.mode === 'MTR' && selectedStation.line) {
            params.set('mtr', `${selectedStation.line}:${selectedStation.id}`);
            return `?${params.toString()}`;
        }
        if (selectedStation.mode === 'LRT') {
            params.set('lrt', selectedStation.id);
            return `?${params.toString()}`;
        }
        return '';
    }

    if (selectedBusRoute) {
        const { mode, route } = selectedBusRoute;
        if (mode === 'KMB') {
            params.set(
                'bus',
                `KMB:${route}:${selectedBusRoute.bound ?? 'O'}:${selectedBusRoute.serviceType ?? '1'}`
            );
        } else if (mode === 'CTB') {
            params.set('bus', `CTB:${route}:${selectedBusRoute.bound ?? 'O'}`);
        } else if (mode === 'GMB') {
            params.set('bus', `GMB:${route}:${selectedBusRoute.gmbRegion ?? 'NT'}`);
        } else if (mode === 'NLB') {
            params.set('bus', `NLB:${route}:${selectedBusRoute.nlbRouteId ?? ''}`);
        } else if (mode === 'BUS') {
            params.set('bus', `BUS:${route}:${selectedBusRoute.mtrBusDir ?? ''}`);
        }
        if (selectedBusRoute.initialStopId) {
            params.set('stop', selectedBusRoute.initialStopId);
        }
        return `?${params.toString()}`;
    }

    return '';
}

/** Parses URL search parameters into a typed deep-link target. */
export function parseDeepLink(search: string): ParsedDeepLink | null {
    if (!search || search === '?') return null;
    const params = new URLSearchParams(search);

    const mtr = params.get('mtr');
    if (mtr) {
        const [line, id] = mtr.split(':');
        if (line && id) {
            return { kind: 'mtr', line: line.toUpperCase(), id: id.toUpperCase() };
        }
    }

    const lrt = params.get('lrt');
    if (lrt) {
        return { kind: 'lrt', id: lrt.trim() };
    }

    const bus = params.get('bus');
    if (bus) {
        const parts = bus.split(':');
        const mode = parts[0]?.toUpperCase() as ActiveBusRoute['mode'];
        const route = parts[1]?.trim();
        const extra1 = parts[2]?.trim();
        const extra2 = parts[3]?.trim();
        const stop = params.get('stop')?.trim() || undefined;

        if (!route) return null;
        if (mode === 'KMB') {
            const bound = extra1 === 'I' ? 'I' : 'O';
            return { kind: 'busRoute', mode: 'KMB', route, bound, serviceType: extra2 || '1', initialStopId: stop };
        }
        if (mode === 'CTB') {
            const bound = extra1 === 'I' ? 'I' : 'O';
            return { kind: 'busRoute', mode: 'CTB', route, bound, initialStopId: stop };
        }
        if (mode === 'GMB') {
            const region = (extra1 === 'HKI' || extra1 === 'KLN' || extra1 === 'NT') ? extra1 : 'NT';
            return { kind: 'busRoute', mode: 'GMB', route, gmbRegion: region, initialStopId: stop };
        }
        if (mode === 'NLB') {
            return { kind: 'busRoute', mode: 'NLB', route, nlbRouteId: extra1 || undefined, initialStopId: stop };
        }
        if (mode === 'BUS') {
            return { kind: 'busRoute', mode: 'BUS', route, mtrBusDir: extra1 || undefined, initialStopId: stop };
        }
    }

    return null;
}

/** Resolves a parsed deep link into an executable Station or ActiveBusRoute. */
export async function resolveDeepLink(
    search: string
): Promise<{ station?: Station; busRoute?: ActiveBusRoute } | null> {
    const parsed = parseDeepLink(search);
    if (!parsed) return null;

    if (parsed.kind === 'mtr') {
        for (const group of MTR_LINE_GROUPS) {
            const opt = group.stations.find((s) => s.line === parsed.line && s.id === parsed.id);
            if (opt) {
                const nameEn = typeof opt.name === 'string' ? opt.name : opt.name.en;
                const nameTc = typeof opt.name === 'string' ? opt.name : opt.name.tc;
                return {
                    station: {
                        id: opt.id,
                        name: nameEn,
                        nameTc,
                        mode: 'MTR',
                        line: opt.line ?? parsed.line,
                    },
                };
            }
        }
        return null;
    }

    if (parsed.kind === 'lrt') {
        for (const group of LRT_GROUPS) {
            const opt = group.stations.find((s) => s.id === parsed.id);
            if (opt) {
                const nameEn = typeof opt.name === 'string' ? opt.name : opt.name.en;
                const nameTc = typeof opt.name === 'string' ? opt.name : opt.name.tc;
                return {
                    station: {
                        id: opt.id,
                        name: nameEn,
                        nameTc,
                        mode: 'LRT',
                    },
                };
            }
        }
        return null;
    }

    // Bus routes — hydrate origin/destination metadata from local catalogs where possible
    if (parsed.mode === 'KMB') {
        const routes = await loadKmbRoutes().catch(() => []);
        const match = routes.find(
            (r) =>
                r.route.toUpperCase() === parsed.route.toUpperCase() &&
                r.bound === (parsed.bound ?? 'O') &&
                r.serviceType === (parsed.serviceType ?? '1')
        ) ?? routes.find((r) => r.route.toUpperCase() === parsed.route.toUpperCase());

        return {
            busRoute: {
                mode: 'KMB',
                route: match?.route ?? parsed.route,
                bound: match?.bound ?? parsed.bound ?? 'O',
                serviceType: match?.serviceType ?? parsed.serviceType ?? '1',
                origEn: match?.origEn,
                origTc: match?.origTc,
                destEn: match?.destEn,
                destTc: match?.destTc,
                initialStopId: parsed.initialStopId,
            },
        };
    }

    if (parsed.mode === 'CTB') {
        const routes = await loadCtbRoutes().catch(() => []);
        const match = routes.find((r) => r.route.toUpperCase() === parsed.route.toUpperCase());
        const isIn = parsed.bound === 'I';
        return {
            busRoute: {
                mode: 'CTB',
                route: match?.route ?? parsed.route,
                bound: parsed.bound ?? 'O',
                origEn: match ? (isIn ? match.destEn : match.origEn) : undefined,
                origTc: match ? (isIn ? match.destTc : match.origTc) : undefined,
                destEn: match ? (isIn ? match.origEn : match.destEn) : undefined,
                destTc: match ? (isIn ? match.origTc : match.destTc) : undefined,
                initialStopId: parsed.initialStopId,
            },
        };
    }

    if (parsed.mode === 'GMB') {
        const routes = await loadGmbRoutes().catch(() => []);
        const match = routes.find(
            (r) =>
                r.routeCode.toUpperCase() === parsed.route.toUpperCase() &&
                r.region === (parsed.gmbRegion ?? 'NT')
        ) ?? routes.find((r) => r.routeCode.toUpperCase() === parsed.route.toUpperCase());

        return {
            busRoute: {
                mode: 'GMB',
                route: match?.routeCode ?? parsed.route,
                gmbRegion: match?.region ?? parsed.gmbRegion ?? 'NT',
                origEn: match?.origEn,
                origTc: match?.origTc,
                destEn: match?.destEn,
                destTc: match?.destTc,
                initialStopId: parsed.initialStopId,
            },
        };
    }

    if (parsed.mode === 'NLB') {
        const routes = await loadNlbRoutes().catch(() => []);
        const match = routes.find(
            (r) =>
                (parsed.nlbRouteId && r.routeId === parsed.nlbRouteId) ||
                r.routeNo.toUpperCase() === parsed.route.toUpperCase()
        );
        const partsEn = match?.nameEn.split('>') ?? [];
        const partsTc = match?.nameTc.split('>') ?? [];
        return {
            busRoute: {
                mode: 'NLB',
                route: match?.routeNo ?? parsed.route,
                nlbRouteId: match?.routeId ?? parsed.nlbRouteId,
                origEn: partsEn[0]?.trim() || undefined,
                origTc: partsTc[0]?.trim() || undefined,
                destEn: partsEn.length > 1 ? partsEn[partsEn.length - 1].trim() : match?.nameEn,
                destTc: partsTc.length > 1 ? partsTc[partsTc.length - 1].trim() : match?.nameTc,
                initialStopId: parsed.initialStopId,
            },
        };
    }

    if (parsed.mode === 'BUS') {
        const g = BUS_GROUPS.find(
            (bg) => (typeof bg.groupName === 'string' ? bg.groupName : bg.groupName.en).toUpperCase() === parsed.route.toUpperCase()
        );
        const routeNo = g ? (typeof g.groupName === 'string' ? g.groupName : g.groupName.en) : parsed.route;
        const dirs = getMtrBusDirections(routeNo, g?.desc);
        const match = dirs.find((d) => d.dir === parsed.mtrBusDir) ?? dirs[0];
        return {
            busRoute: {
                mode: 'BUS',
                route: routeNo,
                mtrBusDir: match?.dir ?? parsed.mtrBusDir,
                isCircular: match?.isCircular,
                origEn: match?.origEn,
                origTc: match?.origTc,
                destEn: match?.destEn,
                destTc: match?.destTc,
                initialStopId: parsed.initialStopId,
            },
        };
    }

    return null;
}
