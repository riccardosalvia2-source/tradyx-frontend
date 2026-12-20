// ============================================================================
// TRADYX API GATEWAY — COUNTRY MARKETS DYNAMIC ROUTE
// (api/markets/[countryCode].ts)
// GET /api/markets/:countryCode?symbols=UCG.MI,ENI.MI
// Uses Binance (Crypto) + Finnhub/EODHD/Yahoo/TwelveData (Traditional) + SWR cache.
// ============================================================================

import { ApiRequest, ApiResponse, getQueryParam, handleCorsAndMethod } from '../_lib/http';
import { verifyAuth } from '../_lib/authGuard';
import { withCache } from '../_lib/cacheAndRateLimit';
import { getMarketStatusInfo, normalizeCountryCodes } from '../../src/lib/api-clients/index';
import { fetchAllRealMarketsData } from '../atlas/markets';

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
}
