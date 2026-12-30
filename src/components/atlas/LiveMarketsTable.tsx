// ============================================================================
// TRADYX ATLAS: LIVE MARKETS OF A COUNTRY (src/components/atlas/LiveMarketsTable.tsx)
// Owns its one-second updates, the Binance feed and the CoinGecko/FX quotes, so
// the rest of the country panel does not redraw every second.
// ============================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Pause, Play, Search, Star } from 'lucide-react';
import { GlobalHub, AtlasLiveAsset, AtlasAssetCategory } from '../../types/atlas';
import { PreselectedTradeAsset } from '../../store/useAtlasTradeStore';
import {
    buildGlobalBaselineAssets,
    buildCountryLocalAssets,
    fetchPublicLiveQuotes,
    fetchCountryLiveQuotes,
    hydrateAssetsWithLiveQuotes,
    applyOneSecondTick,
    CRYPTO_POLL_INTERVAL_MS,
    MARKETS_POLL_INTERVAL_MS
} from '../../services/atlasMarketService';
import { marketWebSocketService, MarketTick } from '../../services/marketWebSocketService';
import { AtlasBrokerChartPanel } from './AtlasBrokerChartPanel';
import {
    AssetIcon,
    CARD_BUTTON,
    FIELD,
    formatDecimal,
    formatPct,
    Note,
    pillClass,
    SECONDARY_BUTTON,
    signTone
} from '../ui/kit';
import { assetNameParts } from '../../lib/atlasLabels';
import { getMarketStatusInfo } from '../../lib/api-clients/marketHours';

interface LiveMarketsTableProps {
    hub: GlobalHub;
    onOpenAssetChart: (asset: AtlasLiveAsset) => void;
    onOpenInlineTrade?: (asset: AtlasLiveAsset) => void;
    onTradeFromAtlas?: (asset: PreselectedTradeAsset) => void;
    watchlist?: string[];
    onToggleWatchlist?: (symbol: string, meta?: Partial<PreselectedTradeAsset>) => boolean;
}

const MARKET_SUB_FILTERS: Array<{ id: AtlasAssetCategory; label: string }> = [
    { id: 'COUNTRY', label: 'Del paese' },
    { id: 'INDICES', label: 'Indici' },
    { id: 'STOCKS', label: 'Azioni' },
    { id: 'FOREX', label: 'Forex' },
    { id: 'BONDS', label: 'Titoli di Stato' },
    { id: 'COMMODITIES', label: 'Materie prime' },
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
                    stroke={isPositive ? 'rgb(var(--positive))' : 'rgb(var(--negative))'}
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

        // Subscribe to Binance WS & poll real server quotes (8s Crypto / 30s country markets)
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

            const syncGlobal = (force = false) => {
                fetchPublicLiveQuotes(force).then((snapshot) => {
                    if (!isMounted) return;
                    setGlobalAssets((prev) => hydrateAssetsWithLiveQuotes(prev, snapshot));
                    setLocalAssets((prev) => hydrateAssetsWithLiveQuotes(prev, snapshot));
                });
            };

            const syncCountry = () => {
                const countrySyms = buildCountryLocalAssets(hub)
                    .filter((a) => a.category !== 'BONDS')
                    .map((a) => a.symbol);
                fetchCountryLiveQuotes(hub.iso2, countrySyms).then((snap) => {
                    if (!isMounted || !snap) return;
                    setLocalAssets((prev) => hydrateAssetsWithLiveQuotes(prev, snap));
                });
            };

            syncGlobal(true);
            syncCountry();
            const fastPoll = setInterval(() => syncGlobal(true), CRYPTO_POLL_INTERVAL_MS);
            const countryPoll = setInterval(syncCountry, MARKETS_POLL_INTERVAL_MS);

            return () => {
                isMounted = false;
                unsub();
                clearInterval(fastPoll);
                clearInterval(countryPoll);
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

        const formatNum = (val: number, decimals = 2, unit?: string) => {
            if (!Number.isFinite(val) || val <= 0) return '—';
            const str = formatDecimal(val, decimals);
            return unit && '%$€£¥'.includes(unit) ? `${str}${unit === '%' ? '' : ' '}${unit}` : str;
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
                sourceCountry: `${hub.countryName}, ${hub.city}`
            });
            setWatchlistToast(
                added
                    ? `${asset.symbol} aggiunto ai preferiti`
                    : `${asset.symbol} tolto dai preferiti`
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
                sourceCountry: `${hub.countryName}, ${hub.city}`
            });
        };

        return (
            <div className="flex flex-col gap-3 md:gap-4">
                {watchlistToast && (
                    <Note tone="amber" icon={Star} role="status">
                        {watchlistToast}
                    </Note>
                )}

                <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                        <Search
                            className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                            aria-hidden="true"
                        />
                        <input
                            type="text"
                            value={assetSearch}
                            onChange={(e) => setAssetSearch(e.target.value)}
                            aria-label="Cerca un mercato"
                            placeholder="Cerca un mercato"
                            className={`${FIELD} md:!h-10 !bg-surface !pl-10 !font-normal placeholder:text-muted`}
                        />
                    </div>
                    <button
                        type="button"
                        onClick={() => setIsLiveRunning((prev) => !prev)}
                        title={`Ultimo aggiornamento ${lastTickTime}`}
                        className={SECONDARY_BUTTON}
                    >
                        {isLiveRunning ? (
                            <Pause className="w-4 h-4" aria-hidden="true" />
                        ) : (
                            <Play className="w-4 h-4" aria-hidden="true" />
                        )}
                        {isLiveRunning ? 'Pausa' : 'Riprendi'}
                    </button>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 md:-mx-5 md:px-5">
                    {MARKET_SUB_FILTERS.map((cat) => (
                        <button
                            key={cat.id}
                            type="button"
                            aria-pressed={assetCategory === cat.id}
                            onClick={() => {
                                setAssetCategory(cat.id);
                                setSelectedChartAssetId(null);
                            }}
                            className={`${pillClass(assetCategory === cat.id)} shrink-0`}
                        >
                            {cat.label}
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
                                                  sourceCountry: `${hub.countryName}, ${hub.city}`
                                              }
                                          );
                                          setWatchlistToast(
                                              added
                                                  ? `${selectedChartAsset.symbol} aggiunto ai preferiti`
                                                  : `${selectedChartAsset.symbol} tolto dai preferiti`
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
                                        sourceCountry: `${hub.countryName}, ${hub.city}`
                                    });
                                } else {
                                    onOpenAssetChart(selectedChartAsset);
                                }
                            }}
                            onClose={() => setSelectedChartAssetId(null)}
                        />
                    )}
                </div>

                {displayedAssets.length === 0 ? (
                    <p className="py-8 text-center text-[15px] text-muted">Nessun mercato trovato</p>
                ) : (
                    <ul className="rounded-[20px] bg-surface px-4 md:px-[18px] divide-y divide-line">
                        {displayedAssets.map((asset) => {
                            const { title, detail } = assetNameParts(asset);
                            const dec = asset.decimals ?? (asset.price < 5 ? 4 : 2);
                            const hasPrice = Number.isFinite(asset.price) && asset.price > 0;
                            const rangeSpan = Math.max(0.0001, asset.dayHigh - asset.dayLow);
                            const posPct = Math.max(
                                2,
                                Math.min(98, ((asset.price - asset.dayLow) / rangeSpan) * 100)
                            );
                            const isStarred = watchlistSet.has(asset.symbol.toUpperCase());
                            const isShown = selectedChartAssetId === asset.id;
                            const isClosed = !getMarketStatusInfo(asset.category).isOpen;

                            return (
                                <li key={asset.id} className="py-3.5 space-y-2.5">
                                    <div className="flex items-center gap-2.5">
                                        <button
                                            type="button"
                                            aria-pressed={isShown}
                                            title="Mostra nel grafico"
                                            onClick={() => handleSelectAssetForChart(asset)}
                                            className="min-w-0 flex-1 flex items-center gap-2.5 text-left cursor-pointer"
                                        >
                                            <AssetIcon symbol={asset.symbol} />
                                            <span className="min-w-0">
                                                <span
                                                    className={`block text-[14.5px] font-medium truncate ${isShown ? 'text-link' : ''}`}
                                                >
                                                    {title}
                                                </span>
                                                <span className="block text-[13px] text-muted truncate">
                                                    {asset.symbol}, {detail}
                                                </span>
                                            </span>
                                        </button>
                                        <div className="text-right tabular-nums shrink-0">
                                            <div
                                                className={`text-[14.5px] font-medium transition-colors ${
                                                    asset.flash === 'up'
                                                        ? 'text-positive'
                                                        : asset.flash === 'down'
                                                        ? 'text-negative'
                                                        : ''
                                                }`}
                                            >
                                                {formatNum(asset.price, dec, asset.unit)}
                                            </div>
                                            {hasPrice && (
                                                <div className={`text-[13px] ${signTone(asset.changePct)}`}>
                                                    {formatPct(asset.changePct, 2)}
                                                </div>
                                            )}
                                        </div>
                                        {onToggleWatchlist && (
                                            <button
                                                type="button"
                                                aria-pressed={isStarred}
                                                onClick={(e) => handleStarClick(e, asset)}
                                                aria-label={`${asset.symbol} tra i preferiti`}
                                                title={isStarred ? 'Togli dai preferiti' : 'Aggiungi ai preferiti'}
                                                className={`w-11 h-11 md:w-7 md:h-9 -mx-1.5 md:mx-0 inline-flex items-center justify-center shrink-0 cursor-pointer ${
                                                    isStarred ? 'text-amber' : 'text-muted hover:text-text'
                                                }`}
                                            >
                                                <Star
                                                    className={`w-4 h-4 ${isStarred ? 'fill-current' : ''}`}
                                                    aria-hidden="true"
                                                />
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={(e) => handleTradeClick(e, asset)}
                                            aria-label={`Trade su ${title}`}
                                            className={`${CARD_BUTTON} md:!h-[34px] !px-[11px] !text-link`}
                                        >
                                            Trade
                                        </button>
                                    </div>

                                    {hasPrice && (
                                        <div className="flex items-center gap-4">
                                            <div className="flex-1 min-w-0">
                                                <div className="h-1.5 rounded-full bg-raised relative" aria-hidden="true">
                                                    <span
                                                        className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-blue"
                                                        style={{ left: `${posPct}%` }}
                                                    />
                                                </div>
                                                <div className="mt-1.5 flex justify-between gap-2 text-[13px] text-muted tabular-nums">
                                                    <span>Min {formatDecimal(asset.dayLow, dec)}</span>
                                                    <span>
                                                        {isClosed && 'Chiuso, '}Max {formatDecimal(asset.dayHigh, dec)}
                                                    </span>
                                                </div>
                                            </div>
                                            <MiniSparkline
                                                data={asset.sparkline}
                                                isPositive={asset.changePct >= 0}
                                            />
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        );
    }
);

LiveMarketsTable.displayName = 'LiveMarketsTable';
export default LiveMarketsTable;
