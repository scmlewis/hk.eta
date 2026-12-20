import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Loader2, Search } from 'lucide-react';
import { loadNlbRoutes, type NlbRoute } from '../services/nlbApi';
import { useAppStore } from '../store/useAppStore';

interface NlbBrowserProps {
    searchQuery: string;
    onClearSearch?: () => void;
    compactLimit?: number;
}

export default function NlbBrowser({ searchQuery, onClearSearch, compactLimit }: NlbBrowserProps) {
    const { language, setSelectedBusRoute, setModeFilter } = useAppStore();
    const isTC = language === 'TC';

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
            <div className="glass-card" style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--error-text)' }}>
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
            {compactLimit && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.35rem 0.25rem 0.1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <span style={{ width: '4px', height: '14px', borderRadius: '3px', background: 'var(--nlb-color)' }} />
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                            {isTC ? `新大嶼山巴士 (${filteredRoutes.length})` : `New Lantao Bus (${filteredRoutes.length})`}
                        </span>
                    </div>
                    {filteredRoutes.length > compactLimit && (
                        <button
                            type="button"
                            onClick={() => setModeFilter('NLB')}
                            style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--primary-color)' }}
                        >
                            {isTC ? `查看全部 ${filteredRoutes.length} 條 →` : `Show all ${filteredRoutes.length} →`}
                        </button>
                    )}
                </div>
            )}
            {displayed.map((route) => {
                const routeName = isTC ? route.nameTc : route.nameEn;
                const partsEn = route.nameEn.split('>').map((s) => s.trim());
                const partsTc = route.nameTc.split('>').map((s) => s.trim());

                return (
                    <button
                        key={route.routeId}
                        type="button"
                        className="glass-card station-row"
                        onClick={() =>
                            setSelectedBusRoute({
                                mode: 'NLB',
                                route: route.routeNo,
                                nlbRouteId: route.routeId,
                                origEn: partsEn[0],
                                origTc: partsTc[0],
                                destEn: partsEn[partsEn.length - 1] || route.nameEn,
                                destTc: partsTc[partsTc.length - 1] || route.nameTc,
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
                                    background: 'rgba(6, 182, 212, 0.16)',
                                    border: '1px solid rgba(6, 182, 212, 0.35)',
                                    color: 'var(--badge-nlb-text)',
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
                                    <div style={{ fontSize: '0.72rem', color: 'var(--warning-text)' }}>
                                        {route.overnight ? (isTC ? '通宵班次' : 'Overnight') : ''}
                                        {route.overnight && route.special ? ' · ' : ''}
                                        {route.special ? (isTC ? '特別班次' : 'Special') : ''}
                                    </div>
                                )}
                            </div>
                        </div>
                        <ChevronRight size={18} color="var(--text-muted)" />
                    </button>
                );
            })}
        </div>
    );
}
