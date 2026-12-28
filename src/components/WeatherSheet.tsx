import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
    AlertTriangle,
    Cloud,
    CloudDrizzle,
    CloudFog,
    CloudLightning,
    CloudRain,
    CloudSun,
    Droplets,
    Moon,
    Snowflake,
    Sun,
    ThermometerSun,
    Wind,
    X,
} from 'lucide-react';
import type { HkoWarningSignal, HkoWeatherData, WeatherIconKind, WeatherSeverity } from '../services/hkoWeather';

export function WeatherConditionIcon({
    kind,
    size = 15,
    color,
}: {
    kind: WeatherIconKind;
    size?: number;
    color?: string;
}) {
    const props = { size, color, 'aria-hidden': true as const, style: { flexShrink: 0 } };
    switch (kind) {
        case 'sun':
            return <Sun {...props} />;
        case 'moon':
            return <Moon {...props} />;
        case 'partly-cloudy':
            return <CloudSun {...props} />;
        case 'rain':
            return <CloudDrizzle {...props} />;
        case 'heavy-rain':
            return <CloudRain {...props} />;
        case 'thunderstorm':
            return <CloudLightning {...props} />;
        case 'wind':
            return <Wind {...props} />;
        case 'fog':
            return <CloudFog {...props} />;
        case 'hot':
            return <ThermometerSun {...props} />;
        case 'cold':
            return <Snowflake {...props} />;
        case 'cloudy':
        default:
            return <Cloud {...props} />;
    }
}

export function getSeverityColors(severity: WeatherSeverity): { bg: string; text: string; border: string } {
    if (severity === 'severe') {
        return {
            bg: 'var(--error-bg)',
            text: 'var(--error-text)',
            border: 'rgba(255, 69, 58, 0.35)',
        };
    }
    if (severity === 'high') {
        return {
            bg: 'var(--warning-bg)',
            text: 'var(--warning-text)',
            border: 'rgba(255, 159, 10, 0.35)',
        };
    }
    return {
        bg: 'var(--highlight-row-bg)',
        text: 'var(--primary-color)',
        border: 'var(--highlight-row-border)',
    };
}

function formatHkoTime(iso: string | null | undefined, isTC: boolean): string | null {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return isTC ? `${hh}:${mm} 更新` : `Updated ${hh}:${mm}`;
}

interface WeatherSheetProps {
    data: HkoWeatherData;
    isTC: boolean;
    onClose: () => void;
}

export default function WeatherSheet({ data, isTC, onClose }: WeatherSheetProps) {
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    const updatedLabel = formatHkoTime(data.updateTime, isTC);

    const content = (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={isTC ? '香港天文台天氣及警告' : 'HKO Weather & Warnings'}
            onClick={onClose}
            className="ios-sheet-backdrop"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="ios-sheet"
            >
                <div className="bottom-sheet-handle" aria-hidden="true" />

                {/* Header */}
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.6rem',
                        padding: '0.6rem 1rem 0.85rem',
                        borderBottom: '1px solid var(--border-subtle)',
                    }}
                >
                    <div style={{ minWidth: 0 }}>
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.35rem',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                color: 'var(--primary-color)',
                                letterSpacing: '0.02em',
                            }}
                        >
                            <WeatherConditionIcon kind={data.iconKind} size={13} />
                            <span>{isTC ? '香港天文台即時天氣' : 'Hong Kong Observatory'}</span>
                        </div>
                        <div
                            style={{
                                fontSize: '1.05rem',
                                fontWeight: 800,
                                color: 'var(--text-color)',
                                letterSpacing: '-0.02em',
                                marginTop: '0.12rem',
                                display: 'flex',
                                alignItems: 'baseline',
                                gap: '0.45rem',
                            }}
                        >
                            {data.temperature !== null && (
                                <span style={{ fontSize: '1.35rem', fontVariantNumeric: 'tabular-nums' }}>
                                    {data.temperature}°C
                                </span>
                            )}
                            {data.stationName && (
                                <span style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                                    {data.stationName}
                                </span>
                            )}
                        </div>
                    </div>

                    <button
                        type="button"
                        aria-label={isTC ? '關閉' : 'Close'}
                        onClick={onClose}
                        className="refresh-btn"
                        style={{ width: '32px', height: '32px', flexShrink: 0 }}
                    >
                        <X size={15} aria-hidden="true" />
                    </button>
                </div>

                {/* Body */}
                <div style={{ overflowY: 'auto', flex: 1, padding: '0.9rem 1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                    {/* Quick stats row */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                        {data.humidity !== null && (
                            <div
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.35rem',
                                    padding: '0.38rem 0.65rem',
                                    borderRadius: '10px',
                                    background: 'var(--drawer-bg)',
                                    border: '1px solid var(--border-subtle)',
                                    fontSize: '0.8rem',
                                    color: 'var(--text-color)',
                                    fontWeight: 600,
                                }}
                            >
                                <Droplets size={13} color="var(--primary-color)" aria-hidden="true" />
                                <span>{isTC ? `相對濕度 ${data.humidity}%` : `Humidity ${data.humidity}%`}</span>
                            </div>
                        )}
                        {data.maxRainfallMm !== null && data.maxRainfallMm > 0 && (
                            <div
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.35rem',
                                    padding: '0.38rem 0.65rem',
                                    borderRadius: '10px',
                                    background: 'var(--drawer-bg)',
                                    border: '1px solid var(--border-subtle)',
                                    fontSize: '0.8rem',
                                    color: 'var(--text-color)',
                                    fontWeight: 600,
                                }}
                            >
                                <CloudRain size={13} color="var(--primary-color)" aria-hidden="true" />
                                <span>
                                    {isTC
                                        ? `最高雨量 ${data.maxRainfallMm} 毫米`
                                        : `Max Rain ${data.maxRainfallMm} mm`}
                                </span>
                            </div>
                        )}
                    </div>

                    {/* Active Warnings */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                        <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                            {isTC ? '生效天氣警告' : 'Active Weather Warnings'}
                        </div>

                        {data.warnings.length === 0 ? (
                            <div
                                style={{
                                    padding: '0.75rem 0.85rem',
                                    borderRadius: '12px',
                                    background: 'var(--drawer-bg)',
                                    border: '1px solid var(--border-subtle)',
                                    fontSize: '0.85rem',
                                    color: 'var(--text-muted)',
                                }}
                            >
                                {isTC ? '現時沒有生效的天氣警告。' : 'No weather warnings currently in force.'}
                            </div>
                        ) : (
                            data.warnings.map((w: HkoWarningSignal) => {
                                const colors = getSeverityColors(w.severity);
                                const transitNote = isTC ? w.transitNoteTc : w.transitNoteEn;
                                return (
                                    <div
                                        key={`${w.key}-${w.code}`}
                                        style={{
                                            padding: '0.75rem 0.85rem',
                                            borderRadius: '12px',
                                            background: colors.bg,
                                            border: `1px solid ${colors.border}`,
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '0.3rem',
                                        }}
                                    >
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                            <AlertTriangle size={15} color={colors.text} aria-hidden="true" style={{ flexShrink: 0 }} />
                                            <span
                                                style={{
                                                    fontSize: '0.7rem',
                                                    fontWeight: 800,
                                                    padding: '0.1rem 0.38rem',
                                                    borderRadius: '5px',
                                                    background: colors.text,
                                                    color: '#09090b',
                                                    flexShrink: 0,
                                                }}
                                            >
                                                {isTC ? w.shortTc : w.shortEn}
                                            </span>
                                            <span style={{ fontSize: '0.88rem', fontWeight: 700, color: colors.text }}>
                                                {w.name}
                                            </span>
                                        </div>
                                        {transitNote && (
                                            <p style={{ fontSize: '0.8rem', color: 'var(--text-color)', lineHeight: 1.45, marginLeft: '1.35rem' }}>
                                                {transitNote}
                                            </p>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {/* HKO warning messages (if any) */}
                    {data.warningMessages.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                            <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                {isTC ? '天文台提示' : 'HKO Notice'}
                            </div>
                            <div
                                style={{
                                    padding: '0.7rem 0.85rem',
                                    borderRadius: '12px',
                                    background: 'var(--drawer-bg)',
                                    border: '1px solid var(--border-subtle)',
                                    fontSize: '0.82rem',
                                    color: 'var(--text-color)',
                                    lineHeight: 1.5,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '0.4rem',
                                }}
                            >
                                {data.warningMessages.map((msg, i) => (
                                    <p key={i}>{msg}</p>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Footer attribution */}
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            fontSize: '0.72rem',
                            color: 'var(--text-muted)',
                            paddingTop: '0.25rem',
                        }}
                    >
                        <span>{isTC ? '資料來源：香港天文台開放數據' : 'Source: Hong Kong Observatory Open Data'}</span>
                        {updatedLabel && <span>{updatedLabel}</span>}
                    </div>
                </div>
            </div>
        </div>
    );

    if (typeof document !== 'undefined' && document.body) {
        return createPortal(content, document.body);
    }
    return content;
}
