import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Delete, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { loadKmbRoutes } from '../services/kmbCatalog';
import { loadCtbRoutes } from '../services/ctbApi';
import { loadNlbRoutes } from '../services/nlbApi';
import { loadGmbRoutes } from '../services/gmbApi';
import { BUS_GROUPS } from '../constants/transportData';
import { getValidNextChars } from '../utils/keypad';

const DIGITS_PHONE = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const DIGITS_CALC = ['7', '8', '9', '4', '5', '6', '1', '2', '3'];
const FALLBACK_LETTERS = ['A', 'B', 'C', 'E', 'H', 'K', 'M', 'N', 'P', 'R', 'S', 'T', 'W', 'X'];

export default function RouteKeypad() {
    const {
        language,
        activeModeFilter,
        keypadLayout,
        searchQuery,
        setSearchQuery,
        setIsKeypadOpen,
    } = useAppStore();
    const isTC = language === 'TC';
    const DIGITS = keypadLayout === 'calc' ? DIGITS_CALC : DIGITS_PHONE;

    const needsBus = activeModeFilter === 'ALL' || activeModeFilter === 'BUS_ALL' || activeModeFilter === 'KMB' || activeModeFilter === 'CTB' || activeModeFilter === 'NLB';
    const needsGmb = activeModeFilter === 'ALL' || activeModeFilter === 'GMB';

    const { data: kmbRoutes } = useQuery({
        queryKey: ['catalog', 'kmb', 'routes'],
        queryFn: loadKmbRoutes,
        enabled: needsBus,
        staleTime: Infinity,
    });
    const { data: ctbRoutes } = useQuery({
        queryKey: ['catalog', 'ctb', 'routes'],
        queryFn: loadCtbRoutes,
        enabled: needsBus,
        staleTime: Infinity,
    });
    const { data: nlbRoutes } = useQuery({
        queryKey: ['catalog', 'nlb', 'routes'],
        queryFn: loadNlbRoutes,
        enabled: needsBus,
        staleTime: Infinity,
    });
    const { data: gmbRoutes } = useQuery({
        queryKey: ['catalog', 'gmb', 'routes'],
        queryFn: loadGmbRoutes,
        enabled: needsGmb,
        staleTime: Infinity,
    });

    const routeCodes = useMemo(() => {
        const codes: string[] = [];
        if (activeModeFilter === 'ALL' || activeModeFilter === 'BUS_ALL' || activeModeFilter === 'KMB') {
            if (kmbRoutes) for (const r of kmbRoutes) codes.push(r.route);
        }
        if (activeModeFilter === 'ALL' || activeModeFilter === 'BUS_ALL' || activeModeFilter === 'CTB') {
            if (ctbRoutes) for (const r of ctbRoutes) codes.push(r.route);
        }
        if (activeModeFilter === 'ALL' || activeModeFilter === 'BUS_ALL' || activeModeFilter === 'NLB') {
            if (nlbRoutes) for (const r of nlbRoutes) codes.push(r.routeNo);
        }
        if (activeModeFilter === 'ALL' || activeModeFilter === 'BUS_ALL' || activeModeFilter === 'BUS') {
            for (const g of BUS_GROUPS) {
                codes.push(typeof g.groupName === 'string' ? g.groupName : g.groupName.en);
            }
        }
        if (activeModeFilter === 'ALL' || activeModeFilter === 'GMB') {
            if (gmbRoutes) for (const r of gmbRoutes) codes.push(r.routeCode);
        }
        return codes;
    }, [activeModeFilter, kmbRoutes, ctbRoutes, nlbRoutes, gmbRoutes]);

    const { digits: validDigits, letters: validLetters, matchCount } = useMemo(
        () => getValidNextChars(routeCodes, searchQuery),
        [routeCodes, searchQuery]
    );

    const hasCatalogData = routeCodes.length > 0;
    const isDigitEnabled = (d: string) => !hasCatalogData || validDigits.has(d);

    const letterList = useMemo(() => {
        if (!hasCatalogData) return FALLBACK_LETTERS;
        // Show all valid next letters first; if none remain, show dimmed fallback letters so layout doesn't jump
        const valid = Array.from(validLetters).sort();
        if (valid.length > 0) return valid;
        return FALLBACK_LETTERS.slice(0, 9);
    }, [hasCatalogData, validLetters]);

    const append = (ch: string) => setSearchQuery(`${searchQuery}${ch}`);
    const backspace = () => setSearchQuery(searchQuery.slice(0, -1));
    const clear = () => setSearchQuery('');

    const baseKeyStyle: React.CSSProperties = {
        height: '44px',
        borderRadius: '10px',
        background: 'var(--keypad-key-bg)',
        border: '1px solid var(--border-color)',
        color: 'var(--text-color)',
        fontWeight: 700,
        fontSize: '1.02rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'opacity 0.12s, transform 0.08s',
    };

    return (
        <div
            role="region"
            aria-label={isTC ? '巴士路線數字鍵盤' : 'Bus route keypad'}
            className="route-keypad-dock animate-fade-in"
            style={{
                position: 'fixed',
                bottom: 'calc(5.85rem + env(safe-area-inset-bottom))',
                left: '50%',
                transform: 'translateX(-50%)',
                width: 'calc(100% - 1.5rem)',
                maxWidth: '460px',
                zIndex: 990,
                padding: '0.55rem',
                borderRadius: '16px',
                background: 'var(--nav-bg)',
                backdropFilter: 'blur(18px)',
                WebkitBackdropFilter: 'blur(18px)',
                border: '1px solid var(--border-color)',
                boxShadow: '0 -6px 28px rgba(0, 0, 0, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem',
            }}
        >
            {/* Compact keypad status header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 0.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-color)' }}>
                        {searchQuery.trim() ? searchQuery.toUpperCase() : (isTC ? '輸入路線編號' : 'Enter Route No.')}
                    </span>
                    {hasCatalogData && searchQuery.trim() && (
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                            ({isTC ? `${matchCount} 條符合` : `${matchCount} match${matchCount === 1 ? '' : 'es'}`})
                        </span>
                    )}
                </div>
                <button
                    type="button"
                    aria-label={isTC ? '關閉路線鍵盤' : 'Close route keypad'}
                    onClick={() => setIsKeypadOpen(false)}
                    style={{
                        padding: '0.2rem 0.45rem',
                        borderRadius: '6px',
                        color: 'var(--text-muted)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.2rem',
                        fontSize: '0.74rem',
                        fontWeight: 600,
                    }}
                >
                    <span>{isTC ? '完成' : 'Done'}</span>
                    <X size={14} />
                </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '0.45rem' }}>
                {/* Digits 1-9, C, 0, Backspace */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.32rem' }}>
                    {DIGITS.map((d) => {
                        const enabled = isDigitEnabled(d);
                        return (
                            <button
                                key={d}
                                type="button"
                                disabled={!enabled}
                                onClick={() => append(d)}
                                style={{
                                    ...baseKeyStyle,
                                    opacity: enabled ? 1 : 0.24,
                                    cursor: enabled ? 'pointer' : 'not-allowed',
                                }}
                            >
                                {d}
                            </button>
                        );
                    })}
                    <button
                        type="button"
                        aria-label={isTC ? '清除' : 'Clear'}
                        disabled={!searchQuery}
                        onClick={clear}
                        style={{
                            ...baseKeyStyle,
                            color: '#f87171',
                            fontSize: '0.86rem',
                            opacity: searchQuery ? 1 : 0.35,
                        }}
                    >
                        C
                    </button>
                    <button
                        type="button"
                        disabled={!isDigitEnabled('0')}
                        onClick={() => append('0')}
                        style={{
                            ...baseKeyStyle,
                            opacity: isDigitEnabled('0') ? 1 : 0.24,
                            cursor: isDigitEnabled('0') ? 'pointer' : 'not-allowed',
                        }}
                    >
                        0
                    </button>
                    <button
                        type="button"
                        aria-label={isTC ? '刪除' : 'Backspace'}
                        disabled={!searchQuery}
                        onClick={backspace}
                        style={{
                            ...baseKeyStyle,
                            color: 'var(--text-muted)',
                            opacity: searchQuery ? 1 : 0.35,
                        }}
                    >
                        <Delete size={17} />
                    </button>
                </div>

                {/* Dynamic valid next letters */}
                <div
                    style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, 1fr)',
                        gap: '0.32rem',
                        alignContent: 'start',
                        maxHeight: '188px',
                        overflowY: 'auto',
                    }}
                >
                    {letterList.map((letter) => {
                        const enabled = !hasCatalogData || validLetters.has(letter);
                        return (
                            <button
                                key={letter}
                                type="button"
                                disabled={!enabled}
                                onClick={() => append(letter)}
                                style={{
                                    ...baseKeyStyle,
                                    height: '40px',
                                    fontSize: '0.9rem',
                                    background: enabled ? 'rgba(59, 130, 246, 0.16)' : 'var(--keypad-key-bg)',
                                    borderColor: enabled ? 'rgba(59, 130, 246, 0.35)' : 'var(--border-color)',
                                    color: enabled ? 'var(--primary-color)' : 'var(--text-muted)',
                                    opacity: enabled ? 1 : 0.22,
                                    cursor: enabled ? 'pointer' : 'not-allowed',
                                }}
                            >
                                {letter}
                            </button>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
