import { useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { useAppStore } from '../store/useAppStore';
import { fetchHkoWeather, type HkoWeatherData } from '../services/hkoWeather';

const HKO_STALE_TIME = 3 * 60 * 1000; // 3 minutes
const HKO_REFETCH_INTERVAL = 5 * 60 * 1000; // 5 minutes

// Fallback client so Header/WeatherPill can render safely in isolated tests
// without a QueryClientProvider (with enabled: false so no network call fires).
const FALLBACK_QUERY_CLIENT = new QueryClient();

export function useHkoWeather() {
    const queryClient = useContext(QueryClientContext);
    const language = useAppStore((s) => s.language);
    const lastNearbyCoords = useAppStore((s) => s.lastNearbyCoords);

    // Round coords to ~1km so tiny GPS jitter doesn't trigger extra HKO fetches
    const roundedLat = lastNearbyCoords ? Math.round(lastNearbyCoords.lat * 100) / 100 : null;
    const roundedLng = lastNearbyCoords ? Math.round(lastNearbyCoords.lng * 100) / 100 : null;

    return useQuery<HkoWeatherData>(
        {
            queryKey: ['hko-weather', language, roundedLat, roundedLng],
            queryFn: () => fetchHkoWeather(language, lastNearbyCoords),
            enabled: Boolean(queryClient),
            staleTime: HKO_STALE_TIME,
            refetchInterval: HKO_REFETCH_INTERVAL,
            refetchOnWindowFocus: false,
            retry: 1,
        },
        queryClient ?? FALLBACK_QUERY_CLIENT
    );
}
