// ============================================================================
// POST /api/account/retention — GDPR 30-Day Data Retention & Immediate Wipe
// - Identity strictly from verified Supabase JWT (never trusts body user id)
// - Actions:
//     * schedule_30d: marks deletion_scheduled_at = NOW() + 30 days
//     * cancel: clears deletion_scheduled_at on re-login within 30 days
//     * wipe_now: cancels active Stripe sub (best-effort) + deletes auth user
//                 (cascades all user rows via FK ON DELETE CASCADE)
// ============================================================================

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ApiRequest, ApiResponse, handleCorsAndMethod, logServerError, parseJsonBody, sendError } from '../_lib/http';
import { invalidateTokenCache, verifyAuth } from '../_lib/authGuard';
import { applyRateLimitOrReject } from '../_lib/cacheAndRateLimit';
import { sendValidationError } from '../_lib/validators';
import { getStripeSecretKey, stripeRequest } from '../_lib/stripe';
import { adminAuth, getProfileAsService, getServiceRoleConfig, updateProfileAsService } from '../_lib/supabaseAdmin';
import { logAudit } from '../_lib/audit';

const retentionSchema = z.discriminatedUnion('action', [
    z.object({ action: z.literal('schedule_30d') }).strict(),
    z.object({ action: z.literal('cancel') }).strict(),
    z.object({ action: z.literal('wipe_now'), confirm: z.literal('DELETE_MY_DATA') }).strict()
]);

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!handleCorsAndMethod(req, res, ['POST'])) return;

    const auth = await verifyAuth(req, res, { requireAuth: true });
    if (!auth) return;
    if (auth.mode !== 'supabase_jwt' || !auth.userId) {
        sendError(res, 401, 'UNAUTHORIZED');
        return;
    }

    if (!(await applyRateLimitOrReject(req, res, 'account_retention', auth.userId, 10, 60))) return;

    const rawBody = parseJsonBody(req);
    if (rawBody === null) {
        sendError(res, 400, 'INVALID_JSON');
        return;
    }

    const parsed = retentionSchema.safeParse(rawBody);
    if (!parsed.success) {
        sendValidationError(res, parsed.error);
        return;
    }

    if (!getServiceRoleConfig()) {
        sendError(res, 503, 'SERVICE_UNAVAILABLE');
        return;
    }

    const payload = parsed.data;
    res.setHeader('Cache-Control', 'no-store');

    if (payload.action === 'schedule_30d') {
        const nowIso = new Date().toISOString();
        const deletionScheduledAt = new Date(Date.now() + THIRTY_DAYS_MS).toISOString();
        const ok = await updateProfileAsService(auth.userId, {
            last_logout_at: nowIso,
            deletion_scheduled_at: deletionScheduledAt
        });
        if (!ok) {
            logServerError('gdpr_schedule_failed', new Error('updateProfileAsService returned false'), { userId: auth.userId });
            sendError(res, 502, 'UPSTREAM_ERROR');
            return;
        }
        void logAudit({
            action: 'AUTH_DELETION_SCHEDULED',
            userId: auth.userId,
            req,
            metadata: { deletionScheduledAt }
        });
        invalidateTokenCache(auth.accessToken);
        res.status(200).json({ ok: true, action: 'schedule_30d', deletionScheduledAt });
        return;
    }

    if (payload.action === 'cancel') {
        const ok = await updateProfileAsService(auth.userId, {
            deletion_scheduled_at: null
        });
        if (!ok) {
            logServerError('gdpr_cancel_failed', new Error('updateProfileAsService returned false'), { userId: auth.userId });
            sendError(res, 502, 'UPSTREAM_ERROR');
            return;
        }
        void logAudit({
            action: 'AUTH_DELETION_CANCELLED',
            userId: auth.userId,
            req
        });
        invalidateTokenCache(auth.accessToken);
        res.status(200).json({ ok: true, action: 'cancel', deletionScheduledAt: null });
        return;
    }

    // action === 'wipe_now'
    const profile = await getProfileAsService<{ stripe_subscription_id: string | null }>(
        auth.userId,
        'stripe_subscription_id'
    );
    if (profile?.stripe_subscription_id && getStripeSecretKey()) {
        try {
            await stripeRequest('DELETE', `/subscriptions/${encodeURIComponent(profile.stripe_subscription_id)}`);
        } catch (err) {
            logServerError('gdpr_wipe_stripe_cancel', err, { userId: auth.userId });
        }
    }

    const del = await adminAuth(`/admin/users/${encodeURIComponent(auth.userId)}`, { method: 'DELETE' });
    if (!del.ok) {
        logServerError('gdpr_wipe_auth_delete_failed', new Error(`HTTP ${del.status}`), { userId: auth.userId });
        sendError(res, 502, 'UPSTREAM_ERROR');
        return;
    }

    const userHash = createHash('sha256').update(auth.userId).digest('hex').slice(0, 16);
    void logAudit({
        action: 'AUTH_ACCOUNT_WIPED',
        userId: null,
        req,
        metadata: { reason: 'user_requested_wipe', userHash }
    });
    invalidateTokenCache(auth.accessToken);

    res.status(200).json({ ok: true, action: 'wipe_now', wiped: true });
}
