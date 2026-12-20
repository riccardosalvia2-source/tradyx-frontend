// ============================================================================
// TRADYX ATLAS — ISOLATED 1s LIVE GLOBAL TICKER BAR (MEMOIZED LEAF)
// (src/components/atlas/TopGlobalTickerBar.tsx)
// - 100% REAL prices hydrated immediately + polled every 30s from server
//   (CoinGecko/Binance + EODHD/Yahoo + Frankfurter FX) + Binance WS stream.
// - ZERO hardcoded BTC $92,000 fallbacks: shows `CACHE` / `OFFLINE` honestly.
// ============================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { AtlasLiveAsset } from '../../types/atlas';
import {
    buildGlobalBaselineAssets,
    fetchPublicLiveQuotes,
    hydrateAssetsWithLiveQuotes,
    applyOneSecondTick,
    LIVE_POLL_INTERVAL_MS
} from '../../services/atlasMarketService';
import { marketWebSocketService, MarketTick } from '../../services/marketWebSocketService';
import { isMarketOpenNow } from '../../lib/api-clients/marketHours';

interface TopGlobalTickerBarProps {
    onSelectAsset: (asset: AtlasLiveAsset) => void;
}

const TAPE_SYMBOLS: Array<{ symbol: string; display: string }> = [
    { symbol: 'SPX', display: 'S&P 500' },
    { symbol: 'NDX', display: 'NASDAQ' },
    { symbol: 'FTSEMIB', display: 'FTSE MIB' },
    { symbol: 'DAX', display: 'DAX' },
    { symbol: 'EUR/USD', display: 'EUR/USD' },
    { symbol: 'XAU/USD', display: 'GOLD' },
    { symbol: 'BTC', display: 'BTC' },
    { symbol: 'ETH', display: 'ETH' },
    { symbol: 'WTI', display: 'WTI OIL' },
    { symbol: 'N225', display: 'NIKKEI 225' }
];

const TAPE_SYMBOL_SET = new Set(TAPE_SYMBOLS.map((t) => t.symbol));

export const TopGlobalTickerBar: React.FC<TopGlobalTickerBarProps> = React.memo(
    ({ onSelectAsset }) => {
        const [tapeAssets, setTapeAssets] = useState<AtlasLiveAsset[]>(() =>
            buildGlobalBaselineAssets().filter((a) => TAPE_SYMBOL_SET.has(a.symbol))
        );
        const wsOverridesRef = useRef<Record<string, { price: number; change24h: number }>>({});

        useEffect(() => {
            let isMounted = true;
            marketWebSocketService.start();
            const unsub = marketWebSocketService.subscribe((tick: MarketTick) => {
                if (tick.symbol && tick.price > 0 && TAPE_SYMBOL_SET.has(tick.symbol)) {
                    wsOverridesRef.current[tick.symbol] = {
                        price: tick.price,
                        change24h: Number(tick.change24h.toFixed(2))
                    };
                }
            });

            const syncLive = (force = false) => {
                fetchPublicLiveQuotes(force).then((snapshot) => {
                    if (!isMounted) return;
                    setTapeAssets((prev) => hydrateAssetsWithLiveQuotes(prev, snapshot));
                });
            };

            // Immediate live hydration + 30s server refresh
            syncLive(true);
            const pollTimer = setInterval(() => syncLive(true), LIVE_POLL_INTERVAL_MS);

            // 1s tick ONLY animates assets with a confirmed real LIVE price or WS feed
            const tickTimer = setInterval(() => {
                setTapeAssets((prev) => applyOneSecondTick(prev, wsOverridesRef.current));
            }, 1000);

            return () => {
                isMounted = false;
                unsub();
                clearInterval(pollTimer);
                clearInterval(tickTimer);
            };
        }, []);

        const orderedItems = useMemo(() => {
            return TAPE_SYMBOLS.map((t) => {
                const asset = tapeAssets.find((a) => a.symbol === t.symbol);
                return asset ? { display: t.display, asset } : null;
            }).filter(Boolean) as Array<{ display: string; asset: AtlasLiveAsset }>;
        }, [tapeAssets]);

        const liveCount = tapeAssets.filter((a) => a.feedStatus === 'LIVE' && a.price > 0).length;
        const closedOrCacheCount = tapeAssets.filter(
            (a) => (a.feedStatus === 'CLOSED' || a.feedStatus === 'CACHE') && a.price > 0
        ).length;

        return (
            <div className="w-full bg-[#0E1525]/94 border-b border-white/[0.12] backdrop-blur-xl pt-[env(safe-area-inset-top,0px)] pointer-events-auto">
                <div className="flex items-center h-8 sm:h-9 overflow-hidden">
                    {/* Fixed Live (24/7 Crypto) / Closed / Cache Feed Indicator */}
                    <div className="shrink-0 h-full px-3 bg-[#131B2E] border-r border-white/[0.12] flex items-center gap-1.5 z-10">
                        <span
                            className={`w-1.5 h-1.5 rounded-full ${
                                liveCount > 0
                                    ? 'bg-[#10B981] animate-pulse shadow-[0_0_8px_#10B981]'
                                    : closedOrCacheCount > 0
                                    ? 'bg-[#F59E0B]'
                                    : 'bg-slate-400'
                            }`}
                        />
                        <span
                            className={`text-[10px] font-mono font-black tracking-wider ${
                                liveCount > 0
                                    ? 'text-[#10B981]'
                                    : closedOrCacheCount > 0
                                    ? 'text-[#FACC15]'
                                    : 'text-slate-300'
                            }`}
                        >
                            {liveCount > 0 ? 'LIVE 1s' : closedOrCacheCount > 0 ? 'ULTIMA CHIUSURA' : 'SYNC...'}
                        </span>
                    </div>

                    {/* Seamless Infinite Marquee */}
                    <div className="flex-1 overflow-hidden">
                        <div className="animate-atlas-ticker items-center">
                            {[...orderedItems, ...orderedItems].map(({ display, asset }, idx) => {
                                const isPos = asset.changePct >= 0;
                                const dec = asset.decimals ?? 2;
                                const hasPrice = Number.isFinite(asset.price) && asset.price > 0;
                                return (
                                    <button
                                        key={`${asset.symbol}-${idx}`}
                                        type="button"
                                        onClick={() => onSelectAsset(asset)}
                                        className="inline-flex items-center gap-2 px-3.5 h-8 sm:h-9 border-r border-white/[0.05] hover:bg-white/[0.05] transition cursor-pointer font-mono text-[11px] shrink-0"
                                    >
                                        <span className="font-bold text-slate-300">{display}</span>
                                        {hasPrice ? (
                                            <>
                                                <span
                                                    className={`font-black tabular-nums transition-colors duration-200 ${
                                                        asset.flash === 'up'
                                                            ? 'text-[#10B981]'
                                                            : asset.flash === 'down'
                                                            ? 'text-[#EF4444]'
                                                            : 'text-white'
                                                    }`}
                                                >
                                                    {asset.price.toLocaleString('it-IT', {
                                                        minimumFractionDigits: dec,
                                                        maximumFractionDigits: dec
                                                    })}
                                                </span>
                                                <span
                                                    className={`inline-flex items-center gap-0.5 text-[10px] font-bold tabular-nums ${
                                                        isPos ? 'text-[#10B981]' : 'text-[#EF4444]'
                                                    }`}
                                                >
                                                    {isPos ? (
                                                        <TrendingUp className="w-2.5 h-2.5" />
                                                    ) : (
                                                        <TrendingDown className="w-2.5 h-2.5" />
                                                    )}
                                                    {isPos ? '+' : ''}
                                                    {asset.changePct.toFixed(2)}%
                                                </span>
                                                {asset.feedStatus === 'CLOSED' || asset.marketClosed ? (
                                                    <span className="px-1 py-0.2 rounded bg-slate-700/70 text-slate-300 text-[8px] font-bold">
                                                        CHIUSO
                                                    </span>
                                                ) : asset.feedStatus === 'CACHE' ? (
                                                    <span className="px-1 py-0.2 rounded bg-[#F59E0B]/15 text-[#FACC15] text-[8px] font-bold">
                                                        CACHE
                                                    </span>
                                                ) : null}
                                            </>
                                        ) : (
                                            <span className="text-[10px] text-slate-400">
                                                {isMarketOpenNow(asset.category).isOpen ? 'SYNC...' : 'LIVE ON OPEN'}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        );
    }
);

TopGlobalTickerBar.displayName = 'TopGlobalTickerBar';
export default TopGlobalTickerBar;
