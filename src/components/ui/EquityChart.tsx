// ============================================================================
// TRADYX BALANCE LINE (src/components/ui/EquityChart.tsx)
// Home (on the blue card) and Stats (on a card, with the drawdown below).
// Drawn at the real pixel size of its box, so line, dot and labels never stretch.
// Mouse, touch and arrow keys move the reading line along the points.
// ============================================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EquityCurvePoint } from '../../lib/equity';
import { formatPct } from './kit';

interface EquityChartProps {
    /** `equity` already in the shown currency */
    points: EquityCurvePoint[];
    /** Smallest value range to draw, so a flat balance is not blown up */
    minSpan: number;
    formatValue: (value: number) => string;
    onHero?: boolean;
    withDrawdown?: boolean;
}

type XY = { x: number; y: number };

/** Curve that is flat at every point, so it never rises above a real value */
function buildLevelPath(pts: XY[]): string {
    if (pts.length === 0) return '';
    return pts.slice(1).reduce((d, p, i) => {
        const mid = (pts[i].x + p.x) / 2;
        return `${d} C ${mid.toFixed(1)} ${pts[i].y.toFixed(1)}, ${mid.toFixed(1)} ${p.y.toFixed(1)}, ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    }, `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`);
}

// Smooth cubic Catmull-Rom -> Bezier path, for the small price lines
export function buildSmoothSvgPath(pts: XY[]): string {
    if (pts.length === 0) return '';
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i += 1) {
        const p0 = pts[Math.max(0, i - 1)];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[Math.min(pts.length - 1, i + 2)];
        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = p2.y - (p3.y - p1.y) / 6;
        d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
}

export const Sparkline: React.FC<{ data: number[]; color: string; width?: number }> = React.memo(
    ({ data, color, width = 72 }) => {
        const h = 28;
        const min = Math.min(...data);
        const range = Math.max(...data) - min;
        const line = buildSmoothSvgPath(
            data.map((v, i) => ({
                x: 1 + (i / Math.max(1, data.length - 1)) * (width - 2),
                y: range > 0 ? h - 3 - ((v - min) / range) * (h - 6) : h / 2
            }))
        );
        return (
            <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} className="block" aria-hidden="true">
                <path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        );
    }
);
Sparkline.displayName = 'Sparkline';

/** At most three round values inside [lo, hi], as many as possible */
function roundTicks(lo: number, hi: number): number[] {
    const base = 10 ** Math.floor(Math.log10(Math.max(hi - lo, 1e-9)) - 1);
    for (const mult of [1, 2, 2.5, 5, 10, 20, 25, 50, 100]) {
        const step = base * mult;
        const first = Math.ceil(lo / step - 1e-9);
        const last = Math.floor(hi / step + 1e-9);
        if (last - first + 1 <= 3) {
            return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
        }
    }
    return [];
}

/** Evenly spread indexes, first and last included, without the same date twice */
function dateTicks(points: EquityCurvePoint[], max: number): number[] {
    const last = points.length - 1;
    const count = Math.min(points.length, max);
    const seen = new Set<string>();
    const picked = Array.from({ length: count }, (_, i) =>
        Math.round((i / Math.max(1, count - 1)) * last)
    );
    return picked
        .reverse()
        .filter((i) => {
            if (seen.has(points[i].date)) return false;
            seen.add(points[i].date);
            return true;
        })
        .reverse();
}

const PAD_TOP = 12;
const AXIS_HEIGHT = 34;
const DRAWDOWN_HEIGHT = 118;

export const EquityChart: React.FC<EquityChartProps> = ({
    points,
    minSpan,
    formatValue,
    onHero = false,
    withDrawdown = false
}) => {
    const boxRef = useRef<HTMLDivElement | null>(null);
    const gradientId = React.useId();
    const [size, setSize] = useState({ w: 0, h: 0 });
    const [readingIndex, setReadingIndex] = useState<number | null>(null);

    useEffect(() => {
        const box = boxRef.current;
        if (!box) return;
        const measure = () => setSize({ w: box.clientWidth, h: box.clientHeight });
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(box);
        return () => observer.disconnect();
    }, []);

    const { w, h } = size;
    const lastIndex = points.length - 1;

    const chart = useMemo(() => {
        const values = points.map((p) => p.equity);
        const lo = Math.min(...values);
        const hi = Math.max(...values);
        const span = Math.max(hi - lo, minSpan, 1e-6);
        const min = lo - span * 0.1;
        const max = Math.max(hi, lo + span) + span * 0.04;
        const ticks = roundTicks(min, max);
        const tickDecimals = ticks.every((t) => Math.abs(t - Math.round(t)) < 1e-6) ? 0 : 2;
        const tickLabels = ticks.map((t) =>
            t.toLocaleString('it-IT', {
                minimumFractionDigits: tickDecimals,
                maximumFractionDigits: tickDecimals,
                useGrouping: true
            })
        );
        const padRight = Math.max(...tickLabels.map((l) => l.length), 5) * 7 + 18;
        const plotW = Math.max(1, w - padRight - 4);
        const lineH = h - (withDrawdown ? DRAWDOWN_HEIGHT : 0);
        const plotH = Math.max(1, lineH - PAD_TOP - AXIS_HEIGHT);
        const yOf = (v: number) => PAD_TOP + (1 - (v - min) / (max - min)) * plotH;
        const coords = points.map((p, i) => ({
            x: 6 + (points.length > 1 ? i / (points.length - 1) : 1) * (plotW - 6),
            y: yOf(p.equity)
        }));
        const line = buildLevelPath(coords);
        const baseY = PAD_TOP + plotH;
        const first = coords[0];
        const last = coords[coords.length - 1];

        const ddTop = lineH + 34;
        const ddDepth = DRAWDOWN_HEIGHT - 34 - 14;
        const ddMax = Math.max(...points.map((p) => p.drawdownPct), 0);
        const ddLine = buildLevelPath(
            points.map((p, i) => ({
                x: coords[i].x,
                y: ddTop + (ddMax > 0 ? p.drawdownPct / ddMax : 0) * ddDepth
            }))
        );
        return {
            coords,
            line,
            area: `${line} L ${last.x.toFixed(1)} ${baseY} L ${first.x.toFixed(1)} ${baseY} Z`,
            ticks: ticks.map((t, i) => ({ y: yOf(t), label: tickLabels[i] })),
            plotW,
            baseY,
            axisY: lineH - 6,
            labels: dateTicks(points, w < 480 ? 4 : w < 640 ? 5 : 7),
            ddTop,
            ddDepth,
            ddMax,
            ddLine,
            ddArea: `${ddLine} L ${last.x.toFixed(1)} ${ddTop} L ${first.x.toFixed(1)} ${ddTop} Z`
        };
    }, [points, minSpan, w, h, withDrawdown]);

    const readAt = (clientX: number) => {
        const box = boxRef.current;
        if (!box) return;
        const x = clientX - box.getBoundingClientRect().left;
        const ratio = (x - 6) / Math.max(1, chart.plotW - 6);
        setReadingIndex(Math.max(0, Math.min(lastIndex, Math.round(ratio * lastIndex))));
    };

    const handleKey = (e: React.KeyboardEvent) => {
        const from = readingIndex ?? lastIndex;
        const next =
            e.key === 'ArrowLeft'
                ? from - 1
                : e.key === 'ArrowRight'
                ? from + 1
                : e.key === 'Home'
                ? 0
                : e.key === 'End'
                ? lastIndex
                : null;
        if (next === null) return;
        e.preventDefault();
        setReadingIndex(Math.max(0, Math.min(lastIndex, next)));
    };

    const shown = Math.min(readingIndex ?? lastIndex, lastIndex);
    const isReading = readingIndex !== null;
    const point = points[shown];
    const dot = chart.coords[shown];
    const lineColor = onHero ? '#ffffff' : 'rgb(var(--blue))';
    const gridColor = onHero ? 'rgb(255 255 255 / 0.22)' : 'rgb(var(--line))';
    const labelColor = onHero ? '#e6edff' : 'rgb(var(--muted))';
    const loss = 'rgb(var(--rose))';
    const describe = `${point.date}, ${formatValue(point.equity)}${
        point.asset ? `, dopo ${point.asset}` : ''
    }`;

    return (
        <div
            ref={boxRef}
            role="slider"
            tabIndex={0}
            aria-label="Andamento del saldo"
            aria-valuemin={0}
            aria-valuemax={lastIndex}
            aria-valuenow={shown}
            aria-valuetext={describe}
            className="relative w-full h-full rounded-lg cursor-crosshair touch-pan-y"
            onPointerDown={(e) => readAt(e.clientX)}
            onPointerMove={(e) => readAt(e.clientX)}
            onPointerLeave={(e) => {
                // A tap keeps its reading on screen until the next one or until focus leaves
                if (e.pointerType === 'mouse') setReadingIndex(null);
            }}
            onKeyDown={handleKey}
            onBlur={() => setReadingIndex(null)}
        >
            {w > 0 && h > 0 && (
                <svg
                    width={w}
                    height={h}
                    className="absolute inset-0 block tabular-nums"
                    fontSize="12"
                    aria-hidden="true"
                >
                    <defs>
                        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={lineColor} stopOpacity={onHero ? 0.26 : 0.28} />
                            <stop offset="100%" stopColor={lineColor} stopOpacity="0" />
                        </linearGradient>
                    </defs>

                    {chart.ticks.map((t) => (
                        <g key={t.label}>
                            <line
                                x1={0}
                                x2={chart.plotW + 6}
                                y1={Math.round(t.y) + 0.5}
                                y2={Math.round(t.y) + 0.5}
                                stroke={gridColor}
                            />
                            <text x={w} y={t.y + 4} textAnchor="end" fill={labelColor}>
                                {t.label}
                            </text>
                        </g>
                    ))}

                    <path d={chart.area} fill={`url(#${gradientId})`} />
                    <path
                        d={chart.line}
                        fill="none"
                        stroke={lineColor}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                    />

                    {chart.labels.map((i) => (
                        <text
                            key={i}
                            x={chart.coords[i].x}
                            y={chart.axisY}
                            textAnchor={i === 0 ? 'start' : i === lastIndex ? 'end' : 'middle'}
                            fill={labelColor}
                        >
                            {points[i].date}
                        </text>
                    ))}

                    {withDrawdown && (
                        <>
                            <text x={0} y={chart.ddTop - 14} fontSize="14" fill={labelColor}>
                                Drawdown
                            </text>
                            <line
                                x1={0}
                                x2={chart.plotW + 6}
                                y1={chart.ddTop + 0.5}
                                y2={chart.ddTop + 0.5}
                                stroke={gridColor}
                            />
                            <path d={chart.ddArea} fill={loss} fillOpacity="0.24" />
                            <path d={chart.ddLine} fill="none" stroke={loss} strokeWidth="2" />
                            <text x={w} y={chart.ddTop + 4} textAnchor="end" fill={labelColor}>
                                0%
                            </text>
                            {chart.ddMax > 0 && (
                                <text
                                    x={w}
                                    y={chart.ddTop + chart.ddDepth + 4}
                                    textAnchor="end"
                                    fill={labelColor}
                                >
                                    {formatPct(-chart.ddMax)}
                                </text>
                            )}
                        </>
                    )}

                    {isReading && (
                        <line
                            x1={dot.x}
                            x2={dot.x}
                            y1={0}
                            y2={withDrawdown ? chart.ddTop + chart.ddDepth : chart.baseY}
                            stroke={labelColor}
                        />
                    )}
                    <circle
                        cx={dot.x}
                        cy={dot.y}
                        r="6"
                        fill={lineColor}
                        stroke={onHero ? '#2547d2' : 'rgb(var(--surface))'}
                        strokeWidth="3"
                    />
                </svg>
            )}

            {isReading && (
                <div
                    className={`absolute top-0 px-3 py-2 rounded-xl text-xs whitespace-nowrap pointer-events-none ${
                        onHero ? 'hero-chip' : 'bg-raised text-text'
                    }`}
                    style={dot.x > w / 2 ? { right: w - dot.x + 12 } : { left: dot.x + 12 }}
                >
                    <span className="block">
                        {point.date}
                        {point.asset ? `, ${point.asset}` : ''}
                    </span>
                    <span className="block text-sm font-semibold tabular-nums">
                        {formatValue(point.equity)}
                    </span>
                    {withDrawdown && point.drawdownPct > 0 && (
                        <span className="block text-muted">
                            Drawdown {formatPct(-point.drawdownPct)}
                        </span>
                    )}
                </div>
            )}
        </div>
    );
};
