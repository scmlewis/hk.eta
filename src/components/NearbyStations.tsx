import { MapPin } from 'lucide-react';
import type { NearbyStation, NearbyStationGroups } from '../utils/geolocation';
import { MTR_LINE_NAMES } from '../utils/geolocation';
import { getLineColor } from '../constants/mtrData';
import { useAppStore } from '../store/useAppStore';
import { OPERATOR_ORDER, OPERATORS } from '../constants/operators';
import type { TransportMode } from '../types/eta';
import { LrtRouteBadge, MtrLineBadge, TransitModeIcon } from './icons/TransitIcons';

type Props = {
    stations: NearbyStationGroups;
    filterMode?: 'ALL' | TransportMode;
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
    return line;
}

interface SectionProps {
    mode: TransportMode;
    entries: NearbyStation[];
    isTC: boolean;
    onSelect: (s: NearbyStation) => void;
    isLast: boolean;
}

function ModeSection({ mode, entries, isTC, onSelect, isLast }: SectionProps) {
    if (entries.length === 0) return null;

    const meta = OPERATORS[mode];
    const modeLabel = isTC ? meta.labelTc : meta.labelEn;

    return (
        <div style={{ borderBottom: isLast ? 'none' : '1px solid var(--border-color)' }}>
            {/* Mode sub-header */}
            <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.5rem 0.9rem 0.35rem',
                background: 'var(--drawer-bg)',
                borderBottom: '1px solid var(--border-subtle)',
                color: meta.color,
                fontSize: '0.73rem',
                fontWeight: 800,
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
            }}>
                <TransitModeIcon mode={mode} size={14} color={meta.color} />
                <span>{modeLabel}</span>
            </div>

            {/* Station rows */}
            {entries.map((station, index) => {
                const displayName = isTC ? (station.nameTc || station.name) : station.name;
                const lineLabel = resolveLineLabel(mode, station.line, isTC);
                const isLastRow = index === entries.length - 1;
                const badgeColor = station.line ? getLineColor(station.line) : meta.color;

                return (
                    <button
                        key={`${station.mode}:${station.id}:${index}`}
                        type="button"
                        className="station-row"
                        onClick={() => onSelect(station)}
                        style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '0.62rem 0.9rem',
                            background: 'transparent',
                            border: 'none',
                            borderBottom: isLastRow ? 'none' : '1px solid var(--border-subtle)',
                            cursor: 'pointer',
                            textAlign: 'left',
                            gap: '0.7rem',
                            transition: 'background 0.15s',
                            color: 'var(--text-color)',
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0, flex: 1 }}>
                            {mode === 'MTR' && station.line ? (
                                <MtrLineBadge lineCode={station.line} color={badgeColor} size="sm" />
                            ) : mode === 'LRT' && station.line ? (
                                <LrtRouteBadge routeNo={station.line} color={badgeColor} size="sm" />
                            ) : (
                                <TransitModeIcon mode={mode} size={16} color={meta.color} />
                            )}
                            {/* Name + line info */}
                            <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{
                                    color: 'var(--text-color)',
                                    fontSize: '0.92rem',
                                    fontWeight: 700,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                }}>
                                    {displayName}
                                </div>
                                {lineLabel && (
                                    <div style={{ color: 'var(--text-muted)', fontSize: '0.73rem', marginTop: '0.06rem' }}>
                                        {lineLabel}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Distance badge */}
                        <span style={{
                            flexShrink: 0,
                            fontSize: '0.73rem',
                            fontWeight: 700,
                            color: 'var(--text-muted)',
                            background: 'var(--drawer-bg)',
                            border: '1px solid var(--border-color)',
                            borderRadius: '999px',
                            padding: '0.16rem 0.52rem',
                            whiteSpace: 'nowrap',
                            fontVariantNumeric: 'tabular-nums',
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
    const { language, setSelectedStation } = useAppStore();
    const isTC = language === 'TC';

    const modesToShow = filterMode === 'ALL' ? OPERATOR_ORDER : [filterMode];
    const activeModes = modesToShow.filter(m => (stations[m]?.length ?? 0) > 0);
    if (activeModes.length === 0) return null;

    return (
        <div style={{
            margin: '0 0 0.75rem 0',
            borderRadius: '14px',
            background: 'var(--surface-card)',
            border: '1px solid var(--border-color)',
            overflow: 'hidden',
        }}>
            {/* Header row */}
            <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.6rem 0.9rem 0.5rem',
                borderBottom: '1px solid var(--border-color)',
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
                    isLast={i === activeModes.length - 1}
                />
            ))}
        </div>
    );
}
