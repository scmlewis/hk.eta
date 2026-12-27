import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Pin, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { OPERATORS } from '../constants/operators';
import { QUERY_CONFIG } from '../constants/config';
import { fetchMTR, fetchLRT, fetchBus, extractBusRoute } from '../services/api';
import { normalizeStopId } from '../services/busStops';
import { fetchKmbEta, fetchKmbStopEta } from '../services/kmbApi';
import { fetchCtbEta } from '../services/ctbApi';
import { fetchMergedJointEta } from '../services/jointBusEta';
import { fetchGmbEta } from '../services/gmbApi';
import { fetchNlbEta } from '../services/nlbApi';
import { formatEnglishTransitName } from '../utils/text';
import { formatEtaText, getEtaUrgency } from '../utils/etaFormat';
import { getLineColor } from '../constants/mtrData';
import { LrtRouteBadge, MtrLineBadge, TransitModeIcon } from './icons/TransitIcons';
import type { ETA } from '../types/eta';

export default function PinnedEtaBar() {
    const {
        pinnedStop,
        setPinnedStop,
        language,
        etaFormat,
        setSelectedStation,
        setSelectedBusRoute,
    } = useAppStore();
    const [minimized, setMinimized] = useState(false);
    const barRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!pinnedStop) {
            document.documentElement.style.setProperty('--pinned-bar-height', '0px');
            return;
        }
        const el = barRef.current;
        if (!el) return;
        const update = () => {
            const h = Math.ceil(el.getBoundingClientRect().height);
            document.documentElement.style.setProperty('--pinned-bar-height', `${h}px`);
        };
        update();
        if (typeof ResizeObserver !== 'undefined') {
            const ro = new ResizeObserver(update);
            ro.observe(el);
            return () => {
                ro.disconnect();
                document.documentElement.style.setProperty('--pinned-bar-height', '0px');
            };
        }
        return () => {
            document.documentElement.style.setProperty('--pinned-bar-height', '0px');
        };
    }, [pinnedStop, minimized]);

    const isTC = language === 'TC';

    const { data: etas, isLoading } = useQuery<ETA[]>({
        queryKey: [
            'pinned-eta',
            pinnedStop?.mode ?? '',
            pinnedStop?.id ?? '',
            pinnedStop?.line ?? '',
            pinnedStop?.bound ?? '',
            pinnedStop?.serviceType ?? '',
            pinnedStop?.gmbRouteId ?? '',
            pinnedStop?.gmbRouteSeq ?? '',
            pinnedStop?.gmbStopSeq ?? '',
            pinnedStop?.nlbRouteId ?? '',
            language,
        ],
        queryFn: async () => {
            if (!pinnedStop) return [];
            if (pinnedStop.mode === 'MTR' && pinnedStop.line) {
                const res = await fetchMTR(pinnedStop.line, pinnedStop.id);
                return [...res.up.slice(0, 1), ...res.down.slice(0, 1)];
            }
            if (pinnedStop.mode === 'LRT') {
                const res = await fetchLRT(pinnedStop.id, language);
                return res.flatMap((p) => p.etas).slice(0, 2);
            }
            if (pinnedStop.mode === 'BUS') {
                const route = extractBusRoute(pinnedStop.id, pinnedStop.line);
                const res = await fetchBus(route, language);
                return res
                    .filter((e) => normalizeStopId(e.stopId) === normalizeStopId(pinnedStop.id))
                    .slice(0, 2);
            }
            if (
                pinnedStop.isJointKmbCtb &&
                pinnedStop.line &&
                (pinnedStop.mode === 'KMB' || pinnedStop.mode === 'CTB')
            ) {
                const res = await fetchMergedJointEta({
                    primaryOperator: pinnedStop.mode,
                    route: pinnedStop.line,
                    bound: pinnedStop.bound ?? 'O',
                    serviceType: pinnedStop.serviceType ?? '1',
                    stopId: pinnedStop.id,
                    lat: pinnedStop.lat,
                    lng: pinnedStop.lng,
                    lang: language,
                });
                return res.etas.slice(0, 2);
            }
            if (pinnedStop.mode === 'KMB') {
                const res = pinnedStop.line
                    ? await fetchKmbEta(pinnedStop.id, pinnedStop.line, pinnedStop.serviceType ?? '1', pinnedStop.bound, language)
                    : await fetchKmbStopEta(pinnedStop.id, language);
                return res.etas.slice(0, 2);
            }
            if (pinnedStop.mode === 'CTB' && pinnedStop.line) {
                const res = await fetchCtbEta(pinnedStop.id, pinnedStop.line, pinnedStop.bound, language);
                return res.etas.slice(0, 2);
            }
            if (pinnedStop.mode === 'GMB' && pinnedStop.gmbRouteId && pinnedStop.gmbRouteSeq && pinnedStop.gmbStopSeq) {
                const res = await fetchGmbEta(
                    pinnedStop.gmbRouteId,
                    pinnedStop.gmbRouteSeq,
                    pinnedStop.gmbStopSeq,
                    language,
                    { routeCode: pinnedStop.line }
                );
                return res.etas.slice(0, 2);
            }
            if (pinnedStop.mode === 'NLB' && pinnedStop.nlbRouteId) {
                const res = await fetchNlbEta(pinnedStop.nlbRouteId, pinnedStop.id, language, {
                    routeNo: pinnedStop.line,
                });
                return res.etas.slice(0, 2);
            }
            return [];
        },
        enabled: Boolean(pinnedStop),
        refetchInterval: QUERY_CONFIG.REFETCH_INTERVAL,
        staleTime: QUERY_CONFIG.STALE_TIME,
    });

    if (!pinnedStop) return null;

    const op = OPERATORS[pinnedStop.mode];
    const accent = op?.color ?? 'var(--primary-color)';
    const stopName = isTC ? (pinnedStop.nameTc || pinnedStop.name) : formatEnglishTransitName(pinnedStop.name);

    const handleJump = () => {
        if (
            (pinnedStop.mode === 'KMB' || pinnedStop.mode === 'CTB' || pinnedStop.mode === 'GMB' || pinnedStop.mode === 'NLB' || pinnedStop.mode === 'BUS') &&
            pinnedStop.line
        ) {
            setSelectedStation(null);
            setSelectedBusRoute({
                mode: pinnedStop.mode,
                route: pinnedStop.line,
                bound: pinnedStop.bound,
                serviceType: pinnedStop.serviceType,
                gmbRegion: pinnedStop.gmbRegion,
                gmbRouteId: pinnedStop.gmbRouteId,
                gmbRouteSeq: pinnedStop.gmbRouteSeq,
                nlbRouteId: pinnedStop.nlbRouteId,
                destEn: pinnedStop.destEn,
                destTc: pinnedStop.destTc,
                initialStopId: pinnedStop.id,
            });
        } else {
            setSelectedBusRoute(null);
            setSelectedStation(pinnedStop);
        }
    };

    return (
        <div
            ref={barRef}
            role="region"
            aria-label={isTC ? '置頂實時班次' : 'Pinned live ETA'}
            style={{
                position: 'sticky',
                top: 'var(--app-header-height, 56px)',
                zIndex: 450,
                padding: '0.45rem 0.85rem 0.25rem',
                background: 'transparent',
            }}
        >
            <div
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    padding: minimized ? '0.35rem 0.7rem' : '0.5rem 0.78rem',
                    borderRadius: '16px',
                    background: 'var(--nav-bg)',
                    backdropFilter: 'blur(22px) saturate(180%)',
                    WebkitBackdropFilter: 'blur(22px) saturate(180%)',
                    border: `1px solid var(--border-color)`,
                    boxShadow: `0 8px 24px rgba(0, 0, 0, 0.24), var(--glass-specular), inset 3px 0 0 ${accent}`,
                }}
            >
                <button
                    type="button"
                    onClick={handleJump}
                    style={{
                        flex: 1,
                        minWidth: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        textAlign: 'left',
                        color: 'var(--text-color)',
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                        <Pin size={13} color={accent} style={{ flexShrink: 0 }} />
                        {pinnedStop.mode === 'MTR' && pinnedStop.line ? (
                            <MtrLineBadge lineCode={pinnedStop.line} color={getLineColor(pinnedStop.line)} size="sm" />
                        ) : pinnedStop.mode === 'LRT' && pinnedStop.line ? (
                            <LrtRouteBadge routeNo={pinnedStop.line} color={getLineColor(pinnedStop.line)} size="sm" />
                        ) : pinnedStop.line ? (
                            <span
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.24rem',
                                    padding: '0.12rem 0.38rem',
                                    borderRadius: '6px',
                                    background: 'var(--drawer-bg)',
                                    border: `1.5px solid ${accent}`,
                                    color: 'var(--text-color)',
                                    fontWeight: 800,
                                    fontSize: '0.76rem',
                                    flexShrink: 0,
                                }}
                            >
                                <TransitModeIcon mode={pinnedStop.mode} size={12} color={accent} />
                                <span>{pinnedStop.line}</span>
                            </span>
                        ) : (
                            <TransitModeIcon mode={pinnedStop.mode} size={15} color={accent} />
                        )}
                        <span style={{ fontSize: '0.82rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {stopName}
                        </span>
                    </div>

                    {!minimized && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                            {isLoading ? (
                                <span className="shimmer" style={{ width: '40px', height: '18px', display: 'inline-block' }} />
                            ) : etas && etas.length > 0 ? (
                                etas.slice(0, 2).map((eta, i) => {
                                    const urgency = getEtaUrgency(eta);
                                    const isArriving = urgency === 'arriving';
                                    const isSoon = urgency === 'soon';
                                    return (
                                        <span
                                            key={eta.id}
                                            style={{
                                                fontSize: i === 0 ? '0.8rem' : '0.7rem',
                                                fontWeight: i === 0 ? 800 : 600,
                                                padding: '0.12rem 0.4rem',
                                                borderRadius: '5px',
                                                background: i === 0
                                                    ? (isArriving ? 'var(--arriving-bg)' : isSoon ? 'var(--warning-bg)' : 'rgba(59,130,246,0.16)')
                                                    : 'var(--drawer-bg)',
                                                color: i === 0
                                                    ? (isArriving ? 'var(--arriving-text)' : isSoon ? 'var(--warning-text)' : 'var(--text-color)')
                                                    : 'var(--text-muted)',
                                                whiteSpace: 'nowrap',
                                            }}
                                        >
                                            {formatEtaText(eta, etaFormat, isTC, true)}
                                        </span>
                                    );
                                })
                            ) : (
                                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>--</span>
                            )}
                        </div>
                    )}
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.15rem', flexShrink: 0 }}>
                    <button
                        type="button"
                        aria-label={minimized ? (isTC ? '展開置頂列' : 'Expand pinned bar') : (isTC ? '收合置頂列' : 'Minimize pinned bar')}
                        onClick={() => setMinimized((m) => !m)}
                        style={{ padding: '4px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}
                    >
                        {minimized ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                    </button>
                    <button
                        type="button"
                        aria-label={isTC ? '取消置頂' : 'Unpin'}
                        onClick={() => setPinnedStop(null)}
                        style={{ padding: '4px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}
                    >
                        <X size={14} />
                    </button>
                </div>
            </div>
        </div>
    );
}
