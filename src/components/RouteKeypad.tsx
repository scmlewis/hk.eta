import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Delete } from 'lucide-react';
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

function vibrateTap() {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
            navigator.vibrate(8);
        } catch {
            // ignore unsupported haptic calls
        }
    }
}

export default function RouteKeypad() {
    const {
        language,
        activeModeFilter,
        keypadLayout,
        setKeypadLayout,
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

    // Show ONLY valid next letters (spacious 2-column grid, zero scrolling through dead keys!)
    const activeLetters = useMemo(() => {
        if (!hasCatalogData) return FALLBACK_LETTERS;
        return Array.from(validLetters).sort();
    }, [hasCatalogData, validLetters]);

    const append = (ch: string) => {
        vibrateTap();
        setSearchQuery(`${searchQuery}${ch}`);
    };
    const backspace = () => {
        vibrateTap();
        setSearchQuery(searchQuery.slice(0, -1));
    };
    const clear = () => {
        vibrateTap();
        setSearchQuery('');
    };

    const digitKeyStyle: React.CSSProperties = {
        height: '48px',
        borderRadius: '11px',
        background: 'var(--keypad-key-bg)',
        border: '1px solid var(--border-color)',
        color: 'var(--text-color)',
        fontWeight: 700,
        fontSize: '1.15rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'opacity 0.12s, transform 0.08s',
        userSelect: 'none',
    };

    return (
        <div
            role="region"
            aria-label={isTC ? '巴士路線數字鍵盤' : 'Bus route keypad'}
            className="route-keypad-dock animate-fade-in"
            style={{
                position: 'fixed',
                bottom: 0,
                left: 0,
                right: 0,
                margin: '0 auto',
                maxWidth: '520px',
                zIndex: 1000,
                padding: '0.55rem 0.7rem calc(0.75rem + env(safe-area-inset-bottom))',
                borderRadius: '18px 18px 0 0',
                background: 'var(--nav-bg)',
                backdropFilter: 'blur(20px)',
                WebkitBackdropFilter: 'blur(20px)',
                borderTop: '1px solid var(--border-color)',
                boxShadow: '0 -8px 32px rgba(0, 0, 0, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
            }}
        >
            {/* Native-style top utility strip */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', padding: '0 0.15rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                    <span
                        style={{
                            fontSize: '0.92rem',
                            fontWeight: 800,
                            color: searchQuery.trim() ? 'var(--primary-color)' : 'var(--text-muted)',
                            letterSpacing: '0.03em',
                        }}
                    >
                        {searchQuery.trim() ? searchQuery.toUpperCase() : (isTC ? '輸入路線' : 'Route No.')}
                    </span>
                    {hasCatalogData && searchQuery.trim() && (
                        <span
                            style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                padding: '0.1rem 0.45rem',
                                borderRadius: '999px',
                                background: matchCount > 0 ? 'rgba(59, 130, 246, 0.15)' : 'rgba(239, 68, 68, 0.14)',
                                color: matchCount > 0 ? 'var(--primary-color)' : 'var(--badge-kmb-text)',
                            }}
                        >
                            {isTC ? `${matchCount} 條` : `${matchCount}`}
                        </span>
                    )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                    <button
                        type="button"
                        aria-label={isTC ? '切換鍵盤排列' : 'Switch keypad layout'}
                        onClick={() => setKeypadLayout(keypadLayout === 'phone' ? 'calc' : 'phone')}
                        style={{
                            padding: '0.24rem 0.5rem',
                            borderRadius: '7px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--keypad-key-bg)',
                            color: 'var(--text-muted)',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                        }}
                    >
                        {keypadLayout === 'phone' ? '1-2-3' : '7-8-9'}
                    </button>
                    <button
                        type="button"
                        aria-label={isTC ? '收起路線鍵盤' : 'Dismiss route keypad'}
                        onClick={() => setIsKeypadOpen(false)}
                        style={{
                            padding: '0.24rem 0.58rem',
                            borderRadius: '7px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--keypad-key-bg)',
                            color: 'var(--text-color)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.2rem',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                        }}
                    >
                        <span>{isTC ? '完成' : 'Done'}</span>
                        <ChevronDown size={14} />
                    </button>
                </div>
            </div>

            {/* Spacious 3x4 Numeric Pad (Left) + Wide 2-Column Valid Letter Pad (Right) */}
            <div style={{ display: 'grid', gridTemplateColumns: '1.7fr 1fr', gap: '0.5rem' }}>
                {/* Digits 1-9, C, 0, Backspace */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.38rem' }}>
                    {DIGITS.map((d) => {
                        const enabled = isDigitEnabled(d);
                        return (
                            <button
                                key={d}
                                type="button"
                                disabled={!enabled}
                                onClick={() => append(d)}
                                style={{
                                    ...digitKeyStyle,
                                    opacity: enabled ? 1 : 0.22,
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
                            ...digitKeyStyle,
                            color: 'var(--badge-kmb-text)',
                            fontSize: '0.92rem',
                            opacity: searchQuery ? 1 : 0.3,
                        }}
                    >
                        C
                    </button>
                    <button
                        type="button"
                        disabled={!isDigitEnabled('0')}
                        onClick={() => append('0')}
                        style={{
                            ...digitKeyStyle,
                            opacity: isDigitEnabled('0') ? 1 : 0.22,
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
                            ...digitKeyStyle,
                            color: 'var(--text-muted)',
                            opacity: searchQuery ? 1 : 0.3,
                        }}
                    >
                        <Delete size={19} />
                    </button>
                </div>

                {/* Wide 2-column valid next letters with subtle scroll-more cue */}
                <div style={{ position: 'relative', maxHeight: '210px' }}>
                    <div
                        style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(2, 1fr)',
                            gap: '0.38rem',
                            alignContent: 'start',
                            maxHeight: '210px',
                            overflowY: 'auto',
                            paddingRight: '1px',
                            paddingBottom: activeLetters.length > 8 ? '1.1rem' : 0,
                        }}
                    >
                        {activeLetters.length > 0 ? (
                            activeLetters.map((letter) => (
                                <button
                                    key={letter}
                                    type="button"
                                    onClick={() => append(letter)}
                                    style={{
                                        ...digitKeyStyle,
                                        height: '48px',
                                        fontSize: '1rem',
                                        background: 'rgba(59, 130, 246, 0.14)',
                                        borderColor: 'rgba(59, 130, 246, 0.35)',
                                        color: 'var(--primary-color)',
                                    }}
                                >
                                    {letter}
                                </button>
                            ))
                        ) : (
                            <div
                                style={{
                                    gridColumn: '1 / -1',
                                    height: '210px',
                                    borderRadius: '11px',
                                    border: '1px dashed var(--border-color)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    textAlign: 'center',
                                    padding: '0.5rem',
                                    fontSize: '0.74rem',
                                    color: 'var(--text-muted)',
                                    opacity: 0.75,
                                }}
                            >
                                {isTC ? '無適用字母' : 'No letter suffix'}
                            </div>
                        )}
                    </div>
                    {activeLetters.length > 8 && (
                        <div
                            aria-hidden="true"
                            style={{
                                position: 'absolute',
                                left: 0,
                                right: 0,
                                bottom: 0,
                                height: '24px',
                                pointerEvents: 'none',
                                background: 'linear-gradient(to bottom, transparent, var(--nav-bg))',
                                display: 'flex',
                                alignItems: 'flex-end',
                                justifyContent: 'center',
                            }}
                        >
                            <ChevronDown size={13} style={{ color: 'var(--text-muted)', opacity: 0.8 }} />
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
