// ============================================================================
// TRADYX TWELVE DATA SERVER-SIDE CLIENT (src/lib/api-clients/twelveDataClient.ts)
// Reads TWELVEDATA_API_KEY exclusively from process.env on the server.
// Enforces an internal rate-limit guard (min 8.5s spacing) so we NEVER breach
// the 8 req/min free-tier quota on Vercel!
// ============================================================================

import { CandleInterval, NormalizedCandle, NormalizedQuote, sanitizeAndSortCandles } from './types';
import { resolveSymbol } from './symbolMapper';

const TWELVEDATA_BASE = 'https://api.twelvedata.com';

// Strict rate-limit spacing for free tier (8 requests / minute)
let lastRequestAt = 0;
const MIN_REQUEST_GAP_MS = 8500;

function getTwelveDataKey(): string {
    return (process.env.TWELVEDATA_API_KEY || '').trim();
}

export function isTwelveDataConfigured(): boolean {
    const key = getTwelveDataKey();
    return Boolean(key) && key !== 'your_twelvedata_api_key' && !key.startsWith('your_');
}

function mapIntervalToTwelveData(interval: CandleInterval): string {
    switch (interval) {
        case '1m':
            return '1min';
        case '5m':
            return '5min';
        case '15m':
            return '15min';
        case '30m':
            return '30min';
        case '1h':
            return '1h';
        case '4h':
            return '4h';
        case '1D':
            return '1day';
        case '1W':
            return '1week';
        case '1M':
            return '1month';
        case 'ALL':
            return '1week';
    }
}

/**
 * Simbolo Twelve Data, o null se il piano base non copre lo strumento. Indici, bond e borse estere
 * vanno esclusi: "DAX" li e un ETF USA, e ogni richiesta a vuoto consuma la quota di 8/minuto.
 */
function toTwelveDataSymbol(rawSymbol: string): string | null {
    const mapped = resolveSymbol(rawSymbol);
    switch (mapped.assetClass) {
        case 'FOREX':
            return mapped.canonical;
        case 'COMMODITY':
            if (mapped.yahoo === 'GC=F') return 'XAU/USD';
            if (mapped.yahoo === 'SI=F') return 'XAG/USD';
            return null;
        case 'STOCK':
            return mapped.yahoo === mapped.canonical && !mapped.canonical.includes('.')
                ? mapped.canonical
                : null;
        default:
            return null;
    }
}

/**
 * Fetches real historical OHLCV bars from Twelve Data `/time_series`.
 */
export async function fetchTwelveDataCandles(params: {
    symbol: string;
    interval: CandleInterval;
    from?: number;
    to?: number;
    limit?: number;
}): Promise<NormalizedCandle[] | null> {
    if (!isTwelveDataConfigured()) return null;
    const tdSymbol = toTwelveDataSymbol(params.symbol);
    if (!tdSymbol) return null;

    const now = Date.now();
    if (now - lastRequestAt < MIN_REQUEST_GAP_MS) {
        return null; // Yield cleanly to next provider (Yahoo) rather than triggering HTTP 429
    }
    lastRequestAt = now;

    const apiKey = getTwelveDataKey();
    const tdInterval = mapIntervalToTwelveData(params.interval);
    const outputsize = Math.max(10, Math.min(params.limit || 500, 5000));

    const qs = new URLSearchParams({
        symbol: tdSymbol,
        interval: tdInterval,
        outputsize: String(outputsize),
        timezone: 'UTC',
        apikey: apiKey
    });
    if (params.from && params.from > 0) {
        qs.set('start_date', new Date(params.from * 1000).toISOString().slice(0, 19).replace('T', ' '));
    }
    if (params.to && params.to > 0) {
        qs.set('end_date', new Date(params.to * 1000).toISOString().slice(0, 19).replace('T', ' '));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
        const res = await fetch(`${TWELVEDATA_BASE}/time_series?${qs.toString()}`, {
            signal: controller.signal,
            headers: { Accept: 'application/json' }
        });
        if (!res.ok) return null;
        const json = (await res.json()) as {
            status?: string;
            values?: Array<{
                datetime?: string;
                open?: string;
                high?: string;
                low?: string;
                close?: string;
                volume?: string;
            }>;
        };
        if (json?.status === 'error' || !Array.isArray(json?.values) || json.values.length === 0) {
            return null;
        }

        const bars = sanitizeAndSortCandles(
            json.values.map((v) => {
                const iso = v.datetime
                    ? v.datetime.includes(' ')
                        ? `${v.datetime.replace(' ', 'T')}Z`
                        : `${v.datetime}T00:00:00Z`
                    : '';
                return {
                    time: iso ? Math.floor(Date.parse(iso) / 1000) : 0,
                    open: Number(v.open ?? v.close ?? 0),
                    high: Number(v.high ?? v.close ?? 0),
                    low: Number(v.low ?? v.close ?? 0),
                    close: Number(v.close ?? 0),
                    volume: Number(v.volume ?? 0)
                };
            })
        );
        return bars.length > 0 ? bars : null;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Fetches batched quotes from Twelve Data `/quote` (respects 8 req/min spacing).
 */
export async function fetchTwelveDataQuotes(
    symbols: string[]
): Promise<Record<string, NormalizedQuote>> {
    const out: Record<string, NormalizedQuote> = {};
    if (!isTwelveDataConfigured() || symbols.length === 0) return out;

    const mappedBatch = symbols
        .map((orig) => ({ orig: orig.toUpperCase(), td: toTwelveDataSymbol(orig) }))
        .filter((entry): entry is { orig: string; td: string } => entry.td !== null)
        .slice(0, 8);
    if (mappedBatch.length === 0) return out;

    const now = Date.now();
    if (now - lastRequestAt < MIN_REQUEST_GAP_MS) return out;
    lastRequestAt = now;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4200);
    try {
        const url = `${TWELVEDATA_BASE}/quote?symbol=${encodeURIComponent(
            mappedBatch.map((b) => b.td).join(',')
        )}&apikey=${encodeURIComponent(getTwelveDataKey())}`;
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) {
            console.warn(`[Tradyx Markets] provider=twelvedata symbol=${mappedBatch.map((b) => b.orig).join(',')} status=${res.status}`);
            return out;
        }
        const payload = (await res.json()) as Record<string, any>;
        if (payload?.status === 'error') {
            console.warn(`[Tradyx Markets] provider=twelvedata symbol=batch status=${payload?.code || 'ERR'} msg=${payload?.message || ''}`);
            return out;
        }

        const nowIso = new Date().toISOString();
        const entries =
            payload?.symbol && (payload?.close || payload?.previous_close)
                ? [[String(payload.symbol), payload]]
                : Object.entries(payload || {});

        for (const [tdSym, raw] of entries) {
            if (raw?.status === 'error') {
                console.warn(`[Tradyx Markets] provider=twelvedata symbol=${tdSym} status=${raw?.code || 400}`);
                continue;
            }
            const price = Number(raw?.close ?? raw?.previous_close ?? raw?.price);
            const changePct = Number(raw?.percent_change ?? 0);
            if (Number.isFinite(price) && price > 0) {
                const upTd = tdSym.toUpperCase();
                const origMatch = mappedBatch.find((b) => b.td.toUpperCase() === upTd);
                const key = origMatch ? origMatch.orig : upTd;
                out[key] = {
                    symbol: key,
                    price,
                    changePct: Number.isFinite(changePct) ? Number(changePct.toFixed(2)) : 0,
                    dayHigh: Number.isFinite(Number(raw?.high)) ? Number(raw.high) : undefined,
                    dayLow: Number.isFinite(Number(raw?.low)) ? Number(raw.low) : undefined,
                    source: 'twelvedata',
                    updatedAt: nowIso
                };
            }
        }
    } catch (err: any) {
        console.warn(`[Tradyx Markets] provider=twelvedata symbol=batch status=${err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR'}`);
    } finally {
        clearTimeout(timer);
    }

    return out;
}
