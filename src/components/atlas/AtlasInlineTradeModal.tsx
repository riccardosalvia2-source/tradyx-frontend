// ============================================================================
// TRADYX ATLAS — INLINE OPERATIONAL TRADE MODAL (ZERO NAVIGATION AWAY)
// (src/components/atlas/AtlasInlineTradeModal.tsx)
// Opens directly inside ATLAS over a blurred backdrop when clicking TRADE:
// 1. Top bar: Ticker, asset name, live 1s price, TF (1m/5m/15m/1H/4H/1D), Candele/Linea, Close
// 2. Interactive Full-Width ResizeObserver Live 1s Chart (h-[280px], Candlesticks + Line)
// 3. Big side-by-side LONG (Buy) & SHORT (Sell) directional buttons
// 4. Expandable inline order section (Entry, Qty/Lots, Leva, SL, TP, Notes + "Aggiungi Trade")
//    persisting directly into HISTORY (useTradeStore) without leaving ATLAS!
// ============================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    X,
    TrendingUp,
    TrendingDown,
    CandlestickChart,
    Activity,
    CheckCircle2,
    ArrowUpRight,
    ArrowDownRight,
    Zap
} from 'lucide-react';
import { AtlasLiveAsset } from '../../types/atlas';
import { useTradeStore } from '../../store/useTradeStore';
import { marketWebSocketService, MarketTick } from '../../services/marketWebSocketService';
import { parseTradeNumber, parseOptionalTradeNumber } from '../../utils/tradeMath';
import { triggerHaptic } from '../../services/circuitBreakerService';
import { fetchCandlesHistory, ChartTimeframe } from '../../services/candleService';
import { isMarketOpenNow } from '../../lib/api-clients/marketHours';

export type InlineTimeframe = '1m' | '5m' | '15m' | '1H' | '4H' | '1D';
export type InlineChartMode = 'CANDLE' | 'LINE';

interface CandlePoint {
    timestamp: number;
    open: number;
    high: number;
    low: number;
    close: number;
}

interface AtlasInlineTradeModalProps {
    asset: AtlasLiveAsset | null;
    countryLabel?: string;
    onClose: () => void;
}

const TIMEFRAMES: InlineTimeframe[] = ['1m', '5m', '15m', '1H', '4H', '1D'];
const LEVERAGE_PRESETS = ['1x', '2x', '5x', '10x', '20x', '50x'];

const TF_SPECS: Record<InlineTimeframe, { count: number; stepMs: number; volMult: number }> = {
    '1m': { count: 48, stepMs: 60 * 1000, volMult: 0.28 },
    '5m': { count: 48, stepMs: 5 * 60 * 1000, volMult: 0.45 },
    '15m': { count: 48, stepMs: 15 * 60 * 1000, volMult: 0.65 },
    '1H': { count: 48, stepMs: 60 * 60 * 1000, volMult: 1.0 },
    '4H': { count: 48, stepMs: 4 * 60 * 60 * 1000, volMult: 1.65 },
    '1D': { count: 48, stepMs: 24 * 60 * 60 * 1000, volMult: 2.8 }
};

function hashSeed(input: string): number {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return Math.abs(h) || 7331;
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

function buildCandleSeries(asset: AtlasLiveAsset, tf: InlineTimeframe): CandlePoint[] {
    const spec = TF_SPECS[tf];
    const now = Date.now();
    const base = Number.isFinite(asset.price) && asset.price > 0 ? asset.price : 100;
    const dec = asset.decimals ?? (base < 5 ? 4 : 2);
    const rand = mulberry32(hashSeed(`${asset.symbol}-${tf}`));

    const baseVol =
        asset.category === 'CRYPTO'
            ? 0.0085
            : asset.category === 'FOREX'
            ? 0.0018
            : asset.category === 'BONDS'
            ? 0.0045
            : 0.0055;
    const stepVol = baseVol * spec.volMult;

    const targetStart = base / (1 + ((asset.changePct || 0.3) * 0.7) / 100);
    const candles: CandlePoint[] = [];
    let prevClose = targetStart;

    for (let i = 0; i < spec.count; i++) {
        const progress = i / (spec.count - 1);
        const anchor = targetStart + (base - targetStart) * progress;
        const open = prevClose;
        const drift = (anchor - open) * 0.25 + (rand() - 0.49) * open * stepVol;
        const close =
            i === spec.count - 1 ? base : Math.max(base * 0.35, open + drift);
        const wickUp = rand() * open * stepVol * 0.65;
        const wickDown = rand() * open * stepVol * 0.65;
        const high = Math.max(open, close) + wickUp;
        const low = Math.max(base * 0.3, Math.min(open, close) - wickDown);

        candles.push({
            timestamp: now - (spec.count - 1 - i) * spec.stepMs,
            open: Number(open.toFixed(dec)),
            high: Number(high.toFixed(dec)),
            low: Number(low.toFixed(dec)),
            close: Number(close.toFixed(dec))
        });
        prevClose = close;
    }

    return candles;
}

function formatAxisTime(ts: number, tf: InlineTimeframe): string {
    const d = new Date(ts);
    if (tf === '1D') {
        return d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short' });
    }
    return d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}

function formatNum(val: number, dec: number, unit?: string): string {
    if (!Number.isFinite(val)) return '—';
    const str = val.toLocaleString('it-IT', {
        minimumFractionDigits: dec,
        maximumFractionDigits: dec
    });
    if (unit === '%') return `${str}%`;
    if (unit === '$' || unit === '€') return `${unit}${str}`;
    return str;
}

export const AtlasInlineTradeModal: React.FC<AtlasInlineTradeModalProps> = ({
    asset,
    countryLabel,
    onClose
}) => {
    const { addTrade } = useTradeStore();

    const [timeframe, setTimeframe] = useState<InlineTimeframe>('15m');
    const [chartMode, setChartMode] = useState<InlineChartMode>('CANDLE');
    const [candles, setCandles] = useState<CandlePoint[]>([]);
    const [livePrice, setLivePrice] = useState<number>(asset?.price ?? 0);
    const [priceFlash, setPriceFlash] = useState<'up' | 'down' | null>(null);
    const [hoverIdx, setHoverIdx] = useState<number | null>(null);

    // Directional Order Form State (revealed on clicking LONG or SHORT)
    const [selectedSide, setSelectedSide] = useState<'LONG' | 'SHORT' | null>(null);
    const [entryInput, setEntryInput] = useState<string>('');
    const [qtyInput, setQtyInput] = useState<string>('1.0');
    const [leverage, setLeverage] = useState<string>('5x');
    const [slInput, setSlInput] = useState<string>('');
    const [tpInput, setTpInput] = useState<string>('');
    const [notesInput, setNotesInput] = useState<string>('');
    const [isSaving, setIsSaving] = useState<boolean>(false);
    const [confirmationBanner, setConfirmationBanner] = useState<string | null>(null);

    const chartBoxRef = useRef<HTMLDivElement | null>(null);
    const [boxSize, setBoxSize] = useState<{ width: number; height: number }>({
        width: 560,
        height: 280
    });
    const livePriceRef = useRef<number>(asset?.price ?? 0);

    const dec = asset ? asset.decimals ?? (asset.price > 0 && asset.price < 5 ? 4 : 2) : 2;
    const inlineMarketSession = isMarketOpenNow(asset?.category || 'STOCKS');

    // Load REAL historical candles from /api/candles (even when markets are CLOSED on weekends!)
    // and auto-derive lastPrice & Prezzo Entrata from the last candle close so it's NEVER 0.00!
    useEffect(() => {
        if (!asset) return;
        let cancelled = false;
        const apiTf: ChartTimeframe =
            timeframe === '1H' ? '1h' : timeframe === '4H' ? '4h' : timeframe;

        if (asset.price > 0) {
            setLivePrice(asset.price);
            livePriceRef.current = asset.price;
            setCandles(buildCandleSeries(asset, timeframe));
        }
        setHoverIdx(null);

        fetchCandlesHistory({
            symbol: asset.symbol,
            interval: apiTf,
            limit: 120,
            fallbackAnchorPrice: asset.price,
            category: asset.category
        }).then((res) => {
            if (cancelled || res.candles.length === 0) return;
            const mapped: CandlePoint[] = res.candles.slice(-80).map((b) => ({
                timestamp: b.time * 1000,
                open: b.open,
                high: b.high,
                low: b.low,
                close: b.close
            }));
            setCandles(mapped);
            const lastClose = res.lastPrice && res.lastPrice > 0 ? res.lastPrice : mapped[mapped.length - 1].close;
            if (lastClose > 0) {
                livePriceRef.current = lastClose;
                setLivePrice(lastClose);
                setEntryInput((prev) => {
                    const parsed = parseOptionalTradeNumber(prev);
                    return !parsed || parsed <= 0 ? lastClose.toFixed(dec) : prev;
                });
            }
        });

        return () => {
            cancelled = true;
        };
    }, [asset?.id, asset?.symbol, timeframe, dec]);

    // Reset order drawer when switching asset
    useEffect(() => {
        if (!asset) return;
        setSelectedSide(null);
        setEntryInput(
            asset.price > 0
                ? asset.price.toFixed(asset.decimals ?? (asset.price < 5 ? 4 : 2))
                : ''
        );
        setQtyInput('1.0');
        setLeverage('5x');
        setSlInput('');
        setTpInput('');
        setNotesInput('');
        setConfirmationBanner(null);
    }, [asset?.id]);

    // Measure chart box cleanly with ResizeObserver
    useEffect(() => {
        if (!asset) return;
        const el = chartBoxRef.current;
        if (!el) return;

        const update = () => {
            const rect = el.getBoundingClientRect();
            const w = Math.max(260, Math.floor(rect.width));
            const h = Math.max(240, Math.floor(rect.height));
            setBoxSize((prev) =>
                prev.width === w && prev.height === h ? prev : { width: w, height: h }
            );
        };
        update();
        const raf = requestAnimationFrame(update);
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => {
            cancelAnimationFrame(raf);
            ro.disconnect();
        };
    }, [asset?.id]);

    // 1s Live Tick Engine (WebSocket + realistic micro-ticks)
    useEffect(() => {
        if (!asset) return;
        const cleanSym = asset.symbol.replace('/USD', '').replace('USDT', '').toUpperCase();
        let lastWsAt = 0;

        const applyTick = (nextPrice: number) => {
            if (!Number.isFinite(nextPrice) || nextPrice <= 0) return;
            const prev = livePriceRef.current;
            if (nextPrice > prev) setPriceFlash('up');
            else if (nextPrice < prev) setPriceFlash('down');
            setTimeout(() => setPriceFlash(null), 280);

            livePriceRef.current = nextPrice;
            setLivePrice(nextPrice);

            setCandles((old) => {
                if (old.length < 2) return old;
                const copy = old.slice();
                const last = copy[copy.length - 1];
                copy[copy.length - 1] = {
                    ...last,
                    high: Math.max(last.high, nextPrice),
                    low: Math.min(last.low, nextPrice),
                    close: nextPrice,
                    timestamp: Date.now()
                };
                return copy;
            });
        };

        marketWebSocketService.start();
        const unsub = marketWebSocketService.subscribe((tick: MarketTick) => {
            if (tick.symbol?.toUpperCase() === cleanSym && tick.price > 0) {
                lastWsAt = Date.now();
                applyTick(tick.price);
            }
        });

        const vol =
            asset.category === 'CRYPTO'
                ? 0.00075
                : asset.category === 'FOREX'
                ? 0.00018
                : 0.00045;
        const timer = setInterval(() => {
            // Pause 1s auto-tick when the exchange is CLOSED (keep exact Friday close steady!)
            if (!isMarketOpenNow(asset.category).isOpen) return;
            if (Date.now() - lastWsAt < 2500) return;
            const base = livePriceRef.current || asset.price;
            if (!Number.isFinite(base) || base <= 0) return;
            const delta = (Math.random() - 0.495) * base * vol;
            applyTick(Number(Math.max(0.0001, base + delta).toFixed(dec)));
        }, 1000);

        return () => {
            unsub();
            clearInterval(timer);
        };
    }, [asset, dec]);

    // Chart geometry
    const padTop = 16;
    const padBottom = 26;
    const padLeft = 10;
    const padRight = boxSize.width < 420 ? 64 : 74;
    const plotW = Math.max(80, boxSize.width - padLeft - padRight);
    const plotH = Math.max(120, boxSize.height - padTop - padBottom);

    const { minP, maxP, spanP, linePath, areaPath, xCoords } = useMemo(() => {
        if (candles.length < 2) {
            return {
                minP: 0,
                maxP: 1,
                spanP: 1,
                linePath: '',
                areaPath: '',
                xCoords: [] as number[]
            };
        }
        let lo = Infinity;
        let hi = -Infinity;
        for (const c of candles) {
            if (c.low < lo) lo = c.low;
            if (c.high > hi) hi = c.high;
        }
        const rawSpan = hi - lo || Math.max(0.0001, hi * 0.004);
        const minVal = lo - rawSpan * 0.1;
        const maxVal = hi + rawSpan * 0.1;
        const span = maxVal - minVal || 1;

        const xs = candles.map(
            (_, i) => padLeft + ((i + 0.5) / candles.length) * plotW
        );
        const pts = candles.map((c, i) => ({
            x: xs[i],
            y: padTop + (1 - (c.close - minVal) / span) * plotH
        }));
        const dLine = pts
            .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
            .join(' ');
        const bottomY = (padTop + plotH).toFixed(1);
        const dArea = `${dLine} L${pts[pts.length - 1].x.toFixed(1)},${bottomY} L${pts[0].x.toFixed(1)},${bottomY} Z`;

        return { minP: minVal, maxP: maxVal, spanP: span, linePath: dLine, areaPath: dArea, xCoords: xs };
    }, [candles, padLeft, padTop, plotW, plotH]);

    const priceToY = (p: number) => padTop + (1 - (p - minP) / spanP) * plotH;

    const yTicks = useMemo(() => {
        return Array.from({ length: 5 }, (_, idx) => {
            const frac = idx / 4;
            return {
                val: maxP - frac * spanP,
                y: padTop + frac * plotH
            };
        });
    }, [maxP, spanP, padTop, plotH]);

    const xTicks = useMemo(() => {
        if (candles.length < 2) return [];
        const count = boxSize.width < 420 ? 4 : 5;
        return Array.from({ length: count }, (_, idx) => {
            const i = Math.round((idx / (count - 1)) * (candles.length - 1));
            return { x: xCoords[i] ?? padLeft, label: formatAxisTime(candles[i].timestamp, timeframe) };
        });
    }, [candles, xCoords, boxSize.width, padLeft, timeframe]);

    const hoveredCandle = hoverIdx !== null && candles[hoverIdx] ? candles[hoverIdx] : null;
    const isPositiveOverall =
        candles.length >= 2
            ? candles[candles.length - 1].close >= candles[0].open
            : (asset?.changePct ?? 0) >= 0;
    const liveColor = isPositiveOverall ? '#10B981' : '#EF4444';

    // Risk / Reward preview
    const rrPreview = useMemo(() => {
        if (!selectedSide) return null;
        const en = parseOptionalTradeNumber(entryInput);
        const sl = parseOptionalTradeNumber(slInput);
        const tp = parseOptionalTradeNumber(tpInput);
        const qty = Math.max(0.000001, parseTradeNumber(qtyInput, 1));
        if (!en || en <= 0) return null;
        const slRisk =
            sl && sl > 0
                ? Number(((selectedSide === 'LONG' ? sl - en : en - sl) * qty).toFixed(2))
                : undefined;
        const tpReward =
            tp && tp > 0
                ? Number(((selectedSide === 'LONG' ? tp - en : en - tp) * qty).toFixed(2))
                : undefined;
        let rrLabel: string | undefined;
        if (sl && tp && sl !== en) {
            const r = Math.abs(en - sl);
            const rw = Math.abs(tp - en);
            if (r > 0 && rw > 0) rrLabel = `1:${(rw / r).toFixed(1)}`;
        }
        return { slRisk, tpReward, rrLabel };
    }, [selectedSide, entryInput, slInput, tpInput, qtyInput]);

    const handleSelectSide = (side: 'LONG' | 'SHORT') => {
        triggerHaptic('click');
        setSelectedSide(side);
        setEntryInput(livePrice.toFixed(dec));
        setConfirmationBanner(null);
    };

    const handleAddTrade = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!asset || !selectedSide) return;

        const parsedEntry = parseOptionalTradeNumber(entryInput);
        if (parsedEntry === undefined || parsedEntry <= 0) {
            setConfirmationBanner('Errore: inserisci un prezzo di entrata valido.');
            return;
        }
        const parsedQty = Math.max(0.000001, parseTradeNumber(qtyInput, 1));
        const parsedSL = parseOptionalTradeNumber(slInput);
        const parsedTP = parseOptionalTradeNumber(tpInput);

        setIsSaving(true);
        triggerHaptic('click');

        try {
            const symbol = asset.symbol.trim().toUpperCase();
            await addTrade({
                user_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
                asset_pair: symbol,
                symbol,
                asset: symbol,
                direction: selectedSide,
                type: selectedSide,
                status: 'OPEN',
                source: 'ATLAS',
                entry_price: parsedEntry,
                entryPrice: parsedEntry,
                entry: parsedEntry,
                position_size: parsedQty,
                quantity: parsedQty,
                size: parsedQty,
                lots: parsedQty,
                stop_loss: parsedSL,
                stopLoss: parsedSL,
                sl: parsedSL,
                take_profit: parsedTP,
                takeProfit: parsedTP,
                tp: parsedTP,
                risk_reward: rrPreview?.rrLabel,
                pnl: 0,
                roi: 0,
                strategy: `ATLAS Inline ${leverage}`,
                emotional_state: 'Disciplined',
                psychology: 'CONFIDENCE',
                notes:
                    notesInput.trim() ||
                    `Ordine ${selectedSide} (${leverage}) da ATLAS${countryLabel ? ` · ${countryLabel}` : ''}`,
                reasoning: notesInput.trim() || undefined,
                openedAt: new Date().toISOString()
            });

            triggerHaptic('success');
            setConfirmationBanner(
                `✓ Trade ${selectedSide} su ${symbol} (Entry ${formatNum(parsedEntry, dec)}, Qty ${parsedQty}, Leva ${leverage}) aggiunto a HISTORY!`
            );
        } catch {
            setConfirmationBanner('Errore durante il salvataggio del trade.');
        } finally {
            setIsSaving(false);
        }
    };

    if (!asset) return null;

    const candleWidth = Math.max(3, Math.min(11, (plotW / Math.max(1, candles.length)) * 0.62));
    const liveY = priceToY(livePrice);

    return (
        <div
            className="fixed inset-0 z-[140] bg-[#03060E]/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
            onClick={onClose}
        >
            <motion.div
                initial={{ opacity: 0, y: 18, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-3xl max-h-[94dvh] bg-[#0B101B]/95 backdrop-blur-2xl border-t sm:border border-white/15 rounded-t-3xl sm:rounded-3xl shadow-[0_24px_80px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden text-white"
            >
                {/* 1. TOP CONTROLS BAR: Ticker, Asset Name, Live 1s Price, TF, Candele/Linea, Close */}
                <div className="px-4 sm:px-5 py-3.5 bg-[#070B14]/95 border-b border-white/10 space-y-2.5 shrink-0">
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-base sm:text-lg font-black font-mono text-white">
                                    {asset.symbol}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[9px] font-mono font-bold text-slate-300 uppercase">
                                    {asset.category}
                                </span>
                                <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[9px] font-mono font-black ${
                                        inlineMarketSession.isOpen
                                            ? 'bg-[#10B981]/15 border-[#10B981]/35 text-[#10B981]'
                                            : 'bg-slate-700/60 border-white/15 text-slate-200'
                                    }`}
                                >
                                    <span
                                        className={`w-1.5 h-1.5 rounded-full ${
                                            inlineMarketSession.isOpen
                                                ? 'bg-[#10B981] animate-pulse'
                                                : 'bg-[#FACC15]'
                                        }`}
                                    />
                                    {inlineMarketSession.isOpen ? 'LIVE 1s' : 'CHIUSO • Ultima seduta'}
                                </span>
                            </div>
                            <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                {asset.name}
                                {countryLabel ? ` · ${countryLabel}` : ''}
                            </p>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                            <div className="text-right font-mono">
                                <div
                                    className={`text-base sm:text-xl font-black tabular-nums transition-colors duration-200 ${
                                        priceFlash === 'up'
                                            ? 'text-[#10B981]'
                                            : priceFlash === 'down'
                                            ? 'text-[#EF4444]'
                                            : 'text-white'
                                    }`}
                                >
                                    {formatNum(hoveredCandle ? hoveredCandle.close : livePrice, dec, asset.unit)}
                                </div>
                                <div
                                    className={`text-[10px] font-bold tabular-nums inline-flex items-center gap-0.5 ${
                                        asset.changePct >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                                    }`}
                                >
                                    {asset.changePct >= 0 ? (
                                        <TrendingUp className="w-3 h-3" />
                                    ) : (
                                        <TrendingDown className="w-3 h-3" />
                                    )}
                                    <span>
                                        {asset.changePct >= 0 ? '+' : ''}
                                        {asset.changePct.toFixed(2)}%
                                    </span>
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={onClose}
                                aria-label="Chiudi modale ordine"
                                className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-rose-500/20 border border-white/10 text-slate-300 hover:text-rose-400 flex items-center justify-center transition cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    {/* Timeframe & Chart Type Row */}
                    <div className="flex items-center justify-between gap-2 flex-wrap font-mono">
                        <div className="flex items-center gap-1">
                            {TIMEFRAMES.map((tf) => (
                                <button
                                    key={tf}
                                    type="button"
                                    onClick={() => setTimeframe(tf)}
                                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition cursor-pointer ${
                                        timeframe === tf
                                            ? 'bg-[#10B981] text-[#050A08] shadow-sm shadow-[#10B981]/30'
                                            : 'bg-white/[0.04] text-slate-400 hover:text-white hover:bg-white/[0.08]'
                                    }`}
                                >
                                    {tf}
                                </button>
                            ))}
                        </div>

                        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.04] border border-white/10">
                            <button
                                type="button"
                                onClick={() => setChartMode('CANDLE')}
                                className={`px-2.5 py-1 rounded-md text-[10px] font-bold inline-flex items-center gap-1 transition cursor-pointer ${
                                    chartMode === 'CANDLE'
                                        ? 'bg-white/15 text-white'
                                        : 'text-slate-400 hover:text-white'
                                }`}
                            >
                                <CandlestickChart className="w-3 h-3" />
                                <span>Candele</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setChartMode('LINE')}
                                className={`px-2.5 py-1 rounded-md text-[10px] font-bold inline-flex items-center gap-1 transition cursor-pointer ${
                                    chartMode === 'LINE'
                                        ? 'bg-white/15 text-white'
                                        : 'text-slate-400 hover:text-white'
                                }`}
                            >
                                <Activity className="w-3 h-3" />
                                <span>Linea</span>
                            </button>
                        </div>
                    </div>
                </div>

                {/* Scrollable Body (Chart + Directional Buttons + Expandable Inline Form) */}
                <div className="flex-1 overflow-y-auto">
                    {/* 2. INTERACTIVE FULL-WIDTH LIVE 1s CHART (h-[280px]) */}
                    <div
                        ref={chartBoxRef}
                        onPointerMove={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const relX = Math.max(padLeft, Math.min(padLeft + plotW, e.clientX - rect.left));
                            const idx = Math.min(
                                candles.length - 1,
                                Math.max(0, Math.floor(((relX - padLeft) / plotW) * candles.length))
                            );
                            setHoverIdx(idx);
                        }}
                        onPointerLeave={() => setHoverIdx(null)}
                        className="relative w-full h-[280px] min-w-0 bg-[#050810] select-none touch-none cursor-crosshair overflow-hidden border-b border-white/10"
                    >
                        <svg
                            width={boxSize.width}
                            height={boxSize.height}
                            viewBox={`0 0 ${boxSize.width} ${boxSize.height}`}
                            className="block w-full h-full"
                        >
                            <defs>
                                <linearGradient id="inlineAtlasAreaGrad" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor={liveColor} stopOpacity="0.28" />
                                    <stop offset="100%" stopColor={liveColor} stopOpacity="0" />
                                </linearGradient>
                            </defs>

                            {/* Horizontal Grid + Right Price Y-Axis */}
                            {yTicks.map((t, idx) => (
                                <g key={`iy-${idx}`}>
                                    <line
                                        x1={padLeft}
                                        y1={t.y}
                                        x2={padLeft + plotW}
                                        y2={t.y}
                                        stroke="rgba(255,255,255,0.05)"
                                        strokeWidth="1"
                                    />
                                    <text
                                        x={padLeft + plotW + 6}
                                        y={t.y + 3}
                                        fill="#94A3B8"
                                        fontSize="10"
                                        fontFamily="JetBrains Mono, ui-monospace, monospace"
                                    >
                                        {t.val.toFixed(dec)}
                                    </text>
                                </g>
                            ))}

                            {/* Bottom X-Axis Timestamps */}
                            {xTicks.map((t, idx) => (
                                <text
                                    key={`ix-${idx}`}
                                    x={t.x}
                                    y={boxSize.height - 8}
                                    textAnchor={idx === 0 ? 'start' : idx === xTicks.length - 1 ? 'end' : 'middle'}
                                    fill="#64748B"
                                    fontSize="10"
                                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                                >
                                    {t.label}
                                </text>
                            ))}

                            <line
                                x1={padLeft + plotW}
                                y1={padTop}
                                x2={padLeft + plotW}
                                y2={padTop + plotH}
                                stroke="rgba(255,255,255,0.08)"
                            />

                            {chartMode === 'CANDLE' ? (
                                candles.map((c, idx) => {
                                    const x = xCoords[idx] ?? padLeft;
                                    const isBull = c.close >= c.open;
                                    const col = isBull ? '#10B981' : '#EF4444';
                                    const yHigh = priceToY(c.high);
                                    const yLow = priceToY(c.low);
                                    const yOpen = priceToY(c.open);
                                    const yClose = priceToY(c.close);
                                    const bodyTop = Math.min(yOpen, yClose);
                                    const bodyH = Math.max(1.8, Math.abs(yClose - yOpen));
                                    return (
                                        <g key={idx}>
                                            <line
                                                x1={x}
                                                y1={yHigh}
                                                x2={x}
                                                y2={yLow}
                                                stroke={col}
                                                strokeWidth="1.2"
                                            />
                                            <rect
                                                x={x - candleWidth / 2}
                                                y={bodyTop}
                                                width={candleWidth}
                                                height={bodyH}
                                                rx={1}
                                                fill={col}
                                            />
                                        </g>
                                    );
                                })
                            ) : (
                                <>
                                    {areaPath && <path d={areaPath} fill="url(#inlineAtlasAreaGrad)" />}
                                    {linePath && (
                                        <path
                                            d={linePath}
                                            fill="none"
                                            stroke={liveColor}
                                            strokeWidth="2.2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                        />
                                    )}
                                </>
                            )}

                            {/* Live Current Price Line + Highlighted Right-Axis Pill */}
                            <line
                                x1={padLeft}
                                y1={liveY}
                                x2={padLeft + plotW}
                                y2={liveY}
                                stroke={liveColor}
                                strokeDasharray="3 3"
                                strokeWidth="1.1"
                                opacity="0.85"
                            />
                            <rect
                                x={padLeft + plotW + 2}
                                y={Math.max(4, Math.min(padTop + plotH - 16, liveY - 9))}
                                width={padRight - 4}
                                height={18}
                                rx={4}
                                fill={liveColor}
                            />
                            <text
                                x={padLeft + plotW + 6}
                                y={Math.max(16, Math.min(padTop + plotH - 4, liveY + 3))}
                                fill="#050A08"
                                fontSize="9.5"
                                fontWeight="800"
                                fontFamily="JetBrains Mono, ui-monospace, monospace"
                            >
                                {livePrice.toFixed(dec)}
                            </text>

                            {/* Interactive Hover Crosshair */}
                            {hoveredCandle && hoverIdx !== null && (
                                <line
                                    x1={xCoords[hoverIdx]}
                                    y1={padTop}
                                    x2={xCoords[hoverIdx]}
                                    y2={padTop + plotH}
                                    stroke="rgba(148,163,184,0.65)"
                                    strokeDasharray="3 3"
                                />
                            )}
                        </svg>

                        {/* OHLC Crosshair HUD */}
                        {hoveredCandle && (
                            <div className="pointer-events-none absolute top-2 left-3 px-2.5 py-1 rounded-lg bg-[#0B101B]/95 border border-white/15 text-[10px] font-mono text-slate-300 flex items-center gap-2.5 shadow-lg">
                                <span>O <strong className="text-white">{hoveredCandle.open.toFixed(dec)}</strong></span>
                                <span>H <strong className="text-[#10B981]">{hoveredCandle.high.toFixed(dec)}</strong></span>
                                <span>L <strong className="text-[#EF4444]">{hoveredCandle.low.toFixed(dec)}</strong></span>
                                <span>C <strong className="text-white">{hoveredCandle.close.toFixed(dec)}</strong></span>
                            </div>
                        )}
                    </div>

                    {/* 3. TWO BIG DIRECTIONAL BUTTONS: LONG (Buy) & SHORT (Sell) */}
                    <div className="p-4 sm:p-5 space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                            <button
                                type="button"
                                onClick={() => handleSelectSide('LONG')}
                                className={`h-12 rounded-2xl font-mono text-xs sm:text-sm font-black uppercase tracking-wider flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98] border ${
                                    selectedSide === 'LONG'
                                        ? 'bg-[#10B981] text-[#050A08] border-[#10B981] shadow-[0_0_24px_rgba(16,185,129,0.35)]'
                                        : 'bg-[#10B981]/15 hover:bg-[#10B981]/25 text-[#10B981] border-[#10B981]/40'
                                }`}
                            >
                                <ArrowUpRight className="w-4 h-4" />
                                <span>LONG (Buy)</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => handleSelectSide('SHORT')}
                                className={`h-12 rounded-2xl font-mono text-xs sm:text-sm font-black uppercase tracking-wider flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98] border ${
                                    selectedSide === 'SHORT'
                                        ? 'bg-[#EF4444] text-white border-[#EF4444] shadow-[0_0_24px_rgba(239,68,68,0.35)]'
                                        : 'bg-[#EF4444]/15 hover:bg-[#EF4444]/25 text-[#EF4444] border-[#EF4444]/40'
                                }`}
                            >
                                <ArrowDownRight className="w-4 h-4" />
                                <span>SHORT (Sell)</span>
                            </button>
                        </div>

                        {/* 4. EXPANDABLE INLINE ORDER FORM ON CLICKING LONG OR SHORT */}
                        <AnimatePresence>
                            {selectedSide && (
                                <motion.form
                                    key={selectedSide}
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -6 }}
                                    transition={{ duration: 0.2 }}
                                    onSubmit={handleAddTrade}
                                    className="p-4 rounded-2xl bg-[#070B14]/90 border border-white/10 space-y-3.5 font-mono"
                                >
                                    <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                                        <span className="text-[11px] font-black uppercase text-white flex items-center gap-2">
                                            <span
                                                className={`px-2 py-0.5 rounded text-[10px] ${
                                                    selectedSide === 'LONG'
                                                        ? 'bg-[#10B981]/20 text-[#10B981]'
                                                        : 'bg-[#EF4444]/20 text-[#EF4444]'
                                                }`}
                                            >
                                                {selectedSide}
                                            </span>
                                            <span>Ordine Inline · {asset.symbol}</span>
                                        </span>
                                        {rrPreview?.rrLabel && (
                                            <span className="text-[10px] font-black text-cyan-300 bg-cyan-500/15 px-2 py-0.5 rounded">
                                                R:R {rrPreview.rrLabel}
                                            </span>
                                        )}
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                                        <div className="space-y-1">
                                            <label className="text-[10px] uppercase text-slate-400 font-bold block">
                                                Prezzo Entrata
                                            </label>
                                            <input
                                                type="text"
                                                inputMode="decimal"
                                                value={entryInput}
                                                onChange={(e) => setEntryInput(e.target.value)}
                                                className="w-full h-10 px-3 rounded-xl bg-[#0B101B] border border-white/10 text-white font-bold tabular-nums focus:border-[#10B981] outline-none"
                                                required
                                            />
                                        </div>

                                        <div className="space-y-1">
                                            <label className="text-[10px] uppercase text-slate-400 font-bold block">
                                                Size / Lotti
                                            </label>
                                            <input
                                                type="text"
                                                inputMode="decimal"
                                                value={qtyInput}
                                                onChange={(e) => setQtyInput(e.target.value)}
                                                placeholder="1.0"
                                                className="w-full h-10 px-3 rounded-xl bg-[#0B101B] border border-white/10 text-white font-bold tabular-nums focus:border-[#10B981] outline-none"
                                                required
                                            />
                                        </div>

                                        <div className="space-y-1">
                                            <label className="text-[10px] uppercase text-rose-400 font-bold block">
                                                Stop Loss (SL)
                                            </label>
                                            <input
                                                type="text"
                                                inputMode="decimal"
                                                value={slInput}
                                                onChange={(e) => setSlInput(e.target.value)}
                                                placeholder={
                                                    selectedSide === 'LONG'
                                                        ? (livePrice * 0.985).toFixed(dec)
                                                        : (livePrice * 1.015).toFixed(dec)
                                                }
                                                className="w-full h-10 px-3 rounded-xl bg-[#0B101B] border border-white/10 text-white font-bold tabular-nums focus:border-rose-400 outline-none"
                                            />
                                        </div>

                                        <div className="space-y-1">
                                            <label className="text-[10px] uppercase text-emerald-400 font-bold block">
                                                Take Profit (TP)
                                            </label>
                                            <input
                                                type="text"
                                                inputMode="decimal"
                                                value={tpInput}
                                                onChange={(e) => setTpInput(e.target.value)}
                                                placeholder={
                                                    selectedSide === 'LONG'
                                                        ? (livePrice * 1.03).toFixed(dec)
                                                        : (livePrice * 0.97).toFixed(dec)
                                                }
                                                className="w-full h-10 px-3 rounded-xl bg-[#0B101B] border border-white/10 text-white font-bold tabular-nums focus:border-emerald-400 outline-none"
                                            />
                                        </div>
                                    </div>

                                    {/* Leverage Selector */}
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <span className="text-[10px] uppercase text-slate-400 font-bold">
                                            Leva Operativa
                                        </span>
                                        <div className="flex items-center gap-1 flex-wrap">
                                            {LEVERAGE_PRESETS.map((lev) => (
                                                <button
                                                    key={lev}
                                                    type="button"
                                                    onClick={() => setLeverage(lev)}
                                                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition cursor-pointer ${
                                                        leverage === lev
                                                            ? 'bg-cyan-500/25 text-cyan-300 border border-cyan-400/50'
                                                            : 'bg-white/[0.04] text-slate-400 border border-white/10 hover:text-white'
                                                    }`}
                                                >
                                                    {lev}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Notes / Setup */}
                                    <div className="space-y-1">
                                        <label className="text-[10px] uppercase text-slate-400 font-bold block">
                                            Note / Setup
                                        </label>
                                        <input
                                            type="text"
                                            value={notesInput}
                                            onChange={(e) => setNotesInput(e.target.value)}
                                            placeholder="Es. Breakout su catalizzatore macro / retest supporto"
                                            className="w-full h-10 px-3 rounded-xl bg-[#0B101B] border border-white/10 text-xs text-white focus:border-cyan-400 outline-none font-sans"
                                        />
                                    </div>

                                    {/* Visual Confirmation Banner */}
                                    {confirmationBanner && (
                                        <div
                                            className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                                                confirmationBanner.startsWith('✓')
                                                    ? 'bg-[#10B981]/15 border border-[#10B981]/40 text-[#10B981]'
                                                    : 'bg-rose-500/15 border border-rose-500/40 text-rose-300'
                                            }`}
                                        >
                                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                                            <span>{confirmationBanner}</span>
                                        </div>
                                    )}

                                    <button
                                        type="submit"
                                        disabled={isSaving}
                                        className={`w-full h-12 rounded-xl font-mono text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98] ${
                                            selectedSide === 'LONG'
                                                ? 'bg-[#10B981] hover:bg-[#059669] text-[#050A08] shadow-lg shadow-[#10B981]/25'
                                                : 'bg-[#EF4444] hover:bg-[#DC2626] text-white shadow-lg shadow-[#EF4444]/25'
                                        }`}
                                    >
                                        <Zap className="w-4 h-4" />
                                        <span>{isSaving ? 'Salvataggio...' : 'Aggiungi Trade'}</span>
                                    </button>
                                </motion.form>
                            )}
                        </AnimatePresence>
                    </div>
                </div>
            </motion.div>
        </div>
    );
};

export default AtlasInlineTradeModal;
