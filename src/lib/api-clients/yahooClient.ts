// ============================================================================
// TRADYX YAHOO FINANCE SERVER-SIDE API CLIENT (src/lib/api-clients/yahooClient.ts)
// Uses `yahoo-finance2` (handles Yahoo cookie/crumb auth automatically so cloud
// serverless IPs avoid raw v8 429s!) for both historical OHLCV (`chart()`) and
// real-time / last-close weekend quotes (`quote()`), with v8 HTTP backup.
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
import { logProviderDiagnostic } from './marketHours';

// Shared singleton instance reuses Yahoo cookie/crumb across warm serverless invocations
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

async function fetchYahooV8Chart(
    yahooSymbol: string,
    queryParams: URLSearchParams,
    timeoutMs = 5500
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
                logProviderDiagnostic('YahooV8', yahooSymbol, {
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
            logProviderDiagnostic('YahooV8', yahooSymbol, {
                status: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR'
            });
        } finally {
            clearTimeout(timer);
        }
    }
    return null;
}

type Yf2Interval =
    | '1m'
    | '2m'
    | '5m'
    | '15m'
    | '30m'
    | '60m'
    | '90m'
    | '1h'
    | '1d'
    | '5d'
    | '1wk'
    | '1mo'
    | '3mo';

function mapIntervalToYahoo(interval: CandleInterval): {
    yfInterval: Yf2Interval;
    defaultRange: string;
    resampleToSec?: number;
    maxLookbackDays: number;
} {
    switch (interval) {
        case '1m':
            return { yfInterval: '1m', defaultRange: '5d', maxLookbackDays: 7 };
        case '5m':
            return { yfInterval: '5m', defaultRange: '1mo', maxLookbackDays: 58 };
        case '15m':
            return { yfInterval: '15m', defaultRange: '1mo', maxLookbackDays: 58 };
        case '30m':
            return { yfInterval: '30m', defaultRange: '1mo', maxLookbackDays: 58 };
        case '1h':
            return { yfInterval: '1h', defaultRange: '3mo', maxLookbackDays: 720 };
        case '4h':
            return { yfInterval: '1h', defaultRange: '6mo', resampleToSec: 14400, maxLookbackDays: 720 };
        case '1D':
            return { yfInterval: '1d', defaultRange: 'max', maxLookbackDays: 365 * 45 };
        case '1W':
            return { yfInterval: '1wk', defaultRange: 'max', maxLookbackDays: 365 * 45 };
        case '1M':
            return { yfInterval: '1mo', defaultRange: 'max', maxLookbackDays: 365 * 45 };
        case 'ALL':
            return { yfInterval: '1wk', defaultRange: 'max', maxLookbackDays: 365 * 45 };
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
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 6500))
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
    } catch (err: any) {
        logProviderDiagnostic('YahooFinance2', `${yahooSymbol}:${yfInterval}`, {
            status: 'ERR',
            reason: String(err?.message || 'chart error').slice(0, 120)
        });
        return null;
    }
}

/**
 * Fetches OHLCV candles from Yahoo Finance (`yahoo-finance2` primary -> v8 HTTP backup).
 * Works cleanly 24/7 including weekends, returning exact Friday closing candles for stocks/indices/FX.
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
    const { yfInterval, defaultRange, resampleToSec, maxLookbackDays } = mapIntervalToYahoo(
        params.interval
    );

    const isInitialLatestLoad = !params.from && !params.to;
    const isFullHistory = !isIntradayInterval(params.interval) && isInitialLatestLoad;
    const maxLookbackSec = maxLookbackDays * 86400;
    const earliestAllowedSec = Math.max(315532800, nowSec - maxLookbackSec); // >= 1980-01-01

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
        : Math.min(maxLookbackSec, Math.max(minWeekendSafeSpan, barSec * Math.max(limit * 2.2, 420)));

    const period1 =
        params.from && params.from > 0
            ? Math.max(earliestAllowedSec, Math.floor(params.from))
            : isFullHistory
            ? 315532800 // 1980-01-01 -> full listing history
            : Math.max(earliestAllowedSec, Math.floor(toSec - requestedSpanSec));
    const period2 = Math.max(period1 + barSec, Math.floor(toSec));

    // 1. Primary: `yahoo-finance2` (handles Yahoo cookie/crumb cleanly without 429s!)
    let bars = await fetchViaYahooFinance2Chart(mapped.yahoo, period1, period2, yfInterval);

    // 2. Backup: Direct Yahoo Finance v8 HTTP endpoint
    if (!bars || bars.length === 0) {
        const qp = new URLSearchParams();
        qp.set('interval', yfInterval === '1h' ? '60m' : yfInterval);
        qp.set('includePrePost', 'false');
        qp.set('events', 'div,splits');

        if (isInitialLatestLoad) {
            qp.set('range', defaultRange);
        } else {
            qp.set('period1', String(period1));
            qp.set('period2', String(period2));
        }

        const result = await fetchYahooV8Chart(mapped.yahoo, qp, 5500);
        const timestamps: number[] | undefined = result?.timestamp;
        const quote = result?.indicators?.quote?.[0];
        if (Array.isArray(timestamps) && quote) {
            const rawBars: NormalizedCandle[] = [];
            for (let i = 0; i < timestamps.length; i += 1) {
                const t = Number(timestamps[i]);
                const o = Number(quote.open?.[i]);
                const h = Number(quote.high?.[i]);
                const l = Number(quote.low?.[i]);
                const c = Number(quote.close?.[i]);
                const v = Number(quote.volume?.[i] ?? 0);
                if (!Number.isFinite(t) || !Number.isFinite(c) || c <= 0 || t > toSec) continue;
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
 * Fetches live / last-close quotes via `yahoo-finance2` `quote()` (batched!) with v8 fallback.
 * On weekends/closed markets, returns the exact last real closing price & last session % change.
 */
export async function fetchYahooQuotes(
    symbols: string[]
): Promise<Record<string, NormalizedQuote>> {
    const out: Record<string, NormalizedQuote> = {};
    if (symbols.length === 0) return out;
    const nowIso = new Date().toISOString();

    const mappedEntries = symbols.slice(0, 15).map((rawSym) => ({
        original: rawSym.toUpperCase(),
        yahoo: resolveSymbol(rawSym).yahoo
    }));

    // 1. Primary: batched `yahoo-finance2` quote() call (1 single HTTP request for all symbols!)
    try {
        const yf = getYahooFinanceInstance();
        if (yf && typeof yf.quote === 'function') {
            const yahooList = Array.from(new Set(mappedEntries.map((m) => m.yahoo)));
            const res = await Promise.race([
                yf.quote(yahooList),
                new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000))
            ]);
            const rows = Array.isArray(res) ? res : res ? [res] : [];
            for (const row of rows) {
                const sym = String(row?.symbol || '').toUpperCase();
                const price = Number(
                    row?.regularMarketPrice ?? row?.regularMarketPreviousClose ?? 0
                );
                if (!sym || !Number.isFinite(price) || price <= 0) continue;
                const changePct = Number(row?.regularMarketChangePercent ?? 0);
                const matches = mappedEntries.filter((m) => m.yahoo.toUpperCase() === sym);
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
    } catch (err: any) {
        logProviderDiagnostic('YahooFinance2', 'quote_batch', {
            status: 'ERR',
            reason: String(err?.message || 'quote batch error').slice(0, 120)
        });
    }

    // 2. Backup for any symbol still missing via direct v8 chart meta
    const stillMissing = mappedEntries.filter((m) => !out[m.original]).slice(0, 6);
    if (stillMissing.length > 0) {
        await Promise.all(
            stillMissing.map(async (entry) => {
                const qp = new URLSearchParams({ interval: '1d', range: '5d' });
                const result = await fetchYahooV8Chart(entry.yahoo, qp, 3500);
                const meta = result?.meta;
                const closes: number[] = (result?.indicators?.quote?.[0]?.close || [])
                    .map((v: any) => Number(v))
                    .filter((v: number) => Number.isFinite(v) && v > 0);
                const lastClose = closes.length > 0 ? closes[closes.length - 1] : NaN;
                const priorClose = closes.length >= 2 ? closes[closes.length - 2] : NaN;
                const price =
                    Number.isFinite(Number(meta?.regularMarketPrice)) &&
                    Number(meta?.regularMarketPrice) > 0
                        ? Number(meta.regularMarketPrice)
                        : Number.isFinite(lastClose)
                        ? lastClose
                        : Number(meta?.chartPreviousClose || meta?.previousClose);
                if (!Number.isFinite(price) || price <= 0) return;
                const prevClose =
                    Number.isFinite(priorClose) && priorClose > 0 && priorClose !== price
                        ? priorClose
                        : Number(meta?.previousClose || meta?.chartPreviousClose);
                const changePct =
                    Number.isFinite(prevClose) && prevClose > 0
                        ? Number((((price - prevClose) / prevClose) * 100).toFixed(2))
                        : 0;
                out[entry.original] = {
                    symbol: entry.original,
                    name: meta?.shortName || meta?.longName || entry.original,
                    price,
                    changePct,
                    dayHigh:
                        Number.isFinite(Number(meta?.regularMarketDayHigh)) &&
                        Number(meta?.regularMarketDayHigh) > 0
                            ? Number(meta.regularMarketDayHigh)
                            : undefined,
                    dayLow:
                        Number.isFinite(Number(meta?.regularMarketDayLow)) &&
                        Number(meta?.regularMarketDayLow) > 0
                            ? Number(meta.regularMarketDayLow)
                            : undefined,
                    source: 'yahoo',
                    updatedAt: nowIso
                };
            })
        );
    }

    return out;
}
