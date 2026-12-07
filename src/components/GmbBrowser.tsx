import { useState, useMemo, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Loader2, Search, Star } from 'lucide-react';
import {
    loadGmbRoutes,
    fetchGmbRouteVariants,
    fetchGmbRouteStops,
    type GmbRegion,
    type GmbRouteIndexItem,
    type GmbRouteVariant,
    type GmbStop,
} from '../services/gmbApi';
import { useAppStore, getStationFavoriteKey } from '../store/useAppStore';
import type { Station } from '../types/eta';

const PAGE_SIZE = 50;

const REGION_LABELS: Record<GmbRegion, { en: string; tc: string }> = {
    HKI: { en: 'HK Island', tc: '港島' },
    KLN: { en: 'Kowloon', tc: '九龍' },
    NT: { en: 'New Territories', tc: '新界' },
};

interface GmbBrowserProps {
    searchQuery: string;
    onClearSearch?: () => void;
    compactLimit?: number;
}

export default function GmbBrowser({ searchQuery, onClearSearch, compactLimit }: GmbBrowserProps) {
    const { language, setSelectedStation, favoriteStations, toggleFavorite } = useAppStore();
    const isTC = language === 'TC';

    const [regionFilter, setRegionFilter] = useState<'ALL' | GmbRegion>('ALL');
    const [expandedKey, setExpandedKey] = useState<string | null>(null);
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

    const [variantsByKey, setVariantsByKey] = useState<Record<string, GmbRouteVariant[]>>({});
    const [loadingVariantKey, setLoadingVariantKey] = useState<string | null>(null);
    const [variantError, setVariantError] = useState<Record<string, string>>({});

    const [openDirKey, setOpenDirKey] = useState<string | null>(null);
    const [stopsByDirKey, setStopsByDirKey] = useState<Record<string, GmbStop[]>>({});
    const [loadingStopsKey, setLoadingStopsKey] = useState<string | null>(null);

    const { data: routes, isLoading, isError, error } = useQuery<GmbRouteIndexItem[], Error>({
        queryKey: ['catalog', 'gmb', 'routes'],
        queryFn: loadGmbRoutes,
        staleTime: Infinity,
    });

    const filteredRoutes = useMemo(() => {
        if (!routes) return [];
        const q = searchQuery.trim().toLowerCase();

        const byRegion = regionFilter === 'ALL'
            ? routes
            : routes.filter((r) => r.region === regionFilter);

        if (!q) return byRegion;

        const exact: GmbRouteIndexItem[] = [];
        const prefix: GmbRouteIndexItem[] = [];
        const other: GmbRouteIndexItem[] = [];

        for (const r of byRegion) {
            const codeLower = r.routeCode.toLowerCase();
            const regionEn = REGION_LABELS[r.region].en.toLowerCase();
            const regionTc = REGION_LABELS[r.region].tc;
            if (codeLower === q) {
                exact.push(r);
            } else if (codeLower.startsWith(q)) {
                prefix.push(r);
            } else if (codeLower.includes(q) || regionEn.includes(q) || regionTc.includes(searchQuery.trim())) {
                other.push(r);
            }
        }

        return [...exact, ...prefix, ...other];
    }, [routes, regionFilter, searchQuery]);

    const handleToggleRoute = useCallback(async (item: GmbRouteIndexItem) => {
        if (expandedKey === item.key) {
            setExpandedKey(null);
            return;
        }
        setExpandedKey(item.key);
        setOpenDirKey(null);
        if (variantsByKey[item.key]) return;

        setLoadingVariantKey(item.key);
        setVariantError((prev) => {
            const next = { ...prev };
            delete next[item.key];
            return next;
        });
        try {
            const variants = await fetchGmbRouteVariants(item.region, item.routeCode);
            setVariantsByKey((prev) => ({ ...prev, [item.key]: variants }));
        } catch (err) {
            setVariantError((prev) => ({
                ...prev,
                [item.key]: err instanceof Error ? err.message : 'Failed to load route details',
            }));
        } finally {
            setLoadingVariantKey((curr) => (curr === item.key ? null : curr));
        }
    }, [expandedKey, variantsByKey]);

    const handleToggleDirection = useCallback(async (routeId: number, routeSeq: number) => {
        const dirKey = `${routeId}_${routeSeq}`;
        if (openDirKey === dirKey) {
            setOpenDirKey(null);
            return;
        }
        setOpenDirKey(dirKey);
        if (stopsByDirKey[dirKey]) return;

        setLoadingStopsKey(dirKey);
        try {
            const stops = await fetchGmbRouteStops(routeId, routeSeq);
            setStopsByDirKey((prev) => ({ ...prev, [dirKey]: stops }));
        } finally {
            setLoadingStopsKey((curr) => (curr === dirKey ? null : curr));
        }
    }, [openDirKey, stopsByDirKey]);

    if (isLoading) {
        return (
            <div className="glass-card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem', color: 'var(--text-muted)' }}>
                <Loader2 size={24} className="spin" style={{ color: 'var(--gmb-color)' }} />
                <span style={{ fontSize: '0.88rem' }}>
                    {isTC ? '正在載入專線小巴路線...' : 'Loading Green Minibus routes...'}
                </span>
            </div>
        );
    }

    if (isError) {
        return (
            <div className="glass-card" style={{ padding: '1.5rem', textAlign: 'center', color: '#fca5a5' }}>
                <div style={{ fontWeight: 600, marginBottom: '0.35rem' }}>
                    {isTC ? '無法載入小巴路線資料' : 'Failed to load Green Minibus catalog'}
                </div>
                <div style={{ fontSize: '0.82rem', opacity: 0.8 }}>{error?.message}</div>
            </div>
        );
    }

    const limit = compactLimit ?? visibleCount;
    const displayed = filteredRoutes.slice(0, limit);
    const hasMore = !compactLimit && filteredRoutes.length > visibleCount;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            {!compactLimit && (
                <div className="filter-container" style={{ paddingBottom: 0 }}>
                    <button
                        type="button"
                        className={`filter-pill ${regionFilter === 'ALL' ? 'active' : ''}`}
                        style={{ padding: '0.38rem 0.75rem', fontSize: '0.78rem' }}
                        onClick={() => setRegionFilter('ALL')}
                    >
                        {isTC ? '全港' : 'All Regions'}
                    </button>
                    {(['HKI', 'KLN', 'NT'] as const).map((reg) => (
                        <button
                            key={reg}
                            type="button"
                            className={`filter-pill ${regionFilter === reg ? 'active' : ''}`}
                            style={{ padding: '0.38rem 0.75rem', fontSize: '0.78rem' }}
                            onClick={() => setRegionFilter(reg)}
                        >
                            {isTC ? REGION_LABELS[reg].tc : REGION_LABELS[reg].en}
                        </button>
                    ))}
                </div>
            )}

            {filteredRoutes.length === 0 ? (
                compactLimit ? null : (
                    <div className="glass-card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.85rem' }}>
                        <Search size={28} style={{ color: 'var(--text-muted)', opacity: 0.7 }} />
                        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
                            {isTC ? '找不到相關小巴路線' : 'No Minibus Routes Found'}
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
                )
            ) : (
                displayed.map((item) => {
                    const isExpanded = expandedKey === item.key;
                    const variants = variantsByKey[item.key];
                    const isLoadingVar = loadingVariantKey === item.key;
                    const err = variantError[item.key];
                    const regLabel = isTC ? REGION_LABELS[item.region].tc : REGION_LABELS[item.region].en;

                    return (
                        <div key={item.key} className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
                            <button
                                type="button"
                                className="accordion-header"
                                aria-expanded={isExpanded}
                                onClick={() => handleToggleRoute(item)}
                                style={{
                                    width: '100%',
                                    padding: '0.75rem 1rem',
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
                                            background: 'rgba(34, 197, 94, 0.16)',
                                            border: '1px solid rgba(34, 197, 94, 0.35)',
                                            color: '#86efac',
                                            fontWeight: 800,
                                            fontSize: '0.92rem',
                                            textAlign: 'center',
                                            flexShrink: 0,
                                        }}
                                    >
                                        {item.routeCode}
                                    </span>
                                    <div style={{ minWidth: 0, flex: 1 }}>
                                        <div style={{ fontSize: '0.92rem', fontWeight: 700 }}>
                                            {isTC ? `${regLabel}專線小巴 ${item.routeCode}` : `${regLabel} GMB ${item.routeCode}`}
                                        </div>
                                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                                            {isTC ? '點擊查看方向及車站' : 'Tap to view directions & stops'}
                                        </div>
                                    </div>
                                </div>
                                {isExpanded ? <ChevronUp size={18} color="var(--text-muted)" /> : <ChevronDown size={18} color="var(--text-muted)" />}
                            </button>

                            {isExpanded && (
                                <div className="accordion-content" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                                    {isLoadingVar && (
                                        <div style={{ padding: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                                            <Loader2 size={16} className="spin" />
                                            <span>{isTC ? '載入路線方向...' : 'Loading directions...'}</span>
                                        </div>
                                    )}
                                    {err && (
                                        <div style={{ padding: '0.85rem 1rem', color: '#fca5a5', fontSize: '0.82rem' }}>{err}</div>
                                    )}
                                    {variants && variants.map((variant) => (
                                        <div key={variant.routeId}>
                                            {variant.directions.map((dir) => {
                                                const dirKey = `${variant.routeId}_${dir.routeSeq}`;
                                                const isDirOpen = openDirKey === dirKey;
                                                const stops = stopsByDirKey[dirKey];
                                                const isLoadingStops = loadingStopsKey === dirKey;
                                                const destLabel = isTC ? dir.destTc : dir.destEn;
                                                const origLabel = isTC ? dir.origTc : dir.origEn;

                                                return (
                                                    <div key={dirKey} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleToggleDirection(variant.routeId, dir.routeSeq)}
                                                            style={{
                                                                width: '100%',
                                                                padding: '0.68rem 1rem',
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'space-between',
                                                                background: isDirOpen ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.12)',
                                                                textAlign: 'left',
                                                                color: 'white',
                                                                gap: '0.5rem',
                                                            }}
                                                        >
                                                            <div style={{ minWidth: 0, flex: 1 }}>
                                                                <div style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                                                                    {isTC ? `往 ${destLabel}` : `To ${destLabel}`}
                                                                </div>
                                                                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                                                    {isTC ? `由 ${origLabel}` : `From ${origLabel}`}
                                                                    {(isTC ? variant.descriptionTc : variant.descriptionEn) && (
                                                                        <span> · {isTC ? variant.descriptionTc : variant.descriptionEn}</span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            {isDirOpen ? <ChevronUp size={16} color="var(--text-muted)" /> : <ChevronDown size={16} color="var(--text-muted)" />}
                                                        </button>

                                                        {isDirOpen && (
                                                            <div>
                                                                {isLoadingStops && (
                                                                    <div style={{ padding: '0.85rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                                                                        <Loader2 size={15} className="spin" />
                                                                        <span>{isTC ? '載入車站...' : 'Loading stops...'}</span>
                                                                    </div>
                                                                )}
                                                                {stops && stops.map((stop) => {
                                                                    const station: Station = {
                                                                        id: String(stop.stopId),
                                                                        name: stop.nameEn,
                                                                        nameTc: stop.nameTc,
                                                                        line: item.routeCode,
                                                                        mode: 'GMB',
                                                                        gmbRegion: item.region,
                                                                        gmbRouteId: variant.routeId,
                                                                        gmbRouteSeq: dir.routeSeq,
                                                                        gmbStopSeq: stop.stopSeq,
                                                                        destEn: dir.destEn,
                                                                        destTc: dir.destTc,
                                                                    };
                                                                    const favKey = getStationFavoriteKey(station);
                                                                    const isFav = favoriteStations.some((s) => getStationFavoriteKey(s) === favKey);
                                                                    const stopLabel = isTC ? stop.nameTc : stop.nameEn;

                                                                    return (
                                                                        <div
                                                                            key={`${dirKey}-${stop.stopSeq}`}
                                                                            className="station-row"
                                                                            style={{
                                                                                display: 'flex',
                                                                                alignItems: 'center',
                                                                                paddingRight: '0.75rem',
                                                                                minHeight: '44px',
                                                                                borderTop: '1px solid rgba(255,255,255,0.03)',
                                                                            }}
                                                                        >
                                                                            <button
                                                                                type="button"
                                                                                aria-label={stopLabel}
                                                                                onClick={() => setSelectedStation(station)}
                                                                                style={{
                                                                                    flex: 1,
                                                                                    padding: '0.65rem 0.5rem 0.65rem 1.2rem',
                                                                                    display: 'flex',
                                                                                    alignItems: 'center',
                                                                                    gap: '0.7rem',
                                                                                    textAlign: 'left',
                                                                                    color: 'white',
                                                                                }}
                                                                            >
                                                                                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', minWidth: '20px', textAlign: 'right' }}>
                                                                                    {stop.stopSeq}
                                                                                </span>
                                                                                <span style={{ fontSize: '0.9rem', fontWeight: 600, flex: 1 }}>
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
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    );
                })
            )}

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
