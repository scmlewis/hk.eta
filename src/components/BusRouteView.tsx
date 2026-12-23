import { lazy, Suspense, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, Check, ChevronDown, ChevronUp, Clock, Layers, Loader2, LocateFixed, Map as MapIcon, Pin, RotateCw, Share2, Star, Ticket } from 'lucide-react';
import { useAppStore, getStationFavoriteKey, type ActiveBusRoute } from '../store/useAppStore';
import { OPERATORS } from '../constants/operators';
import { QUERY_CONFIG } from '../constants/config';
import { getKmbStopsForRoute, loadKmbRoutes } from '../services/kmbCatalog';
import { fetchKmbEta } from '../services/kmbApi';
import { fetchCtbRouteStops, fetchCtbEta } from '../services/ctbApi';
import { fetchGmbRouteVariants, fetchGmbRouteStops, fetchGmbEta, fetchGmbStopCoords } from '../services/gmbApi';
import { fetchNlbRouteStops, fetchNlbEta, loadNlbRoutes } from '../services/nlbApi';
import { loadBusFares, lookupBusFare, resolveStopFare, formatFare } from '../services/fares';
import { fetchBus } from '../services/api';
import { normalizeStopId } from '../services/busStops';
import { getMtrBusDirections } from '../services/mtrBusRoute';
import { fetchMergedJointEta } from '../services/jointBusEta';
import { fetchRealRouteGeometry } from '../services/routeGeometry';
import { getCurrentPosition } from '../utils/geolocation';
import { findNearestReachableStop, MAX_ROUTE_REACH_KM } from '../services/nearbyBusRoutes';
import { formatEnglishTransitName } from '../utils/text';
import { formatEtaText, formatUpdatedClock, getEtaUrgency, getHeadwayGapMinutes } from '../utils/etaFormat';
import StopRoutesModal from './StopRoutesModal';
import { TransitModeIcon } from './icons/TransitIcons';
import type { ETA, Station } from '../types/eta';

const RouteMap = lazy(() => import('./RouteMap'));

interface NormalizedBusStop {
    id: string;
    seq: number;
    nameEn: string;
    nameTc: string;
    lat?: number;
    lng?: number;
    fare?: string;
}

function formatDist(km: number): string {
    return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}

function InlineStopEta({
    route,
    stop,
    station,
    kmbCandidates,
    onOpenAllRoutes,
}: {
    route: ActiveBusRoute;
    stop: NormalizedBusStop;
    station: Station;
    kmbCandidates?: NormalizedBusStop[];
    onOpenAllRoutes?: () => void;
}) {
    const { language, etaFormat, pinnedStop, setPinnedStop } = useAppStore();
    const isTC = language === 'TC';
    const isPinned = Boolean(pinnedStop && getStationFavoriteKey(pinnedStop) === getStationFavoriteKey(station));

    const isMtrBus = route.mode === 'BUS';

    // Shared route-wide query for MTR Bus (1 request serves all stops on the route!)
    const {
        data: mtrBusAllEtas,
        isLoading: mtrBusLoading,
        isError: mtrBusError,
        refetch: refetchMtrBus,
        isFetching: mtrBusFetching,
        dataUpdatedAt: mtrBusUpdatedAt,
    } = useQuery({
        queryKey: ['mtr-bus-route-eta', route.route, language],
        queryFn: () => fetchBus(route.route, language),
        enabled: isMtrBus,
        refetchInterval: QUERY_CONFIG.REFETCH_INTERVAL,
        staleTime: QUERY_CONFIG.STALE_TIME,
    });

    const queryKey = useMemo(
        () => [
            'inline-eta',
            route.mode,
            route.route,
            route.bound ?? '',
            route.serviceType ?? '',
            route.gmbRouteId ?? '',
            route.gmbRouteSeq ?? '',
            route.nlbRouteId ?? '',
            route.isJointKmbCtb ? 'joint' : 'single',
            stop.id,
            stop.seq,
            language,
        ],
        [route, stop.id, stop.seq, language]
    );

    const {
        data: nonMtrData,
        isLoading: nonMtrLoading,
        isError: nonMtrError,
        refetch: refetchNonMtr,
        isFetching: nonMtrFetching,
        dataUpdatedAt: nonMtrUpdatedAt,
    } = useQuery<{ etas: ETA[]; message?: string; isMerged?: boolean }, Error>({
        queryKey,
        enabled: !isMtrBus,
        queryFn: async () => {
            if ((route.mode === 'KMB' || route.mode === 'CTB') && route.isJointKmbCtb) {
                const res = await fetchMergedJointEta({
                    primaryOperator: route.mode,
                    stopId: stop.id,
                    route: route.route,
                    bound: route.bound ?? 'O',
                    serviceType: route.serviceType ?? '1',
                    lat: stop.lat,
                    lng: stop.lng,
                    lang: language,
                    kmbStopCandidates: kmbCandidates,
                });
                return { etas: res.etas, isMerged: res.isMerged };
            }
            if (route.mode === 'KMB') {
                const res = await fetchKmbEta(stop.id, route.route, route.serviceType ?? '1', route.bound, language);
                return { etas: res.etas.map((e) => ({ ...e, operator: 'KMB' as const })) };
            }
            if (route.mode === 'CTB') {
                const res = await fetchCtbEta(stop.id, route.route, route.bound, language);
                return { etas: res.etas.map((e) => ({ ...e, operator: 'CTB' as const })) };
            }
            if (route.mode === 'GMB' && route.gmbRouteId && route.gmbRouteSeq) {
                const dest = isTC ? route.destTc : route.destEn;
                const res = await fetchGmbEta(route.gmbRouteId, route.gmbRouteSeq, stop.seq, language, {
                    destination: dest,
                    routeCode: route.route,
                });
                return { etas: res.etas, message: res.message };
            }
            if (route.mode === 'NLB' && route.nlbRouteId) {
                const dest = isTC ? route.destTc : route.destEn;
                const res = await fetchNlbEta(route.nlbRouteId, stop.id, language, {
                    destination: dest,
                    routeNo: route.route,
                });
                return { etas: res.etas, message: res.message };
            }
            return { etas: [] };
        },
        refetchInterval: QUERY_CONFIG.REFETCH_INTERVAL,
        staleTime: QUERY_CONFIG.STALE_TIME,
    });

    const data = useMemo(() => {
        if (isMtrBus) {
            const targetId = normalizeStopId(stop.id);
            const stopEtas = (mtrBusAllEtas ?? []).filter(
                (e) => normalizeStopId(e.stopId) === targetId
            );
            return { etas: stopEtas };
        }
        return nonMtrData;
    }, [isMtrBus, mtrBusAllEtas, stop.id, nonMtrData]);

    const isLoading = isMtrBus ? mtrBusLoading : nonMtrLoading;
    const isError = isMtrBus ? mtrBusError : nonMtrError;
    const isFetching = isMtrBus ? mtrBusFetching : nonMtrFetching;
    const refetch = isMtrBus ? refetchMtrBus : refetchNonMtr;
    const updatedAt = isMtrBus ? mtrBusUpdatedAt : nonMtrUpdatedAt;
    const updatedClock = updatedAt ? formatUpdatedClock(updatedAt) : '';

    if (isLoading) {
        return (
            <div style={{ padding: '0.65rem 0.85rem 0.75rem 2.4rem', display: 'flex', flexDirection: 'column', gap: '0.4rem', background: 'var(--drawer-bg)', borderTop: '1px solid var(--border-color)' }}>
                <div className="shimmer" style={{ height: '50px', borderRadius: '10px', width: '100%' }} />
                <div className="shimmer" style={{ height: '34px', borderRadius: '8px', width: '100%' }} />
                <div className="shimmer" style={{ height: '34px', borderRadius: '8px', width: '82%' }} />
            </div>
        );
    }

    if (isError) {
        return (
            <div style={{ padding: '0.7rem 0.9rem 0.75rem 2.4rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', color: 'var(--badge-kmb-text)', fontSize: '0.82rem', background: 'var(--drawer-bg)', borderTop: '1px solid var(--border-color)' }}>
                <span>{isTC ? '暫時未能讀取到站時間' : 'Unable to load arrivals'}</span>
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        refetch();
                    }}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                        padding: '0.25rem 0.55rem',
                        borderRadius: '6px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--surface-card)',
                        color: 'var(--text-color)',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                    }}
                >
                    <RotateCw size={12} />
                    <span>{isTC ? '重試' : 'Retry'}</span>
                </button>
            </div>
        );
    }

    const etas = (data?.etas ?? []).slice(0, 4);

    return (
        <div style={{ padding: '0.6rem 0.85rem 0.8rem 2.35rem', background: 'var(--drawer-bg)', borderTop: '1px solid var(--border-color)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem', marginBottom: '0.48rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', minWidth: 0 }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        {data?.isMerged
                            ? (isTC ? '九巴 · 城巴合併班次' : 'Merged KMB · CTB')
                            : (isTC ? '即將到站' : 'Upcoming Arrivals')}
                    </span>
                    {updatedClock && (
                        <span style={{ fontSize: '0.66rem', color: 'var(--text-muted)', opacity: 0.72, fontVariantNumeric: 'tabular-nums' }}>
                            · {updatedClock}
                        </span>
                    )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.28rem', flexShrink: 0 }}>
                    {onOpenAllRoutes && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onOpenAllRoutes();
                            }}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                padding: '0.2rem 0.5rem',
                                borderRadius: '6px',
                                border: '1px solid var(--border-color)',
                                background: 'var(--surface-card)',
                                color: 'var(--text-muted)',
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                whiteSpace: 'nowrap',
                            }}
                        >
                            <Layers size={11} />
                            <span>{isTC ? '同站路線' : 'All Routes'}</span>
                        </button>
                    )}
                    <button
                        type="button"
                        aria-label={isPinned ? (isTC ? '取消置頂' : 'Unpin stop') : (isTC ? '置頂此站' : 'Pin stop')}
                        onClick={(e) => {
                            e.stopPropagation();
                            setPinnedStop(isPinned ? null : station);
                        }}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.22rem',
                            padding: '0.2rem 0.5rem',
                            borderRadius: '6px',
                            border: `1px solid ${isPinned ? 'var(--primary-color)' : 'var(--border-color)'}`,
                            background: isPinned ? 'rgba(59,130,246,0.16)' : 'var(--surface-card)',
                            color: isPinned ? 'var(--primary-color)' : 'var(--text-muted)',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                        }}
                    >
                        <Pin size={11} />
                        <span>{isPinned ? (isTC ? '已置頂' : 'Pinned') : (isTC ? '置頂' : 'Pin')}</span>
                    </button>
                    <button
                        type="button"
                        aria-label={isTC ? '重新整理此站班次' : 'Refresh stop arrivals'}
                        onClick={(e) => {
                            e.stopPropagation();
                            refetch();
                        }}
                        style={{ padding: '4px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}
                    >
                        <RotateCw size={13} className={isFetching ? 'spin' : ''} />
                    </button>
                </div>
            </div>

            {etas.length === 0 ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', color: 'var(--text-muted)', padding: '0.45rem 0.65rem', borderRadius: '8px', background: 'var(--surface-card)', border: '1px dashed var(--border-color)' }}>
                    <Clock size={14} style={{ opacity: 0.7, flexShrink: 0 }} />
                    <span>{data?.message || (isTC ? '暫無班次資料' : 'No upcoming departures')}</span>
                </div>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontVariantNumeric: 'tabular-nums' }}>
                    {etas.map((eta, idx) => {
                        const isFirst = idx === 0;
                        const urgency = getEtaUrgency(eta);
                        const isArriving = urgency === 'arriving';
                        const isSoon = urgency === 'soon';
                        const gapMins = idx > 0 ? getHeadwayGapMinutes(eta, etas[idx - 1]) : null;
                        const opColor = eta.operator === 'CTB' ? 'var(--badge-ctb-text)' : eta.operator === 'KMB' ? 'var(--badge-kmb-text)' : undefined;
                        const opBg = eta.operator === 'CTB' ? 'rgba(234,179,8,0.16)' : eta.operator === 'KMB' ? 'rgba(239,68,68,0.14)' : undefined;
                        const opLabel = eta.operator === 'CTB' ? (isTC ? '城巴' : 'CTB') : eta.operator === 'KMB' ? (isTC ? '九巴' : 'KMB') : null;

                        const heroBg = isArriving
                            ? 'rgba(16, 185, 129, 0.12)'
                            : isSoon
                                ? 'rgba(245, 158, 11, 0.11)'
                                : 'rgba(59, 130, 246, 0.1)';
                        const heroBorder = isArriving
                            ? '1px solid rgba(16, 185, 129, 0.34)'
                            : isSoon
                                ? '1px solid rgba(245, 158, 11, 0.34)'
                                : '1px solid rgba(59, 130, 246, 0.26)';
                        const waitColor = isArriving
                            ? '#10b981'
                            : isSoon
                                ? 'var(--badge-ctb-text)'
                                : 'var(--text-color)';

                        const cleanRemark = eta.remark && !/scheduled|原定班次/i.test(eta.remark) ? eta.remark : undefined;

                        if (isFirst) {
                            const hasNumeric = typeof eta.ttiMinutes === 'number';
                            return (
                                <div
                                    key={eta.id}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: '0.6rem',
                                        padding: '0.52rem 0.72rem',
                                        borderRadius: '10px',
                                        background: heroBg,
                                        border: heroBorder,
                                    }}
                                >
                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', minWidth: 0, flexWrap: 'wrap' }}>
                                        {isArriving ? (
                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '1.08rem', fontWeight: 800, color: '#10b981' }}>
                                                <span className="live-dot" style={{ width: '7px', height: '7px' }} />
                                                {isTC ? '即將抵達' : 'Arriving'}
                                            </span>
                                        ) : etaFormat === 'clock' && eta.time ? (
                                            <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.4rem' }}>
                                                <span style={{ fontSize: '1.35rem', fontWeight: 800, lineHeight: 1.05, color: waitColor }}>
                                                    {eta.time}
                                                </span>
                                                {hasNumeric && (
                                                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                                                        {isTC ? `${eta.ttiMinutes} 分鐘` : `${eta.ttiMinutes} min`}
                                                    </span>
                                                )}
                                            </div>
                                        ) : hasNumeric ? (
                                            <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.22rem' }}>
                                                <span style={{ fontSize: '1.52rem', fontWeight: 800, lineHeight: 1, letterSpacing: '-0.02em', color: waitColor }}>
                                                    {eta.ttiMinutes}
                                                </span>
                                                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                                                    {isTC ? '分鐘' : 'min'}
                                                </span>
                                            </div>
                                        ) : (
                                            <span style={{ fontSize: '0.94rem', fontWeight: 700, color: 'var(--text-color)' }}>
                                                {formatEtaText(eta, etaFormat, isTC, false)}
                                            </span>
                                        )}

                                        {eta.time && etaFormat !== 'clock' && (
                                            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                                                {eta.time}
                                            </span>
                                        )}

                                        {route.isJointKmbCtb && opLabel && (
                                            <span style={{ fontSize: '0.66rem', fontWeight: 800, padding: '1px 6px', borderRadius: '4px', background: opBg, color: opColor }}>
                                                {opLabel}
                                            </span>
                                        )}
                                    </div>

                                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.2rem', flexShrink: 0 }}>
                                        {(hasNumeric || eta.isScheduled) && (
                                            <span
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '0.28rem',
                                                    fontSize: '0.68rem',
                                                    fontWeight: 700,
                                                    padding: '2px 7px',
                                                    borderRadius: '999px',
                                                    background: eta.isScheduled ? 'var(--surface-card)' : 'rgba(16,185,129,0.14)',
                                                    border: eta.isScheduled ? '1px dashed var(--border-color)' : '1px solid rgba(16,185,129,0.28)',
                                                    color: eta.isScheduled ? 'var(--text-muted)' : '#10b981',
                                                }}
                                            >
                                                {!eta.isScheduled && (
                                                    <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: '#10b981' }} />
                                                )}
                                                {eta.isScheduled ? (isTC ? '預定班次' : 'Sched') : (isTC ? '實時' : 'Live')}
                                            </span>
                                        )}
                                        {cleanRemark && hasNumeric && (
                                            <span style={{ fontSize: '0.67rem', color: 'var(--text-muted)', maxWidth: '125px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                {cleanRemark}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            );
                        }

                        return (
                            <div
                                key={eta.id}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '0.5rem',
                                    padding: '0.32rem 0.68rem',
                                    borderRadius: '8px',
                                    background: 'var(--surface-card)',
                                    border: '1px solid var(--border-color)',
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', opacity: 0.65, width: '14px' }}>
                                        {idx + 1}
                                    </span>
                                    <span style={{ fontSize: '0.9rem', fontWeight: 700, color: waitColor, minWidth: '54px' }}>
                                        {formatEtaText(eta, etaFormat, isTC, false)}
                                    </span>
                                    {eta.time && etaFormat === 'relative' && (
                                        <span style={{ fontSize: '0.77rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                                            {eta.time}
                                        </span>
                                    )}
                                    {gapMins !== null && (
                                        <span
                                            title={isTC ? `與前車相隔 ${gapMins} 分鐘` : `${gapMins} min after previous bus`}
                                            style={{
                                                fontSize: '0.66rem',
                                                fontWeight: 600,
                                                color: 'var(--text-muted)',
                                                opacity: 0.78,
                                                padding: '0 4px',
                                                borderRadius: '4px',
                                                background: 'var(--drawer-bg)',
                                            }}
                                        >
                                            +{gapMins}{isTC ? '分' : 'm'}
                                        </span>
                                    )}
                                    {route.isJointKmbCtb && opLabel && (
                                        <span style={{ fontSize: '0.65rem', fontWeight: 700, padding: '1px 5px', borderRadius: '4px', background: opBg, color: opColor }}>
                                            {opLabel}
                                        </span>
                                    )}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.32rem', flexShrink: 0 }}>
                                    {cleanRemark && typeof eta.ttiMinutes === 'number' && (
                                        <span style={{ fontSize: '0.67rem', color: 'var(--text-muted)', maxWidth: '100px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            {cleanRemark}
                                        </span>
                                    )}
                                    {(typeof eta.ttiMinutes === 'number' || eta.isScheduled) && (
                                        <span style={{
                                            fontSize: '0.66rem',
                                            fontWeight: 600,
                                            padding: '1px 6px',
                                            borderRadius: '999px',
                                            background: eta.isScheduled ? 'transparent' : 'rgba(16,185,129,0.1)',
                                            border: eta.isScheduled ? '1px dashed var(--border-color)' : '1px solid rgba(16,185,129,0.22)',
                                            color: eta.isScheduled ? 'var(--text-muted)' : '#10b981',
                                        }}>
                                            {eta.isScheduled ? (isTC ? '預定' : 'Sched') : (isTC ? '實時' : 'Live')}
                                        </span>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

export default function BusRouteView({ route }: { route: ActiveBusRoute }) {
    const { language, setSelectedBusRoute, favoriteStations, toggleFavorite, lastNearbyCoords, setLastNearbyCoords } = useAppStore();
    const isTC = language === 'TC';
    const op = OPERATORS[route.mode];

    const [expandedStopId, setExpandedStopId] = useState<string | null>(route.initialStopId ?? null);
    const [showMap, setShowMap] = useState(false);
    const [mapExpanded, setMapExpanded] = useState(false);
    const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
    const [nearestInfo, setNearestInfo] = useState<{ stopId: string; distKm: number } | null>(null);
    const [outOfReachDistKm, setOutOfReachDistKm] = useState<number | null>(null);
    const [isLocatingStop, setIsLocatingStop] = useState(false);
    const [locError, setLocError] = useState<string | null>(null);
    const [copiedLink, setCopiedLink] = useState(false);
    const [allRoutesStop, setAllRoutesStop] = useState<NormalizedBusStop | null>(null);
    const stopRefs = useRef<Record<string, HTMLDivElement | null>>({});
    const mapWrapRef = useRef<HTMLDivElement | null>(null);

    const scrollStopIntoAnchor = useCallback((stopId: string) => {
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
                const el = stopRefs.current[stopId];
                if (!el) return;
                const rootStyle = getComputedStyle(document.documentElement);
                const headerH = parseFloat(rootStyle.getPropertyValue('--app-header-height')) || 56;
                const pinnedH = parseFloat(rootStyle.getPropertyValue('--pinned-bar-height')) || 0;
                const mapH = mapWrapRef.current ? mapWrapRef.current.getBoundingClientRect().height : 0;
                const stickyOffset = headerH + pinnedH + mapH + 10;
                const targetTop = el.getBoundingClientRect().top + window.scrollY - stickyOffset;
                window.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
            });
        });
    }, []);

    const handleShareRoute = async () => {
        const shareUrl = window.location.href;
        const shareTitle = `HK.ETA · ${route.route}${destLabel ? (isTC ? ` 往 ${destLabel}` : ` To ${destLabel}`) : ''}`;
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            try {
                await navigator.share({ title: shareTitle, url: shareUrl });
                return;
            } catch {
                // user cancelled or share unavailable — fall back to clipboard
            }
        }
        try {
            await navigator.clipboard.writeText(shareUrl);
            setCopiedLink(true);
            setTimeout(() => setCopiedLink(false), 1800);
        } catch {
            // ignore clipboard errors
        }
    };

    // Reset expanded stop when route/direction changes
    useEffect(() => {
        setExpandedStopId(route.initialStopId ?? null);
        setNearestInfo(null);
        setOutOfReachDistKm(null);
        setLocError(null);
    }, [route.mode, route.route, route.bound, route.serviceType, route.gmbRouteId, route.gmbRouteSeq, route.nlbRouteId, route.mtrBusDir, route.initialStopId]);

    const toggleStopExpanded = useCallback((stopId: string) => {
        setExpandedStopId((prev) => {
            const next = prev === stopId ? null : stopId;
            if (next) {
                scrollStopIntoAnchor(next);
            }
            return next;
        });
    }, [scrollStopIntoAnchor]);

    const handleMapStopSelect = useCallback((stopId: string) => {
        setExpandedStopId(stopId);
        if (mapExpanded) {
            setMapExpanded(false);
            window.setTimeout(() => scrollStopIntoAnchor(stopId), 230);
        } else {
            scrollStopIntoAnchor(stopId);
        }
    }, [mapExpanded, scrollStopIntoAnchor]);

    // Fetch ordered stop list for the active route
    const { data: stops, isLoading, isError, error } = useQuery<NormalizedBusStop[], Error>({
        queryKey: [
            'bus-route-stops',
            route.mode,
            route.route,
            route.bound ?? '',
            route.serviceType ?? '',
            route.gmbRouteId ?? '',
            route.gmbRouteSeq ?? '',
            route.nlbRouteId ?? '',
            route.mtrBusDir ?? '',
        ],
        queryFn: async () => {
            if (route.mode === 'BUS') {
                const dirs = getMtrBusDirections(route.route);
                const chosen = dirs.find((d) => d.dir === route.mtrBusDir) ?? dirs[0];
                return chosen?.stops ?? [];
            }
            if (route.mode === 'KMB') {
                const key = `${route.route}_${route.bound ?? 'O'}_${route.serviceType ?? '1'}`;
                const list = await getKmbStopsForRoute(key);
                return list.map((s, i) => ({ id: s.id, seq: i + 1, nameEn: s.nameEn, nameTc: s.nameTc, lat: s.lat, lng: s.lng }));
            }
            if (route.mode === 'CTB') {
                const list = await fetchCtbRouteStops(route.route, route.bound ?? 'O');
                return list.map((s, i) => ({ id: s.id, seq: i + 1, nameEn: s.nameEn, nameTc: s.nameTc, lat: s.lat, lng: s.lng }));
            }
            if (route.mode === 'GMB' && route.gmbRouteId && route.gmbRouteSeq) {
                const list = await fetchGmbRouteStops(route.gmbRouteId, route.gmbRouteSeq);
                return list.map((s) => ({ id: String(s.stopId), seq: s.stopSeq, nameEn: s.nameEn, nameTc: s.nameTc }));
            }
            if (route.mode === 'NLB' && route.nlbRouteId) {
                const list = await fetchNlbRouteStops(route.nlbRouteId);
                return list.map((s, i) => ({ id: s.stopId, seq: i + 1, nameEn: s.nameEn, nameTc: s.nameTc, lat: s.lat, lng: s.lng, fare: s.fare }));
            }
            return [];
        },
        staleTime: Infinity,
    });

    // Auto-scroll to initialStopId once the stop list has loaded (e.g. from Nearby or Favorites)
    useEffect(() => {
        if (!route.initialStopId || !stops || stops.length === 0) return;
        const targetId = route.initialStopId;
        const timer = window.setTimeout(() => {
            scrollStopIntoAnchor(targetId);
        }, 120);
        return () => window.clearTimeout(timer);
    }, [route.initialStopId, stops, scrollStopIntoAnchor]);

    // When viewing a joint route from CTB primary, also load KMB stop list so we can match coordinates
    const { data: kmbJointStops } = useQuery<NormalizedBusStop[]>({
        queryKey: ['kmb-joint-stops', route.route, route.bound ?? 'O'],
        queryFn: async () => {
            const list = await getKmbStopsForRoute(`${route.route}_${route.bound ?? 'O'}_1`);
            return list.map((s, i) => ({ id: s.id, seq: i + 1, nameEn: s.nameEn, nameTc: s.nameTc, lat: s.lat, lng: s.lng }));
        },
        enabled: route.mode === 'CTB' && Boolean(route.isJointKmbCtb),
        staleTime: Infinity,
    });

    const handleReverseDirection = useCallback(async () => {
        if (route.mode === 'KMB') {
            const nextBound: 'O' | 'I' = (route.bound ?? 'O') === 'O' ? 'I' : 'O';
            const allKmb = await loadKmbRoutes().catch(() => []);
            const match = allKmb.find(
                (r) => r.route === route.route && r.bound === nextBound && r.serviceType === (route.serviceType ?? '1')
            ) ?? allKmb.find((r) => r.route === route.route && r.bound === nextBound);
            if (!match) return;
            setSelectedBusRoute({
                ...route,
                bound: nextBound,
                serviceType: match.serviceType,
                origEn: match.origEn,
                origTc: match.origTc,
                destEn: match.destEn,
                destTc: match.destTc,
            });
            return;
        }
        if (route.mode === 'CTB') {
            const nextBound: 'O' | 'I' = (route.bound ?? 'O') === 'O' ? 'I' : 'O';
            setSelectedBusRoute({
                ...route,
                bound: nextBound,
                origEn: route.destEn,
                origTc: route.destTc,
                destEn: route.origEn,
                destTc: route.origTc,
            });
            return;
        }
        if (route.mode === 'GMB' && route.gmbRegion && route.gmbRouteId) {
            const variants = await fetchGmbRouteVariants(route.gmbRegion, route.route).catch(() => []);
            const currentVar = variants.find((v) => v.routeId === route.gmbRouteId);
            const otherDir = currentVar?.directions.find((d) => d.routeSeq !== route.gmbRouteSeq);
            if (!otherDir) return;
            setSelectedBusRoute({
                ...route,
                gmbRouteSeq: otherDir.routeSeq,
                origEn: otherDir.origEn,
                origTc: otherDir.origTc,
                destEn: otherDir.destEn,
                destTc: otherDir.destTc,
            });
            return;
        }
        if (route.mode === 'NLB') {
            const allNlb = await loadNlbRoutes().catch(() => []);
            const other = allNlb.find((r) => r.routeNo === route.route && r.routeId !== route.nlbRouteId);
            if (!other) return;
            const partsEn = other.nameEn.split('>').map((s) => s.trim());
            const partsTc = other.nameTc.split('>').map((s) => s.trim());
            setSelectedBusRoute({
                ...route,
                nlbRouteId: other.routeId,
                origEn: partsEn[0],
                origTc: partsTc[0],
                destEn: partsEn[partsEn.length - 1],
                destTc: partsTc[partsTc.length - 1],
            });
            return;
        }
        if (route.mode === 'BUS' && !route.isCircular) {
            const dirs = getMtrBusDirections(route.route);
            const other = dirs.find((d) => d.dir !== route.mtrBusDir);
            if (!other) return;
            setSelectedBusRoute({
                ...route,
                mtrBusDir: other.dir,
                origEn: other.origEn,
                origTc: other.origTc,
                destEn: other.destEn,
                destTc: other.destTc,
                initialStopId: undefined,
            });
        }
    }, [route, setSelectedBusRoute]);

    const handleSnapNearestStop = useCallback(async () => {
        if (!stops || stops.length === 0 || isLocatingStop) return;
        const stopsWithCoords = stops.filter((s) => typeof s.lat === 'number' && typeof s.lng === 'number');
        if (stopsWithCoords.length === 0) {
            setLocError(isTC ? '此路線暫無車站座標資料' : 'No stop coordinates available for this route');
            return;
        }
        setIsLocatingStop(true);
        setLocError(null);
        setOutOfReachDistKm(null);
        try {
            const coords = await getCurrentPosition();
            const freshCoords = { lat: coords.latitude, lng: coords.longitude };
            setUserCoords(freshCoords);
            setLastNearbyCoords?.(freshCoords);
            const match = findNearestReachableStop(coords.latitude, coords.longitude, stopsWithCoords, MAX_ROUTE_REACH_KM);
            if (match && match.withinReach) {
                setNearestInfo({ stopId: match.stop.id, distKm: match.distKm });
                setExpandedStopId(match.stop.id);
                scrollStopIntoAnchor(match.stop.id);
            } else {
                setNearestInfo(null);
                setOutOfReachDistKm(match ? match.distKm : null);
            }
        } catch (err) {
            setLocError(typeof err === 'string' ? err : (isTC ? '無法取得定位' : 'Unable to get location'));
        } finally {
            setIsLocatingStop(false);
        }
    }, [stops, isLocatingStop, isTC, scrollStopIntoAnchor, setLastNearbyCoords]);

    const toStation = (stop: NormalizedBusStop): Station => ({
        id: stop.id,
        name: stop.nameEn,
        nameTc: stop.nameTc,
        line: route.route,
        mode: route.mode,
        bound: route.bound,
        serviceType: route.serviceType,
        gmbRegion: route.gmbRegion,
        gmbRouteId: route.gmbRouteId,
        gmbRouteSeq: route.gmbRouteSeq,
        gmbStopSeq: stop.seq,
        nlbRouteId: route.nlbRouteId,
        destEn: route.destEn,
        destTc: route.destTc,
        isJointKmbCtb: route.isJointKmbCtb,
        lat: stop.lat,
        lng: stop.lng,
    });

    const destLabel = isTC
        ? (route.destTc || route.destEn || '')
        : formatEnglishTransitName(route.destEn || route.destTc || '');
    const origLabel = isTC
        ? (route.origTc || route.origEn || '')
        : formatEnglishTransitName(route.origEn || route.origTc || '');

    // Check whether an opposite direction exists (hides ⇄ cleanly on circular / one-way routes like KMB 5D)
    const { data: hasReverseDir } = useQuery<boolean>({
        queryKey: ['bus-has-reverse', route.mode, route.route, route.bound ?? '', route.gmbRegion ?? '', route.gmbRouteId ?? ''],
        queryFn: async () => {
            if (route.isCircular) return false;
            if (/\(circular\)|循環/i.test(`${route.destEn ?? ''} ${route.destTc ?? ''}`)) return false;
            if (route.mode === 'KMB') {
                const allKmb = await loadKmbRoutes().catch(() => []);
                const otherBound: 'O' | 'I' = (route.bound ?? 'O') === 'O' ? 'I' : 'O';
                return allKmb.some((r) => r.route === route.route && r.bound === otherBound);
            }
            if (route.mode === 'BUS') {
                return getMtrBusDirections(route.route).length > 1;
            }
            if (route.mode === 'NLB') {
                const allNlb = await loadNlbRoutes().catch(() => []);
                return allNlb.filter((r) => r.routeNo === route.route).length > 1;
            }
            return true;
        },
        staleTime: Infinity,
    });
    const canReverse = !route.isCircular && hasReverseDir !== false;
    const hasCoords = Boolean(stops?.some((s) => typeof s.lat === 'number' && typeof s.lng === 'number'));
    const canShowMap = hasCoords || (route.mode === 'GMB' && Boolean(stops && stops.length > 0));

    const { data: busFaresCatalog } = useQuery({
        queryKey: ['fares', 'bus'],
        queryFn: loadBusFares,
        staleTime: Infinity,
    });
    const fareRouteSeq: '1' | '2' =
        route.mode === 'GMB'
            ? (route.gmbRouteSeq === 2 ? '2' : '1')
            : (route.bound === 'I' ? '2' : '1');
    const routeFareValue = useMemo(
        () => lookupBusFare(busFaresCatalog, route.mode, route.route, route.gmbRegion),
        [busFaresCatalog, route.mode, route.route, route.gmbRegion]
    );
    const routeFareLabel = useMemo(
        () => formatFare(routeFareValue, fareRouteSeq),
        [routeFareValue, fareRouteSeq]
    );

    // Check if the route is already known to be out of walking reach (> 1.5 km) of the user's GPS position
    const knownCoords = userCoords ?? lastNearbyCoords;
    const knownRouteReach = useMemo(() => {
        if (!knownCoords || !stops || stops.length === 0) return null;
        return findNearestReachableStop(knownCoords.lat, knownCoords.lng, stops, MAX_ROUTE_REACH_KM);
    }, [knownCoords, stops]);
    const isKnownOutOfReach = Boolean(knownRouteReach && !knownRouteReach.withinReach);

    // Lazily resolve GMB stop coordinates only when the user opens the map on a GMB route
    const gmbStopIdsKey = route.mode === 'GMB' && stops ? stops.map((s) => s.id).join(',') : '';
    const { data: gmbCoords, isLoading: loadingGmbCoords } = useQuery({
        queryKey: ['gmb-stop-coords', gmbStopIdsKey],
        queryFn: () => fetchGmbStopCoords(stops!.map((s) => s.id)),
        enabled: showMap && route.mode === 'GMB' && Boolean(stops && stops.length > 0),
        staleTime: 1000 * 60 * 30,
    });

    const stopsForMap = useMemo(() => {
        if (!stops) return [];
        if (route.mode !== 'GMB' || !gmbCoords) return stops;
        return stops.map((s) => {
            const c = gmbCoords[s.id];
            return c ? { ...s, lat: c.lat, lng: c.lng } : s;
        });
    }, [stops, route.mode, gmbCoords]);

    const stopCoordsForGeom = useMemo(
        () =>
            stopsForMap
                .filter(
                    (s): s is NormalizedBusStop & { lat: number; lng: number } =>
                        typeof s.lat === 'number' && typeof s.lng === 'number'
                )
                .map((s) => ({ lat: s.lat, lng: s.lng })),
        [stopsForMap]
    );

    const { data: routeGeometry, isFetching: loadingRouteGeometry } = useQuery({
        queryKey: [
            'route-road-geometry',
            route.mode,
            route.route,
            route.bound ?? '',
            route.serviceType ?? '',
            route.gmbRouteId ?? '',
            route.gmbRouteSeq ?? '',
            route.nlbRouteId ?? '',
            route.mtrBusDir ?? '',
            stopCoordsForGeom.length,
        ],
        queryFn: () => fetchRealRouteGeometry(route, stopCoordsForGeom),
        enabled: showMap && stopCoordsForGeom.length >= 2,
        staleTime: Infinity,
    });

    return (
        <div className="spring-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {/* Route Header Card */}
            <div className="glass-card" style={{ padding: '0.85rem 1rem', borderLeft: `4px solid ${op.color}`, display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {/* Row 1: Full-width route badge + destination/origin */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                    <span
                        style={{
                            minWidth: '58px',
                            padding: '0.32rem 0.55rem',
                            borderRadius: '10px',
                            background: 'var(--surface-card)',
                            border: `1.5px solid ${op.color}`,
                            color: 'var(--text-color)',
                            fontWeight: 800,
                            fontSize: '1.1rem',
                            textAlign: 'center',
                            flexShrink: 0,
                        }}
                    >
                        {route.route}
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '1.02rem', fontWeight: 800, lineHeight: 1.25 }}>
                            {destLabel ? (isTC ? `往 ${destLabel}` : `To ${destLabel}`) : route.route}
                        </div>
                        {origLabel && (
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.12rem' }}>
                                {isTC ? `由 ${origLabel}` : `From ${origLabel}`}
                            </div>
                        )}
                    </div>
                </div>

                {/* Row 2: Operator/Joint badge + compact action toolbar */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <TransitModeIcon mode={route.mode} size={15} color={op.color} />
                        <span style={{ fontSize: '0.74rem', fontWeight: 700, color: route.isJointKmbCtb ? 'var(--badge-ctb-text)' : op.color }}>
                            {route.isJointKmbCtb
                                ? (isTC ? '九巴 · 城巴' : 'KMB · CTB')
                                : (isTC ? op.labelTc : op.labelEn)}
                        </span>
                        {route.isJointKmbCtb && (
                            <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '2px 7px', borderRadius: '5px', background: 'rgba(234,179,8,0.16)', color: 'var(--badge-ctb-text)', border: '1px solid rgba(234,179,8,0.35)', whiteSpace: 'nowrap' }}>
                                {isTC ? '聯營 · 合併班次' : 'Joint · Merged ETAs'}
                            </span>
                        )}
                        {routeFareLabel && (
                            <span
                                title={isTC ? '成人八達通車費範圍（點擊車站查看分段車費）' : 'Adult Octopus fare range (tap a stop for boarding fare)'}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.25rem',
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    fontVariantNumeric: 'tabular-nums',
                                    padding: '2px 7px',
                                    borderRadius: '5px',
                                    background: 'rgba(16,185,129,0.12)',
                                    color: '#10b981',
                                    border: '1px solid rgba(16,185,129,0.28)',
                                    whiteSpace: 'nowrap',
                                }}
                            >
                                <Ticket size={11} />
                                <span>{routeFareLabel}</span>
                            </span>
                        )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                        {canShowMap && (
                            <button
                                type="button"
                                aria-label={showMap ? (isTC ? '隱藏路線地圖' : 'Hide route map') : (isTC ? '顯示路線地圖' : 'Show route map')}
                                aria-pressed={showMap}
                                title={showMap ? (isTC ? '隱藏路線地圖' : 'Hide route map') : (isTC ? '顯示路線地圖' : 'Show route map')}
                                onClick={() => setShowMap((v) => !v)}
                                className="refresh-btn"
                                style={{
                                    width: '36px',
                                    height: '36px',
                                    color: showMap ? 'var(--primary-color)' : 'var(--text-muted)',
                                    borderColor: showMap ? 'var(--primary-color)' : undefined,
                                    background: showMap ? 'rgba(59,130,246,0.14)' : undefined,
                                }}
                            >
                                <MapIcon size={16} />
                            </button>
                        )}
                        {hasCoords && (
                            <button
                                type="button"
                                aria-label={
                                    isKnownOutOfReach && knownRouteReach
                                        ? (isTC
                                            ? `最近車站相距 ${formatDist(knownRouteReach.distKm)}，點擊重新定位`
                                            : `Closest stop is ${formatDist(knownRouteReach.distKm)} away — tap to re-check GPS`)
                                        : (isTC ? '跳至最近車站' : 'Snap to nearest stop')
                                }
                                title={
                                    isKnownOutOfReach && knownRouteReach
                                        ? (isTC
                                            ? `此路線不在附近（最近 ${formatDist(knownRouteReach.distKm)}），點擊重新定位`
                                            : `Route out of reach (${formatDist(knownRouteReach.distKm)} away) — tap to re-check GPS`)
                                        : (isTC ? '跳至最近車站' : 'Snap to nearest stop')
                                }
                                onClick={handleSnapNearestStop}
                                disabled={isLocatingStop}
                                className="refresh-btn"
                                style={{
                                    width: '36px',
                                    height: '36px',
                                    color: nearestInfo ? '#38bdf8' : 'var(--text-muted)',
                                    opacity: isKnownOutOfReach && !isLocatingStop ? 0.48 : 1,
                                }}
                            >
                                {isLocatingStop ? <Loader2 size={16} className="spin" /> : <LocateFixed size={16} />}
                            </button>
                        )}
                        {canReverse && (
                            <button
                                type="button"
                                aria-label={isTC ? '切換往返方向' : 'Reverse direction'}
                                title={isTC ? '切換往返方向' : 'Reverse direction'}
                                onClick={handleReverseDirection}
                                className="refresh-btn"
                                style={{ width: '36px', height: '36px', color: 'var(--text-color)' }}
                            >
                                <ArrowLeftRight size={16} />
                            </button>
                        )}
                        <button
                            type="button"
                            aria-label={isTC ? '分享路線連結' : 'Share route link'}
                            title={isTC ? '分享路線連結' : 'Share route link'}
                            onClick={handleShareRoute}
                            className="refresh-btn"
                            style={{ width: '36px', height: '36px', color: copiedLink ? '#10b981' : 'var(--text-muted)' }}
                        >
                            {copiedLink ? <Check size={16} /> : <Share2 size={15} />}
                        </button>
                    </div>
                </div>

                {outOfReachDistKm !== null && !locError && (
                    <div
                        role="status"
                        style={{
                            marginTop: '0.5rem',
                            padding: '0.38rem 0.65rem',
                            borderRadius: '8px',
                            background: 'var(--drawer-bg)',
                            border: '1px solid var(--border-color)',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            color: 'var(--text-muted)',
                        }}
                    >
                        {isTC
                            ? `此路線 ${MAX_ROUTE_REACH_KM} 公里內沒有車站（最近車站相距 ${formatDist(outOfReachDistKm)}）`
                            : `No stops on this route within ${MAX_ROUTE_REACH_KM} km (closest is ${formatDist(outOfReachDistKm)} away)`}
                    </div>
                )}

                {locError && (
                    <div role="alert" style={{ marginTop: '0.5rem', fontSize: '0.76rem', color: 'var(--error-text)' }}>
                        {locError}
                    </div>
                )}
            </div>

            {/* Sticky Collapsible Interactive Bilingual Route Map (lazy-loaded on demand) */}
            {showMap && canShowMap && (
                <div
                    ref={mapWrapRef}
                    style={{
                        position: 'sticky',
                        top: 'calc(var(--app-header-height, 56px) + var(--pinned-bar-height, 0px))',
                        zIndex: 20,
                        background: 'var(--bg-color)',
                        paddingTop: '0.25rem',
                        paddingBottom: '0.25rem',
                    }}
                >
                    {loadingGmbCoords ? (
                        <div className="glass-card" style={{ padding: '2rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                            <Loader2 size={16} className="spin" />
                            <span>{isTC ? '正在載入小巴站地圖座標...' : 'Loading minibus stop coordinates...'}</span>
                        </div>
                    ) : (
                        <Suspense
                            fallback={
                                <div className="glass-card" style={{ height: '215px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                                    <Loader2 size={16} className="spin" />
                                    <span>{isTC ? '載入地圖中...' : 'Loading map...'}</span>
                                </div>
                            }
                        >
                            <RouteMap
                                stops={stopsForMap}
                                routeColor={op.color}
                                routeGeometry={routeGeometry}
                                isLoadingGeometry={loadingRouteGeometry}
                                activeStopId={expandedStopId}
                                nearestStopId={nearestInfo?.stopId}
                                userLocation={isKnownOutOfReach ? null : (userCoords ?? lastNearbyCoords)}
                                expanded={mapExpanded}
                                onToggleExpand={() => setMapExpanded((v) => !v)}
                                onSelectStop={handleMapStopSelect}
                                onClose={() => {
                                    setShowMap(false);
                                    setMapExpanded(false);
                                }}
                            />
                        </Suspense>
                    )}
                </div>
            )}

            {/* Helper hint */}
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', padding: '0 0.25rem' }}>
                {isTC ? '點擊任何車站即時展開下班車時間（無需跳頁）' : 'Tap any stop to expand live arrivals inline'}
            </div>

            {/* Stop List with Linear Transit Spine */}
            {isLoading && (
                <div className="glass-card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem', color: 'var(--text-muted)' }}>
                    <Loader2 size={24} className="spin" style={{ color: op.color }} />
                    <span style={{ fontSize: '0.88rem' }}>{isTC ? '載入車站列表中...' : 'Loading stops...'}</span>
                </div>
            )}

            {isError && (
                <div className="glass-card" style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--error-text)' }}>
                    {error?.message}
                </div>
            )}

            {stops && stops.length > 0 && (
                <div className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
                    {stops.map((stop, idx) => {
                        const isExpanded = expandedStopId === stop.id;
                        const isNearest = nearestInfo?.stopId === stop.id;
                        const isFirst = idx === 0;
                        const isLast = idx === stops.length - 1;
                        const stopLabel = isTC ? stop.nameTc : formatEnglishTransitName(stop.nameEn);
                        const station = toStation(stop);
                        const favKey = getStationFavoriteKey(station);
                        const isFav = favoriteStations.some((s) => getStationFavoriteKey(s) === favKey);
                        const stopFareLabel = stop.fare
                            ? formatFare(stop.fare)
                            : formatFare(resolveStopFare(routeFareValue, stop.seq, fareRouteSeq));
                        const prevStopFareLabel = idx > 0
                            ? (stops[idx - 1].fare
                                ? formatFare(stops[idx - 1].fare)
                                : formatFare(resolveStopFare(routeFareValue, stops[idx - 1].seq, fareRouteSeq)))
                            : null;
                        const isNewSection = idx > 0 && Boolean(stopFareLabel && prevStopFareLabel && stopFareLabel !== prevStopFareLabel);

                        return (
                            <div
                                key={`${stop.id}-${stop.seq}`}
                                ref={(el) => { stopRefs.current[stop.id] = el; }}
                                style={{
                                    borderBottom: isLast ? 'none' : '1px solid var(--border-subtle)',
                                    background: isNearest ? 'rgba(56, 189, 248, 0.06)' : 'transparent',
                                }}
                            >
                                <div className="station-row" style={{ display: 'flex', alignItems: 'stretch', paddingRight: '0.5rem' }}>
                                    <button
                                        type="button"
                                        aria-expanded={isExpanded}
                                        onClick={() => toggleStopExpanded(stop.id)}
                                        style={{
                                            flex: 1,
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.7rem',
                                            padding: '0.72rem 0.4rem 0.72rem 0.85rem',
                                            textAlign: 'left',
                                            color: 'var(--text-color)',
                                            minHeight: '48px',
                                        }}
                                    >
                                        {/* Linear Transit Spine */}
                                        <div style={{ position: 'relative', width: '22px', alignSelf: 'stretch', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                            {!isFirst && (
                                                <span style={{ position: 'absolute', top: '-12px', bottom: '50%', width: '2px', background: op.color, opacity: 0.45 }} />
                                            )}
                                            {!isLast && (
                                                <span style={{ position: 'absolute', top: '50%', bottom: '-12px', width: '2px', background: op.color, opacity: 0.45 }} />
                                            )}
                                            <span
                                                style={{
                                                    position: 'relative',
                                                    zIndex: 1,
                                                    width: isExpanded || isNearest ? '12px' : '9px',
                                                    height: isExpanded || isNearest ? '12px' : '9px',
                                                    borderRadius: '50%',
                                                    background: isExpanded || isNearest ? op.color : 'var(--bg-color)',
                                                    border: `2px solid ${op.color}`,
                                                    transition: 'all 0.15s',
                                                }}
                                            />
                                        </div>

                                        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', minWidth: '18px' }}>
                                            {stop.seq}
                                        </span>

                                        <div style={{ flex: 1, minWidth: 0 }}>
                                            <div style={{ fontSize: '0.94rem', fontWeight: isExpanded || isNearest ? 700 : 600 }}>
                                                {stopLabel}
                                            </div>
                                            {isNearest && nearestInfo && (
                                                <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#38bdf8' }}>
                                                    {isTC ? `最近車站 · ${formatDist(nearestInfo.distKm)}` : `Nearest · ${formatDist(nearestInfo.distKm)}`}
                                                </span>
                                            )}
                                        </div>

                                        {stopFareLabel && (
                                            <span
                                                title={isTC ? '此站上車車費' : 'Boarding fare from this stop'}
                                                style={{
                                                    fontSize: '0.72rem',
                                                    fontWeight: isNewSection ? 800 : 700,
                                                    fontVariantNumeric: 'tabular-nums',
                                                    color: isNewSection ? '#10b981' : 'var(--text-muted)',
                                                    padding: isNewSection ? '1px 6px' : undefined,
                                                    borderRadius: isNewSection ? '999px' : undefined,
                                                    background: isNewSection ? 'rgba(16,185,129,0.12)' : undefined,
                                                    border: isNewSection ? '1px solid rgba(16,185,129,0.28)' : undefined,
                                                    flexShrink: 0,
                                                }}
                                            >
                                                {stopFareLabel}
                                            </span>
                                        )}

                                        {isExpanded ? <ChevronUp size={16} color="var(--text-muted)" /> : <ChevronDown size={16} color="var(--text-muted)" />}
                                    </button>

                                    <button
                                        type="button"
                                        aria-label={isFav ? (isTC ? '取消收藏' : 'Remove from favorites') : (isTC ? '加入收藏' : 'Add to favorites')}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            toggleFavorite(station);
                                        }}
                                        style={{
                                            padding: '0 0.45rem',
                                            color: isFav ? '#f59e0b' : 'var(--text-muted)',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            flexShrink: 0,
                                        }}
                                    >
                                        <Star size={16} fill={isFav ? '#f59e0b' : 'none'} />
                                    </button>
                                </div>

                                {isExpanded && (
                                    <InlineStopEta
                                        route={route}
                                        stop={stop}
                                        station={station}
                                        kmbCandidates={kmbJointStops}
                                        onOpenAllRoutes={
                                            route.mode === 'KMB' || route.mode === 'CTB' || route.mode === 'BUS'
                                                ? () => setAllRoutesStop(stop)
                                                : undefined
                                        }
                                    />
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
            {allRoutesStop && (route.mode === 'KMB' || route.mode === 'CTB' || route.mode === 'BUS') && (
                <StopRoutesModal
                    mode={route.mode}
                    stopId={allRoutesStop.id}
                    stopNameEn={allRoutesStop.nameEn}
                    stopNameTc={allRoutesStop.nameTc}
                    stopLat={allRoutesStop.lat}
                    stopLng={allRoutesStop.lng}
                    onClose={() => setAllRoutesStop(null)}
                />
            )}
        </div>
    );
}
