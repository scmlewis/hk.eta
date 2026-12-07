import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Station, TransportMode } from '../types/eta';
import type { NearbyStationGroups } from '../utils/geolocation';

export type TabId = 'TRANSIT' | 'NEARBY' | 'FAV' | 'SETTINGS';

export type ModeFilter = 'ALL' | 'BUS_ALL' | TransportMode;

export type FontSize = 'small' | 'default' | 'large';

export interface ActiveBusRoute {
    mode: 'KMB' | 'CTB' | 'GMB' | 'NLB' | 'BUS';
    route: string;
    bound?: 'O' | 'I';
    serviceType?: string;
    origEn?: string;
    origTc?: string;
    destEn?: string;
    destTc?: string;
    gmbRegion?: 'HKI' | 'KLN' | 'NT';
    gmbRouteId?: number;
    gmbRouteSeq?: number;
    nlbRouteId?: string;
    mtrBusDir?: string;
    isCircular?: boolean;
    isJointKmbCtb?: boolean;
    initialStopId?: string;
}

/** Bump whenever persisted state needs a migration. */
export const PERSIST_VERSION = 4;

// Station codes that were replaced in the MTR feed. Persisted favourites and the
// last selected station may still carry the old ids, so map them on rehydrate.
const RETIRED_MTR_STATION_IDS: Record<string, string> = {
    PEK: 'PRE',
    SAW: 'SWH',
    LUM: 'LOP',
    SHF: 'SHM',
};

const LEGACY_MODE_TABS = new Set<string>(['MTR', 'LRT', 'BUS', 'KMB', 'CTB', 'GMB', 'NLB']);

export function getStationFavoriteKey(station: Station): string {
    if (station.mode === 'KMB' || station.mode === 'CTB') {
        return `${station.mode}:${station.id}:${station.line ?? ''}:${station.bound ?? ''}:${station.serviceType ?? ''}`;
    }
    if (station.mode === 'GMB') {
        return `${station.mode}:${station.gmbRouteId ?? station.id}:${station.gmbRouteSeq ?? ''}:${station.gmbStopSeq ?? ''}`;
    }
    if (station.mode === 'NLB') {
        return `${station.mode}:${station.nlbRouteId ?? ''}:${station.id}`;
    }
    return `${station.mode}:${station.id}`;
}

function migrateStation(station: Station | null | undefined): Station | null | undefined {
    if (!station) return station;
    const newId = RETIRED_MTR_STATION_IDS[station.id];
    return newId ? { ...station, id: newId } : station;
}

/** Maps persisted state written by an older app version onto the current schema. */
export function migratePersistedState(persistedState: unknown): unknown {
    if (!persistedState || typeof persistedState !== 'object') return persistedState;

    const state = persistedState as Record<string, unknown>;
    const next: Record<string, unknown> = { ...state };

    // Migrate legacy operator-only tabs ('MTR' | 'LRT' | 'BUS') into TRANSIT + activeModeFilter
    if (typeof state.currentTab === 'string' && LEGACY_MODE_TABS.has(state.currentTab)) {
        const legacy = state.currentTab;
        next.activeModeFilter = (legacy === 'BUS' || legacy === 'KMB' || legacy === 'CTB' || legacy === 'NLB')
            ? 'BUS_ALL'
            : (legacy as ModeFilter);
        next.currentTab = 'TRANSIT';
    } else if (
        typeof state.activeModeFilter === 'string' &&
        (state.activeModeFilter === 'BUS' || state.activeModeFilter === 'KMB' || state.activeModeFilter === 'CTB' || state.activeModeFilter === 'NLB')
    ) {
        next.activeModeFilter = 'BUS_ALL';
    }

    if ('selectedStation' in state) {
        const migrated = migrateStation(state.selectedStation as Station | null | undefined);
        next.selectedStation = migrated ?? null;
    }

    if (Array.isArray(state.favoriteStations)) {
        const seen = new Set<string>();
        next.favoriteStations = state.favoriteStations
            .map(s => migrateStation(s as Station))
            .filter((s): s is Station => {
                if (!s) return false;
                const key = getStationFavoriteKey(s);
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
    }

    return next;
}

interface AppState {
    currentTab: TabId;
    activeModeFilter: ModeFilter;
    language: 'EN' | 'TC';
    fontSize: FontSize;
    searchQuery: string;
    selectedStation: Station | null;
    selectedBusRoute: ActiveBusRoute | null;
    returnAnchorGroupKey: string | null;
    favoriteStations: Station[];
    // Geolocation state (not persisted)
    nearbyStations: NearbyStationGroups | null;
    isLocating: boolean;
    locationError: string | null;
    isBottomSheetOpen: boolean;
    setTab: (tab: TabId) => void;
    setModeFilter: (mode: ModeFilter) => void;
    setLanguage: (lang: 'EN' | 'TC') => void;
    setFontSize: (size: FontSize) => void;
    setSearchQuery: (query: string) => void;
    setSelectedStation: (station: Station | null) => void;
    setSelectedBusRoute: (route: ActiveBusRoute | null) => void;
    setReturnAnchorGroupKey: (groupKey: string | null) => void;
    toggleFavorite: (station: Station) => void;
    setNearbyStations: (stations: NearbyStationGroups | null) => void;
    setIsLocating: (locating: boolean) => void;
    setLocationError: (error: string | null) => void;
    clearNearbyStations: () => void;
    setIsBottomSheetOpen: (open: boolean) => void;
}

// Seamlessly preserve saved favorites/preferences when migrating from Train.ETA to HK.ETA
if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
        if (!window.localStorage.getItem('hk-eta-storage')) {
            const legacy = window.localStorage.getItem('train-eta-storage');
            if (legacy) window.localStorage.setItem('hk-eta-storage', legacy);
        }
    } catch {
        // ignore storage access restrictions
    }
}

export const useAppStore = create<AppState>()(
    persist(
        (set) => ({
            currentTab: 'TRANSIT',
            activeModeFilter: 'MTR',
            language: 'EN',
            fontSize: 'default',
            searchQuery: '',
            selectedStation: null,
            selectedBusRoute: null,
            returnAnchorGroupKey: null,
            favoriteStations: [],
            nearbyStations: null,
            isLocating: false,
            locationError: null,
            isBottomSheetOpen: false,
            setTab: (tab) => set((state) => ({
                currentTab: tab,
                searchQuery: '',
                selectedStation: null,
                selectedBusRoute: null,
                returnAnchorGroupKey: null,
                nearbyStations: tab === 'NEARBY' ? state.nearbyStations : null,
                locationError: null,
            })),
            setModeFilter: (mode) => set({
                activeModeFilter: mode,
                selectedStation: null,
                selectedBusRoute: null,
                returnAnchorGroupKey: null,
            }),
            setLanguage: (lang) => set({ language: lang }),
            setFontSize: (size) => set({ fontSize: size }),
            setSearchQuery: (query) => set({ searchQuery: query }),
            setSelectedStation: (station) => set({ selectedStation: station }),
            setSelectedBusRoute: (route) => set({ selectedBusRoute: route }),
            setReturnAnchorGroupKey: (groupKey) => set({ returnAnchorGroupKey: groupKey }),
            toggleFavorite: (station) => set((state) => {
                const targetKey = getStationFavoriteKey(station);
                const isFavorite = state.favoriteStations.some(s => getStationFavoriteKey(s) === targetKey);
                if (isFavorite) {
                    return {
                        favoriteStations: state.favoriteStations.filter(s => getStationFavoriteKey(s) !== targetKey)
                    };
                }
                return {
                    favoriteStations: [...state.favoriteStations, station]
                };
            }),
            setNearbyStations: (stations) => set({ nearbyStations: stations, isLocating: false, locationError: null }),
            setIsLocating: (locating) => set({ isLocating: locating, locationError: null }),
            setLocationError: (error) => set({ locationError: error, isLocating: false }),
            clearNearbyStations: () => set({ nearbyStations: null, locationError: null }),
            setIsBottomSheetOpen: (open) => set({ isBottomSheetOpen: open }),
        }),
        {
            name: 'hk-eta-storage',
            version: PERSIST_VERSION,
            migrate: (persistedState) => migratePersistedState(persistedState) as AppState,
            // Only persist user preferences and favourites — not ephemeral location state
            partialize: (state) => ({
                currentTab: state.currentTab,
                activeModeFilter: state.activeModeFilter,
                language: state.language,
                fontSize: state.fontSize,
                favoriteStations: state.favoriteStations,
                selectedStation: state.selectedStation,
            }),
        }
    )
);
