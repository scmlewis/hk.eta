import type { ETA } from '../types/eta';
import type { RawKmbEtaEntry, RawKmbEtaResponse } from '../types/api';
import { API_ENDPOINTS } from '../constants/config';

const API_TIMEOUT = 10000;

const HKT_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Hong_Kong',
};

function formatHKT(date: Date): string {
    return date.toLocaleTimeString('en-GB', HKT_TIME_OPTIONS);
}

function parseTimestamp(ts?: string | null): Date | null {
    if (!ts) return null;
    const parsed = new Date(ts);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export interface KmbEtaResult {
    etas: ETA[];
    route?: string;
    destEn?: string;
    destTc?: string;
}

const CYCLE_PLACEHOLDER_RE = /\b(kmb|ctb|nwfb)\s*(cycle|shift|departure)\b|九巴時段|城巴時段|新巴時段/i;

/**
 * Pure normalizer for KMB / LWB ETA payloads (`eta/{stop}/{route}/{service_type}`
 * or `stop-eta/{stop}`).
 */
export function normalizeKmbEta(
    payload: RawKmbEtaResponse,
    lang: 'EN' | 'TC' = 'EN',
    options?: { bound?: 'O' | 'I'; route?: string; now?: Date }
): KmbEtaResult {
    const entries = Array.isArray(payload?.data) ? payload.data : [];
    const isTC = lang === 'TC';

    const filtered = entries.filter((entry: RawKmbEtaEntry) => {
        if (options?.bound && entry.dir && entry.dir.toUpperCase() !== options.bound) {
            return false;
        }
        if (options?.route && entry.route && entry.route.toUpperCase() !== options.route.toUpperCase()) {
            return false;
        }
        return true;
    });

    const first = filtered[0];
    const generatedBase = parseTimestamp(payload?.generated_timestamp) ?? options?.now ?? new Date();

    const etas: ETA[] = [];
    for (let i = 0; i < filtered.length; i++) {
        const entry = filtered[i];
        const etaDate = parseTimestamp(entry.eta);
        const remark = (isTC ? entry.rmk_tc : entry.rmk_en)?.trim() || undefined;

        // KMB returns entries with `eta: null` when a bus has no live departure yet
        // (sometimes with a remark like "The final bus has departed"). Skip null ETAs
        // unless there is a meaningful remark to surface.
        if (!etaDate) {
            if (!remark || CYCLE_PLACEHOLDER_RE.test(remark)) continue;
            etas.push({
                id: `kmb-${entry.route ?? 'r'}-${entry.dir ?? 'd'}-${entry.eta_seq ?? i}-${i}`,
                destination: (isTC ? entry.dest_tc : entry.dest_en)?.trim() || '',
                time: '',
                routeNo: entry.route,
                tti: remark,
                ttiMinutes: null,
                status: 'UNKNOWN',
                isScheduled: /scheduled|原定班次/i.test(remark),
                remark,
            });
            continue;
        }

        const base = parseTimestamp(entry.data_timestamp) ?? generatedBase;
        const diffMs = etaDate.getTime() - base.getTime();
        const diffMins = Math.max(0, Math.round(diffMs / 60_000));
        const absTime = formatHKT(etaDate);

        let status: ETA['status'] = 'IN_SERVICE';
        if (diffMins <= 0) {
            status = 'ARRIVING';
        }

        const isScheduled = Boolean(
            remark && /scheduled|原定班次/i.test(remark)
        );

        etas.push({
            id: `kmb-${entry.route ?? 'r'}-${entry.dir ?? 'd'}-${entry.eta_seq ?? i}-${i}`,
            destination: (isTC ? entry.dest_tc : entry.dest_en)?.trim() || '',
            time: absTime,
            routeNo: entry.route,
            tti: isTC ? `${diffMins} 分鐘` : `${diffMins} min`,
            ttiMinutes: diffMins,
            status,
            isScheduled,
            remark,
        });
    }

    return {
        etas,
        route: options?.route ?? first?.route,
        destEn: first?.dest_en?.trim() || undefined,
        destTc: first?.dest_tc?.trim() || undefined,
    };
}

async function fetchJsonWithTimeout<T>(url: string): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            mode: 'cors',
            credentials: 'omit',
        });
        clearTimeout(timer);
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            throw new Error(`KMB API responded with ${res.status}: ${text.slice(0, 100)}`);
        }
        return (await res.json()) as T;
    } catch (err) {
        clearTimeout(timer);
        throw err;
    }
}

/** Fetches live KMB/LWB ETAs for a specific route at a stop. */
export async function fetchKmbEta(
    stopId: string,
    route: string,
    serviceType = '1',
    bound?: 'O' | 'I',
    lang: 'EN' | 'TC' = 'EN'
): Promise<KmbEtaResult> {
    const url = `${API_ENDPOINTS.KMB}/eta/${encodeURIComponent(stopId)}/${encodeURIComponent(route)}/${encodeURIComponent(serviceType)}`;
    const data = await fetchJsonWithTimeout<RawKmbEtaResponse>(url);
    return normalizeKmbEta(data, lang, { bound, route });
}

/** Fetches live KMB/LWB ETAs for ALL routes serving a given physical stop. */
export async function fetchKmbStopEta(
    stopId: string,
    lang: 'EN' | 'TC' = 'EN'
): Promise<KmbEtaResult> {
    const url = `${API_ENDPOINTS.KMB}/stop-eta/${encodeURIComponent(stopId)}`;
    const data = await fetchJsonWithTimeout<RawKmbEtaResponse>(url);
    return normalizeKmbEta(data, lang);
}
