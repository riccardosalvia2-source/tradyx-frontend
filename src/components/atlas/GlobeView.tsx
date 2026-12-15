// ============================================================================
// TRADYX ATLAS — 3D ORBITAL NIGHT-EARTH GLOBE VIEW WITH VECTOR SVG FALLBACK
// (src/components/atlas/GlobeView.tsx)
// Uses MapLibre GL 3D WebGL Globe (137 golden/amber radial-glow financial hubs,
// orbital atmosphere, visible borders, zero theme switch) with an automatic
// Night-Earth SVG orbital projection fallback if WebGL is unavailable.
// ============================================================================

import React, { useMemo } from 'react';
import { Globe } from 'lucide-react';
import { GlobalHub } from '../../types/atlas';
import { UNIQUE_COUNTRIES_COUNT } from '../../data/globalHubs';
import { Mapbox3DGlobe } from './Mapbox3DGlobe';

export interface GlobeViewProps {
    hubs: GlobalHub[];
    onSelectHub: (hub: GlobalHub) => void;
    isHidden: boolean;
    focusedHub?: GlobalHub | null;
}

function isWebGLAvailable(): boolean {
    if (typeof window === 'undefined') return false;
    try {
        const canvas = document.createElement('canvas');
        return Boolean(
            window.WebGLRenderingContext &&
                (canvas.getContext('webgl2') ||
                    canvas.getContext('webgl') ||
                    canvas.getContext('experimental-webgl'))
        );
    } catch {
        return false;
    }
}

const VectorOrbitalFallback: React.FC<GlobeViewProps> = ({
    hubs,
    onSelectHub,
    isHidden
}) => {
    const projectedHubs = useMemo(
        () =>
            hubs.map((hub) => ({
                hub,
                x: ((hub.lng + 180) / 360) * 1000,
                y: ((90 - hub.lat) / 180) * 500
            })),
        [hubs]
    );

    if (isHidden) return null;

    return (
        <div
            className="relative w-full h-full flex items-center justify-center overflow-hidden"
            style={{
                background:
                    'radial-gradient(ellipse at 50% 48%, #071329 0%, #03060E 65%, #020409 100%)'
            }}
        >
            <svg
                viewBox="0 0 1000 500"
                className="w-full h-full max-h-[82dvh] object-contain px-4"
                role="img"
                aria-label="Mappa Globale Hub Finanziari ATLAS"
            >
                <defs>
                    <radialGradient id="atlasHubGlow" cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stopColor="#FACC15" stopOpacity="0.85" />
                        <stop offset="50%" stopColor="#F59E0B" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
                    </radialGradient>
                </defs>

                {/* Orbital Lat/Lng Graticule */}
                {[100, 200, 250, 300, 400].map((y) => (
                    <line
                        key={`lat-${y}`}
                        x1="0"
                        y1={y}
                        x2="1000"
                        y2={y}
                        stroke="rgba(56,189,248,0.12)"
                        strokeWidth={y === 250 ? 1 : 0.6}
                        strokeDasharray={y === 250 ? undefined : '4 4'}
                    />
                ))}
                {[125, 250, 375, 500, 625, 750, 875].map((x) => (
                    <line
                        key={`lng-${x}`}
                        x1={x}
                        y1="0"
                        x2={x}
                        y2="500"
                        stroke="rgba(56,189,248,0.10)"
                        strokeWidth="0.6"
                        strokeDasharray="4 4"
                    />
                ))}

                {/* Interactive Golden/Amber Hub Nodes */}
                {projectedHubs.map(({ hub, x, y }) => (
                    <g
                        key={hub.id}
                        onClick={() => onSelectHub(hub)}
                        className="cursor-pointer group"
                    >
                        <circle
                            cx={x}
                            cy={y}
                            r={hub.isFlagship ? 14 : 9}
                            fill="url(#atlasHubGlow)"
                        />
                        <circle
                            cx={x}
                            cy={y}
                            r={hub.isFlagship ? 3.5 : 2.3}
                            fill="#FDE047"
                            stroke="#F59E0B"
                            strokeWidth="1"
                        />
                        <title>
                            {hub.countryName} · {hub.city} ({hub.primaryIndex.symbol})
                        </title>
                    </g>
                ))}
            </svg>

            <div className="pointer-events-none absolute right-3.5 bottom-24 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#070A12]/90 border border-white/10 backdrop-blur-xl text-[10px] font-mono font-bold text-slate-200 shadow-xl">
                <Globe className="w-3 h-3 text-[#10B981]" />
                <span className="w-1.5 h-1.5 rounded-full bg-[#FDE047]" />
                <span>
                    {UNIQUE_COUNTRIES_COUNT} PAESI · {hubs.length} HUB · VECTOR FALLBACK
                </span>
            </div>
        </div>
    );
};

export const GlobeView: React.FC<GlobeViewProps> = React.memo((props) => {
    const hasWebGL = useMemo(() => isWebGLAvailable(), []);
    if (!hasWebGL) {
        return <VectorOrbitalFallback {...props} />;
    }
    return <Mapbox3DGlobe {...props} />;
});

GlobeView.displayName = 'GlobeView';
export default GlobeView;
