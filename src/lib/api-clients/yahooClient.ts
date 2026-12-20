// ============================================================================
// TRADYX YAHOO FINANCE SERVER-SIDE API CLIENT (src/lib/api-clients/yahooClient.ts)
// Free automatic fallback for Stocks, Indices, Forex, Crypto, Commodities, ETFs.
// Uses yahoo-finance2 when installed, with resilient direct Yahoo v8 Chart API
// fallback supporting full listing history (`ALL`/`1D`/`1W`/`1M`) & lazy windows.
// ============================================================================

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
import { logProviderDiagnostic } from './marketHours';

const YAHOO_HOSTS = [
    'https://query1.finance.yahoo.com',
    'https://query2.finance.yahoo.com'
];

async function fetchYahooV8Chart(
    yahooSymbol: string,
    queryParams: URLSearchParams,
    timeoutMs = 6500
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
                headers: {
                    Accept: 'application/json',
                    'User-Agent':
                        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
                }
            });
            if (!res.ok) {
                logProviderDiagnostic('YahooFinance', yahooSymbol, {
                    status: res.status,
                    reason: res.status === 429 ? 'Rate limit' : res.statusText
                });
                continue;
            }
            const json = await res.json();
            if (json?.chart?.result?.[0]) {
                return json.chart.result[0];
            }
        } catch (err: any) {
            logProviderDiagnostic('YahooFinance', yahooSymbol, {
                status: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR'
            });
        } finally {
            clearTimeout(timer);
        }
    }
    return null;
}

/**
 * Attempts yahoo-finance2 `chart()` if installed in node_modules, falling back cleanly
 * to direct Yahoo Finance v8 HTTP endpoint so Serverless builds never fail.
 */
async function tryYahooFinance2Chart(
    yahooSymbol: string,
    options: { period1: number; period2: number; interval: string }
): Promise<NormalizedCandle[] | null> {
    try {
        const modName = 'yahoo-finance2';
        const yfMod: any = await import(/* @vite-ignore */ modName).catch(() => null);
        if (!yfMod) return null;
        const yfInstance =
            typeof yfMod.default === 'function'
                ? new yfMod.default({ suppressNotices: ['yahooSurvey', 'ripHistorical'] })
                : yfMod.default || yfMod;
        if (!yfInstance || typeof yfInstance.chart !== 'function') return null;

        const res = await Promise.race([
            yfInstance.chart(yahooSymbol, {
                period1: new Date(options.period1 * 1000),
                period2: new Date(options.period2 * 1000),
                interval: options.interval
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 5500))
        ]);

        const quotes = res?.quotes;
        if (!Array.isArray(quotes) || quotes.length === 0) return null;

        return sanitizeAndSortCandles(
            quotes.map((q: any) => ({
                time: Math.floor(new Date(q.date).getTime() / 1000),
                open: Number(q.open ?? q.close ?? 0),
                high: Number(q.high ?? q.close ?? 0),
                low: Number(q.low ?? q.close ?? 0),
                close: Number(q.close ?? 0),
                volume: Number(q.volume ?? 0)
            }))
        );
    } catch {
        return null;
    }
}

function mapIntervalToYahoo(interval: CandleInterval): {
    yhInterval: string;
    resampleToSec?: number;
    maxLookbackDays: number;
} {
    switch (interval) {
        case '1m':
            return { yhInterval: '1m', maxLookbackDays: 7 };
        case '5m':
            return { yhInterval: '5m', maxLookbackDays: 58 };
        case '15m':
            return { yhInterval: '15m', maxLookbackDays: 58 };
        case '30m':
            return { yhInterval: '30m', maxLookbackDays: 58 };
        case '1h':
            return { yhInterval: '60m', maxLookbackDays: 720 };
        case '4h':
            return { yhInterval: '60m', resampleToSec: 14400, maxLookbackDays: 720 };
        case '1D':
            return { yhInterval: '1d', maxLookbackDays: 365 * 60 };
        case '1W':
            return { yhInterval: '1wk', maxLookbackDays: 365 * 60 };
        case '1M':
            return { yhInterval: '1mo', maxLookbackDays: 365 * 60 };
        case 'ALL':
            return { yhInterval: '1wk', maxLookbackDays: 365 * 60 };
    }
}

/**
 * Fetches OHLCV candles from Yahoo Finance (`yahoo-finance2` -> v8 Chart API fallback).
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
    const { yhInterval, resampleToSec, maxLookbackDays } = mapIntervalToYahoo(params.interval);

    const isFullHistory = !isIntradayInterval(params.interval) && !params.from && !params.to;
    const maxLookbackSec = maxLookbackDays * 86400;
    const earliestAllowedSec = Math.max(0, nowSec - maxLookbackSec);

    // If user scrolled past Yahoo's intraday retention window, gracefully step back to null
    // so caller can either stop lazy-loading or switch seamlessly
    if (isIntradayInterval(params.interval) && toSec <= earliestAllowedSec + 3600) {
        return [];
    }

    const barSec = INTERVAL_SECONDS[params.interval];
    // Ensure intraday lookback spans across weekends/holidays so Sunday requests always return Friday's close!
    const minWeekendSafeSpan =
        params.interval === '1m'
            ? 5 * 86400
            : params.interval === '5m' || params.interval === '15m' || params.interval === '30m'
            ? 14 * 86400
            : params.interval === '1h' || params.interval === '4h'
            ? 30 * 86400
            : 0;
    const requestedSpanSec = isFullHistory
        ? maxLookbackSec
        : Math.min(maxLookbackSec, Math.max(minWeekendSafeSpan, barSec * Math.max(limit * 2.2, 420)));

    const period1 = params.from && params.from > 0
        ? Math.max(earliestAllowedSec, Math.floor(params.from))
        : isFullHistory
        ? 0
        : Math.max(earliestAllowedSec, Math.floor(toSec - requestedSpanSec));
    const period2 = Math.max(period1 + barSec, Math.floor(toSec));

    // 1. Try yahoo-finance2 library first (when available)
    let bars = await tryYahooFinance2Chart(mapped.yahoo, {
        period1: isFullHistory ? 946684800 : period1,
        period2,
        interval: yhInterval
    });

    // 2. Fallback to direct Yahoo Finance v8 Chart HTTP endpoint
    if (!bars || bars.length === 0) {
        const qp = new URLSearchParams();
        qp.set('interval', yhInterval);
        qp.set('includePrePost', 'false');
        qp.set('events', 'div,splits');

        if (isFullHistory) {
            qp.set('range', 'max');
        } else {
            qp.set('period1', String(period1));
            qp.set('period2', String(period2));
        }

        const result = await fetchYahooV8Chart(mapped.yahoo, qp, 6500);
        const timestamps: number[] | undefined = result?.timestamp;
        const quote = result?.indicators?.quote?.[0];

        if (!Array.isArray(timestamps) || !quote) return null;

        const rawBars: NormalizedCandle[] = [];
        for (let i = 0; i < timestamps.length; i += 1) {
            const t = Number(timestamps[i]);
            const o = Number(quote.open?.[i]);
            const h = Number(quote.high?.[i]);
            const l = Number(quote.low?.[i]);
            const c = Number(quote.close?.[i]);
            const v = Number(quote.volume?.[i] ?? 0);
            if (!Number.isFinite(t) || !Number.isFinite(c) || c <= 0) continue;
            if (t > toSec) continue;
            rawBars.push({
                time: Math.floor(t),
                open: Number.isFinite(o) && o > 0 ? o : c,
                high: Number.isFinite(h) && h > 0 ? h : c,
                low: Number.isFinite(l) && l > 0 ? l : c,
                close: c,
                volume: Number.isFinite(v) && v >= 0 ? v : 0
            });
        }
        bars = sanitizeAndSortCandles(rawBars);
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
 * Fetches live spot quotes for up to 10 symbols via Yahoo Finance v8 chart meta.
 */
export async function fetchYahooQuotes(
    symbols: string[]
): Promise<Record<string, NormalizedQuote>> {
    const out: Record<string, NormalizedQuote> = {};
    if (symbols.length === 0) return out;
    const nowIso = new Date().toISOString();

    await Promise.all(
        symbols.slice(0, 10).map(async (rawSym) => {
            const mapped = resolveSymbol(rawSym);
            // range=5d ensures weekend/holiday requests always have the last 2 trading sessions' closes!
            const qp = new URLSearchParams({ interval: '1d', range: '5d' });
            const result = await fetchYahooV8Chart(mapped.yahoo, qp, 3800);
            const meta = result?.meta;
            const closes: number[] = (result?.indicators?.quote?.[0]?.close || [])
                .map((v: any) => Number(v))
                .filter((v: number) => Number.isFinite(v) && v > 0);

            const lastSessionClose = closes.length > 0 ? closes[closes.length - 1] : NaN;
            const priorSessionClose = closes.length >= 2 ? closes[closes.length - 2] : NaN;

            const price =
                Number.isFinite(Number(meta?.regularMarketPrice)) && Number(meta?.regularMarketPrice) > 0
                    ? Number(meta.regularMarketPrice)
                    : Number.isFinite(lastSessionClose)
                    ? lastSessionClose
                    : Number(meta?.chartPreviousClose || meta?.previousClose);

            const prevClose =
                Number.isFinite(priorSessionClose) && priorSessionClose > 0 && priorSessionClose !== price
                    ? priorSessionClose
                    : Number(meta?.previousClose || meta?.chartPreviousClose);

            if (!Number.isFinite(price) || price <= 0) return;

            const changePct =
                Number.isFinite(prevClose) && prevClose > 0
                    ? Number((((price - prevClose) / prevClose) * 100).toFixed(2))
                    : 0;
            const key = rawSym.toUpperCase();
            out[key] = {
                symbol: key,
                name: meta?.shortName || meta?.longName || key,
                price,
                changePct,
                dayHigh: Number.isFinite(Number(meta?.regularMarketDayHigh)) && Number(meta?.regularMarketDayHigh) > 0
                    ? Number(meta.regularMarketDayHigh)
                    : undefined,
                dayLow: Number.isFinite(Number(meta?.regularMarketDayLow)) && Number(meta?.regularMarketDayLow) > 0
                    ? Number(meta.regularMarketDayLow)
                    : undefined,
                volume: Number.isFinite(Number(meta?.regularMarketVolume))
                    ? Number(meta.regularMarketVolume)
                    : undefined,
                source: 'yahoo',
                updatedAt: nowIso
            };
        })
    );

    return out;
}
