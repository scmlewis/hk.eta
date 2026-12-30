import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Database, Download, RefreshCw, Upload } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { useMTRLineStatus } from '../hooks/useMTRLineStatus';
import { MTR_LINE_COLORS } from '../constants/mtrData';
import { MtrLineBadge } from './icons/TransitIcons';
import { resetKmbCatalogCache } from '../services/kmbCatalog';
import { resetCtbCatalogCache } from '../services/ctbApi';
import { resetGmbCatalogCache } from '../services/gmbApi';
import { resetNlbCatalogCache } from '../services/nlbApi';
import { resetNearbyBusIndex } from '../services/nearbyBusRoutes';
import { reloadBusFares, resetFaresCache } from '../services/fares';
import type { EtaFormat, FontSize, KeypadLayout, ThemeMode } from '../store/useAppStore';

interface CatalogSummary {
    latestSyncIso: string | null;
    kmbRoutes?: number;
    ctbRoutes?: number;
    gmbRoutes?: number;
    nlbRoutes?: number;
}

async function fetchCatalogSummary(forceReload = false): Promise<CatalogSummary> {
    const base = import.meta.env.BASE_URL || '/';
    const prefix = `${base.endsWith('/') ? base : `${base}/`}data/`;
    const fetchOpts: RequestInit = forceReload ? { cache: 'reload' } : {};
    const load = async (path: string) => {
        try {
            const res = await fetch(`${prefix}${path}`, fetchOpts);
            if (!res.ok) return null;
            return await res.json();
        } catch {
            return null;
        }
    };
    const [kmb, ctb, gmb, nlb, fares] = await Promise.all([
        load('kmb/meta.json'),
        load('ctb/meta.json'),
        load('gmb/meta.json'),
        load('nlb/meta.json'),
        load('fares/meta.json'),
    ]);
    const timestamps = [kmb?.generatedAt, ctb?.generatedAt, gmb?.generatedAt, nlb?.generatedAt, fares?.generatedAt]
        .filter((t): t is string => typeof t === 'string')
        .sort();
    return {
        latestSyncIso: timestamps.length > 0 ? timestamps[timestamps.length - 1] : null,
        kmbRoutes: typeof kmb?.routeCount === 'number' ? kmb.routeCount : undefined,
        ctbRoutes: typeof ctb?.routeCount === 'number' ? ctb.routeCount : undefined,
        gmbRoutes: typeof gmb?.routeCount === 'number' ? gmb.routeCount : undefined,
        nlbRoutes: typeof nlb?.routeCount === 'number' ? nlb.routeCount : undefined,
    };
}

const MTR_LINE_NAMES: Record<string, { en: string; tc: string }> = {
    TCL: { en: 'Tung Chung', tc: '東涌' },
    TWL: { en: 'Tsuen Wan', tc: '荃灣' },
    KTL: { en: 'Kwun Tong', tc: '觀塘' },
    ISL: { en: 'Island', tc: '港島' },
    SIL: { en: 'South Island', tc: '南港島' },
    TKL: { en: 'Tseung Kwan O', tc: '將軍澳' },
    EAL: { en: 'East Rail', tc: '東鐵' },
    TML: { en: 'Tuen Ma', tc: '屯馬' },
    DRL: { en: 'Disneyland Resort', tc: '迪士尼' },
    AEL: { en: 'Airport Express', tc: '機場快綫' },
};

const MTR_LINE_ORDER = ['TWL', 'ISL', 'KTL', 'TML', 'TKL', 'TCL', 'EAL', 'SIL', 'AEL', 'DRL'];

const STATUS_DOT_COLORS: Record<string, string> = {
    normal: '#22c55e',
    delayed: '#f59e0b',
    special: '#ef4444',
    unknown: '#64748b',
};

export default function About() {
    const {
        language,
        fontSize,
        setFontSize,
        theme,
        setTheme,
        etaFormat,
        setEtaFormat,
        keypadLayout,
        setKeypadLayout,
        autoCommuteGroup,
        setAutoCommuteGroup,
        favoriteStations,
        favoriteGroups,
        importUserData,
    } = useAppStore();
    const isTC = language === 'TC';
    const queryClient = useQueryClient();
    const { statusMap, isLoading: statusLoading } = useMTRLineStatus();
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [backupStatus, setBackupStatus] = useState<string | null>(null);
    const [catalogSummary, setCatalogSummary] = useState<CatalogSummary | null>(null);
    const [isRefreshingData, setIsRefreshingData] = useState(false);
    const [dataRefreshMsg, setDataRefreshMsg] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        fetchCatalogSummary(false).then((summary) => {
            if (!cancelled) setCatalogSummary(summary);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const handleRefreshCatalogs = async () => {
        if (isRefreshingData) return;
        setIsRefreshingData(true);
        setDataRefreshMsg(null);
        try {
            if (typeof caches !== 'undefined') {
                await caches.delete('transit-catalog-cache');
            }
            resetKmbCatalogCache();
            resetCtbCatalogCache();
            resetGmbCatalogCache();
            resetNlbCatalogCache();
            resetNearbyBusIndex();
            resetFaresCache();
            await reloadBusFares().catch(() => null);
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ['catalog'] }),
                queryClient.invalidateQueries({ queryKey: ['fares'] }),
            ]);
            const fresh = await fetchCatalogSummary(true);
            setCatalogSummary(fresh);
            setDataRefreshMsg(isTC ? '已清除快取並更新最新路線資料' : 'Catalog cache cleared & refreshed');
        } catch {
            setDataRefreshMsg(isTC ? '更新失敗，請稍後再試' : 'Refresh failed, please try again');
        } finally {
            setIsRefreshingData(false);
        }
    };

    const formattedSyncDate = catalogSummary?.latestSyncIso
        ? new Date(catalogSummary.latestSyncIso).toLocaleString(isTC ? 'zh-HK' : 'en-GB', {
            timeZone: 'Asia/Hong_Kong',
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        })
        : null;

    const handleExportBackup = () => {
        const payload = {
            app: 'HK.ETA',
            version: 1,
            exportedAt: new Date().toISOString(),
            favoriteStations,
            favoriteGroups,
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `hk-eta-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        setBackupStatus(isTC ? `已匯出 ${favoriteStations.length} 個收藏` : `Exported ${favoriteStations.length} favorites`);
    };

    const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const MAX_BACKUP_BYTES = 512 * 1024;
        if (file.size > MAX_BACKUP_BYTES) {
            setBackupStatus(isTC ? '匯入失敗：檔案過大（上限 512 KB）' : 'Import failed: file exceeds 512 KB limit');
            e.target.value = '';
            return;
        }
        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.favoriteStations)) {
                throw new Error('Invalid backup format');
            }
            const beforeCount = useAppStore.getState().favoriteStations.length;
            importUserData({
                favoriteStations: parsed.favoriteStations,
                favoriteGroups: parsed.favoriteGroups,
            });
            const addedCount = useAppStore.getState().favoriteStations.length - beforeCount;
            setBackupStatus(
                isTC
                    ? `已匯入 ${addedCount} 個新收藏`
                    : `Imported ${addedCount} new favorites`
            );
        } catch {
            setBackupStatus(isTC ? '匯入失敗：檔案格式無效' : 'Import failed: invalid JSON file');
        } finally {
            e.target.value = '';
        }
    };

    const etaFormatOptions: { value: EtaFormat; label: string }[] = [
        { value: 'relative', label: isTC ? '5 分鐘' : '5 min' },
        { value: 'clock', label: '19:42' },
        { value: 'both', label: isTC ? '兩者' : 'Both' },
    ];

    const keypadOptions: { value: KeypadLayout; label: string }[] = [
        { value: 'phone', label: isTC ? '電話 (1-2-3)' : 'Phone (1-2-3)' },
        { value: 'calc', label: isTC ? '計算機 (7-8-9)' : 'Calc (7-8-9)' },
    ];

    const themeOptions: { value: ThemeMode; label: string; icon: string }[] = [
        { value: 'dark', label: isTC ? '深色' : 'Dark', icon: '🌙' },
        { value: 'light', label: isTC ? '淺色' : 'Light', icon: '☀️' },
        { value: 'auto', label: isTC ? '自動' : 'Auto', icon: '◐' },
    ];

    const fontSizeOptions: { value: FontSize; label: string; preview: string }[] = [
        { value: 'small', label: isTC ? '細' : 'S', preview: '14px' },
        { value: 'default', label: isTC ? '中' : 'M', preview: '16px' },
        { value: 'large', label: isTC ? '大' : 'L', preview: '18px' },
    ];

    return (
        <div className="glass-card" style={{ padding: '1.25rem 1.25rem 1.5rem', lineHeight: 1.5 }}>
            {/* MTR Line Status Overview */}
            <h2 style={{ marginBottom: '0.6rem', fontSize: '1.15rem' }}>{isTC ? '港鐵線路狀態' : 'MTR Line Status'}</h2>
            <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
                gap: '0.5rem',
                marginBottom: '1.5rem',
            }}>
                {MTR_LINE_ORDER.map(line => {
                    const entry = statusMap.get(line);
                    const st = entry?.status ?? 'unknown';
                    const dotColor = STATUS_DOT_COLORS[st] || STATUS_DOT_COLORS.unknown;
                    const lineName = MTR_LINE_NAMES[line];
                    const label = isTC ? lineName.tc : lineName.en;
                    const lineColor = MTR_LINE_COLORS[line] || 'var(--text-muted)';
                    return (
                        <div key={line} style={{
                            display: 'flex', alignItems: 'center', gap: '0.45rem',
                            padding: '0.48rem 0.6rem', borderRadius: '8px',
                            background: 'var(--drawer-bg)',
                            border: '1px solid var(--border-subtle)',
                        }}>
                            <span style={{
                                width: '8px', height: '8px', borderRadius: '50%',
                                background: dotColor, flexShrink: 0,
                                boxShadow: statusLoading ? `0 0 4px ${dotColor}88` : 'none',
                            }} />
                            <span style={{
                                fontSize: '0.8rem', fontWeight: 600,
                                color: 'var(--text-color)',
                                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                                flex: 1,
                            }}>{label}</span>
                            <MtrLineBadge lineCode={line} color={lineColor} size="sm" />
                        </div>
                    );
                })}
            </div>

            {/* Settings */}
            <h2 style={{ marginBottom: '0.6rem', fontSize: '1.15rem' }}>{isTC ? '設定' : 'Settings'}</h2>

            {/* Theme Setting */}
            <div style={{ marginBottom: '1.1rem' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                    {isTC ? '外觀主題' : 'Appearance'}
                </label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                    {themeOptions.map(opt => (
                        <button
                            key={opt.value}
                            type="button"
                            onClick={() => setTheme(opt.value)}
                            style={{
                                flex: 1,
                                padding: '0.58rem 0.5rem',
                                borderRadius: '10px',
                                border: theme === opt.value
                                    ? '1.5px solid var(--primary-color)'
                                    : '1px solid var(--border-color)',
                                background: theme === opt.value
                                    ? 'rgba(59, 130, 246, 0.12)'
                                    : 'var(--surface-card)',
                                color: theme === opt.value ? 'var(--text-color)' : 'var(--text-muted)',
                                fontWeight: 600,
                                fontSize: '0.85rem',
                                cursor: 'pointer',
                                transition: 'all 0.15s ease',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '0.35rem',
                            }}
                        >
                            <span>{opt.icon}</span>
                            <span>{opt.label}</span>
                        </button>
                    ))}
                </div>
            </div>

            {/* Font Size Setting */}
            <div style={{ marginBottom: '1.1rem' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                    {isTC ? '字體大小' : 'Font Size'}
                </label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                    {fontSizeOptions.map(opt => (
                        <button
                            key={opt.value}
                            type="button"
                            onClick={() => setFontSize(opt.value)}
                            style={{
                                flex: 1,
                                padding: '0.6rem 0.5rem',
                                borderRadius: '10px',
                                border: fontSize === opt.value
                                    ? '1.5px solid var(--primary-color)'
                                    : '1px solid var(--border-color)',
                                background: fontSize === opt.value
                                    ? 'rgba(59, 130, 246, 0.1)'
                                    : 'var(--surface-card)',
                                color: fontSize === opt.value ? 'var(--text-color)' : 'var(--text-muted)',
                                fontWeight: 600,
                                fontSize: '0.85rem',
                                cursor: 'pointer',
                                transition: 'all 0.15s ease',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: '0.15rem',
                            }}
                        >
                            <span style={{ fontSize: opt.value === 'small' ? '0.8rem' : opt.value === 'large' ? '1.1rem' : '0.95rem', fontWeight: 700 }}>
                                {opt.label}
                            </span>
                            <span style={{ fontSize: '0.65rem', opacity: 0.6 }}>{opt.preview}</span>
                        </button>
                    ))}
                </div>
            </div>

            {/* ETA Format Setting */}
            <div style={{ marginBottom: '1.1rem' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                    {isTC ? '報時格式' : 'ETA Time Format'}
                </label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                    {etaFormatOptions.map(opt => (
                        <button
                            key={opt.value}
                            type="button"
                            onClick={() => setEtaFormat(opt.value)}
                            style={{
                                flex: 1,
                                padding: '0.55rem 0.5rem',
                                borderRadius: '10px',
                                border: etaFormat === opt.value
                                    ? '1.5px solid var(--primary-color)'
                                    : '1px solid var(--border-color)',
                                background: etaFormat === opt.value
                                    ? 'rgba(59, 130, 246, 0.12)'
                                    : 'var(--surface-card)',
                                color: etaFormat === opt.value ? 'var(--text-color)' : 'var(--text-muted)',
                                fontWeight: 600,
                                fontSize: '0.84rem',
                                cursor: 'pointer',
                            }}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Keypad Layout Setting */}
            <div style={{ marginBottom: '1.1rem' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                    {isTC ? '路線鍵盤排列' : 'Route Keypad Layout'}
                </label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                    {keypadOptions.map(opt => (
                        <button
                            key={opt.value}
                            type="button"
                            onClick={() => setKeypadLayout(opt.value)}
                            style={{
                                flex: 1,
                                padding: '0.55rem 0.5rem',
                                borderRadius: '10px',
                                border: keypadLayout === opt.value
                                    ? '1.5px solid var(--primary-color)'
                                    : '1px solid var(--border-color)',
                                background: keypadLayout === opt.value
                                    ? 'rgba(59, 130, 246, 0.12)'
                                    : 'var(--surface-card)',
                                color: keypadLayout === opt.value ? 'var(--text-color)' : 'var(--text-muted)',
                                fontWeight: 600,
                                fontSize: '0.84rem',
                                cursor: 'pointer',
                            }}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Auto Commute Group Toggle */}
            <div style={{ marginBottom: '1.1rem' }}>
                <button
                    type="button"
                    role="switch"
                    aria-checked={autoCommuteGroup}
                    onClick={() => setAutoCommuteGroup(!autoCommuteGroup)}
                    style={{
                        width: '100%',
                        padding: '0.65rem 0.8rem',
                        borderRadius: '10px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--surface-card)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.75rem',
                        textAlign: 'left',
                        color: 'var(--text-color)',
                    }}
                >
                    <div>
                        <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>
                            {isTC ? '按時段自動切換收藏分組' : 'Auto-select Morning / Home Favorites'}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            {isTC ? '早上顯示「上班」，傍晚顯示「回家」' : 'Shows Morning (5–12h) and Home (17–23h) automatically'}
                        </div>
                    </div>
                    <span
                        style={{
                            width: '40px',
                            height: '22px',
                            borderRadius: '999px',
                            background: autoCommuteGroup ? 'var(--primary-color)' : 'var(--border-color)',
                            position: 'relative',
                            flexShrink: 0,
                            transition: 'background 0.15s',
                        }}
                    >
                        <span
                            style={{
                                position: 'absolute',
                                top: '2px',
                                left: autoCommuteGroup ? '20px' : '2px',
                                width: '18px',
                                height: '18px',
                                borderRadius: '50%',
                                background: '#ffffff',
                                transition: 'left 0.15s',
                            }}
                        />
                    </span>
                </button>
            </div>

            {/* Backup & Restore Favorites */}
            <div style={{ marginBottom: '1.35rem' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                    {isTC ? '備份及還原收藏' : 'Backup & Restore Favorites'}
                </label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                        type="button"
                        onClick={handleExportBackup}
                        style={{
                            flex: 1,
                            padding: '0.55rem 0.6rem',
                            borderRadius: '10px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--surface-card)',
                            color: 'var(--text-color)',
                            fontWeight: 600,
                            fontSize: '0.84rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.35rem',
                        }}
                    >
                        <Download size={14} />
                        <span>{isTC ? '匯出 JSON' : 'Export JSON'}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        style={{
                            flex: 1,
                            padding: '0.55rem 0.6rem',
                            borderRadius: '10px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--surface-card)',
                            color: 'var(--text-color)',
                            fontWeight: 600,
                            fontSize: '0.84rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.35rem',
                        }}
                    >
                        <Upload size={14} />
                        <span>{isTC ? '匯入 JSON' : 'Import JSON'}</span>
                    </button>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="application/json,.json"
                        onChange={handleImportBackup}
                        style={{ display: 'none' }}
                    />
                </div>
                {backupStatus && (
                    <div style={{ marginTop: '0.4rem', fontSize: '0.76rem', color: 'var(--primary-color)', fontWeight: 600 }}>
                        {backupStatus}
                    </div>
                )}
            </div>

            {/* Transit Catalog Data Freshness & Manual Refresh */}
            <div style={{ marginBottom: '1.35rem' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                    {isTC ? '路線資料庫狀態' : 'Transit Catalog Data'}
                </label>
                <div
                    style={{
                        padding: '0.7rem 0.85rem',
                        borderRadius: '10px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--surface-card)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.55rem',
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                            <Database size={15} style={{ color: 'var(--primary-color)', flexShrink: 0 }} />
                            <div style={{ fontSize: '0.8rem', color: 'var(--text-color)', fontWeight: 600 }}>
                                {formattedSyncDate
                                    ? (isTC ? `最後同步：${formattedSyncDate}` : `Synced: ${formattedSyncDate} HKT`)
                                    : (isTC ? '每週自動從香港政府開放數據同步' : 'Auto-synced from HK Gov Open Data')}
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={handleRefreshCatalogs}
                            disabled={isRefreshingData}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.32rem',
                                padding: '0.35rem 0.65rem',
                                borderRadius: '8px',
                                border: '1px solid var(--border-color)',
                                background: 'var(--keypad-key-bg)',
                                color: 'var(--text-color)',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                flexShrink: 0,
                            }}
                        >
                            <RefreshCw size={13} className={isRefreshingData ? 'spin' : ''} />
                            <span>{isTC ? '更新路線資料' : 'Refresh Data'}</span>
                        </button>
                    </div>
                    {catalogSummary && (catalogSummary.kmbRoutes || catalogSummary.ctbRoutes || catalogSummary.gmbRoutes) && (
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            {isTC
                                ? `九巴 ${catalogSummary.kmbRoutes ?? '–'} · 城巴 ${catalogSummary.ctbRoutes ?? '–'} · 小巴 ${catalogSummary.gmbRoutes ?? '–'} · 嶼巴 ${catalogSummary.nlbRoutes ?? '–'}`
                                : `KMB ${catalogSummary.kmbRoutes ?? '–'} · Citybus ${catalogSummary.ctbRoutes ?? '–'} · GMB ${catalogSummary.gmbRoutes ?? '–'} · NLB ${catalogSummary.nlbRoutes ?? '–'}`}
                        </div>
                    )}
                    {dataRefreshMsg && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--primary-color)', fontWeight: 600 }}>
                            {dataRefreshMsg}
                        </div>
                    )}
                </div>
            </div>

            <h3 style={{ marginBottom: '0.4rem' }}>{isTC ? '關於' : 'About'}</h3>

            <p style={{ color: 'var(--text-muted)', marginBottom: '1rem' }}>
                {isTC ? (
                    <>
                        HK.ETA 為一個輕量的香港實時交通到站資訊工具，涵蓋港鐵、輕鐵、港鐵巴士、九巴 / 龍運、城巴、專線小巴及新大嶼山巴士，提供即時到站時間、目的地篩選及自動刷新。
                    </>
                ) : (
                    <>
                        HK.ETA is a lightweight, zero-backend Hong Kong transit companion providing near-real-time arrival ETAs across MTR, Light Rail, MTR Bus, KMB / LWB, Citybus, Green Minibus, and New Lantao Bus.
                    </>
                )}
            </p>

            <h3 style={{ marginBottom: '0.4rem' }}>{isTC ? '主要功能' : 'Key Features'}</h3>
            <ul style={{ color: 'var(--text-muted)', marginBottom: '1rem', paddingLeft: '1.15rem' }}>
                <li>{isTC ? '涵蓋全港 7 大公共交通模式即時到站時間' : 'Live ETAs across 7 Hong Kong transit networks'}</li>
                <li>{isTC ? '跨交通模式統一搜尋及九巴/城巴聯營路線標示' : 'Unified cross-mode search & joint KMB/Citybus badges'}</li>
                <li>{isTC ? '依方向或目的地篩選班次' : 'Filter departures by direction or destination'}</li>
                <li>{isTC ? '附近車站（基於裝置本地定位）' : 'Nearby stops (calculated locally on device)'}</li>
                <li>{isTC ? '收藏常用車站及巴士站作快速查詢' : 'Save favorite stations & stops for one-tap access'}</li>
            </ul>

            <h3 style={{ marginBottom: '0.4rem' }}>{isTC ? '私隱與定位資料' : 'Privacy & Location'}</h3>
            <p style={{ color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                {isTC ? (
                    <>
                        使用「附近車站」功能時，本應用會在您的瀏覽器要求並使用裝置定位資料以計算附近站點，但<strong>定位資料不會被送出或儲存在伺服器或應用後端</strong>。所有定位計算均在用戶端執行，定位結果僅以暫時狀態保存在本地記憶，以便顯示最近車站；您可以隨時關閉或清除附近車站列表。
                    </>
                ) : (
                    <>
                        When you use the "Nearby Stations" feature the app requests device location from your browser to compute nearby stops. <strong>Location data is never uploaded or stored on any server</strong> — all computations happen locally on your device and results are kept only in ephemeral local state. You can clear the nearby stations or disable location access at any time.
                    </>
                )}
            </p>

            <h3 style={{ marginBottom: '0.4rem' }}>{isTC ? '使用條款與免責' : 'Terms & Disclaimer'}</h3>
            <p style={{ color: 'var(--text-muted)' }}>
                {isTC ? '本應用所提供資訊僅供參考，可能因資料來源延遲或變更而導致差異。開發者不對因使用本應用而產生的任何損失負責。' : 'Information provided is for reference only and may be affected by source delays or changes. The developer is not liable for any loss arising from use of this app.'}
            </p>

            {/* Quick Links */}
            <h3 style={{ marginBottom: '0.4rem' }}>{isTC ? '快速連結' : 'Quick Links'}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginBottom: '1.25rem' }}>
                {[
                    { href: 'https://www.mtr.com.hk/en/customer/main/index.html', labelEn: 'MTR Service Status', labelTc: '港鐵服務狀況' },
                    { href: 'https://www.mtr.com.hk/en/network/station-map.html', labelEn: 'MTR Route Map', labelTc: '港鐵路綫圖' },
                    { href: 'https://search.kmb.hk/', labelEn: 'KMB / LWB Route Search', labelTc: '九巴 / 龍運路線搜尋' },
                    { href: 'https://www.citybus.com.hk/', labelEn: 'Citybus Official Site', labelTc: '城巴官方網站' },
                    { href: 'https://www.hkemobility.gov.hk/', labelEn: 'Transport Dept — HKeMobility', labelTc: '運輸署 — 香港出行易' },
                ].map(link => (
                    <a
                        key={link.href}
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                            color: 'var(--text-muted)', textDecoration: 'none', fontSize: '0.85rem',
                            fontWeight: 500, padding: '0.5rem 0.7rem', borderRadius: '8px',
                            background: 'var(--drawer-bg)', border: '1px solid var(--border-subtle)',
                            transition: 'all 0.15s',
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--text-color)'; e.currentTarget.style.background = 'var(--surface-hover)'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--text-muted)'; e.currentTarget.style.background = 'var(--drawer-bg)'; }}
                    >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                            <polyline points="15 3 21 3 21 9" />
                            <line x1="10" y1="14" x2="21" y2="3" />
                        </svg>
                        <span>{isTC ? link.labelTc : link.labelEn}</span>
                    </a>
                ))}
            </div>

            <div style={{ borderTop: '1px solid var(--border-color)', margin: '1.25rem 0 0', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {[
                    { href: 'https://github.com/scmlewis', label: 'scmlewis' },
                    { href: 'https://github.com/scmlewis/hk.eta', label: 'scmlewis/hk.eta' },
                ].map(link => (
                    <a
                        key={link.href}
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                            color: 'var(--text-muted)', textDecoration: 'none', fontSize: '0.85rem',
                            fontWeight: 600, transition: 'color 0.15s',
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--text-color)'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--text-muted)'; }}
                    >
                        <svg viewBox="0 0 16 16" width="18" height="18" fill="currentColor">
                            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
                        </svg>
                        <span>{link.label}</span>
                    </a>
                ))}
            </div>
        </div>
    );
}
