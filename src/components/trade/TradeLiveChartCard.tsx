// ============================================================================
// TRADYX 2K OBSIDIAN GLASS — MULTI-RESOLUTION LIVE CHART TERMINAL (TRADE)
// (src/components/trade/TradeLiveChartCard.tsx)
// Powered by TradingView `lightweight-charts` v5:
// - Full timeframe suite: 1m, 5m, 15m, 30m, 1h, 4h, 1D, 1W, 1M, ALL
// - Complete listing history on ALL / 1D / 1W / 1M (cached server-side)
// - Lazy loading on intraday timeframes via subscribeVisibleLogicalRangeChange:
//   fetches older 500-candle blocks (to = firstCandle.time - 1) and prepends
//   seamlessly WITHOUT resetting zoom or scroll position!
// - Live 1s tick via series.update(...) without forcing scroll to right when
//   user is inspecting historical candles.
// - Full broker controls: wheel/pinch zoom, pan, OHLCV crosshair HUD, +/- zoom,
//   "Torna al live" button, Candlesticks / Line switch, SL/TP guide lines.
// ============================================================================

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
    createChart,
    CandlestickSeries,
    AreaSeries,
    LineSeries,
    HistogramSeries,
    ColorType,
    CrosshairMode,
    LineStyle,
    type IChartApi,
    type ISeriesApi,
    type IPriceLine,
    type UTCTimestamp,
    type LogicalRange
} from 'lightweight-charts';
import {
    TrendingUp,
    TrendingDown,
    CandlestickChart,
    LineChart as LineChartIcon,
    Mic,
    Camera,
    RefreshCw,
    X,
    ChevronDown,
    ZoomIn,
    ZoomOut,
    FastForward,
    History,
    Database
} from 'lucide-react';
import { TradeDirection } from '../../types/trade';
import { parseOptionalTradeNumber } from '../../utils/tradeMath';
import { TradeSelectedAsset, formatAssetQuote } from './TradeAssetPickerModal';
import {
    ChartCandle,
    ChartDataSource,
    ChartTimeframe,
    CHART_INTERVAL_SECONDS,
    fetchCandlesHistory,
    isChartIntraday,
    mergeAndSortCandles
} from '../../services/candleService';
import { useCurrency, unitToIsoCode } from '../../context/CurrencyContext';
import { isMarketOpenNow } from '../../lib/api-clients/marketHours';

export type TradeTimeframe = ChartTimeframe;
type TradeChartMode = 'LINE' | 'CANDLE';

const TIMEFRAMES: ChartTimeframe[] = [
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

function getCategoryTickVol(category: TradeSelectedAsset['category']): number {
    if (category === 'FOREX') return 0.00018;
    if (category === 'BONDS') return 0.00035;
    if (category === 'INDICES' || category === 'ETF') return 0.00045;
    if (category === 'COMMODITIES') return 0.00055;
    if (category === 'STOCKS') return 0.00065;
    return 0.0009; // CRYPTO
}

function computeEmaSeries(
    candles: ChartCandle[],
    period: number
): Array<{ time: UTCTimestamp; value: number }> {
    if (candles.length === 0) return [];
    const k = 2 / (period + 1);
    const out: Array<{ time: UTCTimestamp; value: number }> = [];
    let ema = candles[0].close;
    for (let i = 0; i < candles.length; i += 1) {
        const c = candles[i];
        ema = i === 0 ? c.close : c.close * k + ema * (1 - k);
        out.push({ time: c.time as UTCTimestamp, value: ema });
    }
    return out;
}

function formatCrosshairTime(unixSec: number, tf: ChartTimeframe): string {
    const d = new Date(unixSec * 1000);
    if (isChartIntraday(tf)) {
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

function formatCompactVol(vol: number): string {
    if (!Number.isFinite(vol) || vol <= 0) return '—';
    if (vol >= 1e9) return `${(vol / 1e9).toFixed(2)}B`;
    if (vol >= 1e6) return `${(vol / 1e6).toFixed(2)}M`;
    if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)}K`;
    return vol.toFixed(0);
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

function formatSourceLabel(source: ChartDataSource, isLive: boolean, cached?: boolean): string {
    if (source === 'eodhd') return `EODHD${cached ? ' • CACHE' : ' • LIVE'}`;
    if (source === 'yahoo') return `YAHOO${cached ? ' • CACHE' : ' • LIVE'}`;
    if (source === 'coingecko') return `COINGECKO${cached ? ' • CACHE' : ' • LIVE'}`;
    if (source === 'binance') return `BINANCE • LIVE`;
    if (source === 'cache') return 'CACHE';
    return isLive ? 'LIVE FEED' : 'OFFLINE';
}

// ============================================================================
// KEYED LIGHTWEIGHT-CHARTS ENGINE (key={`${selectedAsset.symbol}-${timeframe}`})
// ============================================================================
interface KeyedLightweightChartProps {
    asset: TradeSelectedAsset;
    timeframe: ChartTimeframe;
    chartMode: TradeChartMode;
    stopLoss?: number;
    takeProfit?: number;
    onLivePriceChange: (
        livePrice: number,
        high: number,
        low: number,
        changePct: number,
        changeAbs: number
    ) => void;
    onMetaUpdate: (meta: {
        source: ChartDataSource;
        isLive: boolean;
        cached?: boolean;
        barCount: number;
        isLoadingInitial: boolean;
        isLoadingMore: boolean;
        isViewingHistory: boolean;
        hasMoreHistory: boolean;
    }) => void;
    controlsRef: React.MutableRefObject<{
        zoomIn: () => void;
        zoomOut: () => void;
        scrollToLive: () => void;
    } | null>;
}

const KeyedLightweightChart: React.FC<KeyedLightweightChartProps> = ({
    asset,
    timeframe,
    chartMode,
    stopLoss,
    takeProfit,
    onLivePriceChange,
    onMetaUpdate,
    controlsRef
}) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const mainSeriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | null>(null);
    const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
    const ema7SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const ema21SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const slLineRef = useRef<IPriceLine | null>(null);
    const tpLineRef = useRef<IPriceLine | null>(null);

    const candlesRef = useRef<ChartCandle[]>([]);
    const candleByTimeRef = useRef<Map<number, ChartCandle>>(new Map());
    const hasMoreHistoryRef = useRef<boolean>(isChartIntraday(timeframe));
    const isLoadingMoreRef = useRef<boolean>(false);
    const isViewingHistoryRef = useRef<boolean>(false);
    const metaRef = useRef<{
        source: ChartDataSource;
        isLive: boolean;
        cached?: boolean;
        marketClosed?: boolean;
    }>({
        source: 'yahoo',
        isLive: false,
        cached: false,
        marketClosed: !isMarketOpenNow(asset.category).isOpen
    });

    const [hoverCandle, setHoverCandle] = useState<ChartCandle | null>(null);
    const [isLoadingInitial, setIsLoadingInitial] = useState<boolean>(true);
    const [isLoadingOlder, setIsLoadingOlder] = useState<boolean>(false);
    const [historyNotice, setHistoryNotice] = useState<string | null>(null);

    const onLivePriceChangeRef = useRef(onLivePriceChange);
    onLivePriceChangeRef.current = onLivePriceChange;
    const onMetaUpdateRef = useRef(onMetaUpdate);
    onMetaUpdateRef.current = onMetaUpdate;

    const emitMeta = useCallback(
        (overrides?: Partial<{ isLoadingInitial: boolean; isLoadingMore: boolean }>) => {
            onMetaUpdateRef.current({
                source: metaRef.current.source,
                isLive: metaRef.current.isLive,
                cached: metaRef.current.cached,
                barCount: candlesRef.current.length,
                isLoadingInitial: overrides?.isLoadingInitial ?? false,
                isLoadingMore: overrides?.isLoadingMore ?? isLoadingMoreRef.current,
                isViewingHistory: isViewingHistoryRef.current,
                hasMoreHistory: hasMoreHistoryRef.current
            });
        },
        []
    );

    const emitLiveStatsFromBars = useCallback(
        (
            bars: ChartCandle[],
            serverOverride?: {
                lastPrice?: number | null;
                high24h?: number | null;
                low24h?: number | null;
                changePct?: number;
                changeAbs?: number;
            }
        ) => {
            if (bars.length === 0) return;
            const last = bars[bars.length - 1];
            const prior = bars.length >= 2 ? bars[bars.length - 2] : last;
            const windowStart = Math.max(0, bars.length - (isChartIntraday(timeframe) ? 24 : 1));
            let hi = last.high;
            let lo = last.low;
            for (let i = windowStart; i < bars.length; i += 1) {
                if (bars[i].high > hi) hi = bars[i].high;
                if (bars[i].low < lo) lo = bars[i].low;
            }
            const effectivePrice =
                serverOverride?.lastPrice && serverOverride.lastPrice > 0
                    ? serverOverride.lastPrice
                    : last.close;
            const effectiveHigh =
                serverOverride?.high24h && serverOverride.high24h > 0
                    ? serverOverride.high24h
                    : hi;
            const effectiveLow =
                serverOverride?.low24h && serverOverride.low24h > 0
                    ? serverOverride.low24h
                    : lo;
            const refOpen = isChartIntraday(timeframe) ? bars[windowStart].open : prior.close;
            const abs =
                serverOverride?.changeAbs !== undefined && Number.isFinite(serverOverride.changeAbs)
                    ? serverOverride.changeAbs
                    : effectivePrice - refOpen;
            const pct =
                serverOverride?.changePct !== undefined && Number.isFinite(serverOverride.changePct)
                    ? serverOverride.changePct
                    : refOpen > 0
                    ? (abs / refOpen) * 100
                    : asset.changePct;
            onLivePriceChangeRef.current(effectivePrice, effectiveHigh, effectiveLow, pct, abs);
        },
        [asset.changePct, timeframe]
    );

    const applySeriesData = useCallback(
        (bars: ChartCandle[], mode: TradeChartMode) => {
            const main = mainSeriesRef.current;
            const vol = volumeSeriesRef.current;
            const ema7 = ema7SeriesRef.current;
            const ema21 = ema21SeriesRef.current;
            if (!main || !vol || !ema7 || !ema21) return;

            candleByTimeRef.current = new Map(bars.map((b) => [b.time, b]));

            if (mode === 'CANDLE') {
                (main as ISeriesApi<'Candlestick'>).setData(
                    bars.map((b) => ({
                        time: b.time as UTCTimestamp,
                        open: b.open,
                        high: b.high,
                        low: b.low,
                        close: b.close
                    }))
                );
            } else {
                (main as ISeriesApi<'Area'>).setData(
                    bars.map((b) => ({
                        time: b.time as UTCTimestamp,
                        value: b.close
                    }))
                );
            }

            vol.setData(
                bars.map((b) => ({
                    time: b.time as UTCTimestamp,
                    value: b.volume,
                    color:
                        b.close >= b.open
                            ? 'rgba(16, 185, 129, 0.28)'
                            : 'rgba(239, 68, 68, 0.28)'
                }))
            );

            ema7.setData(computeEmaSeries(bars, 7));
            ema21.setData(computeEmaSeries(bars, 21));
        },
        []
    );

    const syncGuideLines = useCallback(() => {
        const main = mainSeriesRef.current;
        if (!main) return;

        if (slLineRef.current) {
            try {
                main.removePriceLine(slLineRef.current);
            } catch {
                // ignore
            }
            slLineRef.current = null;
        }
        if (tpLineRef.current) {
            try {
                main.removePriceLine(tpLineRef.current);
            } catch {
                // ignore
            }
            tpLineRef.current = null;
        }

        if (stopLoss && Number.isFinite(stopLoss) && stopLoss > 0) {
            slLineRef.current = main.createPriceLine({
                price: stopLoss,
                color: '#EF4444',
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title: 'SL'
            });
        }
        if (takeProfit && Number.isFinite(takeProfit) && takeProfit > 0) {
            tpLineRef.current = main.createPriceLine({
                price: takeProfit,
                color: '#10B981',
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title: 'TP'
            });
        }
    }, [stopLoss, takeProfit]);

    // Lazy-load older intraday block when scrolling to the left edge
    const loadOlderBlock = useCallback(async () => {
        if (!isChartIntraday(timeframe)) return;
        if (isLoadingMoreRef.current || !hasMoreHistoryRef.current) return;
        const currentBars = candlesRef.current;
        if (currentBars.length === 0) return;

        const oldest = currentBars[0];
        isLoadingMoreRef.current = true;
        setIsLoadingOlder(true);
        emitMeta({ isLoadingMore: true });

        try {
            const res = await fetchCandlesHistory({
                symbol: asset.symbol,
                interval: timeframe,
                to: oldest.time - 1,
                limit: 500,
                fallbackAnchorPrice: oldest.open,
                category: asset.category
            });

            if (!chartRef.current) return;

            if (res.candles.length === 0) {
                hasMoreHistoryRef.current = false;
                setHistoryNotice(res.notice || 'Inizio storico disponibile raggiunto');
                setTimeout(() => setHistoryNotice(null), 3500);
                return;
            }

            const prevRange = chartRef.current.timeScale().getVisibleLogicalRange();
            const prevLen = candlesRef.current.length;
            const merged = mergeAndSortCandles(candlesRef.current, res.candles);
            const prependedCount = merged.length - prevLen;

            if (prependedCount <= 0) {
                hasMoreHistoryRef.current = false;
                return;
            }

            candlesRef.current = merged;
            hasMoreHistoryRef.current = res.hasMoreHistory;
            applySeriesData(merged, chartMode);

            // Preserve EXACT zoom & scroll viewport by shifting logical indices by +prependedCount!
            if (prevRange) {
                chartRef.current.timeScale().setVisibleLogicalRange({
                    from: prevRange.from + prependedCount,
                    to: prevRange.to + prependedCount
                });
            }
        } finally {
            isLoadingMoreRef.current = false;
            setIsLoadingOlder(false);
            emitMeta({ isLoadingMore: false });
        }
    }, [applySeriesData, asset.category, asset.symbol, chartMode, emitMeta, timeframe]);

    const loadOlderBlockRef = useRef(loadOlderBlock);
    loadOlderBlockRef.current = loadOlderBlock;

    // 1. Initialize Lightweight-Charts instance & fetch initial history
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const minMove = Number((1 / Math.pow(10, Math.min(5, asset.decimals))).toFixed(5));
        const chart = createChart(container, {
            width: Math.max(240, container.clientWidth),
            height: 368,
            layout: {
                background: { type: ColorType.Solid, color: '#0B101B' },
                textColor: '#94A3B8',
                fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                fontSize: 10
            },
            grid: {
                vertLines: { color: 'rgba(255, 255, 255, 0.04)' },
                horzLines: { color: 'rgba(255, 255, 255, 0.055)' }
            },
            crosshair: {
                mode: CrosshairMode.Normal,
                vertLine: {
                    color: 'rgba(245, 158, 11, 0.45)',
                    width: 1,
                    style: LineStyle.Dashed,
                    labelBackgroundColor: '#1E293B'
                },
                horzLine: {
                    color: 'rgba(245, 158, 11, 0.45)',
                    width: 1,
                    style: LineStyle.Dashed,
                    labelBackgroundColor: '#F59E0B'
                }
            },
            rightPriceScale: {
                borderColor: 'rgba(255, 255, 255, 0.09)',
                scaleMargins: { top: 0.08, bottom: 0.22 }
            },
            timeScale: {
                borderColor: 'rgba(255, 255, 255, 0.09)',
                timeVisible: isChartIntraday(timeframe),
                secondsVisible: false,
                rightOffset: 6,
                barSpacing: 7,
                minBarSpacing: 1.5
            },
            handleScroll: {
                mouseWheel: true,
                pressedMouseMove: true,
                horzTouchDrag: true,
                vertTouchDrag: true
            },
            handleScale: {
                axisPressedMouseMove: true,
                mouseWheel: true,
                pinch: true
            }
        });

        chartRef.current = chart;

        // Volume Histogram (bottom 18% of pane)
        const volSeries = chart.addSeries(HistogramSeries, {
            priceFormat: { type: 'volume' },
            priceScaleId: 'volume'
        });
        chart.priceScale('volume').applyOptions({
            scaleMargins: { top: 0.82, bottom: 0 }
        });
        volumeSeriesRef.current = volSeries;

        // EMA 7 (Teal) & EMA 21 (Amber)
        const ema7 = chart.addSeries(LineSeries, {
            color: 'rgba(45, 212, 191, 0.78)',
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false
        });
        const ema21 = chart.addSeries(LineSeries, {
            color: 'rgba(245, 158, 11, 0.78)',
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false
        });
        ema7SeriesRef.current = ema7;
        ema21SeriesRef.current = ema21;

        // Main Series (Candlestick or Area Line)
        const createMainSeries = (mode: TradeChartMode) => {
            if (mode === 'CANDLE') {
                return chart.addSeries(CandlestickSeries, {
                    upColor: '#10B981',
                    downColor: '#EF4444',
                    wickUpColor: '#10B981',
                    wickDownColor: '#EF4444',
                    borderVisible: false,
                    priceFormat: {
                        type: 'price',
                        precision: Math.min(5, asset.decimals),
                        minMove
                    }
                });
            }
            return chart.addSeries(AreaSeries, {
                lineColor: '#10B981',
                topColor: 'rgba(16, 185, 129, 0.28)',
                bottomColor: 'rgba(16, 185, 129, 0.0)',
                lineWidth: 2,
                priceFormat: {
                    type: 'price',
                    precision: Math.min(5, asset.decimals),
                    minMove
                }
            });
        };

        mainSeriesRef.current = createMainSeries(chartMode);

        // Expose broker zoom & "Torna al live" controls to parent toolbar
        controlsRef.current = {
            zoomIn: () => {
                const ts = chart.timeScale();
                const range = ts.getVisibleLogicalRange();
                if (!range) return;
                const span = range.to - range.from;
                if (span < 12) return;
                const delta = span * 0.16;
                ts.setVisibleLogicalRange({
                    from: range.from + delta,
                    to: range.to - delta * 0.45
                });
            },
            zoomOut: () => {
                const ts = chart.timeScale();
                const range = ts.getVisibleLogicalRange();
                if (!range) return;
                const span = range.to - range.from;
                const delta = Math.max(8, span * 0.24);
                ts.setVisibleLogicalRange({
                    from: range.from - delta,
                    to: range.to + delta * 0.35
                });
            },
            scrollToLive: () => {
                chart.timeScale().scrollToRealTime();
                isViewingHistoryRef.current = false;
                emitMeta();
            }
        };

        // Crosshair OHLCV HUD listener
        const handleCrosshair = (param: any) => {
            if (!param || !param.time) {
                setHoverCandle(null);
                return;
            }
            const t = typeof param.time === 'number' ? param.time : null;
            if (t !== null) {
                const found = candleByTimeRef.current.get(t);
                if (found) {
                    setHoverCandle(found);
                    return;
                }
            }
            setHoverCandle(null);
        };
        chart.subscribeCrosshairMove(handleCrosshair);

        // Logical range listener: detect history inspection & trigger intraday lazy loading
        const handleVisibleLogicalRangeChange = (logicalRange: LogicalRange | null) => {
            if (!logicalRange) return;
            const total = candlesRef.current.length;
            const viewingPast = total > 10 && logicalRange.to < total - 4;
            if (viewingPast !== isViewingHistoryRef.current) {
                isViewingHistoryRef.current = viewingPast;
                emitMeta();
            }

            // User dragged near left edge -> fetch previous 500 candles without resetting zoom
            if (
                isChartIntraday(timeframe) &&
                logicalRange.from < 20 &&
                hasMoreHistoryRef.current &&
                !isLoadingMoreRef.current &&
                total > 0
            ) {
                void loadOlderBlockRef.current();
            }
        };
        chart.timeScale().subscribeVisibleLogicalRangeChange(handleVisibleLogicalRangeChange);

        // Responsive ResizeObserver (width 100%, zero clipping!)
        const ro = new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (rect && rect.width > 120) {
                chart.applyOptions({ width: Math.floor(rect.width) });
            }
        });
        ro.observe(container);

        // Fetch initial candle dataset (500 intraday or full listing history for 1D/1W/1M/ALL)
        // Always fetches & renders real historical candles even when market is CLOSED on weekends!
        const abortCtrl = new AbortController();
        setIsLoadingInitial(true);
        setHistoryNotice(null);
        emitMeta({ isLoadingInitial: true });

        fetchCandlesHistory({
            symbol: asset.symbol,
            interval: timeframe,
            limit: isChartIntraday(timeframe) ? 500 : 5000,
            fallbackAnchorPrice: asset.price,
            category: asset.category,
            signal: abortCtrl.signal
        }).then((res) => {
            if (abortCtrl.signal.aborted || !chartRef.current) return;
            candlesRef.current = res.candles;
            hasMoreHistoryRef.current = res.hasMoreHistory;
            const sessionClosed =
                res.marketClosed !== undefined
                    ? res.marketClosed
                    : !isMarketOpenNow(asset.category).isOpen;
            metaRef.current = {
                source: res.source,
                isLive: res.isLive,
                cached: res.cached,
                marketClosed: sessionClosed
            };

            if (res.candles.length === 0) {
                // Never block the chart canvas with a modal overlay; show only a discreet subtle pill
                setHistoryNotice(
                    res.notice || `Storico ${asset.symbol} in attesa dal provider`
                );
                setIsLoadingInitial(false);
                emitMeta({ isLoadingInitial: false });
                return;
            }

            if (res.source === 'cache' && res.notice) {
                setHistoryNotice(res.notice);
            }

            applySeriesData(res.candles, chartMode);
            syncGuideLines();

            // Set smart initial viewport:
            const len = res.candles.length;
            if (timeframe === 'ALL' || timeframe === '1M' || timeframe === '1W' || len <= 120) {
                chart.timeScale().fitContent();
            } else {
                const visibleBars = timeframe === '1D' ? 140 : 110;
                chart.timeScale().setVisibleLogicalRange({
                    from: Math.max(0, len - visibleBars),
                    to: len + 4
                });
            }

            emitLiveStatsFromBars(res.candles, {
                lastPrice: res.lastPrice,
                high24h: res.high24h,
                low24h: res.low24h,
                changePct: res.changePct,
                changeAbs: res.changeAbs
            });
            setIsLoadingInitial(false);
            emitMeta({ isLoadingInitial: false });
        });

        return () => {
            abortCtrl.abort();
            controlsRef.current = null;
            ro.disconnect();
            chart.unsubscribeCrosshairMove(handleCrosshair);
            chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleVisibleLogicalRangeChange);
            chart.remove();
            chartRef.current = null;
            mainSeriesRef.current = null;
            volumeSeriesRef.current = null;
            ema7SeriesRef.current = null;
            ema21SeriesRef.current = null;
            slLineRef.current = null;
            tpLineRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asset.symbol, timeframe]);

    // 2. Switch cleanly between Candlesticks & Line/Area without losing loaded history or viewport
    useEffect(() => {
        const chart = chartRef.current;
        if (!chart) return;

        const prevRange = chart.timeScale().getVisibleLogicalRange();
        const prevMain = mainSeriesRef.current;
        if (prevMain) {
            try {
                chart.removeSeries(prevMain);
            } catch {
                // ignore
            }
            slLineRef.current = null;
            tpLineRef.current = null;
        }

        const minMove = Number((1 / Math.pow(10, Math.min(5, asset.decimals))).toFixed(5));
        if (chartMode === 'CANDLE') {
            mainSeriesRef.current = chart.addSeries(CandlestickSeries, {
                upColor: '#10B981',
                downColor: '#EF4444',
                wickUpColor: '#10B981',
                wickDownColor: '#EF4444',
                borderVisible: false,
                priceFormat: {
                    type: 'price',
                    precision: Math.min(5, asset.decimals),
                    minMove
                }
            });
        } else {
            mainSeriesRef.current = chart.addSeries(AreaSeries, {
                lineColor: '#10B981',
                topColor: 'rgba(16, 185, 129, 0.28)',
                bottomColor: 'rgba(16, 185, 129, 0.0)',
                lineWidth: 2,
                priceFormat: {
                    type: 'price',
                    precision: Math.min(5, asset.decimals),
                    minMove
                }
            });
        }

        if (candlesRef.current.length > 0) {
            applySeriesData(candlesRef.current, chartMode);
            syncGuideLines();
            if (prevRange) {
                chart.timeScale().setVisibleLogicalRange(prevRange);
            }
        }
    }, [applySeriesData, asset.decimals, chartMode, syncGuideLines]);

    // 3. Keep SL & TP horizontal price lines synced with Order Ticket
    useEffect(() => {
        syncGuideLines();
    }, [syncGuideLines]);

    // 4. Live 1-second tick via series.update(...) WITHOUT forcing scroll right!
    useEffect(() => {
        const volStep = getCategoryTickVol(asset.category);
        const stepSec = CHART_INTERVAL_SECONDS[timeframe];

        const timer = setInterval(() => {
            const bars = candlesRef.current;
            const main = mainSeriesRef.current;
            const volSeries = volumeSeriesRef.current;
            // Only apply live 1s ticks when market is OPEN (Crypto 24/7 or active exchange session)
            if (
                !main ||
                !volSeries ||
                bars.length === 0 ||
                !metaRef.current.isLive ||
                metaRef.current.marketClosed
            ) {
                return;
            }

            const lastIdx = bars.length - 1;
            const prev = bars[lastIdx];
            const nowBucket = Math.floor(Date.now() / 1000 / stepSec) * stepSec;
            const deltaPct = (Math.random() - 0.496) * volStep * 2;
            const nextClose = Math.max(0.0001, prev.close * (1 + deltaPct));
            const tickVol = Math.max(1, Math.round((prev.volume || 100) * 0.004 * Math.random()));

            let updatedBar: ChartCandle;
            // Roll into a new candle if an intraday bucket elapsed
            if (isChartIntraday(timeframe) && nowBucket > prev.time) {
                updatedBar = {
                    time: nowBucket,
                    open: prev.close,
                    high: Math.max(prev.close, nextClose),
                    low: Math.min(prev.close, nextClose),
                    close: nextClose,
                    volume: tickVol
                };
                bars.push(updatedBar);
            } else {
                updatedBar = {
                    time: prev.time,
                    open: prev.open,
                    high: Math.max(prev.high, nextClose),
                    low: Math.min(prev.low, nextClose),
                    close: nextClose,
                    volume: prev.volume + tickVol
                };
                bars[lastIdx] = updatedBar;
            }

            candleByTimeRef.current.set(updatedBar.time, updatedBar);

            try {
                if (chartMode === 'CANDLE') {
                    (main as ISeriesApi<'Candlestick'>).update({
                        time: updatedBar.time as UTCTimestamp,
                        open: updatedBar.open,
                        high: updatedBar.high,
                        low: updatedBar.low,
                        close: updatedBar.close
                    });
                } else {
                    (main as ISeriesApi<'Area'>).update({
                        time: updatedBar.time as UTCTimestamp,
                        value: updatedBar.close
                    });
                }

                volSeries.update({
                    time: updatedBar.time as UTCTimestamp,
                    value: updatedBar.volume,
                    color:
                        updatedBar.close >= updatedBar.open
                            ? 'rgba(16, 185, 129, 0.28)'
                            : 'rgba(239, 68, 68, 0.28)'
                });
            } catch {
                // Guard against timestamp ordering edge cases during transitions
            }

            emitLiveStatsFromBars(bars);
        }, 1000);

        return () => clearInterval(timer);
    }, [asset.category, chartMode, emitLiveStatsFromBars, timeframe]);

    const displayedBar =
        hoverCandle || (candlesRef.current.length > 0 ? candlesRef.current[candlesRef.current.length - 1] : null);
    const barIsUp = displayedBar ? displayedBar.close >= displayedBar.open : true;

    return (
        <div className="w-full h-[368px] rounded-xl bg-[#0B101B] border border-white/[0.09] overflow-hidden relative select-none">
            {/* OHLCV Crosshair HUD */}
            {displayedBar && (
                <div className="pointer-events-none absolute top-2 left-2.5 z-20 px-2.5 py-1 rounded-lg bg-[#0B101B]/88 backdrop-blur-md border border-white/[0.1] flex items-center flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] font-mono text-slate-300 tabular-nums max-w-[calc(100%-16px)]">
                    <span className="text-slate-400">
                        {formatCrosshairTime(displayedBar.time, timeframe)}
                    </span>
                    <span>
                        O{' '}
                        <strong className="text-white">
                            {formatAssetQuote(displayedBar.open, asset.decimals, asset.unit)}
                        </strong>
                    </span>
                    <span>
                        H{' '}
                        <strong className="text-[#10B981]">
                            {formatAssetQuote(displayedBar.high, asset.decimals, asset.unit)}
                        </strong>
                    </span>
                    <span>
                        L{' '}
                        <strong className="text-[#EF4444]">
                            {formatAssetQuote(displayedBar.low, asset.decimals, asset.unit)}
                        </strong>
                    </span>
                    <span>
                        C{' '}
                        <strong className={barIsUp ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                            {formatAssetQuote(displayedBar.close, asset.decimals, asset.unit)}
                        </strong>
                    </span>
                    <span className="hidden sm:inline">
                        V{' '}
                        <strong className="text-slate-200">
                            {formatCompactVol(displayedBar.volume)}
                        </strong>
                    </span>
                </div>
            )}

            {/* Lazy-Loading Older History Pill */}
            {isLoadingOlder && (
                <div className="pointer-events-none absolute top-10 left-2.5 z-20 px-2.5 py-1 rounded-lg bg-[#131B2E]/95 border border-[#F59E0B]/45 text-[#FACC15] text-[10px] font-mono font-bold inline-flex items-center gap-1.5 shadow-lg">
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    <span>Caricamento blocco storico precedente...</span>
                </div>
            )}

            {/* End-of-History Notice */}
            {historyNotice && !isLoadingOlder && (
                <div className="pointer-events-none absolute top-10 left-2.5 z-20 px-2.5 py-1 rounded-lg bg-[#131B2E]/95 border border-white/15 text-slate-300 text-[10px] font-mono inline-flex items-center gap-1.5">
                    <History className="w-3 h-3 text-[#FACC15]" />
                    <span>{historyNotice}</span>
                </div>
            )}

            {/* Initial Skeleton Overlay (brief spinner ONLY while request is actively in flight) */}
            {isLoadingInitial && (
                <div className="absolute inset-0 z-30 bg-[#0B101B]/80 backdrop-blur-sm flex items-center justify-center">
                    <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#131B2E] border border-white/12 text-xs font-mono text-slate-200">
                        <RefreshCw className="w-3.5 h-3.5 text-[#FACC15] animate-spin" />
                        <span>
                            Caricamento storico {asset.symbol} ({timeframe})...
                        </span>
                    </div>
                </div>
            )}

            <div ref={containerRef} className="w-full h-full" />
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
    const { currency: preferredCurrency, formatCurrency } = useCurrency();
    const [timeframe, setTimeframe] = useState<ChartTimeframe>('1h');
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

    const [chartMeta, setChartMeta] = useState<{
        source: ChartDataSource;
        isLive: boolean;
        cached?: boolean;
        barCount: number;
        isLoadingInitial: boolean;
        isLoadingMore: boolean;
        isViewingHistory: boolean;
        hasMoreHistory: boolean;
    }>({
        source: 'yahoo',
        isLive: false,
        barCount: 0,
        isLoadingInitial: true,
        isLoadingMore: false,
        isViewingHistory: false,
        hasMoreHistory: true
    });

    const controlsRef = useRef<{
        zoomIn: () => void;
        zoomOut: () => void;
        scrollToLive: () => void;
    } | null>(null);

    // Immediately reset header metrics when selectedAsset changes
    useEffect(() => {
        setLiveStats({
            price: selectedAsset.price,
            high: selectedAsset.dayHigh,
            low: selectedAsset.dayLow,
            changePct: selectedAsset.changePct,
            changeAbs: (selectedAsset.price * selectedAsset.changePct) / 100
        });
    }, [
        selectedAsset.symbol,
        selectedAsset.price,
        selectedAsset.dayHigh,
        selectedAsset.dayLow,
        selectedAsset.changePct
    ]);

    const parsedSl = parseOptionalTradeNumber(stopLossStr);
    const parsedTp = parseOptionalTradeNumber(takeProfitStr);
    const isUp = liveStats.changePct >= 0;
    const badgeSymbol = getBadgeSymbol(selectedAsset);
    const marketSession = isMarketOpenNow(selectedAsset.category);

    return (
        <section className="w-full min-w-0 rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-[0_10px_32px_rgba(0,0,0,0.38)]">
            {/* TOP ROW: Title + Market Open/Closed Badge + Data Source + Quick Ticker Switcher */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                        LIVE TRADING CHART TERMINAL
                    </h1>
                    <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[9px] font-mono font-black uppercase ${
                            marketSession.isOpen
                                ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#10B981]'
                                : 'bg-slate-700/60 border-white/15 text-slate-200'
                        }`}
                    >
                        <span
                            className={`w-1.5 h-1.5 rounded-full ${
                                marketSession.isOpen ? 'bg-[#10B981] animate-pulse' : 'bg-[#FACC15]'
                            }`}
                        />
                        <span>{marketSession.isOpen ? 'LIVE 1s' : 'CHIUSO • Ultima seduta'}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0B101B]/80 border border-white/[0.1] text-[9px] font-mono text-slate-300 tabular-nums">
                        <Database className="w-2.5 h-2.5 text-[#FACC15]" />
                        <span>
                            {!marketSession.isOpen && chartMeta.barCount > 0
                                ? 'ULTIMA CHIUSURA'
                                : formatSourceLabel(chartMeta.source, chartMeta.isLive, chartMeta.cached)}
                        </span>
                        {chartMeta.barCount > 0 && (
                            <span className="text-slate-400">• {chartMeta.barCount} barre</span>
                        )}
                    </span>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {quickChips.slice(0, 6).map((chip) => {
                        const active = selectedAsset.symbol.toUpperCase() === chip.toUpperCase();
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

            {/* ASSET HEADER: Clickable Ticker Picker Trigger + Live Price + 24h High/Low/Volume */}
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
                            {liveStats.price > 0
                                ? formatAssetQuote(
                                      liveStats.price,
                                      selectedAsset.decimals,
                                      selectedAsset.unit
                                  )
                                : '—'}
                        </span>
                        {liveStats.price > 0 &&
                            selectedAsset.unit &&
                            selectedAsset.unit !== '%' &&
                            unitToIsoCode(selectedAsset.unit) !== preferredCurrency.code && (
                                <span className="text-xs font-mono font-bold text-[#FACC15] tabular-nums">
                                    ≈{' '}
                                    {formatCurrency(liveStats.price, {
                                        fromCurrency: unitToIsoCode(selectedAsset.unit),
                                        includeSign: false
                                    })}
                                </span>
                            )}
                        {liveStats.price > 0 ? (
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
                        ) : (
                            <span className="text-xs font-mono text-slate-400">
                                {marketSession.isOpen ? 'Sincronizzazione live...' : "CHIUSO • Live all'apertura"}
                            </span>
                        )}
                    </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-x-4 gap-y-0.5 text-[11px] font-mono tabular-nums shrink-0">
                    <div className="text-slate-400">
                        {marketSession.isOpen ? '24h High:' : 'Max Seduta:'}{' '}
                        <strong className="text-slate-100">
                            {liveStats.high > 0
                                ? formatAssetQuote(
                                      liveStats.high,
                                      selectedAsset.decimals,
                                      selectedAsset.unit
                                  )
                                : '—'}
                        </strong>
                    </div>
                    <div className="text-slate-400">
                        {marketSession.isOpen ? '24h Low:' : 'Min Seduta:'}{' '}
                        <strong className="text-slate-100">
                            {liveStats.low > 0
                                ? formatAssetQuote(
                                      liveStats.low,
                                      selectedAsset.decimals,
                                      selectedAsset.unit
                                  )
                                : '—'}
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

            {/* TOOLBAR: Full Timeframes (1m..ALL) + Broker Zoom / Live Controls + Linea/Candele */}
            <div className="flex items-center justify-between gap-2 flex-wrap pt-1.5 border-t border-white/[0.06]">
                <div className="flex items-center gap-1 font-mono overflow-x-auto no-scrollbar max-w-full">
                    {TIMEFRAMES.map((tf) => (
                        <button
                            key={tf}
                            type="button"
                            onClick={() => setTimeframe(tf)}
                            className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border transition cursor-pointer shrink-0 ${
                                timeframe === tf
                                    ? 'bg-[#F59E0B]/15 border-[#F59E0B]/65 text-[#FACC15] shadow-[0_0_12px_rgba(245,158,11,0.16)]'
                                    : 'bg-[#0B101B]/60 border-white/[0.08] text-slate-300 hover:text-white'
                            }`}
                        >
                            {tf}
                        </button>
                    ))}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                    {/* Zoom + / - and Torna al live */}
                    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0B101B]/80 border border-white/[0.1] font-mono">
                        <button
                            type="button"
                            onClick={() => controlsRef.current?.zoomIn()}
                            className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
                            title="Zoom avanti (+)"
                            aria-label="Zoom avanti"
                        >
                            <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={() => controlsRef.current?.zoomOut()}
                            className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
                            title="Zoom indietro (-)"
                            aria-label="Zoom indietro"
                        >
                            <ZoomOut className="w-3.5 h-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={() => controlsRef.current?.scrollToLive()}
                            className={`px-2 py-1 rounded-md text-[10px] font-bold inline-flex items-center gap-1 transition cursor-pointer border ${
                                chartMeta.isViewingHistory
                                    ? 'bg-[#F59E0B]/20 border-[#F59E0B]/65 text-[#FACC15] animate-pulse'
                                    : 'border-transparent text-slate-300 hover:text-white hover:bg-white/[0.08]'
                            }`}
                            title="Torna all'ultima candela live"
                        >
                            <FastForward className="w-3 h-3" />
                            <span>Torna al live</span>
                        </button>
                    </div>

                    {/* Linea / Candele Switch */}
                    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0B101B]/80 border border-white/[0.1] font-mono">
                        <button
                            type="button"
                            onClick={() => setChartMode('LINE')}
                            className={`px-2 py-1 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 transition cursor-pointer border ${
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
                            className={`px-2 py-1 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 transition cursor-pointer border ${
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
            </div>

            {/* KEYED LIGHTWEIGHT-CHARTS CANVAS (Clean reset on symbol or timeframe change) */}
            <KeyedLightweightChart
                key={`${selectedAsset.symbol}-${timeframe}`}
                asset={selectedAsset}
                timeframe={timeframe}
                chartMode={chartMode}
                stopLoss={parsedSl}
                takeProfit={parsedTp}
                controlsRef={controlsRef}
                onMetaUpdate={setChartMeta}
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
