// ============================================================================
// TRADYX DISTRIBUTED CACHE (UPSTASH REDIS) & RATE LIMITER
// (api/_lib/cacheAndRateLimit.ts)
// - L1 warm-instance memory  ->  L2 Upstash Redis
// - Anti-stampede single-flight: 1000 users opening "Italia" = 1 upstream call
//   (in-process promise dedup + Redis SET NX lock across instances)
// - Stale-if-error: last good value kept in `stale:` keys and served when
//   every provider fails / circuit breakers are open
// - Fixed-window rate limiter + AI per-minute and per-plan daily quotas
// ============================================================================

import { ApiRequest, ApiResponse, getClientIp, sendError } from './http';
import type { UserPlan } from './authGuard';
import { logAudit } from './audit';

export const CACHE_TTL = {
    MARKETS_SECONDS: 10, // live quotes
    NEWS_SECONDS: 900, // news + Gemini analysis (15 min)
    AI_SECONDS: 900,
    MACRO_SECONDS: 43200 // World Bank / FRED (12 h)
} as const;

function envInt(name: string, fallback: number): number {
    const n = Number.parseInt(process.env[name] || '', 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Generic anti-abuse limit for non-AI public endpoints. */
export const AI_RATE_LIMIT = {
    MAX_REQUESTS: 30,
    WINDOW_SECONDS: 60
} as const;

/** AI (Gemini) cost protection. Override via env without redeploying code. */
export const AI_QUOTA = {
    PER_MINUTE: envInt('AI_RATE_LIMIT_PER_MINUTE', 15),
    DAILY_FREE: envInt('AI_DAILY_LIMIT_FREE', 30),
    DAILY_PRO: envInt('AI_DAILY_LIMIT_PRO', 500)
};

interface MemoryEntry<T = unknown> {
    value: T;
    expiresAt: number;
}

interface RateLimitBucket {
    count: number;
    resetAt: number;
}

const memoryCache = new Map<string, MemoryEntry>();
const memoryRateLimits = new Map<string, RateLimitBucket>();
const inflight = new Map<string, Promise<unknown>>();

function getUpstashConfig(): { url: string; token: string } | null {
    const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
    const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
    if (!url || !token || !url.startsWith('https://')) return null;
    return { url, token };
}

export function isRedisConfigured(): boolean {
    return getUpstashConfig() !== null;
}

/** Executes one Upstash REST command. Returns null on any failure (fail-soft). */
export async function redisCommand<T = unknown>(command: Array<string | number>): Promise<T | null> {
    const cfg = getUpstashConfig();
    if (!cfg) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
        const res = await fetch(cfg.url, {
            method: 'POST',
            headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(command),
            signal: controller.signal
        });
        if (!res.ok) return null;
        const payload = (await res.json()) as { result?: T; error?: string };
        if (payload?.error) return null;
        return payload.result ?? null;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function pruneMemoryIfLarge(): void {
    const now = Date.now();
    if (memoryCache.size > 500) {
        for (const [k, entry] of memoryCache.entries()) if (entry.expiresAt <= now) memoryCache.delete(k);
        if (memoryCache.size > 1000) memoryCache.clear();
    }
    if (memoryRateLimits.size > 5000) {
        for (const [k, b] of memoryRateLimits.entries()) if (b.resetAt <= now) memoryRateLimits.delete(k);
    }
}

export type CacheLayer = 'upstash_redis' | 'memory' | 'origin';

export async function cacheGet<T>(key: string): Promise<{ data: T; layer: CacheLayer } | null> {
    const now = Date.now();
    const memHit = memoryCache.get(key);
    if (memHit && memHit.expiresAt > now) return { data: memHit.value as T, layer: 'memory' };

    const raw = await redisCommand<string | null>(['GET', key]);
    if (typeof raw === 'string' && raw.length > 0) {
        try {
            const parsed = JSON.parse(raw) as T;
            const ttlMs = await redisCommand<number>(['PTTL', key]);
            const l1Ms = typeof ttlMs === 'number' && ttlMs > 0 ? Math.min(ttlMs, 10_000) : 2_000;
            memoryCache.set(key, { value: parsed, expiresAt: now + l1Ms });
            return { data: parsed, layer: 'upstash_redis' };
        } catch {
            return null;
        }
    }
    return null;
}

export async function cacheSet<T>(key: string, value: T, ttlSeconds: number): Promise<CacheLayer> {
    pruneMemoryIfLarge();
    const ttl = Math.max(1, Math.round(ttlSeconds));
    memoryCache.set(key, { value, expiresAt: Date.now() + ttl * 1000 });
    const ok = await redisCommand<string>(['SET', key, JSON.stringify(value), 'EX', ttl]);
    return ok === 'OK' ? 'upstash_redis' : 'memory';
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface WithCacheOptions<T> {
    /** Return false when the fresh result is empty/degraded (e.g. all providers failed). */
    isUsable?: (data: T) => boolean;
    /** How long the last good value stays available for stale-if-error (default 24h). */
    staleTtlSeconds?: number;
}

export interface WithCacheResult<T> {
    data: T;
    hit: boolean;
    stale: boolean;
    layer: CacheLayer;
}

/**
 * Read-through cache with single-flight + stale-if-error.
 * 1. fresh cache hit -> return
 * 2. acquire lock (memory promise + Redis NX). Losers wait briefly for the winner's value.
 * 3. winner fetches; on failure/unusable data -> serve last good (stale) value.
 */
export async function withCache<T>(
    key: string,
    ttlSeconds: number,
    fetcher: () => Promise<T>,
    options: WithCacheOptions<T> = {}
): Promise<WithCacheResult<T>> {
    const existing = await cacheGet<T>(key);
    if (existing) return { data: existing.data, hit: true, stale: false, layer: existing.layer };

    // In-process dedup (same warm instance)
    const running = inflight.get(key) as Promise<WithCacheResult<T>> | undefined;
    if (running) {
        const r = await running;
        return { ...r, hit: true };
    }

    const task = (async (): Promise<WithCacheResult<T>> => {
        const staleKey = `stale:${key}`;
        const lockKey = `lock:${key}`;
        const lockTtl = Math.min(8, Math.max(3, Math.round(ttlSeconds)));
        const gotLock = isRedisConfigured()
            ? (await redisCommand<string>(['SET', lockKey, '1', 'NX', 'EX', lockTtl])) === 'OK'
            : true;

        if (!gotLock) {
            // Another instance is fetching: poll for its result (max ~1.8s).
            for (const wait of [150, 250, 400, 400, 600]) {
                await sleep(wait);
                const v = await cacheGet<T>(key);
                if (v) return { data: v.data, hit: true, stale: false, layer: v.layer };
            }
            const stale = await cacheGet<T>(staleKey);
            if (stale) return { data: stale.data, hit: true, stale: true, layer: stale.layer };
            // fall through: fetch ourselves rather than fail
        }

        try {
            const fresh = await fetcher();
            const usable = options.isUsable ? options.isUsable(fresh) : true;
            if (usable) {
                const layer = await cacheSet(key, fresh, ttlSeconds);
                const staleTtl = options.staleTtlSeconds ?? Math.min(7 * 86400, Math.max(86400, ttlSeconds * 24));
                void cacheSet(staleKey, fresh, staleTtl);
                return { data: fresh, hit: false, stale: false, layer };
            }
            const stale = await cacheGet<T>(staleKey);
            if (stale) return { data: stale.data, hit: true, stale: true, layer: stale.layer };
            // Nothing better: cache degraded result very briefly to protect providers.
            await cacheSet(key, fresh, Math.min(ttlSeconds, 5));
            return { data: fresh, hit: false, stale: false, layer: 'origin' };
        } catch (err) {
            const stale = await cacheGet<T>(staleKey);
            if (stale) return { data: stale.data, hit: true, stale: true, layer: stale.layer };
            throw err;
        } finally {
            if (gotLock && isRedisConfigured()) void redisCommand(['DEL', lockKey]);
        }
    })();

    inflight.set(key, task);
    try {
        return await task;
    } finally {
        inflight.delete(key);
    }
}

// ============================================================================
// RATE LIMITING
// ============================================================================
export interface RateLimitResult {
    allowed: boolean;
    limit: number;
    remaining: number;
    retryAfterSeconds: number;
    backend: 'upstash_redis' | 'memory';
}

/** Fixed-window counter (Redis INCR + EXPIRE, memory fallback). Daily windows align to UTC midnight. */
export async function checkRateLimit(
    scope: string,
    identifier: string,
    maxRequests: number = AI_RATE_LIMIT.MAX_REQUESTS,
    windowSeconds: number = AI_RATE_LIMIT.WINDOW_SECONDS
): Promise<RateLimitResult> {
    const nowMs = Date.now();
    const windowBucket = Math.floor(nowMs / (windowSeconds * 1000));
    const redisKey = `tradyx:rl:${scope}:${identifier}:${windowBucket}`;
    const retryAfterSeconds = Math.max(1, Math.ceil(((windowBucket + 1) * windowSeconds * 1000 - nowMs) / 1000));

    if (isRedisConfigured()) {
        const count = await redisCommand<number>(['INCR', redisKey]);
        if (typeof count === 'number') {
            if (count === 1) await redisCommand(['EXPIRE', redisKey, windowSeconds + 5]);
            return {
                allowed: count <= maxRequests,
                limit: maxRequests,
                remaining: Math.max(0, maxRequests - count),
                retryAfterSeconds: count <= maxRequests ? 0 : retryAfterSeconds,
                backend: 'upstash_redis'
            };
        }
    }

    pruneMemoryIfLarge();
    const bucket = memoryRateLimits.get(redisKey) ?? { count: 0, resetAt: (windowBucket + 1) * windowSeconds * 1000 };
    bucket.count += 1;
    memoryRateLimits.set(redisKey, bucket);
    return {
        allowed: bucket.count <= maxRequests,
        limit: maxRequests,
        remaining: Math.max(0, maxRequests - bucket.count),
        retryAfterSeconds: bucket.count <= maxRequests ? 0 : retryAfterSeconds,
        backend: 'memory'
    };
}

function identifierFor(req: ApiRequest, userId?: string | null): string {
    return userId ? `uid:${userId}` : `ip:${getClientIp(req)}`;
}

/** Sends HTTP 429 + Retry-After and returns false when the limit is exceeded. */
export async function applyRateLimitOrReject(
    req: ApiRequest,
    res: ApiResponse,
    scope: string,
    userId?: string | null,
    maxRequests: number = AI_RATE_LIMIT.MAX_REQUESTS,
    windowSeconds: number = AI_RATE_LIMIT.WINDOW_SECONDS
): Promise<boolean> {
    const result = await checkRateLimit(scope, identifierFor(req, userId), maxRequests, windowSeconds);
    res.setHeader('X-RateLimit-Limit', String(result.limit));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));

    if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSeconds));
        sendError(res, 429, 'TOO_MANY_REQUESTS', { retryAfterSeconds: result.retryAfterSeconds });
        return false;
    }
    return true;
}

/**
 * AI cost guard: per-minute burst limit (all plans) + daily cap by plan.
 * The daily counter is shared across every Gemini-backed endpoint.
 */
export async function enforceAiQuota(
    req: ApiRequest,
    res: ApiResponse,
    userId: string | null,
    plan: UserPlan
): Promise<boolean> {
    const id = identifierFor(req, userId);

    const minute = await checkRateLimit('ai_minute', id, AI_QUOTA.PER_MINUTE, 60);
    if (!minute.allowed) {
        res.setHeader('Retry-After', String(minute.retryAfterSeconds));
        sendError(res, 429, 'TOO_MANY_REQUESTS', { retryAfterSeconds: minute.retryAfterSeconds, scope: 'minute' });
        return false;
    }

    const dailyMax = plan === 'pro' ? AI_QUOTA.DAILY_PRO : AI_QUOTA.DAILY_FREE;
    const daily = await checkRateLimit(`ai_daily`, id, dailyMax, 86400);
    res.setHeader('X-AI-Daily-Limit', String(dailyMax));
    res.setHeader('X-AI-Daily-Remaining', String(daily.remaining));
    if (!daily.allowed) {
        void logAudit({ action: 'AI_DAILY_QUOTA_EXCEEDED', userId, req, metadata: { plan, limit: dailyMax } });
        res.setHeader('Retry-After', String(daily.retryAfterSeconds));
        sendError(res, 429, 'DAILY_QUOTA_EXCEEDED', {
            retryAfterSeconds: daily.retryAfterSeconds,
            scope: 'daily',
            plan,
            upgradeAvailable: plan === 'free'
        });
        return false;
    }
    return true;
}
