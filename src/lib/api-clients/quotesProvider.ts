// ============================================================================
// TRADYX ORDERED MULTI-ASSET QUOTES WATERFALL & PER-TICKER SWR CACHE
// (src/lib/api-clients/quotesProvider.ts)
// Prevents rate-limit cascades on Vercel:
//   1. EODHD (ONLY if EODHD_API_KEY is configured — single batched call)
//   2. Finnhub (if FINNHUB_API_KEY is configured — 60 req/min, capped)
//   3. Twelve Data (if TWELVEDATA_API_KEY is configured — single batch with
//      12s cooldown guard to stay well below the 8 req/min free-tier cap!)
//   4. Yahoo Finance (free automatic fallback, returns exact last closing price
//      & last-session changePct even on weekends when exchanges are closed!)
//   5. Persistent per-ticker in-memory SWR cache (45s open / 20m closed) so
//      401/403/429/timeout NEVER causes a red error on rows with prior data.
// ============================================================================

import { NormalizedQuote } from './types';
import { fetchEodhdRealTimeQuotes, isEodhdConfigured } from './eodhdClient';
import { fetchYahooQuotes } from './yahooClient';
import { fetchStooqCandles } from './stooqClient';
import { resolveSymbol } from './symbolMapper';
import { isMarketOpenNow, logProviderDiagnostic } from './marketHours';

export interface EnrichedMarketQuote extends NormalizedQuote {
    fromCache?: boolean;
    marketClosed?: boolean;
}

interface TickerCacheEntry {
    quote: NormalizedQuote;
    freshUntil: number;
    staleUntil: number;
}

// Persistent per-ticker warm-instance SWR store (retains last valid real close for 48h)
const perTickerSwrCache = new Map<string, TickerCacheEntry>();
const STALE_MAX_MS = 48 * 3600 * 1000;

// Twelve Data rate-limit guard: free plan allows 8 req/min -> enforce min 10s between calls
let lastTwelveDataCallAt = 0;
const TWELVEDATA_COOLDOWN_MS = 10_000;

function isConfiguredKey(raw?: string, placeholder?: string): boolean {
    const k = (raw || '').trim();
    return Boolean(k) && k !== placeholder && !k.startsWith('your_');
}

async function fetchFinnhubOrdered(
    symbols: string[],
    apiKey: string
): Promise<Record<string, NormalizedQuote>> {
    const out: Record<string, NormalizedQuote> = {};
    if (!apiKey || symbols.length === 0) return out;
    const nowIso = new Date().toISOString();

    // Finnhub free tier covers US equities & some forex cleanly; cap to 6/invocation
    const candidates = symbols
        .filter((s) => !s.includes('/') && !s.startsWith('^') && !s.includes('.'))
        .slice(0, 6);

    await Promise.all(
        candidates.map(async (sym) => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 3000);
            try {
                const res = await fetch(
                    `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym)}&token=${encodeURIComponent(apiKey)}`,
                    { signal: controller.signal, headers: { Accept: 'application/json' } }
                );
                if (!res.ok) {
                    logProviderDiagnostic('Finnhub', sym, {
                        status: res.status,
                        keyConfigured: true,
                        reason: res.status === 429 ? 'Rate limit' : res.statusText
                    });
                    return;
                }
                const raw = (await res.json()) as {
                    c?: number;
                    pc?: number;
                    dp?: number;
                    h?: number;
                    l?: number;
                };
                // On weekends/closed markets, Finnhub returns last close in `c` or `pc`
                const price =
                    typeof raw?.c === 'number' && raw.c > 0
                        ? raw.c
                        : typeof raw?.pc === 'number' && raw.pc > 0
                        ? raw.pc
                        : 0;
                if (price > 0) {
                    out[sym.toUpperCase()] = {
                        symbol: sym.toUpperCase(),
                        price,
                        changePct:
                            typeof raw?.dp === 'number' && Number.isFinite(raw.dp)
                                ? Number(raw.dp.toFixed(2))
                                : 0,
                        dayHigh: typeof raw?.h === 'number' && raw.h > 0 ? raw.h : undefined,
                        dayLow: typeof raw?.l === 'number' && raw.l > 0 ? raw.l : undefined,
                        source: 'finnhub',
                        updatedAt: nowIso
                    };
                }
            } catch (err: any) {
                logProviderDiagnostic('Finnhub', sym, {
                    status: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR',
                    keyConfigured: true
                });
            } finally {
                clearTimeout(timer);
            }
        })
    );

    return out;
}

async function fetchTwelveDataBatched(
    symbols: string[],
    apiKey: string
): Promise<Record<string, NormalizedQuote>> {
    const out: Record<string, NormalizedQuote> = {};
    if (!apiKey || symbols.length === 0) return out;

    // Rate-limit guard: never exceed 8 req/min on Twelve Data free plan
    const now = Date.now();
    if (now - lastTwelveDataCallAt < TWELVEDATA_COOLDOWN_MS) {
        return out;
    }
    lastTwelveDataCallAt = now;

    // Single batched request (up to 6 symbols to stay conservative on credit consumption)
    const batch = symbols.slice(0, 6);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);
    try {
        const url = `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(
            batch.join(',')
        )}&apikey=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, {
            signal: controller.signal,
            headers: { Accept: 'application/json' }
        });
        if (!res.ok) {
            logProviderDiagnostic('TwelveData', batch.join(','), {
                status: res.status,
                keyConfigured: true,
                reason: res.status === 429 ? '8 req/min free limit hit' : res.statusText
            });
            return out;
        }
        const payload = (await res.json()) as Record<string, any>;
        if (payload?.status === 'error' || payload?.code === 429) {
            logProviderDiagnostic('TwelveData', batch.join(','), {
                status: payload?.code || 429,
                keyConfigured: true,
                reason: String(payload?.message || 'API error')
            });
            return out;
        }

        const nowIso = new Date().toISOString();
        const entries =
            payload?.symbol && (payload?.close || payload?.previous_close)
                ? [[String(payload.symbol), payload]]
                : Object.entries(payload || {});

        for (const [sym, raw] of entries) {
            // Use close or previous_close so closed/weekend markets still have last close price
            const price = Number(raw?.close ?? raw?.previous_close ?? raw?.price);
            const changePct = Number(raw?.percent_change ?? 0);
            if (Number.isFinite(price) && price > 0) {
                out[sym.toUpperCase()] = {
                    symbol: sym.toUpperCase(),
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
        logProviderDiagnostic('TwelveData', batch.join(','), {
            status: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR',
            keyConfigured: true
        });
    } finally {
        clearTimeout(timer);
    }

    return out;
}

/**
 * Fetches ordered multi-asset quotes with per-ticker adaptive SWR cache:
 * - Open markets: fresh TTL 45s
 * - Closed markets (weekend / off-hours): fresh TTL 20 minutes
 * - Any failed/rate-limited symbol falls back seamlessly to its last known real quote!
 */
export async function fetchOrderedMultiAssetQuotes(symbols: string[]): Promise<{
    quotes: Record<string, EnrichedMarketQuote>;
    providersUsed: string[];
}> {
    const now = Date.now();
    const uniqueSymbols = Array.from(
        new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))
    );

    const quotes: Record<string, EnrichedMarketQuote> = {};
    const providersUsed = new Set<string>();
    const needFetch: string[] = [];

    // 1. Check per-ticker fresh cache first (avoids redundant upstream calls!)
    for (const sym of uniqueSymbols) {
        const mapped = resolveSymbol(sym);
        const session = isMarketOpenNow(mapped.assetClass);
        const entry = perTickerSwrCache.get(sym);
        if (entry && entry.freshUntil > now) {
            quotes[sym] = {
                ...entry.quote,
                fromCache: true,
                marketClosed: !session.isOpen
            };
        } else {
            needFetch.push(sym);
        }
    }

    const recordFreshQuotes = (batch: Record<string, NormalizedQuote>, providerTag: string) => {
        const keys = Object.keys(batch);
        if (keys.length === 0) return;
        providersUsed.add(providerTag);
        for (const [sym, q] of Object.entries(batch)) {
            const up = sym.toUpperCase();
            const mapped = resolveSymbol(up);
            const session = isMarketOpenNow(mapped.assetClass);
            const ttlMs = session.recommendedCacheTtlSec * 1000;
            perTickerSwrCache.set(up, {
                quote: q,
                freshUntil: now + ttlMs,
                staleUntil: now + STALE_MAX_MS
            });
            quotes[up] = {
                ...q,
                fromCache: false,
                marketClosed: !session.isOpen
            };
        }
    };

    if (needFetch.length > 0) {
        // 2. Step A: EODHD (ONLY if EODHD_API_KEY is configured)
        if (isEodhdConfigured()) {
            const eodBatch = await fetchEodhdRealTimeQuotes(needFetch);
            recordFreshQuotes(eodBatch, 'eodhd');
        }

        // 3. Step B: Finnhub (ONLY if FINNHUB_API_KEY is configured, 60 req/min)
        const missingAfterEod = needFetch.filter((s) => !quotes[s]);
        const finnhubKey = (process.env.FINNHUB_API_KEY || '').trim();
        if (missingAfterEod.length > 0 && isConfiguredKey(finnhubKey, 'your_finnhub_api_key')) {
            const fhBatch = await fetchFinnhubOrdered(missingAfterEod, finnhubKey);
            recordFreshQuotes(fhBatch, 'finnhub');
        }

        // 4. Step C: Yahoo Finance free fallback (ordered small chunks of 6, handles weekend last-close cleanly!)
        const missingAfterFh = needFetch.filter((s) => !quotes[s]);
        if (missingAfterFh.length > 0) {
            for (let i = 0; i < missingAfterFh.length; i += 6) {
                const slice = missingAfterFh.slice(i, i + 6);
                const yhBatch = await fetchYahooQuotes(slice);
                recordFreshQuotes(yhBatch, 'yahoo');
            }
        }

        // 5. Step D: Twelve Data (ONLY for anything still missing, batched + 10s cooldown guard)
        const missingAfterYh = needFetch.filter((s) => !quotes[s]);
        const twelveKey = (process.env.TWELVEDATA_API_KEY || '').trim();
        if (missingAfterYh.length > 0 && isConfiguredKey(twelveKey, 'your_twelvedata_api_key')) {
            const tdBatch = await fetchTwelveDataBatched(missingAfterYh, twelveKey);
            recordFreshQuotes(tdBatch, 'twelvedata');
        }

        // 6. Step E: Stooq real last-close CSV fallback (zero API key, never blocked on Vercel)
        const missingAfterTd = needFetch.filter((s) => !quotes[s]).slice(0, 6);
        if (missingAfterTd.length > 0) {
            const stooqBatch: Record<string, NormalizedQuote> = {};
            const nowIso = new Date().toISOString();
            await Promise.all(
                missingAfterTd.map(async (sym) => {
                    const bars = await fetchStooqCandles({ symbol: sym, interval: '1D', limit: 5 });
                    if (!bars || bars.length === 0) return;
                    const last = bars[bars.length - 1];
                    const prev = bars.length >= 2 ? bars[bars.length - 2] : last;
                    const pct =
                        prev.close > 0
                            ? Number((((last.close - prev.close) / prev.close) * 100).toFixed(2))
                            : 0;
                    stooqBatch[sym.toUpperCase()] = {
                        symbol: sym.toUpperCase(),
                        price: last.close,
                        changePct: pct,
                        dayHigh: last.high,
                        dayLow: last.low,
                        volume: last.volume,
                        source: 'yahoo',
                        updatedAt: nowIso
                    };
                })
            );
            recordFreshQuotes(stooqBatch, 'stooq_eod');
        }
    }

    // 6. Per-ticker SWR stale fallback for any symbol where all live providers failed/429/timeout
    for (const sym of uniqueSymbols) {
        if (!quotes[sym]) {
            const stale = perTickerSwrCache.get(sym);
            if (stale && stale.staleUntil > now) {
                const mapped = resolveSymbol(sym);
                const session = isMarketOpenNow(mapped.assetClass);
                quotes[sym] = {
                    ...stale.quote,
                    fromCache: true,
                    marketClosed: !session.isOpen
                };
            }
        }
    }

    return {
        quotes,
        providersUsed: Array.from(providersUsed)
    };
}
