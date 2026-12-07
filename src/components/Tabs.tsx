import { Compass, MapPin, Star } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { TabId } from '../store/useAppStore';
import type { IconComp } from '../types/ui';
import AboutIcon from './icons/AboutIcon';

export default function Tabs() {
    const { currentTab, setTab, language, favoriteStations } = useAppStore();
    const isTC = language === 'TC';

    const tabs: { id: TabId; label: string; icon: IconComp; color: string }[] = [
        { id: 'TRANSIT', label: isTC ? '路線' : 'Routes', icon: Compass, color: 'var(--primary-color)' },
        { id: 'NEARBY', label: isTC ? '附近' : 'Nearby', icon: MapPin, color: '#38bdf8' },
        { id: 'FAV', label: isTC ? '收藏' : 'Fav', icon: Star, color: '#f59e0b' },
        { id: 'SETTINGS', label: isTC ? '更多' : 'More', icon: AboutIcon, color: 'var(--text-muted)' },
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
                                    position: 'absolute', top: '-4px', right: '-6px',
                                    fontSize: '0.6rem', fontWeight: 700, lineHeight: 1,
                                    background: tab.color, color: '#000', borderRadius: '50%',
                                    width: '14px', height: '14px', display: 'flex',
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
