import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    fetchHkoWeather,
    getBannerSignal,
    mapHkoIconCode,
    parseRhrreadAndWarnsum,
    parseWarnsum,
    pickTemperatureReading,
} from './hkoWeather';

describe('hkoWeather service', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('maps HKO weather icon codes to semantic icon kinds', () => {
        expect(mapHkoIconCode(50)).toBe('sun');
        expect(mapHkoIconCode(51)).toBe('partly-cloudy');
        expect(mapHkoIconCode(60)).toBe('cloudy');
        expect(mapHkoIconCode(63)).toBe('rain');
        expect(mapHkoIconCode(64)).toBe('heavy-rain');
        expect(mapHkoIconCode(65)).toBe('thunderstorm');
        expect(mapHkoIconCode(72)).toBe('moon');
        expect(mapHkoIconCode(80)).toBe('wind');
        expect(mapHkoIconCode(83)).toBe('fog');
        expect(mapHkoIconCode(90)).toBe('hot');
        expect(mapHkoIconCode(92)).toBe('cold');
        expect(mapHkoIconCode(null)).toBe('cloudy');
    });

    it('picks Hong Kong Observatory HQ by default and nearest station when coords are provided', () => {
        const readings = [
            { place: 'Sha Tin', value: 27, unit: 'C' },
            { place: 'Hong Kong Observatory', value: 25, unit: 'C' },
            { place: 'Tuen Mun', value: 28, unit: 'C' },
        ];

        expect(pickTemperatureReading(readings)).toEqual({
            place: 'Hong Kong Observatory',
            value: 25,
        });

        // Coordinates near Sha Tin
        expect(pickTemperatureReading(readings, { lat: 22.402, lng: 114.21 })).toEqual({
            place: 'Sha Tin',
            value: 27,
        });

        // Coordinates near Tuen Mun
        expect(pickTemperatureReading(readings, { lat: 22.39, lng: 113.97 })).toEqual({
            place: 'Tuen Mun',
            value: 28,
        });
    });

    it('parses warnsum, filters CANCELled warnings, and sorts by severity (T8 > Red Rain > T3 > TS)', () => {
        const warnsum = {
            WTS: {
                name: 'Thunderstorm Warning',
                code: 'WTS',
                actionCode: 'ISSUE',
            },
            WRAIN: {
                name: 'Rainstorm Warning Signal',
                code: 'WRAINR',
                type: 'Red',
                actionCode: 'ISSUE',
            },
            WTCSGNL: {
                name: 'Tropical Cyclone Warning Signal',
                code: 'TC8NE',
                type: 'No. 8 Northeast Gale or Storm Signal',
                actionCode: 'ISSUE',
            },
            WHOT: {
                name: 'Very Hot Weather Warning',
                code: 'WHOT',
                actionCode: 'CANCEL',
            },
        };

        const parsed = parseWarnsum(warnsum);
        expect(parsed).toHaveLength(3);
        expect(parsed.map((w) => w.code)).toEqual(['TC8NE', 'WRAINR', 'WTS']);
        expect(parsed[0].shortEn).toBe('T8');
        expect(parsed[0].shortTc).toBe('8號');
        expect(parsed[0].severity).toBe('severe');
        expect(parsed[0].transitNoteEn).toBeTruthy();
        expect(parsed[1].severity).toBe('high');
        expect(parsed[2].severity).toBe('advisory');
    });

    it('selects banner signal only for severe warnings or Red Rainstorm', () => {
        const advisoryOnly = parseWarnsum({
            WTS: { name: 'Thunderstorm Warning', code: 'WTS', actionCode: 'ISSUE' },
            WRAIN: { name: 'Rainstorm Warning Signal', code: 'WRAINA', actionCode: 'ISSUE' },
        });
        expect(getBannerSignal(advisoryOnly)).toBeNull();

        const t3Only = parseWarnsum({
            WTCSGNL: { name: 'Strong Wind Signal, No. 3', code: 'TC3', actionCode: 'ISSUE' },
        });
        expect(getBannerSignal(t3Only)).toBeNull();

        const redRain = parseWarnsum({
            WRAIN: { name: 'Red Rainstorm Warning Signal', code: 'WRAINR', actionCode: 'ISSUE' },
        });
        expect(getBannerSignal(redRain)?.code).toBe('WRAINR');

        const blackRain = parseWarnsum({
            WRAIN: { name: 'Black Rainstorm Warning Signal', code: 'WRAINB', actionCode: 'ISSUE' },
        });
        expect(getBannerSignal(blackRain)?.code).toBe('WRAINB');
    });

    it('combines rhrread and warnsum into HkoWeatherData', () => {
        const data = parseRhrreadAndWarnsum(
            {
                icon: [63],
                updateTime: '2026-08-12T10:02:00+08:00',
                warningMessage: ['Thunderstorm Warning is in force.'],
                temperature: {
                    data: [{ place: '香港天文台', value: 29.4, unit: 'C' }],
                },
                humidity: {
                    data: [{ place: '香港天文台', value: 84, unit: 'percent' }],
                },
                rainfall: {
                    data: [
                        { place: 'Central & Western District', max: 0 },
                        { place: 'Sha Tin', max: 18 },
                    ],
                },
            },
            {
                WTS: { name: '雷暴警告', code: 'WTS', actionCode: 'ISSUE' },
            }
        );

        expect(data.temperature).toBe(29);
        expect(data.stationName).toBe('香港天文台');
        expect(data.humidity).toBe(84);
        expect(data.iconCode).toBe(63);
        expect(data.iconKind).toBe('rain');
        expect(data.maxRainfallMm).toBe(18);
        expect(data.warnings).toHaveLength(1);
        expect(data.warningMessages).toEqual(['Thunderstorm Warning is in force.']);
    });

    it('fetches rhrread and warnsum in parallel and still succeeds if one endpoint fails', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            const url = String(input);
            if (url.includes('dataType=rhrread')) {
                return new Response(
                    JSON.stringify({
                        icon: [50],
                        temperature: { data: [{ place: 'Hong Kong Observatory', value: 23, unit: 'C' }] },
                    }),
                    { status: 200 }
                );
            }
            return new Response('Service Unavailable', { status: 503 });
        });

        const result = await fetchHkoWeather('EN');
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(result.temperature).toBe(23);
        expect(result.iconKind).toBe('sun');
        expect(result.warnings).toEqual([]);
    });

    it('throws when both HKO endpoints fail', async () => {
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network down'));
        await expect(fetchHkoWeather('TC')).rejects.toThrow('Failed to fetch HKO weather data');
    });
});
