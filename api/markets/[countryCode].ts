// ============================================================================
// TRADYX API GATEWAY — COUNTRY MARKETS DYNAMIC ROUTE
// (api/markets/[countryCode].ts)
// GET /api/markets/:countryCode?symbols=UCG.MI,ENI.MI
// - Crypto: Binance Public -> Kraken/Coinbase -> CoinGecko backup (24/7 LIVE)
// - Equities/Indices/FX/Commodities/Bonds: EODHD (if key) -> Finnhub -> Yahoo -> TwelveData (throttled)
// - Adaptive SWR cache: 45s open / 20m closed (serves last close price on weekends, NEVER an error!)
// ============================================================================

import { ApiRequest, ApiResponse, getQueryParam, handleCorsAndMethod } from '../_lib/http';
import { verifyAuth } from '../_lib/authGuard';
import { withCache } from '../_lib/cacheAndRateLimit';
import {
    fetchCoinGeckoSimplePrices,
    fetchOrderedMultiAssetQuotes,
    isMarketOpenNow,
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
    const rates: Record<string, number> = { USD: 1 };
    const urls = [
        'https://open.er-api.com/v6/latest/USD',
        'https://api.frankfurter.app/latest?from=USD'
    ];
    await Promise.all(
        urls.map(async (url) => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 3200);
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

    const equitySession = isMarketOpenNow('STOCKS');
    const adaptiveTtlSec = equitySession.isOpen ? 45 : 1200; // 45s open, 20m closed
    const cacheKey = `tradyx:markets:v3:${iso2}:${targetSymbols.join(',')}`;

    try {
        const cached = await withCache(
            cacheKey,
            adaptiveTtlSec,
            async () => {
                const [crypto, fx, ordered] = await Promise.all([
                    fetchCoinGeckoSimplePrices(),
                    fetchFxRates(),
                    fetchOrderedMultiAssetQuotes(targetSymbols)
                ]);

                const providersUsed = [...ordered.providersUsed];
                if (Object.keys(crypto).length > 0) providersUsed.unshift('binance_kraken_crypto');
                if (Object.keys(fx).length > 0) providersUsed.push('frankfurter_fx');

                return {
                    countryCode: rawCountry.toUpperCase(),
                    iso2,
                    iso3,
                    symbolsRequested: targetSymbols,
                    marketClosed: !equitySession.isOpen,
                    marketStatusLabel: equitySession.badgeLabel,
                    crypto,
                    fx,
                    quotes: ordered.quotes,
                    providersUsed,
                    isLive:
                        Object.keys(crypto).length > 0 ||
                        Object.keys(fx).length > 0 ||
                        Object.keys(ordered.quotes).length > 0,
                    cachedAt: new Date().toISOString()
                };
            },
            {
                isValidPayload: (data) => data.isLive
            }
        );

        res.setHeader(
            'Cache-Control',
            `public, s-maxage=${adaptiveTtlSec}, stale-while-revalidate=${adaptiveTtlSec * 4}`
        );
        res.status(200).json({
            ...cached.data,
            cacheHit: cached.hit,
            cacheStale: cached.stale,
            cacheLayer: cached.layer
        });
    } catch {
        res.status(200).json({
            countryCode: rawCountry.toUpperCase(),
            iso2,
            iso3,
            symbolsRequested: targetSymbols,
            marketClosed: !equitySession.isOpen,
            marketStatusLabel: equitySession.badgeLabel,
            crypto: {},
            fx: {},
            quotes: {},
            providersUsed: [],
            isLive: false,
            cachedAt: new Date().toISOString()
        });
    }
}
