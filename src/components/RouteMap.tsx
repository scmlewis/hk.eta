import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Maximize2, Minimize2, RotateCcw, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { formatEnglishTransitName } from '../utils/text';
import type { RoutePolylineSegments } from '../services/routeGeometry';

export interface RouteMapStop {
    id: string;
    seq: number;
    nameEn: string;
    nameTc: string;
    lat?: number;
    lng?: number;
}

interface RouteMapProps {
    stops: RouteMapStop[];
    routeColor: string;
    routeGeometry?: RoutePolylineSegments | null;
    isLoadingGeometry?: boolean;
    activeStopId?: string | null;
    nearestStopId?: string | null;
    userLocation?: { lat: number; lng: number } | null;
    expanded?: boolean;
    onToggleExpand?: () => void;
    onSelectStop: (stopId: string) => void;
    onClose?: () => void;
}

const HK_BASEMAP_URL = 'https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/basemap/WGS84/{z}/{x}/{y}.png';
const HK_LABEL_EN_URL = 'https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/label/hk/en/WGS84/{z}/{x}/{y}.png';
const HK_LABEL_TC_URL = 'https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/label/hk/tc/WGS84/{z}/{x}/{y}.png';

export default function RouteMap({
    stops,
    routeColor,
    routeGeometry,
    isLoadingGeometry,
    activeStopId,
    nearestStopId,
    userLocation,
    expanded: controlledExpanded,
    onToggleExpand,
    onSelectStop,
    onClose,
}: RouteMapProps) {
    const { language, theme } = useAppStore();
    const isTC = language === 'TC';
    const containerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<L.Map | null>(null);
    const labelLayerRef = useRef<L.TileLayer | null>(null);
    const overlayGroupRef = useRef<L.LayerGroup | null>(null);
    const markersRef = useRef<Map<string, L.CircleMarker>>(new Map());
    const boundsRef = useRef<L.LatLngBounds | null>(null);
    const [internalExpanded, setInternalExpanded] = useState(false);
    const expanded = controlledExpanded ?? internalExpanded;
    const handleToggleExpand = () => {
        if (onToggleExpand) onToggleExpand();
        else setInternalExpanded((v) => !v);
    };

    const validStops = stops.filter(
        (s): s is RouteMapStop & { lat: number; lng: number } =>
            typeof s.lat === 'number' &&
            typeof s.lng === 'number' &&
            Number.isFinite(s.lat) &&
            Number.isFinite(s.lng)
    );

    const isDarkTheme =
        theme === 'dark' ||
        (theme === 'auto' &&
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            !window.matchMedia('(prefers-color-scheme: light)').matches);

    // Initialize Leaflet map once
    useEffect(() => {
        if (!containerRef.current || mapRef.current) return;

        const map = L.map(containerRef.current, {
            center: [22.3193, 114.1694],
            zoom: 13,
            zoomControl: false,
            attributionControl: true,
        });

        L.control.zoom({ position: 'bottomright' }).addTo(map);
        map.attributionControl.setPrefix('');

        // Composite basemap + bilingual labels together in tilePane so Dark Mode filters them seamlessly as one map
        L.tileLayer(HK_BASEMAP_URL, {
            maxZoom: 19,
            attribution: '&copy; Map from Lands Department',
            zIndex: 1,
        }).addTo(map);

        const labelLayer = L.tileLayer(isTC ? HK_LABEL_TC_URL : HK_LABEL_EN_URL, {
            maxZoom: 19,
            zIndex: 2,
        }).addTo(map);

        const group = L.layerGroup().addTo(map);

        mapRef.current = map;
        labelLayerRef.current = labelLayer;
        overlayGroupRef.current = group;

        return () => {
            map.remove();
            mapRef.current = null;
            labelLayerRef.current = null;
            overlayGroupRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Switch bilingual label tiles when app language changes
    useEffect(() => {
        if (!labelLayerRef.current) return;
        labelLayerRef.current.setUrl(isTC ? HK_LABEL_TC_URL : HK_LABEL_EN_URL);
    }, [isTC]);

    // Invalidate map size when height toggles
    useEffect(() => {
        const timer = window.setTimeout(() => {
            mapRef.current?.invalidateSize({ animate: true });
        }, 220);
        return () => window.clearTimeout(timer);
    }, [expanded]);

    // Render route polyline, stop markers, and optional user GPS dot
    useEffect(() => {
        const map = mapRef.current;
        const group = overlayGroupRef.current;
        if (!map || !group) return;

        group.clearLayers();
        const markerMap = new Map<string, L.CircleMarker>();

        if (validStops.length === 0) {
            markersRef.current = markerMap;
            return;
        }

        const stopLatLngs: L.LatLngExpression[] = validStops.map((s) => [s.lat, s.lng]);
        const hasRealRoad = Boolean(routeGeometry && routeGeometry.length > 0);
        const pathData: L.LatLngExpression[] | L.LatLngExpression[][] = hasRealRoad
            ? routeGeometry!
            : stopLatLngs;

        // Contrast casing under route polyline
        L.polyline(pathData, {
            color: isDarkTheme ? '#020617' : '#ffffff',
            weight: hasRealRoad ? 6.5 : 5,
            opacity: hasRealRoad ? 0.9 : 0.6,
            lineCap: 'round',
            lineJoin: 'round',
            dashArray: hasRealRoad ? undefined : (isLoadingGeometry ? '5 7' : undefined),
        }).addTo(group);

        // Main operator-colored route line (solid road alignment, or subtle dashed preview while loading)
        L.polyline(pathData, {
            color: routeColor,
            weight: hasRealRoad ? 3.8 : 3,
            opacity: hasRealRoad ? 1 : (isLoadingGeometry ? 0.6 : 0.88),
            lineCap: 'round',
            lineJoin: 'round',
            dashArray: hasRealRoad ? undefined : (isLoadingGeometry ? '5 7' : undefined),
        }).addTo(group);

        // User GPS blue dot
        if (userLocation) {
            L.circleMarker([userLocation.lat, userLocation.lng], {
                radius: 12,
                color: '#38bdf8',
                weight: 0,
                fillColor: '#38bdf8',
                fillOpacity: 0.24,
                interactive: false,
            }).addTo(group);

            L.circleMarker([userLocation.lat, userLocation.lng], {
                radius: 5.5,
                color: '#ffffff',
                weight: 2,
                fillColor: '#0284c7',
                fillOpacity: 1,
                interactive: false,
            }).addTo(group);
        }

        // Stop markers
        validStops.forEach((stop, idx) => {
            const isActive = stop.id === activeStopId;
            const isNearest = stop.id === nearestStopId;
            const isTerminal = idx === 0 || idx === validStops.length - 1;

            const radius = isActive ? 8 : isTerminal || isNearest ? 6.5 : 5;
            const fillColor = isActive
                ? routeColor
                : isNearest
                    ? '#38bdf8'
                    : isTerminal
                        ? routeColor
                        : isDarkTheme
                            ? '#0f172a'
                            : '#ffffff';

            const marker = L.circleMarker([stop.lat, stop.lng], {
                radius,
                color: isActive ? '#ffffff' : isNearest ? '#38bdf8' : routeColor,
                weight: isActive ? 3 : 2,
                fillColor,
                fillOpacity: 1,
            });

            const label = isTC ? stop.nameTc : formatEnglishTransitName(stop.nameEn);
            const tooltipEl = document.createElement('span');
            tooltipEl.textContent = `${stop.seq}. ${label}`;
            marker.bindTooltip(tooltipEl, {
                direction: 'top',
                offset: [0, -8],
                className: 'hk-map-tooltip',
            });

            marker.on('click', () => {
                onSelectStop(stop.id);
            });

            marker.addTo(group);
            markerMap.set(stop.id, marker);
        });

        markersRef.current = markerMap;

        const bounds = L.latLngBounds(stopLatLngs);
        if (hasRealRoad) {
            for (const seg of routeGeometry!) {
                for (const pt of seg) bounds.extend(pt);
            }
        }
        boundsRef.current = bounds;
        if (!activeStopId) {
            map.fitBounds(bounds, { padding: [26, 26], maxZoom: 16 });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [stops, routeColor, routeGeometry, isLoadingGeometry, activeStopId, nearestStopId, userLocation, isTC, isDarkTheme]);

    // Smoothly pan to newly selected/expanded stop and show its tooltip
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !activeStopId) return;
        const marker = markersRef.current.get(activeStopId);
        if (!marker) return;
        const pos = marker.getLatLng();
        map.panTo(pos, { animate: true, duration: 0.35 });
        marker.openTooltip();
    }, [activeStopId]);

    const handleFitRoute = () => {
        if (mapRef.current && boundsRef.current) {
            mapRef.current.fitBounds(boundsRef.current, { padding: [26, 26], maxZoom: 16 });
        }
    };

    if (validStops.length === 0) {
        return (
            <div
                className="glass-card"
                style={{
                    padding: '1.25rem',
                    textAlign: 'center',
                    color: 'var(--text-muted)',
                    fontSize: '0.84rem',
                }}
            >
                {isTC ? '此路線暫時沒有地圖座標資料。' : 'Map coordinates are not available for this route.'}
            </div>
        );
    }

    const ctrlBtnStyle: React.CSSProperties = {
        width: '32px',
        height: '32px',
        borderRadius: '8px',
        border: '1px solid var(--border-color)',
        background: 'var(--nav-bg)',
        color: 'var(--text-color)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: '0 2px 8px rgba(0,0,0,0.28)',
    };

    return (
        <div
            className={`glass-card ${isDarkTheme ? 'hk-map-dark' : ''}`}
            style={{
                position: 'relative',
                isolation: 'isolate',
                zIndex: 1,
                padding: 0,
                height: expanded ? '360px' : '215px',
                transition: 'height 0.2s ease',
                overflow: 'hidden',
                borderRadius: '14px',
                boxShadow: '0 6px 18px rgba(0, 0, 0, 0.22)',
            }}
        >
            <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

            {/* Top-right floating map controls */}
            <div
                style={{
                    position: 'absolute',
                    top: '10px',
                    right: '10px',
                    zIndex: 450,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                }}
            >
                {onClose && (
                    <button
                        type="button"
                        aria-label={isTC ? '收起地圖' : 'Close map'}
                        title={isTC ? '收起地圖' : 'Close map'}
                        onClick={onClose}
                        style={ctrlBtnStyle}
                    >
                        <X size={14} />
                    </button>
                )}
                <button
                    type="button"
                    aria-label={isTC ? '顯示整條路線' : 'Fit entire route'}
                    title={isTC ? '顯示整條路線' : 'Fit entire route'}
                    onClick={handleFitRoute}
                    style={ctrlBtnStyle}
                >
                    <RotateCcw size={14} />
                </button>
                <button
                    type="button"
                    aria-label={expanded ? (isTC ? '縮小地圖' : 'Compact map') : (isTC ? '放大地圖' : 'Expand map')}
                    title={expanded ? (isTC ? '縮小地圖' : 'Compact map') : (isTC ? '放大地圖' : 'Expand map')}
                    onClick={handleToggleExpand}
                    style={ctrlBtnStyle}
                >
                    {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                </button>
            </div>
        </div>
    );
}
