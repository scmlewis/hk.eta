import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
    children: ReactNode;
    fallbackTitle?: string;
}

interface ErrorBoundaryState {
    hasError: boolean;
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
    state: ErrorBoundaryState = { hasError: false };

    static getDerivedStateFromError(): ErrorBoundaryState {
        return { hasError: true };
    }

    componentDidCatch(error: Error, info: ErrorInfo) {
        console.error('Unhandled UI error:', error, info.componentStack);
    }

    private handleReload = () => {
        window.location.reload();
    };

    private handleResetAndReload = () => {
        try {
            window.localStorage.removeItem('hk-eta-storage');
            window.localStorage.removeItem('train-eta-storage');
        } catch {
            // ignore storage access errors
        }
        window.location.href = window.location.pathname;
    };

    render() {
        if (!this.state.hasError) {
            return this.props.children;
        }

        return (
            <div
                role="alert"
                style={{
                    minHeight: '100vh',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1.5rem',
                    background: 'var(--bg-color, #0b0f1a)',
                    color: 'var(--text-color, #f1f5f9)',
                    fontFamily: 'system-ui, -apple-system, sans-serif',
                }}
            >
                <div
                    style={{
                        maxWidth: '380px',
                        width: '100%',
                        padding: '1.5rem',
                        borderRadius: '14px',
                        border: '1px solid var(--border-color, rgba(255,255,255,0.12))',
                        background: 'var(--card-bg, rgba(15,23,42,0.85))',
                        textAlign: 'center',
                    }}
                >
                    <h1 style={{ fontSize: '1.15rem', margin: '0 0 0.5rem' }}>
                        {this.props.fallbackTitle ?? 'Something went wrong'}
                    </h1>
                    <p style={{ fontSize: '0.88rem', opacity: 0.8, margin: '0 0 1.25rem', lineHeight: 1.5 }}>
                        HK.ETA hit an unexpected error. Try reloading, or reset saved data if the problem persists.
                    </p>
                    <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                        <button
                            type="button"
                            onClick={this.handleReload}
                            style={{
                                padding: '0.55rem 1rem',
                                borderRadius: '8px',
                                border: 'none',
                                background: '#38bdf8',
                                color: '#0b0f1a',
                                fontWeight: 600,
                                cursor: 'pointer',
                            }}
                        >
                            Reload
                        </button>
                        <button
                            type="button"
                            onClick={this.handleResetAndReload}
                            style={{
                                padding: '0.55rem 1rem',
                                borderRadius: '8px',
                                border: '1px solid rgba(255,255,255,0.2)',
                                background: 'transparent',
                                color: 'inherit',
                                cursor: 'pointer',
                            }}
                        >
                            Reset saved data
                        </button>
                    </div>
                </div>
            </div>
        );
    }
}
