import { useQuery } from '@tanstack/react-query';
import { Bus, Loader2, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { findRoutesAtStop, type StopRouteEntry } from '../services/nearbyBusRoutes';
import { fetchKmbStopEta } from '../services/kmbApi';
import { fetchCtbEta } from '../services/ctbApi';
import { fetchCtbCounterpartEta, mergeChronologicalEtas } from '../services/jointBusEta';
import { fetchBus } from '../services/api';
import { normalizeStopId } from '../services/busStops';
import { QUERY_CONFIG } from '../constants/config';
import { formatEnglishTransitName } from '../utils/text';
import { formatEtaText, getEtaUrgency } from '../utils/etaFormat';
import type { ETA } from '../types/eta';

interface StopRoutesModalProps {
    mode: 'KMB' | 'CTB' | 'BUS';
    stopId: string;
    stopNameEn: string;
    stopNameTc: string;
    stopLat?: number;
    stopLng?: number;
    onClose: () => void;
}

export default function StopRoutesModal({
    mode,
    stopId,
    stopNameEn,
    stopNameTc,
    stopLat,
    stopLng,
    onClose,
}: StopRoutesModalProps) {
    const { language, etaFormat, pushBusRoute } = useAppStore();
    const isTC = language === 'TC';
    const stopTitle = isTC ? stopNameTc : formatEnglishTransitName(stopNameEn);

    const { data: routes, isLoading: loadingRoutes } = useQuery<StopRouteEntry[]>({
        queryKey: ['stop-all-routes', mode, stopId],
        queryFn: () => findRoutesAtStop(mode, stopId, stopNameEn),
        staleTime: 1000 * 60 * 10,
    });

    const { data: etaMap, isLoading: loadingEtas } = useQuery<Record<string, ETA[]>>({
        queryKey: ['stop-all-routes-etas', mode, stopId, routes?.length ?? 0, language],
        queryFn: async () => {
            const map: Record<string, ETA[]> = {};
            if (mode === 'KMB') {
                const jointRoutes = (routes ?? []).filter((r) => r.isJointKmbCtb);
                const [res, jointCtbResults] = await Promise.all([
                    fetchKmbStopEta(stopId, language),
                    Promise.all(
                        jointRoutes.map(async (r) => ({
                            route: r.route.toUpperCase(),
                            etas: await fetchCtbCounterpartEta(r.route, r.bound ?? 'O', stopLat, stopLng, language),
                        }))
                    ),
                ]);
                for (const eta of res.etas) {
                    if (!eta.routeNo) continue;
                    const key = eta.routeNo.toUpperCase();
                    if (!map[key]) map[key] = [];
                    map[key].push(eta);
                }
                for (const { route, etas } of jointCtbResults) {
                    if (etas.length === 0) continue;
                    map[route] = mergeChronologicalEtas(map[route] ?? [], etas);
                }
                return map;
            }
            if (mode === 'CTB' && routes) {
                const results = await Promise.all(
                    routes.slice(0, 15).map(async (r) => {
                        try {
                            const res = await fetchCtbEta(stopId, r.route, r.bound, language);
                            return { key: `${r.route.toUpperCase()}_${r.bound ?? ''}`, etas: res.etas };
                        } catch {
                            return { key: `${r.route.toUpperCase()}_${r.bound ?? ''}`, etas: [] as ETA[] };
                        }
                    })
                );
                for (const item of results) map[item.key] = item.etas;
                return map;
            }
            if (mode === 'BUS' && routes) {
                const uniqueRoutes = Array.from(new Set(routes.map((r) => r.route))).slice(0, 10);
                const results = await Promise.all(
                    uniqueRoutes.map(async (routeNo) => {
                        try {
                            const etas = await fetchBus(routeNo, language);
                            return { routeNo, etas };
                        } catch {
                            return { routeNo, etas: [] as (ETA & { stopId: string })[] };
                        }
                    })
                );
                for (const { routeNo, etas } of results) {
                    for (const e of etas) {
                        const key = `${routeNo.toUpperCase()}_${normalizeStopId(e.stopId)}`;
                        if (!map[key]) map[key] = [];
                        map[key].push(e);
                    }
                }
            }
            return map;
        },
        enabled: Boolean(routes && routes.length > 0),
        refetchInterval: QUERY_CONFIG.REFETCH_INTERVAL,
        staleTime: QUERY_CONFIG.STALE_TIME,
    });

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={isTC ? `${stopTitle} 途經路線` : `All routes at ${stopTitle}`}
            onClick={onClose}
            style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0, 0, 0, 0.6)',
                backdropFilter: 'blur(4px)',
                WebkitBackdropFilter: 'blur(4px)',
                zIndex: 1200,
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                padding: '0.75rem',
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="spring-in"
                style={{
                    width: '100%',
                    maxWidth: '460px',
                    maxHeight: '78vh',
                    background: 'var(--bg-color)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '18px',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    boxShadow: '0 20px 50px rgba(0, 0, 0, 0.45)',
                }}
            >
                {/* Header */}
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.6rem',
                        padding: '0.85rem 1rem',
                        borderBottom: '1px solid var(--border-color)',
                        background: 'var(--surface-card)',
                    }}
                >
                    <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.72rem', fontWeight: 700, color: 'var(--primary-color)', textTransform: 'uppercase' }}>
                            <Bus size={13} />
                            <span>{isTC ? '此站所有路線' : 'All Routes at This Stop'}</span>
                        </div>
                        <div style={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--text-color)', marginTop: '0.1rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {stopTitle}
                        </div>
                    </div>
                    <button
                        type="button"
                        aria-label={isTC ? '關閉' : 'Close'}
                        onClick={onClose}
                        className="refresh-btn"
                        style={{ width: '34px', height: '34px', flexShrink: 0 }}
                    >
                        <X size={16} />
                    </button>
                </div>

                {/* Body */}
                <div style={{ overflowY: 'auto', flex: 1 }}>
                    {loadingRoutes ? (
                        <div style={{ padding: '2rem', display: 'flex', justifyContent: 'center', gap: '0.5rem', color: 'var(--text-muted)' }}>
                            <Loader2 size={18} className="spin" />
                            <span>{isTC ? '載入路線中...' : 'Loading routes...'}</span>
                        </div>
                    ) : !routes || routes.length === 0 ? (
                        <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                            {isTC ? '找不到途經此站的其他路線。' : 'No routes found for this stop.'}
                        </div>
                    ) : (
                        routes.map((r, idx) => {
                            const dest = isTC ? r.destTc : formatEnglishTransitName(r.destEn);
                            const etaKey =
                                r.mode === 'KMB'
                                    ? r.route.toUpperCase()
                                    : r.mode === 'CTB'
                                        ? `${r.route.toUpperCase()}_${r.bound ?? ''}`
                                        : `${r.route.toUpperCase()}_${normalizeStopId(r.stopId)}`;
                            const liveEtas = (etaMap?.[etaKey] ?? []).filter(
                                (e) => typeof e.ttiMinutes === 'number' || Boolean(e.time)
                            );
                            const badgeColor =
                                r.mode === 'BUS'
                                    ? '#10b981'
                                    : r.mode === 'CTB' || r.isJointKmbCtb
                                        ? '#eab308'
                                        : '#ef4444';

                            return (
                                <button
                                    key={`${r.mode}_${r.route}_${r.bound ?? r.mtrBusDir ?? ''}_${idx}`}
                                    type="button"
                                    className="station-row"
                                    onClick={() => {
                                        pushBusRoute({
                                            mode: r.mode,
                                            route: r.route,
                                            bound: r.bound,
                                            serviceType: r.serviceType,
                                            mtrBusDir: r.mtrBusDir,
                                            isCircular: r.isCircular,
                                            origEn: r.origEn,
                                            origTc: r.origTc,
                                            destEn: r.destEn,
                                            destTc: r.destTc,
                                            isJointKmbCtb: r.isJointKmbCtb,
                                            initialStopId: r.stopId,
                                        });
                                        onClose();
                                    }}
                                    style={{
                                        width: '100%',
                                        padding: '0.72rem 1rem',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: '0.6rem',
                                        textAlign: 'left',
                                        color: 'var(--text-color)',
                                        borderBottom: idx === routes.length - 1 ? 'none' : '1px solid var(--border-color)',
                                    }}
                                >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0, flex: 1 }}>
                                        <span
                                            style={{
                                                minWidth: '48px',
                                                padding: '0.2rem 0.35rem',
                                                borderRadius: '7px',
                                                border: `1.5px solid ${badgeColor}`,
                                                color: badgeColor,
                                                fontWeight: 800,
                                                fontSize: '0.86rem',
                                                textAlign: 'center',
                                                flexShrink: 0,
                                            }}
                                        >
                                            {r.route}
                                        </span>
                                        <div style={{ minWidth: 0, flex: 1 }}>
                                            <div style={{ fontSize: '0.9rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {isTC ? `往 ${dest}` : `To ${dest}`}
                                            </div>
                                        </div>
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                                        {loadingEtas ? (
                                            <span className="shimmer" style={{ width: '44px', height: '20px', display: 'inline-block' }} />
                                        ) : liveEtas.length > 0 ? (
                                            liveEtas.slice(0, 2).map((eta, i) => {
                                                const urgency = getEtaUrgency(eta);
                                                const isArriving = urgency === 'arriving';
                                                const isSoon = urgency === 'soon';
                                                return (
                                                    <span
                                                        key={eta.id}
                                                        style={{
                                                            fontSize: i === 0 ? '0.82rem' : '0.72rem',
                                                            fontWeight: i === 0 ? 800 : 600,
                                                            padding: '0.16rem 0.42rem',
                                                            borderRadius: '6px',
                                                            background: i === 0
                                                                ? (isArriving ? 'rgba(16,185,129,0.18)' : isSoon ? 'rgba(245,158,11,0.16)' : 'rgba(59,130,246,0.14)')
                                                                : 'var(--drawer-bg)',
                                                            color: i === 0
                                                                ? (isArriving ? '#10b981' : isSoon ? 'var(--badge-ctb-text)' : 'var(--text-color)')
                                                                : 'var(--text-muted)',
                                                            whiteSpace: 'nowrap',
                                                        }}
                                                    >
                                                        {formatEtaText(eta, etaFormat, isTC, true)}
                                                    </span>
                                                );
                                            })
                                        ) : (
                                            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', opacity: 0.6 }}>--</span>
                                        )}
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
}
