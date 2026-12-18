// ============================================================================
// TRADYX UNIFIED 2-TIER OBSIDIAN GLASS TOP HEADER
// (src/components/layout/DesktopTopHeader.tsx)
// Tier 1: Compact • LIVE 1s Market Tape (S&P 500, NASDAQ, FTSE MIB, DAX, EUR/USD, GOLD, BTC)
// Tier 2 (Desktop >= 768px): TRADYX logo + 7 horizontal tabs + global search (105+ paesi) + quick icons
// ============================================================================

import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
    Search,
    X,
    Star,
    LogOut,
    User,
    MapPin,
    ArrowUpRight,
    Sparkles
} from 'lucide-react';
import { AppTab } from '../BottomNavBar';
import { TopGlobalTickerBar } from '../atlas/TopGlobalTickerBar';
import { GLOBAL_HUBS, UNIQUE_COUNTRIES_COUNT } from '../../data/globalHubs';
import { GlobalHub, AtlasLiveAsset } from '../../types/atlas';
import { buildGlobalBaselineAssets } from '../../services/atlasMarketService';
import { PreselectedTradeAsset } from '../../store/useAtlasTradeStore';

const NAV_LINKS: Array<{ id: AppTab; label: string }> = [
    { id: 'home', label: 'HOME' },
    { id: 'trade', label: 'TRADE' },
    { id: 'history', label: 'HISTORY' },
    { id: 'stats', label: 'STATS' },
    { id: 'wallet', label: 'WALLET' },
    { id: 'coach', label: 'COACH' },
    { id: 'atlas', label: 'ATLAS' }
];

const STATIC_SEARCH_ASSETS = buildGlobalBaselineAssets();

export interface DesktopTopHeaderProps {
    activeTab: AppTab;
    setActiveTab: (tab: AppTab) => void;
    watchlistCount: number;
    userName?: string;
    onSelectGlobalHub: (hub: GlobalHub) => void;
    onSelectGlobalAsset: (asset: PreselectedTradeAsset) => void;
    onTickerBarAssetClick: (asset: AtlasLiveAsset) => void;
    onOpenLogout: () => void;
}

export const DesktopTopHeader: React.FC<DesktopTopHeaderProps> = ({
    activeTab,
    setActiveTab,
    watchlistCount,
    userName,
    onSelectGlobalHub,
    onSelectGlobalAsset,
    onTickerBarAssetClick,
    onOpenLogout
}) => {
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
    const searchBoxRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const handleOutside = (e: MouseEvent) => {
            if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
                setIsSearchOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, []);

    const searchMatches = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) {
            return {
                hubs: GLOBAL_HUBS.filter((h) => h.isFlagship).slice(0, 6),
                assets: STATIC_SEARCH_ASSETS.slice(0, 4)
            };
        }
        const hubs = GLOBAL_HUBS.filter(
            (h) =>
                h.countryName.toLowerCase().includes(q) ||
                h.countryNameEn.toLowerCase().includes(q) ||
                h.city.toLowerCase().includes(q) ||
                h.iso2.toLowerCase() === q ||
                h.primaryIndex.symbol.toLowerCase().includes(q) ||
                h.exchangeCode.toLowerCase().includes(q)
        ).slice(0, 6);

        const assets = STATIC_SEARCH_ASSETS.filter(
            (a) =>
                a.symbol.toLowerCase().includes(q) ||
                a.name.toLowerCase().includes(q) ||
                a.category.toLowerCase().includes(q)
        ).slice(0, 5);

        return { hubs, assets };
    }, [searchQuery]);

    return (
        <div className="w-full sticky top-0 z-50 shrink-0">
            {/* TIER 1: Compact Live 1s Global Market Tape */}
            <TopGlobalTickerBar onSelectAsset={onTickerBarAssetClick} />

            {/* TIER 2: Institutional Obsidian Glass Desktop Navbar (>= 768px) */}
            <header className="hidden md:flex w-full h-14 px-4 lg:px-6 bg-[#111829]/90 backdrop-blur-2xl border-b border-white/[0.12] items-center justify-between gap-4 shadow-[0_8px_28px_rgba(0,0,0,0.36)]">
                {/* Left: TRADYX Logo + Subtitle */}
                <button
                    type="button"
                    onClick={() => setActiveTab('home')}
                    className="flex items-center gap-2.5 shrink-0 cursor-pointer group text-left"
                >
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#F59E0B]/25 via-[#131B2E] to-[#FACC15]/20 border border-[#F59E0B]/50 flex items-center justify-center shadow-[0_0_18px_rgba(245,158,11,0.22)] group-hover:border-[#FACC15]/85 transition">
                        <span className="font-sans font-black text-sm text-[#FACC15] tracking-tighter">
                            T
                        </span>
                    </div>
                    <div className="leading-tight">
                        <div className="flex items-center gap-1.5">
                            <span className="font-sans font-black text-sm tracking-[0.14em] text-white">
                                TRADYX
                            </span>
                            <span className="hidden xl:inline-block w-1 h-1 rounded-full bg-[#F59E0B]" />
                            <span className="hidden xl:inline-block text-[9px] font-mono font-bold tracking-wider uppercase text-slate-300">
                                ATLAS • GLOBAL MACRO INTELLIGENCE
                            </span>
                        </div>
                        <span className="xl:hidden block text-[8px] font-mono font-bold tracking-wider uppercase text-slate-400">
                            ATLAS • MACRO TERMINAL
                        </span>
                    </div>
                </button>

                {/* Center: Horizontal Navigation Links */}
                <nav
                    className="flex items-center gap-1 lg:gap-1.5 h-full"
                    aria-label="Desktop Main Navigation"
                >
                    {NAV_LINKS.map((link) => {
                        const isActive = activeTab === link.id;
                        const isAtlasLink = link.id === 'atlas';
                        return (
                            <button
                                key={link.id}
                                type="button"
                                onClick={() => {
                                    setActiveTab(link.id);
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className={`relative h-full px-2.5 lg:px-3.5 inline-flex items-center text-[11px] font-mono tracking-wider transition-colors cursor-pointer ${
                                    isActive
                                        ? isAtlasLink
                                            ? 'text-[#FACC15] font-black'
                                            : 'text-[#F59E0B] font-black'
                                        : 'text-slate-300 hover:text-white font-semibold'
                                }`}
                            >
                                <span>{link.label}</span>
                                {isActive && (
                                    <span
                                        className={`absolute bottom-0 inset-x-2 h-[2px] rounded-full ${
                                            isAtlasLink
                                                ? 'bg-[#FACC15] shadow-[0_0_10px_#FACC15]'
                                                : 'bg-[#F59E0B] shadow-[0_0_10px_#F59E0B]'
                                        }`}
                                    />
                                )}
                            </button>
                        );
                    })}
                </nav>

                {/* Right: Global Search + Quick Icons */}
                <div className="flex items-center gap-2 shrink-0">
                    <div ref={searchBoxRef} className="relative w-44 lg:w-64 xl:w-72">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={searchQuery}
                            onFocus={() => setIsSearchOpen(true)}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setIsSearchOpen(true);
                            }}
                            placeholder={`Cerca paese, città o asset (${UNIQUE_COUNTRIES_COUNT}+ paesi)...`}
                            className="w-full h-9 pl-8 pr-7 rounded-xl bg-[#161F30]/90 border border-white/15 focus:border-[#F59E0B]/75 text-[11px] text-white placeholder-slate-300/75 outline-none transition font-sans"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-300 hover:text-white cursor-pointer"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}

                        {isSearchOpen && (
                            <div className="absolute right-0 mt-2 w-80 max-h-96 overflow-y-auto rounded-2xl bg-[#0F172A]/95 backdrop-blur-2xl border border-white/15 shadow-[0_16px_48px_rgba(0,0,0,0.7)] divide-y divide-white/[0.08] z-50">
                                {searchMatches.hubs.length > 0 && (
                                    <div className="p-2 space-y-0.5">
                                        <div className="px-2 py-1 text-[9px] font-mono uppercase tracking-wider text-slate-400">
                                            Paesi &amp; Hub ATLAS ({UNIQUE_COUNTRIES_COUNT}+)
                                        </div>
                                        {searchMatches.hubs.map((hub) => (
                                            <button
                                                key={hub.id}
                                                type="button"
                                                onClick={() => {
                                                    setIsSearchOpen(false);
                                                    setSearchQuery('');
                                                    onSelectGlobalHub(hub);
                                                }}
                                                className="w-full px-2.5 py-2 rounded-xl hover:bg-white/[0.06] transition flex items-center justify-between gap-2 text-left cursor-pointer"
                                            >
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="text-base">{hub.flag}</span>
                                                    <div className="min-w-0">
                                                        <div className="text-xs font-bold text-white truncate">
                                                            {hub.countryName}
                                                        </div>
                                                        <div className="text-[10px] font-mono text-slate-400 truncate flex items-center gap-1">
                                                            <MapPin className="w-2.5 h-2.5 text-[#FACC15]" />
                                                            <span>
                                                                {hub.city} · {hub.primaryIndex.symbol}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-mono font-bold bg-[#10B981]/15 text-[#10B981]">
                                                    • LIVE
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {searchMatches.assets.length > 0 && (
                                    <div className="p-2 space-y-0.5">
                                        <div className="px-2 py-1 text-[9px] font-mono uppercase tracking-wider text-slate-400">
                                            Asset &amp; Mercati Rapidi
                                        </div>
                                        {searchMatches.assets.map((asset) => (
                                            <button
                                                key={asset.id}
                                                type="button"
                                                onClick={() => {
                                                    setIsSearchOpen(false);
                                                    setSearchQuery('');
                                                    onSelectGlobalAsset({
                                                        symbol: asset.symbol,
                                                        name: asset.name,
                                                        assetClass: asset.category,
                                                        price: asset.price,
                                                        currency: asset.unit
                                                    });
                                                }}
                                                className="w-full px-2.5 py-1.5 rounded-xl hover:bg-white/[0.06] transition flex items-center justify-between gap-2 text-left cursor-pointer font-mono"
                                            >
                                                <div className="min-w-0">
                                                    <span className="text-xs font-black text-white">
                                                        {asset.symbol}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400 ml-2 truncate">
                                                        {asset.name}
                                                    </span>
                                                </div>
                                                <ArrowUpRight className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {searchMatches.hubs.length === 0 &&
                                    searchMatches.assets.length === 0 && (
                                        <div className="p-5 text-center text-xs font-mono text-slate-400">
                                            Nessun risultato per &quot;{searchQuery}&quot;
                                        </div>
                                    )}
                            </div>
                        )}
                    </div>

                    {/* Quick Watchlist Button */}
                    <button
                        type="button"
                        onClick={() => setActiveTab('home')}
                        title="Watchlist salvata"
                        className="relative w-9 h-9 rounded-xl bg-[#101726]/90 hover:bg-white/[0.1] border border-white/15 hover:border-[#FACC15]/50 text-slate-200 hover:text-[#FACC15] flex items-center justify-center transition cursor-pointer"
                    >
                        <Star className="w-4 h-4" />
                        {watchlistCount > 0 && (
                            <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#FACC15] text-[#050A08] text-[9px] font-mono font-black flex items-center justify-center">
                                {watchlistCount}
                            </span>
                        )}
                    </button>

                    {/* Quick AI Coach Trigger */}
                    <button
                        type="button"
                        onClick={() => setActiveTab('coach')}
                        title="Apri Tradyx AI Copilot"
                        className="w-9 h-9 rounded-xl bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 border border-[#F59E0B]/45 text-[#FACC15] flex items-center justify-center transition cursor-pointer"
                    >
                        <Sparkles className="w-4 h-4" />
                    </button>

                    {/* Profile / Logout Pill */}
                    <button
                        type="button"
                        onClick={onOpenLogout}
                        title={userName ? `Profilo ${userName} / Esci` : 'Profilo / Esci'}
                        className="h-9 px-3 rounded-xl bg-[#131B2E]/90 hover:bg-white/[0.1] border border-white/[0.12] hover:border-rose-400/50 text-[10px] font-mono font-bold text-slate-100 hover:text-white inline-flex items-center gap-1.5 transition cursor-pointer active:scale-95"
                    >
                        <User className="w-3.5 h-3.5 text-[#FACC15]" />
                        <span className="hidden lg:inline">Profilo</span>
                        <LogOut className="w-3.5 h-3.5 text-rose-400" />
                    </button>
                </div>
            </header>
        </div>
    );
};

export default DesktopTopHeader;
