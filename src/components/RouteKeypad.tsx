import { Delete } from 'lucide-react';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const HK_LETTERS = ['A', 'B', 'C', 'E', 'H', 'K', 'M', 'N', 'P', 'R', 'S', 'T', 'W', 'X'];

interface RouteKeypadProps {
    value: string;
    onChange: (next: string) => void;
    isTC: boolean;
}

export default function RouteKeypad({ value, onChange, isTC }: RouteKeypadProps) {
    const append = (ch: string) => onChange(`${value}${ch}`);
    const backspace = () => onChange(value.slice(0, -1));
    const clear = () => onChange('');

    const keyStyle: React.CSSProperties = {
        height: '38px',
        borderRadius: '8px',
        background: 'rgba(255,255,255,0.06)',
        border: '1px solid rgba(255,255,255,0.09)',
        color: 'white',
        fontWeight: 700,
        fontSize: '0.95rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
    };

    return (
        <div
            role="group"
            aria-label={isTC ? '巴士路線數字鍵盤' : 'Bus route keypad'}
            className="animate-fade-in"
            style={{
                display: 'grid',
                gridTemplateColumns: '1.35fr 1fr',
                gap: '0.45rem',
                padding: '0.5rem',
                borderRadius: '12px',
                background: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(255,255,255,0.1)',
            }}
        >
            {/* Digits 1-9, C, 0, Backspace */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.32rem' }}>
                {DIGITS.map((d) => (
                    <button key={d} type="button" onClick={() => append(d)} style={keyStyle}>
                        {d}
                    </button>
                ))}
                <button
                    type="button"
                    aria-label={isTC ? '清除' : 'Clear'}
                    onClick={clear}
                    style={{ ...keyStyle, color: '#fca5a5', fontSize: '0.82rem' }}
                >
                    C
                </button>
                <button type="button" onClick={() => append('0')} style={keyStyle}>
                    0
                </button>
                <button
                    type="button"
                    aria-label={isTC ? '刪除' : 'Backspace'}
                    onClick={backspace}
                    style={{ ...keyStyle, color: 'var(--text-muted)' }}
                >
                    <Delete size={16} />
                </button>
            </div>

            {/* Common HK bus route letters */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.32rem' }}>
                {HK_LETTERS.map((letter) => (
                    <button
                        key={letter}
                        type="button"
                        onClick={() => append(letter)}
                        style={{
                            ...keyStyle,
                            height: '30px',
                            fontSize: '0.82rem',
                            background: 'rgba(59, 130, 246, 0.1)',
                            borderColor: 'rgba(59, 130, 246, 0.22)',
                            color: '#bfdbfe',
                        }}
                    >
                        {letter}
                    </button>
                ))}
            </div>
        </div>
    );
}
