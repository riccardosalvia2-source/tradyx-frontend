// ============================================================================
// TRADYX TRADE — DEDICATED REAL-TIME & HISTORICAL FEED SERVICE
// (src/components/trade/tradeFeedService.ts)
// - Crypto (24/7): Binance Combined WebSocket + REST `/api/v3/klines` (with endTime)
// - Stocks / Indices / Forex / Commodities: single batched `GET /api/quotes` +
//   `GET /api/candles` with client + localStorage SWR cache.
// - ZERO hardcoded fake prices ($92,000 / 0.00). Always preserves last real close!
// ============================================================================

import { getApiAuthHeaders } from '../../services/authService';
import {
    marketWebSocketService,
    type MarketTick
} from '../../services/marketWebSocketService';
import { getMarketStatusInfo } from '../../lib/api-clients/marketHours';
import { resolveTradeSymbol } from './symbolMapper';

export type TradeTimeframe =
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

export type TradeFeedSource =
    | 'binance'
    | 'twelvedata'
    | 'eodhd'
    | 'yahoo'
    | 'cnbc'
    | 'coingecko'
    | 'cache'
    | 'error';

export interface TradeCandle {
    time: number; // UTC unix seconds
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

export interface TradeCandlesResponse {
    symbol: string;
    interval: TradeTimeframe;
    candles: TradeCandle[];
    source: TradeFeedSource;
    marketStatus: 'open' | 'closed';
    lastClosePrice: number | null;
    high24h: number | null;
    low24h: number | null;
    changeAbs: number;
    changePct: number;
    hasMoreHistory: boolean;
}

export interface TradeQuoteItem {
    symbol: string;
    price: number;
    changePct: number;
    dayHigh?: number;
    dayLow?: number;
    source: string;
    marketStatus: 'open' | 'closed';
}

export const TRADE_INTERVAL_SECONDS: Record<TradeTimeframe, number> = {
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

export function isTradeIntraday(tf: TradeTimeframe): boolean {
    return tf === '1m' || tf === '5m' || tf === '15m' || tf === '30m' || tf === '1h' || tf === '4h';
}

const CANDLES_LS_PREFIX = 'tradyx_trade_candles_v4:';
const QUOTES_LS_KEY = 'tradyx_trade_quotes_v4';
// Il server prova piu provider in cascata: interrompere prima significa perdere quelli di riserva
const REQUEST_TIMEOUT_MS = 20_000;
const memCandleCache = new Map<string, { data: TradeCandlesResponse; expiresAt: number }>();

export function mergeTradeCandles(existing: TradeCandle[], incoming: TradeCandle[]): TradeCandle[] {
    const map = new Map<number, TradeCandle>();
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

function summarizeBars(bars: TradeCandle[], interval: TradeTimeframe) {
    if (bars.length === 0) {
        return { lastClosePrice: null, high24h: null, low24h: null, changeAbs: 0, changePct: 0 };
    }
    const last = bars[bars.length - 1];
    const prior = bars.length >= 2 ? bars[bars.length - 2] : last;
    const win = bars.slice(-Math.min(bars.length, isTradeIntraday(interval) ? 24 : 1));
    const high24h = Math.max(...win.map((b) => b.high));
    const low24h = Math.min(...win.map((b) => b.low));
    const refOpen = isTradeIntraday(interval) ? win[0].open : prior.close;
    const changeAbs = Number((last.close - refOpen).toFixed(4));
    const changePct =
        refOpen > 0 ? Number((((last.close - refOpen) / refOpen) * 100).toFixed(2)) : 0;
    return { lastClosePrice: last.close, high24h, low24h, changeAbs, changePct };
}

function readCachedBars(symbol: string, tf: TradeTimeframe): TradeCandle[] | null {
    if (typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem(`${CANDLES_LS_PREFIX}${symbol}:${tf}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { candles?: TradeCandle[] };
        return Array.isArray(parsed?.candles) && parsed.candles.length > 0 ? parsed.candles : null;
    } catch {
        return null;
    }
}

function writeCachedBars(symbol: string, tf: TradeTimeframe, bars: TradeCandle[]): void {
    if (typeof window === 'undefined' || bars.length === 0) return;
    try {
        localStorage.setItem(
            `${CANDLES_LS_PREFIX}${symbol}:${tf}`,
            JSON.stringify({ candles: bars.slice(-500), savedAt: Date.now() })
        );
    } catch {
        // ignore quota errors
    }
}

function mapTfToBinance(tf: TradeTimeframe): string {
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

async function fetchBinanceRestKlines(params: {
    binancePair: string;
    interval: TradeTimeframe;
    to?: number;
    limit?: number;
    signal?: AbortSignal;
}): Promise<TradeCandle[] | null> {
    const qs = new URLSearchParams({
        symbol: params.binancePair,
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
            const bars = mergeTradeCandles(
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
            // try backup host
        }
    }
    return null;
}

/**
 * Fetches 100% REAL candles for TRADE:
 * - Crypto: Binance REST `/api/v3/klines` (supports `endTime` lazy pagination!) -> `/api/candles` -> SWR cache
 * - Traditional: `/api/candles` (EODHD -> Yahoo v8 -> TwelveData -> CNBC) -> SWR cache
 */
export async function fetchTradeCandles(params: {
    symbol: string;
    interval: TradeTimeframe;
    to?: number;
    limit?: number;
    signal?: AbortSignal;
}): Promise<TradeCandlesResponse> {
    const mapped = resolveTradeSymbol(params.symbol);
    const isIntraday = isTradeIntraday(params.interval);
    const limit = params.limit ?? (isIntraday ? 500 : 1500);
    const mktInfo = getMarketStatusInfo(mapped.category);
    const cacheKey = `${mapped.canonical}|${params.interval}|${params.to ?? 'LATEST'}|${limit}`;

    const memHit = memCandleCache.get(cacheKey);
    if (memHit && memHit.expiresAt > Date.now()) {
        return memHit.data;
    }

    // 1. Crypto direct Binance REST klines (lowest latency, exact `endTime` pagination, 24/7)
    if (mapped.binancePair) {
        const binanceBars = await fetchBinanceRestKlines({
            binancePair: mapped.binancePair,
            interval: params.interval,
            to: params.to,
            limit: isIntraday ? 500 : 1000,
            signal: params.signal
        });
        if (binanceBars && binanceBars.length > 0) {
            if (!params.to) writeCachedBars(mapped.canonical, params.interval, binanceBars);
            const summary = summarizeBars(binanceBars, params.interval);
            const resObj: TradeCandlesResponse = {
                symbol: mapped.canonical,
                interval: params.interval,
                candles: binanceBars,
                source: 'binance',
                marketStatus: 'open',
                ...summary,
                hasMoreHistory: isIntraday && binanceBars.length >= 100
            };
            memCandleCache.set(cacheKey, { data: resObj, expiresAt: Date.now() + 20_000 });
            return resObj;
        }
    }

    // 2. Server-side `/api/candles` (EODHD -> Yahoo Finance v8 -> TwelveData -> CNBC + SWR cache)
    const qs = new URLSearchParams({
        symbol: mapped.canonical,
        interval: params.interval,
        limit: String(limit)
    });
    if (params.to && params.to > 0) qs.set('to', String(Math.floor(params.to)));

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    const onOuterAbort = () => ctrl.abort();
    params.signal?.addEventListener('abort', onOuterAbort);

    try {
        const headers = await getApiAuthHeaders();
        const res = await fetch(`/api/candles?${qs.toString()}`, {
            method: 'GET',
            headers,
            signal: ctrl.signal
        });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
            const payload = await res.json();
            if (payload && Array.isArray(payload.candles)) {
                const bars = mergeTradeCandles([], payload.candles);
                if (bars.length > 0) {
                    if (!params.to) writeCachedBars(mapped.canonical, params.interval, bars);
                    const summary = summarizeBars(bars, params.interval);
                    const out: TradeCandlesResponse = {
                        symbol: mapped.canonical,
                        interval: params.interval,
                        candles: bars,
                        source: (payload.source || 'yahoo') as TradeFeedSource,
                        marketStatus: payload.marketStatus || mktInfo.status,
                        lastClosePrice: payload.lastClosePrice ?? summary.lastClosePrice,
                        high24h: payload.high24h ?? summary.high24h,
                        low24h: payload.low24h ?? summary.low24h,
                        changeAbs: payload.changeAbs ?? summary.changeAbs,
                        changePct: payload.changePct ?? summary.changePct,
                        hasMoreHistory: Boolean(payload.hasMoreHistory)
                    };
                    const ttlMs =
                        !isIntraday || out.marketStatus === 'closed' ? 600_000 : 30_000;
                    memCandleCache.set(cacheKey, { data: out, expiresAt: Date.now() + ttlMs });
                    return out;
                }
                if (params.to && bars.length === 0 && payload.hasMoreHistory === false) {
                    return {
                        symbol: mapped.canonical,
                        interval: params.interval,
                        candles: [],
                        source: (payload.source || 'yahoo') as TradeFeedSource,
                        marketStatus: payload.marketStatus || mktInfo.status,
                        lastClosePrice: null,
                        high24h: null,
                        low24h: null,
                        changeAbs: 0,
                        changePct: 0,
                        hasMoreHistory: false
                    };
                }
            }
        }
    } catch {
        // Fall through to real localStorage SWR cache
    } finally {
        clearTimeout(timer);
        params.signal?.removeEventListener('abort', onOuterAbort);
    }

    // 3. Last REAL cached bars from localStorage (never synthetic mock bars!)
    if (!params.to) {
        const cached = readCachedBars(mapped.canonical, params.interval);
        if (cached && cached.length > 0) {
            const summary = summarizeBars(cached, params.interval);
            return {
                symbol: mapped.canonical,
                interval: params.interval,
                candles: cached,
                source: 'cache',
                marketStatus: mktInfo.status,
                ...summary,
                hasMoreHistory: false
            };
        }
    }

    return {
        symbol: mapped.canonical,
        interval: params.interval,
        candles: [],
        source: 'error',
        marketStatus: mktInfo.status,
        lastClosePrice: null,
        high24h: null,
        low24h: null,
        changeAbs: 0,
        changePct: 0,
        hasMoreHistory: false
    };
}

const MAX_SYMBOLS_PER_REQUEST = 40; // l'API accetta al massimo 60 ticker / 800 caratteri

/**
 * Quote reali per simboli fuori dal catalogo globale (azioni, indici, cambi e bond dei singoli
 * Paesi), che `/api/quotes` senza parametri non include.
 */
export async function fetchTradeSymbolQuotes(
    symbols: string[]
): Promise<Record<string, TradeQuoteItem>> {
    const unique = Array.from(new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)));
    const chunks: string[][] = [];
    for (let i = 0; i < unique.length; i += MAX_SYMBOLS_PER_REQUEST) {
        chunks.push(unique.slice(i, i + MAX_SYMBOLS_PER_REQUEST));
    }
    const maps = await Promise.all(chunks.map((chunk) => fetchTradeBatchQuotes(chunk)));
    const out: Record<string, TradeQuoteItem> = {};
    chunks.forEach((chunk, i) => {
        for (const sym of chunk) {
            const hit = maps[i][sym];
            if (hit) out[sym] = hit;
        }
    });
    return out;
}

/**
 * Fetches single batched quotes for TRADE via `/api/quotes` (with localStorage SWR fallback).
 */
export async function fetchTradeBatchQuotes(
    symbols: string[] = []
): Promise<Record<string, TradeQuoteItem>> {
    let cachedMap: Record<string, TradeQuoteItem> = {};
    if (typeof window !== 'undefined') {
        try {
            const raw = localStorage.getItem(QUOTES_LS_KEY);
            if (raw) cachedMap = JSON.parse(raw);
        } catch {
            // ignore
        }
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    try {
        const headers = await getApiAuthHeaders();
        const query = symbols.length > 0 ? `?symbols=${encodeURIComponent(symbols.join(','))}` : '';
        const res = await fetch(`/api/quotes${query}`, { headers, signal: ctrl.signal });
        clearTimeout(timer);
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
            const payload = await res.json();
            const fresh: Record<string, TradeQuoteItem> = {};
            const eqStatus: 'open' | 'closed' = payload?.marketStatus?.equities || 'open';

            if (payload?.crypto && typeof payload.crypto === 'object') {
                for (const [base, c] of Object.entries<any>(payload.crypto)) {
                    const price = Number(c?.price);
                    if (Number.isFinite(price) && price > 0) {
                        const item: TradeQuoteItem = {
                            symbol: `${base.toUpperCase()}/USD`,
                            price,
                            changePct: Number(c?.change24h ?? 0),
                            dayHigh: Number(c?.high24h) || undefined,
                            dayLow: Number(c?.low24h) || undefined,
                            source: c?.source || 'binance',
                            marketStatus: 'open'
                        };
                        fresh[base.toUpperCase()] = item;
                        fresh[`${base.toUpperCase()}/USD`] = item;
                    }
                }
            }

            if (payload?.quotes && typeof payload.quotes === 'object') {
                for (const [sym, q] of Object.entries<any>(payload.quotes)) {
                    const price = Number(q?.price);
                    if (Number.isFinite(price) && price > 0) {
                        const up = sym.toUpperCase();
                        const mapped = resolveTradeSymbol(up);
                        fresh[up] = {
                            symbol: up,
                            price,
                            changePct: Number(q?.changePct ?? 0),
                            dayHigh: Number(q?.dayHigh) || undefined,
                            dayLow: Number(q?.dayLow) || undefined,
                            source: q?.source || 'yahoo',
                            marketStatus:
                                mapped.category === 'CRYPTO'
                                    ? 'open'
                                    : mapped.category === 'FOREX'
                                    ? payload?.marketStatus?.forex || 'open'
                                    : eqStatus
                        };
                    }
                }
            }

            // Cambi che nessun provider di quote elenca: tasso di riferimento reale del giorno
            const rates: Record<string, number> = { ...(payload?.fx || {}), USD: 1 };
            for (const sym of symbols) {
                const pair = sym.match(/^([A-Z]{3})\/([A-Z]{3})$/);
                if (!pair || fresh[sym]) continue;
                const price = Number(rates[pair[2]]) / Number(rates[pair[1]]);
                if (!Number.isFinite(price) || price <= 0) continue;
                fresh[sym] = {
                    symbol: sym,
                    price,
                    changePct: 0,
                    source: 'fx_api',
                    marketStatus: payload?.marketStatus?.forex || 'open'
                };
            }

            if (typeof window !== 'undefined' && Object.keys(fresh).length > 0) {
                try {
                    const stored = JSON.parse(localStorage.getItem(QUOTES_LS_KEY) || '{}');
                    localStorage.setItem(QUOTES_LS_KEY, JSON.stringify({ ...stored, ...fresh }));
                } catch {}
            }
            return { ...cachedMap, ...fresh };
        }
    } catch {
        clearTimeout(timer);
    }

    return cachedMap;
}

export function subscribeTradeBinanceWs(listener: (tick: MarketTick) => void): () => void {
    marketWebSocketService.start();
    return marketWebSocketService.subscribe(listener);
}

export function isTradeWsConnected(): boolean {
    return marketWebSocketService.isConnected();
}
