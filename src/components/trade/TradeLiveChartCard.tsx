// ============================================================================
// TRADYX 2K OBSIDIAN GLASS — LIVE TRADING CHART TERMINAL (TRADE VIEW)
// (src/components/trade/TradeLiveChartCard.tsx)
// Faithful 2K Terminal Chart:
// - Header with asset identity, live 1s price + delta, 24h High / Low / Volume
// - Amber-highlighted Timeframes (1m..1D) + Linea / Candele switch
// - Candlesticks + Fast/Slow Moving Averages (EMA7/EMA21) + Volume Histogram
// - Live right-axis price pill, SL/TP guide lines & interactive crosshair
// - Big LONG (BUY) & SHORT (SELL) buttons directly below chart
// - Bottom strip: Open Positions summary + VOICE-TO-TRADE & CARICA SCREENSHOT
// ============================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
    TrendingUp,
    TrendingDown,
    CandlestickChart,
    LineChart as LineChartIcon,
    Mic,
    Camera,
    RefreshCw,
    X
} from 'lucide-react';
import { TradeDirection } from '../../types/trade';
import { formatInstrumentPrice, parseOptionalTradeNumber } from '../../utils/tradeMath';

type TradeTimeframe = '1m' | '5m' | '15m' | '1H' | '4H' | '1D';
type TradeChartMode = 'LINE' | 'CANDLE';

interface CandleBar {
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    timeLabel: string;
}

const TIMEFRAMES: TradeTimeframe[] = ['1m', '5m', '15m', '1H', '4H', '1D'];

const TF_VOL: Record<TradeTimeframe, number> = {
    '1m': 0.0014,
    '5m': 0.0024,
    '15m': 0.004,
    '1H': 0.0068,
    '4H': 0.0115,
    '1D': 0.0185
};

const ASSET_META: Record<string, { fullName: string; badge: string; baseUnit: string; volScale: number }> = {
    'BTC/USD': { fullName: 'Bitcoin / US Dollar', badge: '₿', baseUnit: 'BTC', volScale: 24820 },
    'ETH/USD': { fullName: 'Ethereum / US Dollar', badge: 'Ξ', baseUnit: 'ETH', volScale: 142500 },
    'SOL/USD': { fullName: 'Solana / US Dollar', badge: '◎', baseUnit: 'SOL', volScale: 890400 },
    'EUR/USD': { fullName: 'Euro / US Dollar', badge: '€', baseUnit: 'EUR', volScale: 185000 },
    'GBP/USD': { fullName: 'British Pound / US Dollar', badge: '£', baseUnit: 'GBP', volScale: 112000 },
    'XAU/USD': { fullName: 'Gold Spot / US Dollar', badge: 'Au', baseUnit: 'OZ', volScale: 68400 },
    AAPL: { fullName: 'Apple Inc. • NASDAQ', badge: 'A', baseUnit: 'SHS', volScale: 42100000 },
    TSLA: { fullName: 'Tesla Inc. • NASDAQ', badge: 'T', baseUnit: 'SHS', volScale: 68500000 },
    NVDA: { fullName: 'NVIDIA Corp. • NASDAQ', badge: 'N', baseUnit: 'SHS', volScale: 51200000 },
    'FTSE MIB': { fullName: 'Borsa Italiana • Milano', badge: 'IT', baseUnit: 'PTS', volScale: 382000 }
};

function generateCandles(symbol: string, anchorPrice: number, tf: TradeTimeframe): CandleBar[] {
    const base = anchorPrice > 0 ? anchorPrice : 64213.66;
    let seed = 41;
    const key = `${symbol}:${tf}`;
    for (let i = 0; i < key.length; i += 1) {
        seed = (seed * 33 + key.charCodeAt(i)) % 99991;
    }
    const nextRand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
    };

    const count = 68;
    const vol = TF_VOL[tf];
    const bars: CandleBar[] = [];
    let price = base * (0.976 + nextRand() * 0.022);

    for (let i = 0; i < count; i += 1) {
        const wave = Math.sin((i / count) * Math.PI * 2.7) * base * vol * 0.65;
        const drift = (base - price) * 0.065;
        const delta = (nextRand() - 0.485) * base * vol * 1.15 + wave * 0.35 + drift;
        const open = price;
        const close = Math.max(base * 0.6, open + delta);
        const wickUp = nextRand() * base * vol * 0.75;
        const wickDn = nextRand() * base * vol * 0.75;
        const high = Math.max(open, close) + wickUp;
        const low = Math.max(0.0001, Math.min(open, close) - wickDn);
        const bodyRatio = Math.abs(close - open) / Math.max(1e-9, base * vol);
        const volume = 25 + nextRand() * 55 + Math.min(95, bodyRatio * 55);

        const totalMinutes = 6 * 60 + Math.round((i / (count - 1)) * 14 * 60);
        const hh = String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0');
        const mm = String(totalMinutes % 60).padStart(2, '0');

        bars.push({
            open,
            high,
            low,
            close,
            volume,
            timeLabel: `${hh}:${mm}`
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

function computeEma(values: number[], period: number): number[] {
    if (values.length === 0) return [];
    const k = 2 / (period + 1);
    const out: number[] = [values[0]];
    for (let i = 1; i < values.length; i += 1) {
        out.push(values[i] * k + out[i - 1] * (1 - k));
    }
    return out;
}

export interface TradeLiveChartCardProps {
    symbol: string;
    onChangeSymbol: (sym: string) => void;
    quickChips: string[];
    entryPriceStr: string;
    stopLossStr: string;
    takeProfitStr: string;
    direction: TradeDirection;
    onSelectDirection: (dir: TradeDirection) => void;
    onLivePriceTick?: (livePrice: number) => void;
    openPositionsCount: number;
    openPositionSummary?: string;
    isListening: boolean;
    isProcessingVoice: boolean;
    isUploadingOcr: boolean;
    screenshotPreview: string | null;
    onVoiceToggle: () => void;
    onTriggerScreenshot: () => void;
    onClearScreenshot: () => void;
}

export const TradeLiveChartCard: React.FC<TradeLiveChartCardProps> = ({
    symbol,
    onChangeSymbol,
    quickChips,
    entryPriceStr,
    stopLossStr,
    takeProfitStr,
    direction,
    onSelectDirection,
    onLivePriceTick,
    openPositionsCount,
    openPositionSummary,
    isListening,
    isProcessingVoice,
    isUploadingOcr,
    screenshotPreview,
    onVoiceToggle,
    onTriggerScreenshot,
    onClearScreenshot
}) => {
    const cleanSymbol = (symbol || 'BTC/USD').trim().toUpperCase();
    const parsedEntry = parseOptionalTradeNumber(entryPriceStr);
    const parsedSl = parseOptionalTradeNumber(stopLossStr);
    const parsedTp = parseOptionalTradeNumber(takeProfitStr);
    const anchorPrice = parsedEntry && parsedEntry > 0 ? parsedEntry : 64213.66;

    const meta = ASSET_META[cleanSymbol] || {
        fullName: `${cleanSymbol} • Global Market`,
        badge: cleanSymbol.slice(0, 2),
        baseUnit: cleanSymbol.includes('/') ? cleanSymbol.split('/')[0] : 'QTY',
        volScale: 12450
    };

    const [timeframe, setTimeframe] = useState<TradeTimeframe>('1H');
    const [chartMode, setChartMode] = useState<TradeChartMode>('CANDLE');
    const [candles, setCandles] = useState<CandleBar[]>(() =>
        generateCandles(cleanSymbol, anchorPrice, timeframe)
    );
    const [hoverIdx, setHoverIdx] = useState<number | null>(null);
    const [chartWidth, setChartWidth] = useState<number>(740);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const onLivePriceTickRef = useRef(onLivePriceTick);
    onLivePriceTickRef.current = onLivePriceTick;

    // Regenerate series cleanly when symbol or timeframe changes
    useEffect(() => {
        const nextBars = generateCandles(cleanSymbol, anchorPrice, timeframe);
        setCandles(nextBars);
        setHoverIdx(null);
        if (nextBars.length > 0) {
            onLivePriceTickRef.current?.(nextBars[nextBars.length - 1].close);
        }
    }, [cleanSymbol, timeframe]);

    // 1-second live tick updating the latest candle + reporting live quote
    useEffect(() => {
        const timer = setInterval(() => {
            setCandles((prev) => {
                if (prev.length === 0) return prev;
                const next = [...prev];
                const last = { ...next[next.length - 1] };
                const stepPct = (Math.random() - 0.495) * TF_VOL[timeframe] * 0.42;
                const nextClose = Math.max(0.0001, last.close * (1 + stepPct));
                last.close = nextClose;
                last.high = Math.max(last.high, nextClose);
                last.low = Math.min(last.low, nextClose);
                next[next.length - 1] = last;
                onLivePriceTickRef.current?.(nextClose);
                return next;
            });
        }, 1000);
        return () => clearInterval(timer);
    }, [timeframe]);

    // ResizeObserver keeps SVG full-width & razor-sharp across desktop & mobile
    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const sync = () => {
            if (el.clientWidth > 140) setChartWidth(el.clientWidth);
        };
        sync();
        const ro = new ResizeObserver(sync);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const lastBar = candles[candles.length - 1];
    const firstBar = candles[0];
    const livePrice = lastBar?.close ?? anchorPrice;
    const changeAbs = firstBar ? livePrice - firstBar.open : 0;
    const changePct = firstBar && firstBar.open > 0 ? (changeAbs / firstBar.open) * 100 : 0;
    const isUp = changePct >= 0;

    const { dayHigh, dayLow, maxVol } = useMemo(() => {
        let hi = -Infinity;
        let lo = Infinity;
        let mv = 1;
        candles.forEach((c) => {
            if (c.high > hi) hi = c.high;
            if (c.low < lo) lo = c.low;
            if (c.volume > mv) mv = c.volume;
        });
        return {
            dayHigh: Number.isFinite(hi) ? hi : livePrice * 1.01,
            dayLow: Number.isFinite(lo) ? lo : livePrice * 0.99,
            maxVol: mv
        };
    }, [candles, livePrice]);

    const svgH = 356;
    const padL = 10;
    const padR = 76;
    const padT = 14;
    const padB = 26;
    const plotW = Math.max(180, chartWidth - padL - padR);
    const totalPlotH = svgH - padT - padB;
    const pricePlotH = totalPlotH * 0.78;
    const volTopY = padT + pricePlotH + 6;
    const volH = totalPlotH - pricePlotH - 6;

    const { minVal, maxVal } = useMemo(() => {
        const vals: number[] = [dayHigh, dayLow];
        if (parsedSl && parsedSl > 0 && Math.abs(parsedSl - livePrice) / livePrice < 0.2) {
            vals.push(parsedSl);
        }
        if (parsedTp && parsedTp > 0 && Math.abs(parsedTp - livePrice) / livePrice < 0.2) {
            vals.push(parsedTp);
        }
        const lo = Math.min(...vals);
        const hi = Math.max(...vals);
        const span = Math.max(hi - lo, livePrice * 0.0025);
        return { minVal: lo - span * 0.08, maxVal: hi + span * 0.08 };
    }, [dayHigh, dayLow, livePrice, parsedSl, parsedTp]);

    const yFor = (v: number) =>
        padT + (1 - (v - minVal) / Math.max(1e-9, maxVal - minVal)) * pricePlotH;
    const xStep = plotW / Math.max(1, candles.length);

    const { emaFastPath, emaSlowPath, linePath, areaPath } = useMemo(() => {
        const closes = candles.map((c) => c.close);
        const ema7 = computeEma(closes, 7);
        const ema21 = computeEma(closes, 21);

        const toPath = (arr: number[]) =>
            arr
                .map((v, i) => {
                    const x = padL + i * xStep + xStep * 0.5;
                    const y = yFor(v);
                    return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                })
                .join(' ');

        const lp = toPath(closes);
        const firstX = padL + xStep * 0.5;
        const lastX = padL + Math.max(0, candles.length - 1) * xStep + xStep * 0.5;
        const ap = candles.length
            ? `${lp} L ${lastX.toFixed(1)} ${(padT + pricePlotH).toFixed(1)} L ${firstX.toFixed(1)} ${(padT + pricePlotH).toFixed(1)} Z`
            : '';

        return {
            emaFastPath: toPath(ema7),
            emaSlowPath: toPath(ema21),
            linePath: lp,
            areaPath: ap
        };
    }, [candles, xStep, minVal, maxVal, pricePlotH]);

    const priceTicks = useMemo(() => {
        const steps = 6;
        return Array.from({ length: steps + 1 }).map((_, i) => {
            const ratio = i / steps;
            const val = maxVal - ratio * (maxVal - minVal);
            const y = padT + ratio * (totalPlotH - 4);
            return { val, y };
        });
    }, [minVal, maxVal, totalPlotH]);

    const xTickIndices = useMemo(() => {
        const out: number[] = [];
        const step = Math.max(6, Math.floor(candles.length / 10));
        for (let i = 3; i < candles.length - 2; i += step) {
            out.push(i);
        }
        return out;
    }, [candles.length]);

    const activeBar = hoverIdx !== null && candles[hoverIdx] ? candles[hoverIdx] : null;
    const isFx = cleanSymbol.includes('EUR') || cleanSymbol.includes('GBP') || cleanSymbol.includes('JPY');
    const currencyPrefix = isFx ? '' : '$';

    return (
        <section className="w-full min-w-0 rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-[0_10px_32px_rgba(0,0,0,0.38)]">
            {/* TOP ROW: Title + Quick Ticker Switcher */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
                <h1 className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                    LIVE TRADING CHART TERMINAL
                </h1>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {quickChips.slice(0, 6).map((chip) => {
                        const active = cleanSymbol === chip.toUpperCase();
                        return (
                            <button
                                key={chip}
                                type="button"
                                onClick={() => onChangeSymbol(chip)}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border transition cursor-pointer shrink-0 ${
                                    active
                                        ? 'bg-[#F59E0B]/15 border-[#F59E0B]/60 text-[#FACC15]'
                                        : 'bg-[#0B101B]/60 border-white/[0.08] text-slate-400 hover:text-white'
                                }`}
                            >
                                {chip}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* ASSET HEADER: Icon + Ticker + Big Live Price + 24h High/Low/Volume */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-[#F59E0B] text-[#0B101B] font-mono font-black text-[10px] flex items-center justify-center shrink-0">
                            {meta.badge}
                        </span>
                        <span className="text-sm font-extrabold text-white tracking-tight">
                            {cleanSymbol}
                        </span>
                        <span className="text-xs text-slate-400 truncate">• {meta.fullName}</span>
                    </div>

                    <div className="flex items-baseline gap-2.5 mt-1 font-mono tabular-nums flex-wrap">
                        <span className="text-2xl sm:text-[32px] leading-none font-extrabold text-white tracking-tight">
                            {currencyPrefix}
                            {formatInstrumentPrice(livePrice)}
                        </span>
                        <span
                            className={`text-xs sm:text-sm font-bold ${
                                isUp ? 'text-[#10B981]' : 'text-[#EF4444]'
                            }`}
                        >
                            {isUp ? '+' : ''}
                            {changePct.toFixed(2)}% ({isUp ? '+' : '-'}
                            {currencyPrefix}
                            {formatInstrumentPrice(Math.abs(changeAbs))})
                        </span>
                    </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-x-4 gap-y-0.5 text-[11px] font-mono tabular-nums shrink-0">
                    <div className="text-slate-400">
                        24h High:{' '}
                        <strong className="text-slate-100">
                            {currencyPrefix}
                            {formatInstrumentPrice(dayHigh)}
                        </strong>
                    </div>
                    <div className="text-slate-400">
                        24h Low:{' '}
                        <strong className="text-slate-100">
                            {currencyPrefix}
                            {formatInstrumentPrice(dayLow)}
                        </strong>
                    </div>
                    <div className="text-slate-400">
                        Volume:{' '}
                        <strong className="text-slate-100">
                            {meta.volScale.toLocaleString('en-US')} {meta.baseUnit}
                        </strong>
                    </div>
                </div>
            </div>

            {/* TOOLBAR: Timeframes (1m..1D) + Linea / Candele Switch */}
            <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-white/[0.06]">
                <div className="flex items-center gap-1 font-mono">
                    {TIMEFRAMES.map((tf) => (
                        <button
                            key={tf}
                            type="button"
                            onClick={() => setTimeframe(tf)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                                timeframe === tf
                                    ? 'bg-[#F59E0B]/15 border-[#F59E0B]/65 text-[#FACC15] shadow-[0_0_12px_rgba(245,158,11,0.16)]'
                                    : 'bg-[#0B101B]/60 border-white/[0.08] text-slate-300 hover:text-white'
                            }`}
                        >
                            {tf}
                        </button>
                    ))}
                </div>

                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0B101B]/80 border border-white/[0.1] font-mono">
                    <button
                        type="button"
                        onClick={() => setChartMode('LINE')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer border ${
                            chartMode === 'LINE'
                                ? 'bg-[#F59E0B]/15 border-[#F59E0B]/65 text-[#FACC15]'
                                : 'border-transparent text-slate-300 hover:text-white'
                        }`}
                    >
                        <LineChartIcon className="w-3.5 h-3.5" />
                        <span>Linea</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setChartMode('CANDLE')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer border ${
                            chartMode === 'CANDLE'
                                ? 'bg-[#F59E0B]/15 border-[#F59E0B]/65 text-[#FACC15]'
                                : 'border-transparent text-slate-300 hover:text-white'
                        }`}
                    >
                        <CandlestickChart className="w-3.5 h-3.5" />
                        <span>Candele</span>
                    </button>
                </div>
            </div>

            {/* FULL-WIDTH INTERACTIVE CHART CANVAS (CANDLES + EMA7/21 + VOLUME BARS) */}
            <div
                ref={containerRef}
                className="w-full h-[356px] rounded-xl bg-[#0B101B]/70 border border-white/[0.08] overflow-hidden relative select-none"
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
                {/* Hover OHLC Floating Pill */}
                {activeBar && (
                    <div className="pointer-events-none absolute top-2 left-3 z-20 px-2.5 py-1 rounded-lg bg-[#0B101B]/90 border border-white/[0.12] flex items-center gap-3 text-[10px] font-mono text-slate-300 tabular-nums">
                        <span className="text-slate-400">{activeBar.timeLabel}</span>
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

                <svg width={chartWidth} height={svgH} className="block w-full h-full">
                    <defs>
                        <linearGradient id="tradeTermAreaGrad" x1="0" y1="0" x2="0" y2="1">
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

                    {/* Horizontal Dashed Grid & Right Price Axis */}
                    {priceTicks.map((t, i) => (
                        <g key={i}>
                            <line
                                x1={padL}
                                y1={t.y}
                                x2={padL + plotW}
                                y2={t.y}
                                stroke="rgba(255,255,255,0.055)"
                                strokeDasharray="3 3"
                            />
                            <text
                                x={padL + plotW + 7}
                                y={t.y + 3}
                                fill="#94A3B8"
                                fontSize="9.5"
                                fontFamily="JetBrains Mono, monospace"
                            >
                                {currencyPrefix}
                                {formatInstrumentPrice(t.val)}
                            </text>
                        </g>
                    ))}

                    {/* Bottom Volume Histogram Bars (Strictly Below Price Area) */}
                    {candles.map((c, idx) => {
                        const bull = c.close >= c.open;
                        const cx = padL + idx * xStep + xStep * 0.5;
                        const barW = Math.max(2.5, Math.min(8, xStep * 0.65));
                        const h = Math.max(2, (c.volume / maxVol) * volH);
                        return (
                            <rect
                                key={`vol-${idx}`}
                                x={cx - barW / 2}
                                y={volTopY + (volH - h)}
                                width={barW}
                                height={h}
                                rx="1"
                                fill={bull ? 'rgba(16, 185, 129, 0.30)' : 'rgba(239, 68, 68, 0.30)'}
                            />
                        );
                    })}

                    {/* Moving Averages (EMA7 Teal + EMA21 Warm Amber) */}
                    <path
                        d={emaSlowPath}
                        fill="none"
                        stroke="rgba(245, 158, 11, 0.72)"
                        strokeWidth="1.35"
                    />
                    <path
                        d={emaFastPath}
                        fill="none"
                        stroke="rgba(45, 212, 191, 0.72)"
                        strokeWidth="1.35"
                    />

                    {/* Candlesticks or Smooth Line/Area */}
                    {chartMode === 'LINE' ? (
                        <>
                            <path d={areaPath} fill="url(#tradeTermAreaGrad)" />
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
                            const bodyW = Math.max(3, Math.min(8.5, xStep * 0.64));
                            const bodyTop = Math.min(yOpen, yClose);
                            const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
                            return (
                                <g key={`c-${idx}`}>
                                    <line
                                        x1={cx}
                                        y1={yHigh}
                                        x2={cx}
                                        y2={yLow}
                                        stroke={color}
                                        strokeWidth="1.15"
                                    />
                                    <rect
                                        x={cx - bodyW / 2}
                                        y={bodyTop}
                                        width={bodyW}
                                        height={bodyH}
                                        rx="0.8"
                                        fill={color}
                                    />
                                </g>
                            );
                        })
                    )}

                    {/* Optional SL / TP Horizontal Guide Lines */}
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

                    {/* Live Price Dotted Line + Emerald Right-Axis Pill */}
                    <line
                        x1={padL}
                        y1={yFor(livePrice)}
                        x2={padL + plotW}
                        y2={yFor(livePrice)}
                        stroke="#10B981"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                        opacity="0.8"
                    />
                    <rect
                        x={padL + plotW + 3}
                        y={yFor(livePrice) - 9}
                        width={padR - 6}
                        height={18}
                        rx="4"
                        fill="#10B981"
                    />
                    <text
                        x={padL + plotW + 7}
                        y={yFor(livePrice) + 3}
                        fill="#05100B"
                        fontSize="9"
                        fontWeight="800"
                        fontFamily="JetBrains Mono, monospace"
                    >
                        {currencyPrefix}
                        {formatInstrumentPrice(livePrice)}
                    </text>

                    {/* Bottom Clock Time Axis Labels */}
                    {xTickIndices.map((idx) => (
                        <text
                            key={`t-${idx}`}
                            x={padL + idx * xStep + xStep * 0.5}
                            y={svgH - 7}
                            textAnchor="middle"
                            fill="#94A3B8"
                            fontSize="9"
                            fontFamily="JetBrains Mono, monospace"
                        >
                            {candles[idx]?.timeLabel}
                        </text>
                    ))}

                    {/* Hover Crosshair */}
                    {hoverIdx !== null && candles[hoverIdx] && (
                        <line
                            x1={padL + hoverIdx * xStep + xStep * 0.5}
                            y1={padT}
                            x2={padL + hoverIdx * xStep + xStep * 0.5}
                            y2={padT + totalPlotH}
                            stroke="rgba(255,255,255,0.22)"
                            strokeDasharray="2 2"
                        />
                    )}
                </svg>
            </div>

            {/* BIG DIRECTIONAL BUTTONS DIRECTLY BELOW CHART */}
            <div className="grid grid-cols-2 gap-3">
                <button
                    type="button"
                    onClick={() => onSelectDirection('LONG')}
                    className={`h-12 rounded-xl font-sans font-extrabold text-xs sm:text-sm tracking-wider uppercase flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98] border ${
                        direction === 'LONG'
                            ? 'bg-[#10B981] hover:bg-[#059669] text-white border-[#10B981] shadow-[0_4px_22px_rgba(16,185,129,0.34)]'
                            : 'bg-[#10B981]/20 hover:bg-[#10B981]/30 text-[#10B981] border-[#10B981]/45'
                    }`}
                >
                    <TrendingUp className="w-4 h-4" />
                    <span>LONG (BUY)</span>
                </button>

                <button
                    type="button"
                    onClick={() => onSelectDirection('SHORT')}
                    className={`h-12 rounded-xl font-sans font-extrabold text-xs sm:text-sm tracking-wider uppercase flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98] border ${
                        direction === 'SHORT'
                            ? 'bg-[#EF4444] hover:bg-[#DC2626] text-white border-[#EF4444] shadow-[0_4px_22px_rgba(239,68,68,0.34)]'
                            : 'bg-[#EF4444]/20 hover:bg-[#EF4444]/30 text-[#EF4444] border-[#EF4444]/45'
                    }`}
                >
                    <TrendingDown className="w-4 h-4" />
                    <span>SHORT (SELL)</span>
                </button>
            </div>

            {/* BOTTOM STRIP: OPEN POSITIONS & QUICK TOOLS (VOICE-TO-TRADE + CARICA SCREENSHOT) */}
            <div className="pt-3 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-0.5 min-w-0">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-300 block">
                        OPEN POSITIONS &amp; QUICK TOOLS
                    </span>
                    <div className="text-xs font-mono text-slate-400 tabular-nums truncate">
                        Posizioni Aperte:{' '}
                        <strong className="text-white">{openPositionsCount}</strong>
                        {openPositionSummary && (
                            <span className="ml-1.5 text-slate-300">({openPositionSummary})</span>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-mono text-slate-400 hidden sm:inline">
                        Strumenti:
                    </span>

                    <button
                        type="button"
                        onClick={onVoiceToggle}
                        disabled={isProcessingVoice}
                        className={`h-8 px-3 rounded-lg font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1.5 border transition cursor-pointer active:scale-95 ${
                            isListening
                                ? 'bg-[#10B981] text-[#05100B] border-[#10B981] animate-pulse'
                                : 'bg-[#0B101B]/80 hover:bg-white/[0.08] text-slate-200 border-white/[0.14] hover:border-[#F59E0B]/60'
                        }`}
                        title="Dettatura vocale AI Voice-to-Trade"
                    >
                        {isProcessingVoice ? (
                            <RefreshCw className="w-3.5 h-3.5 text-[#FACC15] animate-spin" />
                        ) : (
                            <Mic className="w-3.5 h-3.5 text-slate-300" />
                        )}
                        <span>
                            {isListening
                                ? 'In ascolto...'
                                : isProcessingVoice
                                ? 'Analisi AI...'
                                : 'VOICE-TO-TRADE'}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={onTriggerScreenshot}
                        disabled={isUploadingOcr}
                        className="h-8 px-3 rounded-lg bg-[#0B101B]/80 hover:bg-white/[0.08] text-slate-200 border border-white/[0.14] hover:border-[#10B981]/60 font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1.5 transition cursor-pointer active:scale-95"
                        title="Carica screenshot da broker o TradingView"
                    >
                        {isUploadingOcr ? (
                            <RefreshCw className="w-3.5 h-3.5 text-[#10B981] animate-spin" />
                        ) : (
                            <Camera className="w-3.5 h-3.5 text-slate-300" />
                        )}
                        <span>{isUploadingOcr ? 'OCR AI...' : 'CARICA SCREENSHOT'}</span>
                    </button>

                    {screenshotPreview && (
                        <div className="relative shrink-0">
                            <img
                                src={screenshotPreview}
                                alt="Screenshot preview"
                                className="w-8 h-8 object-cover rounded-lg border border-[#10B981]/50"
                            />
                            <button
                                type="button"
                                onClick={onClearScreenshot}
                                className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#EF4444] text-white flex items-center justify-center cursor-pointer"
                                title="Rimuovi screenshot"
                            >
                                <X className="w-2.5 h-2.5" />
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
};

export default TradeLiveChartCard;
