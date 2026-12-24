import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchMTR, fetchLRT, fetchBus, extractBusRoute } from '../services/api';
import { fetchKmbEta, fetchKmbStopEta, type KmbEtaResult } from '../services/kmbApi';
import { fetchCtbEta, type CtbEtaResult } from '../services/ctbApi';
import { fetchGmbEta, type GmbEtaResult } from '../services/gmbApi';
import { fetchNlbEta, type NlbEtaResult } from '../services/nlbApi';
import { useAppStore } from '../store/useAppStore';
import EtaTable from './EtaTable';
import type { ETA, TransportMode } from '../types/eta';
import type { InterchangeLine } from '../utils/interchange';
import { getStationName, getLineColor } from '../constants/mtrData';
import { BUS_STOP_NAMES } from '../constants/busStopNames';
import { normalizeStopId } from '../services/busStops';
import { QUERY_CONFIG } from '../constants/config';
import { Search } from 'lucide-react';
import EtaSkeleton from './Skeleton';
import RailFareBar from './RailFareBar';
import { getContrastTextColor } from '../utils/contrast';

// Type for API responses based on transport mode
type MTRResponse = { up: ETA[], down: ETA[], offline?: boolean, delayed?: boolean, message?: string, serviceStatus?: { isDelayed: boolean; isSpecial: boolean; message?: string; alertUrl?: string } };
type LRTResponse = { platform: string, etas: ETA[] }[];
type BusResponse = (ETA & { stopId: string })[];
type ETAData = MTRResponse | LRTResponse | BusResponse | KmbEtaResult | CtbEtaResult | GmbEtaResult | NlbEtaResult;

// Type guards for data structures
const isMTRData = (data: unknown): data is MTRResponse => {
    const d = data as Record<string, unknown>;
    return Boolean(d) && 'up' in d && 'down' in d;
};
const isKmbData = (data: unknown): data is KmbEtaResult => {
    const d = data as Record<string, unknown>;
    return Boolean(d) && !Array.isArray(d) && Array.isArray(d.etas) && !('enabled' in d);
};
const isGmbData = (data: unknown): data is GmbEtaResult => {
    const d = data as Record<string, unknown>;
    return Boolean(d) && !Array.isArray(d) && Array.isArray(d.etas) && 'enabled' in d;
};
const isLRTData = (data: unknown): data is LRTResponse => 
    Array.isArray(data) && (
        // Treat empty arrays as valid LRT responses (no scheduled trains)
        data.length === 0 || (data.length > 0 && typeof data[0] === 'object' && 'platform' in (data[0] as object))
    );
const isBusData = (data: unknown): data is BusResponse => 
    Array.isArray(data) && (
        // Treat empty arrays as valid BUS responses (no schedule available)
        data.length === 0 || (typeof data[0] === 'object' && 'stopId' in (data[0] as object))
    );

// Enhanced "no match" empty state shown when the active destination filter has no ETAs
function NoMatchCard({ lang }: { lang: 'en' | 'tc' }) {
    const lines = lang === 'tc'
        ? { title: '找不到符合的班次', hint: '請嘗試選擇其他目的地篩選，或稍後再查看。' }
        : { title: 'No matching departures', hint: 'Try selecting a different destination filter, or check back shortly.' };
    return (
        <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem',
            padding: '1.5rem 1rem', marginTop: '0.5rem',
            background: 'var(--surface-card)',
            borderRadius: '0.75rem', border: '1px solid var(--border-color)',
            textAlign: 'center',
        }}>
            <Search size={32} style={{ color: 'var(--text-muted)', opacity: 0.7 }} />
            <p style={{ margin: 0, fontWeight: 600, color: 'var(--text-color)' }}>{lines.title}</p>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)', maxWidth: '22rem' }}>{lines.hint}</p>
        </div>
    );
}

export default function EtaDisplay({ stationId, stationName, line, mode, interchangeLines, onUpdateTime, onRegisterRefetch }: { stationId: string, stationName?: string, line?: string, mode?: string, interchangeLines?: InterchangeLine[], onUpdateTime?: (t: string | null) => void, onRegisterRefetch?: (fn: () => void) => () => void }) {
    const { currentTab, activeModeFilter, language, selectedStation } = useAppStore();
    // Resolve the transport mode from explicit prop, selected station, legacy tab mock, or active mode filter
    const legacyTabMode = (['MTR', 'LRT', 'BUS', 'KMB', 'CTB', 'GMB', 'NLB'] as const).includes(currentTab as TransportMode)
        ? (currentTab as TransportMode)
        : undefined;
    const effectiveTab: TransportMode =
        (mode as TransportMode | undefined) ??
        selectedStation?.mode ??
        legacyTabMode ??
        (activeModeFilter && activeModeFilter !== 'ALL' && activeModeFilter !== 'BUS_ALL' ? activeModeFilter : 'MTR');
    const [selectedFilterIndex, setSelectedFilterIndex] = useState<number | null>(null);
    const [activeLine, setActiveLine] = useState<string | null>(line || null);
    const lang = language.toLowerCase() as 'en' | 'tc';
    const refetchRef = useRef<(() => void) | null>(null);
    const onUpdateTimeRef = useRef(onUpdateTime);
    const onRegisterRefetchRef = useRef(onRegisterRefetch);
    
    // Keep refs in sync via effect to comply with React rendering rules
    useEffect(() => {
        onUpdateTimeRef.current = onUpdateTime;
        onRegisterRefetchRef.current = onRegisterRefetch;
    }, [onUpdateTime, onRegisterRefetch]);

    // Helper function to resolve bilingual names
    const resolveName = useCallback((name: Record<string, string> | string | undefined | null): string => {
        if (!name) return '';
        if (typeof name === 'string') return name;
        return lang === 'tc' ? (name.tc || name.en || '') : (name.en || name.tc || '');
    }, [lang]);

    // MTR translation is done client-side, so language does not affect the raw API response.
    // Exclude it from the key to avoid re-fetching (and losing filter state) on every language toggle.
    const effectiveLine = activeLine || line;
    const busBound = (selectedStation?.mode === 'KMB' || selectedStation?.mode === 'CTB') ? selectedStation.bound : undefined;
    const kmbServiceType = selectedStation?.mode === 'KMB' ? (selectedStation.serviceType ?? '1') : undefined;
    const gmbRouteId = selectedStation?.mode === 'GMB' ? selectedStation.gmbRouteId : undefined;
    const gmbRouteSeq = selectedStation?.mode === 'GMB' ? selectedStation.gmbRouteSeq : undefined;
    const gmbStopSeq = selectedStation?.mode === 'GMB' ? selectedStation.gmbStopSeq : undefined;
    const nlbRouteId = selectedStation?.mode === 'NLB' ? selectedStation.nlbRouteId : undefined;
    const queryKey = useMemo(() =>
        effectiveTab === 'MTR'
            ? ['eta', 'MTR', stationId, effectiveLine].filter(Boolean) as string[]
            : ['eta', effectiveTab, stationId, effectiveLine, busBound, kmbServiceType, gmbRouteId, gmbRouteSeq, gmbStopSeq, nlbRouteId, language].filter((v) => v !== undefined && v !== null && v !== '') as (string | number)[],
    [effectiveTab, stationId, effectiveLine, busBound, kmbServiceType, gmbRouteId, gmbRouteSeq, gmbStopSeq, nlbRouteId, language]);

    const { data, isLoading, isError, error, refetch, dataUpdatedAt } = useQuery<ETAData, Error>({
        queryKey,
        queryFn: () => {
            if (effectiveTab === 'MTR' && effectiveLine) return fetchMTR(effectiveLine, stationId);
            if (effectiveTab === 'LRT') return fetchLRT(stationId, language);
            if (effectiveTab === 'BUS') {
                // Extract route name from bus stop ID (e.g. 'K65-D010' → 'K65')
                const busRoute = stationId ? extractBusRoute(stationId, line) : '';
                return fetchBus(busRoute, language);
            }
            if (effectiveTab === 'KMB') {
                if (effectiveLine) {
                    return fetchKmbEta(stationId, effectiveLine, kmbServiceType ?? '1', busBound, language);
                }
                return fetchKmbStopEta(stationId, language);
            }
            if (effectiveTab === 'CTB' && effectiveLine) {
                return fetchCtbEta(stationId, effectiveLine, busBound, language);
            }
            if (effectiveTab === 'GMB' && gmbRouteId && gmbRouteSeq && gmbStopSeq) {
                const dest = language === 'TC' ? selectedStation?.destTc : selectedStation?.destEn;
                return fetchGmbEta(gmbRouteId, gmbRouteSeq, gmbStopSeq, language, {
                    destination: dest,
                    routeCode: effectiveLine,
                });
            }
            if (effectiveTab === 'NLB' && nlbRouteId) {
                const dest = language === 'TC' ? selectedStation?.destTc : selectedStation?.destEn;
                return fetchNlbEta(nlbRouteId, stationId, language, {
                    destination: dest,
                    routeNo: effectiveLine,
                });
            }
            throw new Error('Invalid query params');
        },
        refetchInterval: QUERY_CONFIG.REFETCH_INTERVAL,
        staleTime: QUERY_CONFIG.STALE_TIME,
    });

    const lastUpdated = useMemo(() => {
        if (!dataUpdatedAt) return null;
        return new Date(dataUpdatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    }, [dataUpdatedAt]);

    // Keep refetch ref up to date
    useEffect(() => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        refetchRef.current = () => { try { refetch(); } catch (_) { /* ignore */ } };
    }, [refetch]);

    // Notify parent of time updates via ref (stable, no re-registering)
    useEffect(() => {
        if (onUpdateTimeRef.current) onUpdateTimeRef.current(lastUpdated || null);
    }, [lastUpdated]);

    // Register refetch with parent ONCE on mount only
    useEffect(() => {
        const register = onRegisterRefetchRef.current;
        if (!register) return;
        const unregister = register(() => { if (refetchRef.current) refetchRef.current(); });
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        return () => { try { unregister(); } catch (_) { /* ignore */ } };
    }, []); // empty deps - intentional, uses refs internally

    const busDirectionLabel = useMemo(() => {
        if (effectiveTab !== 'BUS' || !stationId) return undefined;
        const match = normalizeStopId(stationId).match(/^([^-]+)-([A-Z])/);
        if (!match) return undefined;
        const [, route, dir] = match;
        const prefix = `${route}-${dir}`;
        const stops = Object.entries(BUS_STOP_NAMES)
            .filter(([k]) => normalizeStopId(k).startsWith(prefix))
            .sort(([a], [b]) => a.localeCompare(b));
        if (!stops.length) return undefined;
        const lastName = stops[stops.length - 1][1];
        return lang === 'tc' ? lastName.tc : lastName.en;
    }, [effectiveTab, stationId, lang]);

    const resolvedStationName = useMemo(() => {
        // First, try to get the bilingual name from the store's selectedStation
        if (selectedStation) {
            if (lang === 'tc' && selectedStation.nameTc) return selectedStation.nameTc;
            if (selectedStation.name) return resolveName(selectedStation.name);
        }
        // Fall back to the prop for bus stops or when no selectedStation
        if (effectiveTab === 'BUS' && stationId) {
            const entry = BUS_STOP_NAMES[stationId];
            if (entry) {
                return lang === 'tc' ? entry.tc : entry.en;
            }
        }
        // Last resort: use the passed-in stationName prop
        return stationName || '';
    }, [selectedStation, effectiveTab, stationId, lang, stationName, resolveName]);

    const destinations = useMemo(() => {
        if (!data) return [];
        let allDests: string[] = [];

        if (effectiveTab === 'MTR' && isMTRData(data)) {
            // Sort by raw station code for stable order across language switches
            const rawCodes = [...new Set([...data.up, ...data.down].map(e => e.destination))].sort();
            allDests = rawCodes.map(code => getStationName(code, lang));
            return allDests; // already in stable order, skip final .sort()
        } else if (effectiveTab === 'LRT' && isLRTData(data)) {
            allDests = [...new Set(data.flatMap(p => p.etas).map(e => e.destination))];
        } else if (effectiveTab === 'BUS' && isBusData(data)) {
            const stopEtas = data.filter(e => normalizeStopId(e.stopId) === normalizeStopId(stationId));
            allDests = [...new Set(stopEtas.map(e => e.destination).filter(Boolean))];
        } else if ((effectiveTab === 'KMB' || effectiveTab === 'CTB') && isKmbData(data)) {
            allDests = [...new Set(data.etas.map(e => e.destination).filter(Boolean))];
        }

        return allDests.sort();
    }, [data, effectiveTab, lang, stationId]);

    // ⚠️ ALL hooks must be above any early returns (Rules of Hooks)

    const t = {
        loading: lang === 'tc' ? '載入中...' : 'Loading...',
        noData: lang === 'tc' ? '暫無數據' : 'No data',
        noTrains: lang === 'tc' ? '暫無班次' : 'No upcoming departures',
        noMatch: lang === 'tc' ? '無符合篩選' : 'No matches',
        towards: lang === 'tc' ? '往 ' : 'To ',
        platform: lang === 'tc' ? '月台' : 'Platform',
        atStop: lang === 'tc' ? '此站' : 'at stop',
        all: lang === 'tc' ? '全部' : 'All',
        to: lang === 'tc' ? '往 ' : 'To ',
        lastUpdate: lang === 'tc' ? '更新: ' : 'Upd: '
    };

    if (isLoading) return <EtaSkeleton title={resolvedStationName} />;
    if (isError) return <div className="glass-card animate-fade-in" style={{ color: 'var(--error-text)', background: 'var(--error-bg)', textAlign: 'center', padding: '2rem' }}>
        <div style={{ marginBottom: '0.5rem', fontWeight: 700 }}>{lang === 'tc' ? '載入資料失敗' : 'Error loading data'}</div>
        <div style={{ fontSize: '0.85rem', color: 'var(--error-text)' }}>{(error as Error).message}</div>
        {typeof error?.cause === 'string' && <div style={{ fontSize: '0.8rem', marginTop: '0.5rem', color: 'var(--text-muted)' }}>{error.cause}</div>}
    </div>;

    const renderContent = () => {
        if (!data) {
            return <div style={{ color: 'var(--text-muted)' }}>{t.noData}</div>;
        }

        if (effectiveTab === 'MTR' && isMTRData(data)) {
            // Show offline/no-service state more gracefully than a red error card
            if (data.offline) {
                // Determine if it's likely before first train or after last train based on HK time
                const now = new Date();
                const hkHour = (now.getUTCHours() + 8) % 24; // HKT = UTC+8
                const isEarlyMorning = hkHour >= 0 && hkHour < 6;
                const isSpecial = data.serviceStatus?.isSpecial && data.message;
                const offlineMessage = isSpecial
                    ? data.message!
                    : isEarlyMorning
                        ? (lang === 'tc' ? '港鐵服務尚未開始。首班車約於上午 06:00 開出。' : 'MTR service has not started yet. First trains depart around 06:00 AM.')
                        : (lang === 'tc' ? '港鐵服務現已結束。明早首班車約於上午 06:00 開出。' : 'MTR service has ended for the day. First trains tomorrow depart around 06:00 AM.');
                const rawAlertUrl = data.serviceStatus?.alertUrl;
                const safeAlertUrl = rawAlertUrl && /^https?:\/\//i.test(rawAlertUrl) ? rawAlertUrl : undefined;
                return (
                    <div className="glass-card animate-fade-in" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                        <div style={{ fontSize: '1.1rem', marginBottom: '0.3rem' }}>
                            {isSpecial ? '🚨' : '🚇'} {isSpecial ? (lang === 'tc' ? '特別安排' : 'Special Arrangements') : (lang === 'tc' ? '服務暫停' : 'Service Not Available')}
                        </div>
                        <div style={{ fontSize: '0.85rem', maxWidth: '280px', margin: '0 auto', lineHeight: '1.5' }}>
                            {offlineMessage}
                        </div>
                        {safeAlertUrl && (
                            <a href={safeAlertUrl} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: '0.75rem', fontSize: '0.82rem', color: '#60a5fa', textDecoration: 'underline' }}>
                                {lang === 'tc' ? '更多資訊' : 'More info'}
                            </a>
                        )}
                    </div>
                );
            }
            const currentColor = effectiveLine ? getLineColor(effectiveLine) : 'var(--mtr-color)';
            const delayBanner = data.delayed ? (
                <div className="line-status-banner delay" style={{ background: 'var(--warning-bg)', border: '1px solid rgba(245,158,11,0.4)', borderRadius: '8px', padding: '0.5rem 0.85rem', marginBottom: '0.5rem', fontSize: '0.82rem', fontWeight: 600, color: 'var(--warning-text)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <span>⚠️</span>
                    <span>{lang === 'tc' ? '服務延誤' : 'Service delay in progress'}</span>
                    {data.message && <span style={{ opacity: 0.85, marginLeft: '0.2rem' }}>— {data.message}</span>}
                </div>
            ) : null;
            const selectedDest = selectedFilterIndex !== null ? destinations[selectedFilterIndex] : null;

            // Translate all ETAs — don't filter yet, so we can keep both blocks in the DOM
            const translateAll = (etas: ETA[]) =>
                etas.map(eta => ({ ...eta, destination: getStationName(eta.destination, lang) }));

            const allUp = translateAll(data.up);
            const allDown = translateAll(data.down);

            const filteredUp = selectedDest ? allUp.filter(e => e.destination === selectedDest) : allUp;
            const filteredDown = selectedDest ? allDown.filter(e => e.destination === selectedDest) : allDown;

            // A section is "shown" when it has data AND passes the filter
            const showUp = allUp.length > 0 && (!selectedDest || filteredUp.length > 0);
            const showDown = allDown.length > 0 && (!selectedDest || filteredDown.length > 0);

            // Titles derived from the full directional set (not the filtered subset)
            const upDests = [...new Set(allUp.map(e => e.destination))];
            const downDests = [...new Set(allDown.map(e => e.destination))];
            const upTitle = upDests.length > 0 ? `${t.towards}${upDests.join(' / ')}` : '';
            const downTitle = downDests.length > 0 ? `${t.towards}${downDests.join(' / ')}` : '';

            const noResults = !showUp && !showDown && selectedDest !== null;
            const noTrainsAtAll = allUp.length === 0 && allDown.length === 0;

            return (
                <div className="animate-fade-in">
                    {delayBanner}
                    {/* Both sections stay in the DOM so CSS max-height transition plays on collapse */}
                    {noTrainsAtAll ? (
                        <div style={{ color: 'var(--text-muted)', marginTop: '0.4rem', textAlign: 'center' }}>{t.noTrains}</div>
                    ) : (
                        <>
                        <div className={`eta-section ${showUp ? 'expanded' : 'collapsed'}`}>
                            <div className="eta-section-inner">
                                <EtaTable title={upTitle} etas={showUp ? filteredUp : allUp} trackColor={currentColor} />
                            </div>
                        </div>
                        <div className={`eta-section ${showDown ? 'expanded' : 'collapsed'}`}>
                            <div className="eta-section-inner">
                                <EtaTable title={downTitle} etas={showDown ? filteredDown : allDown} trackColor={currentColor} />
                            </div>
                        </div>
                        {noResults && <NoMatchCard lang={lang} />}
                        </>
                    )}
                </div>
            );
        }

        if (effectiveTab === 'LRT' && Array.isArray(data)) {
            const totalLrtEtas = (data as LRTResponse).reduce((acc, p) => acc + (p.etas?.length ?? 0), 0);
            if (data.length === 0 || totalLrtEtas === 0) return <div style={{ color: 'var(--text-muted)', marginTop: '0.4rem', textAlign: 'center' }}>{t.noTrains}</div>;
            
            const selectedDest = selectedFilterIndex !== null ? destinations[selectedFilterIndex] : null;

            const filteredData = (data as LRTResponse).map(plat => ({
                ...plat,
                etas: (plat.etas ?? []).filter(e => !selectedDest || e.destination === selectedDest)
            })).filter(plat => plat.etas.length > 0);

            if (filteredData.length === 0) return <NoMatchCard lang={lang} />;

            return (
                <div className="animate-fade-in">
                    {filteredData.map((plat) => (
                        <EtaTable key={`plat-${plat.platform}`} title={`${t.platform} ${plat.platform}`} etas={plat.etas} trackColor="var(--lrt-color)" />
                    ))}
                </div>
            );
        }

        if (effectiveTab === 'BUS' && isBusData(data)) {
            if (data.length === 0) return <div style={{ color: 'var(--text-muted)', marginTop: '0.4rem', textAlign: 'center' }}>{t.noTrains}</div>;

            const stopBusEtas = data.filter((eta) => normalizeStopId(eta.stopId) === normalizeStopId(stationId));
            if (stopBusEtas.length === 0) {
                return <div style={{ color: 'var(--text-muted)', marginTop: '0.4rem', textAlign: 'center' }}>{t.noTrains}</div>;
            }

            const selectedDest = selectedFilterIndex !== null ? destinations[selectedFilterIndex] : null;
            const filteredBusEtas = (selectedDest ? stopBusEtas.filter(e => e.destination === selectedDest) : stopBusEtas).slice(0, 5);

            if (filteredBusEtas.length === 0) return <NoMatchCard lang={lang} />;
            const liveDestinations = [...new Set(filteredBusEtas.map((eta) => eta.destination).filter(Boolean))];
            const routeCode = (extractBusRoute(stationId, line) || '').trim().toUpperCase();
            const meaningfulLiveDestinations = liveDestinations.filter(dest => String(dest).trim().toUpperCase() !== routeCode);
            const liveDestinationLabel = meaningfulLiveDestinations.length > 0 ? meaningfulLiveDestinations.join(' / ') : undefined;
            const effectiveDestination = liveDestinationLabel || busDirectionLabel;
            const tableTitle = effectiveDestination
                ? `${lang === 'tc' ? '往 ' : 'To '}${effectiveDestination}`
                : (resolvedStationName || stationId);
            return <EtaTable title={tableTitle} etas={filteredBusEtas} trackColor="var(--bus-color)" />;
        }

        if (effectiveTab === 'KMB' && isKmbData(data)) {
            if (data.etas.length === 0) {
                return <div style={{ color: 'var(--text-muted)', marginTop: '0.4rem', textAlign: 'center' }}>{t.noTrains}</div>;
            }
            const selectedDest = selectedFilterIndex !== null ? destinations[selectedFilterIndex] : null;
            const filtered = selectedDest
                ? data.etas.filter(e => e.destination === selectedDest)
                : data.etas;
            if (filtered.length === 0) return <NoMatchCard lang={lang} />;

            const isStopWide = !effectiveLine;
            const destLabel = lang === 'tc'
                ? (selectedStation?.destTc || data.destTc || filtered[0]?.destination)
                : (selectedStation?.destEn || data.destEn || filtered[0]?.destination);
            const tableTitle = isStopWide
                ? (lang === 'tc' ? '此站所有九巴 / 龍運路線' : 'All KMB / LWB Routes at Stop')
                : `${effectiveLine}${destLabel ? ` · ${lang === 'tc' ? '往 ' : 'To '}${destLabel}` : ''}`;

            return (
                <EtaTable
                    title={tableTitle}
                    etas={isStopWide ? filtered : filtered.slice(0, 5)}
                    trackColor="var(--kmb-color)"
                />
            );
        }

        if (effectiveTab === 'CTB' && isKmbData(data)) {
            if (data.etas.length === 0) {
                return <div style={{ color: 'var(--text-muted)', marginTop: '0.4rem', textAlign: 'center' }}>{t.noTrains}</div>;
            }
            const selectedDest = selectedFilterIndex !== null ? destinations[selectedFilterIndex] : null;
            const filtered = selectedDest
                ? data.etas.filter(e => e.destination === selectedDest)
                : data.etas;
            if (filtered.length === 0) return <NoMatchCard lang={lang} />;

            const destLabel = lang === 'tc'
                ? (selectedStation?.destTc || data.destTc || filtered[0]?.destination)
                : (selectedStation?.destEn || data.destEn || filtered[0]?.destination);
            const tableTitle = `${effectiveLine ?? ''}${destLabel ? ` · ${lang === 'tc' ? '往 ' : 'To '}${destLabel}` : ''}`;

            return (
                <EtaTable
                    title={tableTitle}
                    etas={filtered.slice(0, 5)}
                    trackColor="var(--ctb-color)"
                />
            );
        }

        if (effectiveTab === 'GMB' && isGmbData(data)) {
            if (!data.enabled && data.message) {
                return (
                    <div className="glass-card animate-fade-in" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                        <div style={{ fontSize: '0.9rem' }}>{data.message}</div>
                    </div>
                );
            }
            if (data.etas.length === 0) {
                return <div style={{ color: 'var(--text-muted)', marginTop: '0.4rem', textAlign: 'center' }}>{t.noTrains}</div>;
            }
            const destLabel = lang === 'tc' ? selectedStation?.destTc : selectedStation?.destEn;
            const tableTitle = `${effectiveLine ?? ''}${destLabel ? ` · ${lang === 'tc' ? '往 ' : 'To '}${destLabel}` : ''}`;

            return (
                <EtaTable
                    title={tableTitle}
                    etas={data.etas.slice(0, 5)}
                    trackColor="var(--gmb-color)"
                />
            );
        }

        if (effectiveTab === 'NLB' && isKmbData(data)) {
            if (data.etas.length === 0) {
                return <div style={{ color: 'var(--text-muted)', marginTop: '0.4rem', textAlign: 'center' }}>{t.noTrains}</div>;
            }
            const destLabel = lang === 'tc' ? selectedStation?.destTc : selectedStation?.destEn;
            const tableTitle = `${effectiveLine ?? ''}${destLabel ? ` · ${lang === 'tc' ? '往 ' : 'To '}${destLabel}` : ''}`;

            return (
                <EtaTable
                    title={tableTitle}
                    etas={data.etas.slice(0, 5)}
                    trackColor="var(--nlb-color)"
                />
            );
        }

        return <div style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '1rem' }}>{lang === 'tc' ? '解析數據中...' : 'Parsing data...'}</div>;
    };

    return (
        <div style={{ marginTop: '0.15rem' }} className="animate-fade-in">
            {/* Interchange line tabs */}
            {interchangeLines && interchangeLines.length > 1 && (
                <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.6rem', overflowX: 'auto', WebkitOverflowScrolling: 'touch', paddingBottom: '0.2rem' }}>
                    {interchangeLines.map(il => {
                        const isActive = activeLine === il.lineCode;
                        const lineLabel = lang === 'tc' ? il.lineNameTc : il.lineNameEn;
                        const activeText = getContrastTextColor(il.lineColor);
                        return (
                            <button
                                key={il.lineCode}
                                type="button"
                                onClick={() => { setActiveLine(il.lineCode); setSelectedFilterIndex(null); }}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '0.38rem',
                                    padding: '0.42rem 0.8rem', borderRadius: '999px',
                                    border: isActive ? `1.5px solid ${il.lineColor}` : '1px solid var(--border-color)',
                                    cursor: 'pointer',
                                    fontSize: '0.8rem', fontWeight: 700, whiteSpace: 'nowrap', transition: 'all 0.15s',
                                    background: isActive ? il.lineColor : 'var(--surface-card)',
                                    color: isActive ? activeText : 'var(--text-color)',
                                    boxShadow: isActive ? `0 2px 8px ${il.lineColor}44` : 'none',
                                }}
                            >
                                <span
                                    aria-hidden="true"
                                    style={{
                                        width: '8px',
                                        height: '8px',
                                        borderRadius: '50%',
                                        background: isActive ? activeText : il.lineColor,
                                        opacity: isActive ? 0.85 : 1,
                                        flexShrink: 0,
                                    }}
                                />
                                <span>{lineLabel}</span>
                            </button>
                        );
                    })}
                </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem', gap: '0.4rem' }}>
                <div
                    className="filter-container"
                    style={{
                        flex: 1,
                        padding: 0,
                        marginBottom: 0,
                        gap: '0.3rem',
                    }}
                >
                    {destinations.length > 1 && (
                        <>
                            <button
                                className={`filter-pill ${selectedFilterIndex === null ? 'active' : ''}`}
                                onClick={() => setSelectedFilterIndex(null)}
                            >
                                {t.all}
                            </button>
                            {destinations.map((dest, index) => (
                                <button
                                    key={`${index}-${dest}`}
                                    className={`filter-pill ${selectedFilterIndex === index ? 'active' : ''}`}
                                    onClick={() => setSelectedFilterIndex(index)}
                                >
                                    {t.to}{dest}
                                </button>
                            ))}
                        </>
                    )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                    {/* refresh button removed here; station-level refresh exists in header */}
                </div>
            </div>

            {(effectiveTab === 'MTR' || effectiveTab === 'LRT') && stationId && (
                <RailFareBar mode={effectiveTab} fromStationId={stationId} line={effectiveLine} lang={lang} />
            )}

            {renderContent()}
        </div>
    );
}
