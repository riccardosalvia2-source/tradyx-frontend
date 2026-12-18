// ============================================================================
// TRADYX 2K OBSIDIAN GLASS — LIVE CANDLE / LINE TERMINAL CHART CARD FOR TRADE
// (src/components/trade/TradeLiveChartCard.tsx)
// Interactive 1s live candlestick & area chart with 1m/5m/15m/1H/4H/1D timeframes,
// Entry/SL/TP reference levels, ResizeObserver responsiveness, and big
// LONG (BUY) / SHORT (SELL) execution controls directly underneath.
// ============================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
    TrendingUp,
    TrendingDown,
    CandlestickChart,
    LineChart as LineChartIcon
} from 'lucide-react';
import { TradeDirection } from '../../types/trade';
import { GlowCard } from '../ui/GlowCard';
import { formatInstrumentPrice, parseOptionalTradeNumber } from '../../utils/tradeMath';

type TradeTimeframe = '1m' | '5m' | '15m' | '1H' | '4H' | '1D';
type TradeChartMode = 'CANDLE' | 'LINE';

interface CandleBar {
    open: number;
    high: number;
    low: number;
    close: number;
    label: string;
}

const TIMEFRAMES: TradeTimeframe[] = ['1m', '5m', '15m', '1H', '4H', '1D'];

const TF_VOL: Record<TradeTimeframe, number> = {
    '1m': 0.0012,
    '5m': 0.0022,
    '15m': 0.0036,
    '1H': 0.0062,
    '4H': 0.011,
    '1D': 0.018
};

function generateCandles(symbol: string, anchorPrice: number, tf: TradeTimeframe): CandleBar[] {
    const base = anchorPrice > 0 ? anchorPrice : 100;
    let seed = 17;
    const key = `${symbol}:${tf}`;
    for (let i = 0; i < key.length; i += 1) {
        seed = (seed * 31 + key.charCodeAt(i)) % 99991;
    }
    const nextRand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
    };

    const count = 48;
    const vol = TF_VOL[tf];
    const bars: CandleBar[] = [];
    let price = base * (0.985 + nextRand() * 0.03);

    for (let i = 0; i < count; i += 1) {
        const drift = (base - price) * 0.07;
        const delta = (nextRand() - 0.49) * base * vol + drift;
        const open = price;
        const close = Math.max(base * 0.6, open + delta);
        const wickUp = nextRand() * base * vol * 0.65;
        const wickDn = nextRand() * base * vol * 0.65;
        const high = Math.max(open, close) + wickUp;
        const low = Math.max(0.0001, Math.min(open, close) - wickDn);
        bars.push({
            open,
            high,
            low,
            close,
            label: `${tf} #${i + 1}`
        });
        price = close;
    }

    if (bars.length > 0) {
        const last = bars[bars.length - 1];
        last.close = base;
        last.high = Math.max(last.high, base);
        last.low = Math.min(last.low, base);
    }

    return bars;
}

export interface TradeLiveChartCardProps {
    symbol: string;
    entryPriceStr: string;
    stopLossStr: string;
    takeProfitStr: string;
    direction: TradeDirection;
    onSelectDirection: (dir: TradeDirection) => void;
    onSyncLivePrice: (livePrice: number) => void;
}

export const TradeLiveChartCard: React.FC<TradeLiveChartCardProps> = ({
    symbol,
    entryPriceStr,
    stopLossStr,
    takeProfitStr,
    direction,
    onSelectDirection,
    onSyncLivePrice
}) => {
    const cleanSymbol = (symbol || 'BTC/USD').trim().toUpperCase();
    const parsedEntry = parseOptionalTradeNumber(entryPriceStr);
    const parsedSl = parseOptionalTradeNumber(stopLossStr);
    const parsedTp = parseOptionalTradeNumber(takeProfitStr);
    const anchorPrice = parsedEntry && parsedEntry > 0 ? parsedEntry : 64250;

    const [timeframe, setTimeframe] = useState<TradeTimeframe>('15m');
    const [chartMode, setChartMode] = useState<TradeChartMode>('CANDLE');
    const [candles, setCandles] = useState<CandleBar[]>(() =>
        generateCandles(cleanSymbol, anchorPrice, timeframe)
    );
    const [hoverIdx, setHoverIdx] = useState<number | null>(null);
    const [chartWidth, setChartWidth] = useState<number>(640);
    const containerRef = useRef<HTMLDivElement | null>(null);

    // Regenerate series when symbol or timeframe changes
    useEffect(() => {
        setCandles(generateCandles(cleanSymbol, anchorPrice, timeframe));
        setHoverIdx(null);
    }, [cleanSymbol, timeframe]);

    // 1-second live tick simulation updating the active candle smoothly
    useEffect(() => {
        const timer = setInterval(() => {
            setCandles((prev) => {
                if (prev.length === 0) return prev;
                const next = [...prev];
                const last = { ...next[next.length - 1] };
                const stepPct = (Math.random() - 0.495) * TF_VOL[timeframe] * 0.45;
                const nextClose = Math.max(0.0001, last.close * (1 + stepPct));
                last.close = nextClose;
                last.high = Math.max(last.high, nextClose);
                last.low = Math.min(last.low, nextClose);
                next[next.length - 1] = last;
                return next;
            });
        }, 1000);
        return () => clearInterval(timer);
    }, [timeframe]);

    // Responsive ResizeObserver for full-width crisp SVG rendering
    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const update = () => {
            if (el.clientWidth > 120) setChartWidth(el.clientWidth);
        };
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const lastBar = candles[candles.length - 1];
    const firstBar = candles[0];
    const livePrice = lastBar?.close ?? anchorPrice;
    const changePct =
        firstBar && firstBar.open > 0
            ? ((livePrice - firstBar.open) / firstBar.open) * 100
            : 0;
    const isUp = changePct >= 0;

    const svgH = 300;
    const padL = 12;
    const padR = 72;
    const padT = 16;
    const padB = 22;
    const plotW = Math.max(180, chartWidth - padL - padR);
    const plotH = svgH - padT - padB;

    const { minVal, maxVal } = useMemo(() => {
        const vals: number[] = [];
        candles.forEach((c) => {
            vals.push(c.high, c.low);
        });
        if (parsedSl && parsedSl > 0 && Math.abs(parsedSl - livePrice) / livePrice < 0.25) {
            vals.push(parsedSl);
        }
        if (parsedTp && parsedTp > 0 && Math.abs(parsedTp - livePrice) / livePrice < 0.25) {
            vals.push(parsedTp);
        }
        const rawMin = vals.length ? Math.min(...vals) : livePrice * 0.99;
        const rawMax = vals.length ? Math.max(...vals) : livePrice * 1.01;
        const span = Math.max(rawMax - rawMin, livePrice * 0.002);
        return { minVal: rawMin - span * 0.1, maxVal: rawMax + span * 0.1 };
    }, [candles, livePrice, parsedSl, parsedTp]);

    const yFor = (v: number) =>
        padT + (1 - (v - minVal) / Math.max(1e-9, maxVal - minVal)) * plotH;
    const xStep = plotW / Math.max(1, candles.length);

    const linePath = useMemo(() => {
        return candles
            .map((c, i) => {
                const x = padL + i * xStep + xStep * 0.5;
                const y = yFor(c.close);
                return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
            })
            .join(' ');
    }, [candles, xStep, minVal, maxVal]);

    const areaPath = useMemo(() => {
        if (candles.length === 0) return '';
        const firstX = padL + xStep * 0.5;
        const lastX = padL + (candles.length - 1) * xStep + xStep * 0.5;
        return `${linePath} L ${lastX.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${firstX.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
    }, [linePath, candles.length, xStep, plotH]);

    const activeBar = hoverIdx !== null && candles[hoverIdx] ? candles[hoverIdx] : lastBar;

    return (
        <GlowCard className="p-4 sm:p-5 space-y-4">
            {/* Chart Top Header: Ticker, Live Price, Timeframe Pills, Candle/Line Toggle */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-base sm:text-lg font-black font-mono text-white tracking-tight">
                                {cleanSymbol}
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[9px] font-mono font-black text-[#10B981]">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
                                LIVE 1s
                            </span>
                        </div>
                        <div className="flex items-baseline gap-2.5 mt-0.5 font-mono tabular-nums">
                            <span className="text-xl sm:text-2xl font-black text-white">
                                {formatInstrumentPrice(livePrice)}
                            </span>
                            <span
                                className={`text-xs font-bold ${
                                    isUp ? 'text-[#10B981]' : 'text-[#EF4444]'
                                }`}
                            >
                                {isUp ? '+' : ''}
                                {changePct.toFixed(2)}%
                            </span>
                            <button
                                type="button"
                                onClick={() => onSyncLivePrice(livePrice)}
                                className="text-[10px] font-bold text-[#FACC15] hover:underline cursor-pointer"
                                title="Usa quotazione live come prezzo di entrata"
                            >
                                Usa come Entry
                            </button>
                        </div>
                    </div>
                </div>

                {/* Controls: Timeframe + Mode */}
                <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex items-center gap-0.5 p-1 rounded-xl bg-[#0B101B]/80 border border-white/[0.12] font-mono">
                        {TIMEFRAMES.map((tf) => (
                            <button
                                key={tf}
                                type="button"
                                onClick={() => setTimeframe(tf)}
                                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                                    timeframe === tf
                                        ? 'bg-[#F59E0B] text-[#0B101B] font-black'
                                        : 'text-slate-300 hover:text-white'
                                }`}
                            >
                                {tf}
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center p-1 rounded-xl bg-[#0B101B]/80 border border-white/[0.12]">
                        <button
                            type="button"
                            onClick={() => setChartMode('CANDLE')}
                            title="Grafico a candele"
                            className={`p-1.5 rounded-lg transition cursor-pointer ${
                                chartMode === 'CANDLE'
                                    ? 'bg-[#F59E0B] text-[#0B101B]'
                                    : 'text-slate-300 hover:text-white'
                            }`}
                        >
                            <CandlestickChart className="w-3.5 h-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={() => setChartMode('LINE')}
                            title="Grafico a linea"
                            className={`p-1.5 rounded-lg transition cursor-pointer ${
                                chartMode === 'LINE'
                                    ? 'bg-[#F59E0B] text-[#0B101B]'
                                    : 'text-slate-300 hover:text-white'
                            }`}
                        >
                            <LineChartIcon className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>
            </div>

            {/* OHLC Micro Readout Strip */}
            {activeBar && (
                <div className="flex items-center flex-wrap gap-x-4 gap-y-1 px-3 py-1.5 rounded-lg bg-[#0B101B]/65 border border-white/[0.08] font-mono text-[10px] text-slate-300 tabular-nums">
                    <span>
                        O <strong className="text-white">{formatInstrumentPrice(activeBar.open)}</strong>
                    </span>
                    <span>
                        H <strong className="text-[#10B981]">{formatInstrumentPrice(activeBar.high)}</strong>
                    </span>
                    <span>
                        L <strong className="text-[#EF4444]">{formatInstrumentPrice(activeBar.low)}</strong>
                    </span>
                    <span>
                        C <strong className="text-white">{formatInstrumentPrice(activeBar.close)}</strong>
                    </span>
                </div>
            )}

            {/* Full-Width Responsive Live SVG Chart */}
            <div
                ref={containerRef}
                className="w-full h-[300px] rounded-xl bg-[#0B101B]/75 border border-white/[0.1] overflow-hidden relative select-none"
                onMouseLeave={() => setHoverIdx(null)}
                onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relX = e.clientX - rect.left - padL;
                    const idx = Math.max(
                        0,
                        Math.min(candles.length - 1, Math.floor(relX / Math.max(1, xStep)))
                    );
                    setHoverIdx(idx);
                }}
            >
                <svg width={chartWidth} height={svgH} className="block w-full h-full">
                    <defs>
                        <linearGradient id="tradeLiveAreaGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop
                                offset="0%"
                                stopColor={isUp ? '#10B981' : '#EF4444'}
                                stopOpacity="0.28"
                            />
                            <stop
                                offset="100%"
                                stopColor={isUp ? '#10B981' : '#EF4444'}
                                stopOpacity="0"
                            />
                        </linearGradient>
                    </defs>

                    {/* Horizontal Grid + Right Price Axis */}
                    {[0.15, 0.4, 0.65, 0.9].map((ratio, i) => {
                        const y = padT + ratio * plotH;
                        const val = maxVal - ratio * (maxVal - minVal);
                        return (
                            <g key={i}>
                                <line
                                    x1={padL}
                                    y1={y}
                                    x2={padL + plotW}
                                    y2={y}
                                    stroke="rgba(255,255,255,0.06)"
                                    strokeDasharray="3 3"
                                />
                                <text
                                    x={padL + plotW + 6}
                                    y={y + 3}
                                    fill="#94A3B8"
                                    fontSize="9.5"
                                    fontFamily="JetBrains Mono, monospace"
                                >
                                    {formatInstrumentPrice(val)}
                                </text>
                            </g>
                        );
                    })}

                    {/* Candles or Area/Line Series */}
                    {chartMode === 'LINE' ? (
                        <>
                            <path d={areaPath} fill="url(#tradeLiveAreaGrad)" />
                            <path
                                d={linePath}
                                fill="none"
                                stroke={isUp ? '#10B981' : '#EF4444'}
                                strokeWidth="2.1"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </>
                    ) : (
                        candles.map((c, idx) => {
                            const cx = padL + idx * xStep + xStep * 0.5;
                            const yOpen = yFor(c.open);
                            const yClose = yFor(c.close);
                            const yHigh = yFor(c.high);
                            const yLow = yFor(c.low);
                            const bull = c.close >= c.open;
                            const color = bull ? '#10B981' : '#EF4444';
                            const bodyW = Math.max(3, Math.min(10, xStep * 0.62));
                            const bodyTop = Math.min(yOpen, yClose);
                            const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
                            return (
                                <g key={idx}>
                                    <line
                                        x1={cx}
                                        y1={yHigh}
                                        x2={cx}
                                        y2={yLow}
                                        stroke={color}
                                        strokeWidth="1.2"
                                    />
                                    <rect
                                        x={cx - bodyW / 2}
                                        y={bodyTop}
                                        width={bodyW}
                                        height={bodyH}
                                        rx="1"
                                        fill={color}
                                    />
                                </g>
                            );
                        })
                    )}

                    {/* Optional SL / TP Overlay Lines */}
                    {parsedSl && parsedSl >= minVal && parsedSl <= maxVal && (
                        <line
                            x1={padL}
                            y1={yFor(parsedSl)}
                            x2={padL + plotW}
                            y2={yFor(parsedSl)}
                            stroke="#EF4444"
                            strokeWidth="1.1"
                            strokeDasharray="4 4"
                        />
                    )}
                    {parsedTp && parsedTp >= minVal && parsedTp <= maxVal && (
                        <line
                            x1={padL}
                            y1={yFor(parsedTp)}
                            x2={padL + plotW}
                            y2={yFor(parsedTp)}
                            stroke="#10B981"
                            strokeWidth="1.1"
                            strokeDasharray="4 4"
                        />
                    )}

                    {/* Live Current Price Line + Highlighted Right Badge */}
                    <line
                        x1={padL}
                        y1={yFor(livePrice)}
                        x2={padL + plotW}
                        y2={yFor(livePrice)}
                        stroke="#FACC15"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                        opacity="0.85"
                    />
                    <rect
                        x={padL + plotW + 2}
                        y={yFor(livePrice) - 9}
                        width={padR - 4}
                        height={18}
                        rx="4"
                        fill="#F59E0B"
                    />
                    <text
                        x={padL + plotW + 6}
                        y={yFor(livePrice) + 3}
                        fill="#0B101B"
                        fontSize="9.5"
                        fontWeight="800"
                        fontFamily="JetBrains Mono, monospace"
                    >
                        {formatInstrumentPrice(livePrice)}
                    </text>

                    {/* Hover Crosshair */}
                    {hoverIdx !== null && candles[hoverIdx] && (
                        <line
                            x1={padL + hoverIdx * xStep + xStep * 0.5}
                            y1={padT}
                            x2={padL + hoverIdx * xStep + xStep * 0.5}
                            y2={padT + plotH}
                            stroke="rgba(255,255,255,0.22)"
                            strokeDasharray="2 2"
                        />
                    )}
                </svg>
            </div>

            {/* Big Prominent Directional Buttons Directly Below the Chart */}
            <div className="grid grid-cols-2 gap-3">
                <button
                    type="button"
                    onClick={() => onSelectDirection('LONG')}
                    className={`h-12 rounded-xl font-sans font-black text-xs sm:text-sm tracking-wider uppercase flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98] border ${
                        direction === 'LONG'
                            ? 'bg-[#10B981] text-[#05100B] border-[#10B981] shadow-[0_0_24px_rgba(16,185,129,0.35)]'
                            : 'bg-[#10B981]/12 text-[#10B981] border-[#10B981]/35 hover:bg-[#10B981]/20'
                    }`}
                >
                    <TrendingUp className="w-4 h-4" />
                    <span>LONG (BUY)</span>
                </button>

                <button
                    type="button"
                    onClick={() => onSelectDirection('SHORT')}
                    className={`h-12 rounded-xl font-sans font-black text-xs sm:text-sm tracking-wider uppercase flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98] border ${
                        direction === 'SHORT'
                            ? 'bg-[#EF4444] text-white border-[#EF4444] shadow-[0_0_24px_rgba(239,68,68,0.35)]'
                            : 'bg-[#EF4444]/12 text-[#EF4444] border-[#EF4444]/35 hover:bg-[#EF4444]/20'
                    }`}
                >
                    <TrendingDown className="w-4 h-4" />
                    <span>SHORT (SELL)</span>
                </button>
            </div>
        </GlowCard>
    );
};

export default TradeLiveChartCard;
