// ============================================================================
// TRADYX ATLAS — ISOLATED 1s LIVE MARKETS & BROKER TABLE (MEMOIZED LEAF)
// (src/components/atlas/LiveMarketsTable.tsx)
// Owns its own 1000ms tick interval, Binance WS overrides & CoinGecko/FX quotes
// so neither CountryDrilldownDrawer nor Recharts Macro charts re-render at 1Hz!
// ============================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
    Play,
    Pause,
    Search,
    TrendingUp,
    TrendingDown,
    CandlestickChart,
    Star,
    ArrowUpRight
} from 'lucide-react';
import { GlobalHub, AtlasLiveAsset, AtlasAssetCategory } from '../../types/atlas';
import { PreselectedTradeAsset } from '../../store/useAtlasTradeStore';
import {
    buildGlobalBaselineAssets,
    buildCountryLocalAssets,
    fetchPublicLiveQuotes,
    fetchCountryLiveQuotes,
    hydrateAssetsWithLiveQuotes,
    applyOneSecondTick,
    LIVE_POLL_INTERVAL_MS
} from '../../services/atlasMarketService';
import { marketWebSocketService, MarketTick } from '../../services/marketWebSocketService';
import { AtlasBrokerChartPanel } from './AtlasBrokerChartPanel';
import { useCurrency, unitToIsoCode } from '../../context/CurrencyContext';
import { isMarketOpenNow } from '../../lib/api-clients/marketHours';

interface LiveMarketsTableProps {
    hub: GlobalHub;
    onOpenAssetChart: (asset: AtlasLiveAsset) => void;
    onOpenInlineTrade?: (asset: AtlasLiveAsset) => void;
    onTradeFromAtlas?: (asset: PreselectedTradeAsset) => void;
    watchlist?: string[];
    onToggleWatchlist?: (symbol: string, meta?: Partial<PreselectedTradeAsset>) => boolean;
}

const MARKET_SUB_FILTERS: Array<{ id: AtlasAssetCategory; label: string }> = [
    { id: 'COUNTRY', label: 'Mercati del Paese' },
    { id: 'INDICES', label: 'Indici' },
    { id: 'STOCKS', label: 'Azioni' },
    { id: 'FOREX', label: 'Forex' },
    { id: 'BONDS', label: 'Bond' },
    { id: 'COMMODITIES', label: 'Commodities' },
    { id: 'CRYPTO', label: 'Crypto' },
    { id: 'ETF', label: 'ETF' }
];

const MiniSparkline: React.FC<{ data: number[]; isPositive: boolean }> = React.memo(
    ({ data, isPositive }) => {
        if (!data || data.length < 2) return null;
        const min = Math.min(...data);
        const max = Math.max(...data);
        const range = max - min || 1;
        const width = 80;
        const height = 28;

        const points = data
            .map((v, i) => {
                const px = 2 + (i / (data.length - 1)) * (width - 4);
                const py = height - 3 - ((v - min) / range) * (height - 6);
                return `${px.toFixed(1)},${py.toFixed(1)}`;
            })
            .join(' ');

        return (
            <svg
                width={width}
                height={height}
                viewBox={`0 0 ${width} ${height}`}
                preserveAspectRatio="none"
                className="w-20 h-7 block overflow-hidden shrink-0"
            >
                <polyline
                    fill="none"
                    stroke={isPositive ? '#10B981' : '#EF4444'}
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={points}
                />
            </svg>
        );
    }
);
MiniSparkline.displayName = 'MiniSparkline';

export const LiveMarketsTable: React.FC<LiveMarketsTableProps> = React.memo(
    ({ hub, onOpenAssetChart, onOpenInlineTrade, onTradeFromAtlas, watchlist = [], onToggleWatchlist }) => {
        const { currency, formatCurrency } = useCurrency();
        const [assetCategory, setAssetCategory] = useState<AtlasAssetCategory>('COUNTRY');
        const [assetSearch, setAssetSearch] = useState<string>('');
        const [isLiveRunning, setIsLiveRunning] = useState<boolean>(true);
        const [watchlistToast, setWatchlistToast] = useState<string | null>(null);
        const watchlistToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
        const [lastTickTime, setLastTickTime] = useState<string>(() =>
            new Date().toLocaleTimeString('it-IT', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            })
        );

        const [globalAssets, setGlobalAssets] = useState<AtlasLiveAsset[]>(() =>
            buildGlobalBaselineAssets()
        );
        const [localAssets, setLocalAssets] = useState<AtlasLiveAsset[]>(() =>
            buildCountryLocalAssets(hub)
        );
        const [selectedChartAssetId, setSelectedChartAssetId] = useState<string | null>(() => {
            const initialLocal = buildCountryLocalAssets(hub);
            return initialLocal[0]?.id ?? null;
        });
        const chartPanelTopRef = useRef<HTMLDivElement | null>(null);
        const wsOverridesRef = useRef<Record<string, { price: number; change24h: number }>>({});

        // Rebuild country local assets when hub changes and auto-focus its primary benchmark chart
        useEffect(() => {
            setAssetCategory('COUNTRY');
            setAssetSearch('');
            const rebuilt = buildCountryLocalAssets(hub);
            setLocalAssets(rebuilt);
            setSelectedChartAssetId(rebuilt[0]?.id ?? null);
        }, [hub]);

        // Subscribe to Binance WS & hydrate real multi-asset quotes immediately + every 30s
        useEffect(() => {
            let isMounted = true;
            marketWebSocketService.start();
            const unsub = marketWebSocketService.subscribe((tick: MarketTick) => {
                if (tick.symbol && tick.price > 0) {
                    wsOverridesRef.current[tick.symbol] = {
                        price: tick.price,
                        change24h: Number(tick.change24h.toFixed(2))
                    };
                }
            });

            const syncAllLiveQuotes = (force = false) => {
                fetchPublicLiveQuotes(force).then((snapshot) => {
                    if (!isMounted) return;
                    setGlobalAssets((prev) => hydrateAssetsWithLiveQuotes(prev, snapshot));
                    setLocalAssets((prev) => hydrateAssetsWithLiveQuotes(prev, snapshot));
                });

                const countrySyms = buildCountryLocalAssets(hub)
                    .filter((a) => a.category !== 'BONDS')
                    .map((a) => a.symbol);
                fetchCountryLiveQuotes(hub.iso2, countrySyms).then((countrySnap) => {
                    if (!isMounted || !countrySnap) return;
                    setLocalAssets((prev) => hydrateAssetsWithLiveQuotes(prev, countrySnap));
                });
            };

            syncAllLiveQuotes(true);
            const pollTimer = setInterval(() => syncAllLiveQuotes(true), LIVE_POLL_INTERVAL_MS);

            return () => {
                isMounted = false;
                unsub();
                clearInterval(pollTimer);
                if (watchlistToastTimerRef.current) {
                    clearTimeout(watchlistToastTimerRef.current);
                }
            };
        }, [hub]);

        // Isolated 1-second (1000ms) tick interval — ONLY re-renders this leaf component
        useEffect(() => {
            if (!isLiveRunning) return;
            const timer = setInterval(() => {
                const wsSnap = wsOverridesRef.current;
                setLocalAssets((prev) => applyOneSecondTick(prev, wsSnap));
                setGlobalAssets((prev) => applyOneSecondTick(prev, wsSnap));
                setLastTickTime(
                    new Date().toLocaleTimeString('it-IT', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit'
                    })
                );
            }, 1000);
            return () => clearInterval(timer);
        }, [isLiveRunning]);

        const displayedAssets = useMemo(() => {
            let pool: AtlasLiveAsset[];
            if (assetCategory === 'COUNTRY') {
                pool = localAssets;
            } else {
                const countryMatches = localAssets.filter((a) => a.category === assetCategory);
                const seen = new Set(countryMatches.map((a) => a.symbol.toUpperCase()));
                const globalMatches = globalAssets.filter(
                    (a) => a.category === assetCategory && !seen.has(a.symbol.toUpperCase())
                );
                // Prioritize country-specific instruments first, then fill with top global benchmarks if category is global (Commodities/Crypto/etc.)
                pool =
                    countryMatches.length >= 3
                        ? [...countryMatches, ...globalMatches.slice(0, 4)]
                        : [...countryMatches, ...globalMatches];
            }

            const q = assetSearch.trim().toLowerCase();
            if (!q) return pool;
            return pool.filter(
                (a) => a.symbol.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)
            );
        }, [assetCategory, localAssets, globalAssets, assetSearch]);

        // Auto-select the first instrument of the new category whenever category or hub changes
        useEffect(() => {
            if (displayedAssets.length === 0) return;
            const stillVisible = displayedAssets.some((a) => a.id === selectedChartAssetId);
            if (!stillVisible) {
                setSelectedChartAssetId(displayedAssets[0].id);
            }
        }, [assetCategory, hub.id, displayedAssets, selectedChartAssetId]);

        // Resolve live 1s asset object currently displayed in the full-width broker chart
        const selectedChartAsset = useMemo(() => {
            if (selectedChartAssetId) {
                const match =
                    displayedAssets.find((a) => a.id === selectedChartAssetId) ||
                    localAssets.find((a) => a.id === selectedChartAssetId) ||
                    globalAssets.find((a) => a.id === selectedChartAssetId);
                if (match) return match;
            }
            return displayedAssets[0] || localAssets[0] || null;
        }, [selectedChartAssetId, displayedAssets, localAssets, globalAssets]);

        const handleSelectAssetForChart = (asset: AtlasLiveAsset) => {
            setSelectedChartAssetId(asset.id);
            chartPanelTopRef.current?.scrollIntoView({
                behavior: 'smooth',
                block: 'nearest'
            });
        };

        const formatNum = (val: number, decimals = 2, unit?: string, marketClosed = false) => {
            if (!Number.isFinite(val) || val <= 0) {
                return marketClosed ? 'LIVE ON OPEN' : '—';
            }
            const str = val.toLocaleString('it-IT', {
                minimumFractionDigits: decimals,
                maximumFractionDigits: decimals
            });
            if (unit === '%') return `${str}%`;
            if (unit === '$' || unit === '€' || unit === '£' || unit === '¥') return `${unit}${str}`;
            return str;
        };

        const watchlistSet = useMemo(
            () => new Set(watchlist.map((s) => s.toUpperCase())),
            [watchlist]
        );

        const handleStarClick = (e: React.MouseEvent, asset: AtlasLiveAsset) => {
            e.stopPropagation();
            if (!onToggleWatchlist) return;
            const added = onToggleWatchlist(asset.symbol, {
                symbol: asset.symbol,
                name: asset.name,
                assetClass: asset.category,
                price: asset.price,
                currency: asset.unit || hub.currencyCode,
                sourceCountry: `${hub.countryName} · ${hub.city}`
            });
            setWatchlistToast(
                added
                    ? `★ ${asset.symbol} aggiunto alla Watchlist`
                    : `${asset.symbol} rimosso dalla Watchlist`
            );
            if (watchlistToastTimerRef.current) clearTimeout(watchlistToastTimerRef.current);
            watchlistToastTimerRef.current = setTimeout(() => setWatchlistToast(null), 2400);
        };

        const handleTradeClick = (e: React.MouseEvent, asset: AtlasLiveAsset) => {
            e.stopPropagation();
            if (onOpenInlineTrade) {
                onOpenInlineTrade(asset);
                return;
            }
            if (!onTradeFromAtlas) {
                onOpenAssetChart(asset);
                return;
            }
            onTradeFromAtlas({
                symbol: asset.symbol,
                name: asset.name,
                assetClass: asset.category,
                price: asset.price,
                currency: asset.unit || hub.currencyCode,
                sourceCountry: `${hub.countryName} · ${hub.city}`
            });
        };

        return (
            <div className="space-y-3.5 relative">
                {/* Watchlist Toast Feedback */}
                {watchlistToast && (
                    <div className="px-3 py-2 rounded-xl bg-[#08090C]/95 border border-[#FACC15]/45 text-[#FACC15] text-[11px] font-mono font-bold flex items-center gap-2 shadow-xl animate-in fade-in">
                        <Star className="w-3.5 h-3.5 fill-[#FACC15] text-[#FACC15] shrink-0" />
                        <span>{watchlistToast}</span>
                    </div>
                )}

                {/* LIVE 1s Controls + Ticker Filter */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-2xl bg-[#131B2E]/85 border border-white/[0.12]">
                    <div className="flex items-center justify-between sm:justify-start gap-2.5">
                        <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-black border ${
                                isLiveRunning
                                    ? 'bg-emerald-500/15 text-[#10B981] border-emerald-500/40'
                                    : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                            }`}
                        >
                            <span
                                className={`w-2 h-2 rounded-full ${
                                    isLiveRunning ? 'bg-[#10B981] animate-pulse' : 'bg-amber-400'
                                }`}
                            />
                            <span>{isLiveRunning ? 'LIVE 1s' : 'IN PAUSA'}</span>
                        </span>

                        <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                            {lastTickTime}
                        </span>

                        <button
                            type="button"
                            onClick={() => setIsLiveRunning((prev) => !prev)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[10px] font-mono font-bold text-slate-200 cursor-pointer"
                        >
                            {isLiveRunning ? (
                                <>
                                    <Pause className="w-3 h-3 text-amber-400" />
                                    <span>Pausa</span>
                                </>
                            ) : (
                                <>
                                    <Play className="w-3 h-3 text-[#10B981]" />
                                    <span>Play</span>
                                </>
                            )}
                        </button>
                    </div>

                    <div className="relative sm:w-56">
                        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={assetSearch}
                            onChange={(e) => setAssetSearch(e.target.value)}
                            placeholder="Filtra ticker o nome..."
                            className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#0F172A] border border-white/15 text-xs font-mono text-white placeholder-slate-400 focus:border-[#10B981] outline-none"
                        />
                    </div>
                </div>

                {/* Sub-Filter Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                    {MARKET_SUB_FILTERS.map((cat) => (
                        <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                                setAssetCategory(cat.id);
                                setSelectedChartAssetId(null);
                            }}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-mono font-bold shrink-0 border transition cursor-pointer ${
                                assetCategory === cat.id
                                    ? 'bg-[#10B981]/20 text-[#10B981] border-[#10B981]'
                                    : 'bg-[#101726]/75 text-slate-300 border-white/15 hover:text-white'
                            }`}
                        >
                            {cat.id === 'COUNTRY' ? `${hub.flag} ${cat.label}` : cat.label}
                        </button>
                    ))}
                </div>

                {/* Full-Width Interactive 1s Live Broker Chart Panel */}
                <div ref={chartPanelTopRef} className="w-full min-w-0">
                    {selectedChartAsset && (
                        <AtlasBrokerChartPanel
                            key={`${hub.id}-${selectedChartAsset.id}-${selectedChartAsset.symbol}`}
                            asset={selectedChartAsset}
                            hub={hub}
                            isLiveRunning={isLiveRunning}
                            isStarred={watchlistSet.has(selectedChartAsset.symbol.toUpperCase())}
                            onToggleWatchlist={
                                onToggleWatchlist
                                    ? () => {
                                          const added = onToggleWatchlist(
                                              selectedChartAsset.symbol,
                                              {
                                                  symbol: selectedChartAsset.symbol,
                                                  name: selectedChartAsset.name,
                                                  assetClass: selectedChartAsset.category,
                                                  price: selectedChartAsset.price,
                                                  currency:
                                                      selectedChartAsset.unit || hub.currencyCode,
                                                  sourceCountry: `${hub.countryName} · ${hub.city}`
                                              }
                                          );
                                          setWatchlistToast(
                                              added
                                                  ? `★ ${selectedChartAsset.symbol} aggiunto alla Watchlist`
                                                  : `${selectedChartAsset.symbol} rimosso dalla Watchlist`
                                          );
                                          if (watchlistToastTimerRef.current) {
                                              clearTimeout(watchlistToastTimerRef.current);
                                          }
                                          watchlistToastTimerRef.current = setTimeout(
                                              () => setWatchlistToast(null),
                                              2400
                                          );
                                      }
                                    : undefined
                            }
                            onOpenFullscreenChart={onOpenAssetChart}
                            onTradeDirection={() => {
                                if (onOpenInlineTrade) {
                                    onOpenInlineTrade(selectedChartAsset);
                                } else if (onTradeFromAtlas) {
                                    onTradeFromAtlas({
                                        symbol: selectedChartAsset.symbol,
                                        name: selectedChartAsset.name,
                                        assetClass: selectedChartAsset.category,
                                        price: selectedChartAsset.price,
                                        currency: selectedChartAsset.unit || hub.currencyCode,
                                        sourceCountry: `${hub.countryName} · ${hub.city}`
                                    });
                                } else {
                                    onOpenAssetChart(selectedChartAsset);
                                }
                            }}
                            onClose={() => setSelectedChartAssetId(null)}
                        />
                    )}
                </div>

                {/* Broker-Grade Vertical Asset Cards (Zero Overlap on Any Drawer Width) */}
                <div className="w-full min-w-0 flex flex-col gap-2.5">
                    {displayedAssets.map((asset) => {
                        const isPos = asset.changePct >= 0;
                        const dec = asset.decimals ?? (asset.price < 5 ? 4 : 2);
                        const rangeSpan = Math.max(0.0001, asset.dayHigh - asset.dayLow);
                        const posPct = Math.max(
                            4,
                            Math.min(96, ((asset.price - asset.dayLow) / rangeSpan) * 100)
                        );
                        const isStarred = watchlistSet.has(asset.symbol.toUpperCase());
                        const isSelectedInChart = selectedChartAssetId === asset.id;
                        const cardStateClass = isSelectedInChart
                            ? 'bg-[#10B981]/[0.11] border-[#10B981]/60'
                            : asset.flash === 'up'
                            ? 'bg-emerald-500/[0.10] border-emerald-500/45'
                            : asset.flash === 'down'
                            ? 'bg-rose-500/[0.10] border-rose-500/45'
                            : 'bg-[#131B2E]/85 border-white/[0.12] hover:border-white/25';

                        return (
                            <div
                                key={asset.id}
                                onClick={() => handleSelectAssetForChart(asset)}
                                className={`w-full min-w-0 flex flex-col gap-2.5 p-3.5 rounded-xl border backdrop-blur-xl transition-colors duration-200 cursor-pointer overflow-hidden ${cardStateClass}`}
                            >
                                {/* Row 1: Ticker + Name | Price + %24h | TRADE + Star */}
                                <div className="w-full min-w-0 flex items-center justify-between gap-2.5">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                            <span className="text-xs font-black font-mono text-white truncate">
                                                {asset.symbol}
                                            </span>
                                            <span className="px-1.5 py-0.5 rounded text-[8px] font-mono uppercase bg-white/[0.08] text-slate-300 shrink-0">
                                                {asset.category}
                                            </span>
                                            {(() => {
                                                const sess = isMarketOpenNow(asset.category, {
                                                    utcOffset: asset.isLocalToCountry ? hub.utcOffset : undefined,
                                                    openHour: asset.isLocalToCountry ? hub.openHour : undefined,
                                                    closeHour: asset.isLocalToCountry ? hub.closeHour : undefined
                                                });
                                                if (!sess.isOpen || asset.feedStatus === 'CLOSED' || asset.marketClosed) {
                                                    return (
                                                        <span className="px-1.5 py-0.5 rounded text-[7.5px] font-mono font-bold uppercase bg-slate-700/60 text-slate-200 border border-white/15 shrink-0">
                                                            {asset.price > 0
                                                                ? "CHIUSO • Live all'apertura"
                                                                : 'LIVE ON OPEN'}
                                                        </span>
                                                    );
                                                }
                                                if (asset.feedStatus === 'LIVE' && asset.price > 0) {
                                                    return (
                                                        <span className="px-1.5 py-0.5 rounded text-[7.5px] font-mono font-black uppercase bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/35 shrink-0">
                                                            ● LIVE 1s
                                                        </span>
                                                    );
                                                }
                                                if (asset.price > 0) {
                                                    return (
                                                        <span className="px-1.5 py-0.5 rounded text-[7.5px] font-mono font-bold uppercase bg-[#F59E0B]/15 text-[#FACC15] border border-[#F59E0B]/35 shrink-0">
                                                            CACHE
                                                        </span>
                                                    );
                                                }
                                                return (
                                                    <span className="px-1.5 py-0.5 rounded text-[7.5px] font-mono font-bold uppercase bg-slate-700/60 text-slate-300 border border-white/10 shrink-0">
                                                        SYNC...
                                                    </span>
                                                );
                                            })()}
                                        </div>
                                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                            {asset.name}
                                        </p>
                                    </div>

                                    <div className="text-right font-mono tabular-nums shrink-0">
                                        <div
                                            className={`text-xs font-black transition-colors duration-200 ${
                                                asset.price <= 0
                                                    ? 'text-slate-400 text-[10px]'
                                                    : asset.flash === 'up'
                                                    ? 'text-[#10B981]'
                                                    : asset.flash === 'down'
                                                    ? 'text-[#EF4444]'
                                                    : 'text-white'
                                            }`}
                                        >
                                            {formatNum(
                                                asset.price,
                                                dec,
                                                asset.unit,
                                                Boolean(asset.marketClosed || !isMarketOpenNow(asset.category).isOpen)
                                            )}
                                        </div>
                                        {asset.price > 0 &&
                                            asset.unit &&
                                            asset.unit !== '%' &&
                                            unitToIsoCode(asset.unit) !== currency.code && (
                                                <div className="text-[9px] text-slate-400 tabular-nums">
                                                    ≈{' '}
                                                    {formatCurrency(asset.price, {
                                                        fromCurrency: unitToIsoCode(asset.unit),
                                                        includeSign: false
                                                    })}
                                                </div>
                                            )}
                                        <div
                                            className={`text-[10px] font-bold inline-flex items-center justify-end gap-0.5 ${
                                                isPos ? 'text-[#10B981]' : 'text-[#EF4444]'
                                            }`}
                                        >
                                            {isPos ? (
                                                <TrendingUp className="w-2.5 h-2.5 shrink-0" />
                                            ) : (
                                                <TrendingDown className="w-2.5 h-2.5 shrink-0" />
                                            )}
                                            <span>
                                                {isPos ? '+' : ''}
                                                {asset.changePct.toFixed(2)}%
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                            type="button"
                                            onClick={(e) => handleTradeClick(e, asset)}
                                            className="h-8 px-2.5 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#050A08] font-mono text-[10px] font-black uppercase inline-flex items-center gap-0.5 shrink-0 transition cursor-pointer active:scale-95 shadow-sm shadow-[#10B981]/25"
                                            title={`Apri ${asset.symbol} in TRADE`}
                                        >
                                            <span>Trade</span>
                                            <ArrowUpRight className="w-3 h-3 shrink-0" />
                                        </button>

                                        <button
                                            type="button"
                                            onClick={(e) => handleStarClick(e, asset)}
                                            aria-label={
                                                isStarred
                                                    ? `Rimuovi ${asset.symbol} dalla Watchlist`
                                                    : `Aggiungi ${asset.symbol} alla Watchlist`
                                            }
                                            title={
                                                isStarred
                                                    ? 'Rimuovi dalla Watchlist'
                                                    : 'Salva in Watchlist'
                                            }
                                            className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 transition cursor-pointer active:scale-90 ${
                                                isStarred
                                                    ? 'bg-[#FACC15]/15 border-[#FACC15]/55 text-[#FACC15] shadow-[0_0_10px_rgba(250,204,21,0.2)]'
                                                    : 'bg-white/[0.05] border-white/15 text-slate-300 hover:text-[#FACC15] hover:border-[#FACC15]/45'
                                            }`}
                                        >
                                            <Star
                                                className={`w-3.5 h-3.5 ${
                                                    isStarred ? 'fill-[#FACC15]' : ''
                                                }`}
                                            />
                                        </button>
                                    </div>
                                </div>

                                {/* Row 2: Dedicated Day Range Min/Max Bar (Left) + Bounded Sparkline (Right) */}
                                <div className="w-full min-w-0 flex items-center justify-between gap-3 pt-2 border-t border-white/[0.08] overflow-hidden">
                                    <div className="flex-1 min-w-[100px] flex flex-col gap-1 font-mono">
                                        <div className="flex items-center justify-between gap-2 text-[9px] text-slate-400 tabular-nums">
                                            <span className="truncate">
                                                Min{' '}
                                                <strong className="text-slate-200">
                                                    {asset.dayLow.toLocaleString('it-IT', {
                                                        maximumFractionDigits: dec > 2 ? 3 : 1
                                                    })}
                                                </strong>
                                            </span>
                                            <span className="truncate">
                                                Max{' '}
                                                <strong className="text-slate-200">
                                                    {asset.dayHigh.toLocaleString('it-IT', {
                                                        maximumFractionDigits: dec > 2 ? 3 : 1
                                                    })}
                                                </strong>
                                            </span>
                                        </div>
                                        <div className="w-full h-1.5 rounded-full bg-white/[0.1] relative">
                                            <div
                                                className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-sky-400/50 to-[#10B981]/60"
                                                style={{ width: `${posPct}%` }}
                                            />
                                            <div
                                                className="absolute top-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-[#FDE047] shadow-[0_0_6px_#FDE047]"
                                                style={{ left: `calc(${posPct}% - 4px)` }}
                                            />
                                        </div>
                                    </div>

                                    <div className="w-20 h-7 shrink-0 overflow-hidden flex items-center justify-end rounded-md bg-white/[0.03] px-0.5">
                                        <MiniSparkline
                                            data={asset.sparkline}
                                            isPositive={isPos}
                                        />
                                    </div>
                                </div>
                            </div>
                        );
                    })}

                    {displayedAssets.length === 0 && (
                        <div className="p-6 rounded-xl bg-[#0F172A]/80 border border-white/15 text-center text-xs font-mono text-slate-400">
                            Nessuno strumento trovato per &quot;{assetSearch}&quot;.
                        </div>
                    )}
                </div>

                <div className="flex items-center text-[10px] font-mono text-slate-500 px-1">
                    <span className="inline-flex items-center gap-1.5">
                        <CandlestickChart className="w-3.5 h-3.5 text-[#10B981]" />
                        <span>
                            Tocca qualsiasi strumento per aprire il grafico live e registrare un trade in Tradyx History
                        </span>
                    </span>
                </div>
            </div>
        );
    }
);

LiveMarketsTable.displayName = 'LiveMarketsTable';
export default LiveMarketsTable;
