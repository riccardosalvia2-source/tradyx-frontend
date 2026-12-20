// ============================================================================
// TRADYX API GATEWAY — MULTI-ASSET HISTORICAL & INTRADAY CANDLES
// (api/candles.ts)
// GET /api/candles?symbol=BTC/USD&interval=1h&from=...&to=...&limit=500
// Normalized { time, open, high, low, close, volume } with EODHD primary,
// Yahoo Finance (yahoo-finance2) & CoinGecko fallbacks, and multi-tier caching.
// ============================================================================

import { z } from 'zod';
import { ApiRequest, ApiResponse, getQueryParam, handleCorsAndMethod } from './_lib/http';
import { verifyAuth } from './_lib/authGuard';
import {
    CandleInterval,
    getMultiAssetCandles,
    isIntradayInterval,
    isMarketOpenNow,
    resolveSymbol
} from '../src/lib/api-clients/index';

const INTERVAL_MAP: Record<string, CandleInterval> = {
    '1m': '1m',
    '5m': '5m',
    '15m': '15m',
    '30m': '30m',
    '1h': '1h',
    '1H': '1h',
    '4h': '4h',
    '4H': '4h',
    '1d': '1D',
    '1D': '1D',
    '1w': '1W',
    '1W': '1W',
    '1M': '1M',
    '1mo': '1M',
    all: 'ALL',
    ALL: 'ALL'
};

const candlesQuerySchema = z.object({
    symbol: z
        .string()
        .trim()
        .min(1, 'Simbolo obbligatorio')
        .max(24, 'Simbolo troppo lungo')
        .regex(/^[A-Za-z0-9._/\-^& ]{1,24}$/, 'Ticker non valido'),
    interval: z
        .string()
        .trim()
        .default('1h')
        .transform((val) => INTERVAL_MAP[val] || INTERVAL_MAP[val.toLowerCase()] || '1h'),
    from: z.coerce.number().int().nonnegative().optional(),
    to: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().min(10).max(10000).optional()
});

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!handleCorsAndMethod(req, res, ['GET'])) return;

    // Non-blocking JWT verification (compatible with both Supabase & local sessions)
    await verifyAuth(req, res, { requireAuth: false });

    const rawFrom = getQueryParam(req, 'from');
    const rawTo = getQueryParam(req, 'to');
    const rawLimit = getQueryParam(req, 'limit');

    const parsed = candlesQuerySchema.safeParse({
        symbol: getQueryParam(req, 'symbol') || 'BTC/USD',
        interval: getQueryParam(req, 'interval') || '1h',
        from: rawFrom ? Number(rawFrom) : undefined,
        to: rawTo ? Number(rawTo) : undefined,
        limit: rawLimit ? Number(rawLimit) : undefined
    });

    if (!parsed.success) {
        res.status(400).json({
            error: 'VALIDATION_ERROR',
            message: 'Parametri candele non validi.',
            details: parsed.error.issues.map((i) => ({
                field: i.path.join('.'),
                message: i.message
            }))
        });
        return;
    }

    const { symbol, interval, from, to, limit } = parsed.data;
    const mappedSym = resolveSymbol(symbol);
    const marketSession = isMarketOpenNow(mappedSym.assetClass);

    try {
        const result = await getMultiAssetCandles({
            symbol,
            interval: interval as CandleInterval,
            from,
            to,
            limit: limit ?? (isIntradayInterval(interval as CandleInterval) ? 500 : 5000)
        });

        const maxAge = !marketSession.isOpen
            ? 1200
            : isIntradayInterval(result.interval)
            ? 35
            : 3600;
        res.setHeader(
            'Cache-Control',
            `public, s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 4}`
        );
        res.setHeader(
            'X-Tradyx-Candle-Source',
            `${result.source}${result.cached ? ` (${result.cacheLayer || 'cache'})` : ''}`
        );

        res.status(200).json({
            ...result,
            marketClosed: !marketSession.isOpen,
            marketStatusLabel: marketSession.badgeLabel
        });
    } catch {
        // Never emit unhandled 500s to the chart UI
        res.status(200).json({
            symbol: symbol.toUpperCase(),
            interval,
            candles: [],
            source: 'fallback',
            isLive: false,
            marketClosed: !marketSession.isOpen,
            marketStatusLabel: marketSession.badgeLabel,
            hasMoreHistory: false,
            earliestTime: null,
            latestTime: null,
            notice: marketSession.isOpen
                ? 'Provider storico temporaneamente non raggiungibile.'
                : "Mercato chiuso — ultimo storico disponibile all'apertura."
        });
    }
}
