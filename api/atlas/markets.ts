// ============================================================================
// TRADYX API GATEWAY — ATLAS LIVE MARKETS PROXY (api/atlas/markets.ts)
// 100% REAL multi-asset quotes:
// - Crypto: CoinGecko -> Binance Public Ticker fallback
// - FX: Frankfurter API (ECB) + Open ExchangeRate API
// - Stocks, Indices, Commodities, Bonds, ETFs: EODHD (if configured) -> Yahoo Finance
//   (with Twelve Data / Finnhub supplementary support) + 12s distributed SWR cache.
// ============================================================================

import { ApiRequest, ApiResponse, getQueryParam, handleCorsAndMethod } from '../_lib/http';
import { verifyAuth } from '../_lib/authGuard';
import { marketsQuerySchema, sendValidationError } from '../_lib/validators';
import { CACHE_TTL, withCache } from '../_lib/cacheAndRateLimit';
import {
    NormalizedQuote,
    fetchCoinGeckoSimplePrices,
    fetchEodhdRealTimeQuotes,
    fetchYahooQuotes,
    isEodhdConfigured
} from '../../src/lib/api-clients/index';

export interface NormalizedMarketQuote {
    symbol: string;
    price: number;
    changePct: number;
    dayHigh?: number;
    dayLow?: number;
    source: 'eodhd' | 'twelvedata' | 'finnhub' | 'coingecko' | 'binance' | 'yahoo' | 'fx_api';
    updatedAt: string;
}

export interface MarketsGatewayResponse {
    crypto: Record<string, { price: number; change24h: number }>;
    fx: Record<string, number>;
    quotes: Record<string, NormalizedMarketQuote>;
    providersUsed: string[];
    isLive: boolean;
    cachedAt: string;
    cacheHit?: boolean;
    cacheStale?: boolean;
    cacheLayer?: 'upstash_redis' | 'memory';
}

const CORE_GLOBAL_SYMBOLS = [
    'SPX',
    'NDX',
    'DJI',
    'DAX',
    'FTSEMIB',
    'FTSE100',
    'CAC40',
    'N225',
    'HSI',
    'NVDA',
    'AAPL',
    'MSFT',
    'TSLA',
    'UCG.MI',
    'RACE.MI',
    'XAU/USD',
    'XAG/USD',
    'WTI',
    'BRENT',
    'US10Y',
    'SPY',
    'QQQ'
];

async function fetchWithTimeout(url: string, timeoutMs = 3500): Promise<Response | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: {
                Accept: 'application/json',
                'User-Agent': 'Tradyx-API-Gateway/2.5'
            }
        });
        return res.ok ? res : null;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function fetchRealExchangeRates(): Promise<Record<string, number>> {
    const rates: Record<string, number> = { USD: 1 };

    const [frankfurterRes, openErRes] = await Promise.all([
        fetchWithTimeout('https://api.frankfurter.app/latest?from=USD', 3200),
        fetchWithTimeout('https://open.er-api.com/v6/latest/USD', 3200)
    ]);

    if (openErRes) {
        try {
            const data = (await openErRes.json()) as { rates?: Record<string, number> };
            if (data?.rates && typeof data.rates === 'object') {
                Object.assign(rates, data.rates);
            }
        } catch {
            // ignore
        }
    }

    // Prefer Frankfurter ECB reference rates for major currencies when available
    if (frankfurterRes) {
        try {
            const data = (await frankfurterRes.json()) as { rates?: Record<string, number> };
            if (data?.rates && typeof data.rates === 'object') {
                Object.assign(rates, data.rates);
            }
        } catch {
            // ignore
        }
    }

    return Object.keys(rates).length > 1 ? rates : {};
}

async function fetchTwelveDataQuotes(
    symbols: string[],
    apiKey: string
): Promise<Record<string, NormalizedMarketQuote>> {
    const quotes: Record<string, NormalizedMarketQuote> = {};
    if (!apiKey || apiKey === 'your_twelvedata_api_key' || symbols.length === 0) return quotes;

    const batch = symbols.slice(0, 8).join(',');
    const url = `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(batch)}&apikey=${encodeURIComponent(apiKey)}`;
    const res = await fetchWithTimeout(url, 3800);
    if (!res) return quotes;

    try {
        const payload = (await res.json()) as Record<string, any>;
        const nowIso = new Date().toISOString();
        const entries =
            payload?.symbol && payload?.close
                ? [[String(payload.symbol), payload]]
                : Object.entries(payload || {});

        for (const [sym, raw] of entries) {
            const price = Number(raw?.close ?? raw?.price);
            const changePct = Number(raw?.percent_change ?? 0);
            if (Number.isFinite(price) && price > 0) {
                quotes[sym.toUpperCase()] = {
                    symbol: sym.toUpperCase(),
                    price,
                    changePct: Number.isFinite(changePct) ? Number(changePct.toFixed(2)) : 0,
                    source: 'twelvedata',
                    updatedAt: nowIso
                };
            }
        }
    } catch {
        // Ignore parse error
    }
    return quotes;
}

async function fetchFinnhubQuotes(
    symbols: string[],
    apiKey: string
): Promise<Record<string, NormalizedMarketQuote>> {
    const quotes: Record<string, NormalizedMarketQuote> = {};
    if (!apiKey || apiKey === 'your_finnhub_api_key' || symbols.length === 0) return quotes;

    const nowIso = new Date().toISOString();
    const subset = symbols.slice(0, 6);
    await Promise.all(
        subset.map(async (sym) => {
            const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym)}&token=${encodeURIComponent(apiKey)}`;
            const res = await fetchWithTimeout(url, 2800);
            if (!res) return;
            try {
                const raw = (await res.json()) as { c?: number; dp?: number };
                if (typeof raw?.c === 'number' && raw.c > 0) {
                    quotes[sym.toUpperCase()] = {
                        symbol: sym.toUpperCase(),
                        price: raw.c,
                        changePct: typeof raw.dp === 'number' ? Number(raw.dp.toFixed(2)) : 0,
                        source: 'finnhub',
                        updatedAt: nowIso
                    };
                }
            } catch {
                // Ignore parse error
            }
        })
    );
    return quotes;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!handleCorsAndMethod(req, res, ['GET'])) return;

    await verifyAuth(req, res, { requireAuth: false });

    const parsed = marketsQuerySchema.safeParse({
        iso2: getQueryParam(req, 'iso2'),
        symbols: getQueryParam(req, 'symbols'),
        category: getQueryParam(req, 'category')
    });

    if (!parsed.success) {
        sendValidationError(res, parsed.error);
        return;
    }

    const { iso2, symbols = [], category = 'ALL' } = parsed.data;
    const cacheKey = `tradyx:atlas:markets:v2:${iso2 || 'GLOBAL'}:${category}:${symbols.join(',') || 'CORE'}`;

    try {
        const cached = await withCache<MarketsGatewayResponse>(
            cacheKey,
            CACHE_TTL.MARKETS_SECONDS,
            async () => {
                const providersUsed: string[] = [];
                const twelveDataKey = (process.env.TWELVEDATA_API_KEY || '').trim();
                const finnhubKey = (process.env.FINNHUB_API_KEY || '').trim();

                const targetSymbols = symbols.length > 0 ? symbols : CORE_GLOBAL_SYMBOLS;

                const [crypto, fx] = await Promise.all([
                    fetchCoinGeckoSimplePrices(), // CoinGecko with automatic Binance Public Ticker fallback
                    fetchRealExchangeRates()
                ]);

                if (Object.keys(crypto).length > 0) providersUsed.push('coingecko_binance');
                if (Object.keys(fx).length > 0) providersUsed.push('frankfurter_fx');

                let quotes: Record<string, NormalizedMarketQuote> = {};

                // 1. Primary multi-market source: EODHD (when EODHD_API_KEY is configured)
                if (isEodhdConfigured()) {
                    const eodQuotes = await fetchEodhdRealTimeQuotes(targetSymbols);
                    for (const [k, q] of Object.entries(eodQuotes)) {
                        quotes[k] = {
                            symbol: q.symbol,
                            price: q.price,
                            changePct: q.changePct,
                            dayHigh: q.dayHigh,
                            dayLow: q.dayLow,
                            source: 'eodhd',
                            updatedAt: q.updatedAt
                        };
                    }
                    if (Object.keys(eodQuotes).length > 0) providersUsed.push('eodhd');
                }

                // 2. Automatic free real fallback: Yahoo Finance (fetch all core global symbols in chunks)
                const missingAfterEod = targetSymbols.filter((s) => !quotes[s.toUpperCase()]);
                if (missingAfterEod.length > 0) {
                    const chunk1 = missingAfterEod.slice(0, 10);
                    const chunk2 = missingAfterEod.slice(10, 22);
                    const [yh1, yh2] = await Promise.all([
                        fetchYahooQuotes(chunk1),
                        chunk2.length > 0
                            ? fetchYahooQuotes(chunk2)
                            : Promise.resolve<Record<string, NormalizedQuote>>({})
                    ]);
                    const combinedYahoo: Record<string, NormalizedQuote> = { ...yh1, ...yh2 };
                    for (const [k, q] of Object.entries(combinedYahoo)) {
                        quotes[k] = {
                            symbol: q.symbol,
                            price: q.price,
                            changePct: q.changePct,
                            dayHigh: q.dayHigh,
                            dayLow: q.dayLow,
                            source: 'yahoo',
                            updatedAt: q.updatedAt
                        };
                    }
                    if (Object.keys(combinedYahoo).length > 0) providersUsed.push('yahoo');
                }

                // 3. Optional Twelve Data / Finnhub supplement for any still-missing symbols
                const missingAfterYahoo = targetSymbols.filter((s) => !quotes[s.toUpperCase()]);
                if (twelveDataKey && missingAfterYahoo.length > 0) {
                    const tdQuotes = await fetchTwelveDataQuotes(missingAfterYahoo, twelveDataKey);
                    quotes = { ...quotes, ...tdQuotes };
                    if (Object.keys(tdQuotes).length > 0) providersUsed.push('twelvedata');
                }

                const missingAfterTd = targetSymbols.filter((s) => !quotes[s.toUpperCase()]);
                if (finnhubKey && missingAfterTd.length > 0) {
                    const fhQuotes = await fetchFinnhubQuotes(missingAfterTd, finnhubKey);
                    quotes = { ...quotes, ...fhQuotes };
                    if (Object.keys(fhQuotes).length > 0) providersUsed.push('finnhub');
                }

                const hasAnyRealData =
                    Object.keys(crypto).length > 0 ||
                    Object.keys(fx).length > 0 ||
                    Object.keys(quotes).length > 0;

                return {
                    crypto,
                    fx,
                    quotes,
                    providersUsed,
                    isLive: hasAnyRealData,
                    cachedAt: new Date().toISOString()
                };
            },
            {
                isValidPayload: (data) =>
                    Object.keys(data.crypto).length > 0 ||
                    Object.keys(data.fx).length > 0 ||
                    Object.keys(data.quotes).length > 0
            }
        );

        res.setHeader('Cache-Control', 'public, s-maxage=12, stale-while-revalidate=30');
        res.setHeader(
            'X-Tradyx-Cache',
            cached.stale ? 'STALE-FALLBACK' : `${cached.hit ? 'HIT' : 'MISS'} (${cached.layer})`
        );
        res.status(200).json({
            ...cached.data,
            cacheHit: cached.hit,
            cacheStale: cached.stale,
            cacheLayer: cached.layer
        });
    } catch {
        res.status(200).json({
            crypto: {},
            fx: {},
            quotes: {},
            providersUsed: [],
            isLive: false,
            cachedAt: new Date().toISOString()
        });
    }
}
