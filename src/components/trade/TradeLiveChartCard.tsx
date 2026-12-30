// ============================================================================
// TRADYX TRADE — CLEAN OBSIDIAN GLASS BROKER CHART TERMINAL
// (src/components/trade/TradeLiveChartCard.tsx)
// - Always-mounted `lightweight-charts` v5 canvas (ZERO blocking overlays!)
// - Keyed by `${selectedAsset.symbol}-${timeframe}` for clean asset/TF resets
// - Full controls: 1m..ALL, Candele/Linea, zoom (+/-), free pan & left-edge
//   lazy loading, Torna al live, OHLCV crosshair HUD, EMA7/21, Volume, SL/TP
// - Real Binance WebSocket ticks (Crypto 24/7) + real server feeds (/api/candles)
// - Discreet honest header badge ONLY: LIVE WS / LIVE / CHIUSO • Ultima seduta / CACHE
// ============================================================================

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
    createChart,
    CandlestickSeries,
    AreaSeries,
    LineSeries,
    HistogramSeries,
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
    Database,
    Maximize2,
    Minimize2
} from 'lucide-react';
import { areaColors, candleColors, chartFrameColors, volumeColor } from '../../lib/chartTheme';
import { themeColor } from '../../lib/theme';
import { useSettingsStore } from '../../store/useSettingsStore';
import { TradeDirection } from '../../types/trade';
import { parseOptionalTradeNumber } from '../../utils/tradeMath';
import { TradeSelectedAsset, formatAssetQuote } from './TradeAssetPickerModal';
import {
    TradeCandle,
    TradeFeedSource,
    TradeTimeframe,
    TRADE_INTERVAL_SECONDS,
    fetchTradeCandles,
    isTradeIntraday,
    mergeTradeCandles,
    subscribeTradeBinanceWs,
    isTradeWsConnected
} from './tradeFeedService';
import { getMarketStatusInfo } from '../../lib/api-clients/marketHours';
import { useCurrency, unitToIsoCode } from '../../context/CurrencyContext';

export type { TradeTimeframe };
type ChartMode = 'CANDLE' | 'LINE';

const TIMEFRAMES: TradeTimeframe[] = [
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

function computeEma(
    bars: TradeCandle[],
    period: number
): Array<{ time: UTCTimestamp; value: number }> {
    if (bars.length === 0) return [];
    const k = 2 / (period + 1);
    const out: Array<{ time: UTCTimestamp; value: number }> = [];
    let ema = bars[0].close;
    for (let i = 0; i < bars.length; i += 1) {
        ema = i === 0 ? bars[i].close : bars[i].close * k + ema * (1 - k);
        out.push({ time: bars[i].time as UTCTimestamp, value: ema });
    }
    return out;
}

function formatCrosshairTime(unixSec: number, tf: TradeTimeframe): string {
    const d = new Date(unixSec * 1000);
    if (isTradeIntraday(tf)) {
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

function getAssetMonogram(asset: TradeSelectedAsset): string {
    if (asset.flag) return asset.flag;
    const up = asset.symbol.toUpperCase();
    if (up.startsWith('BTC')) return '₿';
    if (up.startsWith('ETH')) return 'Ξ';
    if (up.startsWith('SOL')) return '◎';
    if (up.startsWith('EUR')) return '€';
    if (up.startsWith('GBP')) return '£';
    if (up.startsWith('XAU') || up === 'GOLD') return 'Au';
    return up.slice(0, 2);
}

function getHeaderBadge(
    source: TradeFeedSource,
    marketStatus: 'open' | 'closed',
    barCount: number,
    isLoading: boolean,
    isWsLive: boolean
): { label: string; tone: 'emerald' | 'slate' | 'amber' | 'rose' } {
    if (isLoading && barCount === 0) {
        return { label: 'SYNC...', tone: 'slate' };
    }
    if (source === 'error' || barCount === 0) {
        return { label: 'FEED NON DISPONIBILE', tone: 'rose' };
    }
    if (source === 'cache') {
        return { label: 'CACHE', tone: 'amber' };
    }
    if (marketStatus === 'closed') {
        return { label: 'CHIUSO • Ultima seduta', tone: 'slate' };
    }
    if (source === 'binance' && isWsLive) {
        return { label: 'LIVE WS', tone: 'emerald' };
    }
    return { label: 'LIVE', tone: 'emerald' };
}

interface ChartMeta {
    source: TradeFeedSource;
    marketStatus: 'open' | 'closed';
    barCount: number;
    isLoadingInitial: boolean;
    isLoadingMore: boolean;
    isViewingHistory: boolean;
    hasMoreHistory: boolean;
}

interface ChartSnapshot {
    key: string;
    bars: TradeCandle[];
    range: LogicalRange | null;
    hasMoreHistory: boolean;
    source: TradeFeedSource;
    marketStatus: 'open' | 'closed';
}

interface KeyedBrokerCanvasProps {
    asset: TradeSelectedAsset;
    timeframe: TradeTimeframe;
    chartMode: ChartMode;
    reloadNonce: number;
    isFullscreen: boolean;
    snapshotRef: React.MutableRefObject<ChartSnapshot | null>;
    stopLoss?: number;
    takeProfit?: number;
    controlsRef: React.MutableRefObject<{
        zoomIn: () => void;
        zoomOut: () => void;
        scrollToLive: () => void;
    } | null>;
    onMetaChange: (meta: ChartMeta) => void;
    onStatsChange: (stats: {
        price: number;
        high: number;
        low: number;
        changePct: number;
        changeAbs: number;
    }) => void;
}

const KeyedBrokerCanvas: React.FC<KeyedBrokerCanvasProps> = ({
    asset,
    timeframe,
    chartMode,
    reloadNonce,
    isFullscreen,
    snapshotRef,
    stopLoss,
    takeProfit,
    controlsRef,
    onMetaChange,
    onStatsChange
}) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const mainSeriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | null>(null);
    const volSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
    const ema7Ref = useRef<ISeriesApi<'Line'> | null>(null);
    const ema21Ref = useRef<ISeriesApi<'Line'> | null>(null);
    const slLineRef = useRef<IPriceLine | null>(null);
    const tpLineRef = useRef<IPriceLine | null>(null);

    const barsRef = useRef<TradeCandle[]>([]);
    const modeRef = useRef<ChartMode>(chartMode);
    const hasMoreRef = useRef<boolean>(isTradeIntraday(timeframe));
    const loadingMoreRef = useRef<boolean>(false);
    const viewingHistoryRef = useRef<boolean>(false);
    const metaRef = useRef<{ source: TradeFeedSource; marketStatus: 'open' | 'closed' }>({
        source: asset.category === 'CRYPTO' ? 'binance' : 'yahoo',
        marketStatus: getMarketStatusInfo(asset.category).status
    });

    modeRef.current = chartMode;

    const [crosshair, setCrosshair] = useState<TradeCandle | null>(null);

    const emitMeta = useCallback(
        (overrides?: Partial<ChartMeta>) => {
            onMetaChange({
                source: metaRef.current.source,
                marketStatus: metaRef.current.marketStatus,
                barCount: barsRef.current.length,
                isLoadingInitial: false,
                isLoadingMore: loadingMoreRef.current,
                isViewingHistory: viewingHistoryRef.current,
                hasMoreHistory: hasMoreRef.current,
                ...overrides
            });
        },
        [onMetaChange]
    );

    const emitStats = useCallback(
        (
            bars: TradeCandle[],
            override?: {
                lastClosePrice?: number | null;
                high24h?: number | null;
                low24h?: number | null;
                changePct?: number;
                changeAbs?: number;
            }
        ) => {
            if (bars.length === 0) return;
            const last = bars[bars.length - 1];
            const prior = bars.length >= 2 ? bars[bars.length - 2] : last;
            const win = bars.slice(-Math.min(bars.length, isTradeIntraday(timeframe) ? 24 : 1));
            const price =
                override?.lastClosePrice && override.lastClosePrice > 0
                    ? override.lastClosePrice
                    : last.close;
            const high =
                override?.high24h && override.high24h > 0
                    ? override.high24h
                    : Math.max(...win.map((b) => b.high));
            const low =
                override?.low24h && override.low24h > 0
                    ? override.low24h
                    : Math.min(...win.map((b) => b.low));
            const refOpen = isTradeIntraday(timeframe) ? win[0].open : prior.close;
            const changeAbs =
                override?.changeAbs !== undefined ? override.changeAbs : price - refOpen;
            const changePct =
                override?.changePct !== undefined
                    ? override.changePct
                    : refOpen > 0
                    ? ((price - refOpen) / refOpen) * 100
                    : 0;
            onStatsChange({ price, high, low, changePct, changeAbs });
        },
        [onStatsChange, timeframe]
    );

    const applySeriesData = useCallback((bars: TradeCandle[], mode: ChartMode) => {
        const main = mainSeriesRef.current;
        const vol = volSeriesRef.current;
        const e7 = ema7Ref.current;
        const e21 = ema21Ref.current;
        if (!main || !vol || !e7 || !e21) return;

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
                bars.map((b) => ({ time: b.time as UTCTimestamp, value: b.close }))
            );
        }

        const upVol = volumeColor(true);
        const downVol = volumeColor(false);
        vol.setData(
            bars.map((b) => ({
                time: b.time as UTCTimestamp,
                value: b.volume,
                color: b.close >= b.open ? upVol : downVol
            }))
        );

        e7.setData(computeEma(bars, 7));
        e21.setData(computeEma(bars, 21));
    }, []);

    const syncSlTpLines = useCallback(() => {
        const main = mainSeriesRef.current;
        if (!main) return;
        if (slLineRef.current) {
            try {
                main.removePriceLine(slLineRef.current);
            } catch {}
            slLineRef.current = null;
        }
        if (tpLineRef.current) {
            try {
                main.removePriceLine(tpLineRef.current);
            } catch {}
            tpLineRef.current = null;
        }
        if (stopLoss && Number.isFinite(stopLoss) && stopLoss > 0) {
            slLineRef.current = main.createPriceLine({
                price: stopLoss,
                color: themeColor('negative'),
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title: 'SL'
            });
        }
        if (takeProfit && Number.isFinite(takeProfit) && takeProfit > 0) {
            tpLineRef.current = main.createPriceLine({
                price: takeProfit,
                color: themeColor('positive'),
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title: 'TP'
            });
        }
    }, [stopLoss, takeProfit]);

    // Left-edge lazy loading for intraday history (preserves exact viewport & zoom!)
    const loadOlderBlock = useCallback(async () => {
        if (!isTradeIntraday(timeframe) || loadingMoreRef.current || !hasMoreRef.current) return;
        const chart = chartRef.current;
        const current = barsRef.current;
        if (!chart || current.length === 0) return;

        const earliestTime = current[0].time;
        loadingMoreRef.current = true;
        emitMeta({ isLoadingMore: true });

        try {
            const res = await fetchTradeCandles({
                symbol: asset.symbol,
                interval: timeframe,
                to: earliestTime - 1,
                limit: 500
            });
            const older = res.candles.filter((c) => c.time < earliestTime);
            if (older.length === 0) {
                hasMoreRef.current = false;
                return;
            }
            const prevRange = chart.timeScale().getVisibleLogicalRange();
            const merged = mergeTradeCandles(current, older);
            const addedCount = merged.length - current.length;
            if (addedCount <= 0) {
                hasMoreRef.current = false;
                return;
            }
            barsRef.current = merged;
            hasMoreRef.current = res.hasMoreHistory;
            applySeriesData(merged, modeRef.current);
            syncSlTpLines();
            if (prevRange) {
                chart.timeScale().setVisibleLogicalRange({
                    from: prevRange.from + addedCount,
                    to: prevRange.to + addedCount
                });
            }
        } catch {
            // Silent fail on scroll-back
        } finally {
            loadingMoreRef.current = false;
            emitMeta({ isLoadingMore: false });
        }
    }, [applySeriesData, asset.symbol, emitMeta, syncSlTpLines, timeframe]);

    const loadOlderRef = useRef(loadOlderBlock);
    loadOlderRef.current = loadOlderBlock;

    // 1. Mount lightweight-charts v5 + load real candles
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const minMove = Number((1 / Math.pow(10, Math.min(5, asset.decimals))).toFixed(5));
        const initWidth = Math.max(280, container.clientWidth);
        const initHeight = Math.max(260, container.clientHeight || 360);
        const frame = chartFrameColors();
        const chart = createChart(container, {
            width: initWidth,
            height: initHeight,
            layout: {
                ...frame.layout,
                fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                fontSize: 10
            },
            grid: frame.grid,
            crosshair: {
                mode: CrosshairMode.Normal,
                vertLine: {
                    ...frame.crosshair.vertLine,
                    width: 1,
                    style: LineStyle.Dashed
                },
                horzLine: {
                    ...frame.crosshair.horzLine,
                    width: 1,
                    style: LineStyle.Dashed
                }
            },
            rightPriceScale: {
                borderColor: frame.rightPriceScale.borderColor,
                scaleMargins: { top: 0.08, bottom: 0.22 }
            },
            timeScale: {
                borderColor: frame.rightPriceScale.borderColor,
                timeVisible: isTradeIntraday(timeframe),
                secondsVisible: false,
                rightOffset: 6,
                barSpacing: isTradeIntraday(timeframe) ? 7 : 5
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

        chartRef.current = chart;

        const volSeries = chart.addSeries(HistogramSeries, {
            priceFormat: { type: 'volume' },
            priceScaleId: 'vol'
        });
        chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
        volSeriesRef.current = volSeries;

        ema7Ref.current = chart.addSeries(LineSeries, {
            color: themeColor('cat-1'),
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false
        });
        ema21Ref.current = chart.addSeries(LineSeries, {
            color: themeColor('cat-2'),
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false
        });

        const priceFormat = {
            type: 'price' as const,
            precision: Math.min(5, asset.decimals),
            minMove
        };
        mainSeriesRef.current =
            chartMode === 'CANDLE'
                ? chart.addSeries(CandlestickSeries, {
                      ...candleColors(),
                      borderVisible: false,
                      priceFormat
                  })
                : chart.addSeries(AreaSeries, {
                      ...areaColors(),
                      lineWidth: 2,
                      priceFormat
                  });

        controlsRef.current = {
            zoomIn: () => {
                const ts = chart.timeScale();
                const r = ts.getVisibleLogicalRange();
                if (!r) return;
                const span = r.to - r.from;
                if (span < 12) return;
                const d = span * 0.16;
                ts.setVisibleLogicalRange({ from: r.from + d, to: r.to - d * 0.45 });
            },
            zoomOut: () => {
                const ts = chart.timeScale();
                const r = ts.getVisibleLogicalRange();
                if (!r) return;
                const span = r.to - r.from;
                const d = Math.max(8, span * 0.24);
                ts.setVisibleLogicalRange({ from: r.from - d, to: r.to + d * 0.2 });
            },
            scrollToLive: () => {
                chart.timeScale().scrollToRealTime();
                viewingHistoryRef.current = false;
                emitMeta({ isViewingHistory: false });
            }
        };

        const onCrosshair = (param: any) => {
            if (!param?.time || !param?.point) {
                setCrosshair(null);
                return;
            }
            const t = Number(param.time);
            const match = barsRef.current.find((b) => b.time === t) || null;
            setCrosshair(match);
        };
        chart.subscribeCrosshairMove(onCrosshair);

        const onRangeChange = (range: LogicalRange | null) => {
            if (!range) return;
            const total = barsRef.current.length;
            const isPast = total > 0 && range.to < total - 6;
            if (isPast !== viewingHistoryRef.current) {
                viewingHistoryRef.current = isPast;
                emitMeta({ isViewingHistory: isPast });
            }
            if (
                range.from < 20 &&
                hasMoreRef.current &&
                !loadingMoreRef.current &&
                total > 0
            ) {
                void loadOlderRef.current();
            }
        };
        chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);

        const ro = new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (!rect) return;
            const w = Math.floor(rect.width);
            const h = Math.floor(rect.height);
            if (w > 120 && h > 120) {
                chart.resize(w, h);
            } else if (w > 120) {
                chart.applyOptions({ width: w });
            }
        });
        ro.observe(container);

        const abortCtrl = new AbortController();
        const cacheKey = `${asset.symbol}-${timeframe}-${reloadNonce}`;
        const existingSnap = snapshotRef.current;

        if (existingSnap && existingSnap.key === cacheKey && existingSnap.bars.length > 0) {
            // Instant zero-flicker restore when toggling fullscreen (preserves zoom, pan & history)
            barsRef.current = existingSnap.bars;
            hasMoreRef.current = existingSnap.hasMoreHistory;
            metaRef.current = {
                source: existingSnap.source,
                marketStatus: existingSnap.marketStatus
            };
            applySeriesData(existingSnap.bars, modeRef.current);
            syncSlTpLines();
            if (existingSnap.range) {
                chart.timeScale().setVisibleLogicalRange(existingSnap.range);
            } else {
                chart.timeScale().fitContent();
            }
            emitMeta({ isLoadingInitial: false });
        } else {
            emitMeta({ isLoadingInitial: true });

            fetchTradeCandles({
                symbol: asset.symbol,
                interval: timeframe,
                limit: isTradeIntraday(timeframe) ? 500 : 1500,
                signal: abortCtrl.signal
            }).then((res) => {
                if (abortCtrl.signal.aborted || !chartRef.current) return;
                barsRef.current = res.candles;
                hasMoreRef.current = res.hasMoreHistory;
                metaRef.current = { source: res.source, marketStatus: res.marketStatus };

                if (res.candles.length > 0) {
                    applySeriesData(res.candles, modeRef.current);
                    syncSlTpLines();

                    const len = res.candles.length;
                    if (timeframe === 'ALL' || timeframe === '1M' || timeframe === '1W' || len <= 120) {
                        chart.timeScale().fitContent();
                    } else {
                        const visible = timeframe === '1D' ? 140 : 110;
                        chart.timeScale().setVisibleLogicalRange({
                            from: Math.max(0, len - visible),
                            to: len + 4
                        });
                    }

                    emitStats(res.candles, {
                        lastClosePrice: res.lastClosePrice,
                        high24h: res.high24h,
                        low24h: res.low24h,
                        changePct: res.changePct,
                        changeAbs: res.changeAbs
                    });
                }
                emitMeta({ isLoadingInitial: false });
            });
        }

        return () => {
            // Save snapshot before unmount so fullscreen toggle preserves exact bars & zoom
            if (barsRef.current.length > 0) {
                let currentRange: LogicalRange | null = null;
                try {
                    currentRange = chart.timeScale().getVisibleLogicalRange();
                } catch {}
                snapshotRef.current = {
                    key: cacheKey,
                    bars: barsRef.current,
                    range: currentRange,
                    hasMoreHistory: hasMoreRef.current,
                    source: metaRef.current.source,
                    marketStatus: metaRef.current.marketStatus
                };
            }
            abortCtrl.abort();
            controlsRef.current = null;
            ro.disconnect();
            chart.unsubscribeCrosshairMove(onCrosshair);
            chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
            chart.remove();
            chartRef.current = null;
            mainSeriesRef.current = null;
            volSeriesRef.current = null;
            ema7Ref.current = null;
            ema21Ref.current = null;
            slLineRef.current = null;
            tpLineRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asset.symbol, timeframe, reloadNonce]);

    // Trigger clean chart resize whenever fullscreen mode toggles
    useEffect(() => {
        const syncSize = () => {
            const c = containerRef.current;
            const ch = chartRef.current;
            if (!c || !ch) return;
            const w = Math.floor(c.clientWidth);
            const h = Math.floor(c.clientHeight);
            if (w > 120 && h > 120) {
                ch.resize(w, h);
            }
            window.dispatchEvent(new Event('resize'));
        };
        const rafId = window.requestAnimationFrame(syncSize);
        const timerId = window.setTimeout(syncSize, 80);
        return () => {
            window.cancelAnimationFrame(rafId);
            window.clearTimeout(timerId);
        };
    }, [isFullscreen]);

    // 2. Switch cleanly between Candlesticks & Area/Line preserving loaded history & zoom
    useEffect(() => {
        const chart = chartRef.current;
        if (!chart) return;
        const prevRange = chart.timeScale().getVisibleLogicalRange();
        if (mainSeriesRef.current) {
            try {
                chart.removeSeries(mainSeriesRef.current);
            } catch {}
            slLineRef.current = null;
            tpLineRef.current = null;
        }
        const minMove = Number((1 / Math.pow(10, Math.min(5, asset.decimals))).toFixed(5));
        const priceFormat = {
            type: 'price' as const,
            precision: Math.min(5, asset.decimals),
            minMove
        };
        mainSeriesRef.current =
            chartMode === 'CANDLE'
                ? chart.addSeries(CandlestickSeries, {
                      ...candleColors(),
                      borderVisible: false,
                      priceFormat
                  })
                : chart.addSeries(AreaSeries, {
                      ...areaColors(),
                      lineWidth: 2,
                      priceFormat
                  });
        if (barsRef.current.length > 0) {
            applySeriesData(barsRef.current, chartMode);
            syncSlTpLines();
            if (prevRange) chart.timeScale().setVisibleLogicalRange(prevRange);
        }
    }, [applySeriesData, asset.decimals, chartMode, syncSlTpLines]);

    // Recolour the live chart on a tone change: same chart, data, zoom and position
    const theme = useSettingsStore((s) => s.theme);
    useEffect(() => {
        const chart = chartRef.current;
        if (!chart) return;
        const range = chart.timeScale().getVisibleLogicalRange();
        chart.applyOptions(chartFrameColors());
        mainSeriesRef.current?.applyOptions(
            modeRef.current === 'CANDLE' ? candleColors() : areaColors()
        );
        ema7Ref.current?.applyOptions({ color: themeColor('cat-1') });
        ema21Ref.current?.applyOptions({ color: themeColor('cat-2') });
        if (barsRef.current.length > 0) {
            applySeriesData(barsRef.current, modeRef.current);
            syncSlTpLines();
            if (range) chart.timeScale().setVisibleLogicalRange(range);
        }
        // Runs only when the tone changes; the mount effect already uses the current colours
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [theme]);

    // 3. Keep SL & TP horizontal lines synchronized
    useEffect(() => {
        syncSlTpLines();
    }, [syncSlTpLines]);

    // 4. Real-time Binance WebSocket tick updates on last candle (Crypto 24/7 — zero scroll jump!)
    useEffect(() => {
        if (asset.category !== 'CRYPTO') return;
        const base = asset.symbol
            .toUpperCase()
            .replace(/\/(USD|USDT|EUR)$/i, '')
            .replace(/USDT$/i, '');
        const stepSec = TRADE_INTERVAL_SECONDS[timeframe];

        return subscribeTradeBinanceWs((tick) => {
            if (tick.symbol?.toUpperCase() !== base || !Number.isFinite(tick.price) || tick.price <= 0) {
                return;
            }
            const bars = barsRef.current;
            const main = mainSeriesRef.current;
            if (!main || bars.length === 0) return;

            const lastIdx = bars.length - 1;
            const last = bars[lastIdx];
            const nowSec = Math.floor(Date.now() / 1000);
            const bucket = Math.floor(nowSec / stepSec) * stepSec;

            let updated: TradeCandle;
            if (bucket <= last.time) {
                updated = {
                    ...last,
                    high: Math.max(last.high, tick.price),
                    low: Math.min(last.low, tick.price),
                    close: tick.price
                };
                bars[lastIdx] = updated;
            } else {
                updated = {
                    time: bucket,
                    open: last.close,
                    high: Math.max(last.close, tick.price),
                    low: Math.min(last.close, tick.price),
                    close: tick.price,
                    volume: 0
                };
                bars.push(updated);
            }

            try {
                if (modeRef.current === 'CANDLE') {
                    (main as ISeriesApi<'Candlestick'>).update({
                        time: updated.time as UTCTimestamp,
                        open: updated.open,
                        high: updated.high,
                        low: updated.low,
                        close: updated.close
                    });
                } else {
                    (main as ISeriesApi<'Area'>).update({
                        time: updated.time as UTCTimestamp,
                        value: updated.close
                    });
                }
            } catch {
                // ignore out-of-order edge update
            }

            const changeAbs = (tick.price * tick.change24h) / 100;
            onStatsChange({
                price: tick.price,
                high: tick.high24h > 0 ? tick.high24h : updated.high,
                low: tick.low24h > 0 ? tick.low24h : updated.low,
                changePct: tick.change24h,
                changeAbs
            });
        });
    }, [asset.category, asset.symbol, onStatsChange, timeframe]);

    return (
        <div
            className={`relative w-full rounded-xl bg-bg border border-line overflow-hidden ${
                isFullscreen ? 'flex-1 min-h-[260px]' : 'h-[360px]'
            }`}
        >
            {/* Always-mounted lightweight-charts v5 canvas — ZERO blocking overlays */}
            <div ref={containerRef} className="w-full h-full" />

            {/* Interactive OHLCV Crosshair HUD */}
            {crosshair && (
                <div className="pointer-events-none absolute top-2 left-2.5 z-10 px-2.5 py-1 rounded-lg bg-surface border border-line text-[10px] font-mono text-muted flex items-center flex-wrap gap-x-2.5 gap-y-0.5 tabular-nums">
                    <span className="text-text font-bold">
                        {formatCrosshairTime(crosshair.time, timeframe)}
                    </span>
                    <span>
                        O <strong className="text-text">{crosshair.open.toFixed(asset.decimals)}</strong>
                    </span>
                    <span>
                        H <strong className="text-positive">{crosshair.high.toFixed(asset.decimals)}</strong>
                    </span>
                    <span>
                        L <strong className="text-negative">{crosshair.low.toFixed(asset.decimals)}</strong>
                    </span>
                    <span>
                        C <strong className="text-text">{crosshair.close.toFixed(asset.decimals)}</strong>
                    </span>
                    <span>
                        Vol <strong className="text-text">{formatCompactVol(crosshair.volume)}</strong>
                    </span>
                </div>
            )}

            {/* Non-blocking subtle EMA legend */}
            {!crosshair && (
                <div className="pointer-events-none absolute top-2 left-2.5 z-10 flex items-center gap-2.5 text-[9.5px] font-mono text-muted">
                    <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-0.5 bg-cat-1 inline-block" />
                        EMA 7
                    </span>
                    <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-0.5 bg-cat-2 inline-block" />
                        EMA 21
                    </span>
                </div>
            )}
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
    onLivePriceTick?: (price: number) => void;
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
    const [timeframe, setTimeframe] = useState<TradeTimeframe>('1h');
    const [chartMode, setChartMode] = useState<ChartMode>('CANDLE');
    const [reloadNonce, setReloadNonce] = useState<number>(0);
    const [isChartFullscreen, setIsChartFullscreen] = useState<boolean>(false);
    const chartSnapshotRef = useRef<ChartSnapshot | null>(null);

    // Lock body scroll & listen for Escape while Trade chart is fullscreen
    useEffect(() => {
        if (!isChartFullscreen) return;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) {
                setIsChartFullscreen(false);
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.body.style.overflow = prevOverflow;
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [isChartFullscreen]);

    const [stats, setStats] = useState({
        price: selectedAsset.price,
        high: selectedAsset.dayHigh,
        low: selectedAsset.dayLow,
        changePct: selectedAsset.changePct,
        changeAbs: (selectedAsset.price * selectedAsset.changePct) / 100
    });

    const [meta, setMeta] = useState<ChartMeta>({
        source: selectedAsset.category === 'CRYPTO' ? 'binance' : 'yahoo',
        marketStatus: getMarketStatusInfo(selectedAsset.category).status,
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

    // Sync header stats cleanly whenever selectedAsset changes or hydrates from batch quotes
    useEffect(() => {
        setStats((prev) => ({
            price: selectedAsset.price > 0 ? selectedAsset.price : prev.price,
            high: selectedAsset.dayHigh > 0 ? selectedAsset.dayHigh : prev.high,
            low: selectedAsset.dayLow > 0 ? selectedAsset.dayLow : prev.low,
            changePct: selectedAsset.price > 0 ? selectedAsset.changePct : prev.changePct,
            changeAbs:
                selectedAsset.price > 0
                    ? (selectedAsset.price * selectedAsset.changePct) / 100
                    : prev.changeAbs
        }));
    }, [
        selectedAsset.price,
        selectedAsset.dayHigh,
        selectedAsset.dayLow,
        selectedAsset.changePct
    ]);

    // Reset stats immediately on switching symbol so old BTC price never flashes on SPX
    useEffect(() => {
        setStats({
            price: selectedAsset.price > 0 ? selectedAsset.price : 0,
            high: selectedAsset.dayHigh > 0 ? selectedAsset.dayHigh : 0,
            low: selectedAsset.dayLow > 0 ? selectedAsset.dayLow : 0,
            changePct: selectedAsset.price > 0 ? selectedAsset.changePct : 0,
            changeAbs:
                selectedAsset.price > 0
                    ? (selectedAsset.price * selectedAsset.changePct) / 100
                    : 0
        });
    }, [selectedAsset.symbol]);

    const parsedSl = parseOptionalTradeNumber(stopLossStr);
    const parsedTp = parseOptionalTradeNumber(takeProfitStr);
    const isUp = stats.changePct >= 0;
    const badge = getHeaderBadge(
        meta.source,
        meta.marketStatus,
        meta.barCount,
        meta.isLoadingInitial,
        selectedAsset.category === 'CRYPTO' && isTradeWsConnected()
    );

    const badgeToneClass =
        badge.tone === 'emerald'
            ? 'bg-raised border-muted/50 text-text'
            : badge.tone === 'amber'
            ? 'bg-raised border-muted/50 text-text'
            : badge.tone === 'rose'
            ? 'bg-negative/[0.06] border-negative/30 text-negative'
            : 'bg-raised border-line text-text';

    const handleStatsFromChart = useCallback(
        (next: { price: number; high: number; low: number; changePct: number; changeAbs: number }) => {
            setStats(next);
            if (next.price > 0) onLivePriceTick?.(next.price);
        },
        [onLivePriceTick]
    );

    const chartSection = (
        <section
            className={
                isChartFullscreen
                    ? 'w-full flex-1 min-h-0 rounded-2xl bg-bg border border-line p-3.5 sm:p-5 flex flex-col gap-3 overflow-hidden text-text select-none'
                    : 'w-full min-w-0 rounded-xl bg-surface border border-line p-4 sm:p-5 flex flex-col justify-between gap-4'
            }
        >
            {/* TOP ROW: Title + Honest Status Badge + Quick Ticker Chips + Fullscreen Toggle */}
            <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
                <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-xs font-mono font-bold uppercase tracking-wider text-text">
                        LIVE TRADING CHART TERMINAL
                    </h1>

                    <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[9px] font-mono font-black uppercase ${badgeToneClass}`}
                    >
                        <span
                            className={`w-1.5 h-1.5 rounded-full ${
                                badge.tone === 'emerald'
                                    ? 'bg-primary animate-pulse'
                                    : badge.tone === 'amber'
                                    ? 'bg-primary'
                                    : badge.tone === 'rose'
                                    ? 'bg-negative'
                                    : 'bg-muted'
                            }`}
                        />
                        <span>{badge.label}</span>
                        {badge.tone === 'rose' && (
                            <button
                                type="button"
                                onClick={() => setReloadNonce((n) => n + 1)}
                                className="ml-1 hover:text-text cursor-pointer"
                                title="Riprova caricamento candele"
                            >
                                <RefreshCw className="w-2.5 h-2.5" />
                            </button>
                        )}
                    </span>

                    {meta.barCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-bg border border-line text-[9px] font-mono text-muted tabular-nums">
                            <Database className="w-2.5 h-2.5 text-text" />
                            <span>{meta.barCount} barre</span>
                        </span>
                    )}

                    {meta.isLoadingMore && (
                        <span className="text-[9px] font-mono text-text animate-pulse">
                            Caricamento storico...
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {quickChips.map((chip) => {
                        const active = selectedAsset.symbol.toUpperCase() === chip.toUpperCase();
                        return (
                            <button
                                key={chip}
                                type="button"
                                onClick={() => onQuickSelectSymbol(chip)}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border transition cursor-pointer shrink-0 ${
                                    active
                                        ? 'bg-raised border-muted/50 text-text'
                                        : 'bg-bg border-line text-muted hover:text-text'
                                }`}
                            >
                                {chip}
                            </button>
                        );
                    })}

                    <button
                        type="button"
                        onClick={() => setIsChartFullscreen((v) => !v)}
                        title={isChartFullscreen ? 'Riduci grafico (Esc)' : 'Espandi grafico'}
                        aria-label={isChartFullscreen ? 'Riduci grafico' : 'Espandi grafico'}
                        className={`ml-1 h-7 px-2 rounded-lg border text-[10px] font-mono font-bold inline-flex items-center gap-1.5 transition cursor-pointer active:scale-95 shrink-0 ${
                            isChartFullscreen
                                ? 'bg-raised hover:bg-raised border-muted/50 text-text'
                                : 'bg-bg hover:bg-raised border-line hover:border-muted/50 text-muted hover:text-text'
                        }`}
                    >
                        {isChartFullscreen ? (
                            <>
                                <Minimize2 className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Riduci</span>
                            </>
                        ) : (
                            <Maximize2 className="w-3.5 h-3.5" />
                        )}
                    </button>
                </div>
            </div>

            {/* ASSET HEADER: Clickable Ticker Picker + Real Price + High/Low */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                        <button
                            type="button"
                            onClick={onOpenAssetPicker}
                            className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-bg hover:bg-raised border border-line hover:border-muted/50 transition cursor-pointer group"
                            title="Cambia strumento, mercato o paese"
                        >
                            <span className="w-5 h-5 rounded-full bg-primary text-on-primary font-mono font-black text-[10px] flex items-center justify-center shrink-0">
                                {getAssetMonogram(selectedAsset)}
                            </span>
                            <span className="text-sm font-extrabold text-text tracking-tight font-mono">
                                {selectedAsset.symbol}
                            </span>
                            <ChevronDown className="w-3.5 h-3.5 text-text group-hover:translate-y-0.5 transition-transform shrink-0" />
                        </button>

                        <span className="text-xs text-muted truncate">
                            • {selectedAsset.name}
                        </span>
                        <span className="hidden md:inline-block px-1.5 py-0.5 rounded bg-raised/50 text-[9px] font-mono text-muted uppercase">
                            {selectedAsset.exchangeOrCountry}
                        </span>
                    </div>

                    <div className="flex items-baseline gap-2.5 mt-1.5 font-mono tabular-nums flex-wrap">
                        <span className="text-2xl sm:text-[32px] leading-none font-extrabold text-text tracking-tight">
                            {stats.price > 0
                                ? formatAssetQuote(
                                      stats.price,
                                      selectedAsset.decimals,
                                      selectedAsset.unit
                                  )
                                : '—'}
                        </span>
                        {stats.price > 0 &&
                            selectedAsset.unit &&
                            selectedAsset.unit !== '%' &&
                            unitToIsoCode(selectedAsset.unit) !== preferredCurrency.code && (
                                <span className="text-xs font-mono font-bold text-text tabular-nums">
                                    ≈{' '}
                                    {formatCurrency(stats.price, {
                                        fromCurrency: unitToIsoCode(selectedAsset.unit),
                                        includeSign: false
                                    })}
                                </span>
                            )}
                        {stats.price > 0 && (
                            <span
                                className={`text-xs sm:text-sm font-bold ${
                                    isUp ? 'text-positive' : 'text-negative'
                                }`}
                            >
                                {isUp ? '+' : ''}
                                {stats.changePct.toFixed(2)}% ({isUp ? '+' : '-'}
                                {formatAssetQuote(
                                    Math.abs(stats.changeAbs),
                                    selectedAsset.decimals,
                                    selectedAsset.unit
                                )}
                                )
                            </span>
                        )}
                    </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-x-4 gap-y-0.5 text-[11px] font-mono tabular-nums shrink-0">
                    <div className="text-muted">
                        {meta.marketStatus === 'open' ? '24h High:' : 'Max Seduta:'}{' '}
                        <strong className="text-text">
                            {stats.high > 0
                                ? formatAssetQuote(stats.high, selectedAsset.decimals, selectedAsset.unit)
                                : '—'}
                        </strong>
                    </div>
                    <div className="text-muted">
                        {meta.marketStatus === 'open' ? '24h Low:' : 'Min Seduta:'}{' '}
                        <strong className="text-text">
                            {stats.low > 0
                                ? formatAssetQuote(stats.low, selectedAsset.decimals, selectedAsset.unit)
                                : '—'}
                        </strong>
                    </div>
                    <div className="text-muted">
                        Volume:{' '}
                        <strong className="text-text">{selectedAsset.volumeDisplay}</strong>
                    </div>
                </div>
            </div>

            {/* TOOLBAR: 1m..ALL + Zoom (+/-) + Torna al live + Linea/Candele */}
            <div className="flex items-center justify-between gap-2 flex-wrap pt-1.5 border-t border-line">
                <div className="flex items-center gap-1 font-mono overflow-x-auto no-scrollbar max-w-full">
                    {TIMEFRAMES.map((tf) => (
                        <button
                            key={tf}
                            type="button"
                            onClick={() => setTimeframe(tf)}
                            className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border transition cursor-pointer shrink-0 ${
                                timeframe === tf
                                    ? 'bg-raised border-muted/50 text-text'
                                    : 'bg-bg border-line text-muted hover:text-text'
                            }`}
                        >
                            {tf}
                        </button>
                    ))}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-bg border border-line font-mono">
                        <button
                            type="button"
                            onClick={() => controlsRef.current?.zoomIn()}
                            className="p-1.5 rounded-md text-muted hover:text-text hover:bg-raised transition cursor-pointer"
                            title="Zoom avanti (+)"
                            aria-label="Zoom avanti"
                        >
                            <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={() => controlsRef.current?.zoomOut()}
                            className="p-1.5 rounded-md text-muted hover:text-text hover:bg-raised transition cursor-pointer"
                            title="Zoom indietro (-)"
                            aria-label="Zoom indietro"
                        >
                            <ZoomOut className="w-3.5 h-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={() => controlsRef.current?.scrollToLive()}
                            className={`px-2 py-1 rounded-md text-[10px] font-bold inline-flex items-center gap-1 transition cursor-pointer border ${
                                meta.isViewingHistory
                                    ? 'bg-raised border-muted/50 text-text animate-pulse'
                                    : 'border-transparent text-muted hover:text-text hover:bg-raised'
                            }`}
                            title="Torna all'ultima candela"
                        >
                            <FastForward className="w-3 h-3" />
                            <span>Torna al live</span>
                        </button>
                    </div>

                    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-bg border border-line font-mono">
                        <button
                            type="button"
                            onClick={() => setChartMode('LINE')}
                            className={`px-2 py-1 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 transition cursor-pointer border ${
                                chartMode === 'LINE'
                                    ? 'bg-raised border-muted/50 text-text'
                                    : 'border-transparent text-muted hover:text-text'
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
                                    ? 'bg-raised border-muted/50 text-text'
                                    : 'border-transparent text-muted hover:text-text'
                            }`}
                        >
                            <CandlestickChart className="w-3.5 h-3.5" />
                            <span>Candele</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* ALWAYS-MOUNTED KEYED LIGHTWEIGHT-CHARTS CANVAS */}
            <KeyedBrokerCanvas
                key={`${selectedAsset.symbol}-${timeframe}`}
                asset={selectedAsset}
                timeframe={timeframe}
                chartMode={chartMode}
                reloadNonce={reloadNonce}
                isFullscreen={isChartFullscreen}
                snapshotRef={chartSnapshotRef}
                stopLoss={parsedSl}
                takeProfit={parsedTp}
                controlsRef={controlsRef}
                onMetaChange={setMeta}
                onStatsChange={handleStatsFromChart}
            />

            {/* SINGLE SET OF DIRECTIONAL BUTTONS BELOW CHART (Hidden in fullscreen to maximize chart height) */}
            {!isChartFullscreen && (
            <div className="grid grid-cols-2 gap-3">
                <button
                    type="button"
                    onClick={() => onSelectDirection('LONG')}
                    className={`h-12 rounded-xl font-sans font-extrabold text-xs sm:text-sm tracking-wider uppercase flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98] border ${
                        direction === 'LONG'
                            ? 'bg-positive hover:bg-positive/90 text-on-primary border-positive'
                            : 'bg-positive/[0.06] hover:bg-raised text-positive border-positive/30'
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
                            ? 'bg-negative hover:bg-negative/90 text-on-primary border-negative'
                            : 'bg-negative/[0.06] hover:bg-raised text-negative border-negative/30'
                    }`}
                >
                    <TrendingDown className="w-4 h-4" />
                    <span>SHORT (SELL)</span>
                </button>
            </div>
            )}

            {/* BOTTOM QUICK TOOLS STRIP: OPEN POSITIONS + VOICE-TO-TRADE + CARICA SCREENSHOT */}
            {!isChartFullscreen && (
            <div className="pt-3 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[11px] font-mono">
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                        OPEN POSITIONS &amp; QUICK TOOLS
                    </span>
                    <span className="text-muted hidden sm:inline">|</span>
                    <span className="text-muted">
                        Posizioni Aperte:{' '}
                        <strong className="text-text">{openPositionsCount}</strong>
                        {openPositionSummary ? (
                            <span className="text-muted ml-1.5">({openPositionSummary})</span>
                        ) : null}
                    </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] text-muted hidden sm:inline">Strumenti:</span>
                    <button
                        type="button"
                        onClick={onVoiceToggle}
                        disabled={isProcessingVoice}
                        className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-bold uppercase inline-flex items-center gap-1.5 transition cursor-pointer ${
                            isListening
                                ? 'bg-negative/[0.06] border-negative/30 text-negative animate-pulse'
                                : 'bg-bg hover:bg-raised border-line hover:border-muted/50 text-text hover:text-text'
                        }`}
                    >
                        <Mic className="w-3.5 h-3.5 text-text" />
                        <span>
                            {isListening
                                ? 'STOP VOCE'
                                : isProcessingVoice
                                ? 'ANALISI...'
                                : 'VOICE-TO-TRADE'}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={onTriggerScreenshot}
                        disabled={isUploadingOcr}
                        className="px-2.5 py-1.5 rounded-lg bg-bg hover:bg-raised border border-line hover:border-muted/50 text-[10px] font-bold uppercase text-text hover:text-text inline-flex items-center gap-1.5 transition cursor-pointer"
                    >
                        <Camera className="w-3.5 h-3.5 text-text" />
                        <span>{isUploadingOcr ? 'OCR...' : 'CARICA SCREENSHOT'}</span>
                    </button>

                    {screenshotPreview && (
                        <button
                            type="button"
                            onClick={onClearScreenshot}
                            className="p-1 rounded-md bg-negative/[0.06] border border-negative/30 text-negative hover:text-text cursor-pointer"
                            title="Rimuovi screenshot"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    )}
                </div>
            </div>
            )}
        </section>
    );

    if (isChartFullscreen && typeof document !== 'undefined') {
        return createPortal(
            <div className="fixed inset-0 z-[9990] bg-bg p-3 sm:p-4 flex flex-col animate-in fade-in duration-150">
                {chartSection}
            </div>,
            document.body
        );
    }

    return chartSection;
};

export default TradeLiveChartCard;
