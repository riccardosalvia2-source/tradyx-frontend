// ============================================================================
// POST /api/billing/checkout — creates a Stripe Checkout Session (Free -> Pro)
// - Identity from verified Supabase JWT only (client cannot choose the user)
// - Price chosen server-side from an allowlist (client cannot inject a price)
// - Plan is NOT unlocked here: only the verified webhook updates the database
// ============================================================================

import { z } from 'zod';
import { ApiRequest, ApiResponse, handleCorsAndMethod, parseJsonBody, sendError } from '../_lib/http';
import { verifyAuth } from '../_lib/authGuard';
import { applyRateLimitOrReject } from '../_lib/cacheAndRateLimit';
import { sendValidationError } from '../_lib/validators';
import { getAppUrl, getStripeSecretKey, PRO_PLANS, stripeRequest } from '../_lib/stripe';
import { getProfileAsService } from '../_lib/supabaseAdmin';
import { logAudit } from '../_lib/audit';

const checkoutSchema = z
    .object({
        plan: z.enum(['PRO_MONTHLY', 'PRO_YEARLY']).default('PRO_MONTHLY')
    })
    .strict();

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!handleCorsAndMethod(req, res, ['POST'])) return;

    const auth = await verifyAuth(req, res, { requireAuth: true });
    if (!auth) return;
    if (auth.mode !== 'supabase_jwt' || !auth.userId) {
        sendError(res, 401, 'UNAUTHORIZED');
        return;
    }

    if (!(await applyRateLimitOrReject(req, res, 'billing_checkout', auth.userId, 5, 60))) return;

    const raw = parseJsonBody(req);
    if (raw === null) {
        sendError(res, 400, 'INVALID_JSON');
        return;
    }
    const parsed = checkoutSchema.safeParse(raw);
    if (!parsed.success) {
        sendValidationError(res, parsed.error);
        return;
    }

    const priceId = PRO_PLANS[parsed.data.plan]();
    if (!getStripeSecretKey() || !priceId) {
        sendError(res, 503, 'SERVICE_UNAVAILABLE');
        return;
    }

    const profile = await getProfileAsService<{ stripe_customer_id: string | null; tier: string; subscription_status: string | null }>(
        auth.userId,
        'stripe_customer_id,tier,subscription_status'
    );
    if (profile && (profile.subscription_status === 'active' || profile.subscription_status === 'trialing')) {
        sendError(res, 409, 'BAD_REQUEST', { alreadySubscribed: true }, 'Hai gi\u00e0 un abbonamento Pro attivo. Gestiscilo dal portale di fatturazione.');
        return;
    }

    const appUrl = getAppUrl();
    const minuteBucket = Math.floor(Date.now() / 60_000);
    const session = await stripeRequest<{ id: string; url: string }>(
        'POST',
        '/checkout/sessions',
        {
            mode: 'subscription',
            line_items: [{ price: priceId, quantity: 1 }],
            client_reference_id: auth.userId,
            ...(profile?.stripe_customer_id
                ? { customer: profile.stripe_customer_id }
                : { customer_email: auth.email || undefined }),
            metadata: { user_id: auth.userId, plan: parsed.data.plan },
            subscription_data: { metadata: { user_id: auth.userId, plan: parsed.data.plan } },
            allow_promotion_codes: true,
            success_url: `${appUrl}/?billing=success&session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${appUrl}/?billing=cancelled`
        },
        // Same user + plan within the same minute => same session (double-click safe)
        `checkout:${auth.userId}:${parsed.data.plan}:${minuteBucket}`
    );

    if (!session.ok || !session.data?.url) {
        sendError(res, 502, 'UPSTREAM_ERROR');
        return;
    }

    void logAudit({ action: 'BILLING_CHECKOUT_CREATED', userId: auth.userId, req, metadata: { plan: parsed.data.plan, session: session.data.id } });
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ url: session.data.url, sessionId: session.data.id });
}
