import type { ETA } from '../types/eta';
import { getLineColor } from '../constants/mtrData';
import { useAppStore } from '../store/useAppStore';
import { LrtRouteBadge, PlatformBadge, TrainCarDiagram } from './icons/TransitIcons';

interface EtaTableProps {
    title: string;
    etas: ETA[];
    trackColor?: string;
}

export default function EtaTable({ title, etas, trackColor = 'var(--primary-color)' }: EtaTableProps) {
    const { language } = useAppStore();
    const isTC = language === 'TC';

    if (etas.length === 0) return null;

    /** Extract a clean HH:MM from an ISO datetime or plain HH:MM string. Returns undefined for relative strings. */
    const toHHMM = (timeStr?: string): string | undefined => {
        if (!timeStr || /min|分/.test(timeStr)) return undefined;
        const m = timeStr.match(/(\d{2}:\d{2})/);
        return m ? m[1] : undefined;
    };

    /** Format a raw tti to the current language (e.g. "3 min" → "3 分鐘" in TC). */
    const formatTti = (raw: string): string => {
        const numMatch = raw.match(/(\d+)/);
        if (!numMatch) return raw;
        const n = parseInt(numMatch[1], 10);
        return isTC ? `${n} 分鐘` : `${n} ${n === 1 ? 'min' : 'mins'}`;
    };

    const t = {
        line: isTC ? '路線' : 'Line',
        arrival: isTC ? '到達' : 'Arrival',
        status: isTC ? '狀態' : 'Status',
        destination: isTC ? '終點站' : 'Destination',
        nextBus: isTC ? '下班巴士' : 'Next Bus',
        nextMinibus: isTC ? '下班小巴' : 'Next Minibus',
        nextTrain: isTC ? '下班列車' : 'Next Train',
        scheduled: isTC ? '預定班次' : 'Scheduled',
        realtime: isTC ? '實時班次' : 'Real-time',
        arriving: isTC ? '即將抵達' : 'Arriving',
        platform: isTC ? '月台' : 'Platform',
        expectedNotice: isTC ? '# 預計到達時間 (基於班次表)' : '# Expected Arrival Time (Based on Schedule)'
    };

    const platformHeaderMatch = title.match(/^(?:Platform|月台)\s+(\S+)$/i);
    const headerPlatformNo = platformHeaderMatch?.[1];

    return (
        <div className="glass-card" style={{ padding: '0', overflow: 'hidden', marginBottom: '0.9rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', padding: '0.85rem 1rem', borderBottom: '1px solid var(--border-color)', background: 'var(--drawer-bg)' }}>
                {headerPlatformNo ? (
                    <PlatformBadge platform={headerPlatformNo} color={trackColor} />
                ) : (
                    <div aria-hidden="true" style={{ width: '5px', height: '22px', borderRadius: '4px', background: trackColor, flexShrink: 0 }}></div>
                )}
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: 'var(--text-color)' }}>{title}</h3>
            </div>

            <div style={{ padding: '0.45rem 1rem 0.65rem' }}>
                {(() => {
                    const firstId = etas[0]?.id ?? '';
                    const isKmbTable = firstId.startsWith('kmb-');
                    const isCtbTable = firstId.startsWith('ctb-');
                    const isGmbTable = firstId.startsWith('gmb-');
                    const isNlbTable = firstId.startsWith('nlb-');
                    const isMultiRouteKmb = isKmbTable && new Set(etas.map(e => e.routeNo).filter(Boolean)).size > 1;
                    const isBusTable =
                        etas[0]?.platform?.includes('-D') ||
                        firstId.startsWith('bus-') ||
                        isCtbTable ||
                        isGmbTable ||
                        isNlbTable ||
                        (isKmbTable && !isMultiRouteKmb);
                    const gridLayout = isBusTable ? '1fr 1fr 1fr' : '1.05fr 1.85fr 1.1fr';
                    const rightColLabel = isGmbTable
                        ? t.nextMinibus
                        : (isBusTable || isKmbTable)
                            ? t.nextBus
                            : t.nextTrain;

                    return (
                        <>
                            <div style={{ display: 'grid', gridTemplateColumns: gridLayout, gap: '0.75rem', padding: '0.45rem 0', color: 'var(--text-muted)', fontSize: '0.76rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em', borderBottom: '1px solid var(--border-subtle)' }}>
                                <div>{!isBusTable && etas[0]?.routeNo ? t.line : t.arrival}</div>
                                <div>{isBusTable ? t.status : t.destination}</div>
                                <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{rightColLabel}</div>
                            </div>

                            {etas.map((eta, index) => {
                                // Treat as departing when: normalizer set status, ttiMinutes=0, tti is '0 min'/'0 mins',
                                // or tti contains a departure keyword (covers MTR which doesn't set status/ttiMinutes)
                                const isDeparting =
                                    eta.status === 'DEPARTING' ||
                                    eta.ttiMinutes === 0 ||
                                    /^0\s*(min|mins|分鐘)$/i.test(eta.tti?.trim() ?? '') ||
                                    /departing|departed|即將開出|已離開/i.test(eta.tti ?? '');
                                const isArriving =
                                    !isDeparting && (
                                        eta.status === 'ARRIVING' ||
                                        eta.ttiMinutes === 1 ||
                                        /^1\s*(min|mins|分鐘)$/i.test(eta.tti?.trim() ?? '') ||
                                        /arriving|less than a min|即將抵達/i.test(eta.tti ?? '')
                                    );
                                const hasTtiMinutes = typeof eta.ttiMinutes === 'number' && eta.ttiMinutes > 0;
                                // Truncate MTR full datetimes to HH:MM; undefined for relative strings
                                const displayTime = toHHMM(eta.time);
                                const timeToDisplay = displayTime ?? '--:--';
                                const routeColor = eta.routeNo
                                    ? (eta.id.startsWith('kmb-')
                                        ? 'var(--kmb-color)'
                                        : eta.id.startsWith('ctb-')
                                            ? 'var(--ctb-color)'
                                            : eta.id.startsWith('gmb-')
                                                ? 'var(--gmb-color)'
                                                : eta.id.startsWith('nlb-')
                                                    ? 'var(--nlb-color)'
                                                    : getLineColor(eta.routeNo))
                                    : 'var(--text-color)';
                                const isBus = isBusTable;
                                const isFirst = index === 0;
                                const isLrtRouteBadge = !isBus && Boolean(eta.routeNo) && !eta.id.startsWith('kmb-');

                                return (
                                    <div
                                        key={eta.id}
                                        className={isFirst ? 'eta-row-highlight' : ''}
                                        style={{
                                            display: 'grid',
                                            gridTemplateColumns: gridLayout,
                                            gap: '0.75rem',
                                            padding: isFirst ? '0.85rem 0.65rem' : '0.72rem 0',
                                            margin: isFirst ? '0.45rem -0.5rem' : '0',
                                            alignItems: 'center',
                                            borderBottom: isFirst ? 'none' : '1px solid var(--border-subtle)',
                                            background: isFirst ? 'var(--highlight-row-bg)' : 'transparent',
                                            borderRadius: isFirst ? '12px' : '0',
                                            border: isFirst ? '1px solid var(--highlight-row-border)' : 'none',
                                            boxShadow: isFirst ? 'var(--highlight-row-shadow)' : 'none'
                                        }}
                                    >
                                        <div style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            fontSize: isFirst ? '1.15rem' : '1.02rem',
                                            fontWeight: isFirst ? 800 : 600,
                                            fontVariantNumeric: 'tabular-nums',
                                            color: isLrtRouteBadge ? 'var(--text-color)' : routeColor,
                                        }}>
                                            {isBus ? (
                                                timeToDisplay
                                            ) : isLrtRouteBadge && eta.routeNo ? (
                                                <LrtRouteBadge routeNo={eta.routeNo} color={routeColor} size={isFirst ? 'md' : 'sm'} />
                                            ) : (
                                                eta.routeNo || timeToDisplay
                                            )}
                                        </div>
                                        <div>
                                            {isBus ? (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', alignItems: 'flex-start' }}>
                                                    <div style={{ fontSize: '0.82rem', fontWeight: 600, color: eta.isScheduled ? 'var(--text-muted)' : 'var(--arriving-text)', background: eta.isScheduled ? 'var(--drawer-bg)' : 'var(--arriving-bg)', border: `1px solid ${eta.isScheduled ? 'var(--border-color)' : 'transparent'}`, padding: '2px 8px', borderRadius: '6px', display: 'inline-block' }}>
                                                        {eta.isScheduled ? t.scheduled : t.realtime}
                                                    </div>
                                                    {eta.remark && !/scheduled|原定班次/i.test(eta.remark) && (
                                                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{eta.remark}</span>
                                                    )}
                                                </div>
                                            ) : (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.24rem' }}>
                                                    <span style={{ fontSize: isFirst ? '1.05rem' : '0.96rem', fontWeight: isFirst ? 700 : 600, color: 'var(--text-color)' }}>{eta.destination}</span>
                                                    {!isBus && (
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                                            {/* If column 1 shows a routeNo (LRT), the time caption is useful.
                                                                If column 1 already shows the time (MTR, no routeNo), show platform instead. */}
                                                            {eta.routeNo
                                                                ? (displayTime && <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{displayTime}</span>)
                                                                : (eta.platform && (
                                                                    <span
                                                                        aria-label={isTC ? `月台 ${eta.platform}` : `Platform ${eta.platform}`}
                                                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}
                                                                    >
                                                                        <PlatformBadge platform={eta.platform} color={trackColor} size="sm" />
                                                                        <span>{isTC ? `${eta.platform} 號月台` : `Plat. ${eta.platform}`}</span>
                                                                    </span>
                                                                ))
                                                            }
                                                            {typeof eta.trainLength !== 'undefined' && eta.trainLength !== null && (
                                                                <TrainCarDiagram count={Number(eta.trainLength)} isTC={isTC} />
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        <div style={{
                                            textAlign: 'right',
                                            fontSize: isFirst ? '1.12rem' : '0.98rem',
                                            fontWeight: isFirst ? 800 : 600,
                                            fontVariantNumeric: 'tabular-nums',
                                            color: isDeparting || isArriving ? 'var(--arriving-text)' : 'var(--text-color)'
                                        }}>
                                            {isDeparting ? (
                                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.1rem' }}>
                                                    <span style={{ color: 'var(--arriving-text)', fontWeight: 800, fontSize: 'inherit' }}>{isTC ? '即將開出' : 'Departing'}</span>
                                                    {displayTime && <span style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--arriving-text)', opacity: 0.85 }}>({displayTime})</span>}
                                                </div>
                                            ) : isArriving ? (
                                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.1rem' }}>
                                                    <span style={{ color: 'var(--arriving-text)', fontWeight: 800, fontSize: 'inherit' }}>{isTC ? '即將抵達' : 'Arriving'}</span>
                                                    {displayTime && <span style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--arriving-text)', opacity: 0.85 }}>({displayTime})</span>}
                                                </div>
                                            ) : hasTtiMinutes ? (
                                                // LRT: show relative minutes (from ttiMinutes)
                                                `${eta.ttiMinutes} ${isTC ? '分鐘' : (eta.ttiMinutes === 1 ? 'min' : 'mins')}`
                                            ) : eta.tti ? (
                                                // MTR / Bus: use raw tti text, normalized to current language
                                                formatTti(eta.tti)
                                            ) : displayTime ? (
                                                displayTime
                                            ) : (
                                                '...'
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </>
                    );
                })()}
            </div>
            {etas.some(e => e.isScheduled) && (
                <div style={{ padding: '0.5rem 1rem', fontSize: '0.72rem', color: 'var(--text-muted)', borderTop: '1px solid var(--border-subtle)', fontStyle: 'italic' }}>
                    {t.expectedNotice}
                </div>
            )}
        </div>
    );
}
