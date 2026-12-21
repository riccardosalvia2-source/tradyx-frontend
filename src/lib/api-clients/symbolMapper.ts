// ============================================================================
// TRADYX MULTI-ASSET SYMBOL MAPPER (src/lib/api-clients/symbolMapper.ts)
// Maps Tradyx & ATLAS symbols to EODHD, Yahoo Finance, and CoinGecko IDs.
// ============================================================================

export type MappedAssetClass =
    | 'CRYPTO'
    | 'FOREX'
    | 'INDEX'
    | 'COMMODITY'
    | 'BOND'
    | 'STOCK';

export interface MappedSymbolInfo {
    canonical: string;
    assetClass: MappedAssetClass;
    eodhd: string;
    yahoo: string;
    cnbc: string;
    binance?: string;
    coingeckoId?: string;
}

const CRYPTO_TO_BINANCE: Record<string, string> = {
    BTC: 'BTCUSDT',
    ETH: 'ETHUSDT',
    SOL: 'SOLUSDT',
    BNB: 'BNBUSDT',
    XRP: 'XRPUSDT',
    LINK: 'LINKUSDT',
    ADA: 'ADAUSDT',
    DOGE: 'DOGEUSDT',
    AVAX: 'AVAXUSDT',
    DOT: 'DOTUSDT',
    MATIC: 'POLUSDT',
    POL: 'POLUSDT',
    LTC: 'LTCUSDT',
    TRX: 'TRXUSDT',
    TON: 'TONUSDT',
    NEAR: 'NEARUSDT',
    ARB: 'ARBUSDT',
    OP: 'OPUSDT',
    SUI: 'SUIUSDT',
    ATOM: 'ATOMUSDT'
};

const CRYPTO_TO_COINGECKO: Record<string, string> = {
    BTC: 'bitcoin',
    ETH: 'ethereum',
    SOL: 'solana',
    BNB: 'binancecoin',
    XRP: 'ripple',
    LINK: 'chainlink',
    ADA: 'cardano',
    DOGE: 'dogecoin',
    AVAX: 'avalanche-2',
    DOT: 'polkadot',
    MATIC: 'polygon-ecosystem-token',
    POL: 'polygon-ecosystem-token',
    LTC: 'litecoin',
    TRX: 'tron',
    TON: 'the-open-network',
    NEAR: 'near',
    ARB: 'arbitrum',
    OP: 'optimism',
    SUI: 'sui',
    ATOM: 'cosmos'
};

const SPECIAL_MAP: Record<
    string,
    { assetClass: MappedAssetClass; eodhd: string; yahoo: string; cnbc: string }
> = {
    // Major Indices
    'S&P 500': { assetClass: 'INDEX', eodhd: 'GSPC.INDX', yahoo: '^GSPC', cnbc: '.SPX' },
    SP500: { assetClass: 'INDEX', eodhd: 'GSPC.INDX', yahoo: '^GSPC', cnbc: '.SPX' },
    SPX: { assetClass: 'INDEX', eodhd: 'GSPC.INDX', yahoo: '^GSPC', cnbc: '.SPX' },
    US500: { assetClass: 'INDEX', eodhd: 'GSPC.INDX', yahoo: '^GSPC', cnbc: '.SPX' },
    NASDAQ: { assetClass: 'INDEX', eodhd: 'IXIC.INDX', yahoo: '^NDX', cnbc: '.NDX' },
    NDX: { assetClass: 'INDEX', eodhd: 'NDX.INDX', yahoo: '^NDX', cnbc: '.NDX' },
    NDX100: { assetClass: 'INDEX', eodhd: 'NDX.INDX', yahoo: '^NDX', cnbc: '.NDX' },
    US100: { assetClass: 'INDEX', eodhd: 'NDX.INDX', yahoo: '^NDX', cnbc: '.NDX' },
    DJI: { assetClass: 'INDEX', eodhd: 'DJI.INDX', yahoo: '^DJI', cnbc: '.DJI' },
    DOW: { assetClass: 'INDEX', eodhd: 'DJI.INDX', yahoo: '^DJI', cnbc: '.DJI' },
    'DOW JONES': { assetClass: 'INDEX', eodhd: 'DJI.INDX', yahoo: '^DJI', cnbc: '.DJI' },
    US30: { assetClass: 'INDEX', eodhd: 'DJI.INDX', yahoo: '^DJI', cnbc: '.DJI' },
    FTSEMIB: { assetClass: 'INDEX', eodhd: 'FTSEMIB.MI', yahoo: 'FTSEMIB.MI', cnbc: '.FTMIB' },
    'FTSE MIB': { assetClass: 'INDEX', eodhd: 'FTSEMIB.MI', yahoo: 'FTSEMIB.MI', cnbc: '.FTMIB' },
    DAX: { assetClass: 'INDEX', eodhd: 'GDAXI.INDX', yahoo: '^GDAXI', cnbc: '.GDAXI' },
    DAX40: { assetClass: 'INDEX', eodhd: 'GDAXI.INDX', yahoo: '^GDAXI', cnbc: '.GDAXI' },
    'DAX 40': { assetClass: 'INDEX', eodhd: 'GDAXI.INDX', yahoo: '^GDAXI', cnbc: '.GDAXI' },
    CAC: { assetClass: 'INDEX', eodhd: 'FCHI.INDX', yahoo: '^FCHI', cnbc: '.FCHI' },
    CAC40: { assetClass: 'INDEX', eodhd: 'FCHI.INDX', yahoo: '^FCHI', cnbc: '.FCHI' },
    'CAC 40': { assetClass: 'INDEX', eodhd: 'FCHI.INDX', yahoo: '^FCHI', cnbc: '.FCHI' },
    UKX: { assetClass: 'INDEX', eodhd: 'FTSE.INDX', yahoo: '^FTSE', cnbc: '.FTSE' },
    FTSE: { assetClass: 'INDEX', eodhd: 'FTSE.INDX', yahoo: '^FTSE', cnbc: '.FTSE' },
    FTSE100: { assetClass: 'INDEX', eodhd: 'FTSE.INDX', yahoo: '^FTSE', cnbc: '.FTSE' },
    'FTSE 100': { assetClass: 'INDEX', eodhd: 'FTSE.INDX', yahoo: '^FTSE', cnbc: '.FTSE' },
    IBEX35: { assetClass: 'INDEX', eodhd: 'IBEX.INDX', yahoo: '^IBEX', cnbc: '.IBEX' },
    IBEX: { assetClass: 'INDEX', eodhd: 'IBEX.INDX', yahoo: '^IBEX', cnbc: '.IBEX' },
    SMI: { assetClass: 'INDEX', eodhd: 'SSMI.INDX', yahoo: '^SSMI', cnbc: '.SSMI' },
    AEX: { assetClass: 'INDEX', eodhd: 'AEX.INDX', yahoo: '^AEX', cnbc: '.AEX' },
    OMXC25: { assetClass: 'INDEX', eodhd: 'OMXC25.CO', yahoo: '^OMXC25', cnbc: '.OMXC25' },
    NIKKEI: { assetClass: 'INDEX', eodhd: 'N225.INDX', yahoo: '^N225', cnbc: '.N225' },
    'NIKKEI 225': { assetClass: 'INDEX', eodhd: 'N225.INDX', yahoo: '^N225', cnbc: '.N225' },
    N225: { assetClass: 'INDEX', eodhd: 'N225.INDX', yahoo: '^N225', cnbc: '.N225' },
    HSI: { assetClass: 'INDEX', eodhd: 'HSI.INDX', yahoo: '^HSI', cnbc: '.HSI' },
    'HANG SENG': { assetClass: 'INDEX', eodhd: 'HSI.INDX', yahoo: '^HSI', cnbc: '.HSI' },
    KOSPI: { assetClass: 'INDEX', eodhd: 'KS11.INDX', yahoo: '^KS11', cnbc: '.KS11' },
    ASX200: { assetClass: 'INDEX', eodhd: 'AXJO.INDX', yahoo: '^AXJO', cnbc: '.AXJO' },
    NIFTY50: { assetClass: 'INDEX', eodhd: 'NSEI.INDX', yahoo: '^NSEI', cnbc: '.NSEI' },
    IBOV: { assetClass: 'INDEX', eodhd: 'BVSP.INDX', yahoo: '^BVSP', cnbc: '.BVSP' },
    VIX: { assetClass: 'INDEX', eodhd: 'VIX.INDX', yahoo: '^VIX', cnbc: '.VIX' },
    DXY: { assetClass: 'INDEX', eodhd: 'DXY.INDX', yahoo: 'DX-Y.NYB', cnbc: '.DXY' },

    // Commodities
    'XAU/USD': { assetClass: 'COMMODITY', eodhd: 'XAUUSD.FOREX', yahoo: 'GC=F', cnbc: '@GC.1' },
    GOLD: { assetClass: 'COMMODITY', eodhd: 'XAUUSD.FOREX', yahoo: 'GC=F', cnbc: '@GC.1' },
    'XAG/USD': { assetClass: 'COMMODITY', eodhd: 'XAGUSD.FOREX', yahoo: 'SI=F', cnbc: '@SI.1' },
    SILVER: { assetClass: 'COMMODITY', eodhd: 'XAGUSD.FOREX', yahoo: 'SI=F', cnbc: '@SI.1' },
    WTI: { assetClass: 'COMMODITY', eodhd: 'CL.COMM', yahoo: 'CL=F', cnbc: '@CL.1' },
    'WTI OIL': { assetClass: 'COMMODITY', eodhd: 'CL.COMM', yahoo: 'CL=F', cnbc: '@CL.1' },
    OIL: { assetClass: 'COMMODITY', eodhd: 'CL.COMM', yahoo: 'CL=F', cnbc: '@CL.1' },
    CRUDE: { assetClass: 'COMMODITY', eodhd: 'CL.COMM', yahoo: 'CL=F', cnbc: '@CL.1' },
    'CRUDE OIL': { assetClass: 'COMMODITY', eodhd: 'CL.COMM', yahoo: 'CL=F', cnbc: '@CL.1' },
    USOIL: { assetClass: 'COMMODITY', eodhd: 'CL.COMM', yahoo: 'CL=F', cnbc: '@CL.1' },
    BRENT: { assetClass: 'COMMODITY', eodhd: 'BZ.COMM', yahoo: 'BZ=F', cnbc: '@LCO.1' },
    NATGAS: { assetClass: 'COMMODITY', eodhd: 'NG.COMM', yahoo: 'NG=F', cnbc: '@NG.1' },
    COPPER: { assetClass: 'COMMODITY', eodhd: 'HG.COMM', yahoo: 'HG=F', cnbc: '@HG.1' },

    // Sovereign Bonds / Yields
    US10Y: { assetClass: 'BOND', eodhd: 'US10Y.GBOND', yahoo: '^TNX', cnbc: 'US10Y' },
    US30Y: { assetClass: 'BOND', eodhd: 'US30Y.GBOND', yahoo: '^TYX', cnbc: 'US30Y' },
    US2Y: { assetClass: 'BOND', eodhd: 'US2Y.GBOND', yahoo: '^IRX', cnbc: 'US2Y' },
    'BTP 10Y': { assetClass: 'BOND', eodhd: 'IT10Y.GBOND', yahoo: '^TNX', cnbc: 'IT10Y-IT' },
    BTP10Y: { assetClass: 'BOND', eodhd: 'IT10Y.GBOND', yahoo: '^TNX', cnbc: 'IT10Y-IT' },
    'BUND 10Y': { assetClass: 'BOND', eodhd: 'DE10Y.GBOND', yahoo: '^TNX', cnbc: 'DE10Y-DE' },
    BUND10Y: { assetClass: 'BOND', eodhd: 'DE10Y.GBOND', yahoo: '^TNX', cnbc: 'DE10Y-DE' },
    DE10Y: { assetClass: 'BOND', eodhd: 'DE10Y.GBOND', yahoo: '^TNX', cnbc: 'DE10Y-DE' },
    UK10Y: { assetClass: 'BOND', eodhd: 'UK10Y.GBOND', yahoo: '^TNX', cnbc: 'UK10Y-GB' },
    JP10Y: { assetClass: 'BOND', eodhd: 'JP10Y.GBOND', yahoo: '^TNX', cnbc: 'JP10Y-JP' },
    FR10Y: { assetClass: 'BOND', eodhd: 'FR10Y.GBOND', yahoo: '^TNX', cnbc: 'FR10Y-FR' },

    // Popular European / Nordic equities aliases
    'NOVO-B': { assetClass: 'STOCK', eodhd: 'NOVO-B.CO', yahoo: 'NOVO-B.CO', cnbc: 'NOVO.B-DK' },
    VWCE: { assetClass: 'STOCK', eodhd: 'VWCE.XETRA', yahoo: 'VWCE.DE', cnbc: 'VWCE-DE' }
};

export function resolveSymbol(rawSymbol: string): MappedSymbolInfo {
    const clean = (rawSymbol || 'BTC/USD').trim().toUpperCase();

    if (SPECIAL_MAP[clean]) {
        const hit = SPECIAL_MAP[clean];
        return {
            canonical: clean,
            assetClass: hit.assetClass,
            eodhd: hit.eodhd,
            yahoo: hit.yahoo,
            cnbc: hit.cnbc
        };
    }

    // 1. Crypto pairs (e.g., BTC/USD, ETHUSDT, SOL-USD, BTC)
    const cryptoBaseMatch = clean.match(/^([A-Z]{2,6})(?:\/|-)?(USDT|USD|EUR)?$/);
    if (cryptoBaseMatch && CRYPTO_TO_COINGECKO[cryptoBaseMatch[1]]) {
        const base = cryptoBaseMatch[1];
        const quote = cryptoBaseMatch[2] === 'EUR' ? 'EUR' : 'USD';
        return {
            canonical: clean,
            assetClass: 'CRYPTO',
            eodhd: `${base}-${quote}.CC`,
            yahoo: `${base}-${quote}`,
            cnbc: `${base}.CM=`,
            binance: CRYPTO_TO_BINANCE[base] || `${base}USDT`,
            coingeckoId: CRYPTO_TO_COINGECKO[base]
        };
    }

    // 2. Forex pairs (e.g., EUR/USD, GBPUSD, USD/JPY, EUR/DKK)
    const fxSlash = clean.match(/^([A-Z]{3})\/([A-Z]{3})$/);
    if (fxSlash) {
        const pair = `${fxSlash[1]}${fxSlash[2]}`;
        const cnbcFx =
            fxSlash[2] === 'USD'
                ? `${fxSlash[1]}=`
                : fxSlash[1] === 'USD'
                ? `${fxSlash[2]}=`
                : `${pair}=`;
        return {
            canonical: clean,
            assetClass: 'FOREX',
            eodhd: `${pair}.FOREX`,
            yahoo: `${pair}=X`,
            cnbc: cnbcFx
        };
    }
    const fxSix = clean.match(/^(EUR|USD|GBP|JPY|CHF|AUD|NZD|CAD|CNY|CNH|SEK|NOK|DKK|SGD|HKD|MXN|BRL|INR|KRW|ZAR|TRY|PLN)(EUR|USD|GBP|JPY|CHF|AUD|NZD|CAD|CNY|CNH|SEK|NOK|DKK|SGD|HKD|MXN|BRL|INR|KRW|ZAR|TRY|PLN)$/);
    if (fxSix) {
        const cnbcFx =
            fxSix[2] === 'USD'
                ? `${fxSix[1]}=`
                : fxSix[1] === 'USD'
                ? `${fxSix[2]}=`
                : `${clean}=`;
        return {
            canonical: `${fxSix[1]}/${fxSix[2]}`,
            assetClass: 'FOREX',
            eodhd: `${clean}.FOREX`,
            yahoo: `${clean}=X`,
            cnbc: cnbcFx
        };
    }

    // 3. Yahoo-style index starting with ^
    if (clean.startsWith('^')) {
        return {
            canonical: clean,
            assetClass: 'INDEX',
            eodhd: `${clean.slice(1)}.INDX`,
            yahoo: clean,
            cnbc: `.${clean.slice(1)}`
        };
    }

    // 4. Already exchange-suffixed equity (e.g. UCG.MI, SAP.DE, ASML.AS, 7203.T, NOVO-B.CO, MC.PA)
    if (clean.includes('.')) {
        const [base, suffix] = clean.split('.');
        const eodhdSuffixMap: Record<string, string> = {
            MI: 'MI',
            DE: 'XETRA',
            PA: 'PA',
            AS: 'AS',
            L: 'LSE',
            SW: 'SW',
            CO: 'CO',
            MC: 'MC',
            T: 'TSE',
            HK: 'HK',
            TO: 'TO',
            AX: 'AU',
            SA: 'SA',
            NS: 'NSE',
            KS: 'KO'
        };
        const cnbcSuffixMap: Record<string, string> = {
            MI: 'IT',
            DE: 'DE',
            PA: 'FR',
            AS: 'NL',
            L: 'GB',
            SW: 'CH',
            CO: 'DK',
            MC: 'ES',
            T: 'JP',
            HK: 'HK',
            TO: 'CA',
            AX: 'AU',
            NS: 'IN',
            KS: 'KR'
        };
        const eodSuffix = eodhdSuffixMap[suffix] || suffix;
        const cnbcSuffix = cnbcSuffixMap[suffix];
        return {
            canonical: clean,
            assetClass: 'STOCK',
            eodhd: `${base}.${eodSuffix}`,
            yahoo: clean,
            cnbc: cnbcSuffix ? `${base}-${cnbcSuffix}` : clean
        };
    }

    // 5. Default US equity / ETF (e.g. AAPL, NVDA, TSLA, SPY, QQQ)
    return {
        canonical: clean,
        assetClass: 'STOCK',
        eodhd: `${clean}.US`,
        yahoo: clean,
        cnbc: clean
    };
}

export function toYahooSymbol(rawSymbol: string): string {
    return resolveSymbol(rawSymbol).yahoo;
}

export function toCnbcSymbol(rawSymbol: string): string {
    return resolveSymbol(rawSymbol).cnbc;
}

export function toBinanceSymbol(rawSymbol: string): string | null {
    return resolveSymbol(rawSymbol).binance ?? null;
}

/**
 * ISO-2 to ISO-3 country code mapping (covers all major economies & ATLAS hubs).
 */
export const ISO2_TO_ISO3: Record<string, string> = {
    US: 'USA',
    IT: 'ITA',
    DE: 'DEU',
    GB: 'GBR',
    UK: 'GBR',
    FR: 'FRA',
    ES: 'ESP',
    CH: 'CHE',
    NL: 'NLD',
    BE: 'BEL',
    AT: 'AUT',
    IE: 'IRL',
    PT: 'PRT',
    SE: 'SWE',
    NO: 'NOR',
    DK: 'DNK',
    FI: 'FIN',
    PL: 'POL',
    CZ: 'CZE',
    GR: 'GRC',
    HU: 'HUN',
    RO: 'ROU',
    JP: 'JPN',
    CN: 'CHN',
    HK: 'HKG',
    SG: 'SGP',
    KR: 'KOR',
    TW: 'TWN',
    IN: 'IND',
    AU: 'AUS',
    NZ: 'NZL',
    CA: 'CAN',
    MX: 'MEX',
    BR: 'BRA',
    AR: 'ARG',
    CL: 'CHL',
    CO: 'COL',
    PE: 'PER',
    AE: 'ARE',
    SA: 'SAU',
    QA: 'QAT',
    IL: 'ISR',
    TR: 'TUR',
    ZA: 'ZAF',
    EG: 'EGY',
    NG: 'NGA',
    KE: 'KEN',
    MA: 'MAR',
    ID: 'IDN',
    MY: 'MYS',
    TH: 'THA',
    VN: 'VNM',
    PH: 'PHL'
};

export function normalizeCountryCodes(rawCode: string): { iso2: string; iso3: string } {
    const clean = (rawCode || 'US').trim().toUpperCase();
    if (clean.length === 2) {
        const iso2 = clean === 'UK' ? 'GB' : clean;
        return { iso2, iso3: ISO2_TO_ISO3[iso2] || `${iso2}A` };
    }
    if (clean.length === 3) {
        const entry = Object.entries(ISO2_TO_ISO3).find(([, v]) => v === clean);
        return { iso2: entry ? entry[0] : clean.slice(0, 2), iso3: clean };
    }
    return { iso2: 'US', iso3: 'USA' };
}
