import { Clock, X } from 'lucide-react';
import { useAppStore, type RecentItem } from '../store/useAppStore';
import { formatEnglishTransitName } from '../utils/text';

const MODE_ACCENT: Record<string, string> = {
    MTR: 'var(--mtr-color)',
    LRT: 'var(--lrt-color)',
    BUS: 'var(--bus-color)',
    KMB: 'var(--kmb-color)',
    CTB: 'var(--ctb-color)',
    GMB: 'var(--gmb-color)',
    NLB: 'var(--nlb-color)',
};

export default function RecentStrip() {
    const { language, recentItems, setSelectedStation, setSelectedBusRoute, clearRecentItems } = useAppStore();
    if (!recentItems || recentItems.length === 0) return null;

    const isTC = language === 'TC';

    const handleOpen = (item: RecentItem) => {
        if (item.kind === 'station' && item.station) {
            setSelectedStation(item.station);
        } else if (item.kind === 'busRoute' && item.busRoute) {
            setSelectedBusRoute(item.busRoute);
        }
    };

    return (
        <div
            style={{
                marginBottom: '0.6rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.32rem',
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 0.1rem' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    <Clock size={12} />
                    {isTC ? '最近瀏覽' : 'Recent'}
                </span>
                <button
                    type="button"
                    onClick={clearRecentItems}
                    aria-label={isTC ? '清除最近瀏覽' : 'Clear recent history'}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.2rem',
                        fontSize: '0.7rem',
                        color: 'var(--text-muted)',
                        padding: '0.15rem 0.35rem',
                        borderRadius: '6px',
                    }}
                >
                    <X size={11} />
                    <span>{isTC ? '清除' : 'Clear'}</span>
                </button>
            </div>
            <div
                style={{
                    display: 'flex',
                    gap: '0.4rem',
                    overflowX: 'auto',
                    scrollbarWidth: 'none',
                    paddingBottom: '0.15rem',
                }}
            >
                {recentItems.map((item) => {
                    const accent = MODE_ACCENT[item.mode] ?? 'var(--primary)';
                    const primary = isTC ? item.labelTc : formatEnglishTransitName(item.labelEn);
                    const secondary = isTC
                        ? item.sublabelTc
                        : (item.sublabelEn ? formatEnglishTransitName(item.sublabelEn) : undefined);

                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => handleOpen(item)}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.38rem',
                                padding: '0.36rem 0.65rem',
                                borderRadius: '999px',
                                background: 'var(--card-bg)',
                                border: '1px solid var(--border-color)',
                                color: 'var(--text-color)',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                whiteSpace: 'nowrap',
                                flexShrink: 0,
                                maxWidth: '185px',
                            }}
                        >
                            <span
                                style={{
                                    width: '7px',
                                    height: '7px',
                                    borderRadius: '50%',
                                    background: accent,
                                    flexShrink: 0,
                                }}
                            />
                            <span
                                style={{
                                    fontWeight: 700,
                                    flexShrink: item.kind === 'busRoute' ? 0 : 1,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                }}
                            >
                                {primary}
                            </span>
                            {secondary && item.kind === 'busRoute' && (
                                <span
                                    style={{
                                        fontSize: '0.7rem',
                                        color: 'var(--text-muted)',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                    }}
                                >
                                    → {secondary}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
