// ============================================================================
// TRADYX PROVIDER RESILIENCE LAYER (api/_lib/resilience.ts)
// Circuit breaker per external provider (Gemini, Twelve Data, Finnhub,
// CoinGecko, NewsData, Marketaux, GNews, World Bank, FRED ...).
//
//  CLOSED ──(3 failures / 60s)──► OPEN (30s → 60s → ... max 5 min)
//  CLOSED ──(HTTP 429/402 = quota/credits exhausted)──► OPEN (15 min)
//  OPEN ──(cooldown expires)──► HALF-OPEN: next call is a probe
//
// State lives in memory + Upstash Redis so all serverless instances share it.
// Callers chain providers: if one is open/failing they move to the next one,
// and withCache() serves the last good value if every provider fails.
// ============================================================================

import { redisCommand } from './cacheAndRateLimit';
import { logServerError } from './http';

export type FailureKind = 'error' | 'timeout' | 'quota';

const FAILURE_THRESHOLD = 3;
const FAILURE_WINDOW_SECONDS = 60;
const BASE_OPEN_SECONDS = 30;
const MAX_OPEN_SECONDS = 300;
const QUOTA_OPEN_SECONDS = 900;

interface LocalBreaker {
    failures: number;
    windowStart: number;
    openUntil: number;
    trips: number;
}

const local = new Map<string, LocalBreaker>();

function getLocal(provider: string): LocalBreaker {
    let b = local.get(provider);
    if (!b) {
        b = { failures: 0, windowStart: Date.now(), openUntil: 0, trips: 0 };
        local.set(provider, b);
    }
    return b;
}

export async function isCircuitOpen(provider: string): Promise<boolean> {
    const b = getLocal(provider);
    if (b.openUntil > Date.now()) return true;
    const remote = await redisCommand<string | null>(['GET', `tradyx:cb:open:${provider}`]);
    if (typeof remote === 'string' && remote) {
        const until = Number(remote);
        if (Number.isFinite(until) && until > Date.now()) {
            b.openUntil = until;
            return true;
        }
    }
    return false;
}

export async function recordSuccess(provider: string): Promise<void> {
    const b = getLocal(provider);
    const wasTripped = b.trips > 0 || b.failures > 0;
    b.failures = 0;
    b.trips = 0;
    b.openUntil = 0;
    if (wasTripped) {
        void redisCommand(['DEL', `tradyx:cb:open:${provider}`, `tradyx:cb:fail:${provider}`]);
    }
}

export async function recordFailure(provider: string, kind: FailureKind): Promise<void> {
    const b = getLocal(provider);
    const now = Date.now();

    let openSeconds = 0;
    if (kind === 'quota') {
        openSeconds = QUOTA_OPEN_SECONDS;
    } else {
        if (now - b.windowStart > FAILURE_WINDOW_SECONDS * 1000) {
            b.failures = 0;
            b.windowStart = now;
        }
        b.failures += 1;
        const shared = await redisCommand<number>(['INCR', `tradyx:cb:fail:${provider}`]);
        if (shared === 1) void redisCommand(['EXPIRE', `tradyx:cb:fail:${provider}`, FAILURE_WINDOW_SECONDS]);
        const failures = Math.max(b.failures, typeof shared === 'number' ? shared : 0);
        if (failures >= FAILURE_THRESHOLD) {
            openSeconds = Math.min(MAX_OPEN_SECONDS, BASE_OPEN_SECONDS * 2 ** b.trips);
        }
    }

    if (openSeconds > 0) {
        b.trips += 1;
        b.failures = 0;
        b.openUntil = now + openSeconds * 1000;
        void redisCommand(['SET', `tradyx:cb:open:${provider}`, String(b.openUntil), 'EX', openSeconds]);
        void redisCommand(['DEL', `tradyx:cb:fail:${provider}`]);
        logServerError('circuit_breaker_open', new Error(`${provider} circuit opened (${kind})`), {
            provider,
            openSeconds
        });
    }
}

/** Runs `fn` under the provider's breaker. Returns null if open or failed. */
export async function withCircuitBreaker<T>(
    provider: string,
    fn: () => Promise<T>,
    classify: (err: unknown) => FailureKind = classifyError
): Promise<T | null> {
    if (await isCircuitOpen(provider)) return null;
    try {
        const out = await fn();
        void recordSuccess(provider);
        return out;
    } catch (err) {
        await recordFailure(provider, classify(err));
        return null;
    }
}

export class ProviderHttpError extends Error {
    constructor(public status: number, provider: string) {
        super(`${provider} HTTP ${status}`);
    }
}

export function classifyError(err: unknown): FailureKind {
    const e = err as { status?: number; name?: string; message?: string };
    const msg = String(e?.message || '').toLowerCase();
    if (e?.status === 429 || e?.status === 402 || /quota|rate limit|resource_exhausted|credits/.test(msg)) return 'quota';
    if (e?.name === 'AbortError' || msg.includes('timeout') || msg.includes('aborted')) return 'timeout';
    return 'error';
}

/**
 * Breaker-aware JSON GET. Provider-side "quota exhausted" responses that come back
 * as HTTP 200 with an error body (Twelve Data, Finnhub...) can be detected via `isQuotaBody`.
 */
export async function resilientFetchJson<T = any>(
    provider: string,
    url: string,
    opts: { timeoutMs?: number; headers?: Record<string, string>; isQuotaBody?: (body: any) => boolean } = {}
): Promise<T | null> {
    return withCircuitBreaker(provider, async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 3500);
        try {
            const res = await fetch(url, {
                signal: controller.signal,
                headers: { Accept: 'application/json', 'User-Agent': 'Tradyx-API-Gateway/3.0', ...(opts.headers || {}) }
            });
            if (!res.ok) throw new ProviderHttpError(res.status, provider);
            const body = (await res.json()) as T;
            if (opts.isQuotaBody?.(body)) throw new ProviderHttpError(429, provider);
            return body;
        } finally {
            clearTimeout(timer);
        }
    });
}

/** Snapshot for health endpoints / dashboards. */
export async function getBreakerSnapshot(providers: string[]): Promise<Record<string, 'closed' | 'open'>> {
    const out: Record<string, 'closed' | 'open'> = {};
    await Promise.all(
        providers.map(async (p) => {
            out[p] = (await isCircuitOpen(p)) ? 'open' : 'closed';
        })
    );
    return out;
}
