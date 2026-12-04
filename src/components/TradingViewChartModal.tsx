// ============================================================================
// TRADYX INTERACTIVE FULL-WIDTH 1s LIVE BROKER CHART MODAL
// (src/components/TradingViewChartModal.tsx)
// 100% ResizeObserver Full-Width SVG Broker Chart (zero canvas clipping),
// 80-point Multi-Timeframe (1H, 1D, 1W, 1M, 1Y), Live 1s WebSocket + Micro-Tick,
// Mouse/Touch Crosshair & Tooltip, Price Alerts & Full-Field Order Execution
// saving Entry, Quantità, Stop Loss, Take Profit + status:'OPEN' into HISTORY.
// ============================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
    X,
    Bell,
    TrendingUp,
    TrendingDown,
    Activity,
    Zap,
    ArrowUpRight,
    ArrowDownRight
} from 'lucide-react';
import { WatchlistAsset } from '../types/market';
import { formatPrice, formatChangePercent } from '../services/marketWatchService';
import { marketWebSocketService, MarketTick } from '../services/marketWebSocketService';
import { evaluatePriceAlerts, playAlertChime } from '../services/priceAlertService';
import { PriceAlertModal } from './PriceAlertModal';
import { useTradeStore } from '../store/useTradeStore';
import { triggerHaptic } from '../services/circuitBreakerService';
import { parseTradeNumber, parseOptionalTradeNumber } from '../utils/tradeMath';

export type ModalTimeframe = '1H' | '1D' | '1W' | '1M' | '1Y';

interface TradingViewChartModalProps {
    asset: WatchlistAsset | null;
    isOpen: boolean;
    onClose: () => void;
    onNavigateToTrade?: (symbol: string) => void;
}

interface SeriesPoint {
    timestamp: number;
    price: number;
}

const MODAL_TIMEFRAMES: ModalTimeframe[] = ['1H', '1D', '1W', '1M', '1Y'];

const MODAL_TF_CONFIG: Record<
    ModalTimeframe,
    { points: number; stepMs: number; volMult: number; pctScale: number }
> = {
    '1H': { points: 80, stepMs: 45 * 1000, volMult: 0.45, pctScale: 0.25 },
    '1D': { points: 80, stepMs: 18 * 60 * 1000, volMult: 1.0, pctScale: 1.0 },
    '1W': { points: 80, stepMs: 2.1 * 60 * 60 * 1000, volMult: 2.1, pctScale: 2.2 },
    '1M': { points: 80, stepMs: 9.0 * 60 * 60 * 1000, volMult: 3.8, pctScale: 4.0 },
    '1Y': { points: 80, stepMs: 4.56 * 24 * 60 * 60 * 1000, volMult: 9.0, pctScale: 9.5 }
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

function buildModalSeries(
    symbol: string,
    basePrice: number,
    change24h: number,
    isCrypto: boolean,
    isForex: boolean,
    tf: ModalTimeframe
): SeriesPoint[] {
    const cfg = MODAL_TF_CONFIG[tf];
    const now = Date.now();
    const safePrice = Number.isFinite(basePrice) && basePrice > 0 ? basePrice : 100;
    const dec = safePrice < 5 ? 4 : 2;
    const baseVol = isCrypto ? 0.016 : isForex ? 0.0028 : 0.0095;
    const scaledVol = baseVol * cfg.volMult;
    const rand = mulberry32(hashSeed(`${symbol}-${tf}`));

    const targetPct = (Number.isFinite(change24h) ? change24h : 0.4) * cfg.pctScale;
    const startPrice = Math.max(safePrice * 0.45, safePrice / (1 + targetPct / 100));

    let walk = 0;
    const offsets: number[] = [0];
    for (let i = 1; i < cfg.points; i++) {
        const wave = Math.sin(i * 0.31 + rand() * 0.5) * scaledVol * 0.22;
        const shock = (rand() - 0.5) * scaledVol * 0.42;
        walk += wave + shock;
        offsets.push(walk);
    }
    const finalWalk = offsets[offsets.length - 1] || 0;

    return offsets.map((off, i) => {
        const t = i / (cfg.points - 1);
        const linear = startPrice + (safePrice - startPrice) * t;
        const bridge = (off - finalWalk * t) * safePrice * 0.65;
        const p = i === cfg.points - 1 ? safePrice : Math.max(safePrice * 0.3, linear + bridge);
        return {
            timestamp: now - (cfg.points - 1 - i) * cfg.stepMs,
            price: Number(p.toFixed(dec))
        };
    });
}

function formatAxisLabel(ts: number, tf: ModalTimeframe): string {
    const d = new Date(ts);
    if (tf === '1H' || tf === '1D') {
        return d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    }
    if (tf === '1W' || tf === '1M') {
        return d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short' });
    }
    return d.toLocaleDateString('it-IT', { month: 'short', year: '2-digit' });
}

function formatTooltipLabel(ts: number, tf: ModalTimeframe): string {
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
    return d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' });
}

export const TradingViewChartModal: React.FC<TradingViewChartModalProps> = ({
    asset,
    isOpen,
    onClose,
    onNavigateToTrade
}) => {
    const { addTrade } = useTradeStore();

    const [timeframe, setTimeframe] = useState<ModalTimeframe>('1D');
    const [currentPrice, setCurrentPrice] = useState<number>(asset ? asset.current_price : 0);
    const [priceFlash, setPriceFlash] = useState<'UP' | 'DOWN' | null>(null);
    const [priceChange24h, setPriceChange24h] = useState<number>(
        asset ? asset.price_change_percentage_24h : 0
    );
    const [series, setSeries] = useState<SeriesPoint[]>([]);
    const [hoverIndex, setHoverIndex] = useState<number | null>(null);

    // Alert Modal state
    const [isAlertModalOpen, setIsAlertModalOpen] = useState<boolean>(false);

    // In-Chart Trade Execution Panel State
    const [isTradePanelOpen, setIsTradePanelOpen] = useState<boolean>(false);
    const [tradeDirection, setTradeDirection] = useState<'LONG' | 'SHORT'>('LONG');
    const [entryPriceInput, setEntryPriceInput] = useState<string>('');
    const [positionSizeInput, setPositionSizeInput] = useState<string>('1.0');
    const [takeProfitInput, setTakeProfitInput] = useState<string>('');
    const [stopLossInput, setStopLossInput] = useState<string>('');
    const [tradeNotesInput, setTradeNotesInput] = useState<string>('');
    const [tradeStatusMessage, setTradeStatusMessage] = useState<string | null>(null);
    const [isSubmittingTrade, setIsSubmittingTrade] = useState<boolean>(false);

    // ResizeObserver container measurement (100% full width, mathematically zero truncation)
    const chartContainerRef = useRef<HTMLDivElement | null>(null);
    const [chartSize, setChartSize] = useState<{ width: number; height: number }>({
        width: 360,
        height: 310
    });
    const currentPriceRef = useRef<number>(asset ? asset.current_price : 0);

    const cleanSymbol = asset
        ? asset.symbol.replace('/USD', '').replace('USDT', '').toUpperCase()
        : '';

    const dec = currentPrice > 0 && currentPrice < 5 ? 4 : 2;

    // Reset state & rebuild 80-point series when asset, open state, or timeframe changes
    useEffect(() => {
        if (!asset || !isOpen) return;
        const base = asset.current_price > 0 ? asset.current_price : 100;
        const d = base < 5 ? 4 : 2;
        setCurrentPrice(base);
        currentPriceRef.current = base;
        setPriceChange24h(asset.price_change_percentage_24h || 0);
        setEntryPriceInput(base.toFixed(d));
        setTakeProfitInput('');
        setStopLossInput('');
        setTradeNotesInput('');
        setTradeStatusMessage(null);
        setHoverIndex(null);

        const isCrypto = asset.type === 'crypto';
        const isForex = asset.symbol.includes('/') && !isCrypto;
        setSeries(
            buildModalSeries(
                asset.symbol,
                base,
                asset.price_change_percentage_24h || 0,
                isCrypto,
                isForex,
                timeframe
            )
        );
    }, [asset, isOpen, timeframe]);

    // ResizeObserver measuring real pixel width & height
    useEffect(() => {
        if (!isOpen) return;
        const el = chartContainerRef.current;
        if (!el) return;

        const measure = () => {
            const rect = el.getBoundingClientRect();
            const w = Math.max(260, Math.floor(rect.width));
            const h = Math.max(280, Math.floor(rect.height));
            setChartSize((prev) =>
                prev.width === w && prev.height === h ? prev : { width: w, height: h }
            );
        };

        measure();
        const raf = requestAnimationFrame(measure);
        const ro = new ResizeObserver(measure);
        ro.observe(el);

        return () => {
            cancelAnimationFrame(raf);
            ro.disconnect();
        };
    }, [isOpen, asset?.id]);

    // Keep Entry Price synced with live price when trade panel isn't open
    useEffect(() => {
        if (!isTradePanelOpen && currentPrice > 0) {
            setEntryPriceInput(currentPrice.toFixed(dec));
        }
    }, [currentPrice, isTradePanelOpen, dec]);

    // Real-Time WebSocket + 1000ms Live Broker Tick Engine
    useEffect(() => {
        if (!isOpen || !asset) return;

        let lastWsTickAt = 0;

        const applyLivePrice = (nextPrice: number, nextChange24h?: number) => {
            if (!Number.isFinite(nextPrice) || nextPrice <= 0) return;
            const prev = currentPriceRef.current;
            if (nextPrice > prev) setPriceFlash('UP');
            else if (nextPrice < prev) setPriceFlash('DOWN');
            setTimeout(() => setPriceFlash(null), 320);

            currentPriceRef.current = nextPrice;
            setCurrentPrice(nextPrice);
            if (nextChange24h !== undefined && Number.isFinite(nextChange24h)) {
                setPriceChange24h(nextChange24h);
            }

            setSeries((old) => {
                if (old.length < 2) return old;
                const copy = old.slice();
                copy[copy.length - 1] = {
                    timestamp: Date.now(),
                    price: nextPrice
                };
                return copy;
            });

            evaluatePriceAlerts(cleanSymbol, nextPrice);
        };

        marketWebSocketService.start();
        const unsubscribe = marketWebSocketService.subscribe((tick: MarketTick) => {
            if (tick.symbol !== cleanSymbol) return;
            lastWsTickAt = Date.now();
            applyLivePrice(tick.price, tick.change24h);
        });

        const microVol =
            asset.type === 'crypto'
                ? 0.00075
                : asset.symbol.includes('/')
                ? 0.00018
                : 0.00045;
        const decimals = asset.current_price < 5 ? 4 : 2;

        const timer = setInterval(() => {
            if (Date.now() - lastWsTickAt < 2500) return;
            const base = currentPriceRef.current || asset.current_price || 100;
            const delta = (Math.random() - 0.495) * base * microVol;
            const nextPrice = Number(Math.max(0.0001, base + delta).toFixed(decimals));
            applyLivePrice(nextPrice);
        }, 1000);

        return () => {
            unsubscribe();
            clearInterval(timer);
        };
    }, [isOpen, asset, cleanSymbol]);

    // SVG Geometry (Full-Width, Right Price Y-Axis, Bottom Date/Time X-Axis)
    const padTop = 18;
    const padBottom = 28;
    const padLeft = 10;
    const padRight = chartSize.width < 420 ? 64 : 74;
    const plotW = Math.max(80, chartSize.width - padLeft - padRight);
    const plotH = Math.max(120, chartSize.height - padTop - padBottom);

    const firstPrice = series[0]?.price || currentPrice || 1;
    const lastPrice = series[series.length - 1]?.price || currentPrice || 1;
    const isPeriodPositive = lastPrice >= firstPrice;
    const strokeColor = isPeriodPositive ? '#10B981' : '#EF4444';

    const { minPrice, maxPrice, priceRange, linePath, areaPath, coords } = useMemo(() => {
        if (series.length < 2) {
            return {
                minPrice: 0,
                maxPrice: 1,
                priceRange: 1,
                linePath: '',
                areaPath: '',
                coords: [] as Array<{ x: number; y: number; point: SeriesPoint }>
            };
        }
        let loRaw = Infinity;
        let hiRaw = -Infinity;
        for (const pt of series) {
            if (pt.price < loRaw) loRaw = pt.price;
            if (pt.price > hiRaw) hiRaw = pt.price;
        }
        const rawSpan = hiRaw - loRaw || Math.max(0.0001, hiRaw * 0.004);
        const lo = loRaw - rawSpan * 0.12;
        const hi = hiRaw + rawSpan * 0.12;
        const span = hi - lo || 1;

        const mapped = series.map((pt, i) => ({
            x: padLeft + (i / (series.length - 1)) * plotW,
            y: padTop + (1 - (pt.price - lo) / span) * plotH,
            point: pt
        }));

        const dLine = mapped
            .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
            .join(' ');
        const bottomY = (padTop + plotH).toFixed(1);
        const dArea = `${dLine} L${mapped[mapped.length - 1].x.toFixed(1)},${bottomY} L${mapped[0].x.toFixed(1)},${bottomY} Z`;

        return { minPrice: lo, maxPrice: hi, priceRange: span, linePath: dLine, areaPath: dArea, coords: mapped };
    }, [series, plotW, plotH, padLeft, padTop]);

    const yTicks = useMemo(() => {
        const count = 5;
        return Array.from({ length: count }, (_, idx) => {
            const frac = idx / (count - 1);
            return {
                value: maxPrice - frac * priceRange,
                y: padTop + frac * plotH
            };
        });
    }, [maxPrice, priceRange, padTop, plotH]);

    const xTicks = useMemo(() => {
        if (coords.length < 2) return [];
        const count = chartSize.width < 420 ? 4 : 5;
        return Array.from({ length: count }, (_, idx) => {
            const dataIdx = Math.round((idx / (count - 1)) * (coords.length - 1));
            const c = coords[dataIdx];
            return { x: c.x, label: formatAxisLabel(c.point.timestamp, timeframe) };
        });
    }, [coords, chartSize.width, timeframe]);

    const lastCoord = coords[coords.length - 1];
    const hoveredCoord = hoverIndex !== null && coords[hoverIndex] ? coords[hoverIndex] : null;

    const handlePointerInteraction = (clientX: number) => {
        const el = chartContainerRef.current;
        if (!el || coords.length < 2) return;
        const rect = el.getBoundingClientRect();
        const clampedX = Math.max(padLeft, Math.min(padLeft + plotW, clientX - rect.left));
        const ratio = (clampedX - padLeft) / plotW;
        const idx = Math.round(ratio * (coords.length - 1));
        setHoverIndex(Math.max(0, Math.min(coords.length - 1, idx)));
    };

    /**
     * In-Chart Trade Execution Handler — saves complete fields + status:'OPEN'
     */
    const handleExecuteTrade = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!asset) return;

        const parsedEntry = parseOptionalTradeNumber(entryPriceInput);
        if (parsedEntry === undefined || parsedEntry <= 0) {
            setTradeStatusMessage('Inserisci un prezzo di ingresso valido');
            return;
        }

        const parsedSize = Math.max(0.000001, parseTradeNumber(positionSizeInput, 1.0));
        const parsedTP = parseOptionalTradeNumber(takeProfitInput);
        const parsedSL = parseOptionalTradeNumber(stopLossInput);

        setIsSubmittingTrade(true);
        triggerHaptic('click');

        try {
            const rawSym = asset.symbol.trim().toUpperCase();
            const formattedPair =
                rawSym.includes('/') || asset.type !== 'crypto' ? rawSym : `${rawSym}/USD`;

            let calculatedRR: string | undefined;
            if (parsedTP !== undefined && parsedSL !== undefined && parsedSL !== parsedEntry) {
                const reward = Math.abs(parsedTP - parsedEntry);
                const risk = Math.abs(parsedEntry - parsedSL);
                if (risk > 0 && reward > 0) {
                    calculatedRR = `1:${(reward / risk).toFixed(1)}`;
                }
            }

            await addTrade({
                user_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
                asset_pair: formattedPair,
                symbol: formattedPair,
                asset: formattedPair,
                direction: tradeDirection,
                type: tradeDirection,
                status: 'OPEN',
                source: 'ATLAS',
                entry_price: parsedEntry,
                entryPrice: parsedEntry,
                entry: parsedEntry,
                position_size: parsedSize,
                quantity: parsedSize,
                size: parsedSize,
                lots: parsedSize,
                stop_loss: parsedSL,
                stopLoss: parsedSL,
                sl: parsedSL,
                take_profit: parsedTP,
                takeProfit: parsedTP,
                tp: parsedTP,
                notes:
                    tradeNotesInput.trim() ||
                    `Posizione ${tradeDirection} aperta da ATLAS Live Terminal su ${formattedPair}`,
                strategy: 'ATLAS Live Execution',
                emotional_state: 'Disciplined',
                psychology: 'CONFIDENCE',
                roi: 0,
                pnl: 0,
                risk_reward: calculatedRR,
                openedAt: new Date().toISOString()
            });

            triggerHaptic('success');
            playAlertChime();
            setTradeStatusMessage(
                `✓ Posizione ${tradeDirection} su ${formattedPair} aperta (Entrata ${parsedEntry}, Qty ${parsedSize}) e salvata in HISTORY!`
            );

            setTimeout(() => {
                setIsTradePanelOpen(false);
                setTradeStatusMessage(null);
            }, 2200);
        } catch {
            setTradeStatusMessage("Errore nel salvataggio dell'operazione");
        } finally {
            setIsSubmittingTrade(false);
        }
    };

    if (!isOpen || !asset) return null;

    const isPositiveChange = priceChange24h >= 0;

    return (
        <div
            className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-md flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 animate-in fade-in duration-200"
            onClick={onClose}
        >
            <div
                className="w-full max-w-4xl bg-[#08090C] rounded-t-3xl sm:rounded-3xl border border-white/[0.12] flex flex-col overflow-hidden max-h-[96dvh] shadow-[0_0_50px_rgba(0,0,0,0.9)] animate-in slide-in-from-bottom duration-300 font-sans"
                onClick={(e) => e.stopPropagation()}
            >
                {/* 1. TOP HEADER: ASSET IDENTITY, LIVE TICK, ALERTS & CLOSE */}
                <div className="w-full px-4 py-3 bg-[#0E121B] border-b border-white/[0.08] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[#161B28] border border-white/10 flex items-center justify-center overflow-hidden shrink-0 shadow-md">
                            {asset.image ? (
                                <img
                                    src={asset.image}
                                    alt={asset.symbol}
                                    className="w-full h-full object-cover"
                                />
                            ) : (
                                <span className="font-mono font-black text-xs text-[#10B981]">
                                    {cleanSymbol.slice(0, 3)}
                                </span>
                            )}
                        </div>

                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <h2 className="text-sm sm:text-base font-black text-white font-mono tracking-tight truncate">
                                    {asset.symbol}
                                </h2>
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-[9px] font-mono font-black text-[#10B981] border border-emerald-500/30">
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
                                    LIVE 1s
                                </span>
                            </div>
                            <p className="text-[10px] text-[#9CA3AF] font-mono truncate max-w-[180px] sm:max-w-xs">
                                {asset.name}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                        <div className="text-right font-mono">
                            <div
                                className={`text-sm sm:text-lg font-black tabular-nums transition-colors duration-200 ${
                                    priceFlash === 'UP'
                                        ? 'text-[#10B981]'
                                        : priceFlash === 'DOWN'
                                        ? 'text-[#EF4444]'
                                        : 'text-white'
                                }`}
                            >
                                {formatPrice(hoveredCoord ? hoveredCoord.point.price : currentPrice)}
                            </div>
                            <div
                                className={`text-[10px] font-bold tabular-nums flex items-center justify-end gap-0.5 ${
                                    isPositiveChange ? 'text-[#10B981]' : 'text-[#EF4444]'
                                }`}
                            >
                                {isPositiveChange ? (
                                    <TrendingUp className="w-3 h-3" />
                                ) : (
                                    <TrendingDown className="w-3 h-3" />
                                )}
                                <span>{formatChangePercent(priceChange24h)}</span>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => {
                                triggerHaptic('click');
                                setIsAlertModalOpen(true);
                            }}
                            className="w-9 h-9 rounded-xl bg-white/[0.05] hover:bg-[#10B981]/20 border border-white/[0.1] hover:border-[#10B981]/40 text-slate-300 hover:text-[#10B981] flex items-center justify-center transition cursor-pointer active:scale-95"
                            title="Imposta Alert di Prezzo"
                        >
                            <Bell className="w-4 h-4" />
                        </button>

                        <button
                            type="button"
                            onClick={onClose}
                            className="w-9 h-9 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.1] text-slate-300 hover:text-rose-400 flex items-center justify-center transition cursor-pointer active:scale-95"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {/* 2. TIMEFRAMES & LIVE TICK STATUS BAR */}
                <div className="px-4 py-2 bg-[#0B0E14] border-b border-white/[0.06] flex items-center justify-between gap-2 font-mono">
                    <div className="flex items-center gap-1">
                        {MODAL_TIMEFRAMES.map((tf) => (
                            <button
                                key={tf}
                                type="button"
                                onClick={() => {
                                    triggerHaptic('click');
                                    setTimeframe(tf);
                                }}
                                className={`px-2.5 py-1 rounded-lg font-black text-[11px] transition-all cursor-pointer ${
                                    timeframe === tf
                                        ? 'bg-[#10B981] text-[#050A08] shadow-md shadow-[#10B981]/20'
                                        : 'bg-white/[0.04] text-[#9CA3AF] hover:text-white hover:bg-white/[0.08]'
                                }`}
                            >
                                {tf}
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-2 text-[10px] text-[#9CA3AF]">
                        <span className="text-[#10B981] flex items-center gap-1 font-bold">
                            <Activity className="w-3 h-3 animate-pulse" />
                            <span>LIVE BROKER STREAM</span>
                        </span>
                    </div>
                </div>

                {/* 3. FULL-WIDTH RESIZEOBSERVER 1s INTERACTIVE BROKER CANVAS */}
                <div
                    ref={chartContainerRef}
                    onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture?.(e.pointerId);
                        handlePointerInteraction(e.clientX);
                    }}
                    onPointerMove={(e) => handlePointerInteraction(e.clientX)}
                    onPointerLeave={() => setHoverIndex(null)}
                    onPointerCancel={() => setHoverIndex(null)}
                    className="relative w-full h-[300px] sm:h-[360px] min-w-0 bg-[#08090C] select-none touch-none cursor-crosshair overflow-hidden"
                >
                    <svg
                        width={chartSize.width}
                        height={chartSize.height}
                        viewBox={`0 0 ${chartSize.width} ${chartSize.height}`}
                        className="block w-full h-full"
                    >
                        <defs>
                            <linearGradient id="modalBrokerGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={strokeColor} stopOpacity="0.32" />
                                <stop offset="85%" stopColor={strokeColor} stopOpacity="0.04" />
                                <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
                            </linearGradient>
                        </defs>

                        {/* Horizontal Grid + Right Y-Axis */}
                        {yTicks.map((tick, i) => (
                            <g key={`my-${i}`}>
                                <line
                                    x1={padLeft}
                                    y1={tick.y}
                                    x2={padLeft + plotW}
                                    y2={tick.y}
                                    stroke="rgba(255,255,255,0.05)"
                                    strokeWidth="1"
                                />
                                <text
                                    x={padLeft + plotW + 6}
                                    y={tick.y + 3}
                                    fill="#94A3B8"
                                    fontSize="10"
                                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                                >
                                    {tick.value.toFixed(dec)}
                                </text>
                            </g>
                        ))}

                        {/* Vertical Grid + Bottom X-Axis */}
                        {xTicks.map((tick, i) => (
                            <g key={`mx-${i}`}>
                                <line
                                    x1={tick.x}
                                    y1={padTop}
                                    x2={tick.x}
                                    y2={padTop + plotH}
                                    stroke="rgba(255,255,255,0.04)"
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
                                    fill="#64748B"
                                    fontSize="10"
                                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                                >
                                    {tick.label}
                                </text>
                            </g>
                        ))}

                        <line
                            x1={padLeft + plotW}
                            y1={padTop}
                            x2={padLeft + plotW}
                            y2={padTop + plotH}
                            stroke="rgba(255,255,255,0.08)"
                            strokeWidth="1"
                        />

                        {areaPath && <path d={areaPath} fill="url(#modalBrokerGrad)" />}
                        {linePath && (
                            <path
                                d={linePath}
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth="2.2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        )}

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
                                    opacity="0.75"
                                />
                                <circle cx={lastCoord.x} cy={lastCoord.y} r="6" fill={strokeColor} opacity="0.25" />
                                <circle
                                    cx={lastCoord.x}
                                    cy={lastCoord.y}
                                    r="3.2"
                                    fill={strokeColor}
                                    stroke="#08090C"
                                    strokeWidth="1.2"
                                />
                                <rect
                                    x={padLeft + plotW + 2}
                                    y={Math.max(4, Math.min(padTop + plotH - 16, lastCoord.y - 9))}
                                    width={padRight - 4}
                                    height={18}
                                    rx={4}
                                    fill={strokeColor}
                                />
                                <text
                                    x={padLeft + plotW + 6}
                                    y={Math.max(16, Math.min(padTop + plotH - 4, lastCoord.y + 3))}
                                    fill="#050A08"
                                    fontSize="9.5"
                                    fontWeight="800"
                                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                                >
                                    {lastPrice.toFixed(dec)}
                                </text>
                            </g>
                        )}

                        {hoveredCoord && (
                            <g>
                                <line
                                    x1={hoveredCoord.x}
                                    y1={padTop}
                                    x2={hoveredCoord.x}
                                    y2={padTop + plotH}
                                    stroke="rgba(148,163,184,0.7)"
                                    strokeWidth="1"
                                    strokeDasharray="3 3"
                                />
                                <line
                                    x1={padLeft}
                                    y1={hoveredCoord.y}
                                    x2={padLeft + plotW}
                                    y2={hoveredCoord.y}
                                    stroke="rgba(148,163,184,0.7)"
                                    strokeWidth="1"
                                    strokeDasharray="3 3"
                                />
                                <circle
                                    cx={hoveredCoord.x}
                                    cy={hoveredCoord.y}
                                    r="4.5"
                                    fill="#38BDF8"
                                    stroke="#08090C"
                                    strokeWidth="2"
                                />
                            </g>
                        )}
                    </svg>

                    {hoveredCoord && (
                        <div
                            className="pointer-events-none absolute top-2.5 z-20 px-2.5 py-1.5 rounded-xl bg-[#0D111A]/95 border border-white/15 shadow-xl font-mono text-[10px] backdrop-blur-md"
                            style={{
                                left: Math.max(8, Math.min(chartSize.width - 175, hoveredCoord.x - 80))
                            }}
                        >
                            <div className="text-white font-black tabular-nums">
                                {formatPrice(hoveredCoord.point.price)}
                            </div>
                            <div className="text-slate-400 text-[9px] tabular-nums">
                                {formatTooltipLabel(hoveredCoord.point.timestamp, timeframe)}
                            </div>
                        </div>
                    )}
                </div>

                {/* 4. IN-CHART OPERATIONAL MODULE: BUY / SELL BUTTONS & FULL-FIELD RAPID TRADE FORM */}
                <div className="p-3.5 bg-[#0E121B] border-t border-white/[0.08] space-y-3 overflow-y-auto">
                    <div className="grid grid-cols-2 gap-2.5">
                        <button
                            type="button"
                            onClick={() => {
                                triggerHaptic('click');
                                setTradeDirection('LONG');
                                setEntryPriceInput(currentPrice.toFixed(dec));
                                setIsTradePanelOpen(true);
                                setTradeStatusMessage(null);
                            }}
                            className="h-11 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#050A08] font-mono text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition active:scale-[0.98] shadow-lg shadow-[#10B981]/20 cursor-pointer"
                        >
                            <ArrowUpRight className="w-4 h-4" />
                            <span>COMPRA / LONG</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                triggerHaptic('click');
                                setTradeDirection('SHORT');
                                setEntryPriceInput(currentPrice.toFixed(dec));
                                setIsTradePanelOpen(true);
                                setTradeStatusMessage(null);
                            }}
                            className="h-11 rounded-xl bg-[#EF4444] hover:bg-[#DC2626] text-white font-mono text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition active:scale-[0.98] shadow-lg shadow-[#EF4444]/20 cursor-pointer"
                        >
                            <ArrowDownRight className="w-4 h-4" />
                            <span>VENDI / SHORT</span>
                        </button>
                    </div>

                    {isTradePanelOpen && (
                        <form
                            onSubmit={handleExecuteTrade}
                            className="p-3.5 rounded-2xl bg-[#141925] border border-white/[0.1] space-y-3 animate-in slide-in-from-bottom-2 duration-200"
                        >
                            <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                                <div className="flex items-center gap-2">
                                    <span
                                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-black ${
                                            tradeDirection === 'LONG'
                                                ? 'bg-[#10B981]/20 text-[#10B981] border border-[#10B981]/30'
                                                : 'bg-[#EF4444]/20 text-[#EF4444] border border-[#EF4444]/30'
                                        }`}
                                    >
                                        {tradeDirection}
                                    </span>
                                    <span className="text-xs font-mono font-bold text-white">
                                        Ordine Rapido: {asset.symbol}
                                    </span>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => setIsTradePanelOpen(false)}
                                    className="text-slate-400 hover:text-white p-1 cursor-pointer"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                                <div className="space-y-1">
                                    <label className="text-[10px] text-[#9CA3AF] block uppercase font-bold">
                                        Prezzo Entrata
                                    </label>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={entryPriceInput}
                                        onChange={(e) => setEntryPriceInput(e.target.value)}
                                        className="w-full bg-[#08090C] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-white font-mono focus:border-[#10B981] outline-none tabular-nums"
                                        required
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[10px] text-[#9CA3AF] block uppercase font-bold">
                                        Quantità / Size
                                    </label>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={positionSizeInput}
                                        onChange={(e) => setPositionSizeInput(e.target.value)}
                                        placeholder="1.0"
                                        className="w-full bg-[#08090C] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-white font-mono focus:border-[#10B981] outline-none tabular-nums"
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[10px] text-rose-400 block uppercase font-bold">
                                        Stop Loss (SL)
                                    </label>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={stopLossInput}
                                        onChange={(e) => setStopLossInput(e.target.value)}
                                        placeholder={
                                            tradeDirection === 'LONG'
                                                ? (currentPrice * 0.985).toFixed(dec)
                                                : (currentPrice * 1.015).toFixed(dec)
                                        }
                                        className="w-full bg-[#08090C] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-white font-mono focus:border-rose-400 outline-none tabular-nums"
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[10px] text-emerald-400 block uppercase font-bold">
                                        Take Profit (TP)
                                    </label>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={takeProfitInput}
                                        onChange={(e) => setTakeProfitInput(e.target.value)}
                                        placeholder={
                                            tradeDirection === 'LONG'
                                                ? (currentPrice * 1.03).toFixed(dec)
                                                : (currentPrice * 0.97).toFixed(dec)
                                        }
                                        className="w-full bg-[#08090C] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-white font-mono focus:border-emerald-400 outline-none tabular-nums"
                                    />
                                </div>
                            </div>

                            <div className="space-y-1">
                                <label className="text-[10px] text-[#9CA3AF] block uppercase font-bold">
                                    Note Operative / Setup
                                </label>
                                <input
                                    type="text"
                                    value={tradeNotesInput}
                                    onChange={(e) => setTradeNotesInput(e.target.value)}
                                    placeholder="Es. Ingresso su retest supporto 1H con volume elevato"
                                    className="w-full bg-[#08090C] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-white font-mono focus:border-cyan-400 outline-none"
                                />
                            </div>

                            {tradeStatusMessage && (
                                <div
                                    className={`p-2.5 rounded-xl font-mono text-xs font-bold text-center animate-in fade-in ${
                                        tradeStatusMessage.startsWith('✓')
                                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                            : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                    }`}
                                >
                                    {tradeStatusMessage}
                                </div>
                            )}

                            <div className="flex items-center gap-2 pt-1">
                                <button
                                    type="submit"
                                    disabled={isSubmittingTrade}
                                    className={`flex-1 h-11 rounded-xl font-mono text-xs font-black uppercase tracking-wider transition flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] ${
                                        tradeDirection === 'LONG'
                                            ? 'bg-[#10B981] hover:bg-[#059669] text-[#050A08] shadow-lg shadow-[#10B981]/20'
                                            : 'bg-[#EF4444] hover:bg-[#DC2626] text-white shadow-lg shadow-[#EF4444]/20'
                                    }`}
                                >
                                    <Zap className="w-3.5 h-3.5" />
                                    <span>
                                        {isSubmittingTrade
                                            ? 'Registrazione...'
                                            : `Conferma ${tradeDirection} in History`}
                                    </span>
                                </button>

                                {onNavigateToTrade && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onNavigateToTrade(asset.symbol);
                                            onClose();
                                        }}
                                        className="px-3.5 h-11 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-300 font-mono text-[10px] font-bold uppercase cursor-pointer transition"
                                    >
                                        Form Completo
                                    </button>
                                )}
                            </div>
                        </form>
                    )}
                </div>
            </div>

            <PriceAlertModal
                isOpen={isAlertModalOpen}
                onClose={() => setIsAlertModalOpen(false)}
                symbol={cleanSymbol}
                currentPrice={currentPrice}
            />
        </div>
    );
};

export default TradingViewChartModal;
