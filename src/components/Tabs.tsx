import { Compass, MapPin, Route, Star } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { TabId } from '../store/useAppStore';
import type { IconComp } from '../types/ui';
import AboutIcon from './icons/AboutIcon';

export default function Tabs() {
    const { currentTab, setTab, language, favoriteStations } = useAppStore();
    const isTC = language === 'TC';

    const tabs: { id: TabId; label: string; icon: IconComp; color: string }[] = [
        { id: 'TRANSIT', label: isTC ? '路線' : 'Routes', icon: Compass, color: 'var(--primary-color)' },
        { id: 'PLAN', label: isTC ? '規劃' : 'Plan', icon: Route, color: '#30d158' },
        { id: 'NEARBY', label: isTC ? '附近' : 'Nearby', icon: MapPin, color: '#38bdf8' },
        { id: 'FAV', label: isTC ? '收藏' : 'Fav', icon: Star, color: '#ff9f0a' },
        { id: 'SETTINGS', label: isTC ? '更多' : 'More', icon: AboutIcon, color: 'var(--text-color)' },
    ];

    return (
        <nav className="bottom-nav" aria-label={isTC ? '主導覽' : 'Main navigation'}>
            {tabs.map(tab => {
                const isActive = currentTab === tab.id;
                const Icon = tab.icon;

                return (
                    <button
                        key={tab.id}
                        type="button"
                        className={`nav-btn ${isActive ? 'active' : ''}`}
                        onClick={() => setTab(tab.id)}
                        aria-current={isActive ? 'page' : undefined}
                        style={{
                            color: isActive ? tab.color : 'var(--text-muted)'
                        }}
                    >
                        <div style={{ position: 'relative' }}>
                            <Icon size={20} className="nav-icon" />
                            {tab.id === 'FAV' && favoriteStations.length > 0 && (
                                <span style={{
                                    position: 'absolute', top: '-4px', right: '-7px',
                                    fontSize: '0.6rem', fontWeight: 800, lineHeight: 1,
                                    fontVariantNumeric: 'tabular-nums',
                                    background: tab.color, color: '#09090b', borderRadius: '999px',
                                    minWidth: '15px', height: '15px', padding: '0 3px', display: 'flex',
                                    alignItems: 'center', justifyContent: 'center',
                                }}>
                                    {favoriteStations.length}
                                </span>
                            )}
                        </div>
                        <span className="nav-label">{tab.label}</span>
                    </button>
                );
            })}
        </nav>
    );
}
