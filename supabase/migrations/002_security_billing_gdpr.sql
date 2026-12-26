-- ============================================================================
-- TRADYX MIGRATION 002: SECURITY HARDENING, STRIPE BILLING, GDPR & AUDIT LOG
-- (supabase/migrations/002_security_billing_gdpr.sql)
-- Idempotent upgrade script for existing Tradyx Supabase databases.
-- Run in Supabase Dashboard -> SQL Editor.
-- ============================================================================

-- 1. BILLING & GDPR RETENTION COLUMNS ON public.profiles
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT UNIQUE,
    ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT UNIQUE,
    ADD COLUMN IF NOT EXISTS stripe_price_id TEXT,
    ADD COLUMN IF NOT EXISTS subscription_status TEXT NOT NULL DEFAULT 'inactive',
    ADD COLUMN IF NOT EXISTS subscription_cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS subscription_current_period_end TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_logout_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deletion_scheduled_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_profiles_deletion_scheduled
    ON public.profiles (deletion_scheduled_at)
    WHERE deletion_scheduled_at IS NOT NULL;

-- 2. PRIVILEGE-ESCALATION PROTECTION ON public.profiles
-- Blocks browser/anon/authenticated clients from modifying role, tier, Stripe
-- billing fields, or GDPR deletion timestamps directly via PostgREST.
-- Server-side service_role calls and internal auth.users signup triggers pass.
CREATE OR REPLACE FUNCTION public.tradyx_protect_profile_sensitive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF pg_trigger_depth() > 1 THEN
        RETURN NEW;
    END IF;

    IF COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
        OR current_user IN ('postgres', 'supabase_admin') THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.role := 'user';
        NEW.tier := 'Free';
        NEW.subscription_status := 'inactive';
        NEW.stripe_customer_id := NULL;
        NEW.stripe_subscription_id := NULL;
        NEW.stripe_price_id := NULL;
        NEW.subscription_cancel_at_period_end := FALSE;
        NEW.subscription_current_period_end := NULL;
        NEW.deletion_scheduled_at := NULL;
        NEW.last_logout_at := NULL;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.role IS DISTINCT FROM OLD.role
            OR NEW.tier IS DISTINCT FROM OLD.tier
            OR NEW.stripe_customer_id IS DISTINCT FROM OLD.stripe_customer_id
            OR NEW.stripe_subscription_id IS DISTINCT FROM OLD.stripe_subscription_id
            OR NEW.stripe_price_id IS DISTINCT FROM OLD.stripe_price_id
            OR NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
            OR NEW.subscription_cancel_at_period_end IS DISTINCT FROM OLD.subscription_cancel_at_period_end
            OR NEW.subscription_current_period_end IS DISTINCT FROM OLD.subscription_current_period_end
            OR NEW.deletion_scheduled_at IS DISTINCT FROM OLD.deletion_scheduled_at
            OR NEW.last_logout_at IS DISTINCT FROM OLD.last_logout_at THEN
            RAISE EXCEPTION 'Modification of protected profile fields requires server authorization'
                USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_sensitive ON public.profiles;
CREATE TRIGGER trg_profiles_protect_sensitive
    BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.tradyx_protect_profile_sensitive_columns();

-- Replace broad FOR ALL policy on profiles with explicit SELECT/INSERT/UPDATE
-- (clients cannot DELETE profiles directly; deletion goes through GDPR API).
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can only access their own data" ON public.profiles;
DROP POLICY IF EXISTS "Users can read their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;

CREATE POLICY "Users can read their own profile"
    ON public.profiles
    FOR SELECT
    USING (auth.uid() = id);

CREATE POLICY "Users can insert their own profile"
    ON public.profiles
    FOR INSERT
    WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update their own profile"
    ON public.profiles
    FOR UPDATE
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

-- 3. TABLE: public.strategies (Backtest Strategy Persistence)
CREATE TABLE IF NOT EXISTS public.strategies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    strategy_name TEXT NOT NULL CHECK (char_length(strategy_name) BETWEEN 1 AND 120),
    rules_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_strategies_user_created
    ON public.strategies (user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_strategies_updated_at ON public.strategies;
CREATE TRIGGER trg_strategies_updated_at
    BEFORE UPDATE ON public.strategies
    FOR EACH ROW EXECUTE FUNCTION public.tradyx_set_updated_at();

ALTER TABLE public.strategies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can only access their own data" ON public.strategies;
CREATE POLICY "Users can only access their own data"
    ON public.strategies
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 4. TABLE: public.ai_sessions (AI Usage Telemetry — No Prompt Content Stored)
CREATE TABLE IF NOT EXISTS public.ai_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL CHECK (char_length(endpoint) BETWEEN 1 AND 64),
    mode TEXT,
    plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro')),
    model TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_sessions_user_created
    ON public.ai_sessions (user_id, created_at DESC);

ALTER TABLE public.ai_sessions ENABLE ROW LEVEL SECURITY;

-- Users can read their own usage metrics; only service_role inserts/prunes.
DROP POLICY IF EXISTS "Users can read their own AI usage" ON public.ai_sessions;
CREATE POLICY "Users can read their own AI usage"
    ON public.ai_sessions
    FOR SELECT
    USING (auth.uid() = user_id);

-- 5. TABLE: public.stripe_events (Webhook Idempotency & Audit — Server Only)
CREATE TABLE IF NOT EXISTS public.stripe_events (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.stripe_events ENABLE ROW LEVEL SECURITY;
-- Intentionally NO client policies: accessible exclusively via service_role.

-- 6. TABLE: public.audit_log (Immutable Append-Only Security Log — Server Only)
CREATE TABLE IF NOT EXISTS public.audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    action TEXT NOT NULL CHECK (char_length(action) BETWEEN 1 AND 80),
    ip_hash TEXT,
    user_agent TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_user_created
    ON public.audit_log (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_action_created
    ON public.audit_log (action, created_at DESC);

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
-- Intentionally NO client policies: accessible exclusively via service_role.

CREATE OR REPLACE FUNCTION public.tradyx_audit_log_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'audit_log is append-only and cannot be modified or deleted'
        USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_log_immutable ON public.audit_log;
CREATE TRIGGER trg_audit_log_immutable
    BEFORE UPDATE OR DELETE ON public.audit_log
    FOR EACH ROW EXECUTE FUNCTION public.tradyx_audit_log_immutable();

-- 7. GDPR RETENTION & AUTOMATED 30-DAY ACCOUNT PURGE FUNCTIONS
CREATE OR REPLACE FUNCTION public.tradyx_purge_expired_retention_logs()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    deleted_ai INTEGER := 0;
    deleted_stripe INTEGER := 0;
BEGIN
    DELETE FROM public.ai_sessions
    WHERE created_at < NOW() - INTERVAL '90 days';
    GET DIAGNOSTICS deleted_ai = ROW_COUNT;

    DELETE FROM public.stripe_events
    WHERE processed_at < NOW() - INTERVAL '365 days';
    GET DIAGNOSTICS deleted_stripe = ROW_COUNT;

    RETURN jsonb_build_object(
        'deleted_ai_sessions', deleted_ai,
        'deleted_stripe_events', deleted_stripe
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.tradyx_purge_expired_accounts()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    rec RECORD;
    purged_count INTEGER := 0;
    log_result JSONB;
BEGIN
    FOR rec IN
        SELECT id
        FROM public.profiles
        WHERE deletion_scheduled_at IS NOT NULL
          AND deletion_scheduled_at <= NOW()
        LIMIT 100
    LOOP
        INSERT INTO public.audit_log (user_id, action, metadata)
        VALUES (
            NULL,
            'AUTH_ACCOUNT_WIPED',
            jsonb_build_object(
                'reason', 'gdpr_30d_expired_db_job',
                'userHash', left(encode(digest(rec.id::text, 'sha256'), 'hex'), 16)
            )
        );

        DELETE FROM auth.users WHERE id = rec.id;
        purged_count := purged_count + 1;
    END LOOP;

    log_result := public.tradyx_purge_expired_retention_logs();

    RETURN jsonb_build_object(
        'purged_accounts', purged_count,
        'logs', log_result
    );
END;
$$;

REVOKE ALL ON FUNCTION public.tradyx_purge_expired_retention_logs() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tradyx_purge_expired_accounts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tradyx_purge_expired_retention_logs() TO service_role;
GRANT EXECUTE ON FUNCTION public.tradyx_purge_expired_accounts() TO service_role;

-- 8. OPTIONAL pg_cron SCHEDULE (runs daily at 03:00 UTC if pg_cron is enabled)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.unschedule('tradyx_gdpr_purge_daily')
        WHERE EXISTS (
            SELECT 1 FROM cron.job WHERE jobname = 'tradyx_gdpr_purge_daily'
        );
        PERFORM cron.schedule(
            'tradyx_gdpr_purge_daily',
            '0 3 * * *',
            'SELECT public.tradyx_purge_expired_accounts();'
        );
    END IF;
EXCEPTION WHEN OTHERS THEN
    -- pg_cron not permitted or unavailable; Vercel Cron (/api/cron/gdpr-purge) handles it.
    NULL;
END $$;
