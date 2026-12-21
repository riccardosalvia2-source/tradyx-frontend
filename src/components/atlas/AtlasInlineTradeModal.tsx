// ============================================================================
// TRADYX ATLAS — INLINE OPERATIONAL TRADE MODAL (100% REAL LIGHTWEIGHT-CHARTS)
// (src/components/atlas/AtlasInlineTradeModal.tsx)
// Opens directly inside ATLAS over a blurred backdrop when clicking TRADE:
// 1. Top bar: Ticker, asset name, real live/last-close price, honest badge
//    (LIVE • BINANCE / CHIUSO • Ultima seduta / CACHE / ERRORE FEED),
//    full timeframes (1m..ALL), Candele/Linea, Close
// 2. Always-mounted interactive TradingView `lightweight-charts` v5 canvas
//    (h-[290px], zoom, pan, crosshair OHLCV, lazy-loading history on pan left,
//    ZERO blocking overlays, ZERO fake candles, ZERO synthetic random jitter!)
// 3. Big side-by-side LONG (Buy) & SHORT (Sell) directional buttons
// 4. Expandable inline order section persisting directly into HISTORY
// ============================================================================

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    createChart,
    CandlestickSeries,
    AreaSeries,
    HistogramSeries,
    ColorType,
    CrosshairMode,
    LineStyle,
    type IChartApi,
    type ISeriesApi,
    type UTCTimestamp,
    type LogicalRange
} from 'lightweight-charts';
import {
    X,
    TrendingUp,
    TrendingDown,
    CandlestickChart,
    Activity,
    CheckCircle2,
    ArrowUpRight,
    ArrowDownRight,
    Zap,
    ZoomIn,
    ZoomOut,
    RefreshCw,
    Database
} from 'lucide-react';
import { AtlasLiveAsset } from '../../types/atlas';
import { useTradeStore } from '../../store/useTradeStore';
import { marketWebSocketService, MarketTick } from '../../services/marketWebSocketService';
import {
    ChartCandle,
    ChartDataSource,
    ChartTimeframe,
    CHART_INTERVAL_SECONDS,
    fetchCandlesHistory,
    isChartIntraday,
    mergeAndSortCandles
} from '../../services/candleService';
import { getMarketStatusInfo } from '../../lib/api-clients/marketHours';
import { parseTradeNumber, parseOptionalTradeNumber } from '../../utils/tradeMath';
import { triggerHaptic } from '../../services/circuitBreakerService';

export type InlineTimeframe = ChartTimeframe;
export type InlineChartMode = 'CANDLE' | 'LINE';

interface AtlasInlineTradeModalProps {
    asset: AtlasLiveAsset | null;
    countryLabel?: string;
    onClose: () => void;
}

const TIMEFRAMES: InlineTimeframe[] = [
    '1m',
    '5m',
    '15m',
    '30m',
    '1h',
    '4h',
    '1D',
    '1W',
    '1M',
    'ALL'
];
const LEVERAGE_PRESETS = ['1x', '2x', '5x', '10x', '20x', '50x'];

function formatNum(val: number, dec: number, unit?: string): string {
    if (!Number.isFinite(val) || val <= 0) return '—';
    const str = val.toLocaleString('en-US', {
        minimumFractionDigits: dec,
        maximumFractionDigits: dec
    });
    if (unit === '%') return `${str}%`;
    if (unit === '$' || unit === '€' || unit === '£' || unit === '¥') return `${unit}${str}`;
    return str;
}

function getSourceBadge(
    source: ChartDataSource | null,
    marketStatus: 'open' | 'closed',
    isLoading: boolean,
    hasCandles: boolean
): { label: string; dot: string; pill: string; pulse: boolean } {
    if (isLoading && !hasCandles) {
        return {
            label: 'SYNC FEED...',
            dot: 'bg-[#F59E0B]',
            pill: 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#FACC15]',
            pulse: true
        };
    }
    if (source === 'error' || (!isLoading && !hasCandles)) {
        return {
            label: 'ERRORE FEED',
            dot: 'bg-[#EF4444]',
            pill: 'bg-[#EF4444]/15 border-[#EF4444]/40 text-[#EF4444]',
            pulse: false
        };
    }
    if (source === 'cache') {
        return {
            label: marketStatus === 'closed' ? 'CHIUSO • CACHE' : 'CACHE',
            dot: 'bg-[#F59E0B]',
            pill: 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#FACC15]',
            pulse: false
        };
    }
    if (marketStatus === 'closed') {
        return {
            label: 'CHIUSO • Ultima seduta',
            dot: 'bg-slate-400',
            pill: 'bg-slate-500/15 border-slate-400/35 text-slate-300',
            pulse: false
        };
    }
    const labelMap: Record<ChartDataSource, string> = {
        binance: 'LIVE • BINANCE',
        eodhd: 'LIVE • EODHD',
        twelvedata: 'LIVE • TWELVE DATA',
        yahoo: 'LIVE • YAHOO',
        cnbc: 'LIVE • CNBC',
        coingecko: 'LIVE • COINGECKO',
        cache: 'CACHE',
        error: 'ERRORE FEED'
    };
    return {
        label: source ? labelMap[source] : 'LIVE',
        dot: 'bg-[#10B981]',
        pill: 'bg-[#10B981]/15 border-[#10B981]/35 text-[#10B981]',
        pulse: true
    };
}

export const AtlasInlineTradeModal: React.FC<AtlasInlineTradeModalProps> = ({
    asset,
    countryLabel,
    onClose
}) => {
    const { addTrade } = useTradeStore();

    const [timeframe, setTimeframe] = useState<InlineTimeframe>('1h');
    const [chartMode, setChartMode] = useState<InlineChartMode>('CANDLE');
    const [candles, setCandles] = useState<ChartCandle[]>([]);
    const [dataSource, setDataSource] = useState<ChartDataSource | null>(null);
    const [marketStatus, setMarketStatus] = useState<'open' | 'closed'>('open');
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
    const [hasMoreHistory, setHasMoreHistory] = useState<boolean>(false);
    const [reloadNonce, setReloadNonce] = useState<number>(0);

    const [livePrice, setLivePrice] = useState<number>(
        asset && asset.price > 0 ? asset.price : 0
    );
    const [changePct, setChangePct] = useState<number>(asset?.changePct ?? 0);
    const [priceFlash, setPriceFlash] = useState<'up' | 'down' | null>(null);
    const [hoveredCandle, setHoveredCandle] = useState<ChartCandle | null>(null);

    // Directional Order Form State
    const [selectedSide, setSelectedSide] = useState<'LONG' | 'SHORT' | null>(null);
    const [entryInput, setEntryInput] = useState<string>('');
    const [qtyInput, setQtyInput] = useState<string>('1.0');
    const [leverage, setLeverage] = useState<string>('5x');
    const [slInput, setSlInput] = useState<string>('');
    const [tpInput, setTpInput] = useState<string>('');
    const [notesInput, setNotesInput] = useState<string>('');
    const [isSaving, setIsSaving] = useState<boolean>(false);
    const [confirmationBanner, setConfirmationBanner] = useState<string | null>(null);

    // Chart refs (lightweight-charts v5)
    const chartContainerRef = useRef<HTMLDivElement | null>(null);
    const chartApiRef = useRef<IChartApi | null>(null);
    const mainSeriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | null>(null);
    const volSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);

    const candlesRef = useRef<ChartCandle[]>([]);
    const livePriceRef = useRef<number>(asset && asset.price > 0 ? asset.price : 0);
    const isLoadingMoreRef = useRef<boolean>(false);
    const hasMoreRef = useRef<boolean>(false);
    const chartModeRef = useRef<InlineChartMode>(chartMode);
    const timeframeRef = useRef<InlineTimeframe>(timeframe);
    const assetRef = useRef<AtlasLiveAsset | null>(asset);

    chartModeRef.current = chartMode;
    timeframeRef.current = timeframe;
    assetRef.current = asset;

    const dec = useMemo(() => {
        if (!asset) return 2;
        if (asset.decimals !== undefined) return asset.decimals;
        const p = livePrice || asset.price;
        return p > 0 && p < 5 ? 4 : 2;
    }, [asset, livePrice]);

    // Reset order drawer when switching asset
    useEffect(() => {
        if (!asset) return;
        const mInfo = getMarketStatusInfo(asset.symbol);
        setMarketStatus(mInfo.status);
        setSelectedSide(null);
        const initP = asset.price > 0 ? asset.price : 0;
        setLivePrice(initP);
        livePriceRef.current = initP;
        setChangePct(asset.changePct ?? 0);
        setEntryInput(initP > 0 ? initP.toFixed(dec) : '');
        setQtyInput('1.0');
        setLeverage('5x');
        setSlInput('');
        setTpInput('');
        setNotesInput('');
        setConfirmationBanner(null);
        setHoveredCandle(null);
    }, [asset?.id, asset?.symbol]);

    const applySeriesData = useCallback(
        (bars: ChartCandle[], fitContent: boolean) => {
            const mainSeries = mainSeriesRef.current;
            const volSeries = volSeriesRef.current;
            const chart = chartApiRef.current;
            if (!mainSeries || !volSeries || !chart) return;

            if (bars.length === 0) {
                mainSeries.setData([]);
                volSeries.setData([]);
                return;
            }

            if (chartModeRef.current === 'CANDLE') {
                (mainSeries as ISeriesApi<'Candlestick'>).setData(
                    bars.map((b) => ({
                        time: b.time as UTCTimestamp,
                        open: b.open,
                        high: b.high,
                        low: b.low,
                        close: b.close
                    }))
                );
            } else {
                (mainSeries as ISeriesApi<'Area'>).setData(
                    bars.map((b) => ({
                        time: b.time as UTCTimestamp,
                        value: b.close
                    }))
                );
            }

            volSeries.setData(
                bars.map((b) => ({
                    time: b.time as UTCTimestamp,
                    value: b.volume || 0,
                    color:
                        b.close >= b.open
                            ? 'rgba(16, 185, 129, 0.28)'
                            : 'rgba(239, 68, 68, 0.28)'
                }))
            );

            if (fitContent) {
                chart.timeScale().fitContent();
            }
        },
        []
    );

    // Lazy-load earlier intraday history when panning to left edge
    const loadOlderHistory = useCallback(async () => {
        const curAsset = assetRef.current;
        if (!curAsset || isLoadingMoreRef.current || !hasMoreRef.current) return;
        const tf = timeframeRef.current;
        if (!isChartIntraday(tf)) return;
        const currentBars = candlesRef.current;
        if (currentBars.length === 0) return;

        const earliest = currentBars[0].time;
        isLoadingMoreRef.current = true;
        setIsLoadingMore(true);

        try {
            const res = await fetchCandlesHistory({
                symbol: curAsset.symbol,
                category: curAsset.category,
                interval: tf,
                to: earliest - 1,
                limit: 300
            });

            if (res.candles.length === 0) {
                hasMoreRef.current = false;
                setHasMoreHistory(false);
                return;
            }

            const prevRange = chartApiRef.current?.timeScale().getVisibleLogicalRange();
            const merged = mergeAndSortCandles(res.candles, candlesRef.current);
            const addedCount = merged.length - candlesRef.current.length;

            if (addedCount <= 0) {
                hasMoreRef.current = false;
                setHasMoreHistory(false);
                return;
            }

            candlesRef.current = merged;
            setCandles(merged);
            hasMoreRef.current = res.hasMoreHistory;
            setHasMoreHistory(res.hasMoreHistory);

            applySeriesData(merged, false);

            if (prevRange && chartApiRef.current) {
                chartApiRef.current.timeScale().setVisibleLogicalRange({
                    from: prevRange.from + addedCount,
                    to: prevRange.to + addedCount
                });
            }
        } catch {
            // Silent ignore on lazy scroll error
        } finally {
            isLoadingMoreRef.current = false;
            setIsLoadingMore(false);
        }
    }, [applySeriesData]);

    // Mount lightweight-charts v5 (always mounted, recreated only on asset/mode change)
    useEffect(() => {
        if (!asset) return;
        const container = chartContainerRef.current;
        if (!container) return;

        const chart = createChart(container, {
            width: Math.max(260, container.clientWidth),
            height: 290,
            layout: {
                background: { type: ColorType.Solid, color: '#050810' },
                textColor: '#94A3B8',
                fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                fontSize: 10
            },
            grid: {
                vertLines: { color: 'rgba(255, 255, 255, 0.04)' },
                horzLines: { color: 'rgba(255, 255, 255, 0.05)' }
            },
            crosshair: {
                mode: CrosshairMode.Normal,
                vertLine: {
                    color: 'rgba(245, 158, 11, 0.55)',
                    width: 1,
                    style: LineStyle.Dashed,
                    labelBackgroundColor: '#1E293B'
                },
                horzLine: {
                    color: 'rgba(245, 158, 11, 0.55)',
                    width: 1,
                    style: LineStyle.Dashed,
                    labelBackgroundColor: '#F59E0B'
                }
            },
            rightPriceScale: {
                borderColor: 'rgba(255, 255, 255, 0.08)',
                scaleMargins: { top: 0.08, bottom: 0.22 }
            },
            timeScale: {
                borderColor: 'rgba(255, 255, 255, 0.08)',
                timeVisible: true,
                secondsVisible: false,
                rightOffset: 6
            },
            handleScroll: {
                mouseWheel: true,
                pressedMouseMove: true,
                horzTouchDrag: true,
                vertTouchDrag: false
            },
            handleScale: {
                axisPressedMouseMove: true,
                mouseWheel: true,
                pinch: true
            }
        });

        const priceFormat = {
            type: 'price' as const,
            precision: dec,
            minMove: Number((1 / Math.pow(10, dec)).toFixed(dec))
        };

        const mainSeries =
            chartMode === 'CANDLE'
                ? chart.addSeries(CandlestickSeries, {
                      upColor: '#10B981',
                      downColor: '#EF4444',
                      wickUpColor: '#10B981',
                      wickDownColor: '#EF4444',
                      borderVisible: false,
                      priceFormat
                  })
                : chart.addSeries(AreaSeries, {
                      lineColor: '#10B981',
                      topColor: 'rgba(16, 185, 129, 0.30)',
                      bottomColor: 'rgba(16, 185, 129, 0.0)',
                      lineWidth: 2,
                      priceFormat
                  });

        const volSeries = chart.addSeries(HistogramSeries, {
            priceFormat: { type: 'volume' },
            priceScaleId: 'vol'
        });
        chart.priceScale('vol').applyOptions({
            scaleMargins: { top: 0.82, bottom: 0 }
        });

        chartApiRef.current = chart;
        mainSeriesRef.current = mainSeries;
        volSeriesRef.current = volSeries;

        // Re-apply existing candles immediately on mode switch
        if (candlesRef.current.length > 0) {
            applySeriesData(candlesRef.current, false);
        }

        chart.subscribeCrosshairMove((param) => {
            if (!param || !param.time) {
                setHoveredCandle(null);
                return;
            }
            const t = Number(param.time);
            const found = candlesRef.current.find((b) => b.time === t) || null;
            setHoveredCandle(found);
        });

        chart.timeScale().subscribeVisibleLogicalRangeChange((range: LogicalRange | null) => {
            if (!range) return;
            if (range.from < 12 && hasMoreRef.current && !isLoadingMoreRef.current) {
                void loadOlderHistory();
            }
        });

        const ro = new ResizeObserver(() => {
            if (!chartContainerRef.current) return;
            const w = Math.max(260, Math.floor(chartContainerRef.current.clientWidth));
            chart.applyOptions({ width: w, height: 290 });
        });
        ro.observe(container);

        return () => {
            ro.disconnect();
            chart.remove();
            chartApiRef.current = null;
            mainSeriesRef.current = null;
            volSeriesRef.current = null;
        };
    }, [asset?.id, asset?.symbol, chartMode, dec, applySeriesData, loadOlderHistory]);

    // Fetch 100% REAL candles whenever asset / timeframe / manual reload changes
    useEffect(() => {
        if (!asset) return;
        let cancelled = false;
        setIsLoading(true);

        fetchCandlesHistory({
            symbol: asset.symbol,
            category: asset.category,
            interval: timeframe,
            limit: isChartIntraday(timeframe) ? 400 : 500
        })
            .then((res) => {
                if (cancelled) return;
                candlesRef.current = res.candles;
                setCandles(res.candles);
                setDataSource(res.source);
                setMarketStatus(res.marketStatus);
                hasMoreRef.current = res.hasMoreHistory;
                setHasMoreHistory(res.hasMoreHistory);

                applySeriesData(res.candles, true);

                // Derive real last close price if live price missing or closed
                const realClose =
                    res.lastClosePrice && res.lastClosePrice > 0
                        ? res.lastClosePrice
                        : res.candles.length > 0
                        ? res.candles[res.candles.length - 1].close
                        : 0;

                if (realClose > 0) {
                    livePriceRef.current = realClose;
                    setLivePrice(realClose);
                    setEntryInput((prev) =>
                        !prev || Number(prev) <= 0 ? realClose.toFixed(dec) : prev
                    );
                }
                if (Number.isFinite(res.changePct) && res.candles.length >= 2) {
                    setChangePct(res.changePct);
                }
            })
            .catch(() => {
                if (cancelled) return;
                setDataSource('error');
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [asset?.id, asset?.symbol, asset?.category, timeframe, reloadNonce, dec, applySeriesData]);

    // Real Binance WebSocket ticks ONLY for Crypto (ZERO fake random jitter!)
    useEffect(() => {
        if (!asset || asset.category !== 'CRYPTO') return;
        const cleanSym = asset.symbol
            .replace('/USD', '')
            .replace('/USDT', '')
            .replace('USDT', '')
            .toUpperCase();

        marketWebSocketService.start();
        const unsub = marketWebSocketService.subscribe((tick: MarketTick) => {
            if (tick.symbol?.toUpperCase() !== cleanSym || tick.price <= 0) return;

            const prev = livePriceRef.current;
            if (prev > 0 && tick.price > prev) setPriceFlash('up');
            else if (prev > 0 && tick.price < prev) setPriceFlash('down');
            setTimeout(() => setPriceFlash(null), 260);

            livePriceRef.current = tick.price;
            setLivePrice(tick.price);
            if (Number.isFinite(tick.change24h)) {
                setChangePct(tick.change24h);
            }

            // Update last candle via lightweight-charts series.update without forcing scroll
            const bars = candlesRef.current;
            const mainSeries = mainSeriesRef.current;
            if (bars.length > 0 && mainSeries) {
                const tfSec = CHART_INTERVAL_SECONDS[timeframeRef.current] || 3600;
                const nowSec = Math.floor(Date.now() / 1000);
                const bucketTime = Math.floor(nowSec / tfSec) * tfSec;
                const last = bars[bars.length - 1];

                let updated: ChartCandle;
                if (bucketTime <= last.time) {
                    updated = {
                        ...last,
                        high: Math.max(last.high, tick.price),
                        low: Math.min(last.low, tick.price),
                        close: tick.price
                    };
                    bars[bars.length - 1] = updated;
                } else {
                    updated = {
                        time: bucketTime,
                        open: last.close,
                        high: Math.max(last.close, tick.price),
                        low: Math.min(last.close, tick.price),
                        close: tick.price,
                        volume: 0
                    };
                    bars.push(updated);
                }

                try {
                    if (chartModeRef.current === 'CANDLE') {
                        (mainSeries as ISeriesApi<'Candlestick'>).update({
                            time: updated.time as UTCTimestamp,
                            open: updated.open,
                            high: updated.high,
                            low: updated.low,
                            close: updated.close
                        });
                    } else {
                        (mainSeries as ISeriesApi<'Area'>).update({
                            time: updated.time as UTCTimestamp,
                            value: updated.close
                        });
                    }
                } catch {
                    // Ignore out-of-order edge update
                }
            }
        });

        return () => unsub();
    }, [asset?.id, asset?.symbol, asset?.category]);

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

    const handleZoom = (factor: number) => {
        const ts = chartApiRef.current?.timeScale();
        const range = ts?.getVisibleLogicalRange();
        if (!ts || !range) return;
        const span = range.to - range.from;
        const nextSpan = Math.max(10, span * factor);
        ts.setVisibleLogicalRange({
            from: range.to - nextSpan,
            to: range.to
        });
    };

    const handleSelectSide = (side: 'LONG' | 'SHORT') => {
        triggerHaptic('click');
        setSelectedSide(side);
        if (livePrice > 0) {
            setEntryInput(livePrice.toFixed(dec));
        }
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

    const badge = getSourceBadge(dataSource, marketStatus, isLoading, candles.length > 0);
    const displayedPrice = hoveredCandle ? hoveredCandle.close : livePrice;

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
                {/* 1. TOP CONTROLS BAR: Ticker, Asset Name, Honest Badge, TF, Candele/Linea, Close */}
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
                                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[9px] font-mono font-black ${badge.pill}`}
                                >
                                    <span
                                        className={`w-1.5 h-1.5 rounded-full ${badge.dot} ${
                                            badge.pulse ? 'animate-pulse' : ''
                                        }`}
                                    />
                                    {badge.label}
                                </span>
                                {isLoadingMore && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/[0.06] text-[9px] font-mono text-slate-300">
                                        <Database className="w-2.5 h-2.5 animate-spin text-[#FACC15]" />
                                        Storico...
                                    </span>
                                )}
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
                                    {formatNum(displayedPrice, dec, asset.unit)}
                                </div>
                                {displayedPrice > 0 && (
                                    <div
                                        className={`text-[10px] font-bold tabular-nums inline-flex items-center gap-0.5 ${
                                            changePct >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                                        }`}
                                    >
                                        {changePct >= 0 ? (
                                            <TrendingUp className="w-3 h-3" />
                                        ) : (
                                            <TrendingDown className="w-3 h-3" />
                                        )}
                                        <span>
                                            {changePct >= 0 ? '+' : ''}
                                            {changePct.toFixed(2)}%
                                        </span>
                                    </div>
                                )}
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

                    {/* Timeframe, Zoom & Chart Type Row */}
                    <div className="flex items-center justify-between gap-2 flex-wrap font-mono">
                        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                            {TIMEFRAMES.map((tf) => (
                                <button
                                    key={tf}
                                    type="button"
                                    onClick={() => setTimeframe(tf)}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-black transition cursor-pointer shrink-0 ${
                                        timeframe === tf
                                            ? 'bg-[#F59E0B] text-[#050A08] shadow-sm shadow-[#F59E0B]/30'
                                            : 'bg-white/[0.04] text-slate-400 hover:text-white hover:bg-white/[0.08]'
                                    }`}
                                >
                                    {tf}
                                </button>
                            ))}
                        </div>

                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => handleZoom(0.75)}
                                title="Zoom In"
                                className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
                            >
                                <ZoomIn className="w-3 h-3" />
                            </button>
                            <button
                                type="button"
                                onClick={() => handleZoom(1.35)}
                                title="Zoom Out"
                                className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
                            >
                                <ZoomOut className="w-3 h-3" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setReloadNonce((n) => n + 1)}
                                title="Ricarica candele reali"
                                className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
                            >
                                <RefreshCw
                                    className={`w-3 h-3 ${isLoading ? 'animate-spin text-[#FACC15]' : ''}`}
                                />
                            </button>

                            <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-white/[0.04] border border-white/10">
                                <button
                                    type="button"
                                    onClick={() => setChartMode('CANDLE')}
                                    className={`px-2 py-1 rounded-md text-[10px] font-bold inline-flex items-center gap-1 transition cursor-pointer ${
                                        chartMode === 'CANDLE'
                                            ? 'bg-[#F59E0B]/20 text-[#FACC15]'
                                            : 'text-slate-400 hover:text-white'
                                    }`}
                                >
                                    <CandlestickChart className="w-3 h-3" />
                                    <span>Candele</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setChartMode('LINE')}
                                    className={`px-2 py-1 rounded-md text-[10px] font-bold inline-flex items-center gap-1 transition cursor-pointer ${
                                        chartMode === 'LINE'
                                            ? 'bg-[#F59E0B]/20 text-[#FACC15]'
                                            : 'text-slate-400 hover:text-white'
                                    }`}
                                >
                                    <Activity className="w-3 h-3" />
                                    <span>Linea</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Scrollable Body (Always-Mounted Chart + Directional Buttons + Inline Form) */}
                <div className="flex-1 overflow-y-auto">
                    {/* 2. ALWAYS-MOUNTED INTERACTIVE LIGHTWEIGHT-CHARTS v5 CANVAS (ZERO BLOCKING OVERLAYS) */}
                    <div className="relative w-full h-[290px] min-w-0 bg-[#050810] border-b border-white/10">
                        <div
                            ref={chartContainerRef}
                            className="w-full h-full"
                        />

                        {/* OHLC Crosshair HUD */}
                        {hoveredCandle && (
                            <div className="pointer-events-none absolute top-2 left-3 z-10 px-2.5 py-1 rounded-lg bg-[#0B101B]/95 border border-white/15 text-[10px] font-mono text-slate-300 flex items-center gap-2.5 shadow-lg tabular-nums">
                                <span>
                                    O <strong className="text-white">{hoveredCandle.open.toFixed(dec)}</strong>
                                </span>
                                <span>
                                    H <strong className="text-[#10B981]">{hoveredCandle.high.toFixed(dec)}</strong>
                                </span>
                                <span>
                                    L <strong className="text-[#EF4444]">{hoveredCandle.low.toFixed(dec)}</strong>
                                </span>
                                <span>
                                    C <strong className="text-white">{hoveredCandle.close.toFixed(dec)}</strong>
                                </span>
                            </div>
                        )}

                        {/* Non-blocking subtle hint when intraday pan-left history is available */}
                        {hasMoreHistory && isChartIntraday(timeframe) && candles.length > 0 && !hoveredCandle && (
                            <div className="pointer-events-none absolute top-2 left-3 z-10 px-2 py-0.5 rounded bg-[#0B101B]/80 border border-white/10 text-[9px] font-mono text-slate-400">
                                ← Trascina a sinistra per caricare storico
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
                                                placeholder={livePrice > 0 ? livePrice.toFixed(dec) : '0.00'}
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
                                                    livePrice > 0
                                                        ? selectedSide === 'LONG'
                                                            ? (livePrice * 0.985).toFixed(dec)
                                                            : (livePrice * 1.015).toFixed(dec)
                                                        : '—'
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
                                                    livePrice > 0
                                                        ? selectedSide === 'LONG'
                                                            ? (livePrice * 1.03).toFixed(dec)
                                                            : (livePrice * 0.97).toFixed(dec)
                                                        : '—'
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
