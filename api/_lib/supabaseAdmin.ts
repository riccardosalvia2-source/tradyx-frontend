// ============================================================================
// TRADYX SUPABASE SERVICE-ROLE CLIENT (api/_lib/supabaseAdmin.ts)
// SERVER ONLY. Uses SUPABASE_SERVICE_ROLE_KEY (bypasses RLS) for privileged,
// server-verified operations: Stripe plan changes, audit log, GDPR deletion.
// Never import this from /src. Never expose the key with a VITE_ prefix.
// ============================================================================

import { getSupabaseServerConfig } from './authGuard';

export function getServiceRoleConfig(): { url: string; serviceKey: string } | null {
    const base = getSupabaseServerConfig();
    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!base || !serviceKey) return null;
    return { url: base.url, serviceKey };
}

export interface AdminResult<T = unknown> {
    ok: boolean;
    status: number;
    data: T | null;
}

async function adminFetch<T>(path: string, init: RequestInit = {}, timeoutMs = 4000): Promise<AdminResult<T>> {
    const cfg = getServiceRoleConfig();
    if (!cfg) return { ok: false, status: 503, data: null };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(`${cfg.url}${path}`, {
            ...init,
            signal: controller.signal,
            headers: {
                apikey: cfg.serviceKey,
                Authorization: `Bearer ${cfg.serviceKey}`,
                'Content-Type': 'application/json',
                Accept: 'application/json',
                ...(init.headers as Record<string, string> | undefined)
            }
        });
        const text = await res.text();
        let data: T | null = null;
        if (text) {
            try {
                data = JSON.parse(text) as T;
            } catch {
                data = null;
            }
        }
        return { ok: res.ok, status: res.status, data };
    } catch {
        return { ok: false, status: 504, data: null };
    } finally {
        clearTimeout(timer);
    }
}

/** PostgREST call: path like `/profiles?id=eq.<uuid>` */
export function adminRest<T = unknown>(path: string, init: RequestInit = {}): Promise<AdminResult<T>> {
    return adminFetch<T>(`/rest/v1${path}`, init);
}

export function adminRpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<AdminResult<T>> {
    return adminFetch<T>(`/rest/v1/rpc/${encodeURIComponent(fn)}`, { method: 'POST', body: JSON.stringify(args) });
}

/** GoTrue admin API: path like `/admin/users/<uuid>` */
export function adminAuth<T = unknown>(path: string, init: RequestInit = {}): Promise<AdminResult<T>> {
    return adminFetch<T>(`/auth/v1${path}`, init);
}

export async function updateProfileAsService(userId: string, patch: Record<string, unknown>): Promise<boolean> {
    const r = await adminRest(`/profiles?id=eq.${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(patch)
    });
    return r.ok;
}

export async function getProfileAsService<T = Record<string, unknown>>(userId: string, select: string): Promise<T | null> {
    const r = await adminRest<T[]>(`/profiles?id=eq.${encodeURIComponent(userId)}&select=${encodeURIComponent(select)}&limit=1`);
    return r.ok && Array.isArray(r.data) ? r.data[0] ?? null : null;
}
