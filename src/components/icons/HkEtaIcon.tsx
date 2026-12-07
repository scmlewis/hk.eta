export default function HkEtaIcon({ size = 24, className = '' }: { size?: number; className?: string }) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 32 32"
            width={size}
            height={size}
            fill="none"
            className={className}
            aria-hidden="true"
        >
            <defs>
                <linearGradient id="hk-eta-grad" x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#38bdf8" />
                    <stop offset="100%" stopColor="#3b82f6" />
                </linearGradient>
            </defs>
            {/* Rounded dark badge */}
            <rect x="2" y="2" width="28" height="28" rx="8" fill="#0f172a" stroke="url(#hk-eta-grad)" strokeWidth="2" />
            {/* Stylized H / transit interchange tracks */}
            <path d="M10 9.5 V22.5" stroke="url(#hk-eta-grad)" strokeWidth="3" strokeLinecap="round" />
            <path d="M22 9.5 V22.5" stroke="url(#hk-eta-grad)" strokeWidth="3" strokeLinecap="round" />
            <path d="M10 16 H22" stroke="#e2e8f0" strokeWidth="2.6" strokeLinecap="round" />
            {/* Interchange live pulse node */}
            <circle cx="16" cy="16" r="2.75" fill="#10b981" />
        </svg>
    );
}
