import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Loader2, Search } from 'lucide-react';
import { loadKmbRoutes, type KmbRoute } from '../services/kmbCatalog';
import { loadCtbRoutes, type CtbRoute } from '../services/ctbApi';
import { loadNlbRoutes, type NlbRoute } from '../services/nlbApi';
import { buildJointKmbCtbRouteSet } from '../services/jointBusEta';
import { getMtrBusDirections } from '../services/mtrBusRoute';
import { BUS_GROUPS } from '../constants/transportData';
import { formatEnglishTransitName } from '../utils/text';
import { useAppStore, type ActiveBusRoute } from '../store/useAppStore';

const PAGE_SIZE = 50;

type BusOpFilter = 'ALL' | 'KMB' | 'CTB' | 'NLB' | 'BUS';

interface UnifiedBusEntry {
    key: string;
    operator: 'KMB' | 'CTB' | 'NLB' | 'BUS';
    routeNo: string;
    headlineEn: string;
    headlineTc: string;
    sublineEn?: string;
    sublineTc?: string;
    isJointKmbCtb?: boolean;
    isSpecial?: boolean;
    busRoute?: ActiveBusRoute;
}

interface UnifiedBusBrowserProps {
    searchQuery: string;
    onClearSearch?: () => void;
    compactLimit?: number;
}

const OP_BADGE: Record<'KMB' | 'CTB' | 'NLB' | 'BUS', { en: string; tc: string; bg: string; border: string; text: string }> = {
    KMB: { en: 'KMB', tc: '九巴', bg: 'rgba(239, 68, 68, 0.14)', border: 'rgba(239, 68, 68, 0.35)', text: 'var(--badge-kmb-text)' },
    CTB: { en: 'CTB', tc: '城巴', bg: 'rgba(234, 179, 8, 0.16)', border: 'rgba(234, 179, 8, 0.4)', text: 'var(--badge-ctb-text)' },
    NLB: { en: 'NLB', tc: '嶼巴', bg: 'rgba(6, 182, 212, 0.14)', border: 'rgba(6, 182, 212, 0.35)', text: 'var(--badge-nlb-text)' },
    BUS: { en: 'MTR Bus', tc: '港鐵巴士', bg: 'rgba(16, 185, 129, 0.14)', border: 'rgba(16, 185, 129, 0.35)', text: 'var(--badge-bus-text)' },
};

export default function UnifiedBusBrowser({ searchQuery, onClearSearch, compactLimit }: UnifiedBusBrowserProps) {
    const { language, setSelectedBusRoute, setModeFilter } = useAppStore();
    const isTC = language === 'TC';
    const [opFilter, setOpFilter] = useState<BusOpFilter>('ALL');
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

    const { data: kmbRoutes, isLoading: loadingKmb } = useQuery<KmbRoute[]>({
        queryKey: ['catalog', 'kmb', 'routes'],
        queryFn: loadKmbRoutes,
        staleTime: Infinity,
    });
    const { data: ctbRoutes, isLoading: loadingCtb } = useQuery<CtbRoute[]>({
        queryKey: ['catalog', 'ctb', 'routes'],
        queryFn: loadCtbRoutes,
        staleTime: Infinity,
    });
    const { data: nlbRoutes, isLoading: loadingNlb } = useQuery<NlbRoute[]>({
        queryKey: ['catalog', 'nlb', 'routes'],
        queryFn: loadNlbRoutes,
        staleTime: Infinity,
    });

    const unifiedEntries = useMemo(() => {
        const jointSet = buildJointKmbCtbRouteSet(kmbRoutes, ctbRoutes);
        const list: UnifiedBusEntry[] = [];

        // 1. KMB / LWB (and Joint KMB · CTB)
        if (kmbRoutes) {
            for (const r of kmbRoutes) {
                const isJoint = jointSet.has(r.route.toUpperCase());
                list.push({
                    key: `kmb_${r.key}`,
                    operator: 'KMB',
                    routeNo: r.route,
                    headlineEn: `To ${formatEnglishTransitName(r.destEn)}`,
                    headlineTc: `往 ${r.destTc}`,
                    sublineEn: `From ${formatEnglishTransitName(r.origEn)}`,
                    sublineTc: `由 ${r.origTc}`,
                    isJointKmbCtb: isJoint,
                    isSpecial: r.serviceType !== '1',
                    busRoute: {
                        mode: 'KMB',
                        route: r.route,
                        bound: r.bound,
                        serviceType: r.serviceType,
                        origEn: r.origEn,
                        origTc: r.origTc,
                        destEn: r.destEn,
                        destTc: r.destTc,
                        isJointKmbCtb: isJoint,
                    },
                });
            }
        }

        // 2. Citybus (skip routes already represented as Joint KMB · CTB when viewing ALL so there's no duplication)
        if (ctbRoutes) {
            for (const r of ctbRoutes) {
                const isJoint = jointSet.has(r.route.toUpperCase());
                if (isJoint && opFilter === 'ALL') continue;
                list.push({
                    key: `ctb_${r.route}`,
                    operator: 'CTB',
                    routeNo: r.route,
                    headlineEn: `${r.origEn} ↔ ${r.destEn}`,
                    headlineTc: `${r.origTc} ↔ ${r.destTc}`,
                    isJointKmbCtb: isJoint,
                    busRoute: {
                        mode: 'CTB',
                        route: r.route,
                        bound: 'O',
                        origEn: r.origEn,
                        origTc: r.origTc,
                        destEn: r.destEn,
                        destTc: r.destTc,
                        isJointKmbCtb: isJoint,
                    },
                });
            }
        }

        // 3. New Lantao Bus (NLB)
        if (nlbRoutes) {
            for (const r of nlbRoutes) {
                const partsEn = r.nameEn.split('>').map((s) => s.trim());
                const partsTc = r.nameTc.split('>').map((s) => s.trim());
                const destEn = partsEn[partsEn.length - 1] || r.nameEn;
                const destTc = partsTc[partsTc.length - 1] || r.nameTc;
                const origEn = partsEn.length > 1 ? partsEn[0] : undefined;
                const origTc = partsTc.length > 1 ? partsTc[0] : undefined;
                list.push({
                    key: `nlb_${r.routeId}`,
                    operator: 'NLB',
                    routeNo: r.routeNo,
                    headlineEn: origEn ? `To ${destEn}` : r.nameEn,
                    headlineTc: origTc ? `往 ${destTc}` : r.nameTc,
                    sublineEn: origEn ? `From ${origEn}` : undefined,
                    sublineTc: origTc ? `由 ${origTc}` : undefined,
                    isSpecial: r.special || r.overnight,
                    busRoute: {
                        mode: 'NLB',
                        route: r.routeNo,
                        nlbRouteId: r.routeId,
                        origEn,
                        origTc,
                        destEn,
                        destTc,
                    },
                });
            }
        }

        // 4. MTR Bus (full BusRouteView integration with directional & circular support)
        for (const g of BUS_GROUPS) {
            const routeNo = typeof g.groupName === 'string' ? g.groupName : g.groupName.en;
            const dirs = getMtrBusDirections(routeNo, g.desc);
            for (const d of dirs) {
                list.push({
                    key: `mtrbus_${routeNo}_${d.dir}`,
                    operator: 'BUS',
                    routeNo,
                    headlineEn: d.isCircular ? `${d.origEn} (Circular)` : `To ${d.destEn}`,
                    headlineTc: d.isCircular ? `${d.origTc}（循環線）` : `往 ${d.destTc}`,
                    sublineEn: d.isCircular ? 'Circular Route' : `From ${d.origEn}`,
                    sublineTc: d.isCircular ? '循環線' : `由 ${d.origTc}`,
                    busRoute: {
                        mode: 'BUS',
                        route: routeNo,
                        mtrBusDir: d.dir,
                        isCircular: d.isCircular,
                        origEn: d.origEn,
                        origTc: d.origTc,
                        destEn: d.destEn,
                        destTc: d.destTc,
                    },
                });
            }
        }

        return list.sort((a, b) =>
            a.routeNo.localeCompare(b.routeNo, undefined, { numeric: true, sensitivity: 'base' })
        );
    }, [kmbRoutes, ctbRoutes, nlbRoutes, opFilter]);

    const filtered = useMemo(() => {
        const byOp = opFilter === 'ALL'
            ? unifiedEntries
            : unifiedEntries.filter((e) => e.operator === opFilter || (opFilter === 'CTB' && e.isJointKmbCtb));

        const q = searchQuery.trim().toLowerCase();
        if (!q) return byOp;

        const exact: UnifiedBusEntry[] = [];
        const prefix: UnifiedBusEntry[] = [];
        const other: UnifiedBusEntry[] = [];

        for (const item of byOp) {
            const noLower = item.routeNo.toLowerCase();
            if (noLower === q) {
                exact.push(item);
            } else if (noLower.startsWith(q)) {
                prefix.push(item);
            } else if (
                noLower.includes(q) ||
                item.headlineEn.toLowerCase().includes(q) ||
                (item.sublineEn?.toLowerCase().includes(q) ?? false) ||
                item.headlineTc.includes(searchQuery.trim()) ||
                (item.sublineTc?.includes(searchQuery.trim()) ?? false)
            ) {
                other.push(item);
            }
        }
        return [...exact, ...prefix, ...other];
    }, [unifiedEntries, opFilter, searchQuery]);

    const isLoading = loadingKmb && loadingCtb && loadingNlb;

    if (isLoading) {
        return (
            <div className="glass-card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem', color: 'var(--text-muted)' }}>
                <Loader2 size={24} className="spin" style={{ color: 'var(--primary-color)' }} />
                <span style={{ fontSize: '0.88rem' }}>
                    {isTC ? '正在載入全港巴士路線...' : 'Loading Hong Kong bus routes...'}
                </span>
            </div>
        );
    }

    if (filtered.length === 0) {
        if (compactLimit) return null;
        return (
            <div className="glass-card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.85rem' }}>
                <Search size={28} style={{ color: 'var(--text-muted)', opacity: 0.7 }} />
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
                    {isTC ? '找不到相關巴士路線' : 'No Bus Routes Found'}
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

    const limit = compactLimit ?? visibleCount;
    const displayed = filtered.slice(0, limit);
    const hasMore = !compactLimit && filtered.length > visibleCount;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {compactLimit ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.35rem 0.25rem 0.1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <span style={{ width: '4px', height: '14px', borderRadius: '3px', background: 'var(--kmb-color)' }} />
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                            {isTC ? `巴士路線 (${filtered.length})` : `Bus Routes (${filtered.length})`}
                        </span>
                    </div>
                    {filtered.length > compactLimit && (
                        <button
                            type="button"
                            onClick={() => setModeFilter('BUS_ALL')}
                            style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--primary-color)' }}
                        >
                            {isTC ? `查看全部 ${filtered.length} 條 →` : `Show all ${filtered.length} →`}
                        </button>
                    )}
                </div>
            ) : (
                /* Compact operator sub-filter inside Bus tab */
                <div className="filter-container" style={{ paddingBottom: 0 }}>
                    {([
                        { id: 'ALL', en: 'All Bus', tc: '全部巴士' },
                        { id: 'KMB', en: 'KMB', tc: '九巴' },
                        { id: 'CTB', en: 'Citybus', tc: '城巴' },
                        { id: 'NLB', en: 'NLB', tc: '嶼巴' },
                        { id: 'BUS', en: 'MTR Bus', tc: '港鐵巴士' },
                    ] as const).map((chip) => (
                        <button
                            key={chip.id}
                            type="button"
                            className={`filter-pill ${opFilter === chip.id ? 'active' : ''}`}
                            style={{ padding: '0.34rem 0.72rem', fontSize: '0.76rem' }}
                            onClick={() => setOpFilter(chip.id)}
                        >
                            {isTC ? chip.tc : chip.en}
                        </button>
                    ))}
                </div>
            )}

            {displayed.map((item) => {
                const badge = OP_BADGE[item.operator];
                const headline = isTC ? item.headlineTc : item.headlineEn;
                const subline = isTC ? item.sublineTc : item.sublineEn;

                return (
                    <button
                        key={item.key}
                        type="button"
                        className="glass-card station-row"
                        onClick={() => {
                            if (item.busRoute) {
                                setSelectedBusRoute(item.busRoute);
                            }
                        }}
                        style={{
                            width: '100%',
                            padding: '0.76rem 0.95rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.7rem',
                            textAlign: 'left',
                            color: 'var(--text-color)',
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', minWidth: 0, flex: 1 }}>
                            <span
                                style={{
                                    minWidth: '54px',
                                    padding: '0.22rem 0.45rem',
                                    borderRadius: '8px',
                                    background: badge.bg,
                                    border: `1px solid ${badge.border}`,
                                    color: badge.text,
                                    fontWeight: 800,
                                    fontSize: '0.92rem',
                                    textAlign: 'center',
                                    flexShrink: 0,
                                }}
                            >
                                {item.routeNo}
                            </span>
                            <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '0.94rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {headline}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.08rem', flexWrap: 'wrap' }}>
                                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: badge.text }}>
                                        {item.isJointKmbCtb
                                            ? (isTC ? '九巴 · 城巴' : 'KMB · CTB')
                                            : (isTC ? badge.tc : badge.en)}
                                    </span>
                                    {subline && (
                                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                            · {subline}
                                        </span>
                                    )}
                                    {item.isSpecial && (
                                        <span style={{ fontSize: '0.68rem', color: 'var(--warning-text)' }}>
                                            · {isTC ? '特別' : 'Special'}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                        <ChevronRight size={17} color="var(--text-muted)" />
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
                        ? `顯示更多巴士路線（剩餘 ${filtered.length - visibleCount} 條）`
                        : `Show more bus routes (${filtered.length - visibleCount} remaining)`}
                </button>
            )}
        </div>
    );
}
