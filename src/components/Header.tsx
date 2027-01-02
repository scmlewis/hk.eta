import { useEffect, useRef } from 'react';
import { Search, ChevronLeft, X, Grid3X3 } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { OPERATORS } from '../constants/operators';
import HkEtaIcon from './icons/HkEtaIcon';
import WeatherPill from './WeatherPill';

export default function Header() {
    const { language, setLanguage, currentTab, activeModeFilter, setSearchQuery, searchQuery, isKeypadOpen, setIsKeypadOpen, selectedStation, setSelectedStation, selectedBusRoute, previousBusRoute, setSelectedBusRoute, popBusRoute } = useAppStore();
    const headerRef = useRef<HTMLElement | null>(null);
    const isTC = language === 'TC';
    const isDetailView = Boolean(selectedStation || selectedBusRoute);
    const supportsKeypad = currentTab === 'TRANSIT' && activeModeFilter !== 'MTR' && activeModeFilter !== 'LRT';

    // Keep --app-header-height synced accurately across Transit, Detail, Settings & resizes
    useEffect(() => {
        const el = headerRef.current;
        if (!el) return;
        const update = () => {
            const h = Math.ceil(el.getBoundingClientRect().height);
            if (h > 0) {
                document.documentElement.style.setProperty('--app-header-height', `${h}px`);
            }
        };
        update();
        if (typeof ResizeObserver !== 'undefined') {
            const ro = new ResizeObserver(update);
            ro.observe(el);
            return () => ro.disconnect();
        }
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
    }, [isDetailView, currentTab]);

    const getHeaderSubtitle = (): string => {
        if (currentTab === 'PLAN') return isTC ? '行程規劃' : 'Plan';
        if (currentTab === 'NEARBY') return isTC ? '附近' : 'Nearby';
        if (currentTab === 'FAV') return isTC ? '收藏' : 'Fav';
        if (currentTab === 'SETTINGS') return isTC ? '設定' : 'Settings';
        if (activeModeFilter === 'ALL') return isTC ? '全部交通' : 'All Transit';
        if (activeModeFilter === 'BUS_ALL') return isTC ? '巴士' : 'Bus';
        const op = OPERATORS[activeModeFilter];
        if (!op) return isTC ? '全部交通' : 'All Transit';
        return isTC ? op.shortTc : op.shortEn;
    };

    const getSearchPlaceholder = (): string => {
        if (activeModeFilter === 'ALL') {
            return isTC ? '搜尋港鐵、輕鐵、巴士或小巴' : 'Search MTR, LRT, Bus, Minibus...';
        }
        if (activeModeFilter === 'BUS_ALL') {
            return isTC ? '搜尋巴士路線或目的地（九巴/城巴/嶼巴）' : 'Search Bus Route or Destination...';
        }
        if (activeModeFilter === 'MTR') {
            return isTC ? '搜尋港鐵車站' : 'Search MTR Station';
        }
        if (activeModeFilter === 'LRT') {
            return isTC ? '搜尋輕鐵路線/車站' : 'Search LRT Route/Station';
        }
        if (activeModeFilter === 'BUS') {
            return isTC ? '搜尋港鐵巴士路線' : 'Search MTR Bus Route';
        }
        if (activeModeFilter === 'CTB') {
            return isTC ? '搜尋城巴路線或目的地' : 'Search Citybus Route or Destination';
        }
        if (activeModeFilter === 'GMB') {
            return isTC ? '搜尋專線小巴路線或地區' : 'Search Minibus Route or Region';
        }
        if (activeModeFilter === 'NLB') {
            return isTC ? '搜尋嶼巴路線或目的地' : 'Search NLB Route or Destination';
        }
        return isTC ? '搜尋九巴/龍運路線或車站' : 'Search KMB / LWB Route or Stop';
    };

    const placeholder = getSearchPlaceholder();

    return (
        <header ref={headerRef} className="app-header" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    {isDetailView ? (
                        <button
                            type="button"
                            className="ios-pill-btn"
                            aria-label={isTC ? '返回' : 'Back'}
                            onClick={() => {
                                if (selectedStation) setSelectedStation(null);
                                else if (previousBusRoute) popBusRoute();
                                else if (selectedBusRoute) setSelectedBusRoute(null);
                            }}
                            style={{ padding: '0.42rem 0.85rem 0.42rem 0.55rem', gap: '0.25rem', fontSize: '0.92rem', fontWeight: 600, minHeight: '36px' }}
                        >
                            <ChevronLeft size={19} />
                            <span>{isTC ? '返回' : 'Back'}</span>
                        </button>
                    ) : (
                        <h1 className="logo-text"><HkEtaIcon size={22} />HK.ETA</h1>
                    )}
                    {!isDetailView && (
                        <>
                            <span style={{ height: '0.95rem', width: '1px', background: 'var(--border-color)' }}></span>
                            <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)', fontWeight: 600, letterSpacing: '-0.01em' }}>
                                {getHeaderSubtitle()}
                            </span>
                            <span className="live-dot" aria-label={isTC ? '即時數據' : 'Live data'} title={isTC ? '即時數據' : 'Live data'} style={{ marginLeft: '0.25rem' }} />
                        </>
                    )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <WeatherPill />
                    <button
                        type="button"
                        className="ios-pill-btn"
                        aria-label={isTC ? 'Switch to English' : '切換到繁體中文'}
                        onClick={() => setLanguage(language === 'EN' ? 'TC' : 'EN')}
                        style={{ height: '36px', minWidth: '36px', padding: '0 0.65rem', fontWeight: 700, fontSize: '0.82rem' }}
                    >
                        {isTC ? '繁' : 'EN'}
                    </button>
                </div>
            </div>

            {!isDetailView && currentTab === 'TRANSIT' && (
                <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', width: '100%' }}>
                        <div style={{ position: 'relative', flex: 1 }}>
                            <Search size={15} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                            <input
                                type="text"
                                className="ios-search-input"
                                aria-label={placeholder}
                                placeholder={placeholder}
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                style={{ padding: searchQuery ? '0.5rem 2.2rem 0.5rem 2.25rem' : '0.5rem 0.85rem 0.5rem 2.25rem' }}
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    aria-label={isTC ? '清除搜尋' : 'Clear search'}
                                    onClick={() => setSearchQuery('')}
                                    style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'var(--border-color)', border: 'none', color: 'var(--text-color)', width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', borderRadius: '50%' }}
                                >
                                    <X size={12} />
                                </button>
                            )}
                        </div>
                        {supportsKeypad && (
                            <button
                                type="button"
                                className="ios-pill-btn"
                                aria-label={isTC ? '開啟路線數字鍵盤' : 'Toggle route keypad'}
                                aria-pressed={isKeypadOpen}
                                onClick={() => setIsKeypadOpen(!isKeypadOpen)}
                                style={{
                                    height: '38px',
                                    width: '38px',
                                    borderRadius: '12px',
                                    borderColor: isKeypadOpen ? 'var(--primary-color)' : 'var(--border-color)',
                                    background: isKeypadOpen ? 'rgba(10, 132, 255, 0.18)' : 'var(--surface-card)',
                                    color: isKeypadOpen ? 'var(--primary-color)' : 'var(--text-muted)',
                                    flexShrink: 0,
                                }}
                            >
                                <Grid3X3 size={16} />
                            </button>
                        )}
                    </div>
                </>
            )}
        </header>
    );
}
