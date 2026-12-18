// ============================================================================
// TRADYX ATLAS — ZERO-KEY MAPLIBRE GL JS 3D VECTOR NIGHT-EARTH GLOBE
// (src/components/atlas/Mapbox3DGlobe.tsx)
// - 100% Zero-Key open-source WebGL 3D Globe (maplibre-gl v6 + Carto Dark Matter)
// - True spherical projection ({ type: 'globe' }) + orbital sky atmosphere
// - Night-Earth calibrated layers: abyssal oceans (#050914), slate land (#12213D),
//   crisp national borders (#38BDF8 @ 0.35), subtle regional borders
// - 3 GPU-native GeoJSON layers (hubs-glow, hubs-core, hubs-labels) — ZERO DOM markers
// - Full vector sharpness from zoom 1.3 to 12, ResizeObserver & clean cleanup
// ============================================================================

import React, { useEffect, useRef, useMemo, useState } from 'react';
import {
    Map as MapLibreMap,
    GeoJSONSource,
    MapLayerMouseEvent,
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

const CARTO_DARK_MATTER_STYLE =
    'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

const NASA_BLACK_MARBLE_TILES =
    'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png';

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

export const Mapbox3DGlobe: React.FC<Mapbox3DGlobeProps> = React.memo(
    ({ hubs, onSelectHub, isHidden, focusedHub }) => {
        const containerRef = useRef<HTMLDivElement | null>(null);
        const mapRef = useRef<MapLibreMap | null>(null);
        const isStyleLoadedRef = useRef<boolean>(false);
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
                opacity: 0.18 + (i % 4) * 0.17
            }));
        }, []);

        // Initialize MapLibre GL JS 3D Globe once
        useEffect(() => {
            const container = containerRef.current;
            if (!container) return;

            const map = new MapLibreMap({
                container,
                style: CARTO_DARK_MATTER_STYLE,
                center: [12, 25],
                zoom: 1.85,
                minZoom: 1.3,
                maxZoom: 12,
                attributionControl: false
            });

            mapRef.current = map;
            map.getCanvas().style.cursor = 'grab';

            map.on('style.load', () => {
                isStyleLoadedRef.current = true;

                // 1. Activate Native 3D Spherical Globe Projection & Orbital Atmosphere
                try {
                    map.setProjection({ type: 'globe' });
                } catch {
                    /* projection fallback */
                }

                try {
                    map.setSky({
                        'sky-color': '#071022',
                        'sky-horizon-blend': 0.72,
                        'horizon-color': '#60A5FA',
                        'horizon-fog-blend': 0.65,
                        'fog-color': '#1D4ED8',
                        'fog-ground-blend': 0.34,
                        'atmosphere-blend': [
                            'interpolate',
                            ['linear'],
                            ['zoom'],
                            0,
                            1.0,
                            5,
                            0.62,
                            7,
                            0
                        ]
                    });
                } catch {
                    /* sky fallback */
                }

                // 1b. NASA VIIRS Black Marble High-Res Earth-at-Night Urban Lights Layer (Bright Reference Blue-Gold Marble)
                try {
                    if (!map.getSource('nasa-night-lights')) {
                        map.addSource('nasa-night-lights', {
                            type: 'raster',
                            tiles: [NASA_BLACK_MARBLE_TILES],
                            tileSize: 256,
                            maxzoom: 8,
                            attribution: 'NASA Earth Observatory / VIIRS Black Marble'
                        });
                    }
                    if (!map.getLayer('nasa-night-lights-layer')) {
                        const firstBorderLayer = (map.getStyle()?.layers || []).find(
                            (l) => l.id === 'boundary_country_inner' || l.id.includes('boundary')
                        )?.id;
                        map.addLayer(
                            {
                                id: 'nasa-night-lights-layer',
                                type: 'raster',
                                source: 'nasa-night-lights',
                                paint: {
                                    'raster-opacity': 0.96,
                                    'raster-contrast': 0.22,
                                    'raster-saturation': 0.55,
                                    'raster-brightness-min': 0.14,
                                    'raster-brightness-max': 1.0
                                }
                            },
                            firstBorderLayer
                        );
                    }
                } catch {
                    // Graceful vector-only fallback if raster source unavailable
                }

                // 2. Customize Carto Dark Matter Vector Layers for Brighter Continents & Crisp Borders
                const styleLayers = map.getStyle()?.layers || [];
                for (const layer of styleLayers) {
                    const id = layer.id;
                    try {
                        if (layer.type === 'background') {
                            map.setPaintProperty(id, 'background-color', '#1E3150');
                        } else if (
                            (id === 'landcover' ||
                                id === 'landuse' ||
                                id === 'landuse_residential' ||
                                id === 'park_national_park' ||
                                id === 'park_nature_reserve') &&
                            layer.type === 'fill'
                        ) {
                            map.setPaintProperty(id, 'fill-color', '#1E3150');
                        } else if (
                            (id === 'water' || id === 'water_shadow') &&
                            layer.type === 'fill'
                        ) {
                            map.setPaintProperty(id, 'fill-color', '#0B1A33');
                        } else if (id === 'waterway' && layer.type === 'line') {
                            map.setPaintProperty(id, 'line-color', '#12294D');
                        } else if (id === 'boundary_country_inner' && layer.type === 'line') {
                            map.setPaintProperty(id, 'line-color', '#38BDF8');
                            map.setPaintProperty(id, 'line-opacity', 0.62);
                            map.setPaintProperty(id, 'line-width', 1.15);
                        } else if (id === 'boundary_country_outline' && layer.type === 'line') {
                            map.setPaintProperty(id, 'line-color', '#0F2547');
                            map.setPaintProperty(id, 'line-opacity', 0.55);
                        } else if (
                            (id === 'boundary_state' || id === 'boundary_county') &&
                            layer.type === 'line'
                        ) {
                            map.setPaintProperty(id, 'line-color', 'rgba(186, 230, 253, 0.24)');
                        } else if (
                            (id === 'building' || id === 'building-top') &&
                            layer.type === 'fill'
                        ) {
                            map.setPaintProperty(id, 'fill-color', '#2A436B');
                        }
                    } catch {
                        // Skip layers with incompatible paint expressions
                    }
                }

                // 3. GPU-Native Subtle Realistic Urban Light Points (No Giant Flat Yellow Dots!)
                if (!map.getSource('hubs-source')) {
                    map.addSource('hubs-source', {
                        type: 'geojson',
                        data: latestGeojsonRef.current
                    });
                }

                // Layer 1: Soft Diffused Warm Amber Urban Aura
                if (!map.getLayer('hubs-aura')) {
                    map.addLayer({
                        id: 'hubs-aura',
                        type: 'circle',
                        source: 'hubs-source',
                        paint: {
                            'circle-color': '#F59E0B',
                            'circle-blur': 1.5,
                            'circle-opacity': 0.26,
                            'circle-radius': [
                                'interpolate',
                                ['linear'],
                                ['zoom'],
                                1.4,
                                8,
                                4.5,
                                12,
                                9,
                                16
                            ]
                        }
                    });
                }

                // Layer 2: Delicate Golden Inner Halo
                if (!map.getLayer('hubs-glow')) {
                    map.addLayer({
                        id: 'hubs-glow',
                        type: 'circle',
                        source: 'hubs-source',
                        paint: {
                            'circle-color': '#FBBF24',
                            'circle-blur': 0.85,
                            'circle-opacity': 0.48,
                            'circle-radius': [
                                'interpolate',
                                ['linear'],
                                ['zoom'],
                                1.4,
                                3.6,
                                4.5,
                                5.6,
                                9,
                                7.8
                            ]
                        }
                    });
                }

                // Layer 3: Fine Realistic White-Gold Pinpoint Core (2px -> 3.4px)
                if (!map.getLayer('hubs-core')) {
                    map.addLayer({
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
                                3.4
                            ],
                            'circle-stroke-width': 0.6,
                            'circle-stroke-color': '#FDE68A',
                            'circle-stroke-opacity': 0.85
                        }
                    });
                }

                // Layer 4: Thin Hover Highlight Ring (visible ONLY on hovered city)
                if (!map.getLayer('hubs-hover-ring')) {
                    map.addLayer({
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
                            'circle-stroke-width': 1.4,
                            'circle-stroke-color': '#FEF08A',
                            'circle-stroke-opacity': 0.95
                        }
                    });
                }

                // Layer 5: Generous Invisible Hit Target for Smooth Click & Hover
                if (!map.getLayer('hubs-hit')) {
                    map.addLayer({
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
                    });
                }

                // Layer 3a: Primary Orbital City Labels (visible right from global orbital view)
                if (!map.getLayer('hubs-orbital-labels')) {
                    map.addLayer({
                        id: 'hubs-orbital-labels',
                        type: 'symbol',
                        source: 'hubs-source',
                        minzoom: 1.2,
                        filter: ['==', ['get', 'isOrbitalLabel'], 1],
                        layout: {
                            'text-field': ['get', 'city'],
                            'text-font': [
                                'Montserrat SemiBold',
                                'Open Sans Bold',
                                'Noto Sans Regular'
                            ],
                            'text-size': [
                                'interpolate',
                                ['linear'],
                                ['zoom'],
                                1.5,
                                10.5,
                                5,
                                12.5
                            ],
                            'text-offset': [0, 1.05],
                            'text-anchor': 'top',
                            'text-allow-overlap': false,
                            'text-padding': 4
                        },
                        paint: {
                            'text-color': '#F8FAFC',
                            'text-halo-color': 'rgba(3, 6, 14, 0.92)',
                            'text-halo-width': 1.6
                        }
                    });
                }

                // Layer 3b: Full 137-Hub City Labels (visible from regional zoom 3.2+)
                if (!map.getLayer('hubs-labels')) {
                    map.addLayer({
                        id: 'hubs-labels',
                        type: 'symbol',
                        source: 'hubs-source',
                        minzoom: 3.2,
                        filter: ['!=', ['get', 'isOrbitalLabel'], 1],
                        layout: {
                            'text-field': ['get', 'city'],
                            'text-font': [
                                'Montserrat SemiBold',
                                'Open Sans Bold',
                                'Noto Sans Regular'
                            ],
                            'text-size': 10.5,
                            'text-offset': [0, 1.1],
                            'text-anchor': 'top',
                            'text-allow-overlap': false
                        },
                        paint: {
                            'text-color': '#FEF08A',
                            'text-halo-color': '#050914',
                            'text-halo-width': 1.5
                        }
                    });
                }
            });

            // Guaranteed GPU Click & Smooth Hover Ring + Tooltip Handling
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

            // ResizeObserver keeps WebGL canvas razor-sharp on viewport changes
            const ro = new ResizeObserver(() => {
                if (mapRef.current && container.offsetWidth > 0 && container.offsetHeight > 0) {
                    mapRef.current.resize();
                }
            });
            ro.observe(container);

            return () => {
                ro.disconnect();
                isStyleLoadedRef.current = false;
                map.remove();
                mapRef.current = null;
            };
        }, []);

        // Update GPU GeoJSON data in place when continent or search filter changes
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
                    duration: 900,
                    essential: true
                });
            } catch {
                // Ignore flyTo race
            }
        }, [focusedHub, isHidden]);

        // Realign canvas smoothly when returning from CountryDrilldownDrawer
        useEffect(() => {
            if (!isHidden) {
                const t = setTimeout(() => {
                    mapRef.current?.resize();
                }, 50);
                return () => clearTimeout(t);
            }
        }, [isHidden]);

        const handleZoomIn = () => {
            mapRef.current?.zoomIn({ duration: 280 });
        };

        const handleZoomOut = () => {
            mapRef.current?.zoomOut({ duration: 280 });
        };

        const handleResetGlobalView = () => {
            mapRef.current?.flyTo({
                center: [12, 25],
                zoom: 1.85,
                pitch: 0,
                bearing: 0,
                duration: 850
            });
        };

        return (
            <div
                className={`${isHidden ? 'hidden' : 'block'} relative w-full h-full overflow-hidden`}
                style={{
                    background:
                        'radial-gradient(ellipse at 50% 48%, #071329 0%, #03060E 65%, #020409 100%)'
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

                {/* Vivid Blue-Gold Orbital Atmospheric Glow Behind the 3D Sphere */}
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-[1]"
                    style={{
                        background:
                            'radial-gradient(circle at 50% 48%, rgba(56,189,248,0.28) 0%, rgba(250,204,21,0.12) 38%, rgba(15,23,42,0.18) 62%, transparent 78%)'
                    }}
                />

                {/* MapLibre GL JS 3D WebGL Canvas */}
                <div ref={containerRef} className="relative z-10 w-full h-full" />

                {/* Clean City Hover Tooltip (Città • Paese) */}
                {hoveredTooltip && (
                    <div
                        className="pointer-events-none absolute z-40 px-3 py-1.5 rounded-xl bg-[#0B101B]/95 backdrop-blur-xl border border-[#FEF08A]/45 shadow-[0_8px_24px_rgba(0,0,0,0.65)] flex items-center gap-2 font-mono whitespace-nowrap"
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
                            className="w-9 h-9 rounded-xl bg-[#0B101B]/85 hover:bg-[#111827] border border-white/10 hover:border-[#10B981]/70 text-slate-200 hover:text-[#10B981] flex items-center justify-center backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                            title="Zoom avanti"
                            aria-label="Zoom avanti"
                        >
                            <Plus className="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            onClick={handleZoomOut}
                            className="w-9 h-9 rounded-xl bg-[#0B101B]/85 hover:bg-[#111827] border border-white/10 hover:border-[#10B981]/70 text-slate-200 hover:text-[#10B981] flex items-center justify-center backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                            title="Zoom indietro"
                            aria-label="Zoom indietro"
                        >
                            <Minus className="w-4 h-4" />
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={handleResetGlobalView}
                        className="self-end h-9 px-3 rounded-xl bg-[#0B101B]/85 hover:bg-[#111827] border border-white/10 hover:border-[#FACC15]/70 text-[10px] font-mono font-bold text-slate-200 hover:text-[#FACC15] flex items-center gap-1.5 backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                        title="Reset Vista Globale"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Reset Vista</span>
                    </button>
                </div>

                {/* Bottom-Right Orbital Telemetry Badge */}
                <div className="pointer-events-none absolute right-3.5 bottom-20 md:bottom-5 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0B101B]/85 border border-white/10 backdrop-blur-xl text-[10px] font-mono font-bold text-slate-200 shadow-xl">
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
