// ============================================================================
// TRADYX ATLAS — 100% ZERO-API-KEY LOCAL NASA EARTH-AT-NIGHT 3D GLOBE
// (src/components/atlas/Mapbox3DGlobe.tsx)
// - ZERO external tile servers, ZERO external style JSON, ZERO API key watermarks
// - Serves local Web-Mercator-calibrated NASA Black Marble texture
//   (/textures/earth-night-mercator.jpg) + local Natural Earth borders
//   (/textures/countries-borders.geojson) directly from Vercel Edge CDN
// - True 3D spherical projection ({ type: 'globe' }) + soft blue-gold atmosphere
// - 60fps zero-re-render projected orbital city labels + GPU golden hub lights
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

const LOCAL_EARTH_TEXTURE_URL = '/textures/earth-orbital-mercator.jpg';
const LOCAL_BORDERS_GEOJSON_URL = '/textures/countries-borders.geojson';
const MERCATOR_MAX_LAT = 85.051129;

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
                isFlagship: h.isFlagship ? 1 : 0
            }
        }))
    };
}

function buildLocalOrbitalGlobeStyle(
    initialHubsGeoJSON: ReturnType<typeof buildHubsGeoJSON>
): StyleSpecification {
    return {
        version: 8,
        name: 'Tradyx Neutral Daylight Orbital 3D Globe',
        projection: { type: 'globe' },
        sky: {
            'sky-color': '#0B0F17',
            'sky-horizon-blend': 0.35,
            'horizon-color': '#CBD5E1',
            'horizon-fog-blend': 0.12,
            'fog-color': '#080C12',
            'fog-ground-blend': 0,
            'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.55, 4, 0.25, 6.5, 0]
        },
        sources: {
            'earth-orbital': {
                type: 'image',
                url: LOCAL_EARTH_TEXTURE_URL,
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
            // 1. Neutral Dark Charcoal-Slate Ocean Backdrop (#080C12, ZERO blue wash)
            {
                id: 'ocean-backdrop',
                type: 'background',
                paint: {
                    'background-color': '#080C12'
                }
            },
            // 2. Local Desaturated Warm-Stone Daylight Relief + Subtle Golden City Lights (Zero API Key)
            {
                id: 'earth-orbital-layer',
                type: 'raster',
                source: 'earth-orbital',
                paint: {
                    'raster-opacity': 1,
                    'raster-contrast': 0.04,
                    'raster-saturation': 0,
                    'raster-brightness-min': 0,
                    'raster-brightness-max': 1.0,
                    'raster-resampling': 'linear',
                    'raster-fade-duration': 0
                }
            },
            // 3. Subtle Neutral National Borders (Natural Earth 110m Local GeoJSON)
            {
                id: 'country-borders-layer',
                type: 'line',
                source: 'countries-borders',
                paint: {
                    'line-color': 'rgba(248, 250, 252, 0.20)',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 1.4, 0.65, 5, 1.0]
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
                    'circle-opacity': 0.25,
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
                    'circle-opacity': 0.48,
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
                        1.9,
                        4.5,
                        2.6,
                        9,
                        3.4
                    ],
                    'circle-stroke-width': 0.65,
                    'circle-stroke-color': '#FDE68A',
                    'circle-stroke-opacity': 0.88
                }
            },
            // 7. Thin Hover Highlight Ring (visible ONLY on hovered hub)
            {
                id: 'hubs-hover-ring',
                type: 'circle',
                source: 'hubs-source',
                filter: ['==', ['get', 'id'], '__none__'],
                paint: {
                    'circle-color': 'rgba(254, 240, 138, 0.16)',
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

        // Clean curated orbital city labels (zero external glyph server needed)
        const orbitalLabelHubs = useMemo(() => {
            const seen = new Set<string>();
            return hubs.filter((h) => {
                if (!ORBITAL_LABEL_CITIES.has(h.city)) return false;
                if (seen.has(h.city)) return false;
                seen.add(h.city);
                return true;
            });
        }, [hubs]);

        const orbitalLabelHubsRef = useRef(orbitalLabelHubs);
        orbitalLabelHubsRef.current = orbitalLabelHubs;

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

        // Sync 60fps projected city labels directly via DOM transform (zero React re-renders)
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
            const minDot = zoom < 3.2 ? 0.28 : -0.15;

            const placedBoxes: Array<{ x: number; y: number }> = [];

            for (const hub of orbitalLabelHubsRef.current) {
                const el = labelNodesRef.current[hub.id];
                if (!el) continue;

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
                if (pt.x < 16 || pt.x > width - 16 || pt.y < 16 || pt.y > height - 24) {
                    el.style.opacity = '0';
                    el.style.pointerEvents = 'none';
                    continue;
                }

                // Lightweight collision avoidance so European hubs never overlap
                const collides = placedBoxes.some(
                    (b) => Math.abs(b.x - pt.x) < 58 && Math.abs(b.y - pt.y) < 18
                );
                if (collides && zoom < 3.4) {
                    el.style.opacity = '0';
                    el.style.pointerEvents = 'none';
                    continue;
                }

                placedBoxes.push({ x: pt.x, y: pt.y });
                el.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${(pt.y + 8).toFixed(1)}px, 0) translateX(-50%)`;
                el.style.opacity = '1';
                el.style.pointerEvents = 'auto';
            }
        };

        // Initialize 100% Local Zero-API-Key 3D Globe once
        useEffect(() => {
            const container = containerRef.current;
            if (!container) return;

            const styleSpec = buildLocalOrbitalGlobeStyle(latestGeojsonRef.current);

            const map = new MapLibreMap({
                container,
                style: styleSpec,
                center: [12, 28],
                zoom: 1.9,
                minZoom: 1.3,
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
                center: [12, 28],
                zoom: 1.9,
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
                        'radial-gradient(ellipse at 50% 48%, #151922 0%, #0C1017 62%, #080B10 100%)'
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

                {/* Subtle Outer Rim-Only Atmospheric Glow Behind Sphere (Zero Blue Wash Over Land) */}
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-[1]"
                    style={{
                        background:
                            'radial-gradient(circle at 50% 48%, transparent 32%, rgba(226,232,240,0.08) 44%, rgba(186,230,253,0.11) 50%, transparent 64%)'
                    }}
                />

                {/* Smoothly Faded-In MapLibre 3D WebGL Canvas (Local Neutral Daylight Orbital Earth) */}
                <div
                    ref={containerRef}
                    className={`relative z-10 w-full h-full transition-opacity duration-500 ${
                        isGlobeReady ? 'opacity-100' : 'opacity-0'
                    }`}
                />

                {/* Crisp Zero-External-Font Projected City Labels (Clickable) */}
                <div
                    className={`pointer-events-none absolute inset-0 z-20 overflow-hidden transition-opacity duration-500 ${
                        isGlobeReady ? 'opacity-100' : 'opacity-0'
                    }`}
                >
                    {orbitalLabelHubs.map((hub) => (
                        <button
                            key={hub.id}
                            ref={(node) => {
                                labelNodesRef.current[hub.id] = node;
                            }}
                            type="button"
                            onClick={() => onSelectHub(hub)}
                            style={{ opacity: 0, willChange: 'transform, opacity' }}
                            className="absolute top-0 left-0 px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold tracking-tight text-slate-100 hover:text-[#FACC15] drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] cursor-pointer transition-colors whitespace-nowrap"
                        >
                            {hub.city}
                        </button>
                    ))}
                </div>

                {/* Clean City Hover Tooltip (Città • Paese) */}
                {hoveredTooltip && (
                    <div
                        className="pointer-events-none absolute z-40 px-3 py-1.5 rounded-xl bg-[#161F30]/95 backdrop-blur-xl border border-[#FACC15]/45 shadow-[0_8px_24px_rgba(0,0,0,0.5)] flex items-center gap-2 font-mono whitespace-nowrap"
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
                            <span className="text-[9px] font-bold text-[#FACC15] bg-[#F59E0B]/20 px-1.5 py-0.5 rounded">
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
                            className="w-9 h-9 rounded-xl bg-[#161F30]/88 hover:bg-[#1E293B] border border-white/15 hover:border-[#F59E0B]/70 text-slate-200 hover:text-[#FACC15] flex items-center justify-center backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                            title="Zoom avanti"
                            aria-label="Zoom avanti"
                        >
                            <Plus className="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            onClick={handleZoomOut}
                            className="w-9 h-9 rounded-xl bg-[#161F30]/88 hover:bg-[#1E293B] border border-white/15 hover:border-[#F59E0B]/70 text-slate-200 hover:text-[#FACC15] flex items-center justify-center backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                            title="Zoom indietro"
                            aria-label="Zoom indietro"
                        >
                            <Minus className="w-4 h-4" />
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={handleResetGlobalView}
                        className="self-end h-9 px-3 rounded-xl bg-[#161F30]/88 hover:bg-[#1E293B] border border-white/15 hover:border-[#FACC15]/70 text-[10px] font-mono font-bold text-slate-200 hover:text-[#FACC15] flex items-center gap-1.5 backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                        title="Reset Vista Globale"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Reset Vista</span>
                    </button>
                </div>

                {/* Bottom-Right Orbital Telemetry Badge */}
                <div className="pointer-events-none absolute right-3.5 bottom-20 md:bottom-5 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#161F30]/85 border border-white/15 backdrop-blur-xl text-[10px] font-mono font-bold text-slate-200 shadow-xl">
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
