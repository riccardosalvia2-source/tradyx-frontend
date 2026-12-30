// ============================================================================
// TRADYX MULTI-ASSET SYMBOL MAPPER (src/lib/api-clients/symbolMapper.ts)
// Maps Tradyx & ATLAS symbols to EODHD, Yahoo Finance, and CoinGecko IDs.
// ============================================================================

export type MarketFeedCategory =
    | 'INDICES'
    | 'STOCKS'
    | 'FOREX'
    | 'CRYPTO'
    | 'COMMODITIES'
    | 'BONDS'
    | 'ETF'
    | 'COUNTRY';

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
    /** Empty string = this provider does not list the instrument (never query a lookalike!) */
    yahoo: string;
    /** Empty string = this provider does not list the instrument */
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
    // Indici locali presenti nel catalogo Trade / ATLAS. Senza questa voce il ticker verrebbe
    // letto come azione USA (es. TSX, PX, STI) e resterebbe vuoto o mostrerebbe un'altra societa
    NQ: { assetClass: 'INDEX', eodhd: '', yahoo: 'NQ=F', cnbc: '@ND.1' },
    RUT: { assetClass: 'INDEX', eodhd: 'RUT.INDX', yahoo: '^RUT', cnbc: '.RUT' },
    TSX: { assetClass: 'INDEX', eodhd: 'GSPTSE.INDX', yahoo: '^GSPTSE', cnbc: '.GSPTSE' },
    TSX60: { assetClass: 'INDEX', eodhd: '', yahoo: 'TX60.TS', cnbc: '' },
    TSXV: { assetClass: 'INDEX', eodhd: '', yahoo: '^SPCDNX', cnbc: '' },
    IPC: { assetClass: 'INDEX', eodhd: 'MXX.INDX', yahoo: '^MXX', cnbc: '.MXX' },
    BVSP: { assetClass: 'INDEX', eodhd: 'BVSP.INDX', yahoo: '^BVSP', cnbc: '.BVSP' },
    MERV: { assetClass: 'INDEX', eodhd: '', yahoo: '^MERV', cnbc: '.MERV' },
    IPSA: { assetClass: 'INDEX', eodhd: '', yahoo: '^IPSA', cnbc: '' },
    BEL20: { assetClass: 'INDEX', eodhd: 'BFX.INDX', yahoo: '^BFX', cnbc: '.BFX' },
    ISEQ: { assetClass: 'INDEX', eodhd: '', yahoo: '^ISEQ', cnbc: '.ISEQ' },
    PSI20: { assetClass: 'INDEX', eodhd: '', yahoo: 'PSI20.LS', cnbc: '.PSI20' },
    ATX: { assetClass: 'INDEX', eodhd: 'ATX.INDX', yahoo: '^ATX', cnbc: '.ATX' },
    OMXS30: { assetClass: 'INDEX', eodhd: '', yahoo: '^OMX', cnbc: '.OMXS30' },
    OBX: { assetClass: 'INDEX', eodhd: '', yahoo: 'OBX.OL', cnbc: '' },
    OMXH25: { assetClass: 'INDEX', eodhd: '', yahoo: '^OMXH25', cnbc: '' },
    'GD.AT': { assetClass: 'INDEX', eodhd: '', yahoo: 'GD.AT', cnbc: '' },
    WIG20: { assetClass: 'INDEX', eodhd: '', yahoo: 'WIG20.WA', cnbc: '' },
    PX: { assetClass: 'INDEX', eodhd: '', yahoo: 'FPXAA.PR', cnbc: '' },
    BUX: { assetClass: 'INDEX', eodhd: '', yahoo: '^BUX.BD', cnbc: '' },
    OMXT: { assetClass: 'INDEX', eodhd: '', yahoo: '^OMXTGI', cnbc: '' },
    OMXR: { assetClass: 'INDEX', eodhd: '', yahoo: '^OMXRGI', cnbc: '' },
    OMXV: { assetClass: 'INDEX', eodhd: '', yahoo: '^OMXVGI', cnbc: '' },
    XU100: { assetClass: 'INDEX', eodhd: '', yahoo: 'XU100.IS', cnbc: '.XU100' },
    DFMGI: { assetClass: 'INDEX', eodhd: '', yahoo: 'DFMGI.AE', cnbc: '' },
    TASI: { assetClass: 'INDEX', eodhd: '', yahoo: '^TASI.SR', cnbc: '' },
    QSI: { assetClass: 'INDEX', eodhd: '', yahoo: '^GNRI.QA', cnbc: '' },
    TA35: { assetClass: 'INDEX', eodhd: '', yahoo: 'TA35.TA', cnbc: '' },
    EGX30: { assetClass: 'INDEX', eodhd: '', yahoo: '^CASE30', cnbc: '' },
    JTOPI: { assetClass: 'INDEX', eodhd: '', yahoo: '^J200.JO', cnbc: '' },
    JALSH: { assetClass: 'INDEX', eodhd: '', yahoo: '^J203.JO', cnbc: '' },
    CSI300: { assetClass: 'INDEX', eodhd: '', yahoo: '000300.SS', cnbc: '' },
    SZSE: { assetClass: 'INDEX', eodhd: '', yahoo: '399001.SZ', cnbc: '' },
    STI: { assetClass: 'INDEX', eodhd: '', yahoo: '^STI', cnbc: '.STI' },
    TWII: { assetClass: 'INDEX', eodhd: 'TWII.INDX', yahoo: '^TWII', cnbc: '.TWII' },
    JKSE: { assetClass: 'INDEX', eodhd: 'JKSE.INDX', yahoo: '^JKSE', cnbc: '.JKSE' },
    SET: { assetClass: 'INDEX', eodhd: '', yahoo: '^SET.BK', cnbc: '' },
    KLCI: { assetClass: 'INDEX', eodhd: '', yahoo: '^KLSE', cnbc: '.KLSE' },
    PSEI: { assetClass: 'INDEX', eodhd: '', yahoo: 'PSEI.PS', cnbc: '' },
    KOSDAQ: { assetClass: 'INDEX', eodhd: '', yahoo: '^KQ11', cnbc: '.KQ11' },
    SENSEX: { assetClass: 'INDEX', eodhd: 'BSESN.INDX', yahoo: '^BSESN', cnbc: '.BSESN' },
    CNXIT: { assetClass: 'INDEX', eodhd: '', yahoo: '^CNXIT', cnbc: '' },
    AS51: { assetClass: 'INDEX', eodhd: 'AXJO.INDX', yahoo: '^AXJO', cnbc: '.AXJO' },
    XAO: { assetClass: 'INDEX', eodhd: 'AORD.INDX', yahoo: '^AORD', cnbc: '.AORD' },
    NZ50: { assetClass: 'INDEX', eodhd: '', yahoo: '^NZ50', cnbc: '.NZ50' },
    FTMC: { assetClass: 'INDEX', eodhd: '', yahoo: '^FTMC', cnbc: '.FTMC' },
    MDAX: { assetClass: 'INDEX', eodhd: '', yahoo: '^MDAXI', cnbc: '.MDAXI' },
    SBF120: { assetClass: 'INDEX', eodhd: '', yahoo: '^SBF120', cnbc: '' },
    FADGI: { assetClass: 'INDEX', eodhd: '', yahoo: 'FADGI.FGI', cnbc: '' },
    SPI: { assetClass: 'INDEX', eodhd: '', yahoo: '^SSHI', cnbc: '' },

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

    // Popular European / Nordic equities aliases
    'NOVO-B': { assetClass: 'STOCK', eodhd: 'NOVO-B.CO', yahoo: 'NOVO-B.CO', cnbc: 'NOVO.B-DK' },
    // Titoli esteri scritti nel catalogo senza suffisso di borsa
    // Quotati in euro nel catalogo: senza suffisso il grafico sarebbe quello dell'ADR in dollari
    ASML: { assetClass: 'STOCK', eodhd: 'ASML.AS', yahoo: 'ASML.AS', cnbc: 'ASML-NL' },
    SAP: { assetClass: 'STOCK', eodhd: 'SAP.XETRA', yahoo: 'SAP.DE', cnbc: 'SAP-DE' },
    'BRK.B': { assetClass: 'STOCK', eodhd: 'BRK-B.US', yahoo: 'BRK-B', cnbc: 'BRK.B' },
    WALMEX: { assetClass: 'STOCK', eodhd: 'WALMEX.MX', yahoo: 'WALMEX.MX', cnbc: '' },
    GMEXICO: { assetClass: 'STOCK', eodhd: 'GMEXICOB.MX', yahoo: 'GMEXICOB.MX', cnbc: '' },
    HSBA: { assetClass: 'STOCK', eodhd: 'HSBA.LSE', yahoo: 'HSBA.L', cnbc: 'HSBA-GB' },
    ADYEN: { assetClass: 'STOCK', eodhd: 'ADYEN.AS', yahoo: 'ADYEN.AS', cnbc: 'ADYEN-NL' },
    CATL: { assetClass: 'STOCK', eodhd: '300750.SHE', yahoo: '300750.SZ', cnbc: '300750-CN' },
    MIDEA: { assetClass: 'STOCK', eodhd: '000333.SHE', yahoo: '000333.SZ', cnbc: '000333-CN' },
    PINGAN: { assetClass: 'STOCK', eodhd: '601318.SHG', yahoo: '601318.SS', cnbc: '601318-CN' },
    ICBC: { assetClass: 'STOCK', eodhd: '601398.SHG', yahoo: '601398.SS', cnbc: '601398-CN' },
    EMAAR: { assetClass: 'STOCK', eodhd: '', yahoo: 'EMAAR.AE', cnbc: '' },
    FAB: { assetClass: 'STOCK', eodhd: '', yahoo: 'FAB.AE', cnbc: '' },
    IHC: { assetClass: 'STOCK', eodhd: '', yahoo: 'IHC.AE', cnbc: '' },
    RELIANCE: { assetClass: 'STOCK', eodhd: 'RELIANCE.NSE', yahoo: 'RELIANCE.NS', cnbc: 'RELIANCE-IN' },
    TCS: { assetClass: 'STOCK', eodhd: 'TCS.NSE', yahoo: 'TCS.NS', cnbc: 'TCS-IN' },
    VWCE: { assetClass: 'STOCK', eodhd: 'VWCE.XETRA', yahoo: 'VWCE.DE', cnbc: 'VWCE-DE' }
};

// Titoli di Stato: rendimenti per scadenza dei Paesi coperti da CNBC / EODHD.
// Yahoo elenca SOLO i Treasury USA: per gli altri Paesi non va mai interrogato.
const BOND_COUNTRIES = new Set([
    'US', 'IT', 'DE', 'GB', 'FR', 'ES', 'PT', 'GR', 'NL', 'JP', 'CN', 'IN', 'CA', 'AU', 'BR'
]);
const US_YAHOO_YIELDS: Record<string, string> = { '5': '^FVX', '10': '^TNX', '30': '^TYX' };

function resolveBond(clean: string): MappedSymbolInfo | null {
    const match = clean
        .replace(/^BTP\s?/, 'IT')
        .replace(/^BUND\s?/, 'DE')
        .replace(/^UK/, 'GB')
        .match(/^([A-Z]{2})(2|5|10|30)Y$/);
    if (!match || !BOND_COUNTRIES.has(match[1])) return null;
    const [, country, tenor] = match;
    const provider = `${country === 'GB' ? 'UK' : country}${tenor}Y`;
    return {
        canonical: clean,
        assetClass: 'BOND',
        eodhd: `${provider}.GBOND`,
        yahoo: country === 'US' ? US_YAHOO_YIELDS[tenor] || '' : '',
        cnbc: country === 'US' ? provider : `${provider}-${country}`
    };
}

const FIAT_BASES = new Set(
    (
        'USD EUR GBP JPY CHF AUD NZD CAD CNY CNH SEK NOK DKK SGD HKD MXN BRL INR KRW ZAR TRY PLN ' +
        'CZK HUF RON ILS THB IDR MYR PHP TWD SAR AED QAR KWD BHD OMR JOD EGP MAD CLP COP PEN ARS RUB ' +
        'XAU XAG XPT XPD'
    ).split(' ')
);

// CNBC quota queste valute come XXX/USD: "EUR=" e EURUSD, non USDEUR
const CNBC_USD_QUOTED = new Set(['EUR', 'GBP', 'AUD', 'NZD']);

function toCnbcFx(base: string, quote: string): string {
    if (quote === 'USD') return CNBC_USD_QUOTED.has(base) ? `${base}=` : '';
    if (base === 'USD') return CNBC_USD_QUOTED.has(quote) ? '' : `${quote}=`;
    return `${base}${quote}=`;
}

/**
 * True quando almeno un provider reale elenca lo strumento. Gli indici "di riferimento" dei Paesi
 * senza borsa quotata (es. TONX, SLBX) non hanno alcuna fonte e non possono avere prezzo o grafico.
 */
export function hasMarketFeed(rawSymbol: string, category: MarketFeedCategory): boolean {
    const clean = (rawSymbol || '').trim().toUpperCase();
    if (!clean) return false;
    if (category === 'INDICES') {
        const isEtfOrBond = clean === 'XLE' || resolveBond(clean) !== null;
        return Boolean(SPECIAL_MAP[clean]) || clean.startsWith('^') || isEtfOrBond;
    }
    if (category === 'BONDS') return resolveBond(clean) !== null;
    if (category === 'FOREX') return clean !== 'USD/USD';
    return true;
}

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

    const bond = resolveBond(clean);
    if (bond) return bond;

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

    // 1b. Qualsiasi altra coppia crypto quotata su Binance (es. PEPE/USD, BCH/USD, SHIBUSDT)
    const otherCrypto = clean.match(/^([A-Z0-9]{2,10})(?:[/-]?USDT|[/-]USD)$/);
    if (otherCrypto && !FIAT_BASES.has(otherCrypto[1])) {
        const base = otherCrypto[1];
        return {
            canonical: clean,
            assetClass: 'CRYPTO',
            eodhd: `${base}-USD.CC`,
            yahoo: `${base}-USD`,
            cnbc: '',
            binance: `${base}USDT`
        };
    }

    // 2. Forex pairs (e.g., EUR/USD, GBPUSD, USD/JPY, EUR/DKK)
    const fxSlash = clean.match(/^([A-Z]{3})\/([A-Z]{3})$/);
    if (fxSlash) {
        const pair = `${fxSlash[1]}${fxSlash[2]}`;
        const cnbcFx = toCnbcFx(fxSlash[1], fxSlash[2]);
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
        const cnbcFx = toCnbcFx(fxSix[1], fxSix[2]);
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
            KS: 'KO',
            TW: 'TW',
            JO: 'JSE',
            SR: 'SR'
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
            KS: 'KR',
            TW: 'TW',
            SR: 'SA',
            SI: 'SG',
            JO: 'ZA'
        };
        const eodSuffix = eodhdSuffixMap[suffix] || suffix;
        const cnbcSuffix = cnbcSuffixMap[suffix];
        // CNBC: Tokyo e "7203.T-JP", Hong Kong e "700-HK" (senza zeri iniziali)
        const cnbcBase =
            suffix === 'T' ? `${base}.T` : suffix === 'HK' ? base.replace(/^0+/, '') : base;
        return {
            canonical: clean,
            assetClass: 'STOCK',
            eodhd: `${base}.${eodSuffix}`,
            yahoo: clean,
            cnbc: cnbcSuffix ? `${cnbcBase}-${cnbcSuffix}` : ''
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
