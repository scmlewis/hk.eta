import { useState, useMemo, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Loader2, Search, Star } from 'lucide-react';
import { loadNlbRoutes, fetchNlbRouteStops, type NlbRoute, type NlbStop } from '../services/nlbApi';
import { useAppStore, getStationFavoriteKey } from '../store/useAppStore';
import type { Station } from '../types/eta';

interface NlbBrowserProps {
    searchQuery: string;
    onClearSearch?: () => void;
    compactLimit?: number;
}

export default function NlbBrowser({ searchQuery, onClearSearch, compactLimit }: NlbBrowserProps) {
    const { language, setSelectedStation, favoriteStations, toggleFavorite } = useAppStore();
    const isTC = language === 'TC';

    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [stopsByRouteId, setStopsByRouteId] = useState<Record<string, NlbStop[]>>({});
    const [loadingId, setLoadingId] = useState<string | null>(null);
    const [errorById, setErrorById] = useState<Record<string, string>>({});

    const { data: routes, isLoading, isError, error } = useQuery<NlbRoute[], Error>({
        queryKey: ['catalog', 'nlb', 'routes'],
        queryFn: loadNlbRoutes,
        staleTime: Infinity,
    });

    const filteredRoutes = useMemo(() => {
        if (!routes) return [];
        const q = searchQuery.trim().toLowerCase();
        if (!q) return routes;

        const exact: NlbRoute[] = [];
        const prefix: NlbRoute[] = [];
        const other: NlbRoute[] = [];

        for (const r of routes) {
            const noLower = r.routeNo.toLowerCase();
            if (noLower === q) {
                exact.push(r);
            } else if (noLower.startsWith(q)) {
                prefix.push(r);
            } else if (
                noLower.includes(q) ||
                r.nameEn.toLowerCase().includes(q) ||
                r.nameTc.includes(searchQuery.trim())
            ) {
                other.push(r);
            }
        }

        return [...exact, ...prefix, ...other];
    }, [routes, searchQuery]);

    const handleToggleRoute = useCallback(async (route: NlbRoute) => {
        if (expandedId === route.routeId) {
            setExpandedId(null);
            return;
        }
        setExpandedId(route.routeId);
        if (stopsByRouteId[route.routeId]) return;

        setLoadingId(route.routeId);
        setErrorById((prev) => {
            const next = { ...prev };
            delete next[route.routeId];
            return next;
        });
        try {
            const stops = await fetchNlbRouteStops(route.routeId);
            setStopsByRouteId((prev) => ({ ...prev, [route.routeId]: stops }));
        } catch (err) {
            setErrorById((prev) => ({
                ...prev,
                [route.routeId]: err instanceof Error ? err.message : 'Failed to load stops',
            }));
        } finally {
            setLoadingId((curr) => (curr === route.routeId ? null : curr));
        }
    }, [expandedId, stopsByRouteId]);

    const toNlbStation = (route: NlbRoute, stop: NlbStop): Station => {
        const destPartsEn = route.nameEn.split('>').map((s) => s.trim());
        const destPartsTc = route.nameTc.split('>').map((s) => s.trim());
        return {
            id: stop.stopId,
            name: stop.nameEn,
            nameTc: stop.nameTc,
            line: route.routeNo,
            mode: 'NLB',
            nlbRouteId: route.routeId,
            destEn: destPartsEn[destPartsEn.length - 1] || route.nameEn,
            destTc: destPartsTc[destPartsTc.length - 1] || route.nameTc,
            lat: stop.lat,
            lng: stop.lng,
        };
    };

    if (isLoading) {
        return (
            <div className="glass-card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem', color: 'var(--text-muted)' }}>
                <Loader2 size={24} className="spin" style={{ color: 'var(--nlb-color)' }} />
                <span style={{ fontSize: '0.88rem' }}>
                    {isTC ? '正在載入嶼巴路線...' : 'Loading New Lantao Bus routes...'}
                </span>
            </div>
        );
    }

    if (isError) {
        return (
            <div className="glass-card" style={{ padding: '1.5rem', textAlign: 'center', color: '#fca5a5' }}>
                <div style={{ fontWeight: 600, marginBottom: '0.35rem' }}>
                    {isTC ? '無法載入嶼巴路線資料' : 'Failed to load NLB route catalog'}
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
                    {isTC ? '找不到相關嶼巴路線' : 'No NLB Routes Found'}
                </h3>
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

    const displayed = compactLimit ? filteredRoutes.slice(0, compactLimit) : filteredRoutes;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {displayed.map((route) => {
                const isExpanded = expandedId === route.routeId;
                const stops = stopsByRouteId[route.routeId];
                const isLoadingStops = loadingId === route.routeId;
                const err = errorById[route.routeId];
                const routeName = isTC ? route.nameTc : route.nameEn;

                return (
                    <div key={route.routeId} className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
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
                                        background: 'rgba(6, 182, 212, 0.16)',
                                        border: '1px solid rgba(6, 182, 212, 0.35)',
                                        color: '#67e8f9',
                                        fontWeight: 800,
                                        fontSize: '0.92rem',
                                        textAlign: 'center',
                                        flexShrink: 0,
                                    }}
                                >
                                    {route.routeNo}
                                </span>
                                <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ fontSize: '0.94rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        {routeName}
                                    </div>
                                    {(route.overnight || route.special) && (
                                        <div style={{ fontSize: '0.72rem', color: '#fbbf24' }}>
                                            {route.overnight ? (isTC ? '通宵班次' : 'Overnight') : ''}
                                            {route.overnight && route.special ? ' · ' : ''}
                                            {route.special ? (isTC ? '特別班次' : 'Special') : ''}
                                        </div>
                                    )}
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
                                            const station = toNlbStation(route, stop);
                                            const favKey = getStationFavoriteKey(station);
                                            const isFav = favoriteStations.some((s) => getStationFavoriteKey(s) === favKey);
                                            const stopLabel = isTC ? stop.nameTc : stop.nameEn;

                                            return (
                                                <div
                                                    key={`${route.routeId}-${stop.stopId}-${idx}`}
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
        </div>
    );
}
