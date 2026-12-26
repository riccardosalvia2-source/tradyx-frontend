// ============================================================================
// TRADYX STRIPE HELPERS (api/_lib/stripe.ts)
// Dependency-free Stripe REST client + webhook signature verification
// (HMAC-SHA256, constant-time compare, 5-minute replay tolerance).
// Env: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_PRO_MONTHLY,
//      STRIPE_PRICE_PRO_YEARLY, APP_URL
// ============================================================================

import { createHmac, timingSafeEqual } from 'node:crypto';

const STRIPE_API = 'https://api.stripe.com/v1';

export function getStripeSecretKey(): string | null {
    const k = (process.env.STRIPE_SECRET_KEY || '').trim();
    return k.startsWith('sk_') || k.startsWith('rk_') ? k : null;
}

type FormValue = string | number | boolean | null | undefined | FormValue[] | { [k: string]: FormValue };

/** Encodes nested objects the way Stripe expects: a[b][0][c]=v */
export function toStripeForm(params: Record<string, FormValue>, prefix = ''): string[] {
    const out: string[] = [];
    for (const [k, v] of Object.entries(params)) {
        if (v === undefined || v === null) continue;
        const key = prefix ? `${prefix}[${k}]` : k;
        if (Array.isArray(v)) {
            v.forEach((item, i) => {
                if (item !== null && typeof item === 'object') out.push(...toStripeForm(item as Record<string, FormValue>, `${key}[${i}]`));
                else out.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(String(item))}`);
            });
        } else if (typeof v === 'object') {
            out.push(...toStripeForm(v as Record<string, FormValue>, key));
        } else {
            out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
        }
    }
    return out;
}

export interface StripeResult<T> {
    ok: boolean;
    status: number;
    data: T | null;
}

export async function stripeRequest<T = any>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    params: Record<string, FormValue> = {},
    idempotencyKey?: string
): Promise<StripeResult<T>> {
    const key = getStripeSecretKey();
    if (!key) return { ok: false, status: 503, data: null };

    const body = toStripeForm(params).join('&');
    const url = method === 'GET' && body ? `${STRIPE_API}${path}?${body}` : `${STRIPE_API}${path}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const res = await fetch(url, {
            method,
            signal: controller.signal,
            headers: {
                Authorization: `Bearer ${key}`,
                'Content-Type': 'application/x-www-form-urlencoded',
                'Stripe-Version': process.env.STRIPE_API_VERSION || '2024-06-20',
                ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
            },
            body: method === 'GET' ? undefined : body
        });
        const data = (await res.json().catch(() => null)) as T | null;
        if (!res.ok) {
            console.error(JSON.stringify({ level: 'error', context: 'stripe_request_failed', path, status: res.status, type: (data as any)?.error?.type }));
        }
        return { ok: res.ok, status: res.status, data };
    } catch {
        return { ok: false, status: 504, data: null };
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Verifies `Stripe-Signature: t=...,v1=...` against the RAW request body.
 * Returns false on missing/invalid signature or timestamps older than `toleranceSec`.
 */
export function verifyStripeSignature(rawBody: Buffer, header: string | undefined, secret: string, toleranceSec = 300): boolean {
    if (!header || !secret) return false;
    let timestamp = '';
    const signatures: string[] = [];
    for (const part of header.split(',')) {
        const [k, v] = part.split('=', 2).map((s) => s?.trim());
        if (k === 't') timestamp = v || '';
        if (k === 'v1' && v) signatures.push(v);
    }
    const ts = Number(timestamp);
    if (!Number.isFinite(ts) || signatures.length === 0) return false;
    if (Math.abs(Date.now() / 1000 - ts) > toleranceSec) return false;

    const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
    return signatures.some((sig) => {
        if (!/^[0-9a-f]{64}$/i.test(sig)) return false;
        const given = Buffer.from(sig, 'hex');
        return given.length === expected.length && timingSafeEqual(given, expected);
    });
}

export const PRO_PLANS = {
    PRO_MONTHLY: () => (process.env.STRIPE_PRICE_PRO_MONTHLY || '').trim(),
    PRO_YEARLY: () => (process.env.STRIPE_PRICE_PRO_YEARLY || '').trim()
} as const;

export function getAppUrl(): string {
    const explicit = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (explicit) return explicit;
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
    return 'http://localhost:3000';
}

/** Stripe subscription statuses that unlock Pro features. */
export function isEntitledStatus(status: string | null | undefined): boolean {
    return status === 'active' || status === 'trialing' || status === 'past_due';
}
