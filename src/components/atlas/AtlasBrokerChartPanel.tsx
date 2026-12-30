// ============================================================================
// TRADYX ATLAS: SMALL PRICE CHART (src/components/atlas/AtlasBrokerChartPanel.tsx)
// The last point is the live price; the past is an indicative curve built from
// it (buildTimeframeSeries), not a real price history.
// ============================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
    Star,
    Maximize2,
    X,
    ArrowUpRight,
    ArrowDownRight
} from 'lucide-react';
import { AtlasLiveAsset, GlobalHub } from '../../types/atlas';
import { assetNameParts } from '../../lib/atlasLabels';
import { formatDecimal, formatPct, ICON_BUTTON, Segmented, signTone } from '../ui/kit';
import { PreselectedTradeAsset } from '../../store/useAtlasTradeStore';

export type AtlasChartTimeframe = '1H' | '1D' | '1W' | '1M' | '1Y';

interface ChartPoint {
    timestamp: number;
    price: number;
}

interface AtlasBrokerChartPanelProps {
    asset: AtlasLiveAsset;
    hub: GlobalHub;
    isLiveRunning: boolean;
    isStarred: boolean;
    onToggleWatchlist?: () => void;
    onOpenFullscreenChart?: (asset: AtlasLiveAsset) => void;
    onTradeDirection: (asset: PreselectedTradeAsset) => void;
    onClose?: () => void;
}

const TIMEFRAMES: AtlasChartTimeframe[] = ['1H', '1D', '1W', '1M', '1Y'];

const TIMEFRAME_LABELS: Record<AtlasChartTimeframe, { label: string; name: string }> = {
    '1H': { label: '1h', name: 'Un’ora' },
    '1D': { label: '1G', name: 'Un giorno' },
    '1W': { label: '1S', name: 'Una settimana' },
    '1M': { label: '1M', name: 'Un mese' },
    '1Y': { label: '1A', name: 'Un anno' }
};

const TF_CONFIG: Record<
    AtlasChartTimeframe,
    { points: number; stepMs: number; volatilityMult: number }
> = {
    '1H': { points: 80, stepMs: 45 * 1000, volatilityMult: 0.45 },
    '1D': { points: 80, stepMs: 18 * 60 * 1000, volatilityMult: 1.0 },
    '1W': { points: 80, stepMs: 2.1 * 60 * 60 * 1000, volatilityMult: 2.1 },
    '1M': { points: 80, stepMs: 9.0 * 60 * 60 * 1000, volatilityMult: 3.8 },
    '1Y': { points: 80, stepMs: 4.56 * 24 * 60 * 60 * 1000, volatilityMult: 9.2 }
};

function hashSeed(input: string): number {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return Math.abs(h) || 1337;
}

function mulberry32(seed: number): () => number {
    let a = seed;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Generates coherent historical price data anchored accurately to `currentPrice`
 * so switching 1H / 1D / 1W / 1M / 1Y produces smooth, realistic market curves.
 */
function buildTimeframeSeries(
    asset: AtlasLiveAsset,
    timeframe: AtlasChartTimeframe
): ChartPoint[] {
    const cfg = TF_CONFIG[timeframe];
    const now = Date.now();
    const basePrice = Number.isFinite(asset.price) && asset.price > 0 ? asset.price : 100;
    const dec = asset.decimals ?? (basePrice < 5 ? 4 : 2);

    const baseVol =
        asset.category === 'CRYPTO'
            ? 0.016
            : asset.category === 'FOREX'
            ? 0.0028
            : asset.category === 'BONDS'
            ? 0.008
            : 0.0095;

    const scaledVol = baseVol * cfg.volatilityMult;
    const rand = mulberry32(hashSeed(`${asset.symbol}-${timeframe}`));

    // Determine target starting price from asset.changePct scaled by timeframe
    const pctScale =
        timeframe === '1H'
            ? 0.25
            : timeframe === '1D'
            ? 1.0
            : timeframe === '1W'
            ? 2.2
            : timeframe === '1M'
            ? 4.0
            : 9.5;
    const targetChangePct = (asset.changePct || 0.35) * pctScale;
    const startPrice = Math.max(
        basePrice * 0.45,
        basePrice / (1 + targetChangePct / 100)
    );

    const pts: ChartPoint[] = [];
    let walk = 0;
    const rawOffsets: number[] = [0];

    for (let i = 1; i < cfg.points; i++) {
        const wave = Math.sin(i * 0.32 + rand() * 0.5) * scaledVol * 0.22;
        const shock = (rand() - 0.5) * scaledVol * 0.42;
        walk += wave + shock;
        rawOffsets.push(walk);
    }

    const finalWalk = rawOffsets[rawOffsets.length - 1] || 0;
    for (let i = 0; i < cfg.points; i++) {
        const t = i / (cfg.points - 1);
        const linear = startPrice + (basePrice - startPrice) * t;
        // Brownian bridge adjustment so point 0 == startPrice and last point == basePrice
        const bridgeNoise = (rawOffsets[i] - finalWalk * t) * basePrice * 0.65;
        const p =
            i === cfg.points - 1
                ? basePrice
                : Math.max(basePrice * 0.3, linear + bridgeNoise);
        pts.push({
            timestamp: now - (cfg.points - 1 - i) * cfg.stepMs,
            price: Number(p.toFixed(dec))
        });
    }

    return pts;
}

function formatAxisTime(ts: number, tf: AtlasChartTimeframe): string {
    const d = new Date(ts);
    if (tf === '1H' || tf === '1D') {
        return d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    }
    if (tf === '1W' || tf === '1M') {
        return d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short' });
    }
    return d.toLocaleDateString('it-IT', { month: 'short', year: '2-digit' });
}

function formatTooltipTime(ts: number, tf: AtlasChartTimeframe): string {
    const d = new Date(ts);
    if (tf === '1H' || tf === '1D') {
        return d.toLocaleString('it-IT', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
            second: tf === '1H' ? '2-digit' : undefined
        });
    }
    if (tf === '1W') {
        return d.toLocaleString('it-IT', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit'
        });
    }
    return d.toLocaleDateString('it-IT', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
}

function formatAssetPrice(val: number, decimals: number, unit?: string): string {
    if (!Number.isFinite(val) || val <= 0) return '—';
    const str = formatDecimal(val, decimals);
    if (unit === '%') return `${str}%`;
    return unit === '$' || unit === '€' ? `${str} ${unit}` : str;
}

export const AtlasBrokerChartPanel: React.FC<AtlasBrokerChartPanelProps> = ({
    asset,
    hub,
    isLiveRunning,
    isStarred,
    onToggleWatchlist,
    onOpenFullscreenChart,
    onTradeDirection,
    onClose
}) => {
    const [timeframe, setTimeframe] = useState<AtlasChartTimeframe>('1D');
    const [series, setSeries] = useState<ChartPoint[]>(() =>
        buildTimeframeSeries(asset, '1D')
    );
    const [hoverIndex, setHoverIndex] = useState<number | null>(null);

    const containerRef = useRef<HTMLDivElement | null>(null);
    const [chartSize, setChartSize] = useState<{ width: number; height: number }>({
        width: 360,
        height: 300
    });
    const lastExternalTickAtRef = useRef<number>(Date.now());

    const dec = asset.decimals ?? (asset.price < 5 ? 4 : 2);
    const gradientId = useMemo(
        () => `atlas-grad-${asset.id.replace(/[^a-zA-Z0-9_-]/g, '')}-${timeframe}`,
        [asset.id, timeframe]
    );

    // Measure full 100% container width dynamically via ResizeObserver (mathematically impossible to truncate)
    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;

        const updateSize = () => {
            const rect = el.getBoundingClientRect();
            const w = Math.max(260, Math.floor(rect.width));
            const h = Math.max(280, Math.floor(rect.height));
            setChartSize((prev) =>
                prev.width === w && prev.height === h ? prev : { width: w, height: h }
            );
        };

        updateSize();
        const ro = new ResizeObserver(updateSize);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    // Rebuild 80-point series when asset identity or timeframe changes
    useEffect(() => {
        setSeries(buildTimeframeSeries(asset, timeframe));
        setHoverIndex(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asset.id, asset.symbol, timeframe]);

    // Sync live 1-second tick from parent asset.price directly to the last data point
    useEffect(() => {
        if (!Number.isFinite(asset.price) || asset.price <= 0) return;
        lastExternalTickAtRef.current = Date.now();
        setSeries((prev) => {
            if (prev.length < 2) return prev;
            const last = prev[prev.length - 1];
            if (Math.abs(last.price - asset.price) < 1e-9) return prev;
            const next = prev.slice();
            next[next.length - 1] = {
                timestamp: Date.now(),
                price: Number(asset.price.toFixed(dec))
            };
            return next;
        });
    }, [asset.price, dec]);

    // Built-in 1000ms live broker heartbeat (guarantees smooth 1s updates even if parent ticks aren't active)
    useEffect(() => {
        if (!isLiveRunning) return;
        const vol =
            asset.category === 'CRYPTO'
                ? 0.0008
                : asset.category === 'FOREX'
                ? 0.00018
                : 0.00045;
        const timer = setInterval(() => {
            if (Date.now() - lastExternalTickAtRef.current < 1600) return;
            setSeries((prev) => {
                if (prev.length < 2) return prev;
                const last = prev[prev.length - 1];
                const delta = (Math.random() - 0.495) * last.price * vol;
                const nextPrice = Number(Math.max(0.0001, last.price + delta).toFixed(dec));
                const next = prev.slice();
                next[next.length - 1] = {
                    timestamp: Date.now(),
                    price: nextPrice
                };
                return next;
            });
        }, 1000);
        return () => clearInterval(timer);
    }, [isLiveRunning, asset.category, dec]);

    // Period calculations
    const firstPrice = series[0]?.price || asset.price || 1;
    const lastPrice = series[series.length - 1]?.price || asset.price || 1;
    const periodDelta = lastPrice - firstPrice;
    const periodDeltaPct = firstPrice > 0 ? (periodDelta / firstPrice) * 100 : asset.changePct;
    const isPositive = periodDelta >= 0;
    const strokeColor = isPositive ? 'rgb(var(--positive))' : 'rgb(var(--negative))';

    // Responsive SVG Layout Padding (Right Y-Axis + Bottom X-Axis)
    const padTop = 18;
    const padBottom = 28;
    const padLeft = 10;
    const padRight = formatDecimal(lastPrice, dec).length * 7 + 16;
    const plotW = Math.max(80, chartSize.width - padLeft - padRight);
    const plotH = Math.max(120, chartSize.height - padTop - padBottom);

    const { minPrice, maxPrice, priceRange, linePath, areaPath, coords } = useMemo(() => {
        if (series.length < 2) {
            return {
                minPrice: 0,
                maxPrice: 1,
                priceRange: 1,
                linePath: '',
                areaPath: '',
                coords: [] as Array<{ x: number; y: number; point: ChartPoint }>
            };
        }
        let minP = Infinity;
        let maxP = -Infinity;
        for (const pt of series) {
            if (pt.price < minP) minP = pt.price;
            if (pt.price > maxP) maxP = pt.price;
        }
        const rawRange = maxP - minP || Math.max(0.0001, maxP * 0.004);
        const padVal = rawRange * 0.12;
        const lo = minP - padVal;
        const hi = maxP + padVal;
        const span = hi - lo || 1;

        const mapped = series.map((pt, i) => {
            const x = padLeft + (i / (series.length - 1)) * plotW;
            const y = padTop + (1 - (pt.price - lo) / span) * plotH;
            return { x, y, point: pt };
        });

        const dLine = mapped
            .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
            .join(' ');
        const bottomY = (padTop + plotH).toFixed(1);
        const dArea = `${dLine} L${mapped[mapped.length - 1].x.toFixed(1)},${bottomY} L${mapped[0].x.toFixed(1)},${bottomY} Z`;

        return {
            minPrice: lo,
            maxPrice: hi,
            priceRange: span,
            linePath: dLine,
            areaPath: dArea,
            coords: mapped
        };
    }, [series, plotW, plotH, padLeft, padTop]);

    // 5 horizontal Y-axis levels
    const yTicks = useMemo(() => {
        const count = 5;
        return Array.from({ length: count }, (_, idx) => {
            const frac = idx / (count - 1);
            const value = maxPrice - frac * priceRange;
            const y = padTop + frac * plotH;
            return { value, y };
        });
    }, [maxPrice, priceRange, padTop, plotH]);

    // 4-5 vertical X-axis ticks
    const xTicks = useMemo(() => {
        if (coords.length < 2) return [];
        const count = chartSize.width < 420 ? 4 : 5;
        return Array.from({ length: count }, (_, idx) => {
            const dataIdx = Math.round((idx / (count - 1)) * (coords.length - 1));
            const c = coords[dataIdx];
            return {
                x: c.x,
                label: formatAxisTime(c.point.timestamp, timeframe)
            };
        });
    }, [coords, chartSize.width, timeframe]);

    const lastCoord = coords[coords.length - 1];
    const hoveredCoord =
        hoverIndex !== null && coords[hoverIndex] ? coords[hoverIndex] : null;

    const handlePointerInteraction = (clientX: number) => {
        const el = containerRef.current;
        if (!el || coords.length < 2) return;
        const rect = el.getBoundingClientRect();
        const relX = clientX - rect.left;
        const clampedX = Math.max(padLeft, Math.min(padLeft + plotW, relX));
        const ratio = (clampedX - padLeft) / plotW;
        const idx = Math.round(ratio * (coords.length - 1));
        setHoverIndex(Math.max(0, Math.min(coords.length - 1, idx)));
    };

    const launchTrade = (direction: 'LONG' | 'SHORT') => {
        onTradeDirection({
            symbol: asset.symbol,
            name: asset.name,
            assetClass: asset.category,
            price: asset.price,
            currency: asset.unit || hub.currencyCode,
            sourceCountry: `${hub.countryName}, ${hub.city}`,
            direction
        });
    };

    // Active display header price (shows hovered point when scrubbing, live price otherwise)
    const headerDisplayPrice = hoveredCoord ? hoveredCoord.point.price : asset.price;
    const headerDelta = hoveredCoord
        ? hoveredCoord.point.price - firstPrice
        : periodDelta;
    const headerDeltaPct =
        firstPrice > 0 ? (headerDelta / firstPrice) * 100 : periodDeltaPct;

    return (
        <div className="w-full min-w-0 rounded-[20px] bg-surface overflow-hidden">
            <div className="p-4 md:p-[18px] pb-3 space-y-3">
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                        <h3 className="text-base font-semibold tracking-[-0.01em] truncate">{asset.symbol}</h3>
                        <p className="text-[13px] text-muted truncate">
                            {assetNameParts(asset).title}
                            {!isLiveRunning && ', in pausa'}
                        </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        {onToggleWatchlist && (
                            <button
                                type="button"
                                aria-pressed={isStarred}
                                onClick={onToggleWatchlist}
                                aria-label={`${asset.symbol} tra i preferiti`}
                                title={isStarred ? 'Togli dai preferiti' : 'Aggiungi ai preferiti'}
                                className={`${ICON_BUTTON} md:!w-9 md:!h-9 ${isStarred ? '!text-amber' : ''}`}
                            >
                                <Star className={`w-4 h-4 ${isStarred ? 'fill-current' : ''}`} aria-hidden="true" />
                            </button>
                        )}
                        {onOpenFullscreenChart && (
                            <button
                                type="button"
                                onClick={() => onOpenFullscreenChart(asset)}
                                aria-label="Apri il grafico a tutto schermo"
                                title="A tutto schermo"
                                className={`${ICON_BUTTON} md:!w-9 md:!h-9`}
                            >
                                <Maximize2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                        )}
                        {onClose && (
                            <button
                                type="button"
                                onClick={onClose}
                                aria-label="Torna al primo mercato"
                                title="Torna al primo mercato"
                                className={`${ICON_BUTTON} md:!w-9 md:!h-9`}
                            >
                                <X className="w-4 h-4" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </div>

                <div>
                    <div className="flex items-baseline gap-2.5 flex-wrap tabular-nums">
                        <span
                            className={`text-[27px] leading-tight font-semibold tracking-[-0.03em] transition-colors ${
                                hoveredCoord
                                    ? ''
                                    : asset.flash === 'up'
                                    ? 'text-positive'
                                    : asset.flash === 'down'
                                    ? 'text-negative'
                                    : ''
                            }`}
                        >
                            {formatAssetPrice(headerDisplayPrice, dec, asset.unit)}
                        </span>
                        <span className={`text-sm font-medium ${signTone(headerDelta)}`}>
                            {formatPct(headerDeltaPct, 2)}
                        </span>
                    </div>
                    <p className="mt-1 flex flex-wrap gap-x-3 text-[13px] text-muted tabular-nums">
                        <span>Min {formatAssetPrice(asset.dayLow, dec, asset.unit)}</span>
                        <span>Max {formatAssetPrice(asset.dayHigh, dec, asset.unit)}</span>
                        <span>
                            Denaro e lettera {formatDecimal(asset.bid, dec)} / {formatDecimal(asset.ask, dec)}
                        </span>
                    </p>
                </div>

                <Segmented<(typeof TIMEFRAMES)[number]>
                    label="Periodo del grafico"
                    on="card"
                    stretch
                    options={TIMEFRAMES.map((tf) => ({ id: tf, ...TIMEFRAME_LABELS[tf] }))}
                    value={timeframe}
                    onChange={setTimeframe}
                />
            </div>

            {/* 2. 100% FULL-WIDTH INTERACTIVE SVG BROKER CANVAS */}
            <div
                ref={containerRef}
                onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    handlePointerInteraction(e.clientX);
                }}
                onPointerMove={(e) => {
                    handlePointerInteraction(e.clientX);
                }}
                onPointerLeave={() => setHoverIndex(null)}
                onPointerCancel={() => setHoverIndex(null)}
                className="w-full h-[300px] sm:h-[360px] min-w-0 relative select-none touch-none cursor-crosshair overflow-hidden"
            >
                <svg
                    width={chartSize.width}
                    height={chartSize.height}
                    viewBox={`0 0 ${chartSize.width} ${chartSize.height}`}
                    className="block w-full h-full"
                >
                    <defs>
                        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.30" />
                            <stop offset="85%" stopColor={strokeColor} stopOpacity="0.04" />
                            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
                        </linearGradient>
                    </defs>

                    {/* Subtle Horizontal Grid + Right Price Y-Axis Labels */}
                    {yTicks.map((tick, i) => (
                        <g key={`y-${i}`}>
                            <line
                                x1={padLeft}
                                y1={tick.y}
                                x2={padLeft + plotW}
                                y2={tick.y}
                                stroke="rgb(var(--line))"
                                strokeWidth="1"
                            />
                            <text
                                x={padLeft + plotW + 6}
                                y={tick.y + 4}
                                fill="rgb(var(--muted))"
                                fontSize="12"
                                fontFamily="Inter, ui-sans-serif, sans-serif"
                            >
                                {formatDecimal(tick.value, dec)}
                            </text>
                        </g>
                    ))}

                    {/* Subtle Vertical Grid + Bottom Date/Time X-Axis Labels */}
                    {xTicks.map((tick, i) => (
                        <g key={`x-${i}`}>
                            <line
                                x1={tick.x}
                                y1={padTop}
                                x2={tick.x}
                                y2={padTop + plotH}
                                stroke="rgb(var(--line))"
                                strokeWidth="1"
                            />
                            <text
                                x={tick.x}
                                y={chartSize.height - 9}
                                textAnchor={
                                    i === 0
                                        ? 'start'
                                        : i === xTicks.length - 1
                                        ? 'end'
                                        : 'middle'
                                }
                                fill="rgb(var(--muted))"
                                fontSize="12"
                                fontFamily="Inter, ui-sans-serif, sans-serif"
                            >
                                {tick.label}
                            </text>
                        </g>
                    ))}

                    {/* Right Y-Axis Divider */}
                    <line
                        x1={padLeft + plotW}
                        y1={padTop}
                        x2={padLeft + plotW}
                        y2={padTop + plotH}
                        stroke="rgb(var(--line))"
                        strokeWidth="1"
                    />

                    {/* Soft Vertical Gradient Area Fill */}
                    {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}

                    {/* Crisp Institutional Price Curve */}
                    {linePath && (
                        <path
                            d={linePath}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                    )}

                    {/* Live Horizontal Dashed Reference Line + Right-Axis Colored Live Price Pill */}
                    {lastCoord && (
                        <g>
                            <line
                                x1={padLeft}
                                y1={lastCoord.y}
                                x2={padLeft + plotW}
                                y2={lastCoord.y}
                                stroke={strokeColor}
                                strokeWidth="1"
                                strokeDasharray="3 3"
                                opacity="0.7"
                            />
                            {/* Pulsing Live Endpoint */}
                            <circle
                                cx={lastCoord.x}
                                cy={lastCoord.y}
                                r="5.5"
                                fill={strokeColor}
                                opacity="0.25"
                            />
                            <circle
                                cx={lastCoord.x}
                                cy={lastCoord.y}
                                r="3"
                                fill={strokeColor}
                                stroke="rgb(var(--bg))"
                                strokeWidth="1.2"
                            />
                            {/* Highlighted Live Price Badge on Right Y-Axis */}
                            <rect
                                x={padLeft + plotW + 2}
                                y={Math.max(4, Math.min(padTop + plotH - 16, lastCoord.y - 10))}
                                width={padRight - 4}
                                height={20}
                                rx={4}
                                fill={strokeColor}
                            />
                            <text
                                x={padLeft + plotW + 6}
                                y={Math.max(16, Math.min(padTop + plotH - 4, lastCoord.y + 4))}
                                fill="rgb(var(--bg))"
                                fontSize="12"
                                fontWeight="600"
                                fontFamily="Inter, ui-sans-serif, sans-serif"
                            >
                                {formatDecimal(lastPrice, dec)}
                            </text>
                        </g>
                    )}

                    {/* Interactive Pointer / Touch Crosshair */}
                    {hoveredCoord && (
                        <g>
                            <line
                                x1={hoveredCoord.x}
                                y1={padTop}
                                x2={hoveredCoord.x}
                                y2={padTop + plotH}
                                stroke="rgb(var(--muted))"
                                strokeWidth="1"
                                strokeDasharray="3 3"
                            />
                            <line
                                x1={padLeft}
                                y1={hoveredCoord.y}
                                x2={padLeft + plotW}
                                y2={hoveredCoord.y}
                                stroke="rgb(var(--muted))"
                                strokeWidth="1"
                                strokeDasharray="3 3"
                            />
                            <circle
                                cx={hoveredCoord.x}
                                cy={hoveredCoord.y}
                                r="4.5"
                                fill="rgb(var(--primary))"
                                stroke="rgb(var(--bg))"
                                strokeWidth="2"
                            />
                        </g>
                    )}
                </svg>

                {/* Floating Crosshair Tooltip (Clamped safely inside chart container) */}
                {hoveredCoord && (
                    <div
                        className="pointer-events-none absolute top-2.5 z-20 px-2.5 py-1.5 rounded-xl bg-raised text-sm"
                        style={{
                            left: Math.max(
                                8,
                                Math.min(chartSize.width - 175, hoveredCoord.x - 80)
                            )
                        }}
                    >
                        <div className="text-text font-semibold tabular-nums">
                            {formatAssetPrice(hoveredCoord.point.price, dec, asset.unit)}
                        </div>
                        <div className="text-muted text-[13px] tabular-nums">
                            {formatTooltipTime(hoveredCoord.point.timestamp, timeframe)}
                        </div>
                    </div>
                )}
            </div>

            <p className="px-4 md:px-[18px] pt-2 text-[13px] text-muted">
                Il prezzo di ora è reale quando disponibile, l’andamento passato è indicativo.
            </p>
            <div className="p-4 md:p-[18px] pt-3 grid grid-cols-2 gap-2.5">
                <button
                    type="button"
                    onClick={() => launchTrade('LONG')}
                    className="h-11 rounded-xl bg-positive hover:bg-positive/90 text-bg text-[15px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                    <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Long
                </button>
                <button
                    type="button"
                    onClick={() => launchTrade('SHORT')}
                    className="h-11 rounded-xl bg-negative hover:bg-negative/90 text-bg text-[15px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                    <ArrowDownRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Short
                </button>
            </div>
        </div>
    );
};

export const AtlasBrokerChart = AtlasBrokerChartPanel;
export default AtlasBrokerChartPanel;
