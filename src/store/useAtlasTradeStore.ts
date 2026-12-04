// ============================================================================
// TRADYX SHARED ATLAS-TO-TRADE & WATCHLIST STORE
// (src/store/useAtlasTradeStore.ts)
// Persists watchlist in localStorage + bidirectional sync to Supabase
// `public.watchlists` (RLS-protected) and tracks `preselectedTradeAsset`.
// ============================================================================

import { create } from 'zustand';
import {
    supabase,
    isSupabaseConfigured,
    isValidUuid
} from '../services/authService';
import { recordNeuralEvent } from '../services/tradyxNeuralContext';

export interface PreselectedTradeAsset {
    symbol: string;
    name: string;
    assetClass: string;
    price?: number;
    currency?: string;
    sourceCountry?: string;
    direction?: 'LONG' | 'SHORT';
}

const WATCHLIST_STORAGE_KEY = 'tradyx_atlas_watchlist_v1';
const WATCHLIST_META_STORAGE_KEY = 'tradyx_atlas_watchlist_meta_v1';

function loadInitialWatchlist(): string[] {
    if (typeof window === 'undefined') return [];
    try {
        const raw = localStorage.getItem(WATCHLIST_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                return parsed
                    .map((s) => String(s).trim().toUpperCase())
                    .filter(Boolean);
            }
        }
    } catch {
        // Ignore storage errors
    }
    return [];
}

function loadInitialWatchlistMeta(): Record<string, PreselectedTradeAsset> {
    if (typeof window === 'undefined') return {};
    try {
        const raw = localStorage.getItem(WATCHLIST_META_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') return parsed;
        }
    } catch {
        // Ignore storage errors
    }
    return {};
}

function persistWatchlistLocally(
    symbols: string[],
    meta: Record<string, PreselectedTradeAsset>
): void {
    if (typeof window === 'undefined') return;
    try {
        localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(symbols));
        localStorage.setItem(WATCHLIST_META_STORAGE_KEY, JSON.stringify(meta));
    } catch {
        // Ignore storage errors
    }
}

async function syncWatchlistToSupabase(symbols: string[]): Promise<void> {
    if (!isSupabaseConfigured()) return;
    try {
        const { data: userData } = await supabase.auth.getUser();
        const uid = userData?.user?.id;
        if (!uid || !isValidUuid(uid)) return;

        const { data: existing } = await supabase
            .from('watchlists')
            .select('id')
            .eq('user_id', uid)
            .eq('is_default', true)
            .maybeSingle();

        if (existing?.id) {
            await supabase
                .from('watchlists')
                .update({ symbols })
                .eq('id', existing.id)
                .eq('user_id', uid);
        } else {
            await supabase.from('watchlists').insert([
                {
                    user_id: uid,
                    name: 'ATLAS Watchlist',
                    symbols,
                    country_hubs: [],
                    is_default: true
                }
            ]);
        }
    } catch (err) {
        console.warn('[Tradyx Watchlist] Cloud sync notice:', err);
    }
}

interface AtlasTradeStoreState {
    preselectedTradeAsset: PreselectedTradeAsset | null;
    watchlist: string[];
    watchlistMeta: Record<string, PreselectedTradeAsset>;
    setPreselectedTradeAsset: (asset: PreselectedTradeAsset | null) => void;
    clearPreselectedTradeAsset: () => void;
    toggleWatchlistSymbol: (
        symbol: string,
        meta?: Partial<PreselectedTradeAsset>
    ) => boolean;
    hydrateWatchlistFromCloud: (userId: string) => Promise<void>;
}

export const useAtlasTradeStore = create<AtlasTradeStoreState>((set, get) => ({
    preselectedTradeAsset: null,
    watchlist: loadInitialWatchlist(),
    watchlistMeta: loadInitialWatchlistMeta(),

    setPreselectedTradeAsset: (asset) => {
        set({ preselectedTradeAsset: asset });
    },

    clearPreselectedTradeAsset: () => {
        set({ preselectedTradeAsset: null });
    },

    toggleWatchlistSymbol: (symbol, meta) => {
        const clean = symbol.trim().toUpperCase();
        if (!clean) return false;

        const current = get().watchlist;
        const exists = current.includes(clean);
        const nextList = exists
            ? current.filter((s) => s !== clean)
            : [clean, ...current].slice(0, 40);

        const nextMeta = { ...get().watchlistMeta };
        if (!exists) {
            nextMeta[clean] = {
                symbol: clean,
                name: meta?.name || clean,
                assetClass: meta?.assetClass || 'MARKET',
                price: meta?.price,
                currency: meta?.currency,
                sourceCountry: meta?.sourceCountry
            };
        }

        set({ watchlist: nextList, watchlistMeta: nextMeta });
        persistWatchlistLocally(nextList, nextMeta);

        recordNeuralEvent(
            'WATCHLIST_UPDATE',
            exists
                ? `Rimosso ${clean} dalla Watchlist`
                : `Aggiunto ${clean}${meta?.sourceCountry ? ` (${meta.sourceCountry})` : ''} alla Watchlist da ATLAS`,
            { symbol: clean, added: !exists }
        );

        void syncWatchlistToSupabase(nextList);
        return !exists;
    },

    hydrateWatchlistFromCloud: async (userId: string) => {
        if (!isSupabaseConfigured() || !isValidUuid(userId)) return;
        try {
            const { data, error } = await supabase
                .from('watchlists')
                .select('symbols')
                .eq('user_id', userId)
                .eq('is_default', true)
                .maybeSingle();

            if (error || !data || !Array.isArray(data.symbols)) return;

            const cloudSymbols = data.symbols
                .map((s: unknown) => String(s).trim().toUpperCase())
                .filter(Boolean);
            const merged = Array.from(new Set([...cloudSymbols, ...get().watchlist])).slice(0, 40);
            set({ watchlist: merged });
            persistWatchlistLocally(merged, get().watchlistMeta);
        } catch {
            // Silent local-first fallback
        }
    }
}));
