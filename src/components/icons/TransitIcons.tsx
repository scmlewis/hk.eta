import type { CSSProperties } from 'react';
import type { TransportMode } from '../../types/eta';
import { getContrastTextColor } from '../../utils/contrast';

export type ModeIconKey = TransportMode | 'ALL' | 'BUS_ALL';

/**
 * Bespoke Hong Kong transit mode glyphs with unmistakable silhouettes:
 * - MTR: symmetrical metro interchange emblem (tunnel arcs + vertical rail)
 * - LRT: Light Rail tram front with diamond overhead pantograph & headlights
 * - BUS / KMB / CTB / NLB / BUS_ALL: iconic HK double-decker bus profile
 * - GMB: HK 16-seat green minibus silhouette with roof stripe
 * - ALL: 4-node transit hub grid
 */
export function TransitModeIcon({
    mode,
    size = 16,
    color = 'currentColor',
    style,
}: {
    mode: ModeIconKey;
    size?: number;
    color?: string;
    style?: CSSProperties;
}) {
    const common = {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        xmlns: 'http://www.w3.org/2000/svg',
        'aria-hidden': true as const,
        style: { display: 'block', flexShrink: 0, ...style },
    };

    if (mode === 'MTR') {
        // Distinctive Hong Kong metro-style symmetrical arcs + centre vertical rail
        return (
            <svg {...common}>
                <circle cx="12" cy="12" r="9.75" stroke={color} strokeWidth="1.9" />
                <path d="M6.6 8.2C8.1 9.6 10 10.3 12 10.3C14 10.3 15.9 9.6 17.4 8.2" stroke={color} strokeWidth="2" strokeLinecap="round" />
                <path d="M6.6 15.8C8.1 14.4 10 13.7 12 13.7C14 13.7 15.9 14.4 17.4 15.8" stroke={color} strokeWidth="2" strokeLinecap="round" />
                <path d="M12 7.2V16.8" stroke={color} strokeWidth="2.1" strokeLinecap="round" />
            </svg>
        );
    }

    if (mode === 'LRT') {
        // Light Rail tram with overhead pantograph wire & dual headlights
        return (
            <svg {...common}>
                <path d="M8.5 3.2H15.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
                <path d="M12 3.2L10 5.8H14L12 3.2Z" stroke={color} strokeWidth="1.4" strokeLinejoin="round" />
                <rect x="5.5" y="6.2" width="13" height="12.3" rx="3" stroke={color} strokeWidth="1.9" />
                <rect x="8" y="8.6" width="8" height="4.4" rx="1" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.3" />
                <circle cx="9.2" cy="15.6" r="1.15" fill={color} />
                <circle cx="14.8" cy="15.6" r="1.15" fill={color} />
                <path d="M8.5 18.7L6.8 21.2M15.5 18.7L17.2 21.2" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
            </svg>
        );
    }

    if (mode === 'GMB') {
        // Hong Kong 16-seat minibus: compact rounded single-deck van with iconic roof cap
        return (
            <svg {...common}>
                <path d="M4 10.2C4 7.7 5.8 6 8.3 6H15.7C18.2 6 20 7.7 20 10.2V17C20 18.1 19.1 19 18 19H6C4.9 19 4 18.1 4 17V10.2Z" stroke={color} strokeWidth="1.9" />
                <path d="M6.5 6.3H17.5" stroke={color} strokeWidth="2.6" strokeLinecap="round" />
                <rect x="6.6" y="9" width="10.8" height="4.3" rx="1.1" fill={color} fillOpacity="0.2" stroke={color} strokeWidth="1.3" />
                <circle cx="8.2" cy="16" r="1.1" fill={color} />
                <circle cx="15.8" cy="16" r="1.1" fill={color} />
                <path d="M7.5 19V21M16.5 19V21" stroke={color} strokeWidth="2" strokeLinecap="round" />
            </svg>
        );
    }

    if (mode === 'BUS_ALL' || mode === 'BUS' || mode === 'KMB' || mode === 'CTB' || mode === 'NLB') {
        // Iconic Hong Kong Double-Decker Bus (upper + lower deck windows)
        return (
            <svg {...common}>
                <rect x="4.5" y="3.5" width="15" height="15.5" rx="2.8" stroke={color} strokeWidth="1.9" />
                {/* Upper deck window */}
                <rect x="7" y="5.8" width="10" height="3.6" rx="0.9" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.2" />
                {/* Lower deck windshield */}
                <rect x="7" y="11" width="10" height="3.2" rx="0.8" stroke={color} strokeWidth="1.2" />
                {/* Headlights */}
                <circle cx="8" cy="16.6" r="1" fill={color} />
                <circle cx="16" cy="16.6" r="1" fill={color} />
                {/* Wheels */}
                <path d="M7.5 19V21.2M16.5 19V21.2" stroke={color} strokeWidth="2.1" strokeLinecap="round" />
            </svg>
        );
    }

    // ALL: Transit network hub icon
    return (
        <svg {...common}>
            <circle cx="7" cy="7" r="2.75" stroke={color} strokeWidth="1.9" />
            <circle cx="17" cy="7" r="2.75" stroke={color} strokeWidth="1.9" />
            <circle cx="7" cy="17" r="2.75" stroke={color} strokeWidth="1.9" />
            <circle cx="17" cy="17" r="2.75" fill={color} />
            <path d="M9.8 7H14.2M7 9.8V14.2M17 9.8V14.2M9.8 17H14.2" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
        </svg>
    );
}

/**
 * Official-style HK MTR line roundel pill (e.g. KTL, TWL, ISL, SIL, TKL, TML, AEL, EAL).
 */
export function MtrLineBadge({
    lineCode,
    color,
    size = 'md',
}: {
    lineCode: string;
    color: string;
    size?: 'sm' | 'md';
}) {
    const textColor = getContrastTextColor(color);
    const isSmall = size === 'sm';
    return (
        <span
            style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: isSmall ? '34px' : '42px',
                height: isSmall ? '20px' : '26px',
                padding: isSmall ? '0 0.35rem' : '0 0.48rem',
                borderRadius: isSmall ? '6px' : '8px',
                background: color,
                color: textColor,
                fontSize: isSmall ? '0.66rem' : '0.74rem',
                fontWeight: 800,
                letterSpacing: '0.04em',
                lineHeight: 1,
                flexShrink: 0,
                boxShadow: `0 1px 4px ${color}40`,
            }}
        >
            {lineCode}
        </span>
    );
}

/**
 * Iconic HK Light Rail colored route shield (e.g. 505, 507, 614, 614P, 705, 751, 761P).
 * Uses solid route color + auto luminance contrast text so yellow/lime routes stay razor-sharp in Light Mode.
 */
export function LrtRouteBadge({
    routeNo,
    color,
    size = 'md',
}: {
    routeNo: string;
    color: string;
    size?: 'sm' | 'md' | 'lg';
}) {
    const textColor = getContrastTextColor(color);
    const padding = size === 'sm' ? '0.14rem 0.4rem' : size === 'lg' ? '0.28rem 0.65rem' : '0.2rem 0.52rem';
    const minWidth = size === 'sm' ? '38px' : size === 'lg' ? '56px' : '48px';
    const fontSize = size === 'sm' ? '0.72rem' : size === 'lg' ? '0.96rem' : '0.84rem';
    return (
        <span
            style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minWidth,
                padding,
                borderRadius: '999px',
                background: color,
                color: textColor,
                fontSize,
                fontWeight: 900,
                letterSpacing: '0.01em',
                fontVariantNumeric: 'tabular-nums',
                lineHeight: 1.15,
                flexShrink: 0,
                border: textColor === '#0f172a' ? '1px solid rgba(15, 23, 42, 0.18)' : '1px solid rgba(255, 255, 255, 0.16)',
                boxShadow: `0 1px 4px ${color}38`,
            }}
        >
            {routeNo}
        </span>
    );
}

/**
 * Circular Hong Kong MTR / Light Rail platform number badge (e.g. ① ② ③ ④).
 */
export function PlatformBadge({
    platform,
    color,
    size = 'md',
}: {
    platform: string | number;
    color: string;
    size?: 'sm' | 'md';
}) {
    const textColor = getContrastTextColor(color);
    const dim = size === 'sm' ? '20px' : '26px';
    return (
        <span
            aria-hidden="true"
            style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: dim,
                height: dim,
                borderRadius: '50%',
                background: color,
                color: textColor,
                fontSize: size === 'sm' ? '0.7rem' : '0.82rem',
                fontWeight: 900,
                fontVariantNumeric: 'tabular-nums',
                lineHeight: 1,
                flexShrink: 0,
                border: textColor === '#0f172a' ? '1px solid rgba(15, 23, 42, 0.18)' : 'none',
            }}
        >
            {platform}
        </span>
    );
}

/**
 * Visual Light Rail train car-length diagram: clearly renders 1 single car vs 2 coupled cars.
 */
export function TrainCarDiagram({ count, isTC }: { count: number; isTC: boolean }) {
    const cars = Math.min(2, Math.max(1, Number(count || 1)));
    const label = isTC ? `${cars} 卡列車` : `${cars} ${cars === 1 ? 'car' : 'cars'}`;
    return (
        <span
            aria-label={label}
            title={label}
            style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '0.7rem',
                fontWeight: 700,
                color: 'var(--text-muted)',
                background: 'var(--drawer-bg)',
                padding: '2px 7px',
                borderRadius: '999px',
                border: '1px solid var(--border-color)',
                lineHeight: 1,
            }}
        >
            <svg
                width={cars === 2 ? 28 : 16}
                height={12}
                viewBox={cars === 2 ? '0 0 28 12' : '0 0 16 12'}
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
                style={{ display: 'block' }}
            >
                {/* Car 1 */}
                <rect x="0.75" y="1.5" width="12" height="7" rx="2" stroke="currentColor" strokeWidth="1.4" />
                <rect x="2.6" y="3.3" width="3.2" height="2.4" rx="0.5" fill="currentColor" />
                <rect x="7.4" y="3.3" width="3.2" height="2.4" rx="0.5" fill="currentColor" />
                <circle cx="3.8" cy="10.2" r="1.1" fill="currentColor" />
                <circle cx="9.8" cy="10.2" r="1.1" fill="currentColor" />
                {/* Coupler + Car 2 */}
                {cars === 2 && (
                    <>
                        <line x1="12.75" y1="5.2" x2="15.25" y2="5.2" stroke="currentColor" strokeWidth="1.5" />
                        <rect x="15.25" y="1.5" width="12" height="7" rx="2" stroke="currentColor" strokeWidth="1.4" />
                        <rect x="17.1" y="3.3" width="3.2" height="2.4" rx="0.5" fill="currentColor" />
                        <rect x="21.9" y="3.3" width="3.2" height="2.4" rx="0.5" fill="currentColor" />
                        <circle cx="18.3" cy="10.2" r="1.1" fill="currentColor" />
                        <circle cx="24.3" cy="10.2" r="1.1" fill="currentColor" />
                    </>
                )}
            </svg>
            <span>{cars}</span>
        </span>
    );
}
