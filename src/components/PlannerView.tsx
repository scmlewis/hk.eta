import { useCallback, useMemo, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import {
    AlertCircle,
    ArrowRight,
    ArrowUpDown,
    ChevronRight,
    Clock,
    Footprints,
    Info,
    Loader2,
    LocateFixed,
    MapPin,
    Navigation,
    RotateCw,
    Search,
    Star,
    Ticket,
    X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { getCurrentPosition } from '../utils/geolocation';
import { QUERY_CONFIG } from '../constants/config';
import { MTR_LINE_COLORS } from '../constants/mtrData';
import { fetchMTR } from '../services/api';
import { loadKmbRoutes, loadKmbRouteStops, loadKmbStops } from '../services/kmbCatalog';
import { fetchKmbEta } from '../services/kmbApi';
import { fetchCtbEta, loadCtbRoutes, loadCtbRouteStops, loadCtbStops } from '../services/ctbApi';
import { fetchMergedJointEta } from '../services/jointBusEta';
import { formatFare, loadBusFares, loadMtrFares } from '../services/fares';
import {
    applyLiveEtaToOption,
    planDirectJourneys,
    sortPlannerOptions,
    type LiveEtaState,
    type PlannerCatalogData,
    type PlannerOption,
    type PlannerSortMode,
} from '../services/plannerCore';
import { selectMtrLegEtas } from '../services/plannerMtr';
import {
    buildPlannerPlaceIndex,
    favoriteToPlannerPlace,
    searchPlannerPlaces,
    type PlannerPlace,
} from '../services/plannerPlaces';
import { PLANNER_CONFIG } from '../services/plannerConfig';
import { MtrLineBadge, TransitModeIcon } from './icons/TransitIcons';
import type { ETA } from '../types/eta';

type PickingField = 'origin' | 'destination' | null;

function formatWalkMeters(meters: number, isTC: boolean): string {
    if (meters < 25) return isTC ? '就近上落' : 'At stop';
    if (meters < 1000) return isTC ? `約 ${meters} 米` : `~${meters}m`;
    return isTC ? `約 ${(meters / 1000).toFixed(1)} 公里` : `~${(meters / 1000).toFixed(1)} km`;
}

function extractEtaMinutes(eta: ETA): number | undefined {
    if (typeof eta.ttiMinutes === 'number' && Number.isFinite(eta.ttiMinutes)) {
        return Math.max(0, Math.round(eta.ttiMinutes));
    }
    const raw = eta.tti?.trim() ?? '';
    if (/depart|arriving|less than|即將/i.test(raw)) return 0;
    const m = raw.match(/(\d+)/);
    if (m) return Math.max(0, parseInt(m[1], 10));
    return undefined;
}

function etasToLiveState(etas: ETA[] | undefined, isLoading: boolean, isError: boolean, offline?: boolean): LiveEtaState {
    if (isLoading) return { status: 'loading' };
    if (isError || offline || !etas) return { status: 'unavailable' };
    if (etas.length === 0) return { status: 'no-departures' };

    const minsList = etas
        .map(extractEtaMinutes)
        .filter((v): v is number => typeof v === 'number');

    if (minsList.length === 0) return { status: 'unavailable' };

    const first = minsList[0];
    const second = minsList[1];
    const nextLabelEn = first <= 0 ? 'Arriving' : first === 1 ? '1 min' : `${first} min`;
    const nextLabelTc = first <= 0 ? '即將抵達' : `${first} 分鐘`;
    return {
        status: 'live',
        nextMinutes: first,
        nextLabelEn,
        nextLabelTc,
        secondMinutes: second,
    };
}

export default function PlannerView() {
    const {
        language,
        plannerOrigin,
        plannerDestination,
        plannerSort,
        setPlannerOrigin,
        setPlannerDestination,
        swapPlannerPlaces,
        setPlannerSort,
        favoriteStations,
        setSelectedBusRoute,
        setSelectedStation,
        setLastNearbyCoords,
    } = useAppStore();

    const isTC = language === 'TC';
    const [pickingField, setPickingField] = useState<PickingField>(null);
    const [pickerQuery, setPickerQuery] = useState('');
    const [locatingField, setLocatingField] = useState<PickingField>(null);
    const [gpsError, setGpsError] = useState<string | null>(null);

    // Load static catalogs & fares on demand (all cached with staleTime: Infinity)
    const { data: catalog, isLoading: loadingCatalog, isError: catalogError } = useQuery<PlannerCatalogData>({
        queryKey: ['planner', 'catalog-bundle'],
        queryFn: async () => {
            const [kmbRoutes, kmbStops, kmbRouteStops, ctbRoutes, ctbStops, ctbRouteStops, busFares, mtrFares] =
                await Promise.all([
                    loadKmbRoutes(),
                    loadKmbStops(),
                    loadKmbRouteStops(),
                    loadCtbRoutes(),
                    loadCtbStops(),
                    loadCtbRouteStops(),
                    loadBusFares().catch(() => null),
                    loadMtrFares().catch(() => null),
                ]);
            return {
                kmbRoutes,
                kmbStops,
                kmbRouteStops,
                ctbRoutes,
                ctbStops,
                ctbRouteStops,
                busFares,
                mtrFares,
            };
        },
        staleTime: Infinity,
    });

    const placeIndex = useMemo(() => {
        if (!catalog) return [];
        return buildPlannerPlaceIndex(catalog.kmbStops, catalog.ctbStops);
    }, [catalog]);

    const favoritePlaces = useMemo(() => {
        const list: PlannerPlace[] = [];
        const seen = new Set<string>();
        for (const fav of favoriteStations) {
            const place = favoriteToPlannerPlace(fav, catalog?.kmbStops, catalog?.ctbStops);
            if (!place || seen.has(place.id)) continue;
            seen.add(place.id);
            list.push(place);
        }
        return list;
    }, [favoriteStations, catalog?.kmbStops, catalog?.ctbStops]);

    const searchMatches = useMemo(() => {
        if (!pickerQuery.trim()) return [];
        return searchPlannerPlaces(placeIndex, pickerQuery, 24);
    }, [placeIndex, pickerQuery]);

    // Quick popular MTR presets when picker query is empty and user has few favorites
    const quickMtrPresets = useMemo(() => {
        const codes = ['CEN', 'ADM', 'TST', 'JOR', 'MOK', 'NTK', 'SWH', 'KAT'];
        return codes
            .map((code) => placeIndex.find((p) => p.mtrCode === code))
            .filter((p): p is PlannerPlace => Boolean(p));
    }, [placeIndex]);

    // Run pure static direct journey planning
    const staticPlan = useMemo(() => {
        if (!plannerOrigin || !plannerDestination || !catalog) return null;
        return planDirectJourneys(plannerOrigin, plannerDestination, catalog, 'fastest');
    }, [plannerOrigin, plannerDestination, catalog]);

    // Pick top bus + MTR candidates to enrich with live ETAs
    const liveTargets = useMemo(() => {
        if (!staticPlan || staticPlan.status !== 'ok') return [];
        const mtrTargets = staticPlan.options.filter((o) => o.kind === 'mtr');
        const busTargets = staticPlan.options
            .filter((o) => o.kind === 'bus')
            .slice(0, PLANNER_CONFIG.MAX_LIVE_ETA_BUS_CANDIDATES);
        return [...mtrTargets, ...busTargets];
    }, [staticPlan]);

    const etaQueries = useQueries({
        queries: liveTargets.map((opt) => ({
            queryKey: [
                'planner-eta',
                opt.id,
                opt.boardStopId ?? '',
                opt.routeCode ?? '',
                opt.bound ?? '',
                opt.serviceType ?? '',
                opt.isJointKmbCtb ? 'joint' : 'single',
                language,
            ],
            queryFn: async (): Promise<{ etas: ETA[]; offline?: boolean }> => {
                if (opt.kind === 'mtr' && opt.mtrLegs && opt.mtrLegs.length > 0) {
                    const firstLeg = opt.mtrLegs[0];
                    const res = await fetchMTR(firstLeg.lineCode, firstLeg.fromCode);
                    if (res.offline) return { etas: [], offline: true };
                    return { etas: selectMtrLegEtas(res.up, res.down, firstLeg) };
                }
                if (opt.kind === 'bus' && opt.routeCode && opt.boardStopId) {
                    if (opt.isJointKmbCtb && (opt.operator === 'KMB' || opt.operator === 'CTB')) {
                        const res = await fetchMergedJointEta({
                            primaryOperator: opt.operator,
                            route: opt.routeCode,
                            bound: opt.bound ?? 'O',
                            serviceType: opt.serviceType ?? '1',
                            stopId: opt.boardStopId,
                            lat: opt.boardLat,
                            lng: opt.boardLng,
                            lang: language,
                        });
                        return { etas: res.etas };
                    }
                    if (opt.operator === 'KMB') {
                        const res = await fetchKmbEta(
                            opt.boardStopId,
                            opt.routeCode,
                            opt.serviceType ?? '1',
                            opt.bound,
                            language
                        );
                        return { etas: res.etas };
                    }
                    if (opt.operator === 'CTB') {
                        const res = await fetchCtbEta(opt.boardStopId, opt.routeCode, opt.bound, language);
                        return { etas: res.etas };
                    }
                }
                return { etas: [] };
            },
            refetchInterval: QUERY_CONFIG.REFETCH_INTERVAL,
            staleTime: QUERY_CONFIG.STALE_TIME,
            retry: 1,
        })),
    });

    const isAnyEtaFetching = etaQueries.some((q) => q.isFetching);

    const handleRefreshEtas = useCallback(() => {
        for (const q of etaQueries) {
            void q.refetch();
        }
    }, [etaQueries]);

    // Merge live ETAs into static options and apply active sort mode
    const rankedOptions = useMemo(() => {
        if (!staticPlan || staticPlan.status !== 'ok') return [];
        const liveById = new Map<string, LiveEtaState>();
        liveTargets.forEach((target, idx) => {
            const q = etaQueries[idx];
            if (!q) return;
            liveById.set(
                target.id,
                etasToLiveState(q.data?.etas, q.isLoading, q.isError, q.data?.offline)
            );
        });

        const enriched = staticPlan.options.map((opt) => {
            if (opt.kind === 'walk') return opt;
            const state = liveById.get(opt.id) ?? { status: 'unavailable' as const };
            return applyLiveEtaToOption(opt, state);
        });

        return sortPlannerOptions(enriched, plannerSort);
    }, [staticPlan, liveTargets, etaQueries, plannerSort]);

    const handleUseCurrentLocation = useCallback(
        async (targetField: 'origin' | 'destination') => {
            setGpsError(null);
            setLocatingField(targetField);
            try {
                const coords = await getCurrentPosition();
                setLastNearbyCoords({ lat: coords.latitude, lng: coords.longitude });
                const gpsPlace: PlannerPlace = {
                    id: `gps:${coords.latitude.toFixed(4)},${coords.longitude.toFixed(4)}`,
                    kind: 'gps',
                    nameEn: 'Current Location',
                    nameTc: '目前位置',
                    subtitleEn: 'On-device GPS',
                    subtitleTc: '裝置本地定位',
                    lat: coords.latitude,
                    lng: coords.longitude,
                };
                if (targetField === 'origin') setPlannerOrigin(gpsPlace);
                else setPlannerDestination(gpsPlace);
                setPickingField(null);
                setPickerQuery('');
            } catch (err) {
                setGpsError(
                    typeof err === 'string'
                        ? err
                        : (isTC ? '無法取得目前位置，請確認已開啟定位權限。' : 'Unable to get current location.')
                );
            } finally {
                setLocatingField(null);
            }
        },
        [isTC, setLastNearbyCoords, setPlannerOrigin, setPlannerDestination]
    );

    const handleSelectPlace = (place: PlannerPlace) => {
        if (pickingField === 'origin') {
            setPlannerOrigin(place);
        } else if (pickingField === 'destination') {
            setPlannerDestination(place);
        }
        setPickingField(null);
        setPickerQuery('');
    };

    const handleOpenOption = (opt: PlannerOption) => {
        if (opt.kind === 'bus' && opt.routeCode && (opt.operator === 'KMB' || opt.operator === 'CTB')) {
            setSelectedBusRoute({
                mode: opt.operator,
                route: opt.routeCode,
                bound: opt.bound,
                serviceType: opt.serviceType,
                origEn: opt.origEn,
                origTc: opt.origTc,
                destEn: opt.directionDestEn,
                destTc: opt.directionDestTc,
                isJointKmbCtb: opt.isJointKmbCtb,
                initialStopId: opt.boardStopId,
            });
            return;
        }
        if (opt.kind === 'mtr' && opt.mtrLegs && opt.mtrLegs.length > 0) {
            const firstLeg = opt.mtrLegs[0];
            setSelectedStation({
                id: firstLeg.fromCode,
                name: firstLeg.fromNameEn,
                nameTc: firstLeg.fromNameTc,
                line: firstLeg.lineCode,
                mode: 'MTR',
            });
        }
    };

    const placeLabel = (place: PlannerPlace | null, placeholder: string) => {
        if (!place) return placeholder;
        return isTC ? place.nameTc : place.nameEn;
    };

    return (
        <div className="tab-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {/* Origin / Destination Input Card */}
            <section
                aria-label={isTC ? '起點及終點' : 'Origin and destination'}
                className="glass-card"
                style={{ padding: '0.7rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.55rem' }}
            >
                {/* Visual vertical origin -> destination connector */}
                <div
                    aria-hidden="true"
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px',
                        padding: '0.2rem 0',
                        flexShrink: 0,
                    }}
                >
                    <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: 'var(--arriving-text)' }} />
                    <span style={{ width: '2px', height: '24px', borderRadius: '2px', background: 'var(--border-color)' }} />
                    <MapPin size={13} color="var(--primary-color)" />
                </div>

                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    {/* Origin Field */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <button
                            type="button"
                            onClick={() => {
                                setPickingField('origin');
                                setPickerQuery('');
                                setGpsError(null);
                            }}
                            aria-label={isTC ? '選擇起點' : 'Choose origin'}
                            style={{
                                flex: 1,
                                minWidth: 0,
                                minHeight: '44px',
                                padding: '0.45rem 0.7rem',
                                borderRadius: '11px',
                                background: 'var(--drawer-bg)',
                                border: `1px solid ${pickingField === 'origin' ? 'var(--primary-color)' : 'var(--border-subtle)'}`,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.4rem',
                                textAlign: 'left',
                                color: plannerOrigin ? 'var(--text-color)' : 'var(--text-muted)',
                            }}
                        >
                            <span style={{ fontSize: '0.88rem', fontWeight: plannerOrigin ? 700 : 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {placeLabel(plannerOrigin, isTC ? '起點（車站、地點或目前位置）' : 'From: station, stop or GPS')}
                            </span>
                        </button>
                        {!plannerOrigin ? (
                            <button
                                type="button"
                                aria-label={isTC ? '使用目前位置作為起點' : 'Use current GPS location as origin'}
                                title={isTC ? '目前位置' : 'Current location'}
                                onClick={() => void handleUseCurrentLocation('origin')}
                                disabled={locatingField === 'origin'}
                                className="refresh-btn"
                                style={{ width: '44px', height: '44px', borderRadius: '11px', flexShrink: 0, color: 'var(--primary-color)' }}
                            >
                                {locatingField === 'origin' ? <Loader2 size={16} className="spin" /> : <LocateFixed size={16} />}
                            </button>
                        ) : (
                            <button
                                type="button"
                                aria-label={isTC ? '清除起點' : 'Clear origin'}
                                onClick={() => setPlannerOrigin(null)}
                                className="refresh-btn"
                                style={{ width: '44px', height: '44px', borderRadius: '11px', flexShrink: 0 }}
                            >
                                <X size={15} />
                            </button>
                        )}
                    </div>

                    {/* Destination Field */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <button
                            type="button"
                            onClick={() => {
                                setPickingField('destination');
                                setPickerQuery('');
                                setGpsError(null);
                            }}
                            aria-label={isTC ? '選擇終點' : 'Choose destination'}
                            style={{
                                flex: 1,
                                minWidth: 0,
                                minHeight: '44px',
                                padding: '0.45rem 0.7rem',
                                borderRadius: '11px',
                                background: 'var(--drawer-bg)',
                                border: `1px solid ${pickingField === 'destination' ? 'var(--primary-color)' : 'var(--border-subtle)'}`,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.4rem',
                                textAlign: 'left',
                                color: plannerDestination ? 'var(--text-color)' : 'var(--text-muted)',
                            }}
                        >
                            <span style={{ fontSize: '0.88rem', fontWeight: plannerDestination ? 700 : 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {placeLabel(plannerDestination, isTC ? '終點（車站或巴士站）' : 'To: station or bus stop')}
                            </span>
                        </button>
                        {plannerDestination ? (
                            <button
                                type="button"
                                aria-label={isTC ? '清除終點' : 'Clear destination'}
                                onClick={() => setPlannerDestination(null)}
                                className="refresh-btn"
                                style={{ width: '44px', height: '44px', borderRadius: '11px', flexShrink: 0 }}
                            >
                                <X size={15} />
                            </button>
                        ) : (
                            <button
                                type="button"
                                aria-label={isTC ? '對調起點與終點' : 'Swap origin and destination'}
                                title={isTC ? '對調起點與終點' : 'Swap'}
                                onClick={swapPlannerPlaces}
                                disabled={!plannerOrigin && !plannerDestination}
                                className="refresh-btn"
                                style={{ width: '44px', height: '44px', borderRadius: '11px', flexShrink: 0, opacity: !plannerOrigin && !plannerDestination ? 0.45 : 1 }}
                            >
                                <ArrowUpDown size={16} />
                            </button>
                        )}
                    </div>
                </div>

                {/* Dedicated Swap button when both endpoints are set */}
                {plannerOrigin && plannerDestination && (
                    <button
                        type="button"
                        aria-label={isTC ? '對調起點與終點' : 'Swap origin and destination'}
                        title={isTC ? '對調起點與終點' : 'Swap'}
                        onClick={swapPlannerPlaces}
                        className="refresh-btn"
                        style={{ width: '44px', height: '44px', borderRadius: '12px', flexShrink: 0, color: 'var(--text-color)' }}
                    >
                        <ArrowUpDown size={16} />
                    </button>
                )}
            </section>

            {/* Honest Coverage Label + GPS error if any */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', padding: '0 0.15rem' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.32rem', fontSize: '0.73rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                    <Info size={13} style={{ flexShrink: 0 }} />
                    <span>{isTC ? '九巴 · 城巴 · 港鐵直達行程（含步行估算）' : 'KMB · Citybus · MTR direct journeys'}</span>
                </span>
                {staticPlan?.status === 'ok' && (
                    <button
                        type="button"
                        onClick={handleRefreshEtas}
                        aria-label={isTC ? '重新整理實時班次' : 'Refresh live arrival times'}
                        className="refresh-btn"
                        style={{ width: '44px', height: '44px', borderRadius: '11px', flexShrink: 0 }}
                    >
                        <RotateCw size={15} className={isAnyEtaFetching ? 'spin' : ''} />
                    </button>
                )}
            </div>

            {gpsError && (
                <div
                    role="alert"
                    className="glass-card"
                    style={{
                        padding: '0.65rem 0.85rem',
                        background: 'var(--error-bg)',
                        borderColor: 'rgba(239,68,68,0.3)',
                        color: 'var(--error-text)',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                    }}
                >
                    {gpsError}
                </div>
            )}

            {/* Inline Place Picker Panel when choosing Origin or Destination */}
            {pickingField && (
                <section
                    aria-label={pickingField === 'origin' ? (isTC ? '搜尋起點' : 'Search origin') : (isTC ? '搜尋終點' : 'Search destination')}
                    className="glass-card"
                    style={{ padding: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                        <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-color)' }}>
                            {pickingField === 'origin'
                                ? (isTC ? '選擇起點' : 'Select Origin')
                                : (isTC ? '選擇終點' : 'Select Destination')}
                        </span>
                        <button
                            type="button"
                            onClick={() => {
                                setPickingField(null);
                                setPickerQuery('');
                            }}
                            aria-label={isTC ? '關閉搜尋' : 'Close picker'}
                            style={{ minWidth: '44px', minHeight: '44px', display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', color: 'var(--text-muted)', fontSize: '0.82rem', fontWeight: 600 }}
                        >
                            {isTC ? '取消' : 'Cancel'}
                        </button>
                    </div>

                    <div style={{ position: 'relative' }}>
                        <Search size={15} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                        <input
                            type="text"
                            autoFocus
                            className="ios-search-input"
                            aria-label={isTC ? '搜尋港鐵站或巴士站' : 'Search MTR station or bus stop'}
                            placeholder={isTC ? '輸入車站或地點（如：牛頭角、啟德體育園、天星碼頭）' : 'Station or stop (e.g. Ngau Tau Kok, Kai Tak Arena, Star Ferry)'}
                            value={pickerQuery}
                            onChange={(e) => setPickerQuery(e.target.value)}
                            style={{ padding: '0.6rem 2.2rem 0.6rem 2.25rem', minHeight: '44px' }}
                        />
                        {pickerQuery && (
                            <button
                                type="button"
                                aria-label={isTC ? '清除搜尋文字' : 'Clear search query'}
                                onClick={() => setPickerQuery('')}
                                style={{ position: 'absolute', right: '0px', top: '50%', transform: 'translateY(-50%)', width: '44px', height: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}
                            >
                                <X size={15} />
                            </button>
                        )}
                    </div>

                    {/* 1-tap GPS Current Location */}
                    <button
                        type="button"
                        onClick={() => void handleUseCurrentLocation(pickingField)}
                        disabled={locatingField === pickingField}
                        className="station-row"
                        style={{
                            minHeight: '46px',
                            padding: '0.55rem 0.7rem',
                            borderRadius: '11px',
                            background: 'var(--drawer-bg)',
                            border: '1px solid var(--border-subtle)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.6rem',
                            textAlign: 'left',
                            color: 'var(--primary-color)',
                            fontWeight: 700,
                            fontSize: '0.86rem',
                        }}
                    >
                        {locatingField === pickingField ? <Loader2 size={16} className="spin" /> : <LocateFixed size={16} />}
                        <span>{isTC ? '使用目前 GPS 位置（本地計算）' : 'Use Current Location (on-device GPS)'}</span>
                    </button>

                    {loadingCatalog && (
                        <div style={{ padding: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                            <Loader2 size={16} className="spin" />
                            <span>{isTC ? '載入香港車站資料中...' : 'Loading Hong Kong stop catalog...'}</span>
                        </div>
                    )}

                    {/* Live Search Results */}
                    {!loadingCatalog && pickerQuery.trim() && (
                        <div style={{ display: 'flex', flexDirection: 'column', maxHeight: '300px', overflowY: 'auto' }}>
                            {searchMatches.length === 0 ? (
                                <div style={{ padding: '1rem 0.5rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                                    {isTC ? '找不到相符的港鐵站或巴士站。' : 'No matching MTR stations or KMB/Citybus stops.'}
                                </div>
                            ) : (
                                searchMatches.map((place) => (
                                    <button
                                        key={place.id}
                                        type="button"
                                        className="station-row"
                                        onClick={() => handleSelectPlace(place)}
                                        style={{
                                            minHeight: '46px',
                                            padding: '0.55rem 0.4rem',
                                            borderBottom: '1px solid var(--border-subtle)',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.65rem',
                                            textAlign: 'left',
                                            color: 'var(--text-color)',
                                        }}
                                    >
                                        <TransitModeIcon
                                            mode={place.operator ?? 'BUS_ALL'}
                                            size={16}
                                            color={
                                                place.operator === 'MTR'
                                                    ? 'var(--mtr-color)'
                                                    : place.operator === 'CTB'
                                                        ? 'var(--ctb-color)'
                                                        : 'var(--kmb-color)'
                                            }
                                        />
                                        <div style={{ minWidth: 0, flex: 1 }}>
                                            <div style={{ fontSize: '0.9rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {isTC ? place.nameTc : place.nameEn}
                                            </div>
                                            {(place.subtitleEn || place.subtitleTc) && (
                                                <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                                                    {isTC ? place.subtitleTc : place.subtitleEn}
                                                </div>
                                            )}
                                        </div>
                                    </button>
                                ))
                            )}
                        </div>
                    )}

                    {/* Favorites & Quick Stations when search input is empty */}
                    {!loadingCatalog && !pickerQuery.trim() && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            {favoritePlaces.length > 0 && (
                                <div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>
                                        <Star size={12} color="#f59e0b" />
                                        <span>{isTC ? '已收藏車站' : 'Favorites'}</span>
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                                        {favoritePlaces.slice(0, 6).map((fav) => (
                                            <button
                                                key={fav.id}
                                                type="button"
                                                className="station-row"
                                                onClick={() => handleSelectPlace(fav)}
                                                style={{
                                                    minHeight: '44px',
                                                    padding: '0.5rem 0.35rem',
                                                    borderBottom: '1px solid var(--border-subtle)',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '0.6rem',
                                                    textAlign: 'left',
                                                    color: 'var(--text-color)',
                                                }}
                                            >
                                                <Star size={14} color="#f59e0b" fill="#f59e0b" style={{ flexShrink: 0 }} />
                                                <div style={{ minWidth: 0, flex: 1 }}>
                                                    <div style={{ fontSize: '0.88rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                        {isTC ? fav.nameTc : fav.nameEn}
                                                    </div>
                                                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                                        {isTC ? fav.subtitleTc : fav.subtitleEn}
                                                    </div>
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {quickMtrPresets.length > 0 && (
                                <div>
                                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '0.35rem' }}>
                                        {isTC ? '常用港鐵站' : 'Quick MTR Stations'}
                                    </div>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.38rem' }}>
                                        {quickMtrPresets.map((st) => (
                                            <button
                                                key={st.id}
                                                type="button"
                                                className="filter-pill"
                                                style={{ minHeight: '44px', padding: '0.4rem 0.72rem', fontSize: '0.8rem' }}
                                                onClick={() => handleSelectPlace(st)}
                                            >
                                                <TransitModeIcon mode="MTR" size={13} color="var(--mtr-color)" />
                                                <span>{isTC ? st.nameTc : st.nameEn.replace(/ Station$/, '')}</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </section>
            )}

            {/* Sort Toggle (visible in first viewport when both endpoints are set) */}
            {!pickingField && staticPlan?.status === 'ok' && (
                <div
                    role="tablist"
                    aria-label={isTC ? '排序方式' : 'Sort journey options'}
                    style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, 1fr)',
                        gap: '0.38rem',
                    }}
                >
                    {(
                        [
                            { id: 'fastest', en: 'Fastest', tc: '最快' },
                            { id: 'cheapest', en: 'Cheapest', tc: '最平' },
                            { id: 'least-walking', en: 'Least walk', tc: '最少步行' },
                        ] as const
                    ).map((item) => {
                        const active = plannerSort === item.id;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                className={`filter-pill ${active ? 'active' : ''}`}
                                onClick={() => setPlannerSort(item.id as PlannerSortMode)}
                                style={{
                                    minHeight: '44px',
                                    justifyContent: 'center',
                                    padding: '0.45rem 0.5rem',
                                    fontSize: '0.82rem',
                                }}
                            >
                                {isTC ? item.tc : item.en}
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Catalog Loading / Error */}
            {!pickingField && catalogError && (
                <div className="glass-card" style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--error-text)' }}>
                    {isTC ? '載入路線資料庫失敗，請稍後重試。' : 'Failed to load route catalog. Please try again.'}
                </div>
            )}

            {/* Initial Guidance State before Origin & Destination are both chosen */}
            {!pickingField && (!plannerOrigin || !plannerDestination) && (
                <div
                    className="glass-card"
                    style={{
                        padding: '1.6rem 1.25rem',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        textAlign: 'center',
                        gap: '0.75rem',
                    }}
                >
                    <div
                        style={{
                            width: '50px',
                            height: '50px',
                            borderRadius: '14px',
                            background: 'rgba(48, 209, 88, 0.14)',
                            color: 'var(--arriving-text)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        <Navigation size={24} />
                    </div>
                    <h2 style={{ margin: 0, fontSize: '1.04rem', fontWeight: 800, color: 'var(--text-color)' }}>
                        {isTC ? '點對點直達行程規劃' : 'Direct Point-to-Point Planner'}
                    </h2>
                    <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)', maxWidth: '300px', lineHeight: 1.5 }}>
                        {isTC
                            ? '選擇起點與終點，比較九巴、城巴直達巴士、港鐵及步行時間範圍、實時班次與成人八達通車費。'
                            : 'Choose an origin and destination to compare direct KMB & Citybus routes, MTR, and walking — with live ETAs and Adult Octopus fares.'}
                    </p>
                    <p style={{ margin: 0, fontSize: '0.73rem', color: 'var(--text-muted)', opacity: 0.85 }}>
                        {isTC
                            ? '完全於裝置本地計算，不設伺服器、不上傳定位。'
                            : '100% on-device. Zero backend, GPS never leaves your phone.'}
                    </p>
                </div>
            )}

            {/* Same-place honest empty state */}
            {!pickingField && staticPlan?.status === 'same-place' && (
                <div
                    role="status"
                    className="glass-card"
                    style={{
                        padding: '1.75rem 1.25rem',
                        textAlign: 'center',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '0.55rem',
                    }}
                >
                    <AlertCircle size={26} color="var(--warning-text)" />
                    <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: 'var(--text-color)' }}>
                        {isTC ? '起點與終點位置相同' : 'Origin and destination are the same'}
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)', maxWidth: '280px' }}>
                        {isTC
                            ? '你已經在目的地附近（50 米內）。請選擇另一個終點以規劃行程。'
                            : 'These points are within 50m of each other. Pick a different destination to plan a trip.'}
                    </p>
                </div>
            )}

            {/* No stops / No direct options honest empty state */}
            {!pickingField && staticPlan?.status === 'no-options' && (
                <div
                    role="status"
                    className="glass-card"
                    style={{
                        padding: '1.75rem 1.25rem',
                        textAlign: 'center',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '0.55rem',
                    }}
                >
                    <MapPin size={26} color="var(--text-muted)" />
                    <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: 'var(--text-color)' }}>
                        {!staticPlan.hasNearbyOriginStops || !staticPlan.hasNearbyDestStops
                            ? (isTC ? '範圍內未找到支援的車站' : 'No supported stops within walking radius')
                            : (isTC ? '未找到直達路線' : 'No direct route found')}
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)', maxWidth: '300px', lineHeight: 1.5 }}>
                        {!staticPlan.hasNearbyOriginStops || !staticPlan.hasNearbyDestStops
                            ? (isTC
                                ? '起點或終點 1 公里內沒有九巴、城巴或港鐵車站。第一階段暫未涵蓋專線小巴、嶼巴、渡輪或電車。'
                                : 'No KMB, Citybus, or MTR stops were found within 1 km of your origin or destination. Phase 1 does not yet cover minibus, NLB, ferry, or tram.')
                            : (isTC
                                ? '第一階段僅支援九巴、城巴直達路線及港鐵行程，暫未支援巴士轉乘。'
                                : 'Phase 1 covers direct KMB & Citybus routes and MTR only — bus-to-bus transfers are not included yet.')}
                    </p>
                </div>
            )}

            {/* Ranked Journey Option Cards */}
            {!pickingField && staticPlan?.status === 'ok' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                    {rankedOptions.map((opt) => (
                        <PlannerOptionCard
                            key={opt.id}
                            option={opt}
                            isTC={isTC}
                            onOpen={() => handleOpenOption(opt)}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}

function PlannerOptionCard({
    option,
    isTC,
    onOpen,
}: {
    option: PlannerOption;
    isTC: boolean;
    onOpen: () => void;
}) {
    const isWalk = option.kind === 'walk';
    const isMtr = option.kind === 'mtr';
    const isInteractive = !isWalk;

    const fareText = isWalk
        ? (isTC ? '免費' : 'Free')
        : (option.fareHkd !== undefined ? formatFare(option.fareHkd) : '—');

    const timeRangeText = isTC
        ? `${option.totalMinLow}–${option.totalMinHigh} 分鐘`
        : `${option.totalMinLow}–${option.totalMinHigh} min`;

    const busColor =
        option.operator === 'CTB'
            ? 'var(--ctb-color)'
            : 'var(--kmb-color)';
    const busTextColor =
        option.operator === 'CTB'
            ? 'var(--badge-ctb-text)'
            : 'var(--badge-kmb-text)';

    const renderLiveEtaChip = () => {
        if (isWalk) return null;
        const eta = option.liveEta;
        if (eta.status === 'loading') {
            return (
                <span className="shimmer" style={{ width: '82px', height: '20px', display: 'inline-block', borderRadius: '6px' }} />
            );
        }
        if (eta.status === 'live') {
            const urgent = eta.nextMinutes <= 3;
            return (
                <span
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        padding: '0.16rem 0.48rem',
                        borderRadius: '7px',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        fontVariantNumeric: 'tabular-nums',
                        background: urgent ? 'var(--arriving-bg)' : 'var(--highlight-row-bg)',
                        color: urgent ? 'var(--arriving-text)' : 'var(--primary-color)',
                    }}
                >
                    <Clock size={12} />
                    <span>
                        {isTC ? `下班 ${eta.nextLabelTc}` : `Next ${eta.nextLabelEn}`}
                        {eta.secondMinutes !== undefined
                            ? (eta.secondMinutes <= 0
                                ? (isTC ? ' · <1分' : ' · <1m')
                                : (isTC ? ` · ${eta.secondMinutes}分` : ` · ${eta.secondMinutes}m`))
                            : ''}
                    </span>
                </span>
            );
        }
        if (eta.status === 'no-departures') {
            return (
                <span
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.28rem',
                        padding: '0.16rem 0.48rem',
                        borderRadius: '7px',
                        fontSize: '0.73rem',
                        fontWeight: 600,
                        background: 'var(--drawer-bg)',
                        color: 'var(--text-muted)',
                        border: '1px solid var(--border-subtle)',
                    }}
                >
                    {isTC ? '暫無即將開出班次' : 'No upcoming departures'}
                </span>
            );
        }
        return (
            <span
                style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.28rem',
                    padding: '0.16rem 0.48rem',
                    borderRadius: '7px',
                    fontSize: '0.73rem',
                    fontWeight: 600,
                    background: 'var(--warning-bg)',
                    color: 'var(--warning-text)',
                }}
            >
                {isTC ? '實時班次暫未能提供（估算）' : 'Live ETA unavailable (estimate)'}
            </span>
        );
    };

    const inner = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.52rem', width: '100%' }}>
            {/* Top row: Mode / Route badge + Direction | Total Time Range + Fare */}
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.6rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: 1, flexWrap: 'wrap' }}>
                    {isWalk ? (
                        <span
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.35rem',
                                padding: '0.22rem 0.58rem',
                                borderRadius: '8px',
                                background: 'var(--arriving-bg)',
                                color: 'var(--arriving-text)',
                                fontWeight: 800,
                                fontSize: '0.84rem',
                            }}
                        >
                            <Footprints size={15} />
                            <span>{isTC ? '直接步行' : 'Walk directly'}</span>
                        </span>
                    ) : isMtr && option.mtrLegs ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.18rem', minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
                                {option.mtrLegs.map((leg, i) => (
                                    <span key={`${leg.lineCode}-${i}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.26rem' }}>
                                        {i > 0 && <ArrowRight size={12} color="var(--text-muted)" />}
                                        <MtrLineBadge lineCode={leg.lineCode} color={MTR_LINE_COLORS[leg.lineCode] || leg.lineColor} size="sm" />
                                    </span>
                                ))}
                            </div>
                            <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                                {isTC
                                    ? `頭程往 ${option.directionDestTc}`
                                    : `Board towards ${option.directionDestEn}`}
                                {option.interchangeCodes && option.interchangeCodes.length > 0 && (
                                    <>
                                        {' · '}
                                        {isTC
                                            ? `於 ${option.mtrLegs.slice(0, -1).map((l) => l.toNameTc).join('、')} 轉車`
                                            : `Change at ${option.mtrLegs.slice(0, -1).map((l) => l.toNameEn).join(', ')}`}
                                    </>
                                )}
                            </span>
                        </div>
                    ) : (
                        <>
                            <span
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.28rem',
                                    minWidth: '56px',
                                    justifyContent: 'center',
                                    padding: '0.2rem 0.5rem',
                                    borderRadius: '8px',
                                    background: option.operator === 'CTB' ? 'rgba(234, 179, 8, 0.16)' : 'rgba(239, 68, 68, 0.14)',
                                    border: `1.5px solid ${busColor}`,
                                    color: busTextColor,
                                    fontWeight: 800,
                                    fontSize: '0.92rem',
                                    fontVariantNumeric: 'tabular-nums',
                                    flexShrink: 0,
                                }}
                            >
                                <TransitModeIcon mode={option.operator === 'CTB' ? 'CTB' : 'KMB'} size={13} color={busColor} />
                                <span>{option.routeCode}</span>
                            </span>
                            <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-color)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {isTC ? `往 ${option.directionDestTc}` : `To ${option.directionDestEn}`}
                                </div>
                                <div style={{ fontSize: '0.72rem', fontWeight: 600, color: option.isJointKmbCtb ? 'var(--badge-ctb-text)' : 'var(--text-muted)' }}>
                                    {option.isJointKmbCtb
                                        ? (isTC ? '九巴 · 城巴聯營' : 'KMB · CTB Joint')
                                        : option.operator === 'CTB'
                                            ? (isTC ? '城巴' : 'Citybus')
                                            : (isTC ? '九巴 / 龍運' : 'KMB / LWB')}
                                    {option.isSpecialVariant && (isTC ? ' · 特別班次' : ' · Special')}
                                </div>
                            </div>
                        </>
                    )}
                </div>

                {/* Right: Honest Total Time Range + Adult Octopus Fare */}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.16rem', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                    <span style={{ fontSize: '0.96rem', fontWeight: 800, color: 'var(--text-color)', whiteSpace: 'nowrap' }}>
                        {timeRangeText}
                    </span>
                    <span
                        title={isTC ? '成人八達通車費' : 'Adult Octopus fare'}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.22rem',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            color: isWalk ? 'var(--arriving-text)' : 'var(--text-muted)',
                        }}
                    >
                        {!isWalk && <Ticket size={11} />}
                        <span>{fareText}</span>
                    </span>
                </div>
            </div>

            {/* Row 2: Live ETA chip + exact boarding stop name for cross-checking */}
            {!isWalk ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.32rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.45rem', flexWrap: 'wrap' }}>
                        {renderLiveEtaChip()}
                        <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                            {isTC ? `搭 ${option.stopsCount} 個站` : `${option.stopsCount} ${option.stopsCount === 1 ? 'stop' : 'stops'}`}
                            {isMtr && option.interchangeCodes && option.interchangeCodes.length > 0 && (
                                <>
                                    {' · '}
                                    {isTC
                                        ? `${option.interchangeCodes.length} 次轉乘`
                                        : `${option.interchangeCodes.length} ${option.interchangeCodes.length === 1 ? 'change' : 'changes'}`}
                                </>
                            )}
                        </span>
                    </div>

                    <div style={{ fontSize: '0.78rem', color: 'var(--text-color)', lineHeight: 1.38 }}>
                        <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                            {isTC ? '上車：' : 'Board: '}
                        </span>
                        <span style={{ fontWeight: 700 }}>
                            {isTC ? option.boardStopNameTc : option.boardStopNameEn}
                        </span>
                        {option.alightStopNameEn && (
                            <>
                                <span style={{ color: 'var(--text-muted)', margin: '0 0.3rem' }}>→</span>
                                <span style={{ color: 'var(--text-muted)' }}>
                                    {isTC ? option.alightStopNameTc : option.alightStopNameEn}
                                </span>
                            </>
                        )}
                    </div>
                </div>
            ) : (
                <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                    {formatWalkMeters(option.walkToBoard.estimatedMeters, isTC)}
                    {' · '}
                    {isTC ? '按直線距離估算步行時間（僅供參考）' : 'Estimated walk time from straight-line distance'}
                </div>
            )}

            {/* Row 3: Compact walking + riding leg timeline */}
            {!isWalk && (
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        paddingTop: '0.4rem',
                        borderTop: '1px solid var(--border-subtle)',
                        fontSize: '0.72rem',
                        color: 'var(--text-muted)',
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap', flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                            <Footprints size={11} />
                            {option.walkToBoard.displayMinutes > 0
                                ? (isTC
                                    ? `步約 ${option.walkToBoard.displayMinutes} 分 (${formatWalkMeters(option.walkToBoard.estimatedMeters, true)})`
                                    : `Walk ~${option.walkToBoard.displayMinutes}m (${formatWalkMeters(option.walkToBoard.estimatedMeters, false)} est.)`)
                                : (isTC ? '就在起點旁' : 'At origin')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                            {isTC
                                ? `車程約 ${option.rideMinLow}–${option.rideMinHigh} 分`
                                : `Ride ${option.rideMinLow}–${option.rideMinHigh}m`}
                        </span>
                        {option.walkFromAlight && (
                            <>
                                <span aria-hidden="true">·</span>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                                    <Footprints size={11} />
                                    {option.walkFromAlight.displayMinutes > 0
                                        ? (isTC
                                            ? `步約 ${option.walkFromAlight.displayMinutes} 分 (${formatWalkMeters(option.walkFromAlight.estimatedMeters, true)})`
                                            : `Walk ~${option.walkFromAlight.displayMinutes}m (${formatWalkMeters(option.walkFromAlight.estimatedMeters, false)} est.)`)
                                        : (isTC ? '直達終點' : 'At dest')}
                                </span>
                            </>
                        )}
                    </div>
                    {isInteractive && <ChevronRight size={15} color="var(--text-muted)" style={{ flexShrink: 0 }} />}
                </div>
            )}
        </div>
    );

    if (isInteractive) {
        return (
            <button
                type="button"
                className="glass-card station-row"
                onClick={onOpen}
                style={{
                    width: '100%',
                    padding: '0.82rem 0.9rem',
                    textAlign: 'left',
                    color: 'var(--text-color)',
                    display: 'block',
                }}
            >
                {inner}
            </button>
        );
    }

    return (
        <div
            className="glass-card"
            style={{
                width: '100%',
                padding: '0.82rem 0.9rem',
                color: 'var(--text-color)',
            }}
        >
            {inner}
        </div>
    );
}
