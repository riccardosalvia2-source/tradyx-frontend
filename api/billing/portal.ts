// ============================================================================
// POST /api/billing/portal — Stripe Customer Portal (manage / cancel / invoices)
// ============================================================================

import { ApiRequest, ApiResponse, handleCorsAndMethod, sendError } from '../_lib/http';
import { verifyAuth } from '../_lib/authGuard';
import { applyRateLimitOrReject } from '../_lib/cacheAndRateLimit';
import { getAppUrl, getStripeSecretKey, stripeRequest } from '../_lib/stripe';
import { getProfileAsService } from '../_lib/supabaseAdmin';
import { logAudit } from '../_lib/audit';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!handleCorsAndMethod(req, res, ['POST'])) return;

    const auth = await verifyAuth(req, res, { requireAuth: true });
    if (!auth) return;
    if (auth.mode !== 'supabase_jwt' || !auth.userId) {
        sendError(res, 401, 'UNAUTHORIZED');
        return;
    }
    if (!(await applyRateLimitOrReject(req, res, 'billing_portal', auth.userId, 5, 60))) return;
    if (!getStripeSecretKey()) {
        sendError(res, 503, 'SERVICE_UNAVAILABLE');
        return;
    }

    const profile = await getProfileAsService<{ stripe_customer_id: string | null }>(auth.userId, 'stripe_customer_id');
    if (!profile?.stripe_customer_id) {
        sendError(res, 404, 'NOT_FOUND', {}, 'Nessun abbonamento associato a questo account.');
        return;
    }

    const portal = await stripeRequest<{ url: string }>('POST', '/billing_portal/sessions', {
        customer: profile.stripe_customer_id,
        return_url: `${getAppUrl()}/?billing=portal_return`
    });
    if (!portal.ok || !portal.data?.url) {
        sendError(res, 502, 'UPSTREAM_ERROR');
        return;
    }

    void logAudit({ action: 'BILLING_PORTAL_OPENED', userId: auth.userId, req });
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ url: portal.data.url });
}
