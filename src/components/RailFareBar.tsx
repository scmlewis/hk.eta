import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ticket } from 'lucide-react';
import { loadMtrFares, loadLrtFares, lookupMtrFare, lookupLrtFare, formatFare } from '../services/fares';
import { MTR_LINE_GROUPS, LRT_GROUPS } from '../constants/transportData';
import type { TransportMode } from '../types/eta';

interface RailFareBarProps {
    mode: TransportMode;
    fromStationId: string;
    lang: 'en' | 'tc';
}

function getRailDestinations(mode: 'MTR' | 'LRT', lang: 'en' | 'tc') {
    const groups = mode === 'MTR' ? MTR_LINE_GROUPS : LRT_GROUPS;
    const seen = new Set<string>();
    const items: { id: string; label: string }[] = [];

    for (const g of groups) {
        for (const s of g.stations) {
            const id = String(s.id).trim();
            if (!id || seen.has(id)) continue;
            seen.add(id);
            const label =
                typeof s.name === 'string'
                    ? s.name
                    : lang === 'tc'
                        ? (s.name.tc || s.name.en)
                        : (s.name.en || s.name.tc);
            items.push({ id, label });
        }
    }

    items.sort((a, b) => a.label.localeCompare(b.label, lang === 'tc' ? 'zh-Hant' : 'en'));
    return items;
}

export default function RailFareBar({ mode, fromStationId, lang }: RailFareBarProps) {
    const isRail = mode === 'MTR' || mode === 'LRT';
    const [destId, setDestId] = useState<string>('');
    const isTC = lang === 'tc';

    const { data: mtrCatalog } = useQuery({
        queryKey: ['fares', 'mtr'],
        queryFn: loadMtrFares,
        enabled: mode === 'MTR' && Boolean(destId),
        staleTime: Infinity,
    });

    const { data: lrtCatalog } = useQuery({
        queryKey: ['fares', 'lrt'],
        queryFn: loadLrtFares,
        enabled: mode === 'LRT' && Boolean(destId),
        staleTime: Infinity,
    });

    const options = useMemo(() => {
        if (!isRail) return [];
        return getRailDestinations(mode, lang);
    }, [isRail, mode, lang]);

    const fareValue = useMemo(() => {
        if (!destId) return undefined;
        if (mode === 'MTR') return lookupMtrFare(mtrCatalog, fromStationId, destId);
        if (mode === 'LRT') return lookupLrtFare(lrtCatalog, fromStationId, destId);
        return undefined;
    }, [mode, mtrCatalog, lrtCatalog, fromStationId, destId]);

    if (!isRail || options.length === 0) return null;

    const formattedFare = formatFare(fareValue);

    return (
        <div
            className="glass-card"
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.55rem',
                padding: '0.55rem 0.8rem',
                marginBottom: '0.55rem',
                flexWrap: 'wrap',
            }}
        >
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-muted)', fontSize: '0.78rem', fontWeight: 700, flexShrink: 0 }}>
                <Ticket size={14} />
                <span>{isTC ? '成人八達通' : 'Adult Octopus'}</span>
            </div>

            <select
                aria-label={isTC ? '選擇目的地查詢車費' : 'Select destination to check fare'}
                value={destId}
                onChange={(e) => setDestId(e.target.value)}
                style={{
                    flex: 1,
                    minWidth: '140px',
                    padding: '0.34rem 0.55rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--surface-card)',
                    color: 'var(--text-color)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                }}
            >
                <option value="">{isTC ? '選擇目的地查詢車費…' : 'Check fare to…'}</option>
                {options.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                        {opt.label}
                    </option>
                ))}
            </select>

            {formattedFare && (
                <span
                    style={{
                        fontSize: '0.9rem',
                        fontWeight: 800,
                        fontVariantNumeric: 'tabular-nums',
                        padding: '0.2rem 0.6rem',
                        borderRadius: '999px',
                        background: 'rgba(16, 185, 129, 0.14)',
                        border: '1px solid rgba(16, 185, 129, 0.3)',
                        color: '#10b981',
                        flexShrink: 0,
                    }}
                >
                    {formattedFare}
                </span>
            )}
        </div>
    );
}
