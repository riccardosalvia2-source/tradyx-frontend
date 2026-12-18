// ============================================================================
// TRADYX 2K OBSIDIAN GLASS — DYNAMIC MULTI-ASSET LIVE CHART TERMINAL (TRADE)
// (src/components/trade/TradeLiveChartCard.tsx)
// - Clickable active ticker button ("BTC/USD ▾") opens TradeAssetPickerModal
// - Single source of truth: selectedAsset (symbol, name, price, High/Low, Vol, decimals)
// - Explicit key={`${selectedAsset.symbol}-${timeframe}`} resets chart cleanly
// - Proper decimal scaling across Crypto, Forex (4d), Stocks, Indices & Bonds (%)
// - Candlesticks / Line switch + EMA7/EMA21 + Volume Histogram + LONG/SHORT + Tools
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
    X,
    ChevronDown
} from 'lucide-react';
import { TradeDirection } from '../../types/trade';
import { parseOptionalTradeNumber } from '../../utils/tradeMath';
import { TradeSelectedAsset, formatAssetQuote } from './TradeAssetPickerModal';

export type TradeTimeframe = '1m' | '5m' | '15m' | '1H' | '4H' | '1D';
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

const TF_VOL_BASE: Record<TradeTimeframe, number> = {
    '1m': 0.0012,
    '5m': 0.0022,
    '15m': 0.0036,
    '1H': 0.0058,
    '4H': 0.0105,
    '1D': 0.0165
};

function getCategoryVolMultiplier(category: TradeSelectedAsset['category']): number {
    if (category === 'FOREX') return 0.28;
    if (category === 'BONDS') return 0.45;
    if (category === 'INDICES' || category === 'ETF') return 0.65;
    if (category === 'COMMODITIES') return 0.78;
    if (category === 'STOCKS') return 0.85;
    return 1.15; // CRYPTO
}

function generateCandlesForAsset(
    asset: TradeSelectedAsset,
    tf: TradeTimeframe
): CandleBar[] {
    const base = asset.price > 0 ? asset.price : 100;
    let seed = 41;
    const key = `${asset.symbol}:${tf}`;
    for (let i = 0; i < key.length; i += 1) {
        seed = (seed * 33 + key.charCodeAt(i)) % 99991;
    }
    const nextRand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
    };

    const count = 68;
    const vol = TF_VOL_BASE[tf] * getCategoryVolMultiplier(asset.category);
    const trendBias = asset.changePct >= 0 ? 0.992 : 1.008;
    const bars: CandleBar[] = [];
    let price = base * (trendBias + (nextRand() - 0.5) * vol * 2.2);

    for (let i = 0; i < count; i += 1) {
        const wave = Math.sin((i / count) * Math.PI * 2.6 + (seed % 7)) * base * vol * 0.55;
        const drift = (base - price) * 0.075;
        const delta = (nextRand() - 0.49) * base * vol * 1.15 + wave * 0.35 + drift;
        const open = price;
        const close = Math.max(base * 0.5, open + delta);
        const wickUp = nextRand() * base * vol * 0.7;
        const wickDn = nextRand() * base * vol * 0.7;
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

function getBadgeSymbol(asset: TradeSelectedAsset): string {
    if (asset.flag) return asset.flag;
    const up = asset.symbol.toUpperCase();
    if (up.startsWith('BTC')) return '₿';
    if (up.startsWith('ETH')) return 'Ξ';
    if (up.startsWith('SOL')) return '◎';
    if (up.startsWith('EUR')) return '€';
    if (up.startsWith('GBP')) return '£';
    if (up.startsWith('XAU')) return 'Au';
    return up.slice(0, 2);
}

// ============================================================================
// KEYED INNER CHART CANVAS (key={`${selectedAsset.symbol}-${timeframe}`})
// Guarantees instant, clean state & scale reset whenever asset or TF changes!
// ============================================================================
interface KeyedCandleCanvasProps {
    asset: TradeSelectedAsset;
    timeframe: TradeTimeframe;
    chartMode: TradeChartMode;
    stopLoss?: number;
    takeProfit?: number;
    onLivePriceChange: (livePrice: number, high: number, low: number, changePct: number, changeAbs: number) => void;
}

const KeyedCandleCanvas: React.FC<KeyedCandleCanvasProps> = ({
    asset,
    timeframe,
    chartMode,
    stopLoss,
    takeProfit,
    onLivePriceChange
}) => {
    const [candles, setCandles] = useState<CandleBar[]>(() =>
        generateCandlesForAsset(asset, timeframe)
    );
    const [hoverIdx, setHoverIdx] = useState<number | null>(null);
    const [chartWidth, setChartWidth] = useState<number>(740);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const callbackRef = useRef(onLivePriceChange);
    callbackRef.current = onLivePriceChange;

    // Emit initial live metrics immediately on mount (asset/timeframe change)
    useEffect(() => {
        if (candles.length === 0) return;
        const first = candles[0];
        const last = candles[candles.length - 1];
        const hi = Math.max(asset.dayHigh, ...candles.map((c) => c.high));
        const lo = Math.min(asset.dayLow, ...candles.map((c) => c.low));
        const abs = last.close - first.open;
        const pct = first.open > 0 ? (abs / first.open) * 100 : asset.changePct;
        callbackRef.current(last.close, hi, lo, pct, abs);
    }, []);

    // 1-second live tick scaled specifically to the chosen asset's category & price
    useEffect(() => {
        const vol = TF_VOL_BASE[timeframe] * getCategoryVolMultiplier(asset.category);
        const timer = setInterval(() => {
            setCandles((prev) => {
                if (prev.length === 0) return prev;
                const next = [...prev];
                const last = { ...next[next.length - 1] };
                const stepPct = (Math.random() - 0.495) * vol * 0.35;
                const nextClose = Math.max(0.0001, last.close * (1 + stepPct));
                last.close = nextClose;
                last.high = Math.max(last.high, nextClose);
                last.low = Math.min(last.low, nextClose);
                next[next.length - 1] = last;

                const first = next[0];
                const hi = Math.max(...next.map((c) => c.high));
                const lo = Math.min(...next.map((c) => c.low));
                const abs = nextClose - first.open;
                const pct = first.open > 0 ? (abs / first.open) * 100 : asset.changePct;
                callbackRef.current(nextClose, hi, lo, pct, abs);
                return next;
            });
        }, 1000);
        return () => clearInterval(timer);
    }, [asset.category, asset.changePct, timeframe]);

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
    const livePrice = lastBar?.close ?? asset.price;
    const isUp = (lastBar?.close ?? asset.price) >= (firstBar?.open ?? asset.price);

    const { maxVol, minVal, maxVal } = useMemo(() => {
        let hi = -Infinity;
        let lo = Infinity;
        let mv = 1;
        candles.forEach((c) => {
            if (c.high > hi) hi = c.high;
            if (c.low < lo) lo = c.low;
            if (c.volume > mv) mv = c.volume;
        });
        if (stopLoss && stopLoss > 0 && Math.abs(stopLoss - livePrice) / livePrice < 0.22) {
            hi = Math.max(hi, stopLoss);
            lo = Math.min(lo, stopLoss);
        }
        if (takeProfit && takeProfit > 0 && Math.abs(takeProfit - livePrice) / livePrice < 0.22) {
            hi = Math.max(hi, takeProfit);
            lo = Math.min(lo, takeProfit);
        }
        const span = Math.max(hi - lo, livePrice * 0.002);
        return {
            maxVol: mv,
            minVal: lo - span * 0.08,
            maxVal: hi + span * 0.08
        };
    }, [candles, livePrice, stopLoss, takeProfit]);

    const svgH = 356;
    const padL = 10;
    const padR = 82;
    const padT = 14;
    const padB = 26;
    const plotW = Math.max(180, chartWidth - padL - padR);
    const totalPlotH = svgH - padT - padB;
    const pricePlotH = totalPlotH * 0.78;
    const volTopY = padT + pricePlotH + 6;
    const volH = totalPlotH - pricePlotH - 6;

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
    const gradId = `tradeTermArea-${asset.symbol.replace(/[^a-zA-Z0-9]/g, '')}`;

    return (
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
                <div className="pointer-events-none absolute top-2 left-3 z-20 px-2.5 py-1 rounded-lg bg-[#0B101B]/92 border border-white/[0.12] flex items-center gap-3 text-[10px] font-mono text-slate-300 tabular-nums">
                    <span className="text-slate-400">{activeBar.timeLabel}</span>
                    <span>
                        O <strong className="text-white">{formatAssetQuote(activeBar.open, asset.decimals, asset.unit)}</strong>
                    </span>
                    <span>
                        H <strong className="text-[#10B981]">{formatAssetQuote(activeBar.high, asset.decimals, asset.unit)}</strong>
                    </span>
                    <span>
                        L <strong className="text-[#EF4444]">{formatAssetQuote(activeBar.low, asset.decimals, asset.unit)}</strong>
                    </span>
                    <span>
                        C <strong className="text-white">{formatAssetQuote(activeBar.close, asset.decimals, asset.unit)}</strong>
                    </span>
                </div>
            )}

            <svg width={chartWidth} height={svgH} className="block w-full h-full">
                <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={isUp ? '#10B981' : '#EF4444'} stopOpacity="0.28" />
                        <stop offset="100%" stopColor={isUp ? '#10B981' : '#EF4444'} stopOpacity="0" />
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
                            {formatAssetQuote(t.val, asset.decimals, asset.unit)}
                        </text>
                    </g>
                ))}

                {/* Bottom Volume Histogram Bars */}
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

                {/* Moving Averages (EMA7 Teal + EMA21 Amber) */}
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
                        <path d={areaPath} fill={`url(#${gradId})`} />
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
                {stopLoss && stopLoss >= minVal && stopLoss <= maxVal && (
                    <line
                        x1={padL}
                        y1={yFor(stopLoss)}
                        x2={padL + plotW}
                        y2={yFor(stopLoss)}
                        stroke="#EF4444"
                        strokeWidth="1.1"
                        strokeDasharray="4 4"
                    />
                )}
                {takeProfit && takeProfit >= minVal && takeProfit <= maxVal && (
                    <line
                        x1={padL}
                        y1={yFor(takeProfit)}
                        x2={padL + plotW}
                        y2={yFor(takeProfit)}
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
                    {formatAssetQuote(livePrice, asset.decimals, asset.unit)}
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
    );
};

export interface TradeLiveChartCardProps {
    selectedAsset: TradeSelectedAsset;
    onOpenAssetPicker: () => void;
    onQuickSelectSymbol: (sym: string) => void;
    quickChips: string[];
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
    selectedAsset,
    onOpenAssetPicker,
    onQuickSelectSymbol,
    quickChips,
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
    const [timeframe, setTimeframe] = useState<TradeTimeframe>('1H');
    const [chartMode, setChartMode] = useState<TradeChartMode>('CANDLE');
    const [liveStats, setLiveStats] = useState<{
        price: number;
        high: number;
        low: number;
        changePct: number;
        changeAbs: number;
    }>({
        price: selectedAsset.price,
        high: selectedAsset.dayHigh,
        low: selectedAsset.dayLow,
        changePct: selectedAsset.changePct,
        changeAbs: (selectedAsset.price * selectedAsset.changePct) / 100
    });

    // Immediately reset header metrics when selectedAsset changes
    useEffect(() => {
        setLiveStats({
            price: selectedAsset.price,
            high: selectedAsset.dayHigh,
            low: selectedAsset.dayLow,
            changePct: selectedAsset.changePct,
            changeAbs: (selectedAsset.price * selectedAsset.changePct) / 100
        });
    }, [selectedAsset.symbol, selectedAsset.price, selectedAsset.dayHigh, selectedAsset.dayLow, selectedAsset.changePct]);

    const parsedSl = parseOptionalTradeNumber(stopLossStr);
    const parsedTp = parseOptionalTradeNumber(takeProfitStr);
    const isUp = liveStats.changePct >= 0;
    const badgeSymbol = getBadgeSymbol(selectedAsset);

    return (
        <section className="w-full min-w-0 rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-[0_10px_32px_rgba(0,0,0,0.38)]">
            {/* TOP ROW: Title + Quick Ticker Switcher */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
                <h1 className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                    LIVE TRADING CHART TERMINAL
                </h1>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {quickChips.slice(0, 6).map((chip) => {
                        const active =
                            selectedAsset.symbol.toUpperCase() === chip.toUpperCase();
                        return (
                            <button
                                key={chip}
                                type="button"
                                onClick={() => onQuickSelectSymbol(chip)}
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

            {/* ASSET HEADER: Clickable Ticker Picker Trigger ("BTC/USD ▾") + Live Price + 24h High/Low/Volume */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                        <button
                            type="button"
                            onClick={onOpenAssetPicker}
                            className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#0B101B]/80 hover:bg-white/[0.08] border border-white/[0.14] hover:border-[#F59E0B]/65 transition cursor-pointer group"
                            title="Cambia strumento, mercato o paese"
                        >
                            <span className="w-5 h-5 rounded-full bg-[#F59E0B] text-[#0B101B] font-mono font-black text-[10px] flex items-center justify-center shrink-0">
                                {badgeSymbol}
                            </span>
                            <span className="text-sm font-extrabold text-white tracking-tight font-mono">
                                {selectedAsset.symbol}
                            </span>
                            <ChevronDown className="w-3.5 h-3.5 text-[#FACC15] group-hover:translate-y-0.5 transition-transform shrink-0" />
                        </button>

                        <span className="text-xs text-slate-300 truncate">
                            • {selectedAsset.name}
                        </span>
                        <span className="hidden md:inline-block px-1.5 py-0.5 rounded bg-white/[0.06] text-[9px] font-mono text-slate-400 uppercase">
                            {selectedAsset.exchangeOrCountry}
                        </span>
                    </div>

                    <div className="flex items-baseline gap-2.5 mt-1.5 font-mono tabular-nums flex-wrap">
                        <span className="text-2xl sm:text-[32px] leading-none font-extrabold text-white tracking-tight">
                            {formatAssetQuote(
                                liveStats.price,
                                selectedAsset.decimals,
                                selectedAsset.unit
                            )}
                        </span>
                        <span
                            className={`text-xs sm:text-sm font-bold ${
                                isUp ? 'text-[#10B981]' : 'text-[#EF4444]'
                            }`}
                        >
                            {isUp ? '+' : ''}
                            {liveStats.changePct.toFixed(2)}% ({isUp ? '+' : '-'}
                            {formatAssetQuote(
                                Math.abs(liveStats.changeAbs),
                                selectedAsset.decimals,
                                selectedAsset.unit
                            )}
                            )
                        </span>
                    </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-x-4 gap-y-0.5 text-[11px] font-mono tabular-nums shrink-0">
                    <div className="text-slate-400">
                        24h High:{' '}
                        <strong className="text-slate-100">
                            {formatAssetQuote(
                                liveStats.high,
                                selectedAsset.decimals,
                                selectedAsset.unit
                            )}
                        </strong>
                    </div>
                    <div className="text-slate-400">
                        24h Low:{' '}
                        <strong className="text-slate-100">
                            {formatAssetQuote(
                                liveStats.low,
                                selectedAsset.decimals,
                                selectedAsset.unit
                            )}
                        </strong>
                    </div>
                    <div className="text-slate-400">
                        Volume:{' '}
                        <strong className="text-slate-100">
                            {selectedAsset.volumeDisplay}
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

            {/* KEYED INTERACTIVE CHART CANVAS (Clean reset on symbol or timeframe change) */}
            <KeyedCandleCanvas
                key={`${selectedAsset.symbol}-${timeframe}`}
                asset={selectedAsset}
                timeframe={timeframe}
                chartMode={chartMode}
                stopLoss={parsedSl}
                takeProfit={parsedTp}
                onLivePriceChange={(price, high, low, changePct, changeAbs) => {
                    setLiveStats({ price, high, low, changePct, changeAbs });
                    onLivePriceTick?.(price);
                }}
            />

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

            {/* BOTTOM STRIP: OPEN POSITIONS & QUICK TOOLS */}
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
