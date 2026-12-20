import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Loader2, Search } from 'lucide-react';
import { loadKmbRoutes, type KmbRoute } from '../services/kmbCatalog';
import { loadCtbRoutes } from '../services/ctbApi';
import { buildJointKmbCtbRouteSet } from '../services/jointBusEta';
import { formatEnglishTransitName } from '../utils/text';
import { useAppStore } from '../store/useAppStore';

const PAGE_SIZE = 50;

interface KmbBrowserProps {
    searchQuery: string;
    onClearSearch?: () => void;
    compactLimit?: number;
}

export default function KmbBrowser({ searchQuery, onClearSearch, compactLimit }: KmbBrowserProps) {
    const { language, setSelectedBusRoute, setModeFilter } = useAppStore();
    const isTC = language === 'TC';
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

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

    const ctbRouteSet = useMemo(
        () => buildJointKmbCtbRouteSet(routes, ctbRoutes),
        [routes, ctbRoutes]
    );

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
            <div className="glass-card" style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--error-text)' }}>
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
            {compactLimit && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.35rem 0.25rem 0.1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <span style={{ width: '4px', height: '14px', borderRadius: '3px', background: 'var(--kmb-color)' }} />
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                            {isTC ? `九巴 / 龍運 (${filteredRoutes.length})` : `KMB / LWB (${filteredRoutes.length})`}
                        </span>
                    </div>
                    {filteredRoutes.length > compactLimit && (
                        <button
                            type="button"
                            onClick={() => setModeFilter('KMB')}
                            style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--primary-color)' }}
                        >
                            {isTC ? `查看全部 ${filteredRoutes.length} 條 →` : `Show all ${filteredRoutes.length} →`}
                        </button>
                    )}
                </div>
            )}
            {displayed.map((route) => {
                const dest = isTC ? route.destTc : formatEnglishTransitName(route.destEn);
                const orig = isTC ? route.origTc : formatEnglishTransitName(route.origEn);
                const isJoint = ctbRouteSet.has(route.route.toUpperCase());

                return (
                    <button
                        key={route.key}
                        type="button"
                        className="glass-card station-row"
                        onClick={() =>
                            setSelectedBusRoute({
                                mode: 'KMB',
                                route: route.route,
                                bound: route.bound,
                                serviceType: route.serviceType,
                                origEn: route.origEn,
                                origTc: route.origTc,
                                destEn: route.destEn,
                                destTc: route.destTc,
                                isJointKmbCtb: isJoint,
                            })
                        }
                        style={{
                            width: '100%',
                            padding: '0.78rem 1rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.75rem',
                            textAlign: 'left',
                            color: 'var(--text-color)',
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
                                    color: 'var(--badge-kmb-text)',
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
                                        <span style={{ marginLeft: '0.4rem', color: 'var(--warning-text)' }}>
                                            {isTC ? '· 特別班次' : '· Special'}
                                        </span>
                                    )}
                                    {isJoint && (
                                        <span style={{ marginLeft: '0.4rem', color: 'var(--badge-ctb-text)', fontWeight: 700 }}>
                                            {isTC ? '· 城巴聯營' : '· Joint CTB'}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                        <ChevronRight size={18} color="var(--text-muted)" />
                    </button>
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
