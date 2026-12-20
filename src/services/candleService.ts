// ============================================================================
// TRADYX CLIENT CANDLE DATA SERVICE (src/services/candleService.ts)
// Browser-safe client calling server-side GET /api/candles with session caching,
// lazy-loading pagination (`to = firstCandle.time - 1`), and seamless local
// contiguous fallback if backend serverless runtime is unavailable offline.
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

export type ChartDataSource = 'eodhd' | 'yahoo' | 'coingecko' | 'fallback';

export interface ClientCandlesResult {
    symbol: string;
    interval: ChartTimeframe;
    candles: ChartCandle[];
    source: ChartDataSource;
    isLive: boolean;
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

function getCategoryVol(category?: AtlasAssetCategory): number {
    if (category === 'FOREX') return 0.0014;
    if (category === 'BONDS') return 0.0028;
    if (category === 'INDICES' || category === 'ETF') return 0.0048;
    if (category === 'COMMODITIES') return 0.0058;
    if (category === 'STOCKS') return 0.0068;
    return 0.0095; // CRYPTO
}

/**
 * Generates contiguous realistic OHLCV candles ending at `to` (or now) and
 * anchored smoothly at `anchorClose` so lazy-loaded slices join seamlessly
 * even when running offline or in pure `vite dev` without Vercel functions.
 */
export function generateContiguousFallbackCandles(params: {
    symbol: string;
    interval: ChartTimeframe;
    anchorClose: number;
    category?: AtlasAssetCategory;
    to?: number;
    limit?: number;
}): ChartCandle[] {
    const step = CHART_INTERVAL_SECONDS[params.interval];
    const nowSec = Math.floor(Date.now() / 1000);
    const rawEnd = params.to && params.to > 0 ? Math.min(params.to, nowSec) : nowSec;
    const alignedEnd = Math.floor(rawEnd / step) * step;
    const isIntraday = isChartIntraday(params.interval);
    const count = Math.max(
        60,
        Math.min(params.limit || (isIntraday ? 500 : 900), isIntraday ? 500 : 1200)
    );

    let seed = 97;
    const seedStr = `${params.symbol.toUpperCase()}:${params.interval}:${Math.floor(alignedEnd / (step * 40))}`;
    for (let i = 0; i < seedStr.length; i += 1) {
        seed = (seed * 33 + seedStr.charCodeAt(i)) % 999983;
    }
    const nextRand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
    };

    const baseVol = getCategoryVol(params.category);
    const effVol = Math.min(0.055, Math.max(0.0005, baseVol * Math.sqrt(step / 3600)));

    const reversed: ChartCandle[] = [];
    let close = params.anchorClose > 0 ? params.anchorClose : 100;

    for (let i = 0; i < count; i += 1) {
        const time = alignedEnd - i * step;
        if (time <= 0) break;
        const pctDelta = (nextRand() - 0.494) * effVol * 2.05;
        const open = Math.max(0.0001, close / (1 + pctDelta));
        const wickUp = Math.max(open, close) * nextRand() * effVol * 0.72;
        const wickDn = Math.min(open, close) * nextRand() * effVol * 0.72;
        const high = Math.max(open, close) + wickUp;
        const low = Math.max(0.0001, Math.min(open, close) - wickDn);
        const volume = Math.round((320 + nextRand() * 2400) * (1 + Math.abs(pctDelta) * 85));

        reversed.push({ time, open, high, low, close, volume });
        close = open;
    }

    return reversed.reverse();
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

export async function fetchCandlesHistory(params: {
    symbol: string;
    interval: ChartTimeframe;
    to?: number;
    from?: number;
    limit?: number;
    fallbackAnchorPrice: number;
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
                if (validCandles.length > 0 || payload.hasMoreHistory === false) {
                    const normalized: ClientCandlesResult = {
                        symbol: payload.symbol || cleanSymbol,
                        interval: params.interval,
                        candles: validCandles,
                        source: payload.source || 'yahoo',
                        isLive: Boolean(payload.isLive),
                        hasMoreHistory: Boolean(payload.hasMoreHistory),
                        earliestTime: validCandles[0]?.time ?? null,
                        latestTime: validCandles[validCandles.length - 1]?.time ?? null,
                        cached: payload.cached,
                        cacheLayer: payload.cacheLayer,
                        notice: payload.notice
                    };
                    const ttlMs = isIntraday ? (params.to ? 300_000 : 35_000) : 600_000;
                    sessionCandleCache.set(cacheKey, {
                        data: normalized,
                        expiresAt: Date.now() + ttlMs
                    });
                    return normalized;
                }
            }
        }
    } catch {
        // Fall through cleanly to local contiguous fallback
    } finally {
        clearTimeout(timer);
        params.signal?.removeEventListener('abort', onOuterAbort);
    }

    // Resilient fallback when `/api/candles` isn't reachable (e.g. offline or local Vite dev)
    const fallbackBars = generateContiguousFallbackCandles({
        symbol: cleanSymbol,
        interval: params.interval,
        anchorClose: params.fallbackAnchorPrice,
        category: params.category,
        to: params.to,
        limit: Math.min(limit, isIntraday ? 500 : 900)
    });

    const fallbackRes: ClientCandlesResult = {
        symbol: cleanSymbol,
        interval: params.interval,
        candles: fallbackBars,
        source: 'fallback',
        isLive: false,
        hasMoreHistory: isIntraday && fallbackBars.length >= 60,
        earliestTime: fallbackBars[0]?.time ?? null,
        latestTime: fallbackBars[fallbackBars.length - 1]?.time ?? null
    };

    sessionCandleCache.set(cacheKey, {
        data: fallbackRes,
        expiresAt: Date.now() + 20_000
    });

    return fallbackRes;
}
