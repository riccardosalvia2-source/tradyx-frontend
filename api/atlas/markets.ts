// ============================================================================
// TRADYX API GATEWAY — 100% REAL MULTI-ASSET MARKETS PROXY (api/atlas/markets.ts)
// - Crypto (24/7): Binance Public `/api/v3/ticker/24hr` (primary) -> CoinGecko backup
// - Traditional (Stocks, Indices, FX, Commodities, Bonds, ETFs):
//   Finnhub (`/api/v1/quote`) + EODHD (if configured) + Twelve Data (rate-limited)
//   + Yahoo Finance (`yahoo-finance2` batched quote())
// - Server-side SWR caching: 10s crypto / adaptive per-ticker cache for traditional
// ============================================================================

import { ApiRequest, ApiResponse, getQueryParam, handleCorsAndMethod } from '../_lib/http';
import { verifyAuth } from '../_lib/authGuard';
import { marketsQuerySchema, sendValidationError } from '../_lib/validators';
import { withCache } from '../_lib/cacheAndRateLimit';
import { sendMarketsHealthResponse } from '../_lib/marketsHealth';
import { NormalizedQuote } from '../../src/lib/api-clients/types';
import { fetchBinance24hrTickers } from '../../src/lib/api-clients/binanceClient';
import { fetchCoinGeckoSimplePrices } from '../../src/lib/api-clients/coingeckoClient';
import { fetchEodhdRealTimeQuotes, isEodhdConfigured } from '../../src/lib/api-clients/eodhdClient';
import { fetchFinnhubQuotes, isFinnhubConfigured } from '../../src/lib/api-clients/finnhubClient';
import {
    fetchTwelveDataQuotes,
    isTwelveDataConfigured
} from '../../src/lib/api-clients/twelveDataClient';
import { fetchYahooQuotes } from '../../src/lib/api-clients/yahooClient';
import { fetchCnbcQuotes } from '../../src/lib/api-clients/cnbcClient';
import { getMarketStatusInfo } from '../../src/lib/api-clients/marketHours';
import { normalizeCountryCodes } from '../../src/lib/api-clients/symbolMapper';

export interface MarketsGatewayResponse {
    crypto: Record<
        string,
        {
            price: number;
            change24h: number;
            high24h?: number;
            low24h?: number;
            volume24h?: number;
            source?: string;
        }
    >;
    fx: Record<string, number>;
    quotes: Record<string, NormalizedQuote>;
    providersUsed: string[];
    marketStatus: {
        crypto: 'open' | 'closed';
        equities: 'open' | 'closed';
        forex: 'open' | 'closed';
    };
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
    'NIFTY50',
    'EUR/USD',
    'GBP/USD',
    'USD/JPY',
    'USD/CHF',
    'AUD/USD',
    'USD/CAD',
    'USD/CNY',
    'DXY',
    'NVDA',
    'AAPL',
    'MSFT',
    'TSLA',
    'TSM',
    'ASML.AS',
    'UCG.MI',
    'RACE.MI',
    'MC.PA',
    'SAP.DE',
    'XAU/USD',
    'XAG/USD',
    'WTI',
    'BRENT',
    'NATGAS',
    'COPPER',
    'US10Y',
    'US2Y',
    'BTP10Y',
    'DE10Y',
    'UK10Y',
    'JP10Y',
    'FR10Y',
    'SPY',
    'QQQ',
    'VWCE',
    'GLD',
    'TLT',
    'EEM'
];

// Per-ticker warm SWR cache for traditional markets (60s open / 30m closed)
const tradQuotesCache = new Map<string, { quote: NormalizedQuote; freshUntil: number }>();

async function fetchRealFxRates(): Promise<Record<string, number>> {
    const rates: Record<string, number> = { USD: 1 };
    const urls = [
        'https://open.er-api.com/v6/latest/USD',
        'https://api.frankfurter.app/latest?from=USD'
    ];
    await Promise.all(
        urls.map(async (url) => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 3500);
            try {
                const res = await fetch(url, { signal: controller.signal });
                if (!res.ok) return;
                const json = (await res.json()) as { rates?: Record<string, number> };
                if (json?.rates && typeof json.rates === 'object') {
                    Object.assign(rates, json.rates);
                }
            } catch {
                // ignore
            } finally {
                clearTimeout(timer);
            }
        })
    );
    return Object.keys(rates).length > 1 ? rates : {};
}

export async function fetchAllRealMarketsData(symbols: string[]): Promise<MarketsGatewayResponse> {
    const now = Date.now();
    const providersUsed: string[] = [];
    const equityStatus = getMarketStatusInfo('STOCKS');
    const fxStatus = getMarketStatusInfo('FOREX');
    const tradTtlMs = (equityStatus.isOpen ? 30 : 1200) * 1000;

    // 1. Crypto (24/7): Binance Public `/api/v3/ticker/24hr` primary -> CoinGecko backup
    const [binanceTickers, fx] = await Promise.all([
        fetchBinance24hrTickers(),
        fetchRealFxRates()
    ]);

    const crypto: MarketsGatewayResponse['crypto'] = {};
    for (const [sym, q] of Object.entries(binanceTickers)) {
        crypto[sym] = {
            price: q.price,
            change24h: q.change24h,
            high24h: q.high24h,
            low24h: q.low24h,
            volume24h: q.volume24h,
            source: 'binance'
        };
    }
    if (Object.keys(crypto).length > 0) {
        providersUsed.push('binance');
    } else {
        const cg = await fetchCoinGeckoSimplePrices();
        for (const [sym, q] of Object.entries(cg)) {
            crypto[sym] = { price: q.price, change24h: q.change24h, source: 'coingecko' };
        }
        if (Object.keys(crypto).length > 0) providersUsed.push('coingecko');
    }
    if (Object.keys(fx).length > 0) providersUsed.push('frankfurter_fx');

    // 2. Traditional markets with per-ticker SWR cache
    const quotes: Record<string, NormalizedQuote> = {};
    const needFetch: string[] = [];
    for (const s of symbols) {
        const up = s.toUpperCase();
        const hit = tradQuotesCache.get(up);
        if (hit && hit.freshUntil > now) {
            quotes[up] = hit.quote;
        } else {
            needFetch.push(up);
        }
    }

    const storeFresh = (batch: Record<string, NormalizedQuote>, tag: string) => {
        const keys = Object.keys(batch);
        if (keys.length === 0) return;
        if (!providersUsed.includes(tag)) providersUsed.push(tag);
        for (const [sym, q] of Object.entries(batch)) {
            const up = sym.toUpperCase();
            tradQuotesCache.set(up, { quote: q, freshUntil: now + tradTtlMs });
            quotes[up] = q;
        }
    };

    if (needFetch.length > 0) {
        // 2a. Twelve Data single-request BATCH `/quote?symbol=...` (when TWELVEDATA_API_KEY is configured)
        if (isTwelveDataConfigured()) {
            const td = await fetchTwelveDataQuotes(needFetch);
            storeFresh(td, 'twelvedata');
        }

        // 2b. Finnhub `/api/v1/quote` for US equities (when FINNHUB_API_KEY is configured, 60 req/min)
        const afterTd = needFetch.filter((s) => !quotes[s]);
        if (afterTd.length > 0 && isFinnhubConfigured()) {
            const fh = await fetchFinnhubQuotes(afterTd);
            storeFresh(fh, 'finnhub');
        }

        // 2c. EODHD if configured
        const afterFh = needFetch.filter((s) => !quotes[s]);
        if (afterFh.length > 0 && isEodhdConfigured()) {
            const eod = await fetchEodhdRealTimeQuotes(afterFh);
            storeFresh(eod, 'eodhd');
        }

        // 2d. CNBC single-request batch quotes (~150ms for ALL global indices, commodities, bonds, FX & stocks — AWS/Vercel safe!)
        const afterEod = needFetch.filter((s) => !quotes[s]);
        if (afterEod.length > 0) {
            const cnbc = await fetchCnbcQuotes(afterEod);
            storeFresh(cnbc, 'cnbc');
        }

        // 2e. Yahoo Finance v8 Chart (`query1/query2`) for any symbol still missing
        const afterCnbc = needFetch.filter((s) => !quotes[s]);
        if (afterCnbc.length > 0) {
            const yh = await fetchYahooQuotes(afterCnbc);
            storeFresh(yh, 'yahoo');
        }

        // 2f. Anti-error SWR fallback: serve last real cached price on 429/403/timeout & log exact miss
        for (const sym of needFetch) {
            if (!quotes[sym]) {
                const stale = tradQuotesCache.get(sym);
                if (stale) {
                    quotes[sym] = { ...stale.quote };
                    console.warn(`[Tradyx Markets] provider=cache_swr symbol=${sym} status=STALE_OK`);
                } else {
                    console.warn(`[Tradyx Markets] provider=all symbol=${sym} status=NO_DATA`);
                }
            }
        }
    }

    // 2g. Mirror canonical aliases so both display & provider keys resolve seamlessly
    const aliasPairs: Array<[string, string]> = [
        ['XAU/USD', 'GOLD'],
        ['XAG/USD', 'SILVER'],
        ['WTI', 'WTI OIL'],
        ['FTSE100', 'UKX'],
        ['CAC40', 'CAC'],
        ['FTSEMIB', 'FTSE MIB'],
        ['ASML.AS', 'ASML'],
        ['SAP.DE', 'SAP']
    ];
    for (const [primary, alias] of aliasPairs) {
        if (quotes[primary] && !quotes[alias]) {
            quotes[alias] = { ...quotes[primary], symbol: alias };
        } else if (quotes[alias] && !quotes[primary]) {
            quotes[primary] = { ...quotes[alias], symbol: primary };
        }
    }

    return {
        crypto,
        fx,
        quotes,
        providersUsed,
        marketStatus: {
            crypto: 'open',
            equities: equityStatus.status,
            forex: fxStatus.status
        },
        isLive:
            Object.keys(crypto).length > 0 ||
            Object.keys(fx).length > 0 ||
            Object.keys(quotes).length > 0,
        cachedAt: new Date().toISOString()
    };
}

const COUNTRY_DEFAULT_TICKERS: Record<string, string[]> = {
    IT: ['FTSEMIB', 'UCG.MI', 'ISP.MI', 'ENI.MI', 'ENEL.MI', 'RACE.MI', 'EUR/USD'],
    US: ['SPX', 'NDX', 'NVDA', 'AAPL', 'MSFT', 'TSLA', 'TSM', 'AMZN', 'US10Y'],
    DE: ['DAX', 'SAP.DE', 'SIE.DE', 'ALV.DE', 'DTE.DE', 'EUR/USD'],
    GB: ['FTSE100', 'SHEL.L', 'AZN.L', 'HSBA.L', 'BP.L', 'GBP/USD'],
    FR: ['CAC40', 'MC.PA', 'OR.PA', 'TTE.PA', 'AIR.PA', 'EUR/USD'],
    CH: ['SMI', 'NESN.SW', 'NOVN.SW', 'ROG.SW', 'UBSG.SW', 'USD/CHF'],
    ES: ['IBEX35', 'ITX.MC', 'SAN.MC', 'IBE.MC', 'BBVA.MC', 'EUR/USD'],
    DK: ['OMXC25', 'NOVO-B.CO', 'DSV.CO', 'VWS.CO', 'MAERSK-B.CO', 'EUR/DKK'],
    NL: ['AEX', 'ASML.AS', 'INGA.AS', 'AD.AS', 'EUR/USD'],
    JP: ['N225', '7203.T', '6758.T', '9984.T', '8306.T', 'USD/JPY'],
    CN: ['HSI', 'BABA', '0700.HK', '9988.HK', 'USD/CNH'],
    IN: ['NIFTY50', 'RELIANCE.NS', 'TCS.NS', 'HDFCBANK.NS', 'USD/INR'],
    BR: ['IBOV', 'VALE', 'PBR', 'ITUB', 'USD/BRL'],
    AU: ['ASX200', 'BHP.AX', 'CBA.AX', 'CSL.AX', 'AUD/USD'],
    CA: ['SHOP.TO', 'RY.TO', 'TD.TO', 'ENB.TO', 'USD/CAD']
};

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!handleCorsAndMethod(req, res, ['GET'])) return;

    // 1. Diagnostics mode (rewritten from GET /api/health/markets)
    if (getQueryParam(req, 'health') === '1') {
        await sendMarketsHealthResponse(res);
        return;
    }

    await verifyAuth(req, res, { requireAuth: false });

    // 2. Country-scoped markets mode (rewritten from GET /api/markets/:countryCode)
    const rawCountry = getQueryParam(req, 'countryCode');
    if (rawCountry) {
        const { iso2, iso3 } = normalizeCountryCodes(rawCountry);
        const customSymbolsRaw = getQueryParam(req, 'symbols') || '';
        const customSymbols = customSymbolsRaw
            .split(',')
            .map((s) => s.trim().toUpperCase())
            .filter((s) => /^[A-Z0-9._/\-^]{1,20}$/.test(s))
            .slice(0, 15);

        const targetSymbols =
            customSymbols.length > 0
                ? customSymbols
                : COUNTRY_DEFAULT_TICKERS[iso2] || ['SPX', 'NDX', 'EUR/USD', 'XAU/USD'];

        const equityStatus = getMarketStatusInfo('STOCKS');
        const ttlSec = equityStatus.isOpen ? 30 : 900;
        const cacheKey = `tradyx:markets:country:v4:${iso2}:${targetSymbols.join(',')}`;

        try {
            const cached = await withCache(
                cacheKey,
                ttlSec,
                () => fetchAllRealMarketsData(targetSymbols),
                {
                    isValidPayload: (data) => data.isLive
                }
            );

            res.setHeader(
                'Cache-Control',
                `public, s-maxage=${ttlSec}, stale-while-revalidate=${ttlSec * 4}`
            );
            res.status(200).json({
                countryCode: rawCountry.toUpperCase(),
                iso2,
                iso3,
                symbolsRequested: targetSymbols,
                ...cached.data,
                cacheHit: cached.hit,
                cacheLayer: cached.layer
            });
        } catch {
            res.status(200).json({
                countryCode: rawCountry.toUpperCase(),
                iso2,
                iso3,
                symbolsRequested: targetSymbols,
                crypto: {},
                fx: {},
                quotes: {},
                providersUsed: [],
                marketStatus: {
                    crypto: 'open',
                    equities: equityStatus.status,
                    forex: getMarketStatusInfo('FOREX').status
                },
                isLive: false,
                cachedAt: new Date().toISOString()
            });
        }
        return;
    }

    // 3. Global / Batched Quotes mode (GET /api/quotes?symbols=... & GET /api/atlas/markets)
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
    const targetSymbols = symbols.length > 0 ? symbols : CORE_GLOBAL_SYMBOLS;
    const isQuotesMode = getQueryParam(req, 'mode') === 'quotes';
    const equityOpen = getMarketStatusInfo('STOCKS').isOpen;
    const gatewayTtl = isQuotesMode ? (equityOpen ? 30 : 1200) : 10;
    const cacheKey = `tradyx:atlas:markets:v5:${iso2 || 'GLOBAL'}:${category}:${symbols.join(',') || 'CORE'}`;

    try {
        const cached = await withCache<MarketsGatewayResponse>(
            cacheKey,
            gatewayTtl,
            () => fetchAllRealMarketsData(targetSymbols),
            {
                isValidPayload: (data) => data.isLive
            }
        );

        res.setHeader(
            'Cache-Control',
            `public, s-maxage=${gatewayTtl}, stale-while-revalidate=${gatewayTtl * 4}`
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
            marketStatus: {
                crypto: 'open',
                equities: getMarketStatusInfo('STOCKS').status,
                forex: getMarketStatusInfo('FOREX').status
            },
            isLive: false,
            cachedAt: new Date().toISOString()
        });
    }
}
