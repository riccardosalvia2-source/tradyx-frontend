// ============================================================================
// GET /api/billing/status — Authenticated subscription & AI quota snapshot
// Never exposes Stripe internal identifiers (stripe_customer_id / subscription_id).
// ============================================================================

import { ApiRequest, ApiResponse, handleCorsAndMethod } from '../_lib/http';
import { verifyAuth } from '../_lib/authGuard';
import { AI_QUOTA, applyRateLimitOrReject } from '../_lib/cacheAndRateLimit';
import { getStripeSecretKey } from '../_lib/stripe';
import { getProfileAsService } from '../_lib/supabaseAdmin';

interface BillingProfileRow {
    tier: string | null;
    subscription_status: string | null;
    subscription_cancel_at_period_end: boolean | null;
    subscription_current_period_end: string | null;
    deletion_scheduled_at: string | null;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!handleCorsAndMethod(req, res, ['GET'])) return;

    const auth = await verifyAuth(req, res, { requireAuth: true });
    if (!auth) return;

    if (!(await applyRateLimitOrReject(req, res, 'billing_status', auth.userId, 30, 60))) return;

    let tier = auth.tier;
    let subscriptionStatus: string | null = 'inactive';
    let cancelAtPeriodEnd = false;
    let currentPeriodEnd: string | null = null;
    let deletionScheduledAt: string | null = null;

    if (auth.mode === 'supabase_jwt' && auth.userId) {
        const profile = await getProfileAsService<BillingProfileRow>(
            auth.userId,
            'tier,subscription_status,subscription_cancel_at_period_end,subscription_current_period_end,deletion_scheduled_at'
        );
        if (profile) {
            tier = profile.tier || auth.tier;
            subscriptionStatus = profile.subscription_status || 'inactive';
            cancelAtPeriodEnd = Boolean(profile.subscription_cancel_at_period_end);
            currentPeriodEnd = profile.subscription_current_period_end ?? null;
            deletionScheduledAt = profile.deletion_scheduled_at ?? null;
        }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
        tier,
        plan: auth.plan,
        subscriptionStatus,
        cancelAtPeriodEnd,
        currentPeriodEnd,
        deletionScheduledAt,
        stripeConfigured: Boolean(getStripeSecretKey()),
        aiQuota: {
            perMinute: AI_QUOTA.PER_MINUTE,
            dailyLimit: auth.plan === 'pro' ? AI_QUOTA.DAILY_PRO : AI_QUOTA.DAILY_FREE
        }
    });
}
