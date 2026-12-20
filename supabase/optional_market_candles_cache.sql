-- ============================================================================
-- OPTIONAL STANDALONE TABLE: MARKET CANDLES CACHE (NO AUTH / RLS IMPACT)
-- Run optionally in Supabase SQL Editor to persist 1D/1W/1M/ALL candles in DB
-- so historical series are downloaded once and served at zero API cost.
-- Does NOT alter any existing user, profile, trade, or RLS table.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.market_candles_cache (
    cache_key TEXT PRIMARY KEY,
    symbol TEXT NOT NULL,
    interval TEXT NOT NULL,
    source TEXT NOT NULL,
    is_live BOOLEAN NOT NULL DEFAULT TRUE,
    candles_json JSONB NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_market_candles_cache_symbol_interval
    ON public.market_candles_cache (symbol, interval);

CREATE INDEX IF NOT EXISTS idx_market_candles_cache_expires_at
    ON public.market_candles_cache (expires_at);
