// ============================================================================
// TRADYX EODHD SERVER-SIDE API CLIENT (src/lib/api-clients/eodhdClient.ts)
// Primary multi-market OHLC & real-time quote provider (Stocks, Indices, FX, Crypto).
// Reads EODHD_API_KEY exclusively from process.env on the server.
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

const EODHD_BASE = 'https://eodhd.com/api';

function getEodhdKey(): string {
    return (process.env.EODHD_API_KEY || '').trim();
}

export function isEodhdConfigured(): boolean {
    const key = getEodhdKey();
    return Boolean(key) && key !== 'your_eodhd_api_key' && key !== 'demo';
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 6500): Promise<T | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: {
                Accept: 'application/json',
                'User-Agent': 'Tradyx-MarketData-Server/2.4'
            }
        });
        if (!res.ok) {
            logProviderDiagnostic('EODHD', url.split('?')[0].replace(EODHD_BASE, ''), {
                status: res.status,
                keyConfigured: isEodhdConfigured(),
                reason: res.status === 401 || res.status === 403 ? 'Invalid/missing EODHD_API_KEY' : res.statusText
            });
            return null;
        }
        return (await res.json()) as T;
    } catch (err: any) {
        logProviderDiagnostic('EODHD', url.split('?')[0].replace(EODHD_BASE, ''), {
            status: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR',
            keyConfigured: isEodhdConfigured()
        });
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function formatYmd(unixSeconds: number): string {
    const d = new Date(unixSeconds * 1000);
    return d.toISOString().slice(0, 10);
}

/**
 * Fetches historical OHLCV candles from EODHD API:
 * - Intraday (`1m`, `5m`, `15m`, `30m`, `1h`, `4h`) via `/api/intraday/{symbol}`
 * - EOD (`1D`, `1W`, `1M`, `ALL`) via `/api/eod/{symbol}` (full listing history!)
 */
export async function fetchEodhdCandles(params: {
    symbol: string;
    interval: CandleInterval;
    from?: number;
    to?: number;
    limit?: number;
}): Promise<NormalizedCandle[] | null> {
    const apiKey = getEodhdKey();
    if (!apiKey || apiKey === 'your_eodhd_api_key') return null;

    const mapped = resolveSymbol(params.symbol);
    const nowSec = Math.floor(Date.now() / 1000);
    const toSec = params.to && params.to > 0 ? Math.min(params.to, nowSec) : nowSec;
    const limit = Math.max(10, Math.min(params.limit || 500, 10000));

    if (isIntradayInterval(params.interval)) {
        // EODHD intraday supports 1m, 5m, 1h natively. Resample 15m/30m from 5m, and 4h from 1h.
        const eodInterval: '1m' | '5m' | '1h' =
            params.interval === '1m'
                ? '1m'
                : params.interval === '5m' || params.interval === '15m' || params.interval === '30m'
                ? '5m'
                : '1h';

        const requestedSpanSec = INTERVAL_SECONDS[params.interval] * Math.max(limit * 1.4, 300);
        // EODHD caps intraday window per request (e.g. ~120d for 1m, ~600d for 5m/1h)
        const maxWindowSec =
            eodInterval === '1m'
                ? 90 * 86400
                : eodInterval === '5m'
                ? 365 * 86400
                : 720 * 86400;

        const defaultFrom = Math.max(0, toSec - Math.min(requestedSpanSec, maxWindowSec));
        const fromSec = params.from && params.from > 0 ? params.from : defaultFrom;

        const url = `${EODHD_BASE}/intraday/${encodeURIComponent(mapped.eodhd)}?interval=${eodInterval}&from=${Math.floor(fromSec)}&to=${Math.floor(toSec)}&api_token=${encodeURIComponent(apiKey)}&fmt=json`;

        const raw = await fetchJsonWithTimeout<
            Array<{
                timestamp?: number;
                datetime?: string;
                open?: number | null;
                high?: number | null;
                low?: number | null;
                close?: number | null;
                volume?: number | null;
            }>
        >(url, 7000);

        if (!Array.isArray(raw) || raw.length === 0) return null;

        let bars: NormalizedCandle[] = raw
            .map((row) => {
                const time =
                    typeof row.timestamp === 'number' && Number.isFinite(row.timestamp)
                        ? Math.floor(row.timestamp)
                        : row.datetime
                        ? Math.floor(new Date(row.datetime + 'Z').getTime() / 1000)
                        : 0;
                return {
                    time,
                    open: Number(row.open ?? row.close ?? 0),
                    high: Number(row.high ?? row.close ?? 0),
                    low: Number(row.low ?? row.close ?? 0),
                    close: Number(row.close ?? 0),
                    volume: Number(row.volume ?? 0)
                };
            })
            .filter((b) => b.time > 0 && b.close > 0 && b.time <= toSec);

        if (params.interval === '15m') {
            bars = resampleCandles(bars, 900);
        } else if (params.interval === '30m') {
            bars = resampleCandles(bars, 1800);
        } else if (params.interval === '4h') {
            bars = resampleCandles(bars, 14400);
        } else {
            bars = sanitizeAndSortCandles(bars);
        }

        if (bars.length === 0) return null;
        return bars.length > limit ? bars.slice(bars.length - limit) : bars;
    }

    // EOD full history: 1D -> period=d, 1W/ALL -> period=w (or d for 1D), 1M -> period=m
    const period: 'd' | 'w' | 'm' =
        params.interval === '1M'
            ? 'm'
            : params.interval === '1W' || params.interval === 'ALL'
            ? 'w'
            : 'd';

    const fromYmd = params.from && params.from > 0 ? formatYmd(params.from) : '1970-01-01';
    const toYmd = formatYmd(toSec);

    const url = `${EODHD_BASE}/eod/${encodeURIComponent(mapped.eodhd)}?period=${period}&from=${fromYmd}&to=${toYmd}&api_token=${encodeURIComponent(apiKey)}&fmt=json`;

    const raw = await fetchJsonWithTimeout<
        Array<{
            date?: string;
            open?: number;
            high?: number;
            low?: number;
            close?: number;
            adjusted_close?: number;
            volume?: number;
        }>
    >(url, 7500);

    if (!Array.isArray(raw) || raw.length === 0) return null;

    const bars = sanitizeAndSortCandles(
        raw.map((row) => {
            const time = row.date
                ? Math.floor(new Date(`${row.date}T00:00:00Z`).getTime() / 1000)
                : 0;
            const close = Number(row.close ?? row.adjusted_close ?? 0);
            return {
                time,
                open: Number(row.open ?? close),
                high: Number(row.high ?? close),
                low: Number(row.low ?? close),
                close,
                volume: Number(row.volume ?? 0)
            };
        })
    ).filter((b) => b.time <= toSec);

    if (bars.length === 0) return null;
    if (params.interval === 'ALL') return bars;
    return bars.length > limit ? bars.slice(bars.length - limit) : bars;
}

/**
 * Fetches live real-time quotes from EODHD for up to 15 symbols in one batched call.
 */
export async function fetchEodhdRealTimeQuotes(
    symbols: string[]
): Promise<Record<string, NormalizedQuote>> {
    const out: Record<string, NormalizedQuote> = {};
    const apiKey = getEodhdKey();
    if (!apiKey || apiKey === 'your_eodhd_api_key' || symbols.length === 0) return out;

    const mappedList = symbols.slice(0, 15).map((s) => ({
        original: s.toUpperCase(),
        mapped: resolveSymbol(s)
    }));

    const first = mappedList[0];
    const extras = mappedList.slice(1).map((m) => m.mapped.eodhd);
    const sParam = extras.length > 0 ? `&s=${encodeURIComponent(extras.join(','))}` : '';
    const url = `${EODHD_BASE}/real-time/${encodeURIComponent(first.mapped.eodhd)}?api_token=${encodeURIComponent(apiKey)}&fmt=json${sParam}`;

    const payload = await fetchJsonWithTimeout<any>(url, 4500);
    if (!payload) return out;

    const rows = Array.isArray(payload) ? payload : [payload];
    const nowIso = new Date().toISOString();

    for (const row of rows) {
        const code = String(row?.code || '').toUpperCase();
        const price = Number(row?.close ?? row?.previousClose);
        const changePct = Number(row?.change_p ?? 0);
        if (!code || !Number.isFinite(price) || price <= 0) continue;

        const match = mappedList.find((m) => m.mapped.eodhd.toUpperCase() === code);
        const key = match ? match.original : code;
        out[key] = {
            symbol: key,
            price,
            changePct: Number.isFinite(changePct) ? Number(changePct.toFixed(2)) : 0,
            dayHigh: Number.isFinite(Number(row?.high)) ? Number(row.high) : undefined,
            dayLow: Number.isFinite(Number(row?.low)) ? Number(row.low) : undefined,
            volume: Number.isFinite(Number(row?.volume)) ? Number(row.volume) : undefined,
            source: 'eodhd',
            updatedAt: nowIso
        };
    }

    return out;
}
