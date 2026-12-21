import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Home, Star, Sun } from 'lucide-react';
import { useAppStore, getStationFavoriteKey } from '../store/useAppStore';
import { OPERATORS } from '../constants/operators';
import { QUERY_CONFIG } from '../constants/config';
import { fetchMTR, fetchLRT, fetchBus, extractBusRoute } from '../services/api';
import { normalizeStopId } from '../services/busStops';
import { fetchKmbEta, fetchKmbStopEta } from '../services/kmbApi';
import { fetchCtbEta } from '../services/ctbApi';
import { fetchGmbEta } from '../services/gmbApi';
import { fetchNlbEta } from '../services/nlbApi';
import { formatEnglishTransitName } from '../utils/text';
import { formatEtaText, getEtaUrgency } from '../utils/etaFormat';
import { getLineColor } from '../constants/mtrData';
import { LrtRouteBadge, MtrLineBadge, TransitModeIcon } from './icons/TransitIcons';
import type { ETA, Station } from '../types/eta';

interface FavoriteEtaCardProps {
    station: Station;
    onSelect: (station: Station) => void;
    onToggleFavorite: (station: Station) => void;
}

export default function FavoriteEtaCard({ station, onSelect, onToggleFavorite }: FavoriteEtaCardProps) {
    const { language, etaFormat, favoriteGroups, setFavoriteGroup } = useAppStore();
    const isTC = language === 'TC';
    const op = OPERATORS[station.mode];
    const modeColor = op?.color ?? 'var(--primary-color)';
    const favKey = getStationFavoriteKey(station);
    const currentGroup = favoriteGroups?.[favKey];

    const handleCycleGroup = (e: React.MouseEvent) => {
        e.stopPropagation();
        const next = !currentGroup ? 'MORNING' : currentGroup === 'MORNING' ? 'HOME' : null;
        setFavoriteGroup?.(station, next);
    };

    const cardRef = useRef<HTMLDivElement | null>(null);
    const [isVisible, setIsVisible] = useState(
        () => typeof IntersectionObserver === 'undefined'
    );

    useEffect(() => {
        if (typeof IntersectionObserver === 'undefined') return;
        const el = cardRef.current;
        if (!el) return;
        const observer = new IntersectionObserver(
            ([entry]) => {
                setIsVisible(entry.isIntersecting);
            },
            { rootMargin: '120px 0px' }
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    const { data: previewEtas, isLoading } = useQuery<ETA[]>({
        queryKey: [
            'fav-preview',
            station.mode,
            station.id,
            station.line ?? '',
            station.bound ?? '',
            station.serviceType ?? '',
            station.gmbRouteId ?? '',
            station.gmbRouteSeq ?? '',
            station.gmbStopSeq ?? '',
            station.nlbRouteId ?? '',
            language,
        ],
        queryFn: async () => {
            if (station.mode === 'MTR' && station.line) {
                const res = await fetchMTR(station.line, station.id);
                return [...res.up.slice(0, 1), ...res.down.slice(0, 1)];
            }
            if (station.mode === 'LRT') {
                const res = await fetchLRT(station.id, language);
                return res.flatMap((p) => p.etas).slice(0, 3);
            }
            if (station.mode === 'BUS') {
                const route = extractBusRoute(station.id, station.line);
                const res = await fetchBus(route, language);
                return res
                    .filter((e) => normalizeStopId(e.stopId) === normalizeStopId(station.id))
                    .slice(0, 3);
            }
            if (station.mode === 'KMB') {
                const res = station.line
                    ? await fetchKmbEta(station.id, station.line, station.serviceType ?? '1', station.bound, language)
                    : await fetchKmbStopEta(station.id, language);
                return res.etas.slice(0, 3);
            }
            if (station.mode === 'CTB' && station.line) {
                const res = await fetchCtbEta(station.id, station.line, station.bound, language);
                return res.etas.slice(0, 3);
            }
            if (station.mode === 'GMB' && station.gmbRouteId && station.gmbRouteSeq && station.gmbStopSeq) {
                const res = await fetchGmbEta(station.gmbRouteId, station.gmbRouteSeq, station.gmbStopSeq, language, {
                    routeCode: station.line,
                });
                return res.etas.slice(0, 3);
            }
            if (station.mode === 'NLB' && station.nlbRouteId) {
                const res = await fetchNlbEta(station.nlbRouteId, station.id, language, {
                    routeNo: station.line,
                });
                return res.etas.slice(0, 3);
            }
            return [];
        },
        enabled: isVisible,
        refetchInterval: isVisible ? QUERY_CONFIG.REFETCH_INTERVAL : false,
        refetchIntervalInBackground: false,
        staleTime: QUERY_CONFIG.STALE_TIME,
        retry: 1,
    });

    const nameStr = isTC ? (station.nameTc || station.name) : formatEnglishTransitName(station.name);
    const destStr = isTC ? station.destTc : (station.destEn ? formatEnglishTransitName(station.destEn) : undefined);

    return (
        <div
            ref={cardRef}
            className="station-row"
            style={{
                width: '100%',
                padding: '0 0.6rem 0 0',
                minHeight: '56px',
                display: 'flex',
                alignItems: 'center',
                borderBottom: '1px solid var(--border-color)',
            }}
        >
            <button
                type="button"
                aria-label={nameStr}
                onClick={() => onSelect(station)}
                style={{
                    flex: 1,
                    padding: '0.68rem 0.5rem 0.68rem 1rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.65rem',
                    textAlign: 'left',
                    color: 'var(--text-color)',
                    minWidth: 0,
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0, flex: 1 }}>
                    {station.mode === 'MTR' && station.line ? (
                        <MtrLineBadge lineCode={station.line} color={getLineColor(station.line)} size="sm" />
                    ) : station.mode === 'LRT' && station.line ? (
                        <LrtRouteBadge routeNo={station.line} color={getLineColor(station.line)} size="sm" />
                    ) : station.line ? (
                        <span
                            style={{
                                minWidth: '44px',
                                padding: '0.16rem 0.38rem',
                                borderRadius: '6px',
                                background: 'var(--drawer-bg)',
                                border: `1.5px solid ${modeColor}`,
                                fontSize: '0.76rem',
                                fontWeight: 800,
                                textAlign: 'center',
                                color: 'var(--text-color)',
                                flexShrink: 0,
                            }}
                        >
                            {station.line}
                        </span>
                    ) : (
                        <TransitModeIcon mode={station.mode} size={16} color={modeColor} />
                    )}
                    <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '0.94rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {nameStr}
                        </div>
                        {destStr && (
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {isTC ? `往 ${destStr}` : `To ${destStr}`}
                            </div>
                        )}
                    </div>
                </div>

                {/* Live inline ETA pills */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.28rem', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                    {isLoading ? (
                        <span className="shimmer" style={{ width: '48px', height: '20px', display: 'inline-block' }} />
                    ) : previewEtas && previewEtas.length > 0 ? (
                        previewEtas.slice(0, 2).map((eta, i) => {
                            const urgency = getEtaUrgency(eta);
                            const isArriving = urgency === 'arriving';
                            const isSoon = urgency === 'soon';
                            return (
                                <span
                                    key={eta.id}
                                    style={{
                                        fontSize: i === 0 ? '0.82rem' : '0.72rem',
                                        fontWeight: i === 0 ? 800 : 600,
                                        padding: i === 0 ? '0.18rem 0.46rem' : '0.16rem 0.36rem',
                                        borderRadius: '6px',
                                        background: i === 0
                                            ? (isArriving ? 'var(--arriving-bg)' : isSoon ? 'var(--warning-bg)' : 'rgba(59,130,246,0.14)')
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
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', opacity: 0.65 }}>
                            --
                        </span>
                    )}
                </div>
            </button>

            <button
                type="button"
                aria-label={
                    currentGroup === 'MORNING'
                        ? (isTC ? '分組：上班（點擊切換至回家）' : 'Group: Morning (tap for Home)')
                        : currentGroup === 'HOME'
                            ? (isTC ? '分組：回家（點擊取消分組）' : 'Group: Home (tap to clear)')
                            : (isTC ? '加入通勤分組' : 'Assign commute group')
                }
                title={
                    currentGroup === 'MORNING'
                        ? (isTC ? '上班' : 'Morning')
                        : currentGroup === 'HOME'
                            ? (isTC ? '回家' : 'Home')
                            : (isTC ? '設定分組（上班 / 回家）' : 'Tag Morning / Home')
                }
                onClick={handleCycleGroup}
                style={{
                    padding: '4px 5px',
                    borderRadius: '6px',
                    color: currentGroup === 'MORNING' ? '#f59e0b' : currentGroup === 'HOME' ? '#38bdf8' : 'var(--text-muted)',
                    opacity: currentGroup ? 1 : 0.45,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                }}
            >
                {currentGroup === 'HOME' ? <Home size={14} /> : <Sun size={14} />}
            </button>

            <button
                type="button"
                aria-label={isTC ? '取消收藏' : 'Remove from favorites'}
                onClick={(e) => {
                    e.stopPropagation();
                    onToggleFavorite(station);
                }}
                style={{
                    padding: '4px',
                    color: '#f59e0b',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                }}
            >
                <Star size={16} fill="#f59e0b" />
            </button>
        </div>
    );
}
