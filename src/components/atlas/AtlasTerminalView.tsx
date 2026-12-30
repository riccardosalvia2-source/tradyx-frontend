// ============================================================================
// TRADYX TAB 7: ATLAS (src/components/atlas/AtlasTerminalView.tsx)
// Desktop: country list on the left, globe in the centre, country panel on the
// right. Phone: full-screen globe with search; the country opens full screen.
// ============================================================================

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { ChevronRight, PanelLeftClose, PanelLeftOpen, PanelRightOpen, Search, X } from 'lucide-react';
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
import { SECONDARY_BUTTON, Segmented } from '../ui/kit';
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

    // Bring the chosen country into view in the list
    const directoryRef = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        const list = directoryRef.current;
        const row = list?.querySelector<HTMLElement>('[aria-current]');
        if (!list || !row) return;
        const top = row.offsetTop;
        if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) {
            list.scrollTop = Math.max(0, top - list.clientHeight / 3);
        }
    }, [selectedHub, isDirectoryOpen, isDesktop]);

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
                name: clean,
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
            } bg-bg overflow-hidden select-none flex flex-col`}
        >
            {/* Optional standalone ticker bar if AtlasTerminalView is mounted outside MobileAppLayout */}
            {!hideInternalTicker && !hideGlobeOnMobileOverlay && (
                <TopGlobalTickerBar onSelectAsset={handleOpenAssetChart} />
            )}

            {/* =============================================================== */}
            {/* MAIN 3-COLUMN BALANCED DESKTOP WORKSPACE / FULLSCREEN MOBILE    */}
            {/* =============================================================== */}
            <div className="relative flex-1 min-h-0 w-full flex overflow-hidden">
                {/* Country list (computer) */}
                {isDesktop && isDirectoryOpen && (
                    <aside
                        aria-label="Elenco dei paesi"
                        className="w-[268px] xl:w-[292px] shrink-0 h-full bg-bg border-r border-line z-20 flex flex-col"
                    >
                        <div className="px-4 pt-5 pb-3.5 space-y-3.5">
                            <div className="flex items-center justify-between gap-2">
                                <h1 className="text-base font-semibold tracking-[-0.01em] text-text">
                                    {UNIQUE_COUNTRIES_COUNT} paesi
                                </h1>
                                <button
                                    type="button"
                                    onClick={() => setIsDirectoryOpen(false)}
                                    aria-label="Nascondi l’elenco dei paesi"
                                    title="Nascondi l’elenco"
                                    className="w-9 h-9 -m-2 rounded-lg inline-flex items-center justify-center text-text hover:bg-surface cursor-pointer"
                                >
                                    <PanelLeftClose className="w-[18px] h-[18px]" aria-hidden="true" />
                                </button>
                            </div>
                            <Segmented<DirectoryFilter>
                                label="Gruppo di paesi"
                                stretch
                                options={DIRECTORY_FILTERS}
                                value={directoryFilter}
                                onChange={setDirectoryFilter}
                            />
                            <div className="relative">
                                <Search
                                    className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                                    aria-hidden="true"
                                />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    aria-label="Filtra paese o città"
                                    placeholder="Filtra paese o città"
                                    className="w-full h-10 pl-10 pr-9 rounded-xl bg-surface text-sm text-text placeholder:text-muted border border-transparent focus:border-link outline-none"
                                />
                                {searchQuery && (
                                    <button
                                        type="button"
                                        onClick={() => setSearchQuery('')}
                                        aria-label="Cancella il filtro"
                                        className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center text-muted hover:text-text cursor-pointer"
                                    >
                                        <X className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                )}
                            </div>
                        </div>

                        <div ref={directoryRef} className="relative flex-1 overflow-y-auto px-4 pb-4 scrollbar-thin">
                            {filteredHubs.map((hub) => {
                                const isActive = selectedHub?.id === hub.id;
                                const isOpen = getExchangeStatus(hub).isOpen;
                                return (
                                    <button
                                        key={hub.id}
                                        type="button"
                                        aria-current={isActive || undefined}
                                        onClick={() => handleSelectHub(hub)}
                                        className={`w-full h-14 px-2.5 rounded-xl flex items-center gap-3 text-left cursor-pointer ${
                                            isActive ? 'nav-active' : 'hover:bg-surface'
                                        }`}
                                    >
                                        <span className="text-[23px] leading-none shrink-0" aria-hidden="true">
                                            {hub.flag}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-[14.5px] font-medium text-text truncate">
                                                {hub.countryName}
                                            </span>
                                            <span className="block text-[13px] text-muted truncate">
                                                {hub.city}, {hub.primaryIndex.symbol}
                                            </span>
                                        </span>
                                        <span
                                            title={isOpen ? 'Borsa aperta' : 'Borsa chiusa'}
                                            className={`w-2 h-2 rounded-full shrink-0 ${
                                                isOpen ? 'bg-positive' : 'bg-muted/50'
                                            }`}
                                        >
                                            <span className="sr-only">
                                                {isOpen ? 'Borsa aperta' : 'Borsa chiusa'}
                                            </span>
                                        </span>
                                    </button>
                                );
                            })}

                            {filteredHubs.length === 0 && (
                                <p className="p-6 text-center text-sm text-muted">Nessun paese trovato</p>
                            )}
                        </div>
                    </aside>
                )}

                {isDesktop && !isDirectoryOpen && (
                    <button
                        type="button"
                        onClick={() => setIsDirectoryOpen(true)}
                        className={`${SECONDARY_BUTTON} absolute left-4 top-4 z-30`}
                    >
                        <PanelLeftOpen className="w-[18px] h-[18px]" aria-hidden="true" />
                        {UNIQUE_COUNTRIES_COUNT} paesi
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
                            className={`${SECONDARY_BUTTON} absolute right-4 top-32 lg:top-4 z-30`}
                        >
                            <PanelRightOpen className="w-[18px] h-[18px]" aria-hidden="true" />
                            <span className="truncate max-w-[200px]">Apri {selectedHub.countryName}</span>
                        </button>
                    )}

                    {/* Mobile-Only Floating Search & Group Pills (Hidden whenever Country Drawer is open) */}
                    {!isDesktop && !isDrawerOpen && (
                        <div className="absolute top-3 left-4 right-4 z-30 space-y-3">
                            <div className="relative">
                                <Search
                                    className="w-[18px] h-[18px] text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                                    aria-hidden="true"
                                />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onFocus={() => setIsMobileSearchOpen(true)}
                                    onChange={(e) => {
                                        setSearchQuery(e.target.value);
                                        setIsMobileSearchOpen(true);
                                    }}
                                    aria-label="Cerca paese o città"
                                    placeholder={`Cerca tra ${UNIQUE_COUNTRIES_COUNT} paesi`}
                                    className="w-full h-12 pl-11 pr-12 rounded-xl bg-surface text-base text-text placeholder:text-muted border border-transparent focus:border-link outline-none"
                                />
                                {(searchQuery || isMobileSearchOpen) && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSearchQuery('');
                                            setIsMobileSearchOpen(false);
                                        }}
                                        aria-label="Chiudi la ricerca"
                                        className="absolute right-0.5 top-0.5 w-11 h-11 inline-flex items-center justify-center text-muted cursor-pointer"
                                    >
                                        <X className="w-[18px] h-[18px]" aria-hidden="true" />
                                    </button>
                                )}

                                {isMobileSearchOpen && (
                                    <div className="absolute left-0 right-0 mt-2 max-h-[50dvh] overflow-y-auto rounded-[20px] bg-surface p-2 z-50">
                                        {filteredHubs.slice(0, 18).map((hub) => (
                                            <button
                                                key={hub.id}
                                                type="button"
                                                onClick={() => handleSelectHub(hub)}
                                                className="w-full h-14 px-2.5 rounded-xl hover:bg-raised flex items-center gap-3 text-left cursor-pointer"
                                            >
                                                <span className="text-[23px] leading-none shrink-0" aria-hidden="true">
                                                    {hub.flag}
                                                </span>
                                                <span className="min-w-0 flex-1">
                                                    <span className="block text-[15px] font-medium text-text truncate">
                                                        {hub.countryName}
                                                    </span>
                                                    <span className="block text-[13px] text-muted truncate">
                                                        {hub.city}, {hub.primaryIndex.symbol}
                                                    </span>
                                                </span>
                                                <ChevronRight
                                                    className="w-4 h-4 text-muted shrink-0"
                                                    aria-hidden="true"
                                                />
                                            </button>
                                        ))}
                                        {filteredHubs.length === 0 && (
                                            <p className="p-5 text-center text-sm text-muted">
                                                Nessun paese trovato
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>

                            {!isMobileSearchOpen && (
                                <Segmented<DirectoryFilter>
                                    label="Gruppo di paesi"
                                    stretch
                                    options={DIRECTORY_FILTERS}
                                    value={directoryFilter}
                                    onChange={setDirectoryFilter}
                                />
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
                            ? `${selectedHub.countryName}, ${selectedHub.city}`
                            : 'Atlas'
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
                            ? `${selectedHub.countryName}, ${selectedHub.city}`
                            : 'Atlas';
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
