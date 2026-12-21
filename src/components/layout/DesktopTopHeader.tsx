// ============================================================================
// TRADYX UNIFIED 2-TIER OBSIDIAN GLASS TOP HEADER
// (src/components/layout/DesktopTopHeader.tsx)
// Tier 1: Compact • LIVE 1s Market Tape (S&P 500, NASDAQ, FTSE MIB, DAX, EUR/USD, GOLD, BTC)
// Tier 2 (Desktop >= 768px): TRADYX • ATLAS logo + 7 tabs + flexible search + unclipped right controls
// ============================================================================

import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
    Search,
    X,
    Star,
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
import { CurrencySelector } from '../ui/CurrencySelector';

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
    onOpenProfile: () => void;
}

export const DesktopTopHeader: React.FC<DesktopTopHeaderProps> = ({
    activeTab,
    setActiveTab,
    watchlistCount,
    userName,
    onSelectGlobalHub,
    onSelectGlobalAsset,
    onTickerBarAssetClick,
    onOpenProfile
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
            <header className="hidden md:flex w-full h-14 px-3 lg:px-5 bg-[#0A0F1A]/94 backdrop-blur-2xl border-b border-white/[0.1] items-center justify-between gap-3 lg:gap-4 shadow-[0_8px_28px_rgba(0,0,0,0.4)] overflow-x-clip">
                {/* Left: TRADYX • ATLAS Logo (Compact & Unclippable) */}
                <button
                    type="button"
                    onClick={() => setActiveTab('home')}
                    className="flex items-center gap-2.5 shrink-0 cursor-pointer group text-left"
                >
                    <div className="w-8 h-8 rounded-lg bg-[#0D1422] border border-[#10B981]/35 flex items-center justify-center shadow-[0_0_16px_rgba(16,185,129,0.16)] group-hover:border-[#10B981]/70 transition shrink-0">
                        <span className="font-sans font-black text-sm text-[#10B981] tracking-tighter">
                            T
                        </span>
                    </div>
                    <div className="leading-tight shrink-0">
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                            <span className="font-sans font-black text-xs lg:text-[13px] tracking-[0.14em] text-white">
                                TRADYX
                            </span>
                            <span className="text-[10px] text-slate-400">•</span>
                            <span className="font-sans font-extrabold text-xs lg:text-[13px] tracking-[0.12em] text-slate-200">
                                ATLAS
                            </span>
                        </div>
                        <span className="block text-[8px] font-mono font-semibold tracking-[0.12em] uppercase text-slate-400 whitespace-nowrap">
                            GLOBAL MACRO INTELLIGENCE
                        </span>
                    </div>
                </button>

                {/* Center: Horizontal Navigation Links */}
                <nav
                    className="flex items-center gap-0.5 lg:gap-1 h-full shrink-0"
                    aria-label="Desktop Main Navigation"
                >
                    {NAV_LINKS.map((link) => {
                        const isActive = activeTab === link.id;
                        return (
                            <button
                                key={link.id}
                                type="button"
                                onClick={() => {
                                    setActiveTab(link.id);
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className={`relative px-2 lg:px-2.5 xl:px-3 py-1.5 rounded-lg inline-flex items-center text-[11px] font-mono tracking-wider transition-all cursor-pointer border whitespace-nowrap ${
                                    isActive
                                        ? 'bg-[#F59E0B]/15 border-[#F59E0B]/65 text-[#FACC15] font-black shadow-[0_0_16px_rgba(245,158,11,0.16)]'
                                        : 'border-transparent text-slate-300 hover:text-white hover:bg-white/[0.04] font-semibold'
                                }`}
                            >
                                <span>{link.label}</span>
                            </button>
                        );
                    })}
                </nav>

                {/* Right: Flexible Global Search + Fixed Unclipped Action Controls */}
                <div className="flex items-center justify-end gap-1.5 lg:gap-2 min-w-0 flex-1">
                    {/* Search bar shrinks smoothly so Profilo & controls never clip at 1280px–1440px+ */}
                    <div
                        ref={searchBoxRef}
                        className="relative min-w-0 flex-1 max-w-[270px] xl:max-w-[310px]"
                    >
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
                            className="w-full min-w-0 h-9 pl-8 pr-7 rounded-xl bg-[#0D1320]/95 border border-slate-400/18 focus:border-[#F59E0B]/70 text-[11px] text-white placeholder-slate-400 outline-none transition font-sans truncate"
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
                            <div className="absolute right-0 mt-2 w-80 max-h-96 overflow-y-auto rounded-2xl bg-[#0B101B]/98 backdrop-blur-2xl border border-slate-400/20 shadow-[0_16px_48px_rgba(0,0,0,0.75)] divide-y divide-white/[0.08] z-50">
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

                    {/* Fixed Right Controls Cluster (shrink-0 -> NEVER clipped) */}
                    <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
                        {/* Global Preferred Currency Selector (EUR, USD, GBP, CHF, JPY + Custom ISO 4217) */}
                        <CurrencySelector />

                        {/* Quick Watchlist Button */}
                        <button
                            type="button"
                            onClick={() => setActiveTab('home')}
                            title="Watchlist salvata"
                            className="relative w-9 h-9 rounded-xl bg-[#0D1320]/90 hover:bg-white/[0.08] border border-slate-400/18 hover:border-[#FACC15]/50 text-slate-300 hover:text-[#FACC15] flex items-center justify-center transition cursor-pointer shrink-0"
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
                            className="w-9 h-9 rounded-xl bg-[#0D1320]/90 hover:bg-[#F59E0B]/15 border border-slate-400/18 hover:border-[#F59E0B]/55 text-slate-200 hover:text-[#FACC15] flex items-center justify-center transition cursor-pointer shrink-0"
                        >
                            <Sparkles className="w-4 h-4" />
                        </button>

                        {/* Profilo Button -> Opens full PROFILE & PROTOCOL SETTINGS modal */}
                        <button
                            type="button"
                            onClick={onOpenProfile}
                            title={
                                userName
                                    ? `Profilo & Protocollo (${userName})`
                                    : 'Profilo & Protocollo'
                            }
                            className="h-9 px-3 rounded-xl bg-[#0D1320]/95 hover:bg-white/[0.09] border border-slate-400/20 hover:border-[#10B981]/60 text-xs font-medium text-slate-100 hover:text-white inline-flex items-center gap-1.5 transition cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
                        >
                            <User className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                            <span>Profilo</span>
                        </button>
                    </div>
                </div>
            </header>
        </div>
    );
};

export default DesktopTopHeader;
