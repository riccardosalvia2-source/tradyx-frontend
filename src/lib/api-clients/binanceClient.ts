// ============================================================================
// TRADYX BINANCE PUBLIC API CLIENT (src/lib/api-clients/binanceClient.ts)
// Free, zero-API-key real-time 24/7 Crypto OHLCV klines & 24hr tickers.
// Tries both `data-api.binance.vision` (unrestricted global CDN, zero HTTP 451
// on US Vercel regions) and `api.binance.com`.
// ============================================================================

import { CandleInterval, NormalizedCandle, sanitizeAndSortCandles } from './types';
import { toBinanceSymbol } from './symbolMapper';

const BINANCE_HOSTS = [
    'https://data-api.binance.vision',
    'https://api.binance.com'
];

export const BINANCE_SUPPORTED_PAIRS: Array<{ pair: string; sym: string }> = [
    { pair: 'BTCUSDT', sym: 'BTC' },
    { pair: 'ETHUSDT', sym: 'ETH' },
    { pair: 'SOLUSDT', sym: 'SOL' },
    { pair: 'BNBUSDT', sym: 'BNB' },
    { pair: 'XRPUSDT', sym: 'XRP' },
    { pair: 'LINKUSDT', sym: 'LINK' },
    { pair: 'ADAUSDT', sym: 'ADA' },
    { pair: 'DOGEUSDT', sym: 'DOGE' },
    { pair: 'AVAXUSDT', sym: 'AVAX' },
    { pair: 'DOTUSDT', sym: 'DOT' },
    { pair: 'LTCUSDT', sym: 'LTC' },
    { pair: 'TRXUSDT', sym: 'TRX' },
    { pair: 'NEARUSDT', sym: 'NEAR' },
    { pair: 'ARBUSDT', sym: 'ARB' },
    { pair: 'OPUSDT', sym: 'OP' },
    { pair: 'SUIUSDT', sym: 'SUI' },
    { pair: 'ATOMUSDT', sym: 'ATOM' }
];

const BINANCE_BASE_SET = new Set(BINANCE_SUPPORTED_PAIRS.map((p) => p.sym));

export function toBinancePair(rawSymbol: string): string | null {
    const mapped = toBinanceSymbol(rawSymbol);
    if (mapped) return mapped;
    const clean = (rawSymbol || '')
        .trim()
        .toUpperCase()
        .replace(/\/(USD|USDT|EUR)$/i, '')
        .replace(/-?(USD|USDT)$/i, '');
    if (BINANCE_BASE_SET.has(clean)) {
        return `${clean}USDT`;
    }
    return null;
}

function mapIntervalToBinance(interval: CandleInterval): string {
    switch (interval) {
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

export interface BinanceTickerQuote {
    symbol: string;
    price: number;
    change24h: number;
    high24h: number;
    low24h: number;
    volume24h: number;
    updatedAt: string;
}

/**
 * Fetches live 24h Crypto tickers in a single batched Binance Public API call.
 */
export async function fetchBinance24hrTickers(): Promise<Record<string, BinanceTickerQuote>> {
    const out: Record<string, BinanceTickerQuote> = {};
    const pairs = BINANCE_SUPPORTED_PAIRS.slice(0, 12).map((p) => p.pair);
    const qs = `symbols=${encodeURIComponent(JSON.stringify(pairs))}`;
    const nowIso = new Date().toISOString();

    for (const host of BINANCE_HOSTS) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        try {
            const res = await fetch(`${host}/api/v3/ticker/24hr?${qs}`, {
                signal: controller.signal,
                headers: { Accept: 'application/json' }
            });
            if (!res.ok) continue;
            const rows = (await res.json()) as Array<{
                symbol?: string;
                lastPrice?: string;
                priceChangePercent?: string;
                highPrice?: string;
                lowPrice?: string;
                volume?: string;
            }>;
            if (!Array.isArray(rows)) continue;

            for (const row of rows) {
                const match = BINANCE_SUPPORTED_PAIRS.find((p) => p.pair === row?.symbol);
                const price = Number(row?.lastPrice);
                if (!match || !Number.isFinite(price) || price <= 0) continue;
                const change24h = Number(row?.priceChangePercent ?? 0);
                const high24h = Number(row?.highPrice ?? price);
                const low24h = Number(row?.lowPrice ?? price);
                const volume24h = Number(row?.volume ?? 0);

                out[match.sym] = {
                    symbol: match.sym,
                    price,
                    change24h: Number.isFinite(change24h) ? Number(change24h.toFixed(2)) : 0,
                    high24h: Number.isFinite(high24h) && high24h > 0 ? high24h : price,
                    low24h: Number.isFinite(low24h) && low24h > 0 ? low24h : price,
                    volume24h: Number.isFinite(volume24h) && volume24h >= 0 ? volume24h : 0,
                    updatedAt: nowIso
                };
            }
            if (Object.keys(out).length > 0) return out;
        } catch {
            // Try next Binance host
        } finally {
            clearTimeout(timer);
        }
    }

    return out;
}

/**
 * Fetches 100% real OHLCV klines from Binance Public API (`/api/v3/klines`).
 * Supports pagination via `to` (unix seconds) -> `endTime` (ms) for seamless lazy loading!
 */
export async function fetchBinanceKlines(params: {
    symbol: string;
    interval: CandleInterval;
    from?: number;
    to?: number;
    limit?: number;
}): Promise<NormalizedCandle[] | null> {
    const pair = toBinancePair(params.symbol);
    if (!pair) return null;

    const binanceInterval = mapIntervalToBinance(params.interval);
    const limit = Math.max(10, Math.min(params.limit || 500, 1000));
    const qs = new URLSearchParams({
        symbol: pair,
        interval: binanceInterval,
        limit: String(limit)
    });
    if (params.from && params.from > 0) {
        qs.set('startTime', String(Math.floor(params.from * 1000)));
    }
    if (params.to && params.to > 0) {
        qs.set('endTime', String(Math.floor(params.to * 1000)));
    }

    for (const host of BINANCE_HOSTS) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
            const res = await fetch(`${host}/api/v3/klines?${qs.toString()}`, {
                signal: controller.signal,
                headers: { Accept: 'application/json' }
            });
            if (!res.ok) continue;
            const rows = (await res.json()) as Array<any>;
            if (!Array.isArray(rows) || rows.length === 0) continue;

            const bars = sanitizeAndSortCandles(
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
            // Try secondary host
        } finally {
            clearTimeout(timer);
        }
    }

    return null;
}

/**
 * Lightweight health check for `/api/health/markets`.
 */
export async function probeBinanceHealth(): Promise<{
    ok: boolean;
    httpStatus: number | string;
    latencyMs: number;
    samplePrice?: number;
}> {
    const start = Date.now();
    for (const host of BINANCE_HOSTS) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3200);
        try {
            const res = await fetch(`${host}/api/v3/ticker/price?symbol=BTCUSDT`, {
                signal: controller.signal
            });
            if (res.ok) {
                const json = (await res.json()) as { price?: string };
                const px = Number(json?.price);
                return {
                    ok: Number.isFinite(px) && px > 0,
                    httpStatus: res.status,
                    latencyMs: Date.now() - start,
                    samplePrice: Number.isFinite(px) ? px : undefined
                };
            }
        } catch {
            // try next host
        } finally {
            clearTimeout(timer);
        }
    }
    return { ok: false, httpStatus: 'UNREACHABLE', latencyMs: Date.now() - start };
}
