// ============================================================================
// TRADYX TRADE — DEDICATED MULTI-ASSET SYMBOL MAPPER
// (src/components/trade/symbolMapper.ts)
// Clean mapping strictly for TRADE quotes, WebSocket streams & OHLCV candles:
// - Crypto (Binance 24/7): BTC/USD -> BTCUSDT, ETH/USD -> ETHUSDT, SOL/USD -> SOLUSDT...
// - Indices / Commodities / Forex (Yahoo Finance v8): SPX -> ^GSPC, GOLD -> GC=F, EUR/USD -> EURUSD=X...
// - Stocks: keeps standard ticker & exchange suffix (AAPL, NVDA, TSLA, TSM, UCG.MI...)
// ============================================================================

import { AtlasAssetCategory } from '../../types/atlas';
import { resolveSymbol } from '../../lib/api-clients/symbolMapper';

export interface TradeSymbolMapping {
    canonical: string;
    category: Exclude<AtlasAssetCategory, 'COUNTRY'>;
    binancePair?: string;
    yahooSymbol: string;
    decimals: number;
    unit?: string;
    baseUnit: string;
}

const BINANCE_CRYPTO_MAP: Record<string, string> = {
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
    LTC: 'LTCUSDT',
    TRX: 'TRXUSDT',
    NEAR: 'NEARUSDT',
    ARB: 'ARBUSDT',
    OP: 'OPUSDT',
    SUI: 'SUIUSDT',
    ATOM: 'ATOMUSDT'
};

const YAHOO_SPECIAL_MAP: Record<
    string,
    { yahoo: string; category: Exclude<AtlasAssetCategory, 'COUNTRY'>; decimals: number; unit?: string; baseUnit: string }
> = {
    // Major Indices
    SPX: { yahoo: '^GSPC', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    'S&P 500': { yahoo: '^GSPC', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    NDX: { yahoo: '^NDX', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    NASDAQ: { yahoo: '^NDX', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    DJI: { yahoo: '^DJI', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    DAX: { yahoo: '^GDAXI', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    FTSEMIB: { yahoo: 'FTSEMIB.MI', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    'FTSE MIB': { yahoo: 'FTSEMIB.MI', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    UKX: { yahoo: '^FTSE', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    FTSE100: { yahoo: '^FTSE', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    CAC: { yahoo: '^FCHI', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    CAC40: { yahoo: '^FCHI', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    N225: { yahoo: '^N225', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    'NIKKEI 225': { yahoo: '^N225', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    HSI: { yahoo: '^HSI', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    NIFTY50: { yahoo: '^NSEI', category: 'INDICES', decimals: 2, baseUnit: 'PTS' },
    DXY: { yahoo: 'DX-Y.NYB', category: 'FOREX', decimals: 2, baseUnit: 'PTS' },

    // Commodities
    GOLD: { yahoo: 'GC=F', category: 'COMMODITIES', decimals: 2, unit: '$', baseUnit: 'OZ' },
    'XAU/USD': { yahoo: 'GC=F', category: 'COMMODITIES', decimals: 2, unit: '$', baseUnit: 'OZ' },
    'GOLD/USD': { yahoo: 'GC=F', category: 'COMMODITIES', decimals: 2, unit: '$', baseUnit: 'OZ' },
    SILVER: { yahoo: 'SI=F', category: 'COMMODITIES', decimals: 2, unit: '$', baseUnit: 'OZ' },
    'XAG/USD': { yahoo: 'SI=F', category: 'COMMODITIES', decimals: 2, unit: '$', baseUnit: 'OZ' },
    'WTI OIL': { yahoo: 'CL=F', category: 'COMMODITIES', decimals: 2, unit: '$', baseUnit: 'BBL' },
    WTI: { yahoo: 'CL=F', category: 'COMMODITIES', decimals: 2, unit: '$', baseUnit: 'BBL' },
    BRENT: { yahoo: 'BZ=F', category: 'COMMODITIES', decimals: 2, unit: '$', baseUnit: 'BBL' },
    NATGAS: { yahoo: 'NG=F', category: 'COMMODITIES', decimals: 3, unit: '$', baseUnit: 'MMBTU' },
    COPPER: { yahoo: 'HG=F', category: 'COMMODITIES', decimals: 3, unit: '$', baseUnit: 'LBS' },

    // Forex majors
    'EUR/USD': { yahoo: 'EURUSD=X', category: 'FOREX', decimals: 4, baseUnit: 'EUR' },
    'GBP/USD': { yahoo: 'GBPUSD=X', category: 'FOREX', decimals: 4, baseUnit: 'GBP' },
    'USD/JPY': { yahoo: 'USDJPY=X', category: 'FOREX', decimals: 2, baseUnit: 'USD' },
    'USD/CHF': { yahoo: 'USDCHF=X', category: 'FOREX', decimals: 4, baseUnit: 'USD' },
    'AUD/USD': { yahoo: 'AUDUSD=X', category: 'FOREX', decimals: 4, baseUnit: 'AUD' },
    'USD/CAD': { yahoo: 'USDCAD=X', category: 'FOREX', decimals: 4, baseUnit: 'USD' },
    'USD/CNY': { yahoo: 'USDCNY=X', category: 'FOREX', decimals: 4, baseUnit: 'USD' }
};

export function resolveTradeSymbol(rawSymbol: string): TradeSymbolMapping {
    const clean = (rawSymbol || 'BTC/USD').trim().toUpperCase();

    if (YAHOO_SPECIAL_MAP[clean]) {
        const hit = YAHOO_SPECIAL_MAP[clean];
        return {
            canonical: clean === 'GOLD/USD' ? 'GOLD' : clean,
            category: hit.category,
            yahooSymbol: hit.yahoo,
            decimals: hit.decimals,
            unit: hit.unit,
            baseUnit: hit.baseUnit
        };
    }

    // Crypto pairs (BTC/USD, ETH/USD, SOL/USD, BTCUSDT, BTC...)
    const cryptoMatch = clean.match(/^([A-Z]{2,6})(?:\/|-)?(USDT|USD|EUR)?$/);
    if (cryptoMatch && BINANCE_CRYPTO_MAP[cryptoMatch[1]]) {
        const base = cryptoMatch[1];
        return {
            canonical: `${base}/USD`,
            category: 'CRYPTO',
            binancePair: BINANCE_CRYPTO_MAP[base],
            yahooSymbol: `${base}-USD`,
            decimals: base === 'XRP' || base === 'ADA' || base === 'DOGE' ? 4 : 2,
            unit: '$',
            baseUnit: base
        };
    }

    // Indici locali, bond, crypto fuori lista: stessa classificazione usata dal server
    const shared = resolveSymbol(clean);
    if (shared.assetClass === 'INDEX' || shared.assetClass === 'BOND') {
        const isBond = shared.assetClass === 'BOND';
        return {
            canonical: clean,
            category: isBond ? 'BONDS' : 'INDICES',
            yahooSymbol: shared.yahoo,
            decimals: 2,
            unit: isBond ? '%' : undefined,
            baseUnit: isBond ? 'LOTS' : 'PTS'
        };
    }
    if (shared.assetClass === 'CRYPTO' && shared.binance) {
        const base = shared.binance.replace(/USDT$/, '');
        return {
            canonical: `${base}/USD`,
            category: 'CRYPTO',
            binancePair: shared.binance,
            yahooSymbol: shared.yahoo,
            decimals: 4,
            unit: '$',
            baseUnit: base
        };
    }

    // Generic Forex pair (XXX/YYY)
    const fxMatch = clean.match(/^([A-Z]{3})\/([A-Z]{3})$/);
    if (fxMatch) {
        return {
            canonical: clean,
            category: 'FOREX',
            yahooSymbol: `${fxMatch[1]}${fxMatch[2]}=X`,
            decimals: fxMatch[2] === 'JPY' ? 2 : 4,
            baseUnit: fxMatch[1]
        };
    }

    // Standard equities & ETFs (AAPL, NVDA, TSLA, TSM, UCG.MI, SAP.DE, MC.PA...)
    const isEuroExchange = /\.(MI|DE|PA|AS|MC)$/.test(clean);
    const isUkExchange = /\.L$/.test(clean);
    const isEtf = /^(SPY|QQQ|VWCE|GLD|TLT|EEM|VOO|IWM)$/.test(clean);

    return {
        canonical: clean,
        category: isEtf ? 'ETF' : 'STOCKS',
        yahooSymbol: clean,
        decimals: 2,
        unit: isEuroExchange ? '€' : isUkExchange ? '£' : '$',
        baseUnit: 'SHS'
    };
}

export function isTradeCryptoSymbol(rawSymbol: string): boolean {
    return resolveTradeSymbol(rawSymbol).category === 'CRYPTO';
}
