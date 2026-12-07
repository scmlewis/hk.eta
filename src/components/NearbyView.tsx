import { useState, useCallback, useEffect } from 'react';
import { LocateFixed, Loader2, MapPin, RefreshCw } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { getCurrentPosition, findNearestStations } from '../utils/geolocation';
import { loadKmbStops } from '../services/kmbCatalog';
import { OPERATOR_ORDER, OPERATORS } from '../constants/operators';
import type { TransportMode } from '../types/eta';
import NearbyStations from './NearbyStations';

export default function NearbyView() {
    const {
        language,
        nearbyStations,
        isLocating,
        locationError,
        setIsLocating,
        setNearbyStations,
        setLocationError,
    } = useAppStore();
    const isTC = language === 'TC';
    const [modeFilter, setModeFilter] = useState<'ALL' | TransportMode>('ALL');

    const locate = useCallback(async () => {
        if (isLocating) return;
        setIsLocating(true);
        try {
            const [coords, kmbStops] = await Promise.all([
                getCurrentPosition(),
                loadKmbStops().catch(() => null),
            ]);
            const results = findNearestStations(coords.latitude, coords.longitude, 5, kmbStops);
            setNearbyStations(results);
        } catch (err) {
            setLocationError(typeof err === 'string' ? err : 'Unable to get location.');
        }
    }, [isLocating, setIsLocating, setNearbyStations, setLocationError]);

    // Auto-locate once when entering Nearby tab if we don't have results or an error yet
    useEffect(() => {
        if (!nearbyStations && !isLocating && !locationError) {
            locate();
        }
    }, [nearbyStations, isLocating, locationError, locate]);

    const totalCount = nearbyStations
        ? (nearbyStations.MTR?.length ?? 0) +
          (nearbyStations.LRT?.length ?? 0) +
          (nearbyStations.BUS?.length ?? 0) +
          (nearbyStations.KMB?.length ?? 0)
        : 0;

    return (
        <div className="tab-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {/* Top controls: mode filter pills + refresh */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <div className="filter-container" style={{ flex: 1, paddingBottom: 0 }}>
                    <button
                        type="button"
                        className={`filter-pill ${modeFilter === 'ALL' ? 'active' : ''}`}
                        onClick={() => setModeFilter('ALL')}
                    >
                        {isTC ? '全部' : 'All'}
                    </button>
                    {OPERATOR_ORDER.map((mode) => {
                        const op = OPERATORS[mode];
                        return (
                            <button
                                key={mode}
                                type="button"
                                className={`filter-pill ${modeFilter === mode ? 'active' : ''}`}
                                onClick={() => setModeFilter(mode)}
                            >
                                {isTC ? op.shortTc : op.shortEn}
                            </button>
                        );
                    })}
                </div>
                <button
                    type="button"
                    aria-label={isTC ? '重新定位' : 'Refresh location'}
                    className="refresh-btn"
                    onClick={locate}
                    disabled={isLocating}
                    style={{ width: '38px', height: '38px', flexShrink: 0 }}
                >
                    <RefreshCw size={16} className={isLocating ? 'spin' : ''} />
                </button>
            </div>

            {locationError && (
                <div
                    role="alert"
                    className="glass-card"
                    style={{
                        padding: '1rem',
                        borderColor: 'rgba(239,68,68,0.3)',
                        background: 'rgba(239,68,68,0.1)',
                        color: '#fca5a5',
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
                        onClick={locate}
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
                        {isTC ? '正在搜尋附近車站...' : 'Finding nearby stops...'}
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
                            ? '於裝置本地計算 3 公里內最近的港鐵、輕鐵、港鐵巴士及九巴車站。'
                            : 'Find the closest MTR, Light Rail, MTR Bus, and KMB stops within 3 km — calculated locally on your device.'}
                    </p>
                    <button
                        type="button"
                        onClick={locate}
                        className="near-me-btn"
                        style={{ padding: '0.55rem 1.2rem', fontSize: '0.9rem' }}
                    >
                        {isTC ? '尋找附近車站' : 'Locate Nearby Stops'}
                    </button>
                </div>
            )}

            {nearbyStations && totalCount > 0 && (
                <NearbyStations stations={nearbyStations} filterMode={modeFilter} />
            )}

            {nearbyStations && totalCount === 0 && (
                <div
                    className="glass-card"
                    style={{
                        padding: '2.5rem 1.5rem',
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
                        {isTC ? '附近 3 公里內沒有車站' : 'No stops within 3 km'}
                    </p>
                    <p style={{ margin: 0, fontSize: '0.82rem' }}>
                        {isTC ? '請移動位置後按重新定位再試。' : 'Try moving closer or tapping refresh to check again.'}
                    </p>
                </div>
            )}
        </div>
    );
}
