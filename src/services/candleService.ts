// ============================================================================
// TRADYX CLIENT CANDLE DATA SERVICE (src/services/candleService.ts)
// 100% REAL OHLCV candles:
// - Primary: Server-side GET /api/candles (EODHD -> Yahoo -> CoinGecko + cache)
// - Direct Crypto Fallback (when running pure local `vite dev` without Vercel):
//   Binance Public Klines API (`data-api.binance.vision/api/v3/klines`)
// - Last-known-good localStorage cache (`CACHE` badge when offline)
// - ZERO silent hardcoded fake prices (never fabricates $92,000 BTC!)
// ============================================================================

import { getApiAuthHeaders } from './authService';
import { AtlasAssetCategory } from '../types/atlas';

export type ChartTimeframe =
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

export interface ChartCandle {
    /** UTC Unix timestamp in seconds */
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

export type ChartDataSource = 'eodhd' | 'yahoo' | 'coingecko' | 'binance' | 'cache' | 'offline';

export interface ClientCandlesResult {
    symbol: string;
    interval: ChartTimeframe;
    candles: ChartCandle[];
    source: ChartDataSource;
    isLive: boolean;
    lastPrice?: number | null;
    high24h?: number | null;
    low24h?: number | null;
    changeAbs?: number;
    changePct?: number;
    marketClosed?: boolean;
    marketStatusLabel?: string;
    hasMoreHistory: boolean;
    earliestTime: number | null;
    latestTime: number | null;
    cached?: boolean;
    cacheLayer?: string;
    notice?: string;
}

export const CHART_INTERVAL_SECONDS: Record<ChartTimeframe, number> = {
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

export function isChartIntraday(tf: ChartTimeframe): boolean {
    return tf === '1m' || tf === '5m' || tf === '15m' || tf === '30m' || tf === '1h' || tf === '4h';
}

const sessionCandleCache = new Map<string, { data: ClientCandlesResult; expiresAt: number }>();
const PERSISTED_CANDLE_PREFIX = 'tradyx_candle_cache_v1:';

function readPersistedCandleCache(symbol: string, interval: ChartTimeframe): ChartCandle[] | null {
    if (typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem(`${PERSISTED_CANDLE_PREFIX}${symbol}:${interval}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { candles?: ChartCandle[] };
        if (Array.isArray(parsed?.candles) && parsed.candles.length > 0) {
            return parsed.candles;
        }
    } catch {
        // ignore storage errors
    }
    return null;
}

function writePersistedCandleCache(
    symbol: string,
    interval: ChartTimeframe,
    candles: ChartCandle[]
): void {
    if (typeof window === 'undefined' || candles.length === 0) return;
    try {
        // Keep last 400 real candles per symbol/tf to stay tiny in localStorage
        const compact = candles.slice(-400);
        localStorage.setItem(
            `${PERSISTED_CANDLE_PREFIX}${symbol}:${interval}`,
            JSON.stringify({ candles: compact, savedAt: Date.now() })
        );
    } catch {
        // ignore quota exceeded
    }
}

export function mergeAndSortCandles(existing: ChartCandle[], incoming: ChartCandle[]): ChartCandle[] {
    const map = new Map<number, ChartCandle>();
    for (const c of incoming) {
        if (c && Number.isFinite(c.time) && c.time > 0 && Number.isFinite(c.close) && c.close > 0) {
            map.set(Math.floor(c.time), c);
        }
    }
    for (const c of existing) {
        if (c && Number.isFinite(c.time) && c.time > 0 && Number.isFinite(c.close) && c.close > 0) {
            map.set(Math.floor(c.time), c);
        }
    }
    return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

const CRYPTO_BASES = new Set([
    'BTC',
    'ETH',
    'SOL',
    'BNB',
    'XRP',
    'LINK',
    'ADA',
    'DOGE',
    'AVAX',
    'DOT',
    'LTC',
    'TRX',
    'NEAR',
    'ARB',
    'OP',
    'SUI',
    'ATOM',
    'TON'
]);

function mapTfToBinance(tf: ChartTimeframe): string {
    switch (tf) {
        case '1m':
            return '1m';
        case '5m':
            return '5m';
        case '15m':
            return '15m';
        case '30m':
            return '30m';
        case '1h':
            return '1h';
        case '4h':
            return '4h';
        case '1D':
            return '1d';
        case '1W':
            return '1w';
        case '1M':
            return '1M';
        case 'ALL':
            return '1w';
    }
}

async function fetchBinancePublicKlines(params: {
    symbol: string;
    interval: ChartTimeframe;
    to?: number;
    limit?: number;
    signal?: AbortSignal;
}): Promise<ChartCandle[] | null> {
    const base = params.symbol.toUpperCase().replace(/\/(USD|USDT|EUR)$/i, '').replace(/USDT$/i, '');
    if (!CRYPTO_BASES.has(base)) return null;

    const pair = `${base}USDT`;
    const binanceInterval = mapTfToBinance(params.interval);
    const limit = Math.min(1000, Math.max(50, params.limit || 500));
    const qs = new URLSearchParams({
        symbol: pair,
        interval: binanceInterval,
        limit: String(limit)
    });
    if (params.to && params.to > 0) {
        qs.set('endTime', String(Math.floor(params.to * 1000)));
    }

    const hosts = [
        'https://data-api.binance.vision/api/v3/klines',
        'https://api.binance.com/api/v3/klines'
    ];

    for (const host of hosts) {
        try {
            const res = await fetch(`${host}?${qs.toString()}`, { signal: params.signal });
            if (!res.ok) continue;
            const rows = (await res.json()) as Array<any>;
            if (!Array.isArray(rows) || rows.length === 0) continue;

            const bars: ChartCandle[] = rows
                .map((r) => ({
                    time: Math.floor(Number(r[0]) / 1000),
                    open: Number(r[1]),
                    high: Number(r[2]),
                    low: Number(r[3]),
                    close: Number(r[4]),
                    volume: Number(r[5] || 0)
                }))
                .filter((b) => Number.isFinite(b.time) && b.time > 0 && Number.isFinite(b.close) && b.close > 0);

            if (bars.length > 0) return mergeAndSortCandles([], bars);
        } catch {
            // Try secondary host
        }
    }

    return null;
}

export async function fetchCandlesHistory(params: {
    symbol: string;
    interval: ChartTimeframe;
    to?: number;
    from?: number;
    limit?: number;
    fallbackAnchorPrice?: number;
    category?: AtlasAssetCategory;
    signal?: AbortSignal;
}): Promise<ClientCandlesResult> {
    const cleanSymbol = params.symbol.trim().toUpperCase();
    const isIntraday = isChartIntraday(params.interval);
    const limit = params.limit ?? (isIntraday ? 500 : 5000);
    const cacheKey = `${cleanSymbol}|${params.interval}|${params.from ?? ''}|${params.to ?? 'LATEST'}|${limit}`;

    const cached = sessionCandleCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.data;
    }

    const query = new URLSearchParams({
        symbol: cleanSymbol,
        interval: params.interval,
        limit: String(limit)
    });
    if (params.from && params.from > 0) query.set('from', String(Math.floor(params.from)));
    if (params.to && params.to > 0) query.set('to', String(Math.floor(params.to)));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    const onOuterAbort = () => controller.abort();
    params.signal?.addEventListener('abort', onOuterAbort);

    try {
        const headers = await getApiAuthHeaders();
        const res = await fetch(`/api/candles?${query.toString()}`, {
            method: 'GET',
            headers,
            signal: controller.signal
        });

        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
            const payload = (await res.json()) as ClientCandlesResult;
            if (payload && Array.isArray(payload.candles)) {
                const validCandles = mergeAndSortCandles([], payload.candles);
                // Accept ALL real historical candles (whether exchange is OPEN or CLOSED on weekend!)
                if (validCandles.length > 0) {
                    if (!params.to) {
                        writePersistedCandleCache(cleanSymbol, params.interval, validCandles);
                    }
                    const lastBar = validCandles[validCandles.length - 1];
                    const priorBar =
                        validCandles.length >= 2 ? validCandles[validCandles.length - 2] : lastBar;
                    const sessionBars = validCandles.slice(
                        -Math.min(validCandles.length, isIntraday ? 24 : 1)
                    );
                    const high24h =
                        payload.high24h && payload.high24h > 0
                            ? payload.high24h
                            : Math.max(...sessionBars.map((b) => b.high));
                    const low24h =
                        payload.low24h && payload.low24h > 0
                            ? payload.low24h
                            : Math.min(...sessionBars.map((b) => b.low));
                    const lastPrice =
                        payload.lastPrice && payload.lastPrice > 0 ? payload.lastPrice : lastBar.close;

                    const normalized: ClientCandlesResult = {
                        symbol: payload.symbol || cleanSymbol,
                        interval: params.interval,
                        candles: validCandles,
                        source: payload.source || 'yahoo',
                        isLive: Boolean(payload.isLive),
                        lastPrice,
                        high24h,
                        low24h,
                        changeAbs:
                            payload.changeAbs ??
                            Number((lastBar.close - priorBar.close).toFixed(4)),
                        changePct:
                            payload.changePct ??
                            (priorBar.close > 0
                                ? Number(
                                      (((lastBar.close - priorBar.close) / priorBar.close) * 100).toFixed(2)
                                  )
                                : 0),
                        marketClosed: payload.marketClosed,
                        marketStatusLabel: payload.marketStatusLabel,
                        hasMoreHistory: Boolean(payload.hasMoreHistory),
                        earliestTime: validCandles[0]?.time ?? null,
                        latestTime: lastBar?.time ?? null,
                        cached: payload.cached,
                        cacheLayer: payload.cacheLayer,
                        notice: payload.notice
                    };
                    const ttlMs = isIntraday ? (params.to ? 300_000 : 30_000) : 600_000;
                    sessionCandleCache.set(cacheKey, {
                        data: normalized,
                        expiresAt: Date.now() + ttlMs
                    });
                    return normalized;
                }
                if (params.to && validCandles.length === 0 && payload.hasMoreHistory === false) {
                    return {
                        symbol: cleanSymbol,
                        interval: params.interval,
                        candles: [],
                        source: payload.source || 'yahoo',
                        isLive: true,
                        hasMoreHistory: false,
                        earliestTime: null,
                        latestTime: null,
                        notice: payload.notice || 'Inizio dello storico disponibile raggiunto.'
                    };
                }
            }
        }
    } catch {
        // Fall through to direct real Crypto fallback / persisted real cache
    } finally {
        clearTimeout(timer);
        params.signal?.removeEventListener('abort', onOuterAbort);
    }

    // 2. Direct real Binance Public Klines fallback for Crypto (works even in pure `vite dev`)
    const binanceBars = await fetchBinancePublicKlines({
        symbol: cleanSymbol,
        interval: params.interval,
        to: params.to,
        limit: isIntraday ? 500 : 1000,
        signal: params.signal
    });

    if (binanceBars && binanceBars.length > 0) {
        if (!params.to) {
            writePersistedCandleCache(cleanSymbol, params.interval, binanceBars);
        }
        const liveRes: ClientCandlesResult = {
            symbol: cleanSymbol,
            interval: params.interval,
            candles: binanceBars,
            source: 'binance',
            isLive: true,
            hasMoreHistory: isIntraday && binanceBars.length >= 100,
            earliestTime: binanceBars[0]?.time ?? null,
            latestTime: binanceBars[binanceBars.length - 1]?.time ?? null
        };
        sessionCandleCache.set(cacheKey, { data: liveRes, expiresAt: Date.now() + 30_000 });
        return liveRes;
    }

    // 3. Last known REAL cached candles from localStorage (explicitly marked `CACHE` / `ULTIMA CHIUSURA`)
    if (!params.to) {
        const persistedBars = readPersistedCandleCache(cleanSymbol, params.interval);
        if (persistedBars && persistedBars.length > 0) {
            return {
                symbol: cleanSymbol,
                interval: params.interval,
                candles: persistedBars,
                source: 'cache',
                isLive: false,
                marketClosed: params.category !== 'CRYPTO',
                marketStatusLabel:
                    params.category === 'CRYPTO' ? 'CACHE' : "CHIUSO • Live all'apertura",
                hasMoreHistory: false,
                earliestTime: persistedBars[0]?.time ?? null,
                latestTime: persistedBars[persistedBars.length - 1]?.time ?? null,
                cached: true,
                cacheLayer: 'local_cache',
                notice:
                    params.category === 'CRYPTO'
                        ? 'Ultimo storico reale in cache'
                        : "Ultima chiusura reale in cache • Live all'apertura"
            };
        }
    }

    // 4. Honest unavailable state — ZERO fabricated fake prices!
    return {
        symbol: cleanSymbol,
        interval: params.interval,
        candles: [],
        source: 'offline',
        isLive: false,
        marketClosed: params.category !== 'CRYPTO',
        marketStatusLabel:
            params.category === 'CRYPTO' ? 'CACHE' : "CHIUSO • Live all'apertura",
        hasMoreHistory: false,
        earliestTime: null,
        latestTime: null,
        notice:
            params.category === 'CRYPTO'
                ? 'Feed crypto temporaneamente non raggiungibile. Riprova tra qualche secondo.'
                : "Mercato chiuso — ultimo prezzo di chiusura in attesa di sincronizzazione all'apertura."
    };
}
