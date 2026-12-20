import { useState, useMemo, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, ChevronUp, Loader2, Search } from 'lucide-react';
import {
    loadGmbRoutes,
    fetchGmbRouteVariants,
    type GmbRegion,
    type GmbRouteIndexItem,
    type GmbRouteVariant,
} from '../services/gmbApi';
import { useAppStore } from '../store/useAppStore';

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
    const { language, setSelectedBusRoute, setModeFilter } = useAppStore();
    const isTC = language === 'TC';

    const [regionFilter, setRegionFilter] = useState<'ALL' | GmbRegion>('ALL');
    const [expandedKey, setExpandedKey] = useState<string | null>(null);
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

    const [variantsByKey, setVariantsByKey] = useState<Record<string, GmbRouteVariant[]>>({});
    const [loadingVariantKey, setLoadingVariantKey] = useState<string | null>(null);
    const [variantError, setVariantError] = useState<Record<string, string>>({});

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
            } else if (
                codeLower.includes(q) ||
                regionEn.includes(q) ||
                regionTc.includes(searchQuery.trim()) ||
                (r.origEn?.toLowerCase().includes(q) ?? false) ||
                (r.destEn?.toLowerCase().includes(q) ?? false) ||
                (r.origTc?.includes(searchQuery.trim()) ?? false) ||
                (r.destTc?.includes(searchQuery.trim()) ?? false)
            ) {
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
            <div className="glass-card" style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--error-text)' }}>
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
            {compactLimit && filteredRoutes.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.35rem 0.25rem 0.1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <span style={{ width: '4px', height: '14px', borderRadius: '3px', background: 'var(--gmb-color)' }} />
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                            {isTC ? `專線小巴 (${filteredRoutes.length})` : `Green Minibus (${filteredRoutes.length})`}
                        </span>
                    </div>
                    {filteredRoutes.length > compactLimit && (
                        <button
                            type="button"
                            onClick={() => setModeFilter('GMB')}
                            style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--primary-color)' }}
                        >
                            {isTC ? `查看全部 ${filteredRoutes.length} 條 →` : `Show all ${filteredRoutes.length} →`}
                        </button>
                    )}
                </div>
            )}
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
                                    color: 'var(--text-color)',
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
                                    <span
                                        style={{
                                            minWidth: '54px',
                                            padding: '0.22rem 0.45rem',
                                            borderRadius: '8px',
                                            background: 'rgba(34, 197, 94, 0.14)',
                                            border: '1px solid rgba(34, 197, 94, 0.35)',
                                            color: 'var(--badge-gmb-text)',
                                            fontWeight: 800,
                                            fontSize: '0.92rem',
                                            textAlign: 'center',
                                            flexShrink: 0,
                                        }}
                                    >
                                        {item.routeCode}
                                    </span>
                                    <div style={{ minWidth: 0, flex: 1 }}>
                                        {(isTC ? item.origTc : item.origEn) && (isTC ? item.destTc : item.destEn) ? (
                                            <>
                                                <div style={{ fontSize: '0.92rem', fontWeight: 700, lineHeight: 1.3 }}>
                                                    {isTC ? item.origTc : item.origEn} ↔ {isTC ? item.destTc : item.destEn}
                                                </div>
                                                <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                                                    {regLabel} · {isTC ? '點擊選擇方向' : 'Tap to choose direction'}
                                                </div>
                                            </>
                                        ) : (
                                            <>
                                                <div style={{ fontSize: '0.92rem', fontWeight: 700 }}>
                                                    {isTC ? `${regLabel}專線小巴 ${item.routeCode}` : `${regLabel} GMB ${item.routeCode}`}
                                                </div>
                                                <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                                                    {regLabel} · {isTC ? '點擊選擇方向' : 'Tap to choose direction'}
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </div>
                                {isExpanded ? <ChevronUp size={18} color="var(--text-muted)" /> : <ChevronDown size={18} color="var(--text-muted)" />}
                            </button>

                            {isExpanded && (
                                <div className="accordion-content" style={{ borderTop: '1px solid var(--border-color)' }}>
                                    {isLoadingVar && (
                                        <div style={{ padding: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                                            <Loader2 size={16} className="spin" />
                                            <span>{isTC ? '載入路線方向...' : 'Loading directions...'}</span>
                                        </div>
                                    )}
                                    {err && (
                                        <div style={{ padding: '0.85rem 1rem', color: 'var(--error-text)', fontSize: '0.82rem' }}>{err}</div>
                                    )}
                                    {variants && variants.map((variant) => (
                                        <div key={variant.routeId}>
                                            {variant.directions.map((dir) => {
                                                const dirKey = `${variant.routeId}_${dir.routeSeq}`;
                                                const destLabel = isTC ? dir.destTc : dir.destEn;
                                                const origLabel = isTC ? dir.origTc : dir.origEn;

                                                return (
                                                    <button
                                                        key={dirKey}
                                                        type="button"
                                                        className="station-row"
                                                        onClick={() =>
                                                            setSelectedBusRoute({
                                                                mode: 'GMB',
                                                                route: item.routeCode,
                                                                gmbRegion: item.region,
                                                                gmbRouteId: variant.routeId,
                                                                gmbRouteSeq: dir.routeSeq,
                                                                origEn: dir.origEn,
                                                                origTc: dir.origTc,
                                                                destEn: dir.destEn,
                                                                destTc: dir.destTc,
                                                            })
                                                        }
                                                        style={{
                                                            width: '100%',
                                                            padding: '0.72rem 1rem',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'space-between',
                                                            background: 'var(--drawer-bg)',
                                                            borderBottom: '1px solid var(--border-subtle)',
                                                            textAlign: 'left',
                                                            color: 'var(--text-color)',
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
                                                        <ChevronRight size={16} color="var(--text-muted)" />
                                                    </button>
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
