import { useEffect, useCallback } from 'react';
import { X, RefreshCw, MapPin } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import NearbyStations from './NearbyStations';
import { getCurrentPosition, findNearestStations } from '../utils/geolocation';
import { loadKmbStops } from '../services/kmbCatalog';

export default function NearbyStationsSheet() {
    const { isBottomSheetOpen, setIsBottomSheetOpen, nearbyStations, clearNearbyStations, isLocating, setIsLocating, setNearbyStations, locationError, setLocationError } = useAppStore();
    const isTC = useAppStore((state) => state.language === 'TC');

    const handleClose = useCallback(() => {
        setIsBottomSheetOpen(false);
        clearNearbyStations();
    }, [setIsBottomSheetOpen, clearNearbyStations]);

    useEffect(() => {
        if (!isBottomSheetOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') handleClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isBottomSheetOpen, handleClose]);

    if (!isBottomSheetOpen || !nearbyStations) {
        return null;
    }

    const totalCount =
        (nearbyStations.MTR?.length ?? 0) +
        (nearbyStations.LRT?.length ?? 0) +
        (nearbyStations.BUS?.length ?? 0) +
        (nearbyStations.KMB?.length ?? 0);

    const handleRefresh = async () => {
        if (isLocating) return;
        setIsLocating(true);
        try {
            const [coords, kmbStops] = await Promise.all([
                getCurrentPosition(),
                loadKmbStops().catch(() => null),
            ]);
            const results = findNearestStations(coords.latitude, coords.longitude, 3, kmbStops);
            setNearbyStations(results);
        } catch (err) {
            setLocationError(typeof err === 'string' ? err : 'Unable to get location.');
        }
    };

    const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
        if (e.target === e.currentTarget) {
            handleClose();
        }
    };

    return (
        <>
            {/* Backdrop */}
            <div
                onClick={handleBackdropClick}
                style={{
                    position: 'fixed',
                    inset: 0,
                    background: 'rgba(0, 0, 0, 0.4)',
                    backdropFilter: 'blur(4px)',
                    animation: 'fadeIn 0.2s ease',
                    zIndex: 1000,
                }}
            />

            {/* Bottom Sheet */}
            <div
                role="dialog"
                aria-modal="true"
                aria-label={isTC ? '附近車站' : 'Nearby Stations'}
                style={{
                    position: 'fixed',
                    bottom: 0,
                    left: 0,
                    right: 0,
                    background: 'rgba(11, 15, 26, 0.95)',
                    backdropFilter: 'blur(20px)',
                    borderRadius: '20px 20px 0 0',
                    zIndex: 1001,
                    maxHeight: '80vh',
                    display: 'flex',
                    flexDirection: 'column',
                    animation: 'slideUp 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)',
                    borderTop: '1px solid rgba(255, 255, 255, 0.1)',
                }}
            >
                {/* Drag Handle & Header */}
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '1rem',
                        borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                    }}
                >
                    {/* Drag Handle */}
                    <div
                        style={{
                            width: '40px',
                            height: '4px',
                            background: 'rgba(255, 255, 255, 0.2)',
                            borderRadius: '2px',
                            margin: '0 auto',
                        }}
                    />
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <button
                            type="button"
                            aria-label={isTC ? '重新整理' : 'Refresh'}
                            onClick={handleRefresh}
                            disabled={isLocating}
                            style={{
                                background: 'none',
                                border: 'none',
                                cursor: isLocating ? 'default' : 'pointer',
                                color: 'var(--text-muted)',
                                padding: '0.4rem',
                                display: 'flex',
                                alignItems: 'center',
                                borderRadius: '6px',
                                lineHeight: 1,
                                transition: 'color 0.2s',
                                opacity: isLocating ? 0.5 : 1,
                            }}
                            onMouseEnter={(e) => {
                                if (!isLocating) (e.currentTarget as HTMLButtonElement).style.color = 'white';
                            }}
                            onMouseLeave={(e) => {
                                (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-muted)';
                            }}
                        >
                            <RefreshCw size={18} className={isLocating ? 'animate-spin' : ''} />
                        </button>
                        <button
                            type="button"
                            aria-label={isTC ? '關閉' : 'Close'}
                            onClick={handleClose}
                            style={{
                                background: 'none',
                                border: 'none',
                                cursor: 'pointer',
                                color: 'var(--text-muted)',
                                padding: '0.4rem',
                                display: 'flex',
                                alignItems: 'center',
                                borderRadius: '6px',
                                lineHeight: 1,
                                transition: 'color 0.2s',
                            }}
                            onMouseEnter={(e) => {
                                (e.currentTarget as HTMLButtonElement).style.color = 'white';
                            }}
                            onMouseLeave={(e) => {
                                (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-muted)';
                            }}
                        >
                            <X size={20} />
                        </button>
                    </div>
                </div>

                {/* Content */}
                <div
                    style={{
                        overflowY: 'auto',
                        padding: '0 1rem 2rem 1rem',
                        flex: 1,
                    }}
                >
                    {locationError && (
                        <div role="alert" style={{ marginBottom: '0.75rem', padding: '0.6rem 0.85rem', borderRadius: '10px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#fca5a5', fontSize: '0.82rem' }}>
                            {locationError}
                        </div>
                    )}
                    {totalCount > 0 ? (
                        <NearbyStations stations={nearbyStations} />
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', padding: '2rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                            <MapPin size={24} style={{ opacity: 0.7 }} />
                            <p style={{ margin: 0, fontWeight: 600, color: 'var(--text-color)' }}>
                                {isTC ? '附近 3 公里內沒有車站' : 'No stations within 3 km'}
                            </p>
                            <p style={{ margin: 0, fontSize: '0.82rem' }}>
                                {isTC ? '請移動位置後按重新整理再試。' : 'Try moving closer or tapping refresh to check again.'}
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </>
    );
}
