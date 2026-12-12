import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bus } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { fetchKmbStopEta } from '../services/kmbApi';
import { fetchCtbEta } from '../services/ctbApi';
import { fetchBus } from '../services/api';
import { normalizeStopId } from '../services/busStops';
import { QUERY_CONFIG } from '../constants/config';
import { formatEnglishTransitName } from '../utils/text';
import { formatEtaText } from '../utils/etaFormat';
import type { NearbyBusRouteItem } from '../services/nearbyBusRoutes';
import type { ETA } from '../types/eta';

interface NearbyBusRoutesProps {
    items: NearbyBusRouteItem[];
}

function formatDist(km: number): string {
    return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}

function formatEtaPill(eta: ETA, isTC: boolean): { text: string; urgent: boolean } {
    const isUrgent = eta.status === 'ARRIVING' || eta.ttiMinutes === 0 || eta.ttiMinutes === 1;
    if (eta.status === 'ARRIVING' || eta.ttiMinutes === 0) {
        return { text: isTC ? '即將' : 'Due', urgent: true };
    }
    if (typeof eta.ttiMinutes === 'number') {
        return { text: isTC ? `${eta.ttiMinutes}分` : `${eta.ttiMinutes}m`, urgent: isUrgent };
    }
    return { text: eta.time || '--', urgent: false };
}

export default function NearbyBusRoutes({ items }: NearbyBusRoutesProps) {
    const { language, etaFormat, setSelectedBusRoute } = useAppStore();
    const [showOffHours, setShowOffHours] = useState(false);
    const isTC = language === 'TC';

    // Collect unique KMB physical stops & unique MTR Bus routes for batch live ETA fetch
    const uniqueKmbStopIds = useMemo(() => {
        const seen = new Set<string>();
        const ids: string[] = [];
        for (const item of items) {
            if (item.mode !== 'KMB') continue;
            if (!seen.has(item.stopId)) {
                seen.add(item.stopId);
                ids.push(item.stopId);
                if (ids.length >= 16) break;
            }
        }
        return ids;
    }, [items]);

    const uniqueMtrBusRoutes = useMemo(() => {
        const seen = new Set<string>();
        const routes: string[] = [];
        for (const item of items) {
            if (item.mode !== 'BUS') continue;
            if (!seen.has(item.route)) {
                seen.add(item.route);
                routes.push(item.route);
                if (routes.length >= 12) break;
            }
        }
        return routes;
    }, [items]);

    const ctbTargets = useMemo(() => {
        const seen = new Set<string>();
        const list: Array<{ stopId: string; route: string; bound?: 'O' | 'I' }> = [];
        for (const item of items) {
            if (item.mode !== 'CTB') continue;
            const key = `${item.stopId}_${item.route.toUpperCase()}_${item.bound ?? ''}`;
            if (!seen.has(key)) {
                seen.add(key);
                list.push({ stopId: item.stopId, route: item.route, bound: item.bound });
                if (list.length >= 16) break;
            }
        }
        return list;
    }, [items]);

    const queriedKmbStopSet = useMemo(() => new Set(uniqueKmbStopIds), [uniqueKmbStopIds]);
    const queriedMtrRouteSet = useMemo(() => new Set(uniqueMtrBusRoutes), [uniqueMtrBusRoutes]);
    const queriedCtbKeySet = useMemo(
        () => new Set(ctbTargets.map((t) => `CTB_${t.stopId}_${t.route.toUpperCase()}_${t.bound ?? ''}`)),
        [ctbTargets]
    );

    const ctbTargetKey = useMemo(
        () => ctbTargets.map((t) => `${t.stopId}:${t.route}:${t.bound ?? ''}`).join(','),
        [ctbTargets]
    );

    const { data: etasByStopRoute, isLoading } = useQuery<Record<string, ETA[]>>({
        queryKey: ['nearby-bus-stop-etas', uniqueKmbStopIds.join(','), uniqueMtrBusRoutes.join(','), ctbTargetKey, language],
        queryFn: async () => {
            const [kmbResults, mtrBusResults, ctbResults] = await Promise.all([
                Promise.all(
                    uniqueKmbStopIds.map(async (stopId) => {
                        try {
                            const res = await fetchKmbStopEta(stopId, language);
                            return { stopId, etas: res.etas };
                        } catch {
                            return { stopId, etas: [] as ETA[] };
                        }
                    })
                ),
                Promise.all(
                    uniqueMtrBusRoutes.map(async (routeNo) => {
                        try {
                            const etas = await fetchBus(routeNo, language);
                            return { routeNo, etas };
                        } catch {
                            return { routeNo, etas: [] as (ETA & { stopId: string })[] };
                        }
                    })
                ),
                Promise.all(
                    ctbTargets.map(async ({ stopId, route, bound }) => {
                        try {
                            const res = await fetchCtbEta(stopId, route, bound, language);
                            return { stopId, route, bound, etas: res.etas };
                        } catch {
                            return { stopId, route, bound, etas: [] as ETA[] };
                        }
                    })
                ),
            ]);
            const map: Record<string, ETA[]> = {};
            for (const { stopId, etas } of kmbResults) {
                for (const eta of etas) {
                    if (!eta.routeNo) continue;
                    const key = `KMB_${stopId}_${eta.routeNo.toUpperCase()}`;
                    if (!map[key]) map[key] = [];
                    map[key].push(eta);
                }
            }
            for (const { routeNo, etas } of mtrBusResults) {
                for (const eta of etas) {
                    const key = `BUS_${normalizeStopId(eta.stopId)}_${routeNo.toUpperCase()}`;
                    if (!map[key]) map[key] = [];
                    map[key].push(eta);
                }
            }
            for (const { stopId, route, bound, etas } of ctbResults) {
                const key = `CTB_${stopId}_${route.toUpperCase()}_${bound ?? ''}`;
                map[key] = etas;
            }
            return map;
        },
        enabled: uniqueKmbStopIds.length > 0 || uniqueMtrBusRoutes.length > 0 || ctbTargets.length > 0,
        refetchInterval: QUERY_CONFIG.REFETCH_INTERVAL,
        staleTime: QUERY_CONFIG.STALE_TIME,
    });

    const { visibleItems, offHoursCount } = useMemo(() => {
        if (isLoading || !etasByStopRoute) {
            return { visibleItems: items, offHoursCount: 0 };
        }
        let offCount = 0;
        const active: NearbyBusRouteItem[] = [];
        for (const item of items) {
            const isMtrBus = item.mode === 'BUS';
            const isCtb = item.mode === 'CTB';
            const liveKey = isMtrBus
                ? `BUS_${normalizeStopId(item.stopId)}_${item.route.toUpperCase()}`
                : isCtb
                    ? `CTB_${item.stopId}_${item.route.toUpperCase()}_${item.bound ?? ''}`
                    : `KMB_${item.stopId}_${item.route.toUpperCase()}`;

            const wasQueried = isMtrBus
                ? queriedMtrRouteSet.has(item.route)
                : isCtb
                    ? queriedCtbKeySet.has(liveKey)
                    : queriedKmbStopSet.has(item.stopId);

            const hasUpcoming = (etasByStopRoute[liveKey] ?? []).some(
                (e) => typeof e.ttiMinutes === 'number' || Boolean(e.time)
            );

            if (wasQueried && !hasUpcoming) {
                offCount += 1;
                if (showOffHours) active.push(item);
            } else {
                active.push(item);
            }
        }
        return { visibleItems: active, offHoursCount: offCount };
    }, [items, isLoading, etasByStopRoute, queriedKmbStopSet, queriedMtrRouteSet, queriedCtbKeySet, showOffHours]);

    if (items.length === 0) return null;

    return (
        <div
            style={{
                borderRadius: '14px',
                background: 'var(--surface-card)',
                border: '1px solid var(--border-color)',
                overflow: 'hidden',
            }}
        >
            {/* Header */}
            <div
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    padding: '0.6rem 0.9rem 0.5rem',
                    borderBottom: '1px solid var(--border-color)',
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--kmb-color)', fontSize: '0.76rem', fontWeight: 700, letterSpacing: '0.03em', textTransform: 'uppercase' }}>
                    <Bus size={14} />
                    <span>{isTC ? '附近巴士路線' : 'Nearby Bus Routes'}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                        {isTC ? `${visibleItems.length} 條服務中` : `${visibleItems.length} active`}
                    </span>
                    {offHoursCount > 0 && (
                        <button
                            type="button"
                            onClick={() => setShowOffHours((v) => !v)}
                            style={{
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                padding: '0.14rem 0.45rem',
                                borderRadius: '999px',
                                border: '1px solid var(--border-color)',
                                background: showOffHours ? 'rgba(59,130,246,0.16)' : 'transparent',
                                color: showOffHours ? 'var(--primary-color)' : 'var(--text-muted)',
                            }}
                        >
                            {showOffHours
                                ? (isTC ? '隱藏非服務' : 'Hide off-hours')
                                : (isTC ? `+${offHoursCount} 非服務` : `+${offHoursCount} off-hours`)}
                        </button>
                    )}
                </div>
            </div>

            {visibleItems.length === 0 && offHoursCount > 0 && (
                <div style={{ padding: '1.2rem 1rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                    <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                        {isTC ? '附近目前沒有正在服務的巴士路線。' : 'No nearby bus routes are currently operating.'}
                    </span>
                    <button
                        type="button"
                        onClick={() => setShowOffHours(true)}
                        className="near-me-btn"
                        style={{ padding: '0.35rem 0.85rem', fontSize: '0.78rem' }}
                    >
                        {isTC ? `顯示 ${offHoursCount} 條非服務時段路線` : `Show ${offHoursCount} off-hours routes`}
                    </button>
                </div>
            )}

            {/* Route rows */}
            {visibleItems.map((item, idx) => {
                const isMtrBus = item.mode === 'BUS';
                const isCtb = item.mode === 'CTB';
                const dest = isTC ? item.destTc : formatEnglishTransitName(item.destEn);
                const stopName = isTC ? item.stopNameTc : formatEnglishTransitName(item.stopNameEn);
                const liveKey = isMtrBus
                    ? `BUS_${normalizeStopId(item.stopId)}_${item.route.toUpperCase()}`
                    : isCtb
                        ? `CTB_${item.stopId}_${item.route.toUpperCase()}_${item.bound ?? ''}`
                        : `KMB_${item.stopId}_${item.route.toUpperCase()}`;
                const liveEtas = (etasByStopRoute?.[liveKey] ?? []).filter(
                    (e) => typeof e.ttiMinutes === 'number'
                );

                const badgeBg = isMtrBus
                    ? 'rgba(16,185,129,0.16)'
                    : isCtb || item.isJointKmbCtb
                        ? 'rgba(234,179,8,0.16)'
                        : 'rgba(239,68,68,0.16)';
                const badgeBorder = isMtrBus
                    ? 'rgba(16,185,129,0.4)'
                    : isCtb || item.isJointKmbCtb
                        ? 'rgba(234,179,8,0.4)'
                        : 'rgba(239,68,68,0.35)';
                const badgeColor = isMtrBus
                    ? '#10b981'
                    : isCtb || item.isJointKmbCtb
                        ? '#eab308'
                        : '#ef4444';

                return (
                    <button
                        key={`${item.mode}_${item.route}_${item.bound ?? item.mtrBusDir ?? ''}_${item.stopId}`}
                        type="button"
                        className="station-row"
                        onClick={() =>
                            setSelectedBusRoute({
                                mode: item.mode,
                                route: item.route,
                                bound: item.bound,
                                serviceType: item.serviceType,
                                mtrBusDir: item.mtrBusDir,
                                isCircular: item.isCircular,
                                origEn: item.origEn,
                                origTc: item.origTc,
                                destEn: item.destEn,
                                destTc: item.destTc,
                                isJointKmbCtb: item.isJointKmbCtb,
                                initialStopId: item.stopId,
                            })
                        }
                        style={{
                            width: '100%',
                            padding: '0.68rem 0.9rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.65rem',
                            textAlign: 'left',
                            color: 'var(--text-color)',
                            borderBottom: idx === visibleItems.length - 1 ? 'none' : '1px solid var(--border-color)',
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0, flex: 1 }}>
                            <span
                                style={{
                                    minWidth: '50px',
                                    padding: '0.2rem 0.4rem',
                                    borderRadius: '7px',
                                    background: badgeBg,
                                    border: `1px solid ${badgeBorder}`,
                                    color: badgeColor,
                                    fontWeight: 800,
                                    fontSize: '0.88rem',
                                    textAlign: 'center',
                                    flexShrink: 0,
                                }}
                            >
                                {item.route}
                            </span>
                            <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '0.92rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {isTC ? `往 ${dest}` : `To ${dest}`}
                                </div>
                                <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: '0.06rem' }}>
                                    {stopName} · {formatDist(item.distanceKm)}
                                </div>
                            </div>
                        </div>

                        {/* Live ETA pills */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.28rem', flexShrink: 0 }}>
                            {isLoading ? (
                                <span className="shimmer" style={{ width: '44px', height: '20px', display: 'inline-block' }} />
                            ) : liveEtas.length > 0 ? (
                                liveEtas.slice(0, 2).map((eta, i) => {
                                    const pill = formatEtaPill(eta, isTC);
                                    return (
                                        <span
                                            key={eta.id}
                                            style={{
                                                fontSize: i === 0 ? '0.8rem' : '0.72rem',
                                                fontWeight: i === 0 ? 800 : 600,
                                                padding: i === 0 ? '0.18rem 0.45rem' : '0.16rem 0.35rem',
                                                borderRadius: '6px',
                                                background: i === 0
                                                    ? (pill.urgent ? 'rgba(16,185,129,0.18)' : 'rgba(59,130,246,0.16)')
                                                    : 'rgba(255,255,255,0.05)',
                                                color: i === 0
                                                    ? (pill.urgent ? '#10b981' : 'var(--text-color)')
                                                    : 'var(--text-muted)',
                                                whiteSpace: 'nowrap',
                                            }}
                                        >
                                            {formatEtaText(eta, etaFormat, isTC, true)}
                                        </span>
                                    );
                                })
                            ) : (
                                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', opacity: 0.6 }}>--</span>
                            )}
                        </div>
                    </button>
                );
            })}
        </div>
    );
}
