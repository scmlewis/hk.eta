import { Suspense, lazy, useEffect, useRef } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import Header from './components/Header';
import BottomNav from './components/Tabs';
import StationPicker from './components/StationPicker';
import BusRouteView from './components/BusRouteView';
import NearbyView from './components/NearbyView';
import About from './components/About';
import RouteKeypad from './components/RouteKeypad';
import PinnedEtaBar from './components/PinnedEtaBar';
import WeatherAlertBanner from './components/WeatherAlertBanner';
import SEO from './components/SEO';
import { TAB_SEO } from './config/seo';
import { useAppStore } from './store/useAppStore';
import { buildDeepLinkQuery, resolveDeepLink } from './utils/deepLink';
import './App.css';

const PlannerView = lazy(() => import('./components/PlannerView'));

const FONT_SIZE_MAP: Record<string, string> = {
  small: '14px',
  default: '16px',
  large: '18px',
};

function App() {
  const {
    currentTab,
    activeModeFilter,
    selectedStation,
    selectedBusRoute,
    setSelectedStation,
    setSelectedBusRoute,
    isKeypadOpen,
    fontSize,
    theme,
    language,
  } = useAppStore();

  const deepLinkInitializedRef = useRef(false);

  // Hydrate initial view from URL query parameters (?mtr=..., ?lrt=..., ?bus=...)
  useEffect(() => {
    const search = window.location.search;
    if (!search || search === '?') {
      deepLinkInitializedRef.current = true;
      return;
    }
    let cancelled = false;
    resolveDeepLink(search)
      .then((target) => {
        if (cancelled) return;
        if (target?.station) {
          setSelectedStation(target.station);
        } else if (target?.busRoute) {
          setSelectedBusRoute(target.busRoute);
        }
      })
      .finally(() => {
        if (!cancelled) deepLinkInitializedRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [setSelectedStation, setSelectedBusRoute]);

  // Keep URL query parameters cleanly in sync for sharing & bookmarking
  useEffect(() => {
    if (!deepLinkInitializedRef.current) return;
    const nextQuery = buildDeepLinkQuery({ selectedStation, selectedBusRoute });
    const nextUrl = `${window.location.pathname}${nextQuery}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      try {
        window.history.replaceState(null, '', nextUrl);
      } catch {
        // ignore history API errors in restricted environments
      }
    }
  }, [selectedStation, selectedBusRoute]);

  useEffect(() => {
    document.documentElement.style.fontSize = FONT_SIZE_MAP[fontSize] ?? FONT_SIZE_MAP.default;
  }, [fontSize]);

  useEffect(() => {
    const applyTheme = () => {
      if (theme === 'auto') {
        const prefersLight =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-color-scheme: light)').matches;
        document.documentElement.dataset.theme = prefersLight ? 'light' : 'dark';
      } else {
        document.documentElement.dataset.theme = theme;
      }
    };
    applyTheme();
    if (theme === 'auto' && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-color-scheme: light)');
      mq.addEventListener?.('change', applyTheme);
      return () => mq.removeEventListener?.('change', applyTheme);
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language === 'TC' ? 'zh-Hant' : 'en';
  }, [language]);

  // Reset scroll position when switching top-level tabs so content never starts hidden beneath Header / PinnedEtaBar
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [currentTab]);

  const seoKey = currentTab === 'TRANSIT' && activeModeFilter !== 'ALL' ? activeModeFilter : currentTab;
  const tabSeo = TAB_SEO[seoKey] ?? TAB_SEO.TRANSIT;
  const langKey = language === 'TC' ? 'tc' : 'en';

  const renderContent = () => {
    if (selectedStation) return <StationPicker currentTab={currentTab} />;
    if (selectedBusRoute) return <BusRouteView route={selectedBusRoute} />;
    if (currentTab === 'SETTINGS') return <About />;
    if (currentTab === 'NEARBY') return <NearbyView />;
    if (currentTab === 'PLAN') {
      return (
        <Suspense
          fallback={
            <div className="glass-card" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
              {language === 'TC' ? '正在載入行程規劃...' : 'Loading planner...'}
            </div>
          }
        >
          <PlannerView />
        </Suspense>
      );
    }

    return (
      <StationPicker currentTab={currentTab} />
    );
  };

  const showKeypad = isKeypadOpen && !selectedStation && !selectedBusRoute && currentTab === 'TRANSIT';

  return (
    <HelmetProvider>
      <SEO title={tabSeo[langKey].title.replace(/ \| HK\.ETA$/, '')} description={tabSeo[langKey].description} />
      <Header />
      <WeatherAlertBanner />
      <PinnedEtaBar />
      <main className="content" style={showKeypad ? { paddingBottom: '18.5rem' } : undefined}>
        {renderContent()}
      </main>
      {showKeypad ? <RouteKeypad /> : <BottomNav />}
    </HelmetProvider>
  )
}

export default App
