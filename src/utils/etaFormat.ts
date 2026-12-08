import type { ETA } from '../types/eta';
import type { EtaFormat } from '../store/useAppStore';

/**
 * Formats an ETA arrival for display according to user's preferred format:
 * - 'relative': "5 min" / "5 分鐘" (or "Due" / "即將")
 * - 'clock': "19:42" (falls back to relative if no clock time)
 * - 'both': "5 min · 19:42" (compact)
 */
export function formatEtaText(
    eta: Pick<ETA, 'tti' | 'ttiMinutes' | 'time' | 'status'>,
    format: EtaFormat,
    isTC: boolean,
    compact = false
): string {
    const isDue = eta.status === 'ARRIVING' || eta.status === 'DEPARTING' || eta.ttiMinutes === 0;
    const rel = isDue
        ? (isTC ? '即將' : 'Due')
        : typeof eta.ttiMinutes === 'number'
            ? (compact
                ? (isTC ? `${eta.ttiMinutes}分` : `${eta.ttiMinutes}m`)
                : (isTC ? `${eta.ttiMinutes} 分鐘` : `${eta.ttiMinutes} min`))
            : (eta.tti || eta.time || '--');

    const clock = eta.time?.trim() || '';

    if (format === 'clock') {
        return clock || rel;
    }
    if (format === 'both') {
        if (clock && rel && rel !== clock) {
            return compact ? `${rel} (${clock})` : `${rel} · ${clock}`;
        }
        return rel || clock || '--';
    }
    return rel;
}

/** Returns the suggested commute group based on local hour of day (Mon-Fri or daily). */
export function getAutoCommuteGroup(now: Date = new Date()): 'MORNING' | 'HOME' | 'ALL' {
    const hour = now.getHours();
    if (hour >= 5 && hour < 12) return 'MORNING';
    if (hour >= 17 && hour < 23) return 'HOME';
    return 'ALL';
}
