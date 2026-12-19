import type { ETA } from '../types/eta';
import type { EtaFormat } from '../store/useAppStore';

export type EtaUrgency = 'arriving' | 'soon' | 'normal' | 'none';

/** Classifies arrival urgency for consistent visual emphasis across all ETA views. */
export function getEtaUrgency(
    eta: Pick<ETA, 'ttiMinutes' | 'status'>
): EtaUrgency {
    if (eta.status === 'ARRIVING' || eta.status === 'DEPARTING' || eta.ttiMinutes === 0) {
        return 'arriving';
    }
    if (typeof eta.ttiMinutes === 'number') {
        return eta.ttiMinutes <= 3 ? 'soon' : 'normal';
    }
    return 'none';
}

/** Computes the headway gap in minutes between two consecutive arrivals, or null if not meaningful. */
export function getHeadwayGapMinutes(
    current: Pick<ETA, 'ttiMinutes'>,
    previous?: Pick<ETA, 'ttiMinutes'>
): number | null {
    if (
        !previous ||
        typeof current.ttiMinutes !== 'number' ||
        typeof previous.ttiMinutes !== 'number'
    ) {
        return null;
    }
    const gap = current.ttiMinutes - previous.ttiMinutes;
    return gap > 0 ? gap : null;
}

/** Formats a query timestamp (ms) into HH:MM:SS in Hong Kong Time. */
export function formatUpdatedClock(timestampMs: number): string {
    if (!timestampMs || !Number.isFinite(timestampMs)) return '';
    return new Date(timestampMs).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
        timeZone: 'Asia/Hong_Kong',
    });
}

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
