// ============================================================================
// TRADYX API GATEWAY — COUNTRY MARKETS DYNAMIC ROUTE
// (api/markets/[countryCode].ts)
// GET /api/markets/:countryCode?symbols=UCG.MI,ENI.MI
// Aggregates EODHD (primary) -> Yahoo Finance (free fallback) + CoinGecko + FX.
// ============================================================================

import { ApiRequest, ApiResponse, getQueryParam, handleCorsAndMethod } from '../_lib/http';
import { verifyAuth } from '../_lib/authGuard';
import { CACHE_TTL, withCache } from '../_lib/cacheAndRateLimit';
import {
    NormalizedQuote,
    fetchCoinGeckoSimplePrices,
    fetchEodhdRealTimeQuotes,
    fetchYahooQuotes,
    isEodhdConfigured,
    normalizeCountryCodes
} from '../../src/lib/api-clients/index';

const COUNTRY_DEFAULT_TICKERS: Record<string, string[]> = {
    IT: ['FTSEMIB', 'UCG.MI', 'ISP.MI', 'ENI.MI', 'ENEL.MI', 'RACE.MI', 'EUR/USD'],
    US: ['SPX', 'NDX', 'NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMZN', 'US10Y'],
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

async function fetchFxRates(): Promise<Record<string, number>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    try {
        const res = await fetch('https://open.er-api.com/v6/latest/USD', {
            signal: controller.signal
        });
        if (!res.ok) return {};
        const json = (await res.json()) as { rates?: Record<string, number> };
        return json?.rates && typeof json.rates === 'object' ? json.rates : {};
    } catch {
        return {};
    } finally {
        clearTimeout(timer);
    }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!handleCorsAndMethod(req, res, ['GET'])) return;

    await verifyAuth(req, res, { requireAuth: false });

    const rawCountry = getQueryParam(req, 'countryCode') || getQueryParam(req, 'iso2') || 'US';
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

    const cacheKey = `tradyx:markets:v2:${iso2}:${targetSymbols.join(',')}`;

    try {
        const cached = await withCache(
            cacheKey,
            CACHE_TTL.MARKETS_SECONDS,
            async () => {
                const providersUsed: string[] = [];
                const [crypto, fx] = await Promise.all([
                    fetchCoinGeckoSimplePrices(),
                    fetchFxRates()
                ]);
                if (Object.keys(crypto).length > 0) providersUsed.push('coingecko');
                if (Object.keys(fx).length > 0) providersUsed.push('open_er_api');

                let quotes: Record<string, NormalizedQuote> = {};

                if (isEodhdConfigured()) {
                    const eodQuotes = await fetchEodhdRealTimeQuotes(targetSymbols);
                    quotes = { ...quotes, ...eodQuotes };
                    if (Object.keys(eodQuotes).length > 0) providersUsed.push('eodhd');
                }

                const missing = targetSymbols.filter((s) => !quotes[s.toUpperCase()]);
                if (missing.length > 0) {
                    const yhQuotes = await fetchYahooQuotes(missing);
                    quotes = { ...quotes, ...yhQuotes };
                    if (Object.keys(yhQuotes).length > 0) providersUsed.push('yahoo');
                }

                return {
                    countryCode: rawCountry.toUpperCase(),
                    iso2,
                    iso3,
                    symbolsRequested: targetSymbols,
                    crypto,
                    fx,
                    quotes,
                    providersUsed,
                    cachedAt: new Date().toISOString()
                };
            }
        );

        res.setHeader('Cache-Control', 'public, s-maxage=12, stale-while-revalidate=30');
        res.status(200).json({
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
            cachedAt: new Date().toISOString()
        });
    }
}
