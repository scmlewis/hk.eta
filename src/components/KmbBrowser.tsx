import { useState, useMemo, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Loader2, Search, Star } from 'lucide-react';
import { loadKmbRoutes, getKmbStopsForRoute, type KmbRoute, type KmbStop } from '../services/kmbCatalog';
import { loadCtbRoutes } from '../services/ctbApi';
import { useAppStore, getStationFavoriteKey } from '../store/useAppStore';
import type { Station } from '../types/eta';

const PAGE_SIZE = 50;

interface KmbBrowserProps {
    searchQuery: string;
    onClearSearch?: () => void;
    compactLimit?: number;
}

export default function KmbBrowser({ searchQuery, onClearSearch, compactLimit }: KmbBrowserProps) {
    const { language, setSelectedStation, favoriteStations, toggleFavorite } = useAppStore();
    const isTC = language === 'TC';

    const [expandedKey, setExpandedKey] = useState<string | null>(null);
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [stopsByRoute, setStopsByRoute] = useState<Record<string, KmbStop[]>>({});
    const [loadingRouteKey, setLoadingRouteKey] = useState<string | null>(null);
    const [routeError, setRouteError] = useState<Record<string, string>>({});

    const { data: routes, isLoading, isError, error } = useQuery<KmbRoute[], Error>({
        queryKey: ['catalog', 'kmb', 'routes'],
        queryFn: loadKmbRoutes,
        staleTime: Infinity,
    });

    const { data: ctbRoutes } = useQuery({
        queryKey: ['catalog', 'ctb', 'routes'],
        queryFn: loadCtbRoutes,
        staleTime: Infinity,
    });

    const ctbRouteSet = useMemo(() => {
        const set = new Set<string>();
        if (ctbRoutes) {
            for (const r of ctbRoutes) set.add(r.route.toUpperCase());
        }
        return set;
    }, [ctbRoutes]);

    const filteredRoutes = useMemo(() => {
        if (!routes) return [];
        const q = searchQuery.trim().toLowerCase();
        if (!q) return routes;

        const exact: KmbRoute[] = [];
        const prefix: KmbRoute[] = [];
        const other: KmbRoute[] = [];

        for (const r of routes) {
            const routeLower = r.route.toLowerCase();
            if (routeLower === q) {
                exact.push(r);
            } else if (routeLower.startsWith(q)) {
                prefix.push(r);
            } else if (
                routeLower.includes(q) ||
                r.origEn.toLowerCase().includes(q) ||
                r.destEn.toLowerCase().includes(q) ||
                r.origTc.includes(searchQuery.trim()) ||
                r.destTc.includes(searchQuery.trim())
            ) {
                other.push(r);
            }
        }

        return [...exact, ...prefix, ...other];
    }, [routes, searchQuery]);

    const handleToggleRoute = useCallback(async (route: KmbRoute) => {
        if (expandedKey === route.key) {
            setExpandedKey(null);
            return;
        }
        setExpandedKey(route.key);
        if (stopsByRoute[route.key]) return;

        setLoadingRouteKey(route.key);
        setRouteError((prev) => {
            const next = { ...prev };
            delete next[route.key];
            return next;
        });
        try {
            const stops = await getKmbStopsForRoute(route.key);
            setStopsByRoute((prev) => ({ ...prev, [route.key]: stops }));
        } catch (err) {
            setRouteError((prev) => ({
                ...prev,
                [route.key]: err instanceof Error ? err.message : 'Failed to load stops',
            }));
        } finally {
            setLoadingRouteKey((curr) => (curr === route.key ? null : curr));
        }
    }, [expandedKey, stopsByRoute]);

    const toKmbStation = (route: KmbRoute, stop: KmbStop): Station => ({
        id: stop.id,
        name: stop.nameEn,
        nameTc: stop.nameTc,
        line: route.route,
        mode: 'KMB',
        bound: route.bound,
        serviceType: route.serviceType,
        destEn: route.destEn,
        destTc: route.destTc,
        lat: stop.lat,
        lng: stop.lng,
    });

    if (isLoading) {
        return (
            <div className="glass-card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem', color: 'var(--text-muted)' }}>
                <Loader2 size={24} className="spin" style={{ color: 'var(--kmb-color)' }} />
                <span style={{ fontSize: '0.88rem' }}>
                    {isTC ? '正在載入九巴 / 龍運路線...' : 'Loading KMB / LWB routes...'}
                </span>
            </div>
        );
    }

    if (isError) {
        return (
            <div className="glass-card" style={{ padding: '1.5rem', textAlign: 'center', color: '#fca5a5' }}>
                <div style={{ fontWeight: 600, marginBottom: '0.35rem' }}>
                    {isTC ? '無法載入九巴路線資料' : 'Failed to load KMB route catalog'}
                </div>
                <div style={{ fontSize: '0.82rem', opacity: 0.8 }}>{error?.message}</div>
            </div>
        );
    }

    if (filteredRoutes.length === 0) {
        if (compactLimit) return null;
        return (
            <div className="glass-card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.85rem' }}>
                <Search size={28} style={{ color: 'var(--text-muted)', opacity: 0.7 }} />
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
                    {isTC ? '找不到相關九巴路線' : 'No KMB / LWB Routes Found'}
                </h3>
                <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                    {isTC ? `找不到符合「${searchQuery}」的路線或目的地。` : `No routes match "${searchQuery}".`}
                </p>
                {onClearSearch && (
                    <button
                        type="button"
                        onClick={onClearSearch}
                        style={{
                            padding: '0.55rem 1.2rem',
                            borderRadius: '8px',
                            border: '1px solid rgba(99,102,241,0.3)',
                            background: 'rgba(99,102,241,0.15)',
                            color: 'var(--text-color)',
                            fontWeight: 600,
                            fontSize: '0.85rem',
                        }}
                    >
                        {isTC ? '清除搜尋' : 'Clear Search'}
                    </button>
                )}
            </div>
        );
    }

    const limit = compactLimit ?? visibleCount;
    const displayed = filteredRoutes.slice(0, limit);
    const hasMore = !compactLimit && filteredRoutes.length > visibleCount;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {displayed.map((route) => {
                const isExpanded = expandedKey === route.key;
                const dest = isTC ? route.destTc : route.destEn;
                const orig = isTC ? route.origTc : route.origEn;
                const stops = stopsByRoute[route.key];
                const isLoadingStops = loadingRouteKey === route.key;
                const err = routeError[route.key];

                return (
                    <div key={route.key} className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
                        <button
                            type="button"
                            className="accordion-header"
                            aria-expanded={isExpanded}
                            onClick={() => handleToggleRoute(route)}
                            style={{
                                width: '100%',
                                padding: '0.78rem 1rem',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.75rem',
                                textAlign: 'left',
                                color: 'white',
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
                                <span
                                    style={{
                                        minWidth: '54px',
                                        padding: '0.22rem 0.45rem',
                                        borderRadius: '8px',
                                        background: 'rgba(239, 68, 68, 0.16)',
                                        border: '1px solid rgba(239, 68, 68, 0.35)',
                                        color: '#fca5a5',
                                        fontWeight: 800,
                                        fontSize: '0.92rem',
                                        textAlign: 'center',
                                        flexShrink: 0,
                                    }}
                                >
                                    {route.route}
                                </span>
                                <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ fontSize: '0.95rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        {isTC ? `往 ${dest}` : `To ${dest}`}
                                    </div>
                                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        {isTC ? `由 ${orig}` : `From ${orig}`}
                                        {route.serviceType !== '1' && (
                                            <span style={{ marginLeft: '0.4rem', color: '#fbbf24' }}>
                                                {isTC ? '· 特別班次' : '· Special'}
                                            </span>
                                        )}
                                        {ctbRouteSet.has(route.route.toUpperCase()) && (
                                            <span style={{ marginLeft: '0.4rem', color: '#fde047', fontWeight: 700 }}>
                                                {isTC ? '· 城巴聯營' : '· Joint CTB'}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>
                            {isExpanded ? <ChevronUp size={18} color="var(--text-muted)" /> : <ChevronDown size={18} color="var(--text-muted)" />}
                        </button>

                        {isExpanded && (
                            <div className="accordion-content" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                                {isLoadingStops && (
                                    <div style={{ padding: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                                        <Loader2 size={16} className="spin" />
                                        <span>{isTC ? '載入車站列表...' : 'Loading stops...'}</span>
                                    </div>
                                )}
                                {err && (
                                    <div style={{ padding: '0.85rem 1rem', color: '#fca5a5', fontSize: '0.82rem' }}>{err}</div>
                                )}
                                {stops && stops.length > 0 && (
                                    <div>
                                        {stops.map((stop, idx) => {
                                            const station = toKmbStation(route, stop);
                                            const favKey = getStationFavoriteKey(station);
                                            const isFav = favoriteStations.some((s) => getStationFavoriteKey(s) === favKey);
                                            const stopLabel = isTC ? stop.nameTc : stop.nameEn;

                                            return (
                                                <div
                                                    key={`${route.key}-${stop.id}-${idx}`}
                                                    className="station-row"
                                                    style={{
                                                        width: '100%',
                                                        padding: '0 0.75rem 0 0',
                                                        minHeight: '44px',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        borderBottom: idx === stops.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.03)',
                                                    }}
                                                >
                                                    <button
                                                        type="button"
                                                        aria-label={stopLabel}
                                                        onClick={() => setSelectedStation(station)}
                                                        style={{
                                                            flex: 1,
                                                            padding: '0.68rem 0.5rem 0.68rem 1rem',
                                                            minHeight: '44px',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '0.75rem',
                                                            textAlign: 'left',
                                                            color: 'white',
                                                        }}
                                                    >
                                                        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', minWidth: '20px', textAlign: 'right' }}>
                                                            {idx + 1}
                                                        </span>
                                                        <span style={{ fontSize: '0.92rem', fontWeight: 600, flex: 1 }}>
                                                            {stopLabel}
                                                        </span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        aria-label={isFav ? (isTC ? '取消收藏' : 'Remove from favorites') : (isTC ? '加入收藏' : 'Add to favorites')}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            toggleFavorite(station);
                                                        }}
                                                        style={{
                                                            padding: '4px',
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
                                            );
                                        })}
                                    </div>
                                )}
                                {stops && stops.length === 0 && !isLoadingStops && (
                                    <div style={{ padding: '0.85rem 1rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                                        {isTC ? '此路線暫無車站資料' : 'No stop list available for this route'}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                );
            })}

            {hasMore && (
                <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                    className="glass-card"
                    style={{
                        padding: '0.75rem',
                        textAlign: 'center',
                        color: 'var(--primary-color)',
                        fontWeight: 700,
                        fontSize: '0.88rem',
                    }}
                >
                    {isTC
                        ? `顯示更多路線（剩餘 ${filteredRoutes.length - visibleCount} 條）`
                        : `Show more routes (${filteredRoutes.length - visibleCount} remaining)`}
                </button>
            )}
        </div>
    );
}
