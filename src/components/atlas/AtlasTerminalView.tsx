// ============================================================================
// TRADYX ATLAS — 3-COLUMN BALANCED OBSIDIAN GLASS TERMINAL ORCHESTRATOR
// (src/components/atlas/AtlasTerminalView.tsx)
// Desktop (lg+): Collapsible Left Directory (105+ Paesi) | Center 3D Globe | Right 4-Tab Country Panel
// Mobile (< lg): Full-screen 3D Globe + floating search/directory; country drawer opens full-screen
// ============================================================================

import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
    Globe,
    Search,
    X,
    MapPin,
    ChevronRight,
    PanelLeftClose,
    PanelLeftOpen,
    PanelRightOpen
} from 'lucide-react';
import { GLOBAL_HUBS, UNIQUE_COUNTRIES_COUNT, getExchangeStatus } from '../../data/globalHubs';
import { GlobalHub, AtlasLiveAsset } from '../../types/atlas';
import { WatchlistAsset } from '../../types/market';
import {
    buildGlobalBaselineAssets,
    buildCountryLocalAssets,
    toTradyxWatchlistAsset
} from '../../services/atlasMarketService';
import { GlobeView } from './GlobeView';
import { TopGlobalTickerBar } from './TopGlobalTickerBar';
import { CountryDrawer } from './CountryDrawer';
import { TradingViewChartModal } from '../TradingViewChartModal';
import { AtlasInlineTradeModal } from './AtlasInlineTradeModal';
import { useNeuralTelemetryStore } from '../../services/tradyxNeuralContext';
import { PreselectedTradeAsset } from '../../store/useAtlasTradeStore';

type DirectoryFilter = 'ALL' | 'G10' | 'EMERGING';

const G10_ISO2 = new Set([
    'US',
    'GB',
    'DE',
    'FR',
    'IT',
    'JP',
    'CA',
    'CH',
    'NL',
    'SE',
    'BE'
]);

const DIRECTORY_FILTERS: Array<{ id: DirectoryFilter; label: string }> = [
    { id: 'ALL', label: 'Tutti' },
    { id: 'G10', label: 'G10' },
    { id: 'EMERGING', label: 'Emergenti' }
];

const STATIC_GLOBAL_LOOKUP = buildGlobalBaselineAssets();

function getDefaultItalyHub(): GlobalHub | null {
    return (
        GLOBAL_HUBS.find((h) => h.iso2 === 'IT') ||
        GLOBAL_HUBS.find((h) => h.isFlagship) ||
        GLOBAL_HUBS[0] ||
        null
    );
}

interface AtlasTerminalViewProps {
    onNavigateToTrade?: (symbol?: string) => void;
    onTradeFromAtlas?: (asset: PreselectedTradeAsset) => void;
    watchlist?: string[];
    onToggleWatchlist?: (symbol: string, meta?: Partial<PreselectedTradeAsset>) => boolean;
    onAskTradyxAI?: (prompt: string, source: string) => void;
    externalSelectedHub?: GlobalHub | null;
    hideInternalTicker?: boolean;
}

export const AtlasTerminalView: React.FC<AtlasTerminalViewProps> = ({
    onNavigateToTrade,
    onTradeFromAtlas,
    watchlist = [],
    onToggleWatchlist,
    onAskTradyxAI,
    externalSelectedHub,
    hideInternalTicker = false
}) => {
    const [isDesktop, setIsDesktop] = useState<boolean>(() =>
        typeof window !== 'undefined' ? window.innerWidth >= 1024 : false
    );

    const [selectedHub, setSelectedHub] = useState<GlobalHub | null>(() => {
        if (externalSelectedHub) return externalSelectedHub;
        return getDefaultItalyHub();
    });

    const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(() => {
        if (externalSelectedHub) return true;
        return typeof window !== 'undefined' ? window.innerWidth >= 1024 : false;
    });

    const [isDirectoryOpen, setIsDirectoryOpen] = useState<boolean>(true);
    const [directoryFilter, setDirectoryFilter] = useState<DirectoryFilter>('ALL');
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [isMobileSearchOpen, setIsMobileSearchOpen] = useState<boolean>(false);
    const [chartAsset, setChartAsset] = useState<WatchlistAsset | null>(null);
    const [inlineTradeAsset, setInlineTradeAsset] = useState<AtlasLiveAsset | null>(null);

    useEffect(() => {
        const handleResize = () => setIsDesktop(window.innerWidth >= 1024);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // Sync when user selects a country from the unified top global search bar
    useEffect(() => {
        if (externalSelectedHub) {
            setSelectedHub(externalSelectedHub);
            setIsDrawerOpen(true);
            useNeuralTelemetryStore.getState().setActiveAtlasHub(externalSelectedHub);
        }
    }, [externalSelectedHub]);

    const filteredHubs = useMemo(() => {
        const byGroup =
            directoryFilter === 'ALL'
                ? GLOBAL_HUBS
                : directoryFilter === 'G10'
                ? GLOBAL_HUBS.filter((h) => G10_ISO2.has(h.iso2))
                : GLOBAL_HUBS.filter((h) => !G10_ISO2.has(h.iso2));

        const q = searchQuery.trim().toLowerCase();
        if (!q) return byGroup;

        return byGroup.filter(
            (h) =>
                h.countryName.toLowerCase().includes(q) ||
                h.countryNameEn.toLowerCase().includes(q) ||
                h.city.toLowerCase().includes(q) ||
                h.iso2.toLowerCase() === q ||
                h.iso3.toLowerCase() === q ||
                h.exchangeCode.toLowerCase().includes(q) ||
                h.primaryIndex.symbol.toLowerCase().includes(q)
        );
    }, [directoryFilter, searchQuery]);

    const handleSelectHub = useCallback((hub: GlobalHub) => {
        setSelectedHub(hub);
        setIsDrawerOpen(true);
        setIsMobileSearchOpen(false);
        useNeuralTelemetryStore.getState().setActiveAtlasHub(hub);
    }, []);

    const handleCloseHub = useCallback(() => {
        // Keep selectedHub preserved so the user can reopen the right panel with 1 click
        setIsDrawerOpen(false);
    }, []);

    const handleOpenAssetChart = useCallback((asset: AtlasLiveAsset) => {
        setChartAsset(toTradyxWatchlistAsset(asset));
        useNeuralTelemetryStore.getState().setLastViewedTicker(asset.symbol);
    }, []);

    const handleTickerClick = useCallback(
        (tickerSymbol: string) => {
            const clean = tickerSymbol.trim().toUpperCase();
            useNeuralTelemetryStore.getState().setLastViewedTicker(clean);
            const localPool = selectedHub ? buildCountryLocalAssets(selectedHub) : [];
            const match =
                localPool.find((a) => a.symbol.toUpperCase() === clean) ||
                STATIC_GLOBAL_LOOKUP.find(
                    (a) =>
                        a.symbol.toUpperCase() === clean ||
                        a.symbol.toUpperCase().replace('/', '') === clean.replace('/', '')
                );

            if (match) {
                setChartAsset(toTradyxWatchlistAsset(match));
                return;
            }

            const synthetic: AtlasLiveAsset = {
                id: `sym-${clean}`,
                symbol: clean,
                name: `${clean} · Global Market Quote`,
                category: clean.includes('/') ? 'FOREX' : 'STOCKS',
                price: 100.0,
                prevPrice: 99.6,
                bid: 99.97,
                ask: 100.03,
                dayLow: 98.8,
                dayHigh: 101.2,
                changePct: 0.4,
                changePts: 0.4,
                flash: null,
                decimals: 2,
                sparkline: [98.4, 98.9, 99.1, 99.5, 99.3, 99.8, 100.0],
                source: 'live_engine'
            };
            setChartAsset(toTradyxWatchlistAsset(synthetic));
        },
        [selectedHub]
    );

    const hideGlobeOnMobileOverlay = !isDesktop && isDrawerOpen && selectedHub !== null;

    return (
        <div
            className={`relative w-full ${
                hideInternalTicker
                    ? 'h-[calc(100dvh-2.25rem)] md:h-[calc(100dvh-5.75rem)]'
                    : 'h-[100dvh]'
            } bg-[#0B101B] overflow-hidden select-none flex flex-col`}
        >
            {/* Optional standalone ticker bar if AtlasTerminalView is mounted outside MobileAppLayout */}
            {!hideInternalTicker && !hideGlobeOnMobileOverlay && (
                <TopGlobalTickerBar onSelectAsset={handleOpenAssetChart} />
            )}

            {/* =============================================================== */}
            {/* MAIN 3-COLUMN BALANCED DESKTOP WORKSPACE / FULLSCREEN MOBILE    */}
            {/* =============================================================== */}
            <div className="relative flex-1 min-h-0 w-full flex overflow-hidden">
                {/* COLUMN 1 (LEFT — DESKTOP): COLLAPSIBLE OBSIDIAN GLASS ATLAS DIRECTORY */}
                {isDesktop && isDirectoryOpen && (
                    <aside className="w-[268px] xl:w-[292px] shrink-0 h-full p-3 pr-0 z-20 flex flex-col">
                        <div className="w-full h-full rounded-xl bg-[#131B2E]/85 backdrop-blur-xl border border-white/[0.12] shadow-[0_10px_32px_rgba(0,0,0,0.38)] flex flex-col overflow-hidden">
                            {/* Directory Header */}
                            <div className="p-3 border-b border-white/15 space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <Globe className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
                                        <span className="text-[11px] font-mono font-black tracking-wider text-white truncate">
                                            ATLAS DIRECTORY
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded-md bg-white/[0.06] text-[9px] font-mono font-bold text-slate-300">
                                            {UNIQUE_COUNTRIES_COUNT}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsDirectoryOpen(false)}
                                        title="Comprimi Directory"
                                        className="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-slate-400 hover:text-white flex items-center justify-center transition cursor-pointer"
                                    >
                                        <PanelLeftClose className="w-3.5 h-3.5" />
                                    </button>
                                </div>

                                {/* Filter Pills: Tutti | G10 | Emergenti */}
                                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-900/60 border border-white/15 font-mono">
                                    {DIRECTORY_FILTERS.map((f) => (
                                        <button
                                            key={f.id}
                                            type="button"
                                            onClick={() => setDirectoryFilter(f.id)}
                                            className={`py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                                                directoryFilter === f.id
                                                    ? 'bg-[#F59E0B] text-[#0B0F19] font-black'
                                                    : 'text-slate-300 hover:text-white'
                                            }`}
                                        >
                                            {f.label}
                                        </button>
                                    ))}
                                </div>

                                {/* Quick Filter Input */}
                                <div className="relative">
                                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        type="text"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="Filtra paese o città..."
                                        className="w-full h-8 pl-8 pr-7 rounded-xl bg-[#0B1324]/90 border border-white/15 focus:border-[#10B981]/75 text-[11px] text-white placeholder-slate-400 outline-none font-sans"
                                    />
                                    {searchQuery && (
                                        <button
                                            type="button"
                                            onClick={() => setSearchQuery('')}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Country List with Green • LIVE Badges */}
                            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05] p-1.5">
                                {filteredHubs.map((hub) => {
                                    const isActive = selectedHub?.id === hub.id;
                                    const st = getExchangeStatus(hub);
                                    return (
                                        <button
                                            key={hub.id}
                                            type="button"
                                            onClick={() => handleSelectHub(hub)}
                                            className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                                                isActive
                                                    ? 'bg-[#F59E0B]/15 border border-[#F59E0B]/50'
                                                    : 'border border-transparent hover:bg-white/[0.06]'
                                            }`}
                                        >
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span className="text-base shrink-0">{hub.flag}</span>
                                                <div className="min-w-0">
                                                    <div className="text-xs font-bold text-white truncate">
                                                        {hub.countryName}
                                                    </div>
                                                    <div className="text-[10px] font-mono text-slate-400 truncate">
                                                        {hub.city} · {hub.primaryIndex.symbol}
                                                    </div>
                                                </div>
                                            </div>

                                            <span
                                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8.5px] font-mono font-black shrink-0 ${
                                                    st.isOpen
                                                        ? 'bg-[#10B981]/15 text-[#10B981]'
                                                        : 'bg-white/[0.05] text-slate-400'
                                                }`}
                                            >
                                                <span
                                                    className={`w-1.5 h-1.5 rounded-full ${
                                                        st.isOpen
                                                            ? 'bg-[#10B981] animate-pulse'
                                                            : 'bg-slate-500'
                                                    }`}
                                                />
                                                <span>{st.isOpen ? 'LIVE' : '24H'}</span>
                                            </span>
                                        </button>
                                    );
                                })}

                                {filteredHubs.length === 0 && (
                                    <div className="p-6 text-center text-xs font-mono text-slate-400">
                                        Nessun paese trovato.
                                    </div>
                                )}
                            </div>
                        </div>
                    </aside>
                )}

                {/* Collapsed Directory Re-Open Button (Desktop) */}
                {isDesktop && !isDirectoryOpen && (
                    <button
                        type="button"
                        onClick={() => setIsDirectoryOpen(true)}
                        className="absolute left-3.5 top-3.5 z-30 h-9 px-3 rounded-xl bg-[#161F30]/88 hover:bg-[#1E293B] border border-white/20 hover:border-[#F59E0B]/60 text-[10px] font-mono font-bold text-slate-100 hover:text-white inline-flex items-center gap-1.5 backdrop-blur-xl shadow-xl cursor-pointer transition"
                    >
                        <PanelLeftOpen className="w-3.5 h-3.5 text-[#FACC15]" />
                        <span>ATLAS DIRECTORY ({UNIQUE_COUNTRIES_COUNT})</span>
                    </button>
                )}

                {/* COLUMN 2 (CENTER): AIRY 3D EARTH-AT-NIGHT ORBITAL GLOBE */}
                <div className="relative flex-1 min-w-0 h-full overflow-hidden">
                    <GlobeView
                        hubs={filteredHubs}
                        onSelectHub={handleSelectHub}
                        focusedHub={selectedHub}
                        isHidden={hideGlobeOnMobileOverlay}
                    />

                    {/* Reopen Right Country Panel Button (Visible whenever drawer is closed & a hub is selected) */}
                    {!isDrawerOpen && selectedHub && (
                        <button
                            type="button"
                            onClick={() => setIsDrawerOpen(true)}
                            className="absolute right-3.5 top-28 lg:top-3.5 z-30 bg-[#161F30]/90 hover:bg-[#1E293B] border border-white/20 hover:border-[#F59E0B]/65 backdrop-blur-md px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-white inline-flex items-center gap-2 shadow-[0_8px_28px_rgba(0,0,0,0.45)] cursor-pointer transition active:scale-95"
                            title={`Riapri pannello ${selectedHub.countryName} (${selectedHub.city})`}
                        >
                            <PanelRightOpen className="w-4 h-4 text-[#FACC15] shrink-0" />
                            <span className="truncate max-w-[200px]">
                                Apri Pannello • {selectedHub.city}
                            </span>
                        </button>
                    )}

                    {/* Mobile-Only Floating Search & Group Pills (Hidden whenever Country Drawer is open) */}
                    {!isDesktop && !isDrawerOpen && (
                        <div className="absolute top-3 left-3 right-3 z-30 space-y-2 pointer-events-auto">
                            <div className="relative flex items-center gap-2">
                                <div className="relative flex-1">
                                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        type="text"
                                        value={searchQuery}
                                        onFocus={() => setIsMobileSearchOpen(true)}
                                        onChange={(e) => {
                                            setSearchQuery(e.target.value);
                                            setIsMobileSearchOpen(true);
                                        }}
                                        placeholder={`Cerca paese, città o asset (${UNIQUE_COUNTRIES_COUNT}+ paesi)...`}
                                        className="w-full h-11 pl-10 pr-9 rounded-2xl bg-[#0B101B]/88 border border-white/15 focus:border-[#10B981] text-xs text-white placeholder-slate-400 outline-none backdrop-blur-xl shadow-2xl font-sans"
                                    />
                                    {(searchQuery || isMobileSearchOpen) && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setSearchQuery('');
                                                setIsMobileSearchOpen(false);
                                            }}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                                        >
                                            <X className="w-4 h-4" />
                                        </button>
                                    )}

                                    {isMobileSearchOpen && (
                                        <div className="absolute left-0 right-0 mt-1.5 max-h-72 overflow-y-auto rounded-2xl bg-[#0B101B]/95 border border-white/15 backdrop-blur-2xl shadow-2xl divide-y divide-white/[0.06] z-50">
                                            {filteredHubs.slice(0, 18).map((hub) => (
                                                <button
                                                    key={hub.id}
                                                    type="button"
                                                    onClick={() => handleSelectHub(hub)}
                                                    className="w-full px-3.5 py-2.5 hover:bg-white/[0.07] transition flex items-center justify-between gap-2 text-left cursor-pointer"
                                                >
                                                    <div className="flex items-center gap-2.5 min-w-0">
                                                        <span className="text-lg shrink-0">{hub.flag}</span>
                                                        <div className="min-w-0">
                                                            <div className="text-xs font-extrabold text-white truncate">
                                                                {hub.countryName}
                                                            </div>
                                                            <div className="text-[10px] font-mono text-slate-400 truncate flex items-center gap-1">
                                                                <MapPin className="w-2.5 h-2.5 text-[#FDE047] shrink-0" />
                                                                <span>
                                                                    {hub.city} · {hub.primaryIndex.symbol}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {!isMobileSearchOpen && (
                                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                                    {DIRECTORY_FILTERS.map((f) => (
                                        <button
                                            key={f.id}
                                            type="button"
                                            onClick={() => setDirectoryFilter(f.id)}
                                            className={`px-3 py-1 rounded-full text-[10px] font-mono font-extrabold border backdrop-blur-xl transition cursor-pointer ${
                                                directoryFilter === f.id
                                                    ? 'bg-[#10B981] text-[#050A08] border-[#10B981]'
                                                    : 'bg-[#0B101B]/85 text-slate-300 border-white/10'
                                            }`}
                                        >
                                            {f.label}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* COLUMN 3 (RIGHT — DESKTOP EMBEDDED) OR MOBILE FULLSCREEN OVERLAY */}
                {selectedHub && isDrawerOpen && isDesktop && (
                    <div className="w-[410px] xl:w-[450px] shrink-0 h-full z-20">
                        <CountryDrawer
                            hub={selectedHub}
                            layoutMode="embedded"
                            onClose={handleCloseHub}
                            onOpenAssetChart={handleOpenAssetChart}
                            onOpenInlineTrade={(asset) => setInlineTradeAsset(asset)}
                            onTickerClick={handleTickerClick}
                            onTradeFromAtlas={(asset) => {
                                if (onTradeFromAtlas) onTradeFromAtlas(asset);
                                else if (onNavigateToTrade) onNavigateToTrade(asset.symbol);
                            }}
                            watchlist={watchlist}
                            onToggleWatchlist={onToggleWatchlist}
                            onAskTradyxAI={onAskTradyxAI}
                        />
                    </div>
                )}

                {selectedHub && isDrawerOpen && !isDesktop && (
                    <CountryDrawer
                        hub={selectedHub}
                        layoutMode="overlay"
                        onClose={handleCloseHub}
                        onOpenAssetChart={handleOpenAssetChart}
                        onOpenInlineTrade={(asset) => setInlineTradeAsset(asset)}
                        onTickerClick={handleTickerClick}
                        onTradeFromAtlas={(asset) => {
                            setIsDrawerOpen(false);
                            if (onTradeFromAtlas) onTradeFromAtlas(asset);
                            else if (onNavigateToTrade) onNavigateToTrade(asset.symbol);
                        }}
                        watchlist={watchlist}
                        onToggleWatchlist={onToggleWatchlist}
                        onAskTradyxAI={onAskTradyxAI}
                    />
                )}
            </div>

            {/* INLINE ATLAS OPERATIONAL TRADE MODAL (CHART + LONG/SHORT + ORDER FORM WITHOUT LEAVING ATLAS) */}
            {inlineTradeAsset && (
                <AtlasInlineTradeModal
                    asset={inlineTradeAsset}
                    countryLabel={
                        selectedHub
                            ? `${selectedHub.countryName} · ${selectedHub.city}`
                            : 'ATLAS Global'
                    }
                    onClose={() => setInlineTradeAsset(null)}
                />
            )}

            {/* FULLSCREEN INTERACTIVE 1s BROKER CHART & RAPID ORDER MODAL */}
            {chartAsset && (
                <TradingViewChartModal
                    asset={chartAsset}
                    isOpen={Boolean(chartAsset)}
                    onClose={() => setChartAsset(null)}
                    onNavigateToTrade={(sym) => {
                        const targetSym = sym || chartAsset.symbol;
                        const activePrice = chartAsset.current_price;
                        const activeName = chartAsset.name;
                        const hubLabel = selectedHub
                            ? `${selectedHub.countryName} · ${selectedHub.city}`
                            : 'ATLAS Global';
                        setChartAsset(null);
                        if (!isDesktop) setSelectedHub(null);
                        if (onTradeFromAtlas) {
                            onTradeFromAtlas({
                                symbol: targetSym,
                                name: activeName || targetSym,
                                assetClass: chartAsset.category || 'MARKET',
                                price: activePrice,
                                sourceCountry: hubLabel
                            });
                        } else if (onNavigateToTrade) {
                            onNavigateToTrade(targetSym);
                        }
                    }}
                />
            )}
        </div>
    );
};

export default AtlasTerminalView;
