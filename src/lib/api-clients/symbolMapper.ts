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

const SPECIAL_MAP: Record<string, { assetClass: MappedAssetClass; eodhd: string; yahoo: string }> = {
    // Major Indices
    'S&P 500': { assetClass: 'INDEX', eodhd: 'GSPC.INDX', yahoo: '^GSPC' },
    SP500: { assetClass: 'INDEX', eodhd: 'GSPC.INDX', yahoo: '^GSPC' },
    SPX: { assetClass: 'INDEX', eodhd: 'GSPC.INDX', yahoo: '^GSPC' },
    US500: { assetClass: 'INDEX', eodhd: 'GSPC.INDX', yahoo: '^GSPC' },
    NASDAQ: { assetClass: 'INDEX', eodhd: 'IXIC.INDX', yahoo: '^NDX' },
    NDX: { assetClass: 'INDEX', eodhd: 'NDX.INDX', yahoo: '^NDX' },
    NDX100: { assetClass: 'INDEX', eodhd: 'NDX.INDX', yahoo: '^NDX' },
    US100: { assetClass: 'INDEX', eodhd: 'NDX.INDX', yahoo: '^NDX' },
    DJI: { assetClass: 'INDEX', eodhd: 'DJI.INDX', yahoo: '^DJI' },
    DOW: { assetClass: 'INDEX', eodhd: 'DJI.INDX', yahoo: '^DJI' },
    'DOW JONES': { assetClass: 'INDEX', eodhd: 'DJI.INDX', yahoo: '^DJI' },
    US30: { assetClass: 'INDEX', eodhd: 'DJI.INDX', yahoo: '^DJI' },
    FTSEMIB: { assetClass: 'INDEX', eodhd: 'FTSEMIB.MI', yahoo: 'FTSEMIB.MI' },
    'FTSE MIB': { assetClass: 'INDEX', eodhd: 'FTSEMIB.MI', yahoo: 'FTSEMIB.MI' },
    DAX: { assetClass: 'INDEX', eodhd: 'GDAXI.INDX', yahoo: '^GDAXI' },
    DAX40: { assetClass: 'INDEX', eodhd: 'GDAXI.INDX', yahoo: '^GDAXI' },
    'DAX 40': { assetClass: 'INDEX', eodhd: 'GDAXI.INDX', yahoo: '^GDAXI' },
    CAC: { assetClass: 'INDEX', eodhd: 'FCHI.INDX', yahoo: '^FCHI' },
    CAC40: { assetClass: 'INDEX', eodhd: 'FCHI.INDX', yahoo: '^FCHI' },
    'CAC 40': { assetClass: 'INDEX', eodhd: 'FCHI.INDX', yahoo: '^FCHI' },
    UKX: { assetClass: 'INDEX', eodhd: 'FTSE.INDX', yahoo: '^FTSE' },
    FTSE: { assetClass: 'INDEX', eodhd: 'FTSE.INDX', yahoo: '^FTSE' },
    FTSE100: { assetClass: 'INDEX', eodhd: 'FTSE.INDX', yahoo: '^FTSE' },
    'FTSE 100': { assetClass: 'INDEX', eodhd: 'FTSE.INDX', yahoo: '^FTSE' },
    IBEX35: { assetClass: 'INDEX', eodhd: 'IBEX.INDX', yahoo: '^IBEX' },
    IBEX: { assetClass: 'INDEX', eodhd: 'IBEX.INDX', yahoo: '^IBEX' },
    SMI: { assetClass: 'INDEX', eodhd: 'SSMI.INDX', yahoo: '^SSMI' },
    AEX: { assetClass: 'INDEX', eodhd: 'AEX.INDX', yahoo: '^AEX' },
    OMXC25: { assetClass: 'INDEX', eodhd: 'OMXC25.CO', yahoo: '^OMXC25' },
    NIKKEI: { assetClass: 'INDEX', eodhd: 'N225.INDX', yahoo: '^N225' },
    'NIKKEI 225': { assetClass: 'INDEX', eodhd: 'N225.INDX', yahoo: '^N225' },
    N225: { assetClass: 'INDEX', eodhd: 'N225.INDX', yahoo: '^N225' },
    HSI: { assetClass: 'INDEX', eodhd: 'HSI.INDX', yahoo: '^HSI' },
    'HANG SENG': { assetClass: 'INDEX', eodhd: 'HSI.INDX', yahoo: '^HSI' },
    KOSPI: { assetClass: 'INDEX', eodhd: 'KS11.INDX', yahoo: '^KS11' },
    ASX200: { assetClass: 'INDEX', eodhd: 'AXJO.INDX', yahoo: '^AXJO' },
    NIFTY50: { assetClass: 'INDEX', eodhd: 'NSEI.INDX', yahoo: '^NSEI' },
    IBOV: { assetClass: 'INDEX', eodhd: 'BVSP.INDX', yahoo: '^BVSP' },
    VIX: { assetClass: 'INDEX', eodhd: 'VIX.INDX', yahoo: '^VIX' },
    DXY: { assetClass: 'INDEX', eodhd: 'DXY.INDX', yahoo: 'DX-Y.NYB' },

    // Commodities
    'XAU/USD': { assetClass: 'COMMODITY', eodhd: 'XAUUSD.FOREX', yahoo: 'GC=F' },
    GOLD: { assetClass: 'COMMODITY', eodhd: 'XAUUSD.FOREX', yahoo: 'GC=F' },
    'XAG/USD': { assetClass: 'COMMODITY', eodhd: 'XAGUSD.FOREX', yahoo: 'SI=F' },
    SILVER: { assetClass: 'COMMODITY', eodhd: 'XAGUSD.FOREX', yahoo: 'SI=F' },
    WTI: { assetClass: 'COMMODITY', eodhd: 'CL.COMM', yahoo: 'CL=F' },
    'WTI OIL': { assetClass: 'COMMODITY', eodhd: 'CL.COMM', yahoo: 'CL=F' },
    OIL: { assetClass: 'COMMODITY', eodhd: 'CL.COMM', yahoo: 'CL=F' },
    CRUDE: { assetClass: 'COMMODITY', eodhd: 'CL.COMM', yahoo: 'CL=F' },
    'CRUDE OIL': { assetClass: 'COMMODITY', eodhd: 'CL.COMM', yahoo: 'CL=F' },
    USOIL: { assetClass: 'COMMODITY', eodhd: 'CL.COMM', yahoo: 'CL=F' },
    BRENT: { assetClass: 'COMMODITY', eodhd: 'BZ.COMM', yahoo: 'BZ=F' },
    NATGAS: { assetClass: 'COMMODITY', eodhd: 'NG.COMM', yahoo: 'NG=F' },
    COPPER: { assetClass: 'COMMODITY', eodhd: 'HG.COMM', yahoo: 'HG=F' },

    // Sovereign Bonds / Yields
    US10Y: { assetClass: 'BOND', eodhd: 'US10Y.GBOND', yahoo: '^TNX' },
    US30Y: { assetClass: 'BOND', eodhd: 'US30Y.GBOND', yahoo: '^TYX' },
    US2Y: { assetClass: 'BOND', eodhd: 'US2Y.GBOND', yahoo: '^IRX' },
    'BTP 10Y': { assetClass: 'BOND', eodhd: 'IT10Y.GBOND', yahoo: '^TNX' },
    BTP10Y: { assetClass: 'BOND', eodhd: 'IT10Y.GBOND', yahoo: '^TNX' },
    'BUND 10Y': { assetClass: 'BOND', eodhd: 'DE10Y.GBOND', yahoo: '^TNX' },
    BUND10Y: { assetClass: 'BOND', eodhd: 'DE10Y.GBOND', yahoo: '^TNX' },

    // Popular European / Nordic equities aliases
    'NOVO-B': { assetClass: 'STOCK', eodhd: 'NOVO-B.CO', yahoo: 'NOVO-B.CO' }
};

export function resolveSymbol(rawSymbol: string): MappedSymbolInfo {
    const clean = (rawSymbol || 'BTC/USD').trim().toUpperCase();

    if (SPECIAL_MAP[clean]) {
        const hit = SPECIAL_MAP[clean];
        return {
            canonical: clean,
            assetClass: hit.assetClass,
            eodhd: hit.eodhd,
            yahoo: hit.yahoo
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
            binance: CRYPTO_TO_BINANCE[base] || `${base}USDT`,
            coingeckoId: CRYPTO_TO_COINGECKO[base]
        };
    }

    // 2. Forex pairs (e.g., EUR/USD, GBPUSD, USD/JPY, EUR/DKK)
    const fxSlash = clean.match(/^([A-Z]{3})\/([A-Z]{3})$/);
    if (fxSlash) {
        const pair = `${fxSlash[1]}${fxSlash[2]}`;
        return {
            canonical: clean,
            assetClass: 'FOREX',
            eodhd: `${pair}.FOREX`,
            yahoo: `${pair}=X`
        };
    }
    const fxSix = clean.match(/^(EUR|USD|GBP|JPY|CHF|AUD|NZD|CAD|CNY|CNH|SEK|NOK|DKK|SGD|HKD|MXN|BRL|INR|KRW|ZAR|TRY|PLN)(EUR|USD|GBP|JPY|CHF|AUD|NZD|CAD|CNY|CNH|SEK|NOK|DKK|SGD|HKD|MXN|BRL|INR|KRW|ZAR|TRY|PLN)$/);
    if (fxSix) {
        return {
            canonical: `${fxSix[1]}/${fxSix[2]}`,
            assetClass: 'FOREX',
            eodhd: `${clean}.FOREX`,
            yahoo: `${clean}=X`
        };
    }

    // 3. Yahoo-style index starting with ^
    if (clean.startsWith('^')) {
        return {
            canonical: clean,
            assetClass: 'INDEX',
            eodhd: `${clean.slice(1)}.INDX`,
            yahoo: clean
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
        const eodSuffix = eodhdSuffixMap[suffix] || suffix;
        return {
            canonical: clean,
            assetClass: 'STOCK',
            eodhd: `${base}.${eodSuffix}`,
            yahoo: clean
        };
    }

    // 5. Default US equity / ETF (e.g. AAPL, NVDA, TSLA, SPY, QQQ)
    return {
        canonical: clean,
        assetClass: 'STOCK',
        eodhd: `${clean}.US`,
        yahoo: clean
    };
}

export function toYahooSymbol(rawSymbol: string): string {
    return resolveSymbol(rawSymbol).yahoo;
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
