import { useCallback, useEffect } from 'react';
import { LocateFixed, Loader2, MapPin, RefreshCw } from 'lucide-react';
import { useAppStore, type NearbyRadiusKm } from '../store/useAppStore';
import { getCurrentPosition, findNearestStations } from '../utils/geolocation';
import { findNearbyBusRoutes, type NearbyBusRouteItem } from '../services/nearbyBusRoutes';
import NearbyStations from './NearbyStations';
import NearbyBusRoutes from './NearbyBusRoutes';
import { TransitModeIcon } from './icons/TransitIcons';

export default function NearbyView() {
    const {
        language,
        nearbyStations,
        nearbyBusRoutes,
        lastNearbyCoords,
        nearbyRadiusKm,
        nearbyModeFilter: modeFilter,
        setNearbyModeFilter: setModeFilter,
        setNearbyRadiusKm,
        isLocating,
        locationError,
        setIsLocating,
        setNearbyStations,
        setNearbyBusRoutes,
        setLastNearbyCoords,
        setLocationError,
    } = useAppStore();
    const isTC = language === 'TC';

    const locate = useCallback(async (overrideRadius?: NearbyRadiusKm) => {
        if (isLocating) return;
        const radius = overrideRadius ?? nearbyRadiusKm;
        setIsLocating(true);
        try {
            const coords = await getCurrentPosition();
            setLastNearbyCoords({ lat: coords.latitude, lng: coords.longitude });
            const [railAndMtrBus, busRoutes] = await Promise.all([
                Promise.resolve(findNearestStations(coords.latitude, coords.longitude, 5, null)),
                findNearbyBusRoutes(coords.latitude, coords.longitude, radius).catch(() => [] as NearbyBusRouteItem[]),
            ]);
            setNearbyStations(railAndMtrBus);
            setNearbyBusRoutes(busRoutes);
        } catch (err) {
            setLocationError(typeof err === 'string' ? err : 'Unable to get location.');
        }
    }, [isLocating, nearbyRadiusKm, setIsLocating, setLastNearbyCoords, setNearbyStations, setNearbyBusRoutes, setLocationError]);

    const handleRadiusChange = useCallback((radius: NearbyRadiusKm) => {
        setNearbyRadiusKm(radius);
        if (lastNearbyCoords) {
            void findNearbyBusRoutes(lastNearbyCoords.lat, lastNearbyCoords.lng, radius)
                .then(setNearbyBusRoutes)
                .catch(() => setNearbyBusRoutes([]));
        }
    }, [lastNearbyCoords, setNearbyRadiusKm, setNearbyBusRoutes]);

    // Auto-locate once when entering Nearby tab if we don't have results or an error yet
    useEffect(() => {
        if (nearbyStations || isLocating || locationError) return;
        const timer = window.setTimeout(() => {
            void locate();
        }, 0);
        return () => window.clearTimeout(timer);
    }, [nearbyStations, isLocating, locationError, locate]);

    const railCount = nearbyStations
        ? (nearbyStations.MTR?.length ?? 0) +
          (nearbyStations.LRT?.length ?? 0) +
          (nearbyStations.BUS?.length ?? 0)
        : 0;
    const totalCount = railCount + nearbyBusRoutes.length;

    const showRail = modeFilter === 'ALL' || modeFilter === 'MTR' || modeFilter === 'LRT';
    const showBus = modeFilter === 'ALL' || modeFilter === 'BUS';

    const visibleCount =
        (modeFilter === 'ALL'
            ? totalCount
            : modeFilter === 'MTR'
                ? (nearbyStations?.MTR?.length ?? 0)
                : modeFilter === 'LRT'
                    ? (nearbyStations?.LRT?.length ?? 0)
                    : nearbyBusRoutes.length);

    return (
        <div className="tab-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {/* Top controls: clean mode filter pills + refresh */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <div className="filter-container" style={{ flex: 1, paddingBottom: 0 }}>
                    {([
                        { id: 'ALL', en: 'All', tc: '全部' },
                        { id: 'MTR', en: 'MTR', tc: '港鐵' },
                        { id: 'LRT', en: 'Light Rail', tc: '輕鐵' },
                        { id: 'BUS', en: 'Bus', tc: '巴士' },
                    ] as const).map((pill) => (
                        <button
                            key={pill.id}
                            type="button"
                            className={`filter-pill ${modeFilter === pill.id ? 'active' : ''}`}
                            onClick={() => setModeFilter(pill.id)}
                        >
                            <TransitModeIcon mode={pill.id === 'BUS' ? 'BUS_ALL' : pill.id} size={15} />
                            <span>{isTC ? pill.tc : pill.en}</span>
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    aria-label={isTC ? '重新定位' : 'Refresh location'}
                    className="refresh-btn"
                    onClick={() => locate()}
                    disabled={isLocating}
                    style={{ width: '38px', height: '38px', flexShrink: 0 }}
                >
                    <RefreshCw size={16} className={isLocating ? 'spin' : ''} />
                </button>
            </div>

            {/* Radius selector pills */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', marginRight: '0.15rem' }}>
                    {isTC ? '範圍:' : 'Radius:'}
                </span>
                {([
                    { value: 0.1, label: '100m' },
                    { value: 0.25, label: '250m' },
                    { value: 0.5, label: '500m' },
                    { value: 1, label: '1km' },
                ] as const).map((r) => {
                    const active = nearbyRadiusKm === r.value;
                    return (
                        <button
                            key={r.value}
                            type="button"
                            onClick={() => handleRadiusChange(r.value)}
                            style={{
                                padding: '0.22rem 0.58rem',
                                borderRadius: '999px',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                border: `1px solid ${active ? 'var(--primary-color)' : 'var(--border-color)'}`,
                                background: active ? 'rgba(59,130,246,0.16)' : 'var(--surface-card)',
                                color: active ? 'var(--primary-color)' : 'var(--text-muted)',
                            }}
                        >
                            {r.label}
                        </button>
                    );
                })}
            </div>

            {locationError && (
                <div
                    role="alert"
                    className="glass-card"
                    style={{
                        padding: '1rem',
                        borderColor: 'rgba(239,68,68,0.3)',
                        background: 'var(--error-bg)',
                        color: 'var(--error-text)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.65rem',
                        alignItems: 'center',
                        textAlign: 'center',
                    }}
                >
                    <span style={{ fontSize: '0.88rem' }}>{locationError}</span>
                    <button
                        type="button"
                        onClick={() => locate()}
                        className="near-me-btn"
                        style={{ padding: '0.45rem 1rem', fontSize: '0.85rem' }}
                    >
                        {isTC ? '重試定位' : 'Try Again'}
                    </button>
                </div>
            )}

            {isLocating && !nearbyStations && (
                <div
                    className="glass-card"
                    style={{
                        padding: '2.5rem 1.5rem',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '0.75rem',
                        color: 'var(--text-muted)',
                    }}
                >
                    <Loader2 size={28} className="spin" style={{ color: '#38bdf8' }} />
                    <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>
                        {isTC ? '正在搜尋附近車站及路線...' : 'Finding nearby stops & routes...'}
                    </span>
                </div>
            )}

            {!isLocating && !nearbyStations && !locationError && (
                <div
                    className="glass-card"
                    style={{
                        padding: '2.5rem 1.5rem',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '0.85rem',
                        textAlign: 'center',
                    }}
                >
                    <LocateFixed size={32} style={{ color: '#38bdf8' }} />
                    <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-muted)', maxWidth: '280px' }}>
                        {isTC
                            ? '於裝置本地計算附近的港鐵、輕鐵及巴士路線，定位資料絕不會上傳。'
                            : 'Find nearby MTR, Light Rail, and Bus routes — calculated locally on your device.'}
                    </p>
                    <button
                        type="button"
                        onClick={() => locate()}
                        className="near-me-btn"
                        style={{ padding: '0.55rem 1.2rem', fontSize: '0.9rem' }}
                    >
                        {isTC ? '尋找附近車站' : 'Locate Nearby Stops'}
                    </button>
                </div>
            )}

            {/* Route-first Live Nearby Bus section */}
            {showBus && nearbyBusRoutes.length > 0 && (
                <NearbyBusRoutes items={nearbyBusRoutes} />
            )}

            {/* MTR / Light Rail nearby stations */}
            {nearbyStations && showRail && (
                <NearbyStations
                    stations={{
                        MTR: modeFilter === 'ALL' || modeFilter === 'MTR' ? nearbyStations.MTR : [],
                        LRT: modeFilter === 'ALL' || modeFilter === 'LRT' ? nearbyStations.LRT : [],
                        BUS: [],
                        KMB: [],
                    }}
                />
            )}

            {nearbyStations && visibleCount === 0 && (
                <div
                    className="glass-card"
                    style={{
                        padding: '2.2rem 1.5rem',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '0.5rem',
                        textAlign: 'center',
                        color: 'var(--text-muted)',
                    }}
                >
                    <MapPin size={26} style={{ opacity: 0.7 }} />
                    <p style={{ margin: 0, fontWeight: 600, color: 'var(--text-color)' }}>
                        {modeFilter === 'LRT'
                            ? (isTC ? '附近沒有輕鐵站' : 'No Light Rail stops nearby')
                            : modeFilter === 'MTR'
                                ? (isTC ? '附近沒有港鐵站' : 'No MTR stations nearby')
                                : modeFilter === 'BUS'
                                    ? (isTC ? `附近 ${nearbyRadiusKm < 1 ? `${Math.round(nearbyRadiusKm * 1000)} 米` : `${nearbyRadiusKm} 公里`}內沒有巴士路線` : `No bus routes within ${nearbyRadiusKm < 1 ? `${Math.round(nearbyRadiusKm * 1000)}m` : `${nearbyRadiusKm}km`}`)
                                    : (isTC ? '附近 3 公里內沒有車站' : 'No stops within 3 km')}
                    </p>
                    <p style={{ margin: 0, fontSize: '0.82rem' }}>
                        {modeFilter === 'BUS' && nearbyRadiusKm < 1
                            ? (isTC ? '可嘗試擴大上方的搜尋範圍，或切換至「全部」。' : 'Try widening the radius above or switching to All.')
                            : (isTC ? '可切換其他交通模式或按重新定位再試。' : 'Try switching transport mode or tapping refresh.')}
                    </p>
                </div>
            )}
        </div>
    );
}
