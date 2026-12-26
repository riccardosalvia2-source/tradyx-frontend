// ============================================================================
// TRADYX API GATEWAY — ATLAS LIVE MARKETS PROXY (api/atlas/markets.ts)
// Server-side authenticated proxy for Twelve Data, Finnhub, CoinGecko,
// Open ExchangeRate API, and Yahoo Finance with 10s distributed caching.
// ============================================================================

import { ApiRequest, ApiResponse, getQueryParam, handleCorsAndMethod } from '../_lib/http';
import { verifyAuth } from '../_lib/authGuard';
import { marketsQuerySchema, sendValidationError } from '../_lib/validators';
import { AI_RATE_LIMIT, applyRateLimitOrReject, CACHE_TTL, withCache } from '../_lib/cacheAndRateLimit';
import { resilientFetchJson } from '../_lib/resilience';

export interface NormalizedMarketQuote {
    symbol: string;
    price: number;
    changePct: number;
    source: 'twelvedata' | 'finnhub' | 'coingecko' | 'yahoo' | 'fx_api';
    updatedAt: string;
}

export interface MarketsGatewayResponse {
    crypto: Record<string, { price: number; change24h: number }>;
    fx: Record<string, number>;
    quotes: Record<string, NormalizedMarketQuote>;
    providersUsed: string[];
    cachedAt: string;
    cacheHit?: boolean;
    cacheLayer?: string;
    stale?: boolean;
}

const CRYPTO_SYMBOLS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'LINK'];

/** Twelve Data / Finnhub sometimes answer HTTP 200 with an "out of credits" error body. */
const isQuotaBody = (body: any): boolean =>
    Boolean(body && typeof body === 'object' && (body.code === 429 || body.code === 402 || /credits|limit/i.test(String(body.message || body.error || ''))) && body.status === 'error');

async function fetchCoinGeckoQuotes(): Promise<Record<string, { price: number; change24h: number }>> {
    const result: Record<string, { price: number; change24h: number }> = {};
    const raw = await resilientFetchJson(
        'coingecko',
        'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana,binancecoin,ripple,chainlink&vs_currencies=usd&include_24hr_change=true',
        { timeoutMs: 3200 }
    );
    if (!raw) return result;

    try {
        const data = raw as Record<string, { usd?: number; usd_24h_change?: number }>;
        const mapping: Record<string, string> = {
            bitcoin: 'BTC',
            ethereum: 'ETH',
            solana: 'SOL',
            binancecoin: 'BNB',
            ripple: 'XRP',
            chainlink: 'LINK'
        };
        for (const [cgId, sym] of Object.entries(mapping)) {
            const entry = data?.[cgId];
            if (entry && typeof entry.usd === 'number' && Number.isFinite(entry.usd)) {
                result[sym] = {
                    price: Number(entry.usd),
                    change24h: Number((entry.usd_24h_change ?? 0).toFixed(2))
                };
            }
        }
    } catch {
        // Ignore parse error
    }
    return result;
}

/** Secondary crypto source (Binance public ticker) used when CoinGecko is down or rate-limited. */
async function fetchBinanceCryptoQuotes(): Promise<Record<string, { price: number; change24h: number }>> {
    const result: Record<string, { price: number; change24h: number }> = {};
    const pairs = JSON.stringify(CRYPTO_SYMBOLS.map((s) => `${s}USDT`));
    const raw = await resilientFetchJson<Array<{ symbol?: string; lastPrice?: string; priceChangePercent?: string }>>(
        'binance',
        `https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(pairs)}`,
        { timeoutMs: 3000 }
    );
    if (!Array.isArray(raw)) return result;
    for (const t of raw) {
        const sym = String(t?.symbol || '').replace(/USDT$/, '');
        const price = Number(t?.lastPrice);
        if (sym && Number.isFinite(price) && price > 0) {
            result[sym] = { price, change24h: Number(Number(t?.priceChangePercent ?? 0).toFixed(2)) };
        }
    }
    return result;
}

async function fetchExchangeRates(): Promise<{ rates: Record<string, number>; provider: string | null }> {
    const primary = await resilientFetchJson<{ rates?: Record<string, number> }>(
        'open_er_api',
        'https://open.er-api.com/v6/latest/USD',
        { timeoutMs: 3200 }
    );
    if (primary?.rates && typeof primary.rates === 'object') return { rates: primary.rates, provider: 'open_er_api' };

    // Fallback: ECB reference rates via Frankfurter (no key)
    const secondary = await resilientFetchJson<{ rates?: Record<string, number> }>(
        'frankfurter',
        'https://api.frankfurter.app/latest?from=USD',
        { timeoutMs: 3200 }
    );
    if (secondary?.rates && typeof secondary.rates === 'object') {
        return { rates: { USD: 1, ...secondary.rates }, provider: 'frankfurter' };
    }
    return { rates: {}, provider: null };
}

async function fetchTwelveDataQuotes(
    symbols: string[],
    apiKey: string
): Promise<Record<string, NormalizedMarketQuote>> {
    const quotes: Record<string, NormalizedMarketQuote> = {};
    if (!apiKey || symbols.length === 0) return quotes;

    const batch = symbols.slice(0, 8).join(',');
    const url = `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(batch)}&apikey=${encodeURIComponent(apiKey)}`;
    const raw = await resilientFetchJson('twelvedata', url, { timeoutMs: 3800, isQuotaBody });
    if (!raw) return quotes;

    try {
        const payload = raw as Record<string, any>;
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
    if (!apiKey || symbols.length === 0) return quotes;

    const nowIso = new Date().toISOString();
    const subset = symbols.slice(0, 6);
    await Promise.all(
        subset.map(async (sym) => {
            const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym)}&token=${encodeURIComponent(apiKey)}`;
            const raw = await resilientFetchJson<{ c?: number; dp?: number }>('finnhub', url, { timeoutMs: 2800 });
            if (!raw) return;
            try {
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

async function fetchYahooFallbackQuotes(
    symbols: string[]
): Promise<Record<string, NormalizedMarketQuote>> {
    const quotes: Record<string, NormalizedMarketQuote> = {};
    if (symbols.length === 0) return quotes;

    const nowIso = new Date().toISOString();
    const subset = symbols.slice(0, 4);
    await Promise.all(
        subset.map(async (sym) => {
            const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=2d`;
            const json = await resilientFetchJson<any>('yahoo', url, { timeoutMs: 2600 });
            if (!json) return;
            try {
                const meta = json?.chart?.result?.[0]?.meta;
                const price = Number(meta?.regularMarketPrice);
                const prevClose = Number(meta?.chartPreviousClose || meta?.previousClose);
                if (Number.isFinite(price) && price > 0) {
                    const changePct =
                        Number.isFinite(prevClose) && prevClose > 0
                            ? Number((((price - prevClose) / prevClose) * 100).toFixed(2))
                            : 0;
                    quotes[sym.toUpperCase()] = {
                        symbol: sym.toUpperCase(),
                        price,
                        changePct,
                        source: 'yahoo',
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

    // Optional auth identification (non-blocking for public market quotes, verifies JWT if provided)
    const auth = await verifyAuth(req, res, { requireAuth: false });

    // Anti-scraping: 120 req/min per user (60 per anonymous IP). Cached, but still bounded.
    const allowed = await applyRateLimitOrReject(
        req,
        res,
        'atlas_markets',
        auth?.userId,
        auth?.userId ? 120 : 60,
        AI_RATE_LIMIT.WINDOW_SECONDS
    );
    if (!allowed) return;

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
    const cacheKey = `tradyx:atlas:markets:v1:${iso2 || 'GLOBAL'}:${category}:${symbols.join(',') || 'CORE'}`;

    const cached = await withCache<MarketsGatewayResponse>(
        cacheKey,
        CACHE_TTL.MARKETS_SECONDS,
        async () => {
            const providersUsed: string[] = [];
            const twelveDataKey = (process.env.TWELVEDATA_API_KEY || '').trim();
            const finnhubKey = (process.env.FINNHUB_API_KEY || '').trim();

            const targetEquitySymbols =
                symbols.length > 0 ? symbols : ['SPY', 'QQQ', 'NVDA', 'AAPL', 'MSFT', 'TSLA'];

            let [crypto, fxRes] = await Promise.all([fetchCoinGeckoQuotes(), fetchExchangeRates()]);
            if (Object.keys(crypto).length > 0) {
                providersUsed.push('coingecko');
            } else {
                crypto = await fetchBinanceCryptoQuotes();
                if (Object.keys(crypto).length > 0) providersUsed.push('binance');
            }
            const fx = fxRes.rates;
            if (fxRes.provider) providersUsed.push(fxRes.provider);

            let quotes: Record<string, NormalizedMarketQuote> = {};

            if (twelveDataKey) {
                const tdQuotes = await fetchTwelveDataQuotes(targetEquitySymbols, twelveDataKey);
                quotes = { ...quotes, ...tdQuotes };
                if (Object.keys(tdQuotes).length > 0) providersUsed.push('twelvedata');
            }

            const missingAfterTd = targetEquitySymbols.filter((s) => !quotes[s]);
            if (finnhubKey && missingAfterTd.length > 0) {
                const fhQuotes = await fetchFinnhubQuotes(missingAfterTd, finnhubKey);
                quotes = { ...quotes, ...fhQuotes };
                if (Object.keys(fhQuotes).length > 0) providersUsed.push('finnhub');
            }

            const missingAfterFh = targetEquitySymbols.filter((s) => !quotes[s]);
            if (missingAfterFh.length > 0 && symbols.length > 0) {
                const yhQuotes = await fetchYahooFallbackQuotes(missingAfterFh);
                quotes = { ...quotes, ...yhQuotes };
                if (Object.keys(yhQuotes).length > 0) providersUsed.push('yahoo');
            }

            return {
                crypto,
                fx,
                quotes,
                providersUsed,
                cachedAt: new Date().toISOString()
            };
        },
        {
            // If every provider failed, serve the last good snapshot instead of an empty payload.
            isUsable: (d) => Object.keys(d.crypto).length + Object.keys(d.quotes).length > 0,
            staleTtlSeconds: 6 * 3600
        }
    );

    res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=20');
    res.setHeader('X-Tradyx-Cache', `${cached.hit ? (cached.stale ? 'STALE' : 'HIT') : 'MISS'} (${cached.layer})`);
    res.status(200).json({
        ...cached.data,
        cacheHit: cached.hit,
        cacheLayer: cached.layer,
        stale: cached.stale
    });
}
