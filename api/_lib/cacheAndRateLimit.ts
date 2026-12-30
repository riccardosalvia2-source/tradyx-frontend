// ============================================================================
// TRADYX DISTRIBUTED CACHE (UPSTASH REDIS + SWR) & DUAL-BUCKET RATE LIMITER
// (api/_lib/cacheAndRateLimit.ts)
// Multi-tier caching (L1 warm memory -> L2 Upstash Redis REST -> Stale-While-Revalidate)
// + Dual-bucket Per-IP & Per-User-ID sliding/fixed-window rate limiting (20 req/min AI).
// ============================================================================

import { ApiRequest, ApiResponse, getClientIp } from './http';

export const CACHE_TTL = {
    MARKETS_SECONDS: 12, // 12 seconds for live market quotes
    NEWS_SECONDS: 900, // 15 minutes for country news + Gemini AI batch analysis
    MACRO_SECONDS: 21600 // 6 hours for World Bank / FRED macro indicators
} as const;

export const AI_RATE_LIMIT = {
    MAX_REQUESTS: 20,
    WINDOW_SECONDS: 60
} as const;

interface MemoryEntry<T = unknown> {
    value: T;
    expiresAt: number;
    staleUntil: number;
}

interface RateLimitBucket {
    count: number;
    resetAt: number;
}

const STALE_RETENTION_MS = 24 * 60 * 60 * 1000; // 24h last-known-good SWR fallback

// Warm serverless instance L1 cache, SWR snapshot store & rate-limit buckets
const memoryCache = new Map<string, MemoryEntry>();
const memoryRateLimits = new Map<string, RateLimitBucket>();

function getUpstashConfig(): { url: string; token: string } | null {
    const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
    const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
    if (!url || !token || !url.startsWith('https://')) {
        return null;
    }
    return { url, token };
}

async function upstashCommand<T = unknown>(command: Array<string | number>): Promise<T | null> {
    const cfg = getUpstashConfig();
    if (!cfg) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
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
        for (const [k, entry] of memoryCache.entries()) {
            if (entry.staleUntil <= now) memoryCache.delete(k);
        }
    }
    if (memoryRateLimits.size > 2000) {
        for (const [k, bucket] of memoryRateLimits.entries()) {
            if (bucket.resetAt <= now) memoryRateLimits.delete(k);
        }
    }
}

export async function cacheGet<T>(
    key: string
): Promise<{ data: T; layer: 'upstash_redis' | 'memory' } | null> {
    const now = Date.now();

    // 1. Fast L1 warm-instance fresh hit
    const memHit = memoryCache.get(key);
    if (memHit && memHit.expiresAt > now) {
        return { data: memHit.value as T, layer: 'memory' };
    }

    // 2. L2 Upstash Redis distributed hit
    const raw = await upstashCommand<string | null>(['GET', key]);
    if (typeof raw === 'string' && raw.length > 0) {
        try {
            const parsed = JSON.parse(raw) as T;
            memoryCache.set(key, {
                value: parsed,
                expiresAt: now + 10_000,
                staleUntil: now + STALE_RETENTION_MS
            });
            return { data: parsed, layer: 'upstash_redis' };
        } catch {
            return null;
        }
    }

    return null;
}

export function getStaleSnapshot<T>(key: string): T | null {
    const entry = memoryCache.get(key);
    if (entry && entry.staleUntil > Date.now()) {
        return entry.value as T;
    }
    return null;
}

export async function cacheSet<T>(
    key: string,
    value: T,
    ttlSeconds: number
): Promise<'upstash_redis' | 'memory'> {
    pruneMemoryIfLarge();
    const now = Date.now();
    const ttlMs = Math.max(1, ttlSeconds) * 1000;
    memoryCache.set(key, {
        value,
        expiresAt: now + ttlMs,
        staleUntil: now + STALE_RETENTION_MS
    });

    const serialized = JSON.stringify(value);
    const redisRes = await upstashCommand<string>([
        'SET',
        key,
        serialized,
        'EX',
        Math.max(1, Math.round(ttlSeconds))
    ]);
    return redisRes === 'OK' ? 'upstash_redis' : 'memory';
}

export async function withCache<T>(
    key: string,
    ttlSeconds: number | ((data: T) => number),
    fetcher: () => Promise<T>,
    options?: { isValidPayload?: (data: T) => boolean }
): Promise<{ data: T; hit: boolean; stale: boolean; layer: 'upstash_redis' | 'memory' }> {
    const existing = await cacheGet<T>(key);
    if (existing) {
        return { data: existing.data, hit: true, stale: false, layer: existing.layer };
    }

    try {
        const fresh = await fetcher();
        const isGood = options?.isValidPayload ? options.isValidPayload(fresh) : true;

        if (!isGood) {
            const staleSnap = getStaleSnapshot<T>(key);
            if (staleSnap !== null) {
                return { data: staleSnap, hit: true, stale: true, layer: 'memory' };
            }
        }

        const ttl = typeof ttlSeconds === 'function' ? ttlSeconds(fresh) : ttlSeconds;
        const layer = await cacheSet(key, fresh, ttl);
        return { data: fresh, hit: false, stale: false, layer };
    } catch (err) {
        // Stale-While-Revalidate fallback: never return 500 if we have a valid last-known-good snapshot
        const staleSnap = getStaleSnapshot<T>(key);
        if (staleSnap !== null) {
            return { data: staleSnap, hit: true, stale: true, layer: 'memory' };
        }
        throw err;
    }
}

export interface RateLimitResult {
    allowed: boolean;
    limit: number;
    remaining: number;
    retryAfterSeconds: number;
    backend: 'upstash_redis' | 'memory';
}

/**
 * Fixed-window distributed rate limiter backed by Upstash Redis INCR/EXPIRE,
 * with automatic warm in-memory fallback when Upstash env vars are absent.
 */
export async function checkRateLimit(
    scope: string,
    identifier: string,
    maxRequests: number = AI_RATE_LIMIT.MAX_REQUESTS,
    windowSeconds: number = AI_RATE_LIMIT.WINDOW_SECONDS
): Promise<RateLimitResult> {
    const windowBucket = Math.floor(Date.now() / (windowSeconds * 1000));
    const redisKey = `tradyx:rl:${scope}:${identifier}:${windowBucket}`;
    const secondsIntoWindow = Math.floor((Date.now() / 1000) % windowSeconds);
    const retryAfterSeconds = Math.max(1, windowSeconds - secondsIntoWindow);

    if (getUpstashConfig()) {
        const count = await upstashCommand<number>(['INCR', redisKey]);
        if (typeof count === 'number') {
            if (count === 1) {
                await upstashCommand(['EXPIRE', redisKey, windowSeconds + 5]);
            }
            const remaining = Math.max(0, maxRequests - count);
            return {
                allowed: count <= maxRequests,
                limit: maxRequests,
                remaining,
                retryAfterSeconds: count <= maxRequests ? 0 : retryAfterSeconds,
                backend: 'upstash_redis'
            };
        }
    }

    pruneMemoryIfLarge();
    const now = Date.now();
    const existing = memoryRateLimits.get(redisKey);
    if (!existing || existing.resetAt <= now) {
        memoryRateLimits.set(redisKey, {
            count: 1,
            resetAt: now + windowSeconds * 1000
        });
        return {
            allowed: true,
            limit: maxRequests,
            remaining: Math.max(0, maxRequests - 1),
            retryAfterSeconds: 0,
            backend: 'memory'
        };
    }

    existing.count += 1;
    const remaining = Math.max(0, maxRequests - existing.count);
    const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));

    return {
        allowed: existing.count <= maxRequests,
        limit: maxRequests,
        remaining,
        retryAfterSeconds: existing.count <= maxRequests ? 0 : retrySec,
        backend: 'memory'
    };
}

/**
 * Dual-bucket Zero-Trust Rate Limiter: enforces limits on BOTH IP and User-ID
 * so spoofed session headers cannot bypass per-IP rate limiting.
 */
export async function applyRateLimitOrReject(
    req: ApiRequest,
    res: ApiResponse,
    scope: string,
    userId?: string | null,
    maxRequests: number = AI_RATE_LIMIT.MAX_REQUESTS,
    windowSeconds: number = AI_RATE_LIMIT.WINDOW_SECONDS
): Promise<boolean> {
    const ip = getClientIp(req);
    const ipCheck = await checkRateLimit(scope, `ip:${ip}`, maxRequests, windowSeconds);

    let effectiveResult = ipCheck;
    if (userId && userId !== `ip:${ip}`) {
        const userCheck = await checkRateLimit(scope, `uid:${userId}`, maxRequests, windowSeconds);
        if (!userCheck.allowed || userCheck.remaining < ipCheck.remaining) {
            effectiveResult = userCheck;
        }
    }

    res.setHeader('X-RateLimit-Limit', String(effectiveResult.limit));
    res.setHeader('X-RateLimit-Remaining', String(effectiveResult.remaining));
    res.setHeader('X-RateLimit-Backend', effectiveResult.backend);

    if (!effectiveResult.allowed) {
        res.setHeader('Retry-After', String(effectiveResult.retryAfterSeconds));
        res.status(429).json({
            status: 'ERROR',
            error: 'TOO_MANY_REQUESTS',
            error_detail: `Limite di richieste superato (${effectiveResult.limit} richieste/minuto). Riprova tra ${effectiveResult.retryAfterSeconds} secondi.`,
            message: `Limite di richieste superato (${effectiveResult.limit} richieste/minuto). Riprova tra ${effectiveResult.retryAfterSeconds} secondi.`,
            retryAfterSeconds: effectiveResult.retryAfterSeconds
        });
        return false;
    }

    return true;
}
