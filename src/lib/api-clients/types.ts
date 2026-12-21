// ============================================================================
// TRADYX MULTI-ASSET SERVER API CLIENTS — SHARED TYPES
// (src/lib/api-clients/types.ts)
// ============================================================================

export type CandleInterval =
    | '1m'
    | '5m'
    | '15m'
    | '30m'
    | '1h'
    | '4h'
    | '1D'
    | '1W'
    | '1M'
    | 'ALL';

export interface NormalizedCandle {
    /** Unix timestamp in seconds (UTC), compatible with lightweight-charts UTCTimestamp */
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

export type CandleSource =
    | 'binance'
    | 'twelvedata'
    | 'eodhd'
    | 'yahoo'
    | 'cnbc'
    | 'coingecko'
    | 'cache'
    | 'error';

export interface CandleFetchParams {
    symbol: string;
    interval: CandleInterval;
    /** Optional start unix timestamp in seconds */
    from?: number;
    /** Optional end unix timestamp in seconds (inclusive) */
    to?: number;
    /** Max candles returned (default 500 for intraday, up to 5000 for 1D/1W/1M/ALL) */
    limit?: number;
}

export interface CandleFetchResult {
    symbol: string;
    interval: CandleInterval;
    candles: NormalizedCandle[];
    source: CandleSource;
    marketStatus: 'open' | 'closed';
    lastClosePrice: number | null;
    high24h: number | null;
    low24h: number | null;
    changeAbs: number;
    changePct: number;
    isLive: boolean;
    hasMoreHistory: boolean;
    earliestTime: number | null;
    latestTime: number | null;
    cached?: boolean;
    cacheLayer?: 'memory' | 'upstash_redis' | 'supabase_db' | 'none';
    notice?: string;
}

export interface NormalizedQuote {
    symbol: string;
    name?: string;
    price: number;
    changePct: number;
    dayHigh?: number;
    dayLow?: number;
    volume?: number;
    source: 'binance' | 'eodhd' | 'yahoo' | 'cnbc' | 'coingecko' | 'twelvedata' | 'finnhub' | 'fx_api';
    updatedAt: string;
}

export interface NormalizedCountryNewsItem {
    id: string;
    title: string;
    source: string;
    url: string;
    publishedAt: string;
    provider: 'newsdata' | 'marketaux' | 'gnews' | 'rss';
    sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'VOLATILITÀ';
    impact_summary: string;
    affected_markets: string[];
    transmissionMechanism?: string;
    horizon?: 'Intraday' | 'Multi-day';
}

export interface NormalizedMacroPayload {
    countryCode: string;
    iso2: string;
    iso3: string;
    gdpNominalBn: number | null;
    gdpGrowth: number | null;
    inflationCpi: number | null;
    unemployment: number | null;
    policyRateFred: number | null;
    us10yYieldFred: number | null;
    ecbDepositRateFred?: number | null;
    marketCapToGdpPct: number | null;
    fdiHistory5Y: Array<{ year: string; inflowBn: number }>;
    providersUsed: string[];
    isLive: boolean;
    lastSyncedAt: string;
}

export const INTERVAL_SECONDS: Record<CandleInterval, number> = {
    '1m': 60,
    '5m': 300,
    '15m': 900,
    '30m': 1800,
    '1h': 3600,
    '4h': 14400,
    '1D': 86400,
    '1W': 604800,
    '1M': 2592000,
    ALL: 604800
};

export function isIntradayInterval(interval: CandleInterval): boolean {
    return (
        interval === '1m' ||
        interval === '5m' ||
        interval === '15m' ||
        interval === '30m' ||
        interval === '1h' ||
        interval === '4h'
    );
}

/**
 * Deduplicates by timestamp, filters malformed bars, and sorts ascending.
 */
export function sanitizeAndSortCandles(candles: NormalizedCandle[]): NormalizedCandle[] {
    const byTime = new Map<number, NormalizedCandle>();
    for (const c of candles) {
        if (
            !c ||
            !Number.isFinite(c.time) ||
            c.time <= 0 ||
            !Number.isFinite(c.open) ||
            !Number.isFinite(c.high) ||
            !Number.isFinite(c.low) ||
            !Number.isFinite(c.close) ||
            c.close <= 0
        ) {
            continue;
        }
        const t = Math.floor(c.time);
        const open = c.open > 0 ? c.open : c.close;
        const close = c.close;
        const high = Math.max(c.high, open, close);
        const low = Math.max(1e-8, Math.min(c.low > 0 ? c.low : Math.min(open, close), open, close));
        const volume = Number.isFinite(c.volume) && c.volume >= 0 ? c.volume : 0;
        byTime.set(t, { time: t, open, high, low, close, volume });
    }
    return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

/**
 * Aggregates lower-timeframe candles into larger buckets (e.g., 5m -> 15m/30m, 1h -> 4h).
 */
export function resampleCandles(
    candles: NormalizedCandle[],
    bucketSeconds: number
): NormalizedCandle[] {
    if (candles.length === 0 || bucketSeconds <= 0) return candles;
    const sorted = sanitizeAndSortCandles(candles);
    const buckets = new Map<number, NormalizedCandle>();

    for (const bar of sorted) {
        const bucketTime = Math.floor(bar.time / bucketSeconds) * bucketSeconds;
        const existing = buckets.get(bucketTime);
        if (!existing) {
            buckets.set(bucketTime, {
                time: bucketTime,
                open: bar.open,
                high: bar.high,
                low: bar.low,
                close: bar.close,
                volume: bar.volume
            });
        } else {
            existing.high = Math.max(existing.high, bar.high);
            existing.low = Math.min(existing.low, bar.low);
            existing.close = bar.close;
            existing.volume += bar.volume;
        }
    }

    return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}
