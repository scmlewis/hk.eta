import { describe, it, expect } from 'vitest';
import { extractGeoJsonSegments, selectBestRouteFeature } from './routeGeometry';

describe('routeGeometry helpers', () => {
    it('extracts [lat, lng] segments from LineString and MultiLineString GeoJSON', () => {
        const line = extractGeoJsonSegments({
            type: 'LineString',
            coordinates: [
                [114.16, 22.30],
                [114.17, 22.31],
            ],
        });
        expect(line).toEqual([
            [
                [22.30, 114.16],
                [22.31, 114.17],
            ],
        ]);

        const multi = extractGeoJsonSegments({
            type: 'MultiLineString',
            coordinates: [
                [
                    [114.16, 22.30],
                    [114.165, 22.305],
                ],
                [
                    [114.165, 22.305],
                    [114.17, 22.31],
                ],
            ],
        });
        expect(multi).toHaveLength(2);
        expect(multi[1][1]).toEqual([22.31, 114.17]);
    });

    it('selects the exact matching direction & operator using start/end stop proximity', () => {
        const features = [
            {
                properties: { ROUTE_ID: 1482, ROUTE_SEQ: 1, COMPANY_CODE: 'KMB+CTB' },
                geometry: {
                    type: 'LineString',
                    coordinates: [
                        [114.225, 22.312], // Kwun Tong
                        [114.180, 22.290], // Cross-Harbour
                        [114.128, 22.281], // Kennedy Town
                    ],
                },
            },
            {
                properties: { ROUTE_ID: 1482, ROUTE_SEQ: 2, COMPANY_CODE: 'KMB+CTB' },
                geometry: {
                    type: 'LineString',
                    coordinates: [
                        [114.128, 22.281], // Kennedy Town
                        [114.180, 22.290],
                        [114.225, 22.312], // Kwun Tong
                    ],
                },
            },
        ];

        // Inbound: Kennedy Town -> Kwun Tong
        const inbound = selectBestRouteFeature(features, {
            mode: 'KMB',
            stops: [
                { lat: 22.2812, lng: 114.1282 },
                { lat: 22.3121, lng: 114.2251 },
            ],
        });
        expect(inbound).not.toBeNull();
        expect(inbound![0][0]).toEqual([22.281, 114.128]);
    });

    it('prefers matching operator when KMB and CTB share a route number', () => {
        const features = [
            {
                properties: { ROUTE_ID: 1, ROUTE_SEQ: 1, COMPANY_CODE: 'KMB' },
                geometry: {
                    type: 'LineString',
                    coordinates: [
                        [114.192, 22.345],
                        [114.169, 22.294],
                    ],
                },
            },
            {
                properties: { ROUTE_ID: 2, ROUTE_SEQ: 1, COMPANY_CODE: 'CTB' },
                geometry: {
                    type: 'LineString',
                    coordinates: [
                        [114.186, 22.270],
                        [114.128, 22.282],
                    ],
                },
            },
        ];

        const ctbResult = selectBestRouteFeature(features, {
            mode: 'CTB',
            stops: [
                { lat: 22.2702, lng: 114.1861 },
                { lat: 22.2821, lng: 114.1281 },
            ],
        });
        expect(ctbResult).not.toBeNull();
        expect(ctbResult![0][0]).toEqual([22.270, 114.186]);
    });
});
