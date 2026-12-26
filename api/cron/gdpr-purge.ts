// ============================================================================
// GET / POST /api/cron/gdpr-purge — Daily automated GDPR 30-day account purge
// Protected by CRON_SECRET (fail-closed: 503 if unset, 401 on mismatch via
// constant-time SHA-256 digest comparison).
// ============================================================================

import { createHash, timingSafeEqual } from 'node:crypto';
import { ApiRequest, ApiResponse, applySecurityHeaders, getHeader, logServerError, sendError } from '../_lib/http';
import { getStripeSecretKey, stripeRequest } from '../_lib/stripe';
import { adminAuth, adminRest, adminRpc, getServiceRoleConfig } from '../_lib/supabaseAdmin';
import { logAudit } from '../_lib/audit';

interface DueProfileRow {
    id: string;
    stripe_subscription_id: string | null;
}

function isAuthorizedCron(req: ApiRequest, secret: string): boolean {
    const authHeader = getHeader(req, 'authorization');
    if (!authHeader) return false;
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const provided = match?.[1]?.trim();
    if (!provided) return false;

    const a = createHash('sha256').update(provided).digest();
    const b = createHash('sha256').update(secret).digest();
    return timingSafeEqual(a, b);
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    applySecurityHeaders(res);
    res.setHeader('Cache-Control', 'no-store');

    const method = (req.method || '').toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        sendError(res, 405, 'METHOD_NOT_ALLOWED');
        return;
    }

    const cronSecret = (process.env.CRON_SECRET || '').trim();
    if (!cronSecret) {
        sendError(res, 503, 'SERVICE_UNAVAILABLE');
        return;
    }

    if (!isAuthorizedCron(req, cronSecret)) {
        sendError(res, 401, 'UNAUTHORIZED');
        return;
    }

    if (!getServiceRoleConfig()) {
        sendError(res, 503, 'SERVICE_UNAVAILABLE');
        return;
    }

    const ranAt = new Date().toISOString();
    const dueRes = await adminRest<DueProfileRow[]>(
        `/profiles?deletion_scheduled_at=lte.${encodeURIComponent(ranAt)}&select=id,stripe_subscription_id&limit=50`
    );

    if (!dueRes.ok || !Array.isArray(dueRes.data)) {
        logServerError('gdpr_cron_query_failed', new Error(`HTTP ${dueRes.status}`));
        sendError(res, 502, 'UPSTREAM_ERROR');
        return;
    }

    const dueProfiles = dueRes.data;
    let purged = 0;
    let failed = 0;
    const hasStripe = Boolean(getStripeSecretKey());

    for (const profile of dueProfiles) {
        try {
            if (profile.stripe_subscription_id && hasStripe) {
                try {
                    await stripeRequest('DELETE', `/subscriptions/${encodeURIComponent(profile.stripe_subscription_id)}`);
                } catch (err) {
                    logServerError('gdpr_cron_stripe_cancel', err, { userId: profile.id });
                }
            }

            const del = await adminAuth(`/admin/users/${encodeURIComponent(profile.id)}`, { method: 'DELETE' });
            if (del.ok) {
                purged += 1;
                const userHash = createHash('sha256').update(profile.id).digest('hex').slice(0, 16);
                void logAudit({
                    action: 'AUTH_ACCOUNT_WIPED',
                    userId: null,
                    req,
                    metadata: { reason: 'gdpr_30d_expired', userHash }
                });
            } else {
                failed += 1;
                logServerError('gdpr_cron_delete_failed', new Error(`HTTP ${del.status}`), { userId: profile.id });
            }
        } catch (err) {
            failed += 1;
            logServerError('gdpr_cron_item_error', err, { userId: profile.id });
        }
    }

    // Best-effort retention pruning for ai_sessions (90d) and stripe_events (365d).
    try {
        await adminRpc('tradyx_purge_expired_retention_logs');
    } catch (err) {
        logServerError('gdpr_cron_log_prune_failed', err);
    }

    res.status(200).json({
        ok: true,
        scanned: dueProfiles.length,
        purged,
        failed,
        ranAt
    });
}
