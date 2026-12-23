// ============================================================================
// TRADYX ATLAS — PHOTOREALISTIC NASA EARTH-AT-NIGHT 3D ORBITAL GLOBE
// (src/components/atlas/Mapbox3DGlobe.tsx)
// - Local 2048x2048 calibrated NASA Black Marble texture (/textures/earth-night-orbital.jpg)
// - Crisp thin silver-white Natural Earth country borders (/textures/countries-borders.geojson)
// - Realistic NASA orbital blue-white atmosphere rim glow on deep space #06080D
// - Minimal crisp pinpoint hub markers (no large blurry yellow blobs) + active hub glow
// - Clean white non-overlapping orbital city labels & full 3-column layout compatibility
// ============================================================================

import React, { useEffect, useRef, useMemo, useState } from 'react';
import {
    Map as MapLibreMap,
    GeoJSONSource,
    MapLayerMouseEvent,
    StyleSpecification,
    setWorkerUrl
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Plus, Minus, RotateCcw, Globe } from 'lucide-react';
import { GlobalHub } from '../../types/atlas';
import { UNIQUE_COUNTRIES_COUNT } from '../../data/globalHubs';

// Guarantee MapLibre Web Worker loads cleanly in both Vite dev & Vercel production builds
if (typeof window !== 'undefined' && maplibreWorkerUrl) {
    setWorkerUrl(maplibreWorkerUrl);
}

interface Mapbox3DGlobeProps {
    hubs: GlobalHub[];
    onSelectHub: (hub: GlobalHub) => void;
    isHidden: boolean;
    focusedHub?: GlobalHub | null;
}

const LOCAL_EARTH_NIGHT_TEXTURE_URL = '/textures/earth-night-orbital.jpg?v=2';
const LOCAL_BORDERS_GEOJSON_URL = '/textures/countries-borders.geojson';
const MERCATOR_MAX_LAT = 85.051129;

const PRIORITY_ORBITAL_CITIES = [
    'Milano',
    'Londra',
    'Madrid',
    'New York',
    'Mumbai',
    'San Paolo',
    'Tokyo',
    'Singapore',
    'Dubai',
    'Sydney',
    'Toronto',
    'Hong Kong',
    'Francoforte',
    'Parigi'
];

const ORBITAL_LABEL_CITIES = new Set(PRIORITY_ORBITAL_CITIES);

function computeIdealOrbitalZoom(container: HTMLDivElement | null): number {
    if (!container) return 2.35;
    const w = container.offsetWidth;
    const h = container.offsetHeight;
    const minDim = Math.min(w || 640, h || 640);
    if (minDim >= 680) return 2.45;
    if (minDim >= 560) return 2.32;
    if (minDim >= 440) return 2.15;
    return 1.92;
}

function buildHubsGeoJSON(hubs: GlobalHub[]) {
    return {
        type: 'FeatureCollection' as const,
        features: hubs.map((h) => ({
            type: 'Feature' as const,
            geometry: {
                type: 'Point' as const,
                coordinates: [h.lng, h.lat] as [number, number]
            },
            properties: {
                id: h.id,
                city: h.city,
                countryName: h.countryName,
                iso2: h.iso2,
                flag: h.flag,
                symbol: h.primaryIndex.symbol,
                isFlagship: h.isFlagship ? 1 : 0
            }
        }))
    };
}

function buildEarthAtNightGlobeStyle(
    initialHubsGeoJSON: ReturnType<typeof buildHubsGeoJSON>,
    initialSelectedId: string
): StyleSpecification {
    return {
        version: 8,
        name: 'Tradyx Earth Orbital Night 3D Globe',
        projection: { type: 'globe' },
        sky: {
            'sky-color': '#06080D',
            'sky-horizon-blend': 0.02,
            'horizon-color': '#0D223E',
            'horizon-fog-blend': 0.02,
            'fog-color': '#060D1A',
            'fog-ground-blend': 0,
            'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.24, 4.5, 0.1, 7, 0]
        },
        sources: {
            'earth-night-surface': {
                type: 'image',
                url: LOCAL_EARTH_NIGHT_TEXTURE_URL,
                coordinates: [
                    [-180, MERCATOR_MAX_LAT],
                    [180, MERCATOR_MAX_LAT],
                    [180, -MERCATOR_MAX_LAT],
                    [-180, -MERCATOR_MAX_LAT]
                ]
            },
            'countries-borders': {
                type: 'geojson',
                data: LOCAL_BORDERS_GEOJSON_URL
            },
            'hubs-source': {
                type: 'geojson',
                data: initialHubsGeoJSON
            }
        },
        layers: [
            // 1. Deep Midnight Blue-Black Ocean Backdrop (#050A14)
            {
                id: 'ocean-backdrop',
                type: 'background',
                paint: {
                    'background-color': '#050A14'
                }
            },
            // 2. Photorealistic Local NASA Black Marble Earth-at-Night Texture
            {
                id: 'earth-night-surface-layer',
                type: 'raster',
                source: 'earth-night-surface',
                paint: {
                    'raster-opacity': 1,
                    'raster-contrast': 0.12,
                    'raster-saturation': 0.08,
                    'raster-brightness-min': 0,
                    'raster-brightness-max': 1.0,
                    'raster-resampling': 'linear',
                    'raster-fade-duration': 0
                }
            },
            // 3. Crisp Silver-White Vector National Borders Above Surface
            {
                id: 'country-borders-layer',
                type: 'line',
                source: 'countries-borders',
                paint: {
                    'line-color': 'rgba(226, 232, 240, 0.36)',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 1.3, 0.85, 5, 1.2],
                    'line-opacity': 1
                }
            },
            // 4. Crisp Small Pinpoint Hub Markers (No Large Blurry Yellow Blobs)
            {
                id: 'hubs-core',
                type: 'circle',
                source: 'hubs-source',
                paint: {
                    'circle-color': [
                        'case',
                        ['==', ['get', 'isFlagship'], 1],
                        '#FDE68A',
                        '#F59E0B'
                    ],
                    'circle-opacity': [
                        'case',
                        ['==', ['get', 'isFlagship'], 1],
                        0.78,
                        0.42
                    ],
                    'circle-radius': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        1.4,
                        ['case', ['==', ['get', 'isFlagship'], 1], 1.7, 1.05],
                        4.5,
                        ['case', ['==', ['get', 'isFlagship'], 1], 2.5, 1.6],
                        8,
                        ['case', ['==', ['get', 'isFlagship'], 1], 3.4, 2.2]
                    ],
                    'circle-stroke-width': 0.5,
                    'circle-stroke-color': '#F59E0B',
                    'circle-stroke-opacity': 0.55
                }
            },
            // 5. Discreet Warm Amber Glow Strictly for the Active / Selected Hub (e.g. Milano)
            {
                id: 'hubs-selected-glow',
                type: 'circle',
                source: 'hubs-source',
                filter: ['==', ['get', 'id'], initialSelectedId],
                paint: {
                    'circle-color': '#F59E0B',
                    'circle-blur': 0.9,
                    'circle-opacity': 0.55,
                    'circle-radius': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        1.4,
                        8.5,
                        5,
                        11.5,
                        8,
                        14
                    ]
                }
            },
            // 6. Active / Selected Hub Crisp Core + Ring
            {
                id: 'hubs-selected-core',
                type: 'circle',
                source: 'hubs-source',
                filter: ['==', ['get', 'id'], initialSelectedId],
                paint: {
                    'circle-color': '#FFFBEB',
                    'circle-radius': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        1.4,
                        3.0,
                        5,
                        3.8,
                        8,
                        4.6
                    ],
                    'circle-stroke-width': 1.5,
                    'circle-stroke-color': '#F59E0B',
                    'circle-stroke-opacity': 0.95
                }
            },
            // 7. Thin Hover Highlight Ring (visible ONLY on hovered hub)
            {
                id: 'hubs-hover-ring',
                type: 'circle',
                source: 'hubs-source',
                filter: ['==', ['get', 'id'], '__none__'],
                paint: {
                    'circle-color': 'rgba(253, 230, 138, 0.18)',
                    'circle-radius': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        1.4,
                        7.5,
                        5,
                        10.5,
                        8,
                        13
                    ],
                    'circle-stroke-width': 1.25,
                    'circle-stroke-color': '#FDE68A',
                    'circle-stroke-opacity': 0.95
                }
            },
            // 8. Generous Invisible Click/Hover Hit Target
            {
                id: 'hubs-hit',
                type: 'circle',
                source: 'hubs-source',
                paint: {
                    'circle-color': '#FFFFFF',
                    'circle-opacity': 0.001,
                    'circle-radius': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        1.4,
                        10,
                        5,
                        14,
                        8,
                        18
                    ]
                }
            }
        ]
    };
}

export const Mapbox3DGlobe: React.FC<Mapbox3DGlobeProps> = React.memo(
    ({ hubs, onSelectHub, isHidden, focusedHub }) => {
        const containerRef = useRef<HTMLDivElement | null>(null);
        const mapRef = useRef<MapLibreMap | null>(null);
        const isStyleLoadedRef = useRef<boolean>(false);
        const labelNodesRef = useRef<Record<string, HTMLButtonElement | null>>({});
        const focusedHubIdRef = useRef<string>(focusedHub?.id || '__none__');
        focusedHubIdRef.current = focusedHub?.id || '__none__';

        const [isGlobeReady, setIsGlobeReady] = useState<boolean>(false);
        const [hoveredTooltip, setHoveredTooltip] = useState<{
            id: string;
            city: string;
            countryName: string;
            flag: string;
            symbol: string;
            x: number;
            y: number;
        } | null>(null);

        const hubsByIdRef = useRef<Map<string, GlobalHub>>(new Map());
        const onSelectHubRef = useRef(onSelectHub);
        onSelectHubRef.current = onSelectHub;

        const geojsonData = useMemo(() => buildHubsGeoJSON(hubs), [hubs]);
        const latestGeojsonRef = useRef(geojsonData);
        latestGeojsonRef.current = geojsonData;

        // Curated major orbital city labels sorted by priority + active focusedHub first
        const orbitalLabelHubs = useMemo(() => {
            const seen = new Set<string>();
            const list: GlobalHub[] = [];
            if (focusedHub) {
                seen.add(focusedHub.city);
                list.push(focusedHub);
            }
            const byCity = new Map<string, GlobalHub>();
            for (const h of hubs) {
                if (ORBITAL_LABEL_CITIES.has(h.city) && !byCity.has(h.city)) {
                    byCity.set(h.city, h);
                }
            }
            for (const city of PRIORITY_ORBITAL_CITIES) {
                if (seen.has(city)) continue;
                const found = byCity.get(city);
                if (found) {
                    seen.add(city);
                    list.push(found);
                }
            }
            return list;
        }, [hubs, focusedHub]);

        const orbitalLabelHubsRef = useRef(orbitalLabelHubs);
        orbitalLabelHubsRef.current = orbitalLabelHubs;

        useEffect(() => {
            const lookup = new Map<string, GlobalHub>();
            hubs.forEach((h) => lookup.set(h.id, h));
            hubsByIdRef.current = lookup;
        }, [hubs]);

        // Fine discreet deep-space starfield on #06080D
        const spaceStars = useMemo(() => {
            return Array.from({ length: 84 }).map((_, i) => ({
                id: i,
                left: `${(i * 37.3 + 4.2) % 98.5}%`,
                top: `${(i * 61.7 + 5.6) % 97}%`,
                size: i % 9 === 0 ? 1.6 : 1,
                opacity: 0.14 + (i % 5) * 0.08
            }));
        }, []);

        // Sync 60fps projected city labels via DOM transform with collision avoidance
        const syncProjectedLabels = () => {
            const map = mapRef.current;
            const container = containerRef.current;
            if (!map || !container) return;

            const width = container.offsetWidth;
            const height = container.offsetHeight;
            if (width <= 0 || height <= 0) return;

            const center = map.getCenter();
            const zoom = map.getZoom();
            const deg2rad = Math.PI / 180;
            const cLat = center.lat * deg2rad;
            const cLng = center.lng * deg2rad;
            const sinCLat = Math.sin(cLat);
            const cosCLat = Math.cos(cLat);
            const minDot = zoom < 3.2 ? 0.32 : -0.1;

            const placedBoxes: Array<{ x: number; y: number }> = [];
            const minDx = zoom < 2.8 ? 44 : 38;
            const minDy = zoom < 2.8 ? 15 : 13;

            for (const hub of orbitalLabelHubsRef.current) {
                const el = labelNodesRef.current[hub.id];
                if (!el) continue;

                const isFocused = hub.id === focusedHubIdRef.current;
                const hLat = hub.lat * deg2rad;
                const hLng = hub.lng * deg2rad;
                const dot =
                    sinCLat * Math.sin(hLat) +
                    cosCLat * Math.cos(hLat) * Math.cos(hLng - cLng);

                if (dot < minDot) {
                    el.style.opacity = '0';
                    el.style.pointerEvents = 'none';
                    continue;
                }

                const pt = map.project([hub.lng, hub.lat]);
                if (pt.x < 20 || pt.x > width - 20 || pt.y < 20 || pt.y > height - 28) {
                    el.style.opacity = '0';
                    el.style.pointerEvents = 'none';
                    continue;
                }

                // Subtle directional offset for neighboring European hubs so Londra, Milano, Madrid never touch
                const offsetX =
                    hub.city === 'Londra'
                        ? -46
                        : hub.city === 'Madrid'
                        ? -42
                        : 7;
                const offsetY =
                    hub.city === 'Londra'
                        ? -11
                        : hub.city === 'Madrid'
                        ? 4
                        : -7;
                const anchorX = pt.x + offsetX;
                const anchorY = pt.y + offsetY;

                const collides =
                    !isFocused &&
                    placedBoxes.some(
                        (b) => Math.abs(b.x - anchorX) < minDx && Math.abs(b.y - anchorY) < minDy
                    );
                if (collides) {
                    el.style.opacity = '0';
                    el.style.pointerEvents = 'none';
                    continue;
                }

                placedBoxes.push({ x: anchorX, y: anchorY });
                el.style.transform = `translate3d(${anchorX.toFixed(1)}px, ${anchorY.toFixed(1)}px, 0)`;
                el.style.opacity = '1';
                el.style.pointerEvents = 'auto';
            }
        };

        // Initialize Photorealistic Earth-at-Night 3D Globe once
        useEffect(() => {
            const container = containerRef.current;
            if (!container) return;

            const styleSpec = buildEarthAtNightGlobeStyle(
                latestGeojsonRef.current,
                focusedHubIdRef.current
            );

            const idealZoom = computeIdealOrbitalZoom(container);
            const map = new MapLibreMap({
                container,
                style: styleSpec,
                center: [10, 22],
                zoom: idealZoom,
                minZoom: 1.4,
                maxZoom: 8,
                attributionControl: false,
                fadeDuration: 0
            });

            mapRef.current = map;
            map.getCanvas().style.cursor = 'grab';

            const readyFailsafe = setTimeout(() => {
                setIsGlobeReady(true);
                syncProjectedLabels();
            }, 350);

            map.on('style.load', () => {
                isStyleLoadedRef.current = true;
                try {
                    map.setProjection({ type: 'globe' });
                } catch {
                    /* projection already set */
                }
            });

            map.once('load', () => {
                clearTimeout(readyFailsafe);
                isStyleLoadedRef.current = true;
                setIsGlobeReady(true);
                syncProjectedLabels();
            });

            map.on('render', syncProjectedLabels);
            map.on('move', syncProjectedLabels);

            map.on('error', () => {
                /* keep console clean */
            });

            const handleLayerClick = (e: MapLayerMouseEvent) => {
                const feat = e.features?.[0] as
                    | { properties?: Record<string, unknown> }
                    | undefined;
                const hubId = feat?.properties?.id;
                if (!hubId) return;
                const found = hubsByIdRef.current.get(String(hubId));
                if (found) {
                    setHoveredTooltip(null);
                    onSelectHubRef.current(found);
                }
            };

            const handleLayerHover = (e: MapLayerMouseEvent) => {
                map.getCanvas().style.cursor = 'pointer';
                const feat = e.features?.[0] as
                    | { properties?: Record<string, unknown> }
                    | undefined;
                const props = feat?.properties;
                if (!props?.id) return;
                const id = String(props.id);
                try {
                    if (map.getLayer('hubs-hover-ring')) {
                        map.setFilter('hubs-hover-ring', ['==', ['get', 'id'], id]);
                    }
                } catch {
                    // ignore filter race
                }
                setHoveredTooltip({
                    id,
                    city: String(props.city || ''),
                    countryName: String(props.countryName || ''),
                    flag: String(props.flag || ''),
                    symbol: String(props.symbol || ''),
                    x: e.point.x,
                    y: e.point.y
                });
            };

            const handleLayerLeave = () => {
                map.getCanvas().style.cursor = 'grab';
                try {
                    if (map.getLayer('hubs-hover-ring')) {
                        map.setFilter('hubs-hover-ring', ['==', ['get', 'id'], '__none__']);
                    }
                } catch {
                    // ignore filter race
                }
                setHoveredTooltip(null);
            };

            map.on('click', 'hubs-hit', handleLayerClick);
            map.on('click', 'hubs-core', handleLayerClick);
            map.on('mousemove', 'hubs-hit', handleLayerHover);
            map.on('mouseleave', 'hubs-hit', handleLayerLeave);

            const ro = new ResizeObserver(() => {
                if (mapRef.current && container.offsetWidth > 0 && container.offsetHeight > 0) {
                    mapRef.current.resize();
                    syncProjectedLabels();
                }
            });
            ro.observe(container);

            return () => {
                clearTimeout(readyFailsafe);
                ro.disconnect();
                isStyleLoadedRef.current = false;
                map.remove();
                mapRef.current = null;
            };
        }, []);

        // Update GPU GeoJSON data in place when directory filter changes
        useEffect(() => {
            const map = mapRef.current;
            if (!map || !isStyleLoadedRef.current) return;
            const src = map.getSource('hubs-source') as GeoJSONSource | undefined;
            if (src && typeof src.setData === 'function') {
                src.setData(geojsonData);
            }
            syncProjectedLabels();
        }, [geojsonData]);

        // Highlight selected hub marker & smoothly fly camera to focusedHub
        useEffect(() => {
            const map = mapRef.current;
            if (!map || !isStyleLoadedRef.current) return;
            const targetId = focusedHub?.id || '__none__';
            try {
                if (map.getLayer('hubs-selected-glow')) {
                    map.setFilter('hubs-selected-glow', ['==', ['get', 'id'], targetId]);
                }
                if (map.getLayer('hubs-selected-core')) {
                    map.setFilter('hubs-selected-core', ['==', ['get', 'id'], targetId]);
                }
            } catch {
                // ignore filter race
            }

            if (focusedHub && !isHidden) {
                try {
                    map.flyTo({
                        center: [focusedHub.lng, focusedHub.lat],
                        zoom: Math.max(map.getZoom(), 2.6),
                        duration: 850,
                        essential: true
                    });
                } catch {
                    // Ignore flyTo race
                }
            }
            syncProjectedLabels();
        }, [focusedHub, isHidden]);

        // Realign canvas smoothly when returning from overlay drawer
        useEffect(() => {
            if (!isHidden) {
                const t = setTimeout(() => {
                    mapRef.current?.resize();
                    syncProjectedLabels();
                }, 50);
                return () => clearTimeout(t);
            }
        }, [isHidden]);

        const handleZoomIn = () => {
            mapRef.current?.zoomIn({ duration: 260 });
        };

        const handleZoomOut = () => {
            mapRef.current?.zoomOut({ duration: 260 });
        };

        const handleResetGlobalView = () => {
            mapRef.current?.flyTo({
                center: [10, 22],
                zoom: computeIdealOrbitalZoom(containerRef.current),
                pitch: 0,
                bearing: 0,
                duration: 800
            });
        };

        return (
            <div
                className={`${isHidden ? 'hidden' : 'block'} relative w-full h-full overflow-hidden`}
                style={{
                    background:
                        'radial-gradient(ellipse at 50% 48%, #0B1220 0%, #070A12 58%, #06080D 100%)'
                }}
            >
                {/* Fine Discreet Deep Space Starfield Backdrop */}
                <div className="pointer-events-none absolute inset-0 overflow-hidden z-0">
                    {spaceStars.map((st) => (
                        <span
                            key={st.id}
                            className="absolute rounded-full bg-slate-200"
                            style={{
                                left: st.left,
                                top: st.top,
                                width: `${st.size}px`,
                                height: `${st.size}px`,
                                opacity: st.opacity
                            }}
                        />
                    ))}
                </div>

                {/* Uniform 360° Soft Blue-Azure Orbital Atmosphere Halo (Zero White Top Crescent) */}
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-[1] flex items-center justify-center"
                >
                    <div
                        className="w-[min(88vw,86vh)] h-[min(88vw,86vh)] max-w-[760px] max-h-[760px] rounded-full"
                        style={{
                            background:
                                'radial-gradient(circle, rgba(56,189,248,0.16) 0%, rgba(56,189,248,0.18) 44%, rgba(96,165,250,0.13) 56%, rgba(59,130,246,0.05) 66%, transparent 76%)'
                        }}
                    />
                </div>

                {/* Smoothly Faded-In MapLibre 3D WebGL Canvas (Local NASA Black Marble Earth at Night) */}
                <div
                    ref={containerRef}
                    className={`relative z-10 w-full h-full transition-opacity duration-500 ${
                        isGlobeReady ? 'opacity-100' : 'opacity-0'
                    }`}
                />

                {/* Minimal Clean White Projected City Labels (Non-Overlapping) */}
                <div
                    className={`pointer-events-none absolute inset-0 z-20 overflow-hidden transition-opacity duration-500 ${
                        isGlobeReady ? 'opacity-100' : 'opacity-0'
                    }`}
                >
                    {orbitalLabelHubs.map((hub) => {
                        const isFocused = focusedHub?.id === hub.id;
                        return (
                            <button
                                key={hub.id}
                                ref={(node) => {
                                    labelNodesRef.current[hub.id] = node;
                                }}
                                type="button"
                                onClick={() => onSelectHub(hub)}
                                style={{ opacity: 0, willChange: 'transform, opacity' }}
                                className={`absolute top-0 left-0 px-1 py-0.5 rounded text-[11px] font-medium tracking-tight drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] cursor-pointer transition-colors whitespace-nowrap ${
                                    isFocused
                                        ? 'text-[#FEF08A] font-semibold'
                                        : 'text-slate-100 hover:text-[#FDE68A]'
                                }`}
                            >
                                {hub.city}
                            </button>
                        );
                    })}
                </div>

                {/* Clean City Hover Tooltip (Città • Paese) */}
                {hoveredTooltip && (
                    <div
                        className="pointer-events-none absolute z-40 px-3 py-1.5 rounded-xl bg-[#0B0F17]/95 backdrop-blur-xl border border-[#F59E0B]/45 shadow-[0_8px_24px_rgba(0,0,0,0.6)] flex items-center gap-2 font-mono whitespace-nowrap"
                        style={{
                            left: Math.max(12, hoveredTooltip.x + 14),
                            top: Math.max(12, hoveredTooltip.y - 38)
                        }}
                    >
                        <span className="text-sm leading-none">{hoveredTooltip.flag}</span>
                        <span className="text-[11px] font-bold text-white">
                            {hoveredTooltip.city} • {hoveredTooltip.countryName}
                        </span>
                        {hoveredTooltip.symbol && (
                            <span className="text-[9px] font-bold text-[#FDE68A] bg-[#F59E0B]/20 px-1.5 py-0.5 rounded">
                                {hoveredTooltip.symbol}
                            </span>
                        )}
                    </div>
                )}

                {/* Minimalist Bottom-Left Zoom (+ / -) & Reset Global View Controls */}
                <div className="absolute left-3.5 bottom-20 md:bottom-5 z-30 flex items-center gap-1.5">
                    <div className="flex flex-col gap-1.5">
                        <button
                            type="button"
                            onClick={handleZoomIn}
                            className="w-9 h-9 rounded-xl bg-[#0B101B]/90 hover:bg-[#131B2E] border border-slate-400/20 hover:border-[#F59E0B]/70 text-slate-200 hover:text-[#FDE68A] flex items-center justify-center backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                            title="Zoom avanti"
                            aria-label="Zoom avanti"
                        >
                            <Plus className="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            onClick={handleZoomOut}
                            className="w-9 h-9 rounded-xl bg-[#0B101B]/90 hover:bg-[#131B2E] border border-slate-400/20 hover:border-[#F59E0B]/70 text-slate-200 hover:text-[#FDE68A] flex items-center justify-center backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                            title="Zoom indietro"
                            aria-label="Zoom indietro"
                        >
                            <Minus className="w-4 h-4" />
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={handleResetGlobalView}
                        className="self-end h-9 px-3 rounded-xl bg-[#0B101B]/90 hover:bg-[#131B2E] border border-slate-400/20 hover:border-[#F59E0B]/70 text-[10px] font-mono font-bold text-slate-200 hover:text-[#FDE68A] flex items-center gap-1.5 backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                        title="Reset Vista Globale"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Reset Vista</span>
                    </button>
                </div>

                {/* Bottom-Right Orbital Telemetry Badge */}
                <div className="pointer-events-none absolute right-3.5 bottom-20 md:bottom-5 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0B101B]/88 border border-slate-400/20 backdrop-blur-xl text-[10px] font-mono font-bold text-slate-200 shadow-xl">
                    <Globe className="w-3 h-3 text-[#FACC15]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B] shadow-[0_0_8px_#F59E0B]" />
                    <span>
                        {UNIQUE_COUNTRIES_COUNT} PAESI · {hubs.length} HUB · EARTH ORBITAL 3D
                    </span>
                </div>
            </div>
        );
    }
);

Mapbox3DGlobe.displayName = 'Mapbox3DGlobe';
export default Mapbox3DGlobe;
