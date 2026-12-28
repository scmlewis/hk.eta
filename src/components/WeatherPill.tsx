import { useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { useHkoWeather } from '../hooks/useHkoWeather';
import { getSeverityColors } from '../services/hkoWeather';
import WeatherSheet, { WeatherConditionIcon } from './WeatherSheet';

export default function WeatherPill() {
    const language = useAppStore((s) => s.language);
    const isTC = language === 'TC';
    const { data } = useHkoWeather();
    const [open, setOpen] = useState(false);

    // Fail silently: never show an empty placeholder or error state in the transit header
    if (!data || (data.temperature === null && data.warnings.length === 0)) {
        return null;
    }

    const topWarning = data.warnings[0] ?? null;
    const extraCount = data.warnings.length > 1 ? data.warnings.length - 1 : 0;
    const severityColors = topWarning ? getSeverityColors(topWarning.severity) : null;

    const ariaParts: string[] = [];
    if (data.temperature !== null) {
        ariaParts.push(isTC ? `氣溫 ${data.temperature} 度` : `Temperature ${data.temperature}°C`);
    }
    if (topWarning) {
        ariaParts.push(topWarning.name);
        if (extraCount > 0) {
            ariaParts.push(isTC ? `及另外 ${extraCount} 個警告` : `and ${extraCount} more warnings`);
        }
    }
    const ariaLabel = `${ariaParts.join(' · ')} — ${isTC ? '點擊查看詳情' : 'Tap for details'}`;

    return (
        <>
            <button
                type="button"
                className="ios-pill-btn"
                aria-label={ariaLabel}
                aria-expanded={open}
                onClick={() => setOpen(true)}
                style={{
                    height: '36px',
                    padding: topWarning ? '0 0.5rem 0 0.58rem' : '0 0.62rem',
                    gap: '0.32rem',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums',
                    borderColor: severityColors ? severityColors.border : undefined,
                }}
            >
                <WeatherConditionIcon
                    kind={data.iconKind}
                    size={14}
                    color={severityColors ? severityColors.text : 'var(--text-muted)'}
                />
                {data.temperature !== null && (
                    <span>{data.temperature}°</span>
                )}
                {topWarning && severityColors && (
                    <span
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.15rem',
                            padding: '0.1rem 0.36rem',
                            borderRadius: '999px',
                            background: severityColors.bg,
                            color: severityColors.text,
                            fontSize: '0.68rem',
                            fontWeight: 800,
                            lineHeight: 1.2,
                            whiteSpace: 'nowrap',
                        }}
                    >
                        <span>{isTC ? topWarning.shortTc : topWarning.shortEn}</span>
                        {extraCount > 0 && <span>+{extraCount}</span>}
                    </span>
                )}
            </button>

            {open && (
                <WeatherSheet
                    data={data}
                    isTC={isTC}
                    onClose={() => setOpen(false)}
                />
            )}
        </>
    );
}
