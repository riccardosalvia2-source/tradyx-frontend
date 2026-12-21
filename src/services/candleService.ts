// ============================================================================
// TRADYX 100% REAL CLIENT CANDLE SERVICE (src/services/candleService.ts)
// - Calls server-side GET /api/candles (Binance / EODHD / Twelve Data / Yahoo)
// - Direct Binance Public Klines fallback for Crypto in local `vite dev`
// - LocalStorage real-candle SWR cache (`source: "cache"`) when offline/429
// - ZERO synthetic/random candle generation!
// ============================================================================

import { getApiAuthHeaders } from './authService';
import { AtlasAssetCategory } from '../types/atlas';
import { getMarketStatusInfo } from '../lib/api-clients/marketHours';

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

export type ChartDataSource =
    | 'binance'
    | 'twelvedata'
    | 'eodhd'
    | 'yahoo'
    | 'cnbc'
    | 'coingecko'
    | 'cache'
    | 'error';

export interface ClientCandlesResult {
    symbol: string;
    interval: ChartTimeframe;
    candles: ChartCandle[];
    source: ChartDataSource;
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
const PERSISTED_CANDLE_PREFIX = 'tradyx_real_candles_v2:';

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
    'ATOM'
]);

function readPersistedCandles(symbol: string, interval: ChartTimeframe): ChartCandle[] | null {
    if (typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem(`${PERSISTED_CANDLE_PREFIX}${symbol}:${interval}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { candles?: ChartCandle[] };
        if (Array.isArray(parsed?.candles) && parsed.candles.length > 0) {
            return parsed.candles;
        }
    } catch {
        // ignore
    }
    return null;
}

function writePersistedCandles(
    symbol: string,
    interval: ChartTimeframe,
    candles: ChartCandle[]
): void {
    if (typeof window === 'undefined' || candles.length === 0) return;
    try {
        localStorage.setItem(
            `${PERSISTED_CANDLE_PREFIX}${symbol}:${interval}`,
            JSON.stringify({ candles: candles.slice(-500), savedAt: Date.now() })
        );
    } catch {
        // ignore quota errors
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

function summarizeCandles(bars: ChartCandle[], interval: ChartTimeframe) {
    if (bars.length === 0) {
        return { lastClosePrice: null, high24h: null, low24h: null, changeAbs: 0, changePct: 0 };
    }
    const last = bars[bars.length - 1];
    const prior = bars.length >= 2 ? bars[bars.length - 2] : last;
    const win = bars.slice(-Math.min(bars.length, isChartIntraday(interval) ? 24 : 1));
    const high24h = Math.max(...win.map((b) => b.high));
    const low24h = Math.min(...win.map((b) => b.low));
    const refOpen = isChartIntraday(interval) ? win[0].open : prior.close;
    const changeAbs = Number((last.close - refOpen).toFixed(4));
    const changePct =
        refOpen > 0 ? Number((((last.close - refOpen) / refOpen) * 100).toFixed(2)) : 0;
    return { lastClosePrice: last.close, high24h, low24h, changeAbs, changePct };
}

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

async function fetchDirectBinanceKlines(params: {
    symbol: string;
    interval: ChartTimeframe;
    to?: number;
    limit?: number;
    signal?: AbortSignal;
}): Promise<ChartCandle[] | null> {
    const base = params.symbol
        .toUpperCase()
        .replace(/\/(USD|USDT|EUR)$/i, '')
        .replace(/-?(USD|USDT)$/i, '');
    if (!CRYPTO_BASES.has(base)) return null;

    const qs = new URLSearchParams({
        symbol: `${base}USDT`,
        interval: mapTfToBinance(params.interval),
        limit: String(Math.min(1000, Math.max(50, params.limit || 500)))
    });
    if (params.to && params.to > 0) {
        qs.set('endTime', String(Math.floor(params.to * 1000)));
    }

    for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
        try {
            const res = await fetch(`${host}/api/v3/klines?${qs.toString()}`, {
                signal: params.signal
            });
            if (!res.ok) continue;
            const rows = (await res.json()) as Array<any>;
            if (!Array.isArray(rows) || rows.length === 0) continue;
            const bars = mergeAndSortCandles(
                [],
                rows.map((r) => ({
                    time: Math.floor(Number(r[0]) / 1000),
                    open: Number(r[1]),
                    high: Number(r[2]),
                    low: Number(r[3]),
                    close: Number(r[4]),
                    volume: Number(r[5] || 0)
                }))
            );
            if (bars.length > 0) return bars;
        } catch {
            // Try next Binance host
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
    const marketInfo = getMarketStatusInfo(params.category || 'STOCKS');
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

    // 1. Primary: Server-side `/api/candles`
    let lastHttpDiag = '';
    try {
        const headers = await getApiAuthHeaders();
        const reqUrl = `/api/candles?${query.toString()}`;
        const res = await fetch(reqUrl, {
            method: 'GET',
            headers,
            signal: controller.signal
        });

        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
            const payload = (await res.json()) as ClientCandlesResult;
            if (payload && Array.isArray(payload.candles)) {
                const validBars = mergeAndSortCandles([], payload.candles);
                if (validBars.length > 0) {
                    if (!params.to) {
                        writePersistedCandles(cleanSymbol, params.interval, validBars);
                    }
                    const summary = summarizeCandles(validBars, params.interval);
                    const normalized: ClientCandlesResult = {
                        symbol: payload.symbol || cleanSymbol,
                        interval: params.interval,
                        candles: validBars,
                        source: payload.source || 'yahoo',
                        marketStatus: payload.marketStatus || marketInfo.status,
                        lastClosePrice: payload.lastClosePrice ?? summary.lastClosePrice,
                        high24h: payload.high24h ?? summary.high24h,
                        low24h: payload.low24h ?? summary.low24h,
                        changeAbs: payload.changeAbs ?? summary.changeAbs,
                        changePct: payload.changePct ?? summary.changePct,
                        isLive: Boolean(payload.isLive),
                        hasMoreHistory: Boolean(payload.hasMoreHistory),
                        earliestTime: validBars[0]?.time ?? null,
                        latestTime: validBars[validBars.length - 1]?.time ?? null,
                        cached: payload.cached,
                        cacheLayer: payload.cacheLayer,
                        notice: payload.notice
                    };
                    const ttlMs =
                        !isIntraday || normalized.marketStatus === 'closed'
                            ? 600_000
                            : params.to
                            ? 300_000
                            : 30_000;
                    sessionCandleCache.set(cacheKey, {
                        data: normalized,
                        expiresAt: Date.now() + ttlMs
                    });
                    return normalized;
                }
                if (params.to && validBars.length === 0 && payload.hasMoreHistory === false) {
                    return {
                        symbol: cleanSymbol,
                        interval: params.interval,
                        candles: [],
                        source: payload.source || 'yahoo',
                        marketStatus: payload.marketStatus || marketInfo.status,
                        lastClosePrice: null,
                        high24h: null,
                        low24h: null,
                        changeAbs: 0,
                        changePct: 0,
                        isLive: false,
                        hasMoreHistory: false,
                        earliestTime: null,
                        latestTime: null,
                        notice: payload.notice || 'Inizio dello storico disponibile raggiunto.'
                    };
                }
                lastHttpDiag = payload.notice || 'empty_candles';
                console.warn('[Tradyx /api/candles] empty payload:', reqUrl, payload);
            }
        } else {
            const snippet = (await res.text().catch(() => '')).slice(0, 180);
            lastHttpDiag = `HTTP ${res.status} (${contentType || 'unknown'})`;
            console.warn('[Tradyx /api/candles] non-JSON or error:', reqUrl, res.status, contentType, snippet);
        }
    } catch (err: any) {
        lastHttpDiag = err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR';
        console.warn('[Tradyx /api/candles] fetch failed:', cleanSymbol, lastHttpDiag);
    } finally {
        clearTimeout(timer);
        params.signal?.removeEventListener('abort', onOuterAbort);
    }

    // 2. Direct real Binance Public Klines for Crypto (works even in pure `vite dev`)
    const binanceBars = await fetchDirectBinanceKlines({
        symbol: cleanSymbol,
        interval: params.interval,
        to: params.to,
        limit: isIntraday ? 500 : 1000,
        signal: params.signal
    });
    if (binanceBars && binanceBars.length > 0) {
        if (!params.to) {
            writePersistedCandles(cleanSymbol, params.interval, binanceBars);
        }
        const summary = summarizeCandles(binanceBars, params.interval);
        const liveRes: ClientCandlesResult = {
            symbol: cleanSymbol,
            interval: params.interval,
            candles: binanceBars,
            source: 'binance',
            marketStatus: 'open',
            ...summary,
            isLive: true,
            hasMoreHistory: isIntraday && binanceBars.length >= 100,
            earliestTime: binanceBars[0]?.time ?? null,
            latestTime: binanceBars[binanceBars.length - 1]?.time ?? null
        };
        sessionCandleCache.set(cacheKey, { data: liveRes, expiresAt: Date.now() + 20_000 });
        return liveRes;
    }

    // 3. Last REAL cached series from localStorage (never synthetic mock bars!)
    if (!params.to) {
        const persisted = readPersistedCandles(cleanSymbol, params.interval);
        if (persisted && persisted.length > 0) {
            const summary = summarizeCandles(persisted, params.interval);
            return {
                symbol: cleanSymbol,
                interval: params.interval,
                candles: persisted,
                source: 'cache',
                marketStatus: marketInfo.status,
                ...summary,
                isLive: false,
                hasMoreHistory: false,
                earliestTime: persisted[0]?.time ?? null,
                latestTime: persisted[persisted.length - 1]?.time ?? null,
                cached: true,
                cacheLayer: 'local_cache'
            };
        }
    }

    // 4. Honest error result — NEVER invents fake candles!
    return {
        symbol: cleanSymbol,
        interval: params.interval,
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
        notice: lastHttpDiag ? `ERRORE FEED (${lastHttpDiag})` : 'ERRORE FEED'
    };
}
