// ============================================================================
// TRADYX ZERO-TRUST AUTH GUARD (api/_lib/authGuard.ts)
// - Identity is derived ONLY from the Supabase-signed access token
//   (`Authorization: Bearer <jwt>`), verified against Supabase Auth.
// - Any user id sent by the browser (body/query/headers) is ignored.
// - Plan (Free/Pro) is read from `profiles` with the user's own token, so RLS
//   applies, and `tier` can only be changed server-side (see migration 002).
// - Insecure local demo identity is available ONLY outside production/preview
//   and only when Supabase is not configured.
// ============================================================================

import { createHash } from 'node:crypto';
import { ApiRequest, ApiResponse, getHeader, isStrictEnv, sendError } from './http';

export type UserPlan = 'free' | 'pro';

export interface AuthContext {
    authenticated: boolean;
    userId: string | null;
    email: string | null;
    plan: UserPlan;
    tier: string;
    /** Access token of the verified caller (used to call Supabase REST under RLS). */
    accessToken: string | null;
    mode: 'supabase_jwt' | 'local_demo' | 'anonymous';
}

interface CachedTokenEntry {
    userId: string;
    email: string | null;
    tier: string;
    expiresAt: number;
}

const verifiedTokenCache = new Map<string, CachedTokenEntry>();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getSupabaseServerConfig(): { url: string; anonKey: string } | null {
    const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
    if (
        !url ||
        !anonKey ||
        url.includes('dummy-tradyx.supabase.co') ||
        anonKey === 'dummy_anon_key' ||
        !url.startsWith('https://')
    ) {
        return null;
    }
    return { url, anonKey };
}

function extractBearerToken(req: ApiRequest): string | null {
    const authHeader = getHeader(req, 'authorization');
    if (!authHeader) return null;
    const match = authHeader.match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/);
    return match?.[1] || null;
}

/** Reads `exp` (unverified) only to bound the cache lifetime — never for trust decisions. */
function readTokenExpiryMs(token: string): number | null {
    try {
        const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { exp?: number };
        return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
    } catch {
        return null;
    }
}

export function planFromTier(tier: string | null | undefined): UserPlan {
    return tier && tier !== 'Free' ? 'pro' : 'free';
}

// Anonymous callers carry no userId: the rate limiter falls back to the client IP.
const anonymousContext = (_req: ApiRequest): AuthContext => ({
    authenticated: false,
    userId: null,
    email: null,
    plan: 'free',
    tier: 'Free',
    accessToken: null,
    mode: 'anonymous'
});

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

async function fetchUserTier(cfg: { url: string; anonKey: string }, token: string, userId: string): Promise<string> {
    try {
        const r = await fetchWithTimeout(
            `${cfg.url}/rest/v1/profiles?select=tier&id=eq.${encodeURIComponent(userId)}&limit=1`,
            { headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}`, Accept: 'application/json' } },
            2500
        );
        if (!r.ok) return 'Free';
        const rows = (await r.json()) as Array<{ tier?: string }>;
        return rows?.[0]?.tier || 'Free';
    } catch {
        return 'Free';
    }
}

/**
 * Verifies the caller. With `requireAuth: true` sends 401/503 and returns null on failure.
 * With `requireAuth: false` returns an anonymous context instead of failing.
 */
export async function verifyAuth(
    req: ApiRequest,
    res: ApiResponse,
    options: { requireAuth: boolean } = { requireAuth: true }
): Promise<AuthContext | null> {
    const token = extractBearerToken(req);
    const cfg = getSupabaseServerConfig();

    if (cfg) {
        if (!token) {
            if (options.requireAuth) {
                sendError(res, 401, 'UNAUTHORIZED');
                return null;
            }
            return anonymousContext(req);
        }

        const cacheKey = createHash('sha256').update(token).digest('hex');
        const cached = verifiedTokenCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return {
                authenticated: true,
                userId: cached.userId,
                email: cached.email,
                tier: cached.tier,
                plan: planFromTier(cached.tier),
                accessToken: token,
                mode: 'supabase_jwt'
            };
        }

        try {
            const verifyRes = await fetchWithTimeout(
                `${cfg.url}/auth/v1/user`,
                { headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}` } },
                3000
            );
            const user = verifyRes.ok ? ((await verifyRes.json()) as { id?: string; email?: string }) : null;

            if (!user?.id || !UUID_RE.test(user.id)) {
                if (options.requireAuth) {
                    sendError(res, 401, 'INVALID_TOKEN');
                    return null;
                }
                return anonymousContext(req);
            }

            const tier = await fetchUserTier(cfg, token, user.id);
            const tokenExp = readTokenExpiryMs(token) ?? Date.now() + 60_000;

            if (verifiedTokenCache.size > 2000) verifiedTokenCache.clear();
            verifiedTokenCache.set(cacheKey, {
                userId: user.id,
                email: user.email || null,
                tier,
                expiresAt: Math.min(Date.now() + 60_000, tokenExp)
            });

            return {
                authenticated: true,
                userId: user.id,
                email: user.email || null,
                tier,
                plan: planFromTier(tier),
                accessToken: token,
                mode: 'supabase_jwt'
            };
        } catch {
            if (options.requireAuth) {
                sendError(res, 503, 'SERVICE_UNAVAILABLE');
                return null;
            }
            return anonymousContext(req);
        }
    }

    // Supabase NOT configured.
    if (isStrictEnv()) {
        // Never accept unverifiable identities in production/preview.
        if (options.requireAuth) {
            sendError(res, 503, 'SERVICE_UNAVAILABLE');
            return null;
        }
        return anonymousContext(req);
    }

    // Local development only.
    const localSessionId = getHeader(req, 'x-tradyx-session')?.trim();
    if (localSessionId && /^[A-Za-z0-9_\-:.@]{3,128}$/.test(localSessionId)) {
        return {
            authenticated: true,
            userId: `local:${localSessionId}`,
            email: null,
            plan: 'free',
            tier: 'Free',
            accessToken: null,
            mode: 'local_demo'
        };
    }
    if (options.requireAuth) {
        sendError(res, 401, 'UNAUTHORIZED');
        return null;
    }
    return anonymousContext(req);
}

/** Drops cached verification for a token (e.g. after plan change or logout). */
export function invalidateTokenCache(token: string | null): void {
    if (!token) return;
    verifiedTokenCache.delete(createHash('sha256').update(token).digest('hex'));
}
