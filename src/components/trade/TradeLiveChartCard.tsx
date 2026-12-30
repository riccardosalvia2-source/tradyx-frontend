// ============================================================================
// TRADYX LIVE CHART (src/components/trade/TradeLiveChartCard.tsx)
// Always-mounted lightweight-charts canvas, keyed by symbol and interval.
// Candles or line, zoom, older history on the left edge, back to live, values
// under the cursor, EMA 7 and 21, volume, stop loss and take profit lines.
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
    CandlestickChart,
    LineChart as LineChartIcon,
    Mic,
    Camera,
    X,
    ChevronDown,
    ZoomIn,
    ZoomOut,
    FastForward,
    Maximize2,
    Minimize2
} from 'lucide-react';
import { areaColors, candleColors, chartFrameColors, chartLocalization, emaColors, volumeColor } from '../../lib/chartTheme';
import { attachFastZoom, zoomChart, ZOOM_BUTTON_FACTOR } from '../../lib/chartZoom';
import { themeColor } from '../../lib/theme';
import {
    AssetIcon,
    CARD_BUTTON,
    CARD_CLASS,
    formatPct,
    ICON_BUTTON,
    pillClass,
    Segmented,
    TEXT_LINK
} from '../ui/kit';
import { useSettingsStore } from '../../store/useSettingsStore';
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
    subscribeTradeBinanceWs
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

/** Shown name and spoken name, where they differ from the feed code */
const TIMEFRAME_LABELS: Partial<Record<TradeTimeframe, [string, string]>> = {
    '1m': ['1m', '1 minuto'],
    '1D': ['1G', '1 giorno'],
    '1W': ['1S', '1 settimana'],
    '1M': ['1M', '1 mese'],
    ALL: ['Tutto', 'Tutto lo storico']
};

const CHIP_LABELS: Record<string, string> = { SPX: 'S&P 500', NDX: 'NASDAQ' };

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

type FeedTone = 'live' | 'idle' | 'warn' | 'error';

const FEED_DOT: Record<FeedTone, string> = {
    live: 'bg-positive',
    idle: 'bg-muted',
    warn: 'bg-amber',
    error: 'bg-negative'
};

function getFeedStatus(
    source: TradeFeedSource,
    marketStatus: 'open' | 'closed',
    barCount: number,
    isLoading: boolean
): { label: string; tone: FeedTone } {
    if (isLoading && barCount === 0) return { label: 'Collegamento ai prezzi', tone: 'idle' };
    if (source === 'error' || barCount === 0) return { label: 'Grafico non disponibile', tone: 'error' };
    if (source === 'cache') return { label: 'Ultimi prezzi salvati', tone: 'warn' };
    if (marketStatus === 'closed') return { label: 'Ultima seduta', tone: 'idle' };
    return { label: 'Prezzi in tempo reale', tone: 'live' };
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
                fontFamily: 'Inter, ui-sans-serif, sans-serif',
                fontSize: 12
            },
            grid: frame.grid,
            localization: chartLocalization(Math.min(5, asset.decimals)),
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
            handleScale: { axisPressedMouseMove: true }
        });
        const detachFastZoom = attachFastZoom(chart, container);

        chartRef.current = chart;

        const volSeries = chart.addSeries(HistogramSeries, {
            priceFormat: { type: 'volume' },
            priceScaleId: 'vol',
            priceLineVisible: false,
            lastValueVisible: false
        });
        chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
        volSeriesRef.current = volSeries;

        ema7Ref.current = chart.addSeries(LineSeries, {
            color: emaColors().fast,
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false
        });
        ema21Ref.current = chart.addSeries(LineSeries, {
            color: emaColors().slow,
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
            // At the live edge the last candle stays put, in history the centre does
            zoomIn: () => zoomChart(chart, ZOOM_BUTTON_FACTOR, viewingHistoryRef.current ? 0.5 : 1),
            zoomOut: () => zoomChart(chart, 1 / ZOOM_BUTTON_FACTOR, viewingHistoryRef.current ? 0.5 : 1),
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
            detachFastZoom();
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
        ema7Ref.current?.applyOptions({ color: emaColors().fast });
        ema21Ref.current?.applyOptions({ color: emaColors().slow });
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
            className={`relative w-full overflow-hidden flex-1 ${
                isFullscreen ? 'min-h-[260px]' : 'min-h-[320px] md:min-h-[440px]'
            }`}
        >
            {/* Always mounted: nothing covers or blocks the chart */}
            <div ref={containerRef} className="absolute inset-0" />

            {crosshair && (
                <div className="pointer-events-none absolute top-1 left-1 z-10 max-w-[calc(100%-80px)] px-3 py-1.5 rounded-lg bg-raised text-xs text-muted flex items-center flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                    <span className="text-text font-semibold">
                        {formatCrosshairTime(crosshair.time, timeframe)}
                    </span>
                    {(
                        [
                            ['Apertura', crosshair.open],
                            ['Massimo', crosshair.high],
                            ['Minimo', crosshair.low],
                            ['Chiusura', crosshair.close]
                        ] as const
                    ).map(([label, value]) => (
                        <span key={label}>
                            {label}{' '}
                            <span className="text-text">{formatAssetQuote(value, asset.decimals)}</span>
                        </span>
                    ))}
                    <span>
                        Volume <span className="text-text">{formatCompactVol(crosshair.volume)}</span>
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
    const feed = getFeedStatus(
        meta.source,
        meta.marketStatus,
        meta.barCount,
        meta.isLoadingInitial
    );
    const marketText =
        selectedAsset.category === 'CRYPTO'
            ? 'mercato aperto 24 ore'
            : meta.marketStatus === 'open'
            ? 'mercato aperto'
            : 'mercato chiuso';
    const isOpenMarket = meta.marketStatus === 'open';
    const quote = (value: number, unit?: string) =>
        value > 0 ? formatAssetQuote(value, selectedAsset.decimals, unit) : '—';
    const priceText = quote(stats.price, selectedAsset.unit);
    const changeSign = isUp ? '+' : '−';

    const handleStatsFromChart = useCallback(
        (next: { price: number; high: number; low: number; changePct: number; changeAbs: number }) => {
            setStats(next);
            if (next.price > 0) onLivePriceTick?.(next.price);
        },
        [onLivePriceTick]
    );

    const chartSection = (
        <section
            aria-label="Grafico"
            className={`${CARD_CLASS} flex-1 flex flex-col gap-4 md:gap-5 ${
                isChartFullscreen ? 'min-h-0 overflow-y-auto' : ''
            }`}
        >
            {/* Quick markets and full screen */}
            <div className="flex items-start justify-between gap-2.5">
                <div className="flex gap-2 overflow-x-auto no-scrollbar min-w-0 md:flex-wrap">
                    {quickChips.map((chip) => {
                        const isActive = selectedAsset.symbol.toUpperCase() === chip.toUpperCase();
                        return (
                            <button
                                key={chip}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() => onQuickSelectSymbol(chip)}
                                className={`${pillClass(isActive, true)} md:!h-9 md:!px-3`}
                            >
                                {CHIP_LABELS[chip] || chip}
                            </button>
                        );
                    })}
                </div>
                <button
                    type="button"
                    onClick={() => setIsChartFullscreen((v) => !v)}
                    title={isChartFullscreen ? 'Riduci grafico (Esc)' : 'Espandi grafico'}
                    aria-label={isChartFullscreen ? 'Riduci grafico' : 'Espandi grafico'}
                    className={`${ICON_BUTTON} md:!w-9 md:!h-9`}
                >
                    {isChartFullscreen ? (
                        <Minimize2 className="w-4 h-4" />
                    ) : (
                        <Maximize2 className="w-4 h-4" />
                    )}
                </button>
            </div>

            {/* Asset and price */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                <div className="flex items-center gap-3.5 min-w-0 max-w-full">
                    <AssetIcon symbol={selectedAsset.symbol} size="lg" />
                    <div className="min-w-0">
                        <button
                            type="button"
                            onClick={onOpenAssetPicker}
                            title="Cambia asset, mercato o paese"
                            className="max-w-full min-h-[44px] md:min-h-0 inline-flex items-center gap-2 text-lg font-semibold tracking-[-0.01em] cursor-pointer hover:text-link"
                        >
                            <span className="truncate">{selectedAsset.symbol}</span>
                            <ChevronDown className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                        </button>
                        <p
                            className="text-sm text-muted truncate"
                            title={selectedAsset.exchangeOrCountry.replace(' • ', ', ')}
                        >
                            {selectedAsset.name}, {marketText}
                        </p>
                    </div>
                </div>

                <div className="md:text-right tabular-nums">
                    <div className="text-[28px] md:text-[32px] leading-tight font-semibold tracking-[-0.03em]">
                        {priceText}
                    </div>
                    {stats.price > 0 && (
                        <div className="text-[15px]">
                            <span
                                className={`font-medium ${isUp ? 'text-positive' : 'text-negative'}`}
                            >
                                {changeSign}
                                {quote(Math.abs(stats.changeAbs)).replace('—', '0,00')} (
                                {formatPct(stats.changePct, 2)})
                            </span>
                            {selectedAsset.unit &&
                                selectedAsset.unit !== '%' &&
                                unitToIsoCode(selectedAsset.unit) !== preferredCurrency.code && (
                                    <span className="ml-2 text-sm text-muted">
                                        circa{' '}
                                        {formatCurrency(stats.price, {
                                            fromCurrency: unitToIsoCode(selectedAsset.unit),
                                            includeSign: false
                                        })}
                                    </span>
                                )}
                        </div>
                    )}
                </div>
            </div>

            {/* High, low, volume and legend */}
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                <dl className="flex flex-wrap gap-x-6 md:gap-x-9 gap-y-2 text-sm tabular-nums">
                    {[
                        [isOpenMarket ? 'Massimo 24h' : 'Massimo seduta', quote(stats.high)],
                        [isOpenMarket ? 'Minimo 24h' : 'Minimo seduta', quote(stats.low)],
                        ['Volume 24h', selectedAsset.volumeDisplay]
                    ].map(([label, value]) => (
                        <div key={label}>
                            <dt className="text-muted">{label}</dt>
                            <dd className="font-medium">{value}</dd>
                        </div>
                    ))}
                </dl>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
                    <span className="inline-flex items-center gap-2" role="status">
                        <span className={`w-1.5 h-1.5 rounded-full ${FEED_DOT[feed.tone]}`} />
                        <span title={meta.barCount > 0 ? `${meta.barCount} candele caricate` : undefined}>
                            {meta.isLoadingMore ? 'Carico altre candele' : feed.label}
                        </span>
                        {feed.tone === 'error' && (
                            <button
                                type="button"
                                onClick={() => setReloadNonce((n) => n + 1)}
                                className={TEXT_LINK}
                            >
                                Riprova
                            </button>
                        )}
                    </span>
                    <span className="inline-flex items-center gap-2">
                        <span className="w-4 h-[3px] rounded bg-blue" />
                        EMA 7
                    </span>
                    <span className="inline-flex items-center gap-2">
                        <span className="w-4 h-[3px] rounded bg-amber" />
                        EMA 21
                    </span>
                </div>
            </div>

            {/* Interval, zoom and chart type */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
                <Segmented
                    on="card"
                    label="Intervallo"
                    options={TIMEFRAMES.map((tf) => ({
                        id: tf,
                        label: TIMEFRAME_LABELS[tf]?.[0] || tf,
                        name: TIMEFRAME_LABELS[tf]?.[1] || tf
                    }))}
                    value={timeframe}
                    onChange={(tf) => setTimeframe(tf as TradeTimeframe)}
                />
                <div className="flex items-center gap-2">
                    {meta.isViewingHistory && (
                        <button
                            type="button"
                            onClick={() => controlsRef.current?.scrollToLive()}
                            title="Torna all'ultima candela"
                            className={CARD_BUTTON}
                        >
                            <FastForward className="w-4 h-4" aria-hidden="true" />
                            Torna al live
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => controlsRef.current?.zoomOut()}
                        className={ICON_BUTTON}
                        title="Zoom indietro"
                        aria-label="Zoom indietro"
                    >
                        <ZoomOut className="w-[18px] h-[18px]" />
                    </button>
                    <button
                        type="button"
                        onClick={() => controlsRef.current?.zoomIn()}
                        className={ICON_BUTTON}
                        title="Zoom avanti"
                        aria-label="Zoom avanti"
                    >
                        <ZoomIn className="w-[18px] h-[18px]" />
                    </button>
                    {(
                        [
                            ['LINE', 'Linea', LineChartIcon],
                            ['CANDLE', 'Candele', CandlestickChart]
                        ] as const
                    ).map(([mode, label, Icon]) => (
                        <button
                            key={mode}
                            type="button"
                            onClick={() => setChartMode(mode)}
                            title={label}
                            aria-label={label}
                            aria-pressed={chartMode === mode}
                            className={`${ICON_BUTTON} ${
                                chartMode === mode
                                    ? '!bg-primary !text-on-primary hover:!bg-primary/90'
                                    : ''
                            }`}
                        >
                            <Icon className="w-[18px] h-[18px]" />
                        </button>
                    ))}
                </div>
            </div>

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

            {/* Open positions, voice and screenshot */}
            {!isChartFullscreen && (
                <div className="pt-4 border-t border-line flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-muted">
                        Posizioni aperte:{' '}
                        <strong className="font-semibold text-text">{openPositionsCount}</strong>
                        {openPositionsCount > 0 && openPositionSummary && `, ${openPositionSummary}`}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={onVoiceToggle}
                            disabled={isProcessingVoice}
                            className={`${CARD_BUTTON} ${isListening ? '!text-negative' : ''}`}
                        >
                            <Mic className="w-4 h-4" aria-hidden="true" />
                            {isListening
                                ? 'Ferma la dettatura'
                                : isProcessingVoice
                                ? 'Un momento…'
                                : 'Detta il trade'}
                        </button>
                        <button
                            type="button"
                            onClick={onTriggerScreenshot}
                            disabled={isUploadingOcr}
                            className={CARD_BUTTON}
                        >
                            <Camera className="w-4 h-4" aria-hidden="true" />
                            {isUploadingOcr ? 'Lettura…' : 'Carica screenshot'}
                        </button>
                        {screenshotPreview && (
                            <button
                                type="button"
                                onClick={onClearScreenshot}
                                className={ICON_BUTTON}
                                title="Rimuovi screenshot"
                                aria-label="Rimuovi screenshot"
                            >
                                <X className="w-4 h-4" />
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
