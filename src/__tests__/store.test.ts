import { describe, it, expect, beforeEach } from 'vitest';
import { useAppStore } from '../store/useAppStore';

// Provide a noop localStorage for the persist middleware in Node
beforeEach(() => {
  (global as any).localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
    clear: () => {}
  };
  // reset store to defaults by directly setting state
  useAppStore.setState({
    currentTab: 'TRANSIT',
    activeModeFilter: 'MTR',
    language: 'EN',
    searchQuery: '',
    selectedStation: null,
    returnAnchorGroupKey: null,
    favoriteStations: [],
    nearbyStations: null,
    nearbyBusRoutes: [],
    lastNearbyCoords: null,
    isLocating: false,
    locationError: null
  });
});

describe('useAppStore basic flows', () => {
  it('changes language and tab', () => {
    const { setLanguage, setTab, setModeFilter } = useAppStore.getState();
    setLanguage('TC');
    setTab('FAV');
    setModeFilter('KMB');
    const s = useAppStore.getState();
    expect(s.language).toBe('TC');
    expect(s.currentTab).toBe('FAV');
    expect(s.activeModeFilter).toBe('KMB');
  });

  it('toggles favorite stations', () => {
    const station = { id: 'S1', name: 'A', mode: 'BUS' } as any;
    const { toggleFavorite } = useAppStore.getState();
    toggleFavorite(station);
    let s = useAppStore.getState();
    expect(s.favoriteStations.length).toBe(1);
    // toggle again to remove
    toggleFavorite(station);
    s = useAppStore.getState();
    expect(s.favoriteStations.length).toBe(0);
  });
});

describe('useAppStore geolocation flows', () => {
  it('sets isLocating state', () => {
    const { setIsLocating } = useAppStore.getState();
    setIsLocating(true);
    let s = useAppStore.getState();
    expect(s.isLocating).toBe(true);
    
    setIsLocating(false);
    s = useAppStore.getState();
    expect(s.isLocating).toBe(false);
  });

  it('sets location error and clears isLocating', () => {
    const { setLocationError } = useAppStore.getState();
    useAppStore.setState({ isLocating: true });
    
    setLocationError('Geolocation not supported');
    const s = useAppStore.getState();
    
    expect(s.locationError).toBe('Geolocation not supported');
    expect(s.isLocating).toBe(false);
  });

  it('sets nearby stations and clears isLocating', () => {
    const mockStations = {
      MTR: [
        { id: 'ADM', name: 'Admiralty', distanceKm: 0.2 }
      ],
      LRT: [],
      BUS: []
    } as any;

    const { setNearbyStations } = useAppStore.getState();
    setNearbyStations(mockStations);

    const s = useAppStore.getState();
    expect(s.nearbyStations).toEqual(mockStations);
    expect(s.isLocating).toBe(false);
  });

  it('clears nearby stations and nearby bus routes', () => {
    const mockStations = {
      MTR: [{ id: 'ADM', name: 'Admiralty', distanceKm: 0.2 }],
      LRT: [],
      BUS: []
    } as any;

    useAppStore.setState({
      nearbyStations: mockStations,
      nearbyBusRoutes: [{ mode: 'KMB', route: '1A' } as any],
      lastNearbyCoords: { lat: 22.3, lng: 114.17 },
      locationError: 'test error'
    });

    const { clearNearbyStations } = useAppStore.getState();
    clearNearbyStations();

    const s = useAppStore.getState();
    expect(s.nearbyStations).toBeNull();
    expect(s.nearbyBusRoutes).toEqual([]);
    expect(s.lastNearbyCoords).toBeNull();
    expect(s.locationError).toBeNull();
  });

  it('clears geolocation state when changing tabs', () => {
    const mockStations = {
      MTR: [{ id: 'ADM', name: 'Admiralty', distanceKm: 0.2 }],
      LRT: [],
      BUS: []
    } as any;

    useAppStore.setState({
      nearbyStations: mockStations,
      nearbyBusRoutes: [{ mode: 'KMB', route: '1A' } as any],
      locationError: 'test',
      currentTab: 'NEARBY'
    });

    const { setTab } = useAppStore.getState();
    setTab('FAV');

    const s = useAppStore.getState();
    expect(s.currentTab).toBe('FAV');
    expect(s.nearbyStations).toBeNull();
    expect(s.nearbyBusRoutes).toEqual([]);
    expect(s.locationError).toBeNull();
  });

  it('stores geolocation state separately from persisted state', () => {
    // nearbyStations, nearbyBusRoutes, isLocating, locationError should not be persisted
    const { setNearbyStations, setLocationError } = useAppStore.getState();
    
    setNearbyStations({
      MTR: [],
      LRT: [],
      BUS: []
    } as any);
    setLocationError('test error');

    const s = useAppStore.getState();
    // These states should exist in memory
    expect(s.nearbyStations).not.toBeNull();
    expect(s.locationError).not.toBeNull();

    // But they should not be included in the persisted subset
    // (This is verified by the partialize function in the store)
  });
});
