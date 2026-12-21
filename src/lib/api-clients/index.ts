// ============================================================================
// TRADYX 100% REAL MULTI-ASSET DATA ORCHESTRATOR
// (src/lib/api-clients/index.ts)
// - Crypto OHLCV: Binance Public API -> CoinGecko -> Yahoo Finance (`yahoo-finance2`)
// - Traditional OHLCV (Stocks/Indices/FX/Commodities/ETF):
//     1. EODHD (only if EODHD_API_KEY configured)
//     2. Twelve Data /time_series (only if TWELVEDATA_API_KEY configured, 8 req/min guarded)
//     3. Yahoo Finance (`yahoo-finance2` + v8 backup)
// - SWR server cache: 60s open / 30m closed or 1D/1W/1M/ALL.
// - ZERO silent random/mock candles!
// ============================================================================

export * from './types';
export * from './symbolMapper';
export * from './marketHours';
export * from './binanceClient';
export * from './eodhdClient';
export * from './twelveDataClient';
export * from './finnhubClient';
export * from './yahooClient';
export * from './cnbcClient';
export * from './coingeckoClient';
export * from './macroClient';
export * from './newsClient';
export * from './candlesCache';

import {
    CandleFetchParams,
    CandleFetchResult,
    CandleInterval,
    CandleSource,
    NormalizedCandle,
    INTERVAL_SECONDS,
    isIntradayInterval
} from './types';
import { resolveSymbol } from './symbolMapper';
import { getMarketStatusInfo } from './marketHours';
import { fetchBinanceKlines } from './binanceClient';
import { fetchEodhdCandles, isEodhdConfigured } from './eodhdClient';
import { fetchTwelveDataCandles, isTwelveDataConfigured } from './twelveDataClient';
import { fetchYahooCandles } from './yahooClient';
import { fetchCnbcCandles } from './cnbcClient';
import { fetchCoinGeckoCandles } from './coingeckoClient';
import {
    getCachedCandles,
    getStaleCachedCandles,
    setCachedCandles
} from './candlesCache';

function computeCandleSummary(bars: NormalizedCandle[], interval: CandleInterval): {
    lastClosePrice: number | null;
    high24h: number | null;
    low24h: number | null;
    changeAbs: number;
    changePct: number;
} {
    if (bars.length === 0) {
        return {
            lastClosePrice: null,
            high24h: null,
            low24h: null,
            changeAbs: 0,
            changePct: 0
        };
    }

    const last = bars[bars.length - 1];
    const prior = bars.length >= 2 ? bars[bars.length - 2] : last;
    const sessionBars = bars.slice(-Math.min(bars.length, isIntradayInterval(interval) ? 24 : 1));
    const high24h = Math.max(...sessionBars.map((b) => b.high));
    const low24h = Math.min(...sessionBars.map((b) => b.low));
    const refClose = isIntradayInterval(interval) ? sessionBars[0].open : prior.close;
    const changeAbs = Number((last.close - refClose).toFixed(4));
    const changePct =
        refClose > 0 ? Number((((last.close - refClose) / refClose) * 100).toFixed(2)) : 0;

    return {
        lastClosePrice: last.close,
        high24h,
        low24h,
        changeAbs,
        changePct
    };
}

/**
 * Fetches 100% REAL normalized OHLCV candles with SWR caching (60s open / 30m closed or EOD).
 * Never generates fake/random candles!
 */
export async function getMultiAssetCandles(
    params: CandleFetchParams
): Promise<CandleFetchResult> {
    const mapped = resolveSymbol(params.symbol);
    const interval = params.interval;
    const isIntraday = isIntradayInterval(interval);
    const marketInfo = getMarketStatusInfo(mapped.assetClass);
    const defaultLimit = isIntraday ? 500 : 5000;
    const limit = Math.max(10, Math.min(params.limit || defaultLimit, 10000));
    const toBucket = params.to
        ? Math.floor(params.to / INTERVAL_SECONDS[interval]) * INTERVAL_SECONDS[interval]
        : 'LATEST';
    const fromBucket = params.from
        ? Math.floor(params.from / INTERVAL_SECONDS[interval]) * INTERVAL_SECONDS[interval]
        : 'START';

    const cacheKey = `tradyx:candles:v3:${mapped.canonical}:${interval}:${fromBucket}:${toBucket}:${limit}`;
    const isHistoricalSlice = Boolean(params.to && params.to < Math.floor(Date.now() / 1000) - 3600);

    // 1. Fresh cache hit (L1 Memory / L2 Upstash Redis / L3 Optional Supabase)
    const cached = await getCachedCandles(cacheKey);
    if (cached && cached.candles.length > 0) {
        const bars = cached.candles;
        const summary = computeCandleSummary(bars, interval);
        return {
            symbol: mapped.canonical,
            interval,
            candles: bars,
            source: cached.source,
            marketStatus: marketInfo.status,
            ...summary,
            isLive: true,
            hasMoreHistory: isIntraday && bars.length >= 20,
            earliestTime: bars[0]?.time ?? null,
            latestTime: bars[bars.length - 1]?.time ?? null,
            cached: true,
            cacheLayer: cached.layer
        };
    }

    // 2. Ordered 100% REAL Provider Cascade
    let candles: NormalizedCandle[] | null = null;
    let source: CandleSource = 'error';

    if (mapped.assetClass === 'CRYPTO') {
        // 1. Binance Public API (free, no key, exact 1m..1M intervals)
        candles = await fetchBinanceKlines({
            symbol: mapped.canonical,
            interval,
            from: params.from,
            to: params.to,
            limit: Math.min(limit, 1000)
        });
        if (candles && candles.length > 0) {
            source = 'binance';
        }

        // 2. CoinGecko real fallback
        if (!candles || candles.length === 0) {
            candles = await fetchCoinGeckoCandles({ ...params, symbol: mapped.canonical, limit });
            if (candles && candles.length > 0) {
                source = 'coingecko';
            }
        }

        // 3. Yahoo Finance (`yahoo-finance2`) real fallback
        if (!candles || candles.length === 0) {
            candles = await fetchYahooCandles({ ...params, symbol: mapped.canonical, limit });
            if (candles && candles.length > 0) {
                source = 'yahoo';
            }
        }
    } else {
        // Traditional markets (Stocks, Indices, Forex, Commodities, Bonds, ETFs):
        // 1. EODHD (only if EODHD_API_KEY is set)
        if (isEodhdConfigured()) {
            candles = await fetchEodhdCandles({ ...params, symbol: mapped.canonical, limit });
            if (candles && candles.length > 0) {
                source = 'eodhd';
            }
        }

        // 2. Yahoo Finance v8 Chart API (direct with browser User-Agent)
        if (!candles || candles.length === 0) {
            candles = await fetchYahooCandles({ ...params, symbol: mapped.canonical, limit });
            if (candles && candles.length > 0) {
                source = 'yahoo';
            }
        }

        // 3. Twelve Data /time_series (only if TWELVEDATA_API_KEY is set, rate-limited 8 req/min)
        if ((!candles || candles.length === 0) && isTwelveDataConfigured()) {
            candles = await fetchTwelveDataCandles({ ...params, symbol: mapped.canonical, limit });
            if (candles && candles.length > 0) {
                source = 'twelvedata';
            }
        }

        // 4. CNBC Harmony Chart API (zero-key, Vercel/AWS IP safe fallback if Yahoo rate-limits!)
        if (!candles || candles.length === 0) {
            candles = await fetchCnbcCandles({
                symbol: mapped.canonical,
                interval,
                to: params.to,
                limit
            });
            if (candles && candles.length > 0) {
                source = 'cnbc';
            }
        }

        // Weekend / off-hours safety: if 1m/5m/15m returned empty on initial load, fall back to 1h -> 1D
        if ((!candles || candles.length === 0) && isIntraday && !isHistoricalSlice) {
            if (interval !== '1h') {
                candles = await fetchYahooCandles({
                    symbol: mapped.canonical,
                    interval: '1h',
                    limit: Math.min(limit, 500)
                });
                if (candles && candles.length > 0) source = 'yahoo';
            }
            if (!candles || candles.length === 0) {
                candles = await fetchCnbcCandles({
                    symbol: mapped.canonical,
                    interval: '1D',
                    limit: Math.min(limit, 500)
                });
                if (candles && candles.length > 0) source = 'cnbc';
            }
            if (!candles || candles.length === 0) {
                candles = await fetchYahooCandles({
                    symbol: mapped.canonical,
                    interval: '1D',
                    limit: Math.min(limit, 500)
                });
                if (candles && candles.length > 0) source = 'yahoo';
            }
        }
    }

    // 3. Stale-While-Revalidate real cache fallback (NEVER invent mock candles on 429/timeout!)
    if (!candles || candles.length === 0) {
        const stale = getStaleCachedCandles(cacheKey);
        if (stale && stale.candles.length > 0) {
            const summary = computeCandleSummary(stale.candles, interval);
            return {
                symbol: mapped.canonical,
                interval,
                candles: stale.candles,
                source: 'cache',
                marketStatus: marketInfo.status,
                ...summary,
                isLive: false,
                hasMoreHistory: isIntraday && stale.candles.length >= 20,
                earliestTime: stale.candles[0]?.time ?? null,
                latestTime: stale.candles[stale.candles.length - 1]?.time ?? null,
                cached: true,
                cacheLayer: 'memory',
                notice: 'Servita ultima serie reale in cache (provider in rate-limit o timeout)'
            };
        }

        return {
            symbol: mapped.canonical,
            interval,
            candles: [],
            source: 'error',
            marketStatus: marketInfo.status,
            lastClosePrice: null,
            high24h: null,
            low24h: null,
            changeAbs: 0,
            changePct: 0,
            isLive: false,
            hasMoreHistory: false,
            earliestTime: null,
            latestTime: null,
            cached: false,
            cacheLayer: 'none',
            notice: isHistoricalSlice
                ? 'Inizio dello storico disponibile raggiunto.'
                : 'Nessun provider reale ha risposto per questo ticker.'
        };
    }

    // Adaptive TTL: 60s when open & intraday; 30m (1800s) when closed OR 1D/1W/1M/ALL OR historical slice
    const ttlSeconds =
        !isIntraday || !marketInfo.isOpen || isHistoricalSlice ? 1800 : 60;

    const layer = await setCachedCandles(
        cacheKey,
        {
            symbol: mapped.canonical,
            interval,
            candles,
            source,
            isLive: true
        },
        ttlSeconds
    );

    const summary = computeCandleSummary(candles, interval);
    return {
        symbol: mapped.canonical,
        interval,
        candles,
        source,
        marketStatus: marketInfo.status,
        ...summary,
        isLive: true,
        hasMoreHistory: isIntraday && candles.length >= 20,
        earliestTime: candles[0]?.time ?? null,
        latestTime: candles[candles.length - 1]?.time ?? null,
        cached: false,
        cacheLayer: layer
    };
}
