// @vitest-environment jsdom
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as matchers from '@testing-library/jest-dom/matchers';
expect.extend(matchers);

vi.mock('../hooks/useMTRLineStatus', () => ({
    useMTRLineStatus: () => ({ statusMap: new Map(), isLoading: false }),
}));

import { normalizeLRT, normalizeBus } from '../services/api';
import { findNearestStations } from '../utils/geolocation';
import { migratePersistedState, useAppStore } from '../store/useAppStore';
import EtaDisplay from '../components/EtaDisplay';
import StationList from '../components/StationPicker';
import NearbyStationsSheet from '../components/NearbyStationsSheet';

describe('Code review regression fixes', () => {
    beforeEach(() => {
        useAppStore.setState({
            currentTab: 'TRANSIT',
            activeModeFilter: 'MTR',
            language: 'EN',
            fontSize: 'default',
            searchQuery: '',
            selectedStation: null,
            returnAnchorGroupKey: null,
            favoriteStations: [],
            nearbyStations: null,
            isLocating: false,
            locationError: null,
            isBottomSheetOpen: false,
        });
    });

    describe('normalizeLRT arriving vs departing classification', () => {
        it('classifies TC "即將抵達" and EN "Arriving" as ARRIVING, not DEPARTING', () => {
            const payload = {
                system_time: '2026-12-06 15:17:00',
                platform_list: [
                    {
                        platform_id: 1,
                        route_list: [
                            { route_no: '505', dest_en: 'Siu Hong', dest_ch: '兆康', time_en: 'Arriving', time_ch: '即將抵達', train_length: 2 },
                            { route_no: '507', dest_en: 'Tin King', dest_ch: '田景', time_en: 'Departing', time_ch: '即將開出', train_length: 1 },
                        ],
                    },
                ],
            };

            const tcResult = normalizeLRT(payload, 'TC');
            expect(tcResult[0].etas[0].status).toBe('ARRIVING');
            expect(tcResult[0].etas[0].time).toBe('15:17');
            expect(tcResult[0].etas[1].status).toBe('DEPARTING');

            const enResult = normalizeLRT(payload, 'EN');
            expect(enResult[0].etas[0].status).toBe('ARRIVING');
            expect(enResult[0].etas[1].status).toBe('DEPARTING');
        });
    });

    describe('normalizeBus arrivalTimeInSecond fallback and status', () => {
        it('falls back to arrivalTimeInSecond and marks arriving/departing statuses', () => {
            const out = normalizeBus({
                routeName: 'K51',
                busStop: [
                    {
                        busStopId: 'K51-D020',
                        bus: [
                            { busId: 'B1', departureTimeInSecond: '', arrivalTimeInSecond: '45', departureTimeText: '', arrivalTimeText: 'less than a minute', destEn: 'Tai Lam', isScheduled: '0' },
                            { busId: 'B2', departureTimeInSecond: '0', departureTimeText: '0 分鐘', destCh: '大欖', isScheduled: '0' },
                        ],
                    },
                ],
            }, 'EN');

            expect(out[0].status).toBe('ARRIVING');
            expect(out[0].tti).toBe('less than a min');
            expect(out[1].status).toBe('DEPARTING');
            expect(out[1].tti).toBe('0 min');
        });
    });

    describe('findNearestStations deduplication', () => {
        it('does not fill all 3 MTR slots with duplicate Admiralty entries', () => {
            // Admiralty coordinates
            const results = findNearestStations(22.2793, 114.1650, 3);
            const ids = results.MTR.map(s => s.id);
            expect(new Set(ids).size).toBe(ids.length);
            expect(ids[0]).toBe('ADM');
        });

        it('does not duplicate the same LRT stop across multiple routes', () => {
            // Tuen Mun Town Centre area
            const results = findNearestStations(22.3917, 113.9765, 3);
            const names = results.LRT.map(s => s.name);
            expect(new Set(names).size).toBe(names.length);
        });
    });

    describe('migratePersistedState', () => {
        it('migrates PEK/SAW/LUM/SHF and deduplicates favoriteStations', () => {
            const migrated = migratePersistedState({
                selectedStation: { id: 'PEK', name: 'Prince Edward', mode: 'MTR' },
                favoriteStations: [
                    { id: 'SAW', name: 'Sai Wan Ho', mode: 'MTR' },
                    { id: 'SWH', name: 'Sai Wan Ho', mode: 'MTR' },
                    { id: 'LUM', name: 'Long Ping', mode: 'MTR' },
                ],
            }) as { selectedStation: { id: string }; favoriteStations: Array<{ id: string }> };

            expect(migrated.selectedStation.id).toBe('PRE');
            expect(migrated.favoriteStations.map(s => s.id)).toEqual(['SWH', 'LOP']);
        });
    });

    describe('EtaDisplay security and bus filtering', () => {
        it('blocks javascript: alertUrl in MTR special arrangement card', async () => {
            const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
            qc.setQueryData(['eta', 'MTR', 'CEN', 'TWL'], {
                up: [],
                down: [],
                offline: true,
                message: 'Special service',
                serviceStatus: {
                    isDelayed: false,
                    isSpecial: true,
                    message: 'Special service',
                    alertUrl: 'javascript:alert(1)',
                },
            });

            render(
                <QueryClientProvider client={qc}>
                    <EtaDisplay stationId="CEN" stationName="Central" line="TWL" mode="MTR" />
                </QueryClientProvider>
            );

            expect(screen.getByText('Special service')).toBeInTheDocument();
            expect(screen.queryByRole('link', { name: /More info/i })).not.toBeInTheDocument();
        });

        it('filters bus ETAs when a destination filter pill is clicked and shows no-trains when stop has no ETAs', () => {
            useAppStore.setState({ currentTab: 'TRANSIT', activeModeFilter: 'BUS', language: 'EN' });
            const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
            qc.setQueryData(['eta', 'BUS', 'K51-D010', 'K51', 'EN'], [
                { id: 'bus-1', stopId: 'K51-D010', destination: 'Tai Lam', time: '15:20', tti: '3 min', isScheduled: false },
                { id: 'bus-2', stopId: 'K51-D010', destination: 'Fu Tai', time: '15:25', tti: '8 min', isScheduled: false },
            ]);

            render(
                <QueryClientProvider client={qc}>
                    <EtaDisplay stationId="K51-D010" stationName="Fu Tai" line="K51" mode="BUS" />
                </QueryClientProvider>
            );

            fireEvent.click(screen.getByRole('button', { name: 'To Tai Lam' }));
            expect(screen.getByText('15:20')).toBeInTheDocument();
            expect(screen.queryByText('15:25')).not.toBeInTheDocument();
        });

        it('shows "No upcoming departures" when bus route has data for other stops only', () => {
            useAppStore.setState({ currentTab: 'TRANSIT', activeModeFilter: 'BUS', language: 'EN' });
            const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
            qc.setQueryData(['eta', 'BUS', 'K51-D010', 'K51', 'EN'], [
                { id: 'bus-other', stopId: 'K51-D020', destination: 'Tai Lam', time: '15:20', tti: '3 min', isScheduled: false },
            ]);

            render(
                <QueryClientProvider client={qc}>
                    <EtaDisplay stationId="K51-D010" stationName="Fu Tai" line="K51" mode="BUS" />
                </QueryClientProvider>
            );

            expect(screen.getByText('No upcoming departures')).toBeInTheDocument();
            expect(screen.queryByText('No matching departures')).not.toBeInTheDocument();
        });
    });

    describe('StationPicker search, bilingual state, and valid button nesting', () => {
        it('matches LRT route number in search', () => {
            useAppStore.setState({ currentTab: 'TRANSIT', activeModeFilter: 'LRT', searchQuery: '505', language: 'EN' });
            const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

            render(
                <QueryClientProvider client={qc}>
                    <StationList currentTab="LRT" />
                </QueryClientProvider>
            );

            expect(screen.getByText('505')).toBeInTheDocument();
            expect(screen.queryByText('No Results Found')).not.toBeInTheDocument();
        });

        it('renders matching bus stops immediately during search without getting stuck on Loading stops...', () => {
            useAppStore.setState({ currentTab: 'TRANSIT', activeModeFilter: 'BUS', searchQuery: 'K51', language: 'EN' });
            const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

            render(
                <QueryClientProvider client={qc}>
                    <StationList currentTab="BUS" />
                </QueryClientProvider>
            );

            expect(screen.queryByText('Loading stops...')).not.toBeInTheDocument();
            expect(screen.getAllByRole('option').length).toBeGreaterThan(0);
        });

        it('does not nest <button> inside <button> and preserves bilingual nameTc on selection', () => {
            useAppStore.setState({ currentTab: 'TRANSIT', activeModeFilter: 'MTR', searchQuery: 'Whampoa', language: 'EN' });
            const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

            const { container } = render(
                <QueryClientProvider client={qc}>
                    <StationList currentTab="MTR" />
                </QueryClientProvider>
            );

            expect(container.querySelector('button button')).toBeNull();

            fireEvent.click(screen.getByRole('option', { name: 'Whampoa' }));
            const selected = useAppStore.getState().selectedStation;
            expect(selected?.name).toBe('Whampoa');
            expect(selected?.nameTc).toBe('黃埔');
        });
    });

    describe('NearbyStationsSheet empty state & Escape key', () => {
        it('shows an empty-state message when no stations are within 3 km and closes on Escape', () => {
            useAppStore.setState({
                isBottomSheetOpen: true,
                nearbyStations: { MTR: [], LRT: [], BUS: [] },
                language: 'EN',
            });

            render(<NearbyStationsSheet />);
            expect(screen.getByRole('dialog')).toBeInTheDocument();
            expect(screen.getByText('No stations within 3 km')).toBeInTheDocument();

            fireEvent.keyDown(window, { key: 'Escape' });
            expect(useAppStore.getState().isBottomSheetOpen).toBe(false);
        });
    });
});
