// ============================================================================
// TRADYX TOP BAR (src/components/layout/DesktopTopHeader.tsx)
// Price tape on every width; from 768px also logo, 7 sections, search,
// currency, watchlist, Coach and profile.
// ============================================================================

import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
    Search,
    X,
    Star,
    User,
    Sparkles
} from 'lucide-react';
import { AppTab } from '../BottomNavBar';
import { TopGlobalTickerBar } from '../atlas/TopGlobalTickerBar';
import { GLOBAL_HUBS } from '../../data/globalHubs';
import { GlobalHub, AtlasLiveAsset } from '../../types/atlas';
import { buildGlobalBaselineAssets } from '../../services/atlasMarketService';
import { PreselectedTradeAsset } from '../../store/useAtlasTradeStore';
import { CurrencySelector } from '../ui/CurrencySelector';

const NAV_LINKS: Array<{ id: AppTab; label: string }> = [
    { id: 'home', label: 'Home' },
    { id: 'trade', label: 'Trade' },
    { id: 'history', label: 'History' },
    { id: 'stats', label: 'Stats' },
    { id: 'wallet', label: 'Wallet' },
    { id: 'coach', label: 'Coach' },
    { id: 'atlas', label: 'Atlas' }
];

const STATIC_SEARCH_ASSETS = buildGlobalBaselineAssets();

const ICON_BUTTON =
    'relative w-10 h-10 rounded-xl bg-surface hover:bg-raised text-text inline-flex items-center justify-center transition-colors cursor-pointer shrink-0';

export const TradyxLogo: React.FC<{ onClick: () => void; iconOnlyOnTablet?: boolean }> = ({
    onClick,
    iconOnlyOnTablet = false
}) => (
    <button
        type="button"
        onClick={onClick}
        aria-label="TradyX, vai alla Home"
        className="min-h-[44px] inline-flex items-center gap-2.5 shrink-0 cursor-pointer rounded-lg"
    >
        <span className="w-8 h-8 rounded-[10px] bg-[linear-gradient(140deg,#5b86ff,#2447d8)] text-white text-[17px] font-bold inline-flex items-center justify-center">
            T
        </span>
        <span
            className={`text-[17px] font-semibold tracking-tight text-text ${
                iconOnlyOnTablet ? 'md:hidden lg:inline' : ''
            }`}
        >
            TradyX
        </span>
    </button>
);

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
    const searchInputRef = useRef<HTMLInputElement | null>(null);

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
            <TopGlobalTickerBar onSelectAsset={onTickerBarAssetClick} />

            <header className="hidden md:block relative z-50 w-full bg-bg border-b border-line px-4 lg:px-6">
                <div className="relative w-full max-w-[1328px] h-[68px] mx-auto flex items-center justify-between gap-3">
                    <TradyxLogo onClick={() => setActiveTab('home')} iconOnlyOnTablet />

                    <nav className="flex items-center shrink-0 xl:ml-3" aria-label="Sezioni">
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
                                    aria-current={isActive ? 'page' : undefined}
                                    className={`h-9 px-2 lg:px-2.5 xl:px-3 rounded-[10px] text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                        isActive
                                            ? 'nav-active font-semibold'
                                            : 'text-muted hover:text-text'
                                    }`}
                                >
                                    {link.label}
                                </button>
                            );
                        })}
                    </nav>

                    <div className="flex items-center justify-end gap-2 min-w-0 flex-1">
                        {/* Search: a field from 1024px, a button that opens the field below */}
                        <div
                            ref={searchBoxRef}
                            className="lg:relative lg:flex-1 lg:min-w-0 lg:max-w-[264px]"
                            onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                    setIsSearchOpen(false);
                                    searchInputRef.current?.blur();
                                }
                            }}
                        >
                            <button
                                type="button"
                                onClick={() => {
                                    setIsSearchOpen(true);
                                    requestAnimationFrame(() => searchInputRef.current?.focus());
                                }}
                                aria-label="Cerca paese, città o asset"
                                className={`${ICON_BUTTON} lg:hidden`}
                            >
                                <Search className="w-[18px] h-[18px]" />
                            </button>

                            <div
                                className={`${
                                    isSearchOpen
                                        ? 'absolute inset-x-0 top-0 h-full bg-bg flex items-center'
                                        : 'hidden'
                                } z-10 lg:static lg:block lg:h-auto lg:bg-transparent`}
                            >
                                <div className="relative w-full">
                                    <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        ref={searchInputRef}
                                        type="text"
                                        value={searchQuery}
                                        onFocus={() => setIsSearchOpen(true)}
                                        onChange={(e) => {
                                            setSearchQuery(e.target.value);
                                            setIsSearchOpen(true);
                                        }}
                                        placeholder="Cerca paese, città o asset"
                                        aria-label="Cerca paese, città o asset"
                                        className="w-full min-w-0 h-10 pl-10 pr-9 rounded-xl bg-surface text-sm text-text placeholder:text-muted truncate"
                                    />
                                    {(searchQuery || isSearchOpen) && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setSearchQuery('');
                                                if (!searchQuery) setIsSearchOpen(false);
                                            }}
                                            aria-label={
                                                searchQuery ? 'Cancella ricerca' : 'Chiudi ricerca'
                                            }
                                            className="absolute right-0 top-0 w-9 h-10 text-muted hover:text-text inline-flex items-center justify-center cursor-pointer"
                                        >
                                            <X className="w-4 h-4" />
                                        </button>
                                    )}
                                </div>
                            </div>

                            {isSearchOpen && (
                                <div className="absolute right-0 top-[60px] lg:top-12 w-full lg:w-[340px] max-h-[420px] overflow-y-auto rounded-2xl bg-surface border border-line p-2 z-20">
                                    {searchMatches.hubs.length > 0 && (
                                        <>
                                            <h3 className="px-3 pt-2 pb-1 text-xs text-muted">
                                                Paesi e borse
                                            </h3>
                                            {searchMatches.hubs.map((hub) => (
                                                <button
                                                    key={hub.id}
                                                    type="button"
                                                    onClick={() => {
                                                        setIsSearchOpen(false);
                                                        setSearchQuery('');
                                                        onSelectGlobalHub(hub);
                                                    }}
                                                    className="w-full px-3 py-2 rounded-xl hover:bg-raised transition-colors flex items-center gap-3 text-left cursor-pointer"
                                                >
                                                    <span className="text-base" aria-hidden="true">
                                                        {hub.flag}
                                                    </span>
                                                    <span className="min-w-0">
                                                        <span className="block text-sm font-medium text-text truncate">
                                                            {hub.countryName}
                                                        </span>
                                                        <span className="block text-xs text-muted truncate">
                                                            {hub.city}, {hub.primaryIndex.symbol}
                                                        </span>
                                                    </span>
                                                </button>
                                            ))}
                                        </>
                                    )}

                                    {searchMatches.assets.length > 0 && (
                                        <>
                                            <h3 className="px-3 pt-3 pb-1 text-xs text-muted">
                                                Asset
                                            </h3>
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
                                                    className="w-full px-3 py-2 rounded-xl hover:bg-raised transition-colors flex items-baseline gap-2 text-left cursor-pointer"
                                                >
                                                    <span className="text-sm font-medium text-text shrink-0">
                                                        {asset.symbol}
                                                    </span>
                                                    <span className="text-xs text-muted truncate">
                                                        {asset.name}
                                                    </span>
                                                </button>
                                            ))}
                                        </>
                                    )}

                                    {searchMatches.hubs.length === 0 &&
                                        searchMatches.assets.length === 0 && (
                                            <p className="p-5 text-center text-sm text-muted">
                                                Nessun risultato per &quot;{searchQuery}&quot;
                                            </p>
                                        )}
                                </div>
                            )}
                        </div>

                        <CurrencySelector />

                        <button
                            type="button"
                            onClick={() => setActiveTab('home')}
                            title="Watchlist"
                            aria-label={`Watchlist, ${watchlistCount} salvati`}
                            className={ICON_BUTTON}
                        >
                            <Star className="w-[18px] h-[18px]" />
                            {watchlistCount > 0 && (
                                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-on-primary text-[11px] font-semibold tabular-nums inline-flex items-center justify-center">
                                    {watchlistCount}
                                </span>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab('coach')}
                            title="Coach"
                            aria-label="Apri Coach"
                            className={ICON_BUTTON}
                        >
                            <Sparkles className="w-[18px] h-[18px]" />
                        </button>

                        <button
                            type="button"
                            onClick={onOpenProfile}
                            title={userName ? `Profilo di ${userName}` : 'Profilo'}
                            aria-label="Profilo e impostazioni"
                            className="h-10 w-10 lg:w-auto lg:px-3.5 rounded-xl bg-surface hover:bg-raised text-sm font-medium text-text inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0"
                        >
                            <User className="w-4 h-4" />
                            <span className="hidden lg:inline">Profilo</span>
                        </button>
                    </div>
                </div>
            </header>
        </div>
    );
};

export default DesktopTopHeader;
