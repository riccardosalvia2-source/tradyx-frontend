// ============================================================================
// TRADYX ATLAS — FAST PHOTOGRAPHIC NASA EARTH-AT-NIGHT 3D GLOBE
// (src/components/atlas/Mapbox3DGlobe.tsx)
// - Inline MapLibre GL StyleSpecification (0ms style parse, zero heavy vector layers)
// - True 3D spherical projection ({ type: 'globe' }) + soft blue-gold atmosphere
// - Deep night ocean (#071326) + Carto Dark No-Labels base (subtle borders ~0.12)
//   + NASA VIIRS Black Marble photographic urban lights aligned in EPSG:3857
// - Smooth opacity fade-in, zero flicker, zero console error spam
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

const NASA_BLACK_MARBLE_TILES =
    'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png';

const CARTO_DARK_NOLABELS_TILES = [
    'https://a.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}@2x.png',
    'https://b.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}@2x.png',
    'https://c.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}@2x.png',
    'https://d.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}@2x.png'
];

const ORBITAL_LABEL_CITIES = new Set([
    'New York',
    'London',
    'Londra',
    'Paris',
    'Parigi',
    'Frankfurt',
    'Francoforte',
    'Zurich',
    'Zurigo',
    'Milano',
    'Milan',
    'Madrid',
    'Dubai',
    'Singapore',
    'Tokyo',
    'Hong Kong',
    'Sydney',
    'San Paolo',
    'São Paulo',
    'Toronto',
    'Mumbai'
]);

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
                isFlagship: h.isFlagship ? 1 : 0,
                isOrbitalLabel: ORBITAL_LABEL_CITIES.has(h.city) ? 1 : 0
            }
        }))
    };
}

function buildNightEarthStyle(initialHubsGeoJSON: ReturnType<typeof buildHubsGeoJSON>): StyleSpecification {
    return {
        version: 8,
        name: 'Tradyx NASA Black Marble Night Earth',
        glyphs: 'https://tiles.basemaps.cartocdn.com/fonts/{fontstack}/{range}.pbf',
        projection: { type: 'globe' },
        sky: {
            'sky-color': '#050C1B',
            'sky-horizon-blend': 0.65,
            'horizon-color': '#3B82F6',
            'horizon-fog-blend': 0.55,
            'fog-color': '#0F2547',
            'fog-ground-blend': 0.25,
            'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.92, 4.5, 0.55, 7, 0]
        },
        sources: {
            'carto-night-base': {
                type: 'raster',
                tiles: CARTO_DARK_NOLABELS_TILES,
                tileSize: 256,
                maxzoom: 14,
                attribution: '© CARTO'
            },
            'nasa-black-marble': {
                type: 'raster',
                tiles: [NASA_BLACK_MARBLE_TILES],
                tileSize: 256,
                minzoom: 0,
                maxzoom: 8,
                attribution: 'NASA Earth Observatory / VIIRS Black Marble'
            },
            'hubs-source': {
                type: 'geojson',
                data: initialHubsGeoJSON
            }
        },
        layers: [
            // 1. Rich Deep Night Ocean Backdrop (#071326)
            {
                id: 'ocean-backdrop',
                type: 'background',
                paint: {
                    'background-color': '#071326'
                }
            },
            // 2. Fast Subtle Shaded Continents & Thin Borders (~rgba(255,255,255,0.12))
            {
                id: 'carto-night-base-layer',
                type: 'raster',
                source: 'carto-night-base',
                paint: {
                    'raster-opacity': 0.72,
                    'raster-contrast': 0.14,
                    'raster-brightness-min': 0.05,
                    'raster-brightness-max': 0.85,
                    'raster-saturation': -0.1,
                    'raster-fade-duration': 220
                }
            },
            // 3. Photographic NASA VIIRS Black Marble Urban City Lights
            {
                id: 'nasa-black-marble-layer',
                type: 'raster',
                source: 'nasa-black-marble',
                paint: {
                    'raster-opacity': 0.76,
                    'raster-contrast': 0.18,
                    'raster-saturation': 0.45,
                    'raster-brightness-min': 0.04,
                    'raster-brightness-max': 1.0,
                    'raster-fade-duration': 280
                }
            },
            // 4. Soft Diffused Warm Amber Urban Aura
            {
                id: 'hubs-aura',
                type: 'circle',
                source: 'hubs-source',
                paint: {
                    'circle-color': '#F59E0B',
                    'circle-blur': 1.5,
                    'circle-opacity': 0.24,
                    'circle-radius': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        1.4,
                        7.5,
                        4.5,
                        11,
                        9,
                        15
                    ]
                }
            },
            // 5. Delicate Golden Inner Halo
            {
                id: 'hubs-glow',
                type: 'circle',
                source: 'hubs-source',
                paint: {
                    'circle-color': '#FBBF24',
                    'circle-blur': 0.85,
                    'circle-opacity': 0.46,
                    'circle-radius': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        1.4,
                        3.4,
                        4.5,
                        5.2,
                        9,
                        7.4
                    ]
                }
            },
            // 6. Fine Realistic White-Gold Pinpoint Core
            {
                id: 'hubs-core',
                type: 'circle',
                source: 'hubs-source',
                paint: {
                    'circle-color': '#FFFBEB',
                    'circle-radius': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        1.4,
                        1.8,
                        4.5,
                        2.5,
                        9,
                        3.3
                    ],
                    'circle-stroke-width': 0.6,
                    'circle-stroke-color': '#FDE68A',
                    'circle-stroke-opacity': 0.85
                }
            },
            // 7. Thin Hover Highlight Ring (visible ONLY on hovered hub)
            {
                id: 'hubs-hover-ring',
                type: 'circle',
                source: 'hubs-source',
                filter: ['==', ['get', 'id'], '__none__'],
                paint: {
                    'circle-color': 'rgba(254, 240, 138, 0.14)',
                    'circle-radius': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        1.4,
                        9.5,
                        5,
                        13,
                        9,
                        16
                    ],
                    'circle-stroke-width': 1.3,
                    'circle-stroke-color': '#FEF08A',
                    'circle-stroke-opacity': 0.92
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
                        11,
                        5,
                        15,
                        9,
                        19
                    ]
                }
            },
            // 9. Clean Orbital City Labels (major global hubs)
            {
                id: 'hubs-orbital-labels',
                type: 'symbol',
                source: 'hubs-source',
                minzoom: 1.2,
                filter: ['==', ['get', 'isOrbitalLabel'], 1],
                layout: {
                    'text-field': ['get', 'city'],
                    'text-font': ['Open Sans Semibold', 'Open Sans Regular'],
                    'text-size': ['interpolate', ['linear'], ['zoom'], 1.5, 10.5, 5, 12.5],
                    'text-offset': [0, 1.05],
                    'text-anchor': 'top',
                    'text-allow-overlap': false,
                    'text-padding': 4
                },
                paint: {
                    'text-color': '#F8FAFC',
                    'text-halo-color': 'rgba(5, 12, 27, 0.92)',
                    'text-halo-width': 1.6
                }
            },
            // 10. Regional Hub Labels (visible when zoomed in)
            {
                id: 'hubs-labels',
                type: 'symbol',
                source: 'hubs-source',
                minzoom: 3.2,
                filter: ['!=', ['get', 'isOrbitalLabel'], 1],
                layout: {
                    'text-field': ['get', 'city'],
                    'text-font': ['Open Sans Semibold', 'Open Sans Regular'],
                    'text-size': 10.5,
                    'text-offset': [0, 1.1],
                    'text-anchor': 'top',
                    'text-allow-overlap': false
                },
                paint: {
                    'text-color': '#FEF08A',
                    'text-halo-color': 'rgba(5, 12, 27, 0.92)',
                    'text-halo-width': 1.5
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

        useEffect(() => {
            const lookup = new Map<string, GlobalHub>();
            hubs.forEach((h) => lookup.set(h.id, h));
            hubsByIdRef.current = lookup;
        }, [hubs]);

        // Deterministic deep space starfield behind the 3D sphere
        const spaceStars = useMemo(() => {
            return Array.from({ length: 64 }).map((_, i) => ({
                id: i,
                left: `${(i * 37.3 + 4) % 98}%`,
                top: `${(i * 61.7 + 6) % 96}%`,
                size: i % 5 === 0 ? 2 : 1.2,
                opacity: 0.16 + (i % 4) * 0.16
            }));
        }, []);

        // Initialize Lightweight Inline Photographic 3D Globe once
        useEffect(() => {
            const container = containerRef.current;
            if (!container) return;

            const styleSpec = buildNightEarthStyle(latestGeojsonRef.current);

            const map = new MapLibreMap({
                container,
                style: styleSpec,
                center: [12, 26],
                zoom: 1.85,
                minZoom: 1.3,
                maxZoom: 12,
                attributionControl: false,
                fadeDuration: 200
            });

            mapRef.current = map;
            map.getCanvas().style.cursor = 'grab';

            // Failsafe smooth reveal so globe is always visible within 450ms even on slow networks
            const readyFailsafe = setTimeout(() => {
                setIsGlobeReady(true);
            }, 450);

            map.on('style.load', () => {
                isStyleLoadedRef.current = true;
                try {
                    map.setProjection({ type: 'globe' });
                } catch {
                    /* projection already configured */
                }
            });

            map.once('load', () => {
                clearTimeout(readyFailsafe);
                isStyleLoadedRef.current = true;
                setIsGlobeReady(true);
            });

            // Silently absorb transient external tile errors to keep console clean
            map.on('error', () => {
                /* graceful tile fallback handled by carto-night-base + ocean backdrop */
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
        }, [geojsonData]);

        // Smoothly fly camera to focusedHub when selected from Directory or Global Search
        useEffect(() => {
            const map = mapRef.current;
            if (!map || !focusedHub || isHidden) return;
            try {
                map.flyTo({
                    center: [focusedHub.lng, focusedHub.lat],
                    zoom: Math.max(map.getZoom(), 2.8),
                    duration: 850,
                    essential: true
                });
            } catch {
                // Ignore flyTo race
            }
        }, [focusedHub, isHidden]);

        // Realign canvas smoothly when returning from overlay drawer
        useEffect(() => {
            if (!isHidden) {
                const t = setTimeout(() => {
                    mapRef.current?.resize();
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
                center: [12, 26],
                zoom: 1.85,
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
                        'radial-gradient(ellipse at 50% 48%, #091730 0%, #050C1B 64%, #030712 100%)'
                }}
            >
                {/* Deep Space Starfield Backdrop */}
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

                {/* Soft Blue-Gold Orbital Atmospheric Glow Behind the 3D Sphere */}
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-[1]"
                    style={{
                        background:
                            'radial-gradient(circle at 50% 48%, rgba(56,189,248,0.20) 0%, rgba(250,204,21,0.08) 38%, rgba(15,23,42,0.14) 62%, transparent 78%)'
                    }}
                />

                {/* Smoothly Faded-In MapLibre 3D WebGL Canvas (Zero Flicker) */}
                <div
                    ref={containerRef}
                    className={`relative z-10 w-full h-full transition-opacity duration-500 ${
                        isGlobeReady ? 'opacity-100' : 'opacity-0'
                    }`}
                />

                {/* Clean City Hover Tooltip (Città • Paese) */}
                {hoveredTooltip && (
                    <div
                        className="pointer-events-none absolute z-40 px-3 py-1.5 rounded-xl bg-[#0F172A]/95 backdrop-blur-xl border border-[#FEF08A]/45 shadow-[0_8px_24px_rgba(0,0,0,0.6)] flex items-center gap-2 font-mono whitespace-nowrap"
                        style={{
                            left: Math.max(12, hoveredTooltip.x + 14),
                            top: Math.max(12, hoveredTooltip.y - 38)
                        }}
                    >
                        <span className="text-sm leading-none">{hoveredTooltip.flag}</span>
                        <span className="text-[11px] font-black text-white">
                            {hoveredTooltip.city} • {hoveredTooltip.countryName}
                        </span>
                        {hoveredTooltip.symbol && (
                            <span className="text-[9px] font-bold text-[#FEF08A] bg-[#F59E0B]/20 px-1.5 py-0.5 rounded">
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
                            className="w-9 h-9 rounded-xl bg-[#0F172A]/88 hover:bg-[#1E293B] border border-white/15 hover:border-[#10B981]/70 text-slate-200 hover:text-[#10B981] flex items-center justify-center backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                            title="Zoom avanti"
                            aria-label="Zoom avanti"
                        >
                            <Plus className="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            onClick={handleZoomOut}
                            className="w-9 h-9 rounded-xl bg-[#0F172A]/88 hover:bg-[#1E293B] border border-white/15 hover:border-[#10B981]/70 text-slate-200 hover:text-[#10B981] flex items-center justify-center backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                            title="Zoom indietro"
                            aria-label="Zoom indietro"
                        >
                            <Minus className="w-4 h-4" />
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={handleResetGlobalView}
                        className="self-end h-9 px-3 rounded-xl bg-[#0F172A]/88 hover:bg-[#1E293B] border border-white/15 hover:border-[#FACC15]/70 text-[10px] font-mono font-bold text-slate-200 hover:text-[#FACC15] flex items-center gap-1.5 backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                        title="Reset Vista Globale"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Reset Vista</span>
                    </button>
                </div>

                {/* Bottom-Right Orbital Telemetry Badge */}
                <div className="pointer-events-none absolute right-3.5 bottom-20 md:bottom-5 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0F172A]/88 border border-white/15 backdrop-blur-xl text-[10px] font-mono font-bold text-slate-200 shadow-xl">
                    <Globe className="w-3 h-3 text-[#10B981]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#FDE047] shadow-[0_0_8px_#FDE047]" />
                    <span>
                        {UNIQUE_COUNTRIES_COUNT} PAESI · {hubs.length} HUB · GLOBE 3D
                    </span>
                </div>
            </div>
        );
    }
);

Mapbox3DGlobe.displayName = 'Mapbox3DGlobe';
export default Mapbox3DGlobe;
