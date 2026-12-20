// ============================================================================
// TRADYX YAHOO FINANCE SERVER-SIDE CLIENT (src/lib/api-clients/yahooClient.ts)
// PRIMARY: Direct Yahoo Finance v8 Chart API (`query1` + `query2` with standard
//          browser User-Agent) — fast (~200ms), zero cookie/crumb consent fails
//          on Vercel serverless IPs, returns real OHLCV & last-close prices!
// SECONDARY BACKUP: `yahoo-finance2` singleton (`chart()` & `quote()`).
// ============================================================================

import YahooFinance from 'yahoo-finance2';
import {
    CandleInterval,
    NormalizedCandle,
    NormalizedQuote,
    INTERVAL_SECONDS,
    isIntradayInterval,
    resampleCandles,
    sanitizeAndSortCandles
} from './types';
import { resolveSymbol } from './symbolMapper';

let yfSingleton: any = null;

function getYahooFinanceInstance(): any {
    if (yfSingleton) return yfSingleton;
    try {
        const YF = YahooFinance as any;
        yfSingleton =
            typeof YF === 'function'
                ? new YF({ suppressNotices: ['yahooSurvey', 'ripHistorical'] })
                : YF;
    } catch {
        yfSingleton = YahooFinance;
    }
    return yfSingleton;
}

const YAHOO_HOSTS = [
    'https://query1.finance.yahoo.com',
    'https://query2.finance.yahoo.com'
];

const BROWSER_HEADERS: Record<string, string> = {
    Accept: 'application/json,text/plain,*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
};

async function fetchYahooV8Chart(
    yahooSymbol: string,
    queryParams: URLSearchParams,
    timeoutMs = 4500
): Promise<any | null> {
    for (const host of YAHOO_HOSTS) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const url = `${host}/v8/finance/chart/${encodeURIComponent(
                yahooSymbol
            )}?${queryParams.toString()}`;
            const res = await fetch(url, {
                signal: controller.signal,
                headers: BROWSER_HEADERS
            });
            if (!res.ok) continue;
            const json = await res.json();
            const result = json?.chart?.result?.[0];
            if (result) {
                return result;
            }
        } catch {
            // Try mirror host
        } finally {
            clearTimeout(timer);
        }
    }
    return null;
}

function parseV8Candles(result: any, maxTimeSec?: number): NormalizedCandle[] {
    const timestamps: number[] | undefined = result?.timestamp;
    const quote = result?.indicators?.quote?.[0];
    if (!Array.isArray(timestamps) || !quote) return [];

    const rawBars: NormalizedCandle[] = [];
    for (let i = 0; i < timestamps.length; i += 1) {
        const t = Number(timestamps[i]);
        const o = Number(quote.open?.[i]);
        const h = Number(quote.high?.[i]);
        const l = Number(quote.low?.[i]);
        const c = Number(quote.close?.[i]);
        const v = Number(quote.volume?.[i] ?? 0);
        if (!Number.isFinite(t) || !Number.isFinite(c) || c <= 0) continue;
        if (maxTimeSec && t > maxTimeSec) continue;
        rawBars.push({
            time: Math.floor(t),
            open: Number.isFinite(o) && o > 0 ? o : c,
            high: Number.isFinite(h) && h > 0 ? h : c,
            low: Number.isFinite(l) && l > 0 ? l : c,
            close: c,
            volume: Number.isFinite(v) && v >= 0 ? v : 0
        });
    }
    return sanitizeAndSortCandles(rawBars);
}

type Yf2Interval =
    | '1m'
    | '5m'
    | '15m'
    | '30m'
    | '60m'
    | '1h'
    | '1d'
    | '1wk'
    | '1mo';

function mapIntervalToYahoo(interval: CandleInterval): {
    v8Interval: string;
    yfInterval: Yf2Interval;
    defaultRange: string;
    resampleToSec?: number;
    maxLookbackDays: number;
} {
    switch (interval) {
        case '1m':
            return { v8Interval: '1m', yfInterval: '1m', defaultRange: '5d', maxLookbackDays: 7 };
        case '5m':
            return { v8Interval: '5m', yfInterval: '5m', defaultRange: '1mo', maxLookbackDays: 58 };
        case '15m':
            return { v8Interval: '15m', yfInterval: '15m', defaultRange: '1mo', maxLookbackDays: 58 };
        case '30m':
            return { v8Interval: '30m', yfInterval: '30m', defaultRange: '1mo', maxLookbackDays: 58 };
        case '1h':
            return { v8Interval: '60m', yfInterval: '1h', defaultRange: '3mo', maxLookbackDays: 720 };
        case '4h':
            return {
                v8Interval: '60m',
                yfInterval: '1h',
                defaultRange: '6mo',
                resampleToSec: 14400,
                maxLookbackDays: 720
            };
        case '1D':
            return { v8Interval: '1d', yfInterval: '1d', defaultRange: '5y', maxLookbackDays: 365 * 45 };
        case '1W':
            return { v8Interval: '1wk', yfInterval: '1wk', defaultRange: 'max', maxLookbackDays: 365 * 45 };
        case '1M':
            return { v8Interval: '1mo', yfInterval: '1mo', defaultRange: 'max', maxLookbackDays: 365 * 45 };
        case 'ALL':
            return { v8Interval: '1wk', yfInterval: '1wk', defaultRange: 'max', maxLookbackDays: 365 * 45 };
    }
}

async function fetchViaYahooFinance2Chart(
    yahooSymbol: string,
    period1Sec: number,
    period2Sec: number,
    yfInterval: Yf2Interval
): Promise<NormalizedCandle[] | null> {
    try {
        const yf = getYahooFinanceInstance();
        if (!yf || typeof yf.chart !== 'function') return null;

        const res = await Promise.race([
            yf.chart(yahooSymbol, {
                period1: new Date(period1Sec * 1000),
                period2: new Date(period2Sec * 1000),
                interval: yfInterval,
                includePrePost: false
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000))
        ]);

        const quotes = res?.quotes;
        if (!Array.isArray(quotes) || quotes.length === 0) return null;

        const bars = sanitizeAndSortCandles(
            quotes.map((q: any) => ({
                time: Math.floor(new Date(q.date).getTime() / 1000),
                open: Number(q.open ?? q.close ?? 0),
                high: Number(q.high ?? q.close ?? 0),
                low: Number(q.low ?? q.close ?? 0),
                close: Number(q.close ?? 0),
                volume: Number(q.volume ?? 0)
            }))
        );
        return bars.length > 0 ? bars : null;
    } catch {
        return null;
    }
}

/**
 * Fetches 100% real OHLCV candles from Yahoo Finance:
 * 1. Direct Yahoo v8 `/v8/finance/chart/<mappedSymbol>` (primary — fast & Vercel-safe)
 * 2. `yahoo-finance2` singleton backup
 */
export async function fetchYahooCandles(params: {
    symbol: string;
    interval: CandleInterval;
    from?: number;
    to?: number;
    limit?: number;
}): Promise<NormalizedCandle[] | null> {
    const mapped = resolveSymbol(params.symbol);
    const nowSec = Math.floor(Date.now() / 1000);
    const toSec = params.to && params.to > 0 ? Math.min(params.to, nowSec) : nowSec;
    const limit = Math.max(10, Math.min(params.limit || 500, 10000));
    const { v8Interval, yfInterval, defaultRange, resampleToSec, maxLookbackDays } =
        mapIntervalToYahoo(params.interval);

    const isInitialLatestLoad = !params.from && !params.to;
    const isFullHistory = !isIntradayInterval(params.interval) && isInitialLatestLoad;
    const maxLookbackSec = maxLookbackDays * 86400;
    const earliestAllowedSec = Math.max(315532800, nowSec - maxLookbackSec);

    if (isIntradayInterval(params.interval) && params.to && toSec <= earliestAllowedSec + 3600) {
        return [];
    }

    const barSec = INTERVAL_SECONDS[params.interval];
    const minWeekendSafeSpan =
        params.interval === '1m'
            ? 5 * 86400
            : params.interval === '5m' || params.interval === '15m' || params.interval === '30m'
            ? 14 * 86400
            : params.interval === '1h' || params.interval === '4h'
            ? 45 * 86400
            : 0;

    const requestedSpanSec = isFullHistory
        ? maxLookbackSec
        : Math.min(
              maxLookbackSec,
              Math.max(minWeekendSafeSpan, barSec * Math.max(limit * 2.2, 420))
          );

    const period1 =
        params.from && params.from > 0
            ? Math.max(earliestAllowedSec, Math.floor(params.from))
            : isFullHistory
            ? 315532800
            : Math.max(earliestAllowedSec, Math.floor(toSec - requestedSpanSec));
    const period2 = Math.max(period1 + barSec, Math.floor(toSec));

    // 1. PRIMARY: Direct Yahoo Finance v8 Chart API
    const qp = new URLSearchParams();
    qp.set('interval', v8Interval);
    qp.set('includePrePost', 'false');
    if (isInitialLatestLoad) {
        qp.set('range', defaultRange);
    } else {
        qp.set('period1', String(period1));
        qp.set('period2', String(period2));
    }

    let bars: NormalizedCandle[] | null = null;
    const v8Res = await fetchYahooV8Chart(mapped.yahoo, qp, 4500);
    if (v8Res) {
        const parsed = parseV8Candles(v8Res, toSec);
        if (parsed.length > 0) bars = parsed;
    }

    // 2. SECONDARY BACKUP: `yahoo-finance2` library
    if (!bars || bars.length === 0) {
        bars = await fetchViaYahooFinance2Chart(mapped.yahoo, period1, period2, yfInterval);
    }

    if (!bars || bars.length === 0) return null;

    if (resampleToSec) {
        bars = resampleCandles(bars, resampleToSec);
    }

    bars = bars.filter((b) => b.time <= toSec);
    if (params.interval === 'ALL') return bars;
    return bars.length > limit ? bars.slice(bars.length - limit) : bars;
}

/**
 * Fetches a single real quote via Yahoo Finance v8 Chart (`interval=1d&range=5d`).
 * Works both during live trading AND when markets are closed (derives last close from candles!).
 */
async function fetchSingleYahooV8Quote(
    originalSym: string,
    yahooSym: string,
    nowIso: string
): Promise<NormalizedQuote | null> {
    const qp = new URLSearchParams({
        interval: '1d',
        range: '5d',
        includePrePost: 'false'
    });
    const result = await fetchYahooV8Chart(yahooSym, qp, 4000);
    if (!result) return null;

    const meta = result.meta || {};
    const bars = parseV8Candles(result);
    const lastBar = bars.length > 0 ? bars[bars.length - 1] : null;
    const prevBar = bars.length >= 2 ? bars[bars.length - 2] : null;

    const metaPrice = Number(meta.regularMarketPrice ?? 0);
    const price =
        Number.isFinite(metaPrice) && metaPrice > 0
            ? metaPrice
            : lastBar && lastBar.close > 0
            ? lastBar.close
            : Number(meta.chartPreviousClose ?? meta.previousClose ?? 0);

    if (!Number.isFinite(price) || price <= 0) return null;

    const prevClose = Number(
        prevBar?.close ?? meta.chartPreviousClose ?? meta.previousClose ?? price
    );
    const changePct =
        Number.isFinite(prevClose) && prevClose > 0
            ? Number((((price - prevClose) / prevClose) * 100).toFixed(2))
            : 0;

    const dayHighRaw = Number(meta.regularMarketDayHigh ?? lastBar?.high ?? 0);
    const dayLowRaw = Number(meta.regularMarketDayLow ?? lastBar?.low ?? 0);
    const volRaw = Number(meta.regularMarketVolume ?? lastBar?.volume ?? 0);

    return {
        symbol: originalSym,
        name: String(meta.shortName || meta.longName || originalSym),
        price,
        changePct,
        dayHigh: Number.isFinite(dayHighRaw) && dayHighRaw > 0 ? dayHighRaw : undefined,
        dayLow: Number.isFinite(dayLowRaw) && dayLowRaw > 0 ? dayLowRaw : undefined,
        volume: Number.isFinite(volRaw) && volRaw > 0 ? volRaw : undefined,
        source: 'yahoo',
        updatedAt: nowIso
    };
}

/**
 * Fetches live / last-close quotes for multiple symbols:
 * 1. Direct Yahoo Finance v8 Chart API in parallel batches (fast, zero cookie/crumb issues)
 * 2. `yahoo-finance2` `quote()` fallback for any remaining missing symbols
 */
export async function fetchYahooQuotes(
    symbols: string[]
): Promise<Record<string, NormalizedQuote>> {
    const out: Record<string, NormalizedQuote> = {};
    if (symbols.length === 0) return out;
    const nowIso = new Date().toISOString();

    const mappedEntries = symbols.slice(0, 26).map((rawSym) => ({
        original: rawSym.toUpperCase(),
        yahoo: resolveSymbol(rawSym).yahoo
    }));

    // Deduplicate by Yahoo symbol so aliases (e.g. GOLD & XAU/USD -> GC=F) make 1 HTTP call
    const byYahoo = new Map<string, string[]>();
    for (const entry of mappedEntries) {
        const list = byYahoo.get(entry.yahoo) || [];
        list.push(entry.original);
        byYahoo.set(entry.yahoo, list);
    }

    const uniqueYahooSyms = Array.from(byYahoo.keys());

    // 1. PRIMARY: Direct Yahoo v8 Chart calls in parallel waves of 8
    const BATCH_SIZE = 8;
    for (let i = 0; i < uniqueYahooSyms.length; i += BATCH_SIZE) {
        const batch = uniqueYahooSyms.slice(i, i + BATCH_SIZE);
        await Promise.all(
            batch.map(async (yahooSym) => {
                const originals = byYahoo.get(yahooSym) || [];
                const q = await fetchSingleYahooV8Quote(originals[0] || yahooSym, yahooSym, nowIso);
                if (!q) return;
                for (const orig of originals) {
                    out[orig] = { ...q, symbol: orig };
                }
            })
        );
    }

    // 2. SECONDARY BACKUP: `yahoo-finance2` batched `quote()` only for symbols still missing
    const missingEntries = mappedEntries.filter((m) => !out[m.original]);
    if (missingEntries.length > 0) {
        try {
            const yf = getYahooFinanceInstance();
            if (yf && typeof yf.quote === 'function') {
                const yahooList = Array.from(new Set(missingEntries.map((m) => m.yahoo)));
                const res = await Promise.race([
                    yf.quote(yahooList),
                    new Promise<null>((resolve) => setTimeout(() => resolve(null), 4500))
                ]);
                const rows = Array.isArray(res) ? res : res ? [res] : [];
                for (const row of rows) {
                    const sym = String(row?.symbol || '').toUpperCase();
                    const price = Number(
                        row?.regularMarketPrice ?? row?.regularMarketPreviousClose ?? 0
                    );
                    if (!sym || !Number.isFinite(price) || price <= 0) continue;
                    const changePct = Number(row?.regularMarketChangePercent ?? 0);
                    const matches = missingEntries.filter((m) => m.yahoo.toUpperCase() === sym);
                    for (const m of matches) {
                        out[m.original] = {
                            symbol: m.original,
                            name: row?.shortName || row?.longName || m.original,
                            price,
                            changePct: Number.isFinite(changePct)
                                ? Number(changePct.toFixed(2))
                                : 0,
                            dayHigh:
                                Number.isFinite(Number(row?.regularMarketDayHigh)) &&
                                Number(row?.regularMarketDayHigh) > 0
                                    ? Number(row.regularMarketDayHigh)
                                    : undefined,
                            dayLow:
                                Number.isFinite(Number(row?.regularMarketDayLow)) &&
                                Number(row?.regularMarketDayLow) > 0
                                    ? Number(row.regularMarketDayLow)
                                    : undefined,
                            volume: Number.isFinite(Number(row?.regularMarketVolume))
                                ? Number(row.regularMarketVolume)
                                : undefined,
                            source: 'yahoo',
                            updatedAt: nowIso
                        };
                    }
                }
            }
        } catch {
            // Ignore secondary fallback errors
        }
    }

    return out;
}

/**
 * Lightweight health probe for `/api/health/markets` (uses direct Yahoo v8 chart on ^GSPC).
 */
export async function probeYahooHealth(): Promise<{
    ok: boolean;
    httpStatus: number | string;
    latencyMs: number;
    samplePrice?: number;
}> {
    const start = Date.now();
    try {
        const q = await fetchYahooQuotes(['SPX']);
        const px = q.SPX?.price;
        return {
            ok: Boolean(px && px > 0),
            httpStatus: px ? 200 : 'EMPTY',
            latencyMs: Date.now() - start,
            samplePrice: px
        };
    } catch {
        return { ok: false, httpStatus: 'ERROR', latencyMs: Date.now() - start };
    }
}
