import { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { useHkoWeather } from '../hooks/useHkoWeather';
import { getBannerSignal } from '../services/hkoWeather';
import WeatherSheet, { getSeverityColors } from './WeatherSheet';

export default function WeatherAlertBanner() {
    const language = useAppStore((s) => s.language);
    const isTC = language === 'TC';
    const { data } = useHkoWeather();
    const [dismissedSig, setDismissedSig] = useState<string | null>(null);
    const [sheetOpen, setSheetOpen] = useState(false);

    if (!data) return null;

    const signal = getBannerSignal(data.warnings);
    if (!signal) return null;

    const signature = `${signal.key}:${signal.code}`;
    if (dismissedSig === signature) return null;

    const colors = getSeverityColors(signal.severity);
    const note = isTC ? signal.transitNoteTc : signal.transitNoteEn;

    return (
        <>
            <div
                role="status"
                aria-live="polite"
                style={{
                    padding: '0.4rem 0.85rem 0',
                }}
            >
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        padding: '0.45rem 0.7rem',
                        borderRadius: '14px',
                        background: colors.bg,
                        border: `1px solid ${colors.border}`,
                    }}
                >
                    <button
                        type="button"
                        onClick={() => setSheetOpen(true)}
                        aria-label={isTC ? `查看 ${signal.name} 詳情` : `View details for ${signal.name}`}
                        style={{
                            flex: 1,
                            minWidth: 0,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.45rem',
                            textAlign: 'left',
                            color: colors.text,
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            padding: 0,
                        }}
                    >
                        <AlertTriangle size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                                style={{
                                    fontSize: '0.78rem',
                                    fontWeight: 800,
                                    lineHeight: 1.25,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                }}
                            >
                                {signal.name}
                            </div>
                            {note && (
                                <div
                                    style={{
                                        fontSize: '0.72rem',
                                        color: 'var(--text-color)',
                                        opacity: 0.88,
                                        lineHeight: 1.3,
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                    }}
                                >
                                    {note}
                                </div>
                            )}
                        </div>
                    </button>

                    <button
                        type="button"
                        aria-label={isTC ? '關閉天氣提示' : 'Dismiss weather alert'}
                        onClick={() => setDismissedSig(signature)}
                        style={{
                            padding: '4px',
                            color: colors.text,
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            flexShrink: 0,
                        }}
                    >
                        <X size={14} aria-hidden="true" />
                    </button>
                </div>
            </div>

            {sheetOpen && (
                <WeatherSheet
                    data={data}
                    isTC={isTC}
                    onClose={() => setSheetOpen(false)}
                />
            )}
        </>
    );
}
