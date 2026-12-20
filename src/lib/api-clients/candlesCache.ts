// ============================================================================
// TRADYX MULTI-TIER CANDLE CACHE (src/lib/api-clients/candlesCache.ts)
// L1: Warm In-Memory Map + Upstash Redis (via REST if configured)
// L2: Optional Supabase PostgreSQL dedicated table (`market_candles_cache`)
//     STRICTLY isolated — NEVER touches Elio's auth, profiles, trades or RLS.
// Historical 1D/1W/1M/ALL candles are cached for 12h–24h so they are fetched
// once and served instantaneously at zero API cost!
// ============================================================================

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { CandleInterval, CandleSource, NormalizedCandle, isIntradayInterval } from './types';

interface MemoryCandleEntry {
    candles: NormalizedCandle[];
    source: CandleSource;
    isLive: boolean;
    expiresAt: number;
    staleUntil: number;
}

const memoryCandleCache = new Map<string, MemoryCandleEntry>();
let optionalDbClient: SupabaseClient | null | undefined = undefined;
let dbCacheTableDisabled = false;

export function getCandleTtlSeconds(interval: CandleInterval, isHistoricalSlice: boolean): number {
    if (!isIntradayInterval(interval)) {
        // Daily, Weekly, Monthly, ALL history: cache 12 hours (effectively once/session-day)
        return 12 * 3600;
    }
    if (isHistoricalSlice) {
        // Closed past intraday chunks (e.g. lazy-loaded older blocks): immutable -> cache 6 hours
        return 6 * 3600;
    }
    switch (interval) {
        case '1m':
            return 45;
        case '5m':
            return 120;
        case '15m':
            return 240;
        case '30m':
            return 300;
        case '1h':
            return 600;
        case '4h':
            return 900;
        default:
            return 300;
    }
}

function getOptionalSupabaseCacheClient(): SupabaseClient | null {
    if (dbCacheTableDisabled) return null;
    if (optionalDbClient !== undefined) return optionalDbClient;

    const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
    const key = (
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.SUPABASE_ANON_KEY ||
        process.env.VITE_SUPABASE_ANON_KEY ||
        ''
    ).trim();

    if (
        !url ||
        !key ||
        !url.startsWith('https://') ||
        url.includes('dummy-tradyx.supabase.co') ||
        key === 'dummy_anon_key'
    ) {
        optionalDbClient = null;
        return null;
    }

    optionalDbClient = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false }
    });
    return optionalDbClient;
}

function getUpstashConfig(): { url: string; token: string } | null {
    const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
    const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
    if (!url || !token || !url.startsWith('https://')) return null;
    return { url, token };
}

async function upstashCmd<T = unknown>(command: Array<string | number>): Promise<T | null> {
    const cfg = getUpstashConfig();
    if (!cfg) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    try {
        const res = await fetch(cfg.url, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${cfg.token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(command),
            signal: controller.signal
        });
        if (!res.ok) return null;
        const json = (await res.json()) as { result?: T; error?: string };
        return json?.error ? null : (json?.result ?? null);
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export async function getCachedCandles(cacheKey: string): Promise<{
    candles: NormalizedCandle[];
    source: CandleSource;
    isLive: boolean;
    layer: 'memory' | 'upstash_redis' | 'supabase_db';
} | null> {
    const now = Date.now();

    // 1. L1 Warm In-Memory Hit
    const mem = memoryCandleCache.get(cacheKey);
    if (mem && mem.expiresAt > now) {
        return {
            candles: mem.candles,
            source: mem.source,
            isLive: mem.isLive,
            layer: 'memory'
        };
    }

    // 2. L2 Upstash Redis Hit
    const rawRedis = await upstashCmd<string | null>(['GET', cacheKey]);
    if (typeof rawRedis === 'string' && rawRedis.length > 0) {
        try {
            const parsed = JSON.parse(rawRedis) as {
                candles: NormalizedCandle[];
                source: CandleSource;
                isLive: boolean;
            };
            if (Array.isArray(parsed?.candles) && parsed.candles.length > 0) {
                memoryCandleCache.set(cacheKey, {
                    candles: parsed.candles,
                    source: parsed.source,
                    isLive: parsed.isLive,
                    expiresAt: now + 60_000,
                    staleUntil: now + 24 * 3600 * 1000
                });
                return { ...parsed, layer: 'upstash_redis' };
            }
        } catch {
            // ignore corrupted entry
        }
    }

    // 3. Optional L3 Dedicated Supabase `market_candles_cache` Table
    const sb = getOptionalSupabaseCacheClient();
    if (sb) {
        try {
            const { data, error } = await sb
                .from('market_candles_cache')
                .select('candles_json, source, is_live, expires_at')
                .eq('cache_key', cacheKey)
                .maybeSingle();

            if (error) {
                // Table does not exist or RLS disallows anonymous read -> disable cleanly without noise
                if (
                    error.code === '42P01' ||
                    error.code === 'PGRST205' ||
                    error.message?.toLowerCase().includes('does not exist')
                ) {
                    dbCacheTableDisabled = true;
                }
                return null;
            }

            if (
                data &&
                Array.isArray(data.candles_json) &&
                data.candles_json.length > 0 &&
                (!data.expires_at || Date.parse(data.expires_at) > now)
            ) {
                const payload = {
                    candles: data.candles_json as NormalizedCandle[],
                    source: (data.source || 'yahoo') as CandleSource,
                    isLive: Boolean(data.is_live)
                };
                memoryCandleCache.set(cacheKey, {
                    ...payload,
                    expiresAt: now + 120_000,
                    staleUntil: now + 24 * 3600 * 1000
                });
                return { ...payload, layer: 'supabase_db' };
            }
        } catch {
            // Non-blocking fallback
        }
    }

    return null;
}

export function getStaleCachedCandles(cacheKey: string): {
    candles: NormalizedCandle[];
    source: CandleSource;
    isLive: boolean;
} | null {
    const mem = memoryCandleCache.get(cacheKey);
    if (mem && mem.staleUntil > Date.now() && mem.candles.length > 0) {
        return { candles: mem.candles, source: mem.source, isLive: mem.isLive };
    }
    return null;
}

export async function setCachedCandles(
    cacheKey: string,
    payload: {
        symbol: string;
        interval: CandleInterval;
        candles: NormalizedCandle[];
        source: CandleSource;
        isLive: boolean;
    },
    ttlSeconds: number
): Promise<'memory' | 'upstash_redis' | 'supabase_db'> {
    const now = Date.now();

    // Prevent unbounded memory growth on warm instances
    if (memoryCandleCache.size > 300) {
        for (const [k, v] of memoryCandleCache.entries()) {
            if (v.staleUntil <= now) memoryCandleCache.delete(k);
        }
    }

    memoryCandleCache.set(cacheKey, {
        candles: payload.candles,
        source: payload.source,
        isLive: payload.isLive,
        expiresAt: now + ttlSeconds * 1000,
        staleUntil: now + 24 * 3600 * 1000
    });

    let layer: 'memory' | 'upstash_redis' | 'supabase_db' = 'memory';

    // Write-through to Upstash Redis when available (cap serialized payload to ~400KB)
    const serialized = JSON.stringify({
        candles: payload.candles,
        source: payload.source,
        isLive: payload.isLive
    });
    if (serialized.length < 450_000) {
        const ok = await upstashCmd<string>([
            'SET',
            cacheKey,
            serialized,
            'EX',
            Math.max(30, Math.round(ttlSeconds))
        ]);
        if (ok === 'OK') layer = 'upstash_redis';
    }

    // Optional write-through to dedicated Supabase `market_candles_cache` table for EOD/long-lived slices
    const sb = getOptionalSupabaseCacheClient();
    if (sb && ttlSeconds >= 3600 && payload.isLive) {
        try {
            const expiresAtIso = new Date(now + ttlSeconds * 1000).toISOString();
            const { error } = await sb.from('market_candles_cache').upsert(
                {
                    cache_key: cacheKey,
                    symbol: payload.symbol,
                    interval: payload.interval,
                    source: payload.source,
                    is_live: payload.isLive,
                    candles_json: payload.candles,
                    expires_at: expiresAtIso,
                    updated_at: new Date(now).toISOString()
                },
                { onConflict: 'cache_key' }
            );
            if (!error) {
                layer = 'supabase_db';
            } else if (
                error.code === '42P01' ||
                error.code === 'PGRST205' ||
                error.message?.toLowerCase().includes('does not exist')
            ) {
                dbCacheTableDisabled = true;
            }
        } catch {
            // Non-blocking
        }
    }

    return layer;
}
