// ============================================================================
// POST /api/billing/webhook — Stripe webhook (the ONLY place that unlocks Pro)
// 1. Verifies Stripe-Signature on the raw body (HMAC-SHA256 + replay window)
// 2. Re-fetches the subscription from Stripe (source of truth; immune to
//    out-of-order or forged payload fields)
// 3. Updates profiles.tier / subscription_* with the service role
// 4. Records event id in stripe_events (idempotency + audit)
// Stripe retries on non-2xx, so processing is idempotent.
// ============================================================================

import { ApiRequest, ApiResponse, applySecurityHeaders, getHeader, logServerError, readRawBody } from '../_lib/http';
import { isEntitledStatus, stripeRequest, verifyStripeSignature } from '../_lib/stripe';
import { adminRest, getServiceRoleConfig, updateProfileAsService } from '../_lib/supabaseAdmin';
import { logAudit } from '../_lib/audit';

// Raw body required for signature verification.
export const config = { api: { bodyParser: false } };

interface StripeEvent {
    id: string;
    type: string;
    data: { object: Record<string, any> };
}

interface StripeSubscription {
    id: string;
    status: string;
    customer: string;
    metadata?: Record<string, string>;
    current_period_end?: number;
    cancel_at_period_end?: boolean;
    items?: { data?: Array<{ price?: { id?: string }; current_period_end?: number }> };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findUserIdByCustomer(customerId: string): Promise<string | null> {
    const r = await adminRest<Array<{ id: string }>>(
        `/profiles?stripe_customer_id=eq.${encodeURIComponent(customerId)}&select=id&limit=1`
    );
    return r.ok && Array.isArray(r.data) ? r.data[0]?.id ?? null : null;
}

async function syncSubscription(subscriptionId: string, hintedUserId?: string | null): Promise<{ userId: string | null; tier: string; status: string } | null> {
    const sub = await stripeRequest<StripeSubscription>('GET', `/subscriptions/${encodeURIComponent(subscriptionId)}`);
    if (!sub.ok || !sub.data) throw new Error(`Unable to retrieve subscription (${sub.status})`);
    const s = sub.data;

    let userId = s.metadata?.user_id && UUID_RE.test(s.metadata.user_id) ? s.metadata.user_id : null;
    if (!userId && hintedUserId && UUID_RE.test(hintedUserId)) userId = hintedUserId;
    if (!userId) userId = await findUserIdByCustomer(s.customer);
    if (!userId) return { userId: null, tier: 'Free', status: s.status };

    const item = s.items?.data?.[0];
    const periodEnd = item?.current_period_end ?? s.current_period_end;
    const tier = isEntitledStatus(s.status) ? 'Pro' : 'Free';

    const ok = await updateProfileAsService(userId, {
        tier,
        subscription_status: s.status,
        stripe_customer_id: s.customer,
        stripe_subscription_id: s.id,
        stripe_price_id: item?.price?.id ?? null,
        subscription_cancel_at_period_end: Boolean(s.cancel_at_period_end),
        subscription_current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null
    });
    if (!ok) throw new Error('Profile update failed');
    return { userId, tier, status: s.status };
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    applySecurityHeaders(res);
    res.setHeader('Cache-Control', 'no-store');
    if ((req.method || '').toUpperCase() !== 'POST') {
        res.setHeader('Allow', 'POST');
        res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        return;
    }

    const secret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
    if (!secret || !getServiceRoleConfig()) {
        res.status(503).json({ error: 'SERVICE_UNAVAILABLE' });
        return;
    }

    let rawBody: Buffer;
    try {
        rawBody = await readRawBody(req);
    } catch {
        res.status(413).json({ error: 'PAYLOAD_TOO_LARGE' });
        return;
    }

    if (!verifyStripeSignature(rawBody, getHeader(req, 'stripe-signature'), secret)) {
        void logAudit({ action: 'BILLING_WEBHOOK_REJECTED', req, metadata: { reason: 'invalid_signature' } });
        res.status(400).json({ error: 'INVALID_SIGNATURE' });
        return;
    }

    let event: StripeEvent;
    try {
        event = JSON.parse(rawBody.toString('utf8')) as StripeEvent;
    } catch {
        res.status(400).json({ error: 'INVALID_JSON' });
        return;
    }

    // Idempotency: skip events we already processed successfully.
    const seen = await adminRest<Array<{ id: string }>>(`/stripe_events?id=eq.${encodeURIComponent(event.id)}&select=id&limit=1`);
    if (seen.ok && Array.isArray(seen.data) && seen.data.length > 0) {
        res.status(200).json({ received: true, duplicate: true });
        return;
    }

    try {
        const obj = event.data?.object || {};
        let outcome: { userId: string | null; tier: string; status: string } | null = null;

        switch (event.type) {
            case 'checkout.session.completed':
            case 'checkout.session.async_payment_succeeded': {
                if (obj.mode === 'subscription' && typeof obj.subscription === 'string') {
                    const hinted = typeof obj.client_reference_id === 'string' ? obj.client_reference_id : obj.metadata?.user_id;
                    outcome = await syncSubscription(obj.subscription, hinted);
                }
                break;
            }
            case 'customer.subscription.created':
            case 'customer.subscription.updated':
            case 'customer.subscription.deleted':
            case 'customer.subscription.paused':
            case 'customer.subscription.resumed': {
                if (typeof obj.id === 'string') outcome = await syncSubscription(obj.id);
                break;
            }
            case 'invoice.paid':
            case 'invoice.payment_failed': {
                const subId = typeof obj.subscription === 'string' ? obj.subscription : obj.parent?.subscription_details?.subscription;
                if (typeof subId === 'string') outcome = await syncSubscription(subId);
                break;
            }
            default:
                break; // ignored event types are still acknowledged
        }

        await adminRest('/stripe_events', {
            method: 'POST',
            headers: { Prefer: 'return=minimal,resolution=ignore-duplicates' },
            body: JSON.stringify({ id: event.id, type: event.type, user_id: outcome?.userId ?? null })
        });

        if (outcome?.userId) {
            void logAudit({
                action: 'BILLING_PLAN_CHANGED',
                userId: outcome.userId,
                metadata: { event: event.type, tier: outcome.tier, status: outcome.status }
            });
        }

        res.status(200).json({ received: true });
    } catch (err) {
        logServerError('stripe_webhook_processing', err, { eventId: event.id, type: event.type });
        // 500 => Stripe retries with backoff
        res.status(500).json({ error: 'PROCESSING_FAILED' });
    }
}
