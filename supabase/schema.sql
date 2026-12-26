-- ============================================================================
-- TRADYX PRODUCTION POSTGRESQL SCHEMA & ROW LEVEL SECURITY (supabase/schema.sql)
-- Execute this script in the Supabase SQL Editor (Dashboard -> SQL Editor).
-- Idempotent & safe for production multi-tenant deployment with thousands of users.
-- Includes Stripe billing columns, GDPR 30-day retention & purge, privilege-
-- escalation guards, immutable audit log, and strict RLS on all 9 tables.
-- ============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. UTILITY TRIGGER: AUTO-UPDATE updated_at TIMESTAMP
CREATE OR REPLACE FUNCTION public.tradyx_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

-- ============================================================================
-- TABLE 1: public.profiles (1:1 with auth.users)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    full_name TEXT,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin', 'pro_trader')),
    tier TEXT NOT NULL DEFAULT 'Free' CHECK (tier IN ('Free', 'Plus', 'Premium', 'Pro', 'VIP Quant')),
    base_currency_code TEXT NOT NULL DEFAULT 'EUR',
    monthly_budget NUMERIC(16, 2) NOT NULL DEFAULT 10000,
    max_risk_per_trade NUMERIC(14, 2) NOT NULL DEFAULT 200,
    max_risk_type TEXT NOT NULL DEFAULT 'FIXED' CHECK (max_risk_type IN ('PERCENT', 'FIXED')),
    prop_firm_shield_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    prop_firm_max_daily_loss_pct NUMERIC(5, 2) NOT NULL DEFAULT 4.00,
    prop_firm_account_size NUMERIC(16, 2) NOT NULL DEFAULT 100000,
    ulysses_strict_mode BOOLEAN NOT NULL DEFAULT FALSE,
    ulysses_loss_threshold INTEGER NOT NULL DEFAULT 2 CHECK (ulysses_loss_threshold BETWEEN 1 AND 10),
    preferred_market TEXT DEFAULT 'Crypto & Altcoins',
    diagnostic_profile JSONB,
    onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
    stripe_customer_id TEXT UNIQUE,
    stripe_subscription_id TEXT UNIQUE,
    stripe_price_id TEXT,
    subscription_status TEXT NOT NULL DEFAULT 'inactive',
    subscription_cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
    subscription_current_period_end TIMESTAMPTZ,
    last_logout_at TIMESTAMPTZ,
    deletion_scheduled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_deletion_scheduled
    ON public.profiles (deletion_scheduled_at)
    WHERE deletion_scheduled_at IS NOT NULL;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.tradyx_set_updated_at();

-- Prevent clients from modifying privileged role, tier, Stripe, or GDPR columns.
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

-- Auto-create profile row on Supabase Auth sign-up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (id, email, full_name, role)
    VALUES (
        NEW.id,
        COALESCE(NEW.email, ''),
        COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(COALESCE(NEW.email, ''), '@', 1)),
        CASE
            WHEN lower(COALESCE(NEW.email, '')) IN ('riccardosalvia2@gmail.com', 'admin@tradyx.ai') THEN 'admin'
            ELSE 'user'
        END
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- TABLE 2: public.trades (Trading Journal & Behavioral Telemetry)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.trades (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    asset_pair TEXT NOT NULL CHECK (char_length(asset_pair) BETWEEN 1 AND 32),
    direction TEXT NOT NULL CHECK (direction IN ('LONG', 'SHORT')),
    strategy TEXT,
    entry_price NUMERIC(18, 6),
    exit_price NUMERIC(18, 6),
    position_size NUMERIC(18, 6),
    pnl NUMERIC(18, 2) NOT NULL DEFAULT 0,
    roi NUMERIC(10, 4),
    risk_reward TEXT,
    fees NUMERIC(14, 4) DEFAULT 0,
    emotional_state TEXT DEFAULT 'Calm',
    psychology TEXT DEFAULT 'NEUTRAL',
    errors JSONB NOT NULL DEFAULT '[]'::jsonb,
    atlas_macro_context JSONB,
    notes TEXT,
    reasoning TEXT,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trades_user_created
    ON public.trades (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trades_user_active
    ON public.trades (user_id, is_deleted, created_at DESC);

DROP TRIGGER IF EXISTS trg_trades_updated_at ON public.trades;
CREATE TRIGGER trg_trades_updated_at
    BEFORE UPDATE ON public.trades
    FOR EACH ROW EXECUTE FUNCTION public.tradyx_set_updated_at();

-- ============================================================================
-- TABLE 3: public.watchlists (Custom Asset & ATLAS Country Hub Watchlists)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.watchlists (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT 'Principale' CHECK (char_length(name) BETWEEN 1 AND 80),
    symbols JSONB NOT NULL DEFAULT '[]'::jsonb,
    country_hubs JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_watchlists_user
    ON public.watchlists (user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_watchlists_updated_at ON public.watchlists;
CREATE TRIGGER trg_watchlists_updated_at
    BEFORE UPDATE ON public.watchlists
    FOR EACH ROW EXECUTE FUNCTION public.tradyx_set_updated_at();

-- ============================================================================
-- TABLE 4: public.price_alerts (Live Threshold Alerts)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.price_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL CHECK (char_length(symbol) BETWEEN 1 AND 32),
    target_price NUMERIC(18, 6) NOT NULL CHECK (target_price > 0),
    condition TEXT NOT NULL CHECK (condition IN ('ABOVE', 'BELOW')),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    triggered_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_price_alerts_user_active
    ON public.price_alerts (user_id, active, created_at DESC);

DROP TRIGGER IF EXISTS trg_price_alerts_updated_at ON public.price_alerts;
CREATE TRIGGER trg_price_alerts_updated_at
    BEFORE UPDATE ON public.price_alerts
    FOR EACH ROW EXECUTE FUNCTION public.tradyx_set_updated_at();

-- ============================================================================
-- TABLE 5: public.ulysses_sessions (Neuro-Behavioral Protocol & Cooldown Audit)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ulysses_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    trigger_reason TEXT NOT NULL,
    physiological_state TEXT,
    plan_compliance TEXT,
    procedural_action TEXT,
    cooldown_minutes INTEGER NOT NULL DEFAULT 25 CHECK (cooldown_minutes BETWEEN 0 AND 1440),
    unlocked BOOLEAN NOT NULL DEFAULT FALSE,
    unlocked_at TIMESTAMPTZ,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ulysses_sessions_user_created
    ON public.ulysses_sessions (user_id, created_at DESC);

-- ============================================================================
-- TABLE 6: public.strategies (Backtest Strategy Persistence)
-- ============================================================================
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

-- ============================================================================
-- TABLE 7: public.ai_sessions (AI Usage Telemetry — No Prompt Content Stored)
-- ============================================================================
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

-- ============================================================================
-- TABLE 8: public.stripe_events (Webhook Idempotency — Server Only)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.stripe_events (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- TABLE 9: public.audit_log (Immutable Append-Only Security Log — Server Only)
-- ============================================================================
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

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) — STRICT MULTI-TENANT ISOLATION ON ALL 9 TABLES
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watchlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ulysses_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.strategies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stripe_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

-- Profiles (explicit SELECT/INSERT/UPDATE; no direct client DELETE)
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

-- Trades
DROP POLICY IF EXISTS "Users can only access their own data" ON public.trades;
CREATE POLICY "Users can only access their own data"
    ON public.trades
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Watchlists
DROP POLICY IF EXISTS "Users can only access their own data" ON public.watchlists;
CREATE POLICY "Users can only access their own data"
    ON public.watchlists
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Price Alerts
DROP POLICY IF EXISTS "Users can only access their own data" ON public.price_alerts;
CREATE POLICY "Users can only access their own data"
    ON public.price_alerts
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Ulysses Protocol Sessions
DROP POLICY IF EXISTS "Users can only access their own data" ON public.ulysses_sessions;
CREATE POLICY "Users can only access their own data"
    ON public.ulysses_sessions
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Strategies
DROP POLICY IF EXISTS "Users can only access their own data" ON public.strategies;
CREATE POLICY "Users can only access their own data"
    ON public.strategies
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- AI Sessions (read-only for owner; writes happen server-side via service_role)
DROP POLICY IF EXISTS "Users can read their own AI usage" ON public.ai_sessions;
CREATE POLICY "Users can read their own AI usage"
    ON public.ai_sessions
    FOR SELECT
    USING (auth.uid() = user_id);

-- stripe_events & audit_log: intentionally NO client policies (service_role only).

-- ============================================================================
-- GDPR 30-DAY RETENTION PURGE FUNCTIONS & OPTIONAL pg_cron SCHEDULE
-- ============================================================================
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
    NULL;
END $$;

-- ============================================================================
-- REALTIME PUBLICATION (OPTIONAL: ENABLE LIVE SYNC FOR TRADES & ALERTS)
-- ============================================================================
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        BEGIN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.trades;
        EXCEPTION WHEN duplicate_object THEN NULL;
        END;
        BEGIN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.price_alerts;
        EXCEPTION WHEN duplicate_object THEN NULL;
        END;
    END IF;
END $$;
