import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Station, TransportMode } from '../types/eta';
import type { NearbyStationGroups } from '../utils/geolocation';
import type { NearbyBusRouteItem } from '../services/nearbyBusRoutes';
import type { PlannerPlace } from '../services/plannerPlaces';
import type { PlannerSortMode } from '../services/plannerCore';

export type TabId = 'TRANSIT' | 'PLAN' | 'NEARBY' | 'FAV' | 'SETTINGS';

export type ModeFilter = 'ALL' | 'BUS_ALL' | TransportMode;

export type FontSize = 'small' | 'default' | 'large';

export type ThemeMode = 'dark' | 'light' | 'auto';

export type EtaFormat = 'relative' | 'clock' | 'both';

export type KeypadLayout = 'phone' | 'calc';

export type NearbyRadiusKm = 0.1 | 0.25 | 0.5 | 1;

export type FavGroup = 'ALL' | 'MORNING' | 'HOME';

export type NearbyModeFilter = 'ALL' | 'MTR' | 'LRT' | 'BUS';

export interface RecentItem {
    id: string;
    kind: 'station' | 'busRoute';
    labelEn: string;
    labelTc: string;
    sublabelEn?: string;
    sublabelTc?: string;
    mode: TransportMode;
    station?: Station;
    busRoute?: ActiveBusRoute;
    timestamp: number;
}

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
    theme: ThemeMode;
    etaFormat: EtaFormat;
    keypadLayout: KeypadLayout;
    nearbyRadiusKm: NearbyRadiusKm;
    autoCommuteGroup: boolean;
    searchQuery: string;
    selectedStation: Station | null;
    selectedBusRoute: ActiveBusRoute | null;
    previousBusRoute: ActiveBusRoute | null;
    pinnedStop: Station | null;
    returnAnchorGroupKey: string | null;
    favoriteStations: Station[];
    favoriteGroups: Record<string, Exclude<FavGroup, 'ALL'>>;
    recentItems: RecentItem[];
    // Ephemeral UI & Geolocation state (not persisted)
    isKeypadOpen: boolean;
    favGroupFilter: FavGroup | null;
    nearbyModeFilter: NearbyModeFilter;
    nearbyShowOffHours: boolean;
    plannerOrigin: PlannerPlace | null;
    plannerDestination: PlannerPlace | null;
    plannerSort: PlannerSortMode;
    nearbyStations: NearbyStationGroups | null;
    nearbyBusRoutes: NearbyBusRouteItem[];
    lastNearbyCoords: { lat: number; lng: number } | null;
    isLocating: boolean;
    locationError: string | null;
    setTab: (tab: TabId) => void;
    setModeFilter: (mode: ModeFilter) => void;
    setLanguage: (lang: 'EN' | 'TC') => void;
    setFontSize: (size: FontSize) => void;
    setTheme: (theme: ThemeMode) => void;
    setEtaFormat: (format: EtaFormat) => void;
    setKeypadLayout: (layout: KeypadLayout) => void;
    setNearbyRadiusKm: (radius: NearbyRadiusKm) => void;
    setAutoCommuteGroup: (enabled: boolean) => void;
    setSearchQuery: (query: string) => void;
    setIsKeypadOpen: (open: boolean) => void;
    setSelectedStation: (station: Station | null) => void;
    setSelectedBusRoute: (route: ActiveBusRoute | null) => void;
    pushBusRoute: (route: ActiveBusRoute) => void;
    popBusRoute: () => void;
    setFavGroupFilter: (group: FavGroup | null) => void;
    setNearbyModeFilter: (filter: NearbyModeFilter) => void;
    setNearbyShowOffHours: (show: boolean) => void;
    setPlannerOrigin: (place: PlannerPlace | null) => void;
    setPlannerDestination: (place: PlannerPlace | null) => void;
    swapPlannerPlaces: () => void;
    setPlannerSort: (sort: PlannerSortMode) => void;
    setPinnedStop: (station: Station | null) => void;
    setReturnAnchorGroupKey: (groupKey: string | null) => void;
    toggleFavorite: (station: Station) => void;
    setFavoriteGroup: (station: Station, group: Exclude<FavGroup, 'ALL'> | null) => void;
    importUserData: (data: {
        favoriteStations?: Station[];
        favoriteGroups?: Record<string, Exclude<FavGroup, 'ALL'>>;
    }) => void;
    addRecentItem: (item: Omit<RecentItem, 'timestamp'>) => void;
    clearRecentItems: () => void;
    setNearbyStations: (stations: NearbyStationGroups | null) => void;
    setNearbyBusRoutes: (routes: NearbyBusRouteItem[]) => void;
    setLastNearbyCoords: (coords: { lat: number; lng: number } | null) => void;
    setIsLocating: (locating: boolean) => void;
    setLocationError: (error: string | null) => void;
    clearNearbyStations: () => void;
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
            theme: 'dark',
            etaFormat: 'relative',
            keypadLayout: 'phone',
            nearbyRadiusKm: 0.5,
            autoCommuteGroup: true,
            searchQuery: '',
            selectedStation: null,
            selectedBusRoute: null,
            previousBusRoute: null,
            pinnedStop: null,
            returnAnchorGroupKey: null,
            favoriteStations: [],
            favoriteGroups: {},
            recentItems: [],
            isKeypadOpen: false,
            favGroupFilter: null,
            nearbyModeFilter: 'ALL',
            nearbyShowOffHours: false,
            plannerOrigin: null,
            plannerDestination: null,
            plannerSort: 'fastest',
            nearbyStations: null,
            nearbyBusRoutes: [],
            lastNearbyCoords: null,
            isLocating: false,
            locationError: null,
            setTab: (tab) => set((state) => ({
                currentTab: tab,
                searchQuery: '',
                selectedStation: null,
                selectedBusRoute: null,
                previousBusRoute: null,
                isKeypadOpen: false,
                returnAnchorGroupKey: null,
                nearbyStations: tab === 'NEARBY' ? state.nearbyStations : null,
                nearbyBusRoutes: tab === 'NEARBY' ? state.nearbyBusRoutes : [],
                lastNearbyCoords: tab === 'NEARBY' ? state.lastNearbyCoords : null,
                locationError: null,
            })),
            setModeFilter: (mode) => set({
                activeModeFilter: mode,
                searchQuery: '',
                selectedStation: null,
                selectedBusRoute: null,
                previousBusRoute: null,
                isKeypadOpen: false,
                returnAnchorGroupKey: null,
            }),
            setLanguage: (lang) => set({ language: lang }),
            setFontSize: (size) => set({ fontSize: size }),
            setTheme: (theme) => set({ theme }),
            setEtaFormat: (etaFormat) => set({ etaFormat }),
            setKeypadLayout: (keypadLayout) => set({ keypadLayout }),
            setNearbyRadiusKm: (nearbyRadiusKm) => set({ nearbyRadiusKm }),
            setAutoCommuteGroup: (autoCommuteGroup) => set({ autoCommuteGroup }),
            setSearchQuery: (query) => set({ searchQuery: query }),
            setIsKeypadOpen: (open) => set({ isKeypadOpen: open }),
            setPinnedStop: (pinnedStop) => set({ pinnedStop }),
            setSelectedStation: (station) => set((state) => {
                if (!station) {
                    return { selectedStation: null };
                }
                const recentId = `sta:${getStationFavoriteKey(station)}`;
                const entry: RecentItem = {
                    id: recentId,
                    kind: 'station',
                    labelEn: station.name,
                    labelTc: station.nameTc || station.name,
                    sublabelEn: station.line,
                    sublabelTc: station.line,
                    mode: station.mode,
                    station,
                    timestamp: Date.now(),
                };
                return {
                    selectedStation: station,
                    isKeypadOpen: false,
                    recentItems: [entry, ...state.recentItems.filter((r) => r.id !== recentId)].slice(0, 6),
                };
            }),
            setSelectedBusRoute: (route) => set((state) => {
                if (!route) {
                    return { selectedBusRoute: null, previousBusRoute: null };
                }
                const recentId = `bus:${route.mode}:${route.route}:${route.bound ?? route.mtrBusDir ?? route.gmbRegion ?? route.nlbRouteId ?? ''}`;
                const entry: RecentItem = {
                    id: recentId,
                    kind: 'busRoute',
                    labelEn: route.route,
                    labelTc: route.route,
                    sublabelEn: route.destEn,
                    sublabelTc: route.destTc,
                    mode: route.mode,
                    busRoute: { ...route, initialStopId: undefined },
                    timestamp: Date.now(),
                };
                return {
                    selectedBusRoute: route,
                    previousBusRoute: null,
                    isKeypadOpen: false,
                    recentItems: [entry, ...state.recentItems.filter((r) => r.id !== recentId)].slice(0, 6),
                };
            }),
            pushBusRoute: (route) => set((state) => {
                const recentId = `bus:${route.mode}:${route.route}:${route.bound ?? route.mtrBusDir ?? route.gmbRegion ?? route.nlbRouteId ?? ''}`;
                const entry: RecentItem = {
                    id: recentId,
                    kind: 'busRoute',
                    labelEn: route.route,
                    labelTc: route.route,
                    sublabelEn: route.destEn,
                    sublabelTc: route.destTc,
                    mode: route.mode,
                    busRoute: { ...route, initialStopId: undefined },
                    timestamp: Date.now(),
                };
                return {
                    previousBusRoute: state.selectedBusRoute,
                    selectedBusRoute: route,
                    isKeypadOpen: false,
                    recentItems: [entry, ...state.recentItems.filter((r) => r.id !== recentId)].slice(0, 6),
                };
            }),
            popBusRoute: () => set((state) => ({
                selectedBusRoute: state.previousBusRoute,
                previousBusRoute: null,
            })),
            setFavGroupFilter: (favGroupFilter) => set({ favGroupFilter }),
            setNearbyModeFilter: (nearbyModeFilter) => set({ nearbyModeFilter }),
            setNearbyShowOffHours: (nearbyShowOffHours) => set({ nearbyShowOffHours }),
            setPlannerOrigin: (plannerOrigin) => set({ plannerOrigin }),
            setPlannerDestination: (plannerDestination) => set({ plannerDestination }),
            swapPlannerPlaces: () => set((state) => ({
                plannerOrigin: state.plannerDestination,
                plannerDestination: state.plannerOrigin,
            })),
            setPlannerSort: (plannerSort) => set({ plannerSort }),
            setReturnAnchorGroupKey: (groupKey) => set({ returnAnchorGroupKey: groupKey }),
            toggleFavorite: (station) => set((state) => {
                const targetKey = getStationFavoriteKey(station);
                const isFavorite = state.favoriteStations.some(s => getStationFavoriteKey(s) === targetKey);
                if (isFavorite) {
                    const nextGroups = { ...state.favoriteGroups };
                    delete nextGroups[targetKey];
                    return {
                        favoriteStations: state.favoriteStations.filter(s => getStationFavoriteKey(s) !== targetKey),
                        favoriteGroups: nextGroups,
                    };
                }
                return {
                    favoriteStations: [...state.favoriteStations, station],
                    favGroupFilter: 'ALL',
                };
            }),
            setFavoriteGroup: (station, group) => set((state) => {
                const key = getStationFavoriteKey(station);
                const nextGroups = { ...state.favoriteGroups };
                if (!group) delete nextGroups[key];
                else nextGroups[key] = group;
                return { favoriteGroups: nextGroups };
            }),
            importUserData: (data) => set((state) => {
                const VALID_MODES = new Set(['MTR', 'LRT', 'BUS', 'KMB', 'CTB', 'GMB', 'NLB']);
                const VALID_GROUPS = new Set<Exclude<FavGroup, 'ALL'>>(['MORNING', 'HOME']);
                const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
                const MAX_FAVORITES = 200;
                const seen = new Set(state.favoriteStations.map(getStationFavoriteKey));
                const mergedFavs = [...state.favoriteStations];
                if (Array.isArray(data.favoriteStations)) {
                    for (const raw of data.favoriteStations) {
                        if (mergedFavs.length >= MAX_FAVORITES) break;
                        if (!raw || typeof raw !== 'object') continue;
                        const s = raw as Station;
                        if (
                            typeof s.id !== 'string' ||
                            !s.id.trim() ||
                            s.id.length > 64 ||
                            typeof s.mode !== 'string' ||
                            !VALID_MODES.has(s.mode) ||
                            typeof s.name !== 'string' ||
                            s.name.length > 160
                        ) {
                            continue;
                        }
                        const sanitized: Station = {
                            id: s.id.trim(),
                            name: s.name.trim(),
                            mode: s.mode,
                            ...(typeof s.nameTc === 'string' ? { nameTc: s.nameTc.slice(0, 160) } : {}),
                            ...(typeof s.line === 'string' ? { line: s.line.slice(0, 32) } : {}),
                            ...(s.bound === 'O' || s.bound === 'I' ? { bound: s.bound } : {}),
                            ...(typeof s.serviceType === 'string' ? { serviceType: s.serviceType.slice(0, 16) } : {}),
                            ...(typeof s.destEn === 'string' ? { destEn: s.destEn.slice(0, 160) } : {}),
                            ...(typeof s.destTc === 'string' ? { destTc: s.destTc.slice(0, 160) } : {}),
                            ...(typeof s.gmbRouteId === 'number' && Number.isInteger(s.gmbRouteId) ? { gmbRouteId: s.gmbRouteId } : {}),
                            ...(typeof s.gmbRouteSeq === 'number' && Number.isInteger(s.gmbRouteSeq) ? { gmbRouteSeq: s.gmbRouteSeq } : {}),
                            ...(typeof s.gmbStopSeq === 'number' && Number.isInteger(s.gmbStopSeq) ? { gmbStopSeq: s.gmbStopSeq } : {}),
                            ...(typeof s.nlbRouteId === 'string' ? { nlbRouteId: s.nlbRouteId.slice(0, 32) } : {}),
                            ...(typeof s.lat === 'number' && Number.isFinite(s.lat) ? { lat: s.lat } : {}),
                            ...(typeof s.lng === 'number' && Number.isFinite(s.lng) ? { lng: s.lng } : {}),
                        };
                        const k = getStationFavoriteKey(sanitized);
                        if (!seen.has(k)) {
                            seen.add(k);
                            mergedFavs.push(sanitized);
                        }
                    }
                }
                const mergedGroups: Record<string, Exclude<FavGroup, 'ALL'>> = { ...state.favoriteGroups };
                if (data.favoriteGroups && typeof data.favoriteGroups === 'object' && !Array.isArray(data.favoriteGroups)) {
                    for (const [k, v] of Object.entries(data.favoriteGroups)) {
                        if (FORBIDDEN_KEYS.has(k) || k.length > 160) continue;
                        if (VALID_GROUPS.has(v)) {
                            mergedGroups[k] = v;
                        }
                    }
                }
                return { favoriteStations: mergedFavs, favoriteGroups: mergedGroups };
            }),
            addRecentItem: (item) => set((state) => {
                const filtered = state.recentItems.filter((r) => r.id !== item.id);
                return {
                    recentItems: [{ ...item, timestamp: Date.now() }, ...filtered].slice(0, 6),
                };
            }),
            clearRecentItems: () => set({ recentItems: [] }),
            setNearbyStations: (stations) => set({ nearbyStations: stations, isLocating: false, locationError: null }),
            setNearbyBusRoutes: (nearbyBusRoutes) => set({ nearbyBusRoutes }),
            setLastNearbyCoords: (lastNearbyCoords) => set({ lastNearbyCoords }),
            setIsLocating: (locating) => set({ isLocating: locating, locationError: null }),
            setLocationError: (error) => set({ locationError: error, isLocating: false }),
            clearNearbyStations: () => set({ nearbyStations: null, nearbyBusRoutes: [], lastNearbyCoords: null, locationError: null }),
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
                theme: state.theme,
                etaFormat: state.etaFormat,
                keypadLayout: state.keypadLayout,
                nearbyRadiusKm: state.nearbyRadiusKm,
                autoCommuteGroup: state.autoCommuteGroup,
                favoriteStations: state.favoriteStations,
                favoriteGroups: state.favoriteGroups,
                recentItems: state.recentItems,
                selectedStation: state.selectedStation,
            }),
        }
    )
);
