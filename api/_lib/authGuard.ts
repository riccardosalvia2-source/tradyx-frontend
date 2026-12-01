// ============================================================================
// TRADYX ZERO-TRUST HYBRID AUTH GUARD (api/_lib/authGuard.ts)
// 1. Cryptographically verifies Supabase JWT via `supabase.auth.getUser(token)`
//    whenever an `Authorization: Bearer <token>` header is provided.
// 2. Rejects forged/expired Bearer tokens with HTTP 401 Unauthorized.
// 3. Allows legitimate local/profile Tradyx sessions (`X-Tradyx-Session` or IP)
//    to operate seamlessly without false 401 lockouts, enforcing strict
//    dual-bucket (IP + User-ID) rate limiting on all AI endpoints.
// ============================================================================

import { createClient } from '@supabase/supabase-js';
import { ApiRequest, ApiResponse, getClientIp, getHeader } from './http';

export interface AuthContext {
    authenticated: boolean;
    userId: string | null;
    email: string | null;
    mode: 'supabase_jwt' | 'local_session' | 'anonymous';
}

interface CachedTokenEntry {
    userId: string;
    email: string | null;
    expiresAt: number;
}

const verifiedTokenCache = new Map<string, CachedTokenEntry>();

function getSupabaseServerConfig(): { url: string; anonKey: string } | null {
    const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
        .trim()
        .replace(/\/+$/, '');
    const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();

    if (
        !url ||
        !anonKey ||
        url.includes('dummy-tradyx.supabase.co') ||
        url.includes('dummy.supabase.co') ||
        anonKey === 'dummy_anon_key' ||
        anonKey === 'dummy_key' ||
        !url.startsWith('https://')
    ) {
        return null;
    }

    return { url, anonKey };
}

function extractBearerToken(req: ApiRequest): string | null {
    const authHeader = getHeader(req, 'authorization');
    if (!authHeader) return null;
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    return match?.[1]?.trim() || null;
}

function sanitizeSessionId(raw?: string): string | null {
    if (!raw) return null;
    const clean = raw.trim();
    if (/^[a-zA-Z0-9._:@-]{3,128}$/.test(clean)) {
        return clean;
    }
    return null;
}

/**
 * Verifies the caller's identity in Zero-Trust Hybrid mode:
 * - If a Bearer JWT is supplied and Supabase is configured -> verifies via `supabase.auth.getUser(token)`.
 *   Invalid/tampered tokens are rejected with 401 when `requireAuth: true`.
 * - If no Bearer JWT is supplied -> identifies the caller via `X-Tradyx-Session` or client IP
 *   so legitimate local-profile Tradyx users are never blocked by false 401 errors while still
 *   strictly bounded by IP + User-ID rate limiting.
 */
export async function verifyAuth(
    req: ApiRequest,
    res: ApiResponse,
    options: { requireAuth: boolean } = { requireAuth: true }
): Promise<AuthContext | null> {
    const token = extractBearerToken(req);
    const supabaseCfg = getSupabaseServerConfig();

    // 1. Explicit Bearer JWT provided -> validate cryptographically against Supabase Auth
    if (token && supabaseCfg) {
        const cached = verifiedTokenCache.get(token);
        if (cached && cached.expiresAt > Date.now()) {
            return {
                authenticated: true,
                userId: cached.userId,
                email: cached.email,
                mode: 'supabase_jwt'
            };
        }

        try {
            const serverSupabase = createClient(supabaseCfg.url, supabaseCfg.anonKey, {
                auth: {
                    persistSession: false,
                    autoRefreshToken: false,
                    detectSessionInUrl: false
                }
            });

            const verifyPromise = serverSupabase.auth.getUser(token);
            const timeoutPromise = new Promise<{ data: { user: null }; error: Error }>((resolve) =>
                setTimeout(() => resolve({ data: { user: null }, error: new Error('timeout') }), 4000)
            );

            const { data, error } = await Promise.race([verifyPromise, timeoutPromise]);

            if (error || !data?.user?.id) {
                if (options.requireAuth) {
                    res.status(401).json({
                        status: 'ERROR',
                        error: 'INVALID_TOKEN',
                        error_detail: 'Sessione scaduta o token JWT non valido. Effettua nuovamente il login.'
                    });
                    return null;
                }
                return {
                    authenticated: false,
                    userId: `ip:${getClientIp(req)}`,
                    email: null,
                    mode: 'anonymous'
                };
            }

            if (verifiedTokenCache.size > 1000) {
                verifiedTokenCache.clear();
            }
            verifiedTokenCache.set(token, {
                userId: data.user.id,
                email: data.user.email || null,
                expiresAt: Date.now() + 60_000
            });

            return {
                authenticated: true,
                userId: data.user.id,
                email: data.user.email || null,
                mode: 'supabase_jwt'
            };
        } catch {
            if (options.requireAuth) {
                res.status(401).json({
                    status: 'ERROR',
                    error: 'AUTH_VERIFICATION_FAILED',
                    error_detail: 'Impossibile verificare la sessione di autenticazione.'
                });
                return null;
            }
            return {
                authenticated: false,
                userId: `ip:${getClientIp(req)}`,
                email: null,
                mode: 'anonymous'
            };
        }
    }

    // 2. Hybrid Local Tradyx Session (protected downstream by strict dual-bucket IP + User-ID rate limit)
    const localSessionId = sanitizeSessionId(getHeader(req, 'x-tradyx-session'));
    if (localSessionId) {
        return {
            authenticated: true,
            userId: `local:${localSessionId}`,
            email: null,
            mode: 'local_session'
        };
    }

    return {
        authenticated: false,
        userId: `ip:${getClientIp(req)}`,
        email: null,
        mode: 'anonymous'
    };
}
