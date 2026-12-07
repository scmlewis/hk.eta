import { useState, useMemo, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Loader2, Search, Star } from 'lucide-react';
import { loadCtbRoutes, fetchCtbRouteStops, type CtbRoute, type CtbStop } from '../services/ctbApi';
import { loadKmbRoutes } from '../services/kmbCatalog';
import { useAppStore, getStationFavoriteKey } from '../store/useAppStore';
import type { Station } from '../types/eta';

const PAGE_SIZE = 50;

interface CtbBrowserProps {
    searchQuery: string;
    onClearSearch?: () => void;
    compactLimit?: number;
}

export default function CtbBrowser({ searchQuery, onClearSearch, compactLimit }: CtbBrowserProps) {
    const { language, setSelectedStation, favoriteStations, toggleFavorite } = useAppStore();
    const isTC = language === 'TC';

    const [expandedRoute, setExpandedRoute] = useState<string | null>(null);
    const [boundByRoute, setBoundByRoute] = useState<Record<string, 'O' | 'I'>>({});
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [stopsCache, setStopsCache] = useState<Record<string, CtbStop[]>>({});
    const [loadingKey, setLoadingKey] = useState<string | null>(null);
    const [errorByKey, setErrorByKey] = useState<Record<string, string>>({});

    const { data: routes, isLoading, isError, error } = useQuery<CtbRoute[], Error>({
        queryKey: ['catalog', 'ctb', 'routes'],
        queryFn: loadCtbRoutes,
        staleTime: Infinity,
    });

    // Optional lookup to detect KMB + Citybus jointly operated routes
    const { data: kmbRoutes } = useQuery({
        queryKey: ['catalog', 'kmb', 'routes'],
        queryFn: loadKmbRoutes,
        staleTime: Infinity,
    });

    const kmbRouteSet = useMemo(() => {
        const set = new Set<string>();
        if (kmbRoutes) {
            for (const r of kmbRoutes) set.add(r.route.toUpperCase());
        }
        return set;
    }, [kmbRoutes]);

    const filteredRoutes = useMemo(() => {
        if (!routes) return [];
        const q = searchQuery.trim().toLowerCase();
        if (!q) return routes;

        const exact: CtbRoute[] = [];
        const prefix: CtbRoute[] = [];
        const other: CtbRoute[] = [];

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

    const loadStopsFor = useCallback(async (routeCode: string, bound: 'O' | 'I') => {
        const cacheKey = `${routeCode}_${bound}`;
        if (stopsCache[cacheKey]) return;

        setLoadingKey(cacheKey);
        setErrorByKey((prev) => {
            const next = { ...prev };
            delete next[cacheKey];
            return next;
        });
        try {
            const stops = await fetchCtbRouteStops(routeCode, bound);
            setStopsCache((prev) => ({ ...prev, [cacheKey]: stops }));
        } catch (err) {
            setErrorByKey((prev) => ({
                ...prev,
                [cacheKey]: err instanceof Error ? err.message : 'Failed to load stops',
            }));
        } finally {
            setLoadingKey((curr) => (curr === cacheKey ? null : curr));
        }
    }, [stopsCache]);

    const handleToggleRoute = useCallback((route: CtbRoute) => {
        if (expandedRoute === route.route) {
            setExpandedRoute(null);
            return;
        }
        setExpandedRoute(route.route);
        const bound = boundByRoute[route.route] ?? 'O';
        loadStopsFor(route.route, bound);
    }, [expandedRoute, boundByRoute, loadStopsFor]);

    const handleSwitchBound = useCallback((routeCode: string, bound: 'O' | 'I') => {
        setBoundByRoute((prev) => ({ ...prev, [routeCode]: bound }));
        loadStopsFor(routeCode, bound);
    }, [loadStopsFor]);

    const toCtbStation = (route: CtbRoute, bound: 'O' | 'I', stop: CtbStop): Station => ({
        id: stop.id,
        name: stop.nameEn,
        nameTc: stop.nameTc,
        line: route.route,
        mode: 'CTB',
        bound,
        destEn: bound === 'O' ? route.destEn : route.origEn,
        destTc: bound === 'O' ? route.destTc : route.origTc,
        lat: stop.lat,
        lng: stop.lng,
    });

    if (isLoading) {
        return (
            <div className="glass-card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem', color: 'var(--text-muted)' }}>
                <Loader2 size={24} className="spin" style={{ color: 'var(--ctb-color)' }} />
                <span style={{ fontSize: '0.88rem' }}>
                    {isTC ? '正在載入城巴路線...' : 'Loading Citybus routes...'}
                </span>
            </div>
        );
    }

    if (isError) {
        return (
            <div className="glass-card" style={{ padding: '1.5rem', textAlign: 'center', color: '#fca5a5' }}>
                <div style={{ fontWeight: 600, marginBottom: '0.35rem' }}>
                    {isTC ? '無法載入城巴路線資料' : 'Failed to load Citybus route catalog'}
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
                    {isTC ? '找不到相關城巴路線' : 'No Citybus Routes Found'}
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
                const isExpanded = expandedRoute === route.route;
                const activeBound = boundByRoute[route.route] ?? 'O';
                const cacheKey = `${route.route}_${activeBound}`;
                const stops = stopsCache[cacheKey];
                const isLoadingStops = loadingKey === cacheKey;
                const err = errorByKey[cacheKey];
                const isJoint = kmbRouteSet.has(route.route.toUpperCase());

                const orig = isTC ? route.origTc : route.origEn;
                const dest = isTC ? route.destTc : route.destEn;

                return (
                    <div key={route.route} className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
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
                                        background: 'rgba(234, 179, 8, 0.16)',
                                        border: '1px solid rgba(234, 179, 8, 0.35)',
                                        color: '#fde047',
                                        fontWeight: 800,
                                        fontSize: '0.92rem',
                                        textAlign: 'center',
                                        flexShrink: 0,
                                    }}
                                >
                                    {route.route}
                                </span>
                                <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                        <span style={{ fontSize: '0.95rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                            {orig} ↔ {dest}
                                        </span>
                                    </div>
                                    {isJoint && (
                                        <span style={{
                                            display: 'inline-block',
                                            marginTop: '0.15rem',
                                            fontSize: '0.68rem',
                                            fontWeight: 700,
                                            padding: '0.05rem 0.4rem',
                                            borderRadius: '5px',
                                            background: 'rgba(239, 68, 68, 0.15)',
                                            color: '#fca5a5',
                                            border: '1px solid rgba(239, 68, 68, 0.25)',
                                        }}>
                                            {isTC ? '九巴 · 城巴聯營' : 'Joint KMB · CTB'}
                                        </span>
                                    )}
                                </div>
                            </div>
                            {isExpanded ? <ChevronUp size={18} color="var(--text-muted)" /> : <ChevronDown size={18} color="var(--text-muted)" />}
                        </button>

                        {isExpanded && (
                            <div className="accordion-content" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                                {/* Outbound / Inbound toggle */}
                                <div style={{ display: 'flex', gap: '0.4rem', padding: '0.6rem 0.85rem', borderBottom: '1px solid rgba(255,255,255,0.05)', background: 'rgba(0,0,0,0.15)' }}>
                                    <button
                                        type="button"
                                        className={`filter-pill ${activeBound === 'O' ? 'active' : ''}`}
                                        style={{ flex: 1, padding: '0.4rem 0.6rem', fontSize: '0.78rem', overflow: 'hidden', textOverflow: 'ellipsis' }}
                                        onClick={() => handleSwitchBound(route.route, 'O')}
                                    >
                                        {isTC ? `往 ${dest}` : `To ${dest}`}
                                    </button>
                                    <button
                                        type="button"
                                        className={`filter-pill ${activeBound === 'I' ? 'active' : ''}`}
                                        style={{ flex: 1, padding: '0.4rem 0.6rem', fontSize: '0.78rem', overflow: 'hidden', textOverflow: 'ellipsis' }}
                                        onClick={() => handleSwitchBound(route.route, 'I')}
                                    >
                                        {isTC ? `往 ${orig}` : `To ${orig}`}
                                    </button>
                                </div>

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
                                            const station = toCtbStation(route, activeBound, stop);
                                            const favKey = getStationFavoriteKey(station);
                                            const isFav = favoriteStations.some((s) => getStationFavoriteKey(s) === favKey);
                                            const stopLabel = isTC ? stop.nameTc : stop.nameEn;

                                            return (
                                                <div
                                                    key={`${cacheKey}-${stop.id}-${idx}`}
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
                                        {isTC ? '此方向暫無車站資料' : 'No stops available for this direction'}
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
