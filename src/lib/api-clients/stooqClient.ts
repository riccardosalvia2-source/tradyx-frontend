// ============================================================================
// TRADYX STOOQ FREE HISTORICAL OHLCV CLIENT (src/lib/api-clients/stooqClient.ts)
// Zero-API-key real historical daily/weekly/monthly OHLCV fallback for US/global
// equities (TSM, AAPL, NVDA, etc.), indices, FX, and commodities when EODHD/Yahoo
// are unavailable or rate-limited on cloud serverless IPs.
// ============================================================================

import { CandleInterval, NormalizedCandle, sanitizeAndSortCandles } from './types';
import { resolveSymbol } from './symbolMapper';
import { logProviderDiagnostic } from './marketHours';

const STOOQ_SPECIAL: Record<string, string> = {
    SPX: '^spx',
    'S&P 500': '^spx',
    NDX: '^ndq',
    NASDAQ: '^ndq',
    DJI: '^dji',
    DAX: '^dax',
    DAX40: '^dax',
    FTSEMIB: '^fmib',
    'FTSE MIB': '^fmib',
    CAC40: '^cac',
    CAC: '^cac',
    FTSE100: '^ukx',
    UKX: '^ukx',
    IBEX35: '^ibex',
    SMI: '^smi',
    AEX: '^aex',
    N225: '^nkx',
    NIKKEI: '^nkx',
    HSI: '^hsi',
    'XAU/USD': 'xauusd',
    GOLD: 'xauusd',
    'XAG/USD': 'xagusd',
    SILVER: 'xagusd',
    WTI: 'cl.f',
    BRENT: 'cb.f',
    US10Y: '10usy.b',
    DE10Y: '10dey.b',
    BTP10Y: '10ity.b',
    UK10Y: '10uky.b',
    JP10Y: '10jpy.b'
};

function toStooqSymbol(rawSymbol: string): string | null {
    const clean = (rawSymbol || '').trim().toUpperCase();
    if (!clean) return null;
    if (STOOQ_SPECIAL[clean]) return STOOQ_SPECIAL[clean];

    const mapped = resolveSymbol(clean);
    if (mapped.assetClass === 'CRYPTO') return null; // Crypto handled by Binance/CoinGecko/Yahoo
    if (mapped.assetClass === 'FOREX') {
        return clean.replace('/', '').toLowerCase();
    }
    if (clean.includes('.')) {
        // e.g. UCG.MI -> ucg.mi, SAP.DE -> sap.de, SHEL.L -> shel.uk, 7203.T -> 7203.jp
        const [base, suf] = clean.split('.');
        const mapSuf: Record<string, string> = {
            MI: 'mi',
            DE: 'de',
            PA: 'fr',
            AS: 'nl',
            L: 'uk',
            SW: 'ch',
            CO: 'dk',
            MC: 'es',
            T: 'jp',
            HK: 'hk',
            TO: 'ca',
            AX: 'au'
        };
        return `${base.toLowerCase()}.${mapSuf[suf] || suf.toLowerCase()}`;
    }
    if (clean.startsWith('^')) {
        return clean.toLowerCase();
    }
    // Standard US stocks & ETFs (TSM, AAPL, NVDA, SPY, QQQ, etc.)
    return `${clean.toLowerCase()}.us`;
}

/**
 * Fetches 100% REAL historical daily/weekly/monthly OHLCV candles from Stooq CSV.
 */
export async function fetchStooqCandles(params: {
    symbol: string;
    interval: CandleInterval;
    from?: number;
    to?: number;
    limit?: number;
}): Promise<NormalizedCandle[] | null> {
    const stooqSym = toStooqSymbol(params.symbol);
    if (!stooqSym) return null;

    const iParam =
        params.interval === '1M'
            ? 'm'
            : params.interval === '1W' || params.interval === 'ALL'
            ? 'w'
            : 'd';

    const url = `https://stooq.com/q/d/l/?s=${encodeURIComponent(stooqSym)}&i=${iParam}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);

    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: {
                Accept: 'text/csv, text/plain',
                'User-Agent': 'Tradyx-MarketData-Server/2.6'
            }
        });
        if (!res.ok) {
            logProviderDiagnostic('Stooq', stooqSym, { status: res.status });
            return null;
        }
        const csv = await res.text();
        if (!csv || csv.includes('No data') || csv.length < 40) {
            return null;
        }

        const lines = csv.trim().split(/\r?\n/);
        if (lines.length < 2) return null;

        const nowSec = Math.floor(Date.now() / 1000);
        const toSec = params.to && params.to > 0 ? Math.min(params.to, nowSec) : nowSec;
        const fromSec = params.from && params.from > 0 ? params.from : 0;

        const bars: NormalizedCandle[] = [];
        for (let i = 1; i < lines.length; i += 1) {
            const cols = lines[i].split(',');
            if (cols.length < 5) continue;
            const dateStr = cols[0].trim();
            const ts = Math.floor(Date.parse(`${dateStr}T00:00:00Z`) / 1000);
            const open = Number(cols[1]);
            const high = Number(cols[2]);
            const low = Number(cols[3]);
            const close = Number(cols[4]);
            const volume = cols[5] !== undefined ? Number(cols[5]) : 0;
            if (!Number.isFinite(ts) || ts <= 0 || !Number.isFinite(close) || close <= 0) continue;
            if (ts > toSec || (fromSec > 0 && ts < fromSec)) continue;

            bars.push({
                time: ts,
                open: Number.isFinite(open) && open > 0 ? open : close,
                high: Number.isFinite(high) && high > 0 ? high : close,
                low: Number.isFinite(low) && low > 0 ? low : close,
                close,
                volume: Number.isFinite(volume) && volume >= 0 ? volume : 0
            });
        }

        const cleanBars = sanitizeAndSortCandles(bars);
        if (cleanBars.length === 0) return null;
        const limit = Math.max(10, Math.min(params.limit || 5000, 10000));
        if (params.interval === 'ALL') return cleanBars;
        return cleanBars.length > limit ? cleanBars.slice(cleanBars.length - limit) : cleanBars;
    } catch (err: any) {
        logProviderDiagnostic('Stooq', stooqSym, {
            status: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR'
        });
        return null;
    } finally {
        clearTimeout(timer);
    }
}
