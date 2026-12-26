// ============================================================================
// TRADYX SECURITY AUDIT LOG (api/_lib/audit.ts)
// Append-only record of sensitive actions (plan changes, deletion requests,
// blocked prompt-injection attempts, webhook events...). IPs are stored as
// salted SHA-256 hashes (GDPR data minimisation). Best-effort: never blocks
// or fails the user request.
// ============================================================================

import { createHash } from 'node:crypto';
import { ApiRequest, getClientIp, getHeader } from './http';
import { adminRest } from './supabaseAdmin';

export type AuditAction =
    | 'AUTH_DELETION_SCHEDULED'
    | 'AUTH_DELETION_CANCELLED'
    | 'AUTH_ACCOUNT_WIPED'
    | 'BILLING_CHECKOUT_CREATED'
    | 'BILLING_PORTAL_OPENED'
    | 'BILLING_PLAN_CHANGED'
    | 'BILLING_WEBHOOK_REJECTED'
    | 'AI_PROMPT_INJECTION_BLOCKED'
    | 'AI_DAILY_QUOTA_EXCEEDED';

/** Lightweight AI usage telemetry (ai_sessions table) for cost tracking & abuse review. No prompt content stored. */
export async function logAiUsage(entry: { userId: string | null; endpoint: string; mode?: string; plan: string; model?: string }): Promise<void> {
    const uid = entry.userId && /^[0-9a-f-]{36}$/i.test(entry.userId) ? entry.userId : null;
    if (!uid) return;
    try {
        await adminRest('/ai_sessions', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ user_id: uid, endpoint: entry.endpoint, mode: entry.mode ?? null, plan: entry.plan, model: entry.model ?? null })
        });
    } catch {
        // best effort
    }
}

export function hashIp(ip: string): string {
    const salt = process.env.AUDIT_IP_SALT || 'tradyx-audit';
    return createHash('sha256').update(`${salt}:${ip}`).digest('hex').slice(0, 32);
}

export async function logAudit(entry: {
    action: AuditAction;
    userId?: string | null;
    req?: ApiRequest;
    metadata?: Record<string, unknown>;
}): Promise<void> {
    const uid = entry.userId && /^[0-9a-f-]{36}$/i.test(entry.userId) ? entry.userId : null;
    const row = {
        user_id: uid,
        action: entry.action,
        ip_hash: entry.req ? hashIp(getClientIp(entry.req)) : null,
        user_agent: entry.req ? (getHeader(entry.req, 'user-agent') || '').slice(0, 200) : null,
        metadata: entry.metadata ?? {}
    };
    try {
        const r = await adminRest('/audit_log', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify(row)
        });
        if (!r.ok) console.warn(JSON.stringify({ level: 'warn', context: 'audit_log_write_failed', status: r.status, action: entry.action }));
    } catch {
        // never throw from audit
    }
}
