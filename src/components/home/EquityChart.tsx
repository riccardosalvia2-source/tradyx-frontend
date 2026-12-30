// ============================================================================
// TRADYX HOME: BALANCE LINE (src/components/home/EquityChart.tsx)
// Drawn at the real pixel size of its box, so line, dot and labels never stretch.
// Mouse, touch and arrow keys move the reading line along the points.
// ============================================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface EquityPoint {
    date: string;
    value: number;
}

interface EquityChartProps {
    points: EquityPoint[];
    /** Smallest value range to draw, so a flat balance is not blown up */
    minSpan: number;
    formatValue: (value: number) => string;
    isGain: boolean;
}

// Smooth cubic Catmull-Rom -> Bezier path helper
export function buildSmoothSvgPath(pts: Array<{ x: number; y: number }>): string {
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

const PAD_TOP = 12;
const AXIS_HEIGHT = 34;
const PHONE_LABELS = [0, 3, 6, 9];

export const EquityChart: React.FC<EquityChartProps> = ({
    points,
    minSpan,
    formatValue,
    isGain
}) => {
    const boxRef = useRef<HTMLDivElement | null>(null);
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
        const values = points.map((p) => p.value);
        const lo = Math.min(...values);
        const hi = Math.max(...values);
        const span = Math.max(hi - lo, minSpan, 1e-6);
        const min = lo - span * 0.08;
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
        const padRight = Math.max(...tickLabels.map((l) => l.length), 1) * 7 + 16;
        const plotW = Math.max(1, w - padRight - 4);
        const plotH = Math.max(1, h - PAD_TOP - AXIS_HEIGHT);
        const yOf = (v: number) => PAD_TOP + (1 - (v - min) / (max - min)) * plotH;
        const coords = points.map((p, i) => ({
            x: 4 + (i / Math.max(1, points.length - 1)) * (plotW - 4),
            y: yOf(p.value)
        }));
        const line = buildSmoothSvgPath(coords);
        const baseY = PAD_TOP + plotH;
        return {
            coords,
            line,
            area: `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY} L ${coords[0].x.toFixed(1)} ${baseY} Z`,
            ticks: ticks.map((t, i) => ({ y: yOf(t), label: tickLabels[i] })),
            plotW,
            baseY
        };
    }, [points, minSpan, w, h]);

    const readAt = (clientX: number) => {
        const box = boxRef.current;
        if (!box) return;
        const x = clientX - box.getBoundingClientRect().left;
        const ratio = (x - 4) / Math.max(1, chart.plotW - 4);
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
    const dot = chart.coords[shown];
    const color = isGain ? 'rgb(var(--positive))' : 'rgb(var(--negative))';
    const isNarrow = w < 480;

    return (
        <div
            ref={boxRef}
            role="slider"
            tabIndex={0}
            aria-label="Andamento del saldo"
            aria-valuemin={0}
            aria-valuemax={lastIndex}
            aria-valuenow={shown}
            aria-valuetext={`${points[shown].date}, ${formatValue(points[shown].value)}`}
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
                <svg width={w} height={h} className="absolute inset-0 block" aria-hidden="true">
                    <defs>
                        <linearGradient id="homeBalanceFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={color} stopOpacity="0.18" />
                            <stop offset="100%" stopColor={color} stopOpacity="0" />
                        </linearGradient>
                    </defs>

                    {chart.ticks.map((t) => (
                        <g key={t.label}>
                            <line
                                x1={0}
                                x2={chart.plotW + 4}
                                y1={Math.round(t.y) + 0.5}
                                y2={Math.round(t.y) + 0.5}
                                stroke="rgb(var(--line))"
                            />
                            <text
                                x={w}
                                y={t.y + 4}
                                textAnchor="end"
                                fontSize="12"
                                fill="rgb(var(--muted))"
                                className="tabular-nums"
                            >
                                {t.label}
                            </text>
                        </g>
                    ))}

                    <path d={chart.area} fill="url(#homeBalanceFill)" />
                    <path
                        d={chart.line}
                        fill="none"
                        stroke={color}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />

                    {readingIndex !== null && (
                        <line
                            x1={dot.x}
                            x2={dot.x}
                            y1={0}
                            y2={chart.baseY}
                            stroke="rgb(var(--muted))"
                        />
                    )}
                    <circle
                        cx={dot.x}
                        cy={dot.y}
                        r="5"
                        fill={color}
                        stroke="rgb(var(--surface))"
                        strokeWidth="2"
                    />

                    {points.map((p, i) =>
                        isNarrow && !PHONE_LABELS.includes(i) ? null : (
                            <text
                                key={p.date}
                                x={chart.coords[i].x}
                                y={h - 6}
                                textAnchor={i === 0 ? 'start' : i === lastIndex ? 'end' : 'middle'}
                                fontSize="12"
                                fill="rgb(var(--muted))"
                            >
                                {p.date}
                            </text>
                        )
                    )}
                </svg>
            )}

            {readingIndex !== null && (
                <div
                    className="absolute top-0 px-3 py-2 rounded-xl bg-raised text-xs whitespace-nowrap pointer-events-none"
                    style={
                        dot.x > w / 2
                            ? { right: w - dot.x + 12 }
                            : { left: dot.x + 12 }
                    }
                >
                    <span className="block text-muted">{points[shown].date}</span>
                    <span className="block text-sm font-semibold text-text tabular-nums">
                        {formatValue(points[shown].value)}
                    </span>
                </div>
            )}
        </div>
    );
};
