import { MapPin, Train, TramFront, Bus } from 'lucide-react';
import type { NearbyStation, NearbyStationGroups } from '../utils/geolocation';
import { MTR_LINE_NAMES } from '../utils/geolocation';
import { useAppStore } from '../store/useAppStore';
import { OPERATOR_ORDER, OPERATORS } from '../constants/operators';
import type { TransportMode } from '../types/eta';

type Props = {
    stations: NearbyStationGroups;
    filterMode?: 'ALL' | TransportMode;
};

const MODE_ICON: Record<TransportMode, React.ReactNode> = {
    MTR: <Train size={14} />,
    LRT: <TramFront size={14} />,
    BUS: <Bus size={14} />,
    KMB: <Bus size={14} />,
    CTB: <Bus size={14} />,
    GMB: <Bus size={14} />,
    NLB: <Bus size={14} />,
};

function formatDistance(km: number): string {
    if (km < 1) return `${Math.round(km * 1000)} m`;
    return `${km.toFixed(1)} km`;
}

/** Resolve a raw line code or route number to a displayable string. */
function resolveLineLabel(mode: TransportMode, line: string | undefined, isTC: boolean): string {
    if (!line) {
        if (mode === 'KMB') return isTC ? '查看此站所有路線' : 'All routes at this stop';
        return '';
    }
    if (mode === 'MTR') {
        const names = MTR_LINE_NAMES[line];
        if (names) return isTC ? names.tc : names.en;
    }
    // LRT, BUS, KMB: `line` is the route number — display as-is
    return line;
}

interface SectionProps {
    mode: TransportMode;
    entries: NearbyStation[];
    isTC: boolean;
    onSelect: (s: NearbyStation) => void;
    isLast: boolean;
    onStationSelected: () => void;
}

function ModeSection({ mode, entries, isTC, onSelect, isLast, onStationSelected }: SectionProps) {
    if (entries.length === 0) return null;

    const meta = OPERATORS[mode];
    const modeLabel = isTC ? meta.labelTc : meta.labelEn;

    return (
        <div style={{ borderBottom: isLast ? 'none' : '1px solid rgba(255,255,255,0.06)' }}>
            {/* Mode sub-header */}
            <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.45rem 0.9rem 0.3rem',
                color: meta.color,
                fontSize: '0.72rem',
                fontWeight: 700,
                letterSpacing: '0.05em',
                textTransform: 'uppercase',
            }}>
                {MODE_ICON[mode]}
                <span>{modeLabel}</span>
            </div>

            {/* Station rows */}
            {entries.map((station, index) => {
                const displayName = isTC ? (station.nameTc || station.name) : station.name;
                const lineLabel = resolveLineLabel(mode, station.line, isTC);
                const isLastRow = index === entries.length - 1;

                return (
                    <button
                        key={`${station.mode}:${station.id}:${index}`}
                        type="button"
                        onClick={() => {
                            onSelect(station);
                            onStationSelected();
                        }}
                        style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '0.55rem 0.9rem 0.55rem 2rem',
                            background: 'none',
                            border: 'none',
                            borderBottom: isLastRow ? 'none' : '1px solid rgba(255,255,255,0.04)',
                            cursor: 'pointer',
                            textAlign: 'left',
                            gap: '0.75rem',
                            transition: 'background 0.15s',
                        }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'none')}
                    >
                        {/* Name + line info */}
                        <div style={{ minWidth: 0 }}>
                            <div style={{
                                color: 'var(--text-primary)',
                                fontSize: '0.91rem',
                                fontWeight: 600,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                            }}>
                                {displayName}
                            </div>
                            {lineLabel && (
                                <div style={{ color: 'var(--text-muted)', fontSize: '0.74rem', marginTop: '0.08rem' }}>
                                    {lineLabel}
                                </div>
                            )}
                        </div>

                        {/* Distance badge */}
                        <span style={{
                            flexShrink: 0,
                            fontSize: '0.74rem',
                            fontWeight: 600,
                            color: 'var(--text-muted)',
                            background: 'rgba(255,255,255,0.06)',
                            borderRadius: '8px',
                            padding: '0.18rem 0.5rem',
                            whiteSpace: 'nowrap',
                        }}>
                            {formatDistance(station.distanceKm)}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}

export default function NearbyStations({ stations, filterMode = 'ALL' }: Props) {
    const { language, setSelectedStation, setIsBottomSheetOpen } = useAppStore();
    const isTC = language === 'TC';

    const modesToShow = filterMode === 'ALL' ? OPERATOR_ORDER : [filterMode];
    const activeModes = modesToShow.filter(m => (stations[m]?.length ?? 0) > 0);
    if (activeModes.length === 0) return null;

    return (
        <div style={{
            margin: '0 0 0.75rem 0',
            borderRadius: '14px',
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(255,255,255,0.08)',
            overflow: 'hidden',
        }}>
            {/* Header row */}
            <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.6rem 0.9rem 0.5rem',
                borderBottom: '1px solid rgba(255,255,255,0.06)',
                color: 'var(--text-muted)',
                fontSize: '0.78rem',
                fontWeight: 600,
                letterSpacing: '0.03em',
                textTransform: 'uppercase',
            }}>
                <MapPin size={13} />
                <span>{isTC ? '附近車站' : 'Nearby Stations'}</span>
            </div>

            {/* One section per mode */}
            {activeModes.map((mode, i) => (
                <ModeSection
                    key={mode}
                    mode={mode}
                    entries={stations[mode] ?? []}
                    isTC={isTC}
                    onSelect={setSelectedStation}
                    onStationSelected={() => setIsBottomSheetOpen(false)}
                    isLast={i === activeModes.length - 1}
                />
            ))}
        </div>
    );
}
