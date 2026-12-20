// ============================================================================
// TRADYX API GATEWAY — ATLAS LIVE MARKETS PROXY (api/atlas/markets.ts)
// Ordered low-rate-limit multi-asset cascade + adaptive SWR caching:
// - Crypto (24/7 LIVE): Binance Public -> Kraken/Coinbase -> CoinGecko backup
// - FX: Frankfurter API (ECB) + Open ExchangeRate API
// - Equities/Indices/Commodities/Bonds/ETFs: EODHD (if key) -> Finnhub -> Yahoo -> TwelveData (throttled)
// - On closed markets (weekends/off-hours): returns exact last close price with
//   adaptive 20m cache & marketClosed flag — NEVER an error!
// ============================================================================

import { ApiRequest, ApiResponse, getQueryParam, handleCorsAndMethod } from '../_lib/http';
import { verifyAuth } from '../_lib/authGuard';
import { marketsQuerySchema, sendValidationError } from '../_lib/validators';
import { withCache } from '../_lib/cacheAndRateLimit';
import {
    EnrichedMarketQuote,
    fetchCoinGeckoSimplePrices,
    fetchOrderedMultiAssetQuotes,
    isMarketOpenNow
} from '../../src/lib/api-clients/index';

export interface MarketsGatewayResponse {
    crypto: Record<string, { price: number; change24h: number }>;
    fx: Record<string, number>;
    quotes: Record<string, EnrichedMarketQuote>;
    providersUsed: string[];
    marketClosed: boolean;
    marketStatusLabel: string;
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
                'User-Agent': 'Tradyx-API-Gateway/2.6'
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
    const equitySession = isMarketOpenNow('STOCKS');
    // Crypto stays fresh every 30s; per-ticker cache inside fetchOrderedMultiAssetQuotes holds closed stocks for 20m!
    const gatewayTtlSec = 30;
    const cacheKey = `tradyx:atlas:markets:v3:${iso2 || 'GLOBAL'}:${category}:${symbols.join(',') || 'CORE'}`;

    try {
        const cached = await withCache<MarketsGatewayResponse>(
            cacheKey,
            gatewayTtlSec,
            async () => {
                const targetSymbols = symbols.length > 0 ? symbols : CORE_GLOBAL_SYMBOLS;

                const [crypto, fx, ordered] = await Promise.all([
                    fetchCoinGeckoSimplePrices(),
                    fetchRealExchangeRates(),
                    fetchOrderedMultiAssetQuotes(targetSymbols)
                ]);

                const providersUsed = [...ordered.providersUsed];
                if (Object.keys(crypto).length > 0) providersUsed.unshift('binance_kraken_crypto');
                if (Object.keys(fx).length > 0) providersUsed.push('frankfurter_fx');

                const hasAnyRealData =
                    Object.keys(crypto).length > 0 ||
                    Object.keys(fx).length > 0 ||
                    Object.keys(ordered.quotes).length > 0;

                return {
                    crypto,
                    fx,
                    quotes: ordered.quotes,
                    providersUsed,
                    marketClosed: !equitySession.isOpen,
                    marketStatusLabel: equitySession.badgeLabel,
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

        res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=120');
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
            marketClosed: !equitySession.isOpen,
            marketStatusLabel: equitySession.badgeLabel,
            isLive: false,
            cachedAt: new Date().toISOString()
        });
    }
}
