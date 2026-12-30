// ============================================================================
// TRADYX UNIFIED RESPONSIVE APP LAYOUT (src/components/mobile/MobileAppLayout.tsx)
// Desktop (>= 768px): 2-Tier Obsidian Glass Top Header (Live 1s Tape + Navbar)
// Mobile (< 768px): Compact Live 1s Tape + Thumb-Friendly 7-Tab Bottom Nav
// Global Modals: ProfileProtocolModal (with Esci -> LogoutConfirmModal)
// ============================================================================

import React, { useState, useCallback, useEffect } from 'react';
import { User } from 'lucide-react';
import { UserAccount } from '../../types/auth';
import { BottomNavBar, AppTab } from '../BottomNavBar';
import { DesktopTopHeader, TradyxLogo } from '../layout/DesktopTopHeader';
import { TabHome } from '../tabs/TabHome';
import { TabTrade } from '../tabs/TabTrade';
import { TabHistory } from '../tabs/TabHistory';
import { TabStats } from '../tabs/TabStats';
import { TabWallet } from '../tabs/TabWallet';
import { TabAICoach } from '../tabs/TabAICoach';
import { AtlasTerminalView } from '../atlas/AtlasTerminalView';
import { ProfileProtocolModal } from '../ProfileProtocolModal';
import { LogoutConfirmModal, LogoutMode } from '../LogoutConfirmModal';
import { SmoothViewTransition } from '../ui/SmoothViewTransition';
import { CurrencySelector } from '../ui/CurrencySelector';
import {
    useNeuralTelemetryStore,
    recordNeuralEvent
} from '../../services/tradyxNeuralContext';
import { PreselectedTradeAsset } from '../../store/useAtlasTradeStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { GlobalHub, AtlasLiveAsset } from '../../types/atlas';

interface MobileAppLayoutProps {
    authUser: UserAccount | null;
    onLogout: (mode: LogoutMode) => void | Promise<void>;
    preselectedTradeAsset: PreselectedTradeAsset | null;
    onSelectTradeAsset: (asset: PreselectedTradeAsset | null) => void;
    watchlist: string[];
    onToggleWatchlist: (symbol: string, meta?: Partial<PreselectedTradeAsset>) => boolean;
}

export const MobileAppLayout: React.FC<MobileAppLayoutProps> = ({
    authUser,
    onLogout,
    preselectedTradeAsset,
    onSelectTradeAsset,
    watchlist,
    onToggleWatchlist
}) => {
    const [activeTab, setActiveTabState] = useState<AppTab>(() => {
        if (typeof window !== 'undefined') {
            const path = window.location.pathname.toLowerCase();
            const hash = window.location.hash.toLowerCase();
            if (path.startsWith('/atlas') || hash.includes('atlas')) return 'atlas';
        }
        return 'home';
    });
    const [isLogoutModalOpen, setIsLogoutModalOpen] = useState<boolean>(false);
    const [requestedAtlasHub, setRequestedAtlasHub] = useState<GlobalHub | null>(null);
    const { isProfileModalOpen, setIsProfileModalOpen } = useSettingsStore();

    const setActiveTab = useCallback((tab: AppTab) => {
        setActiveTabState(tab);
        useNeuralTelemetryStore.getState().setActiveTab(tab);
    }, []);

    useEffect(() => {
        useNeuralTelemetryStore.getState().setActiveTab(activeTab);
    }, [activeTab]);

    const handleOpenAtlas = useCallback(() => {
        setActiveTab('atlas');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, [setActiveTab]);

    const handleNavigateToTrade = useCallback(
        (symbol?: string) => {
            if (symbol) {
                onSelectTradeAsset({
                    symbol,
                    name: symbol,
                    assetClass: 'MARKET'
                });
                useNeuralTelemetryStore.getState().setLastViewedTicker(symbol);
            }
            setActiveTab('trade');
            window.scrollTo({ top: 0, behavior: 'smooth' });
        },
        [onSelectTradeAsset, setActiveTab]
    );

    const handleTradeFromAtlas = useCallback(
        (asset: PreselectedTradeAsset) => {
            onSelectTradeAsset(asset);
            useNeuralTelemetryStore.getState().setLastViewedTicker(asset.symbol);
            recordNeuralEvent(
                'ATLAS_TICKER_VIEW',
                `Avviato ordine su TRADE da ATLAS: ${asset.symbol}${asset.price != null ? ` @ ${asset.price}` : ''}${asset.sourceCountry ? ` (${asset.sourceCountry})` : ''}`,
                {
                    symbol: asset.symbol,
                    assetClass: asset.assetClass,
                    sourceCountry: asset.sourceCountry || null
                }
            );
            setActiveTab('trade');
            window.scrollTo({ top: 0, behavior: 'smooth' });
        },
        [onSelectTradeAsset, setActiveTab]
    );

    const handleSelectGlobalHub = useCallback(
        (hub: GlobalHub) => {
            setRequestedAtlasHub(hub);
            setActiveTab('atlas');
            window.scrollTo({ top: 0, behavior: 'smooth' });
        },
        [setActiveTab]
    );

    const handleTickerBarAssetClick = useCallback(
        (asset: AtlasLiveAsset) => {
            handleTradeFromAtlas({
                symbol: asset.symbol,
                name: asset.name,
                assetClass: asset.category,
                price: asset.price,
                currency: asset.unit,
                sourceCountry: 'ATLAS Live Tape'
            });
        },
        [handleTradeFromAtlas]
    );

    const handleAskTradyxAI = useCallback(
        (prompt: string, source: string) => {
            useNeuralTelemetryStore.getState().queueCopilotPrompt(prompt, source);
            setActiveTab('coach');
            window.scrollTo({ top: 0, behavior: 'smooth' });
        },
        [setActiveTab]
    );

    const isAtlasView = activeTab === 'atlas';
    const showMobileQuickProfilePill =
        activeTab === 'home' ||
        activeTab === 'wallet' ||
        activeTab === 'stats' ||
        activeTab === 'coach';

    const handleConfirmLogout = useCallback(
        async (mode: LogoutMode) => {
            setIsLogoutModalOpen(false);
            await onLogout(mode);
        },
        [onLogout]
    );

    const handleRequestLogoutFromProfile = useCallback(() => {
        setIsProfileModalOpen(false);
        setIsLogoutModalOpen(true);
    }, [setIsProfileModalOpen]);

    return (
        <div className="w-full min-h-[100dvh] bg-bg flex flex-col selection:bg-primary selection:text-on-primary relative">
            {/* UNIFIED 2-TIER HEADER: Tier 1 (Live 1s Tape) + Tier 2 (Desktop Navbar >= 768px) */}
            <DesktopTopHeader
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                watchlistCount={watchlist.length}
                userName={authUser?.full_name || authUser?.email}
                onSelectGlobalHub={handleSelectGlobalHub}
                onSelectGlobalAsset={handleTradeFromAtlas}
                onTickerBarAssetClick={handleTickerBarAssetClick}
                onOpenProfile={() => setIsProfileModalOpen(true)}
            />

            {/* Main Viewport Container: Full-Bleed for ATLAS; Natural Scrollable 1440px Shell for Other Tabs */}
            <div
                className={
                    isAtlasView
                        ? 'w-full flex-1 bg-bg text-text overflow-hidden relative z-10 flex flex-col min-h-0'
                        : 'w-full max-w-[1440px] mx-auto text-text overflow-x-hidden relative z-10 block h-auto md:py-2'
                }
            >
                {/* Phone only: logo, currency and profile */}
                {showMobileQuickProfilePill && (
                    <div className="md:hidden w-full px-4 pt-3 flex items-center justify-between gap-2">
                        <TradyxLogo onClick={() => setActiveTab('home')} />
                        <div className="flex items-center gap-2">
                            <CurrencySelector compact align="right" />
                            <button
                                type="button"
                                onClick={() => setIsProfileModalOpen(true)}
                                className="w-11 h-11 rounded-xl bg-surface hover:bg-raised text-text inline-flex items-center justify-center transition-colors cursor-pointer"
                                aria-label="Profilo e impostazioni"
                            >
                                <User className="w-[18px] h-[18px]" />
                            </button>
                        </div>
                    </div>
                )}

                {/* Active Tab Content Screen with Fluid SmoothViewTransition */}
                <main
                    className={
                        isAtlasView
                            ? 'w-full flex-1 flex flex-col min-h-0 overflow-hidden'
                            : 'w-full block h-auto overflow-x-hidden'
                    }
                >
                    <SmoothViewTransition
                        viewKey={activeTab}
                        className={isAtlasView ? 'flex-1 flex flex-col min-h-0' : 'block h-auto'}
                    >
                        {activeTab === 'home' && (
                            <TabHome
                                authUser={authUser}
                                setActiveTab={setActiveTab}
                                onOpenMarketPulse={handleOpenAtlas}
                                watchlist={watchlist}
                                onToggleWatchlist={onToggleWatchlist}
                                onTradeFromAtlas={handleTradeFromAtlas}
                            />
                        )}
                        {activeTab === 'trade' && (
                            <TabTrade
                                preselectedTradeAsset={preselectedTradeAsset}
                                onClearPreselectedAsset={() => onSelectTradeAsset(null)}
                            />
                        )}
                        {activeTab === 'history' && (
                            <TabHistory onAskTradyxAI={handleAskTradyxAI} />
                        )}
                        {activeTab === 'stats' && <TabStats />}
                        {activeTab === 'wallet' && (
                            <TabWallet
                                authUser={authUser}
                                onLogout={() => setIsLogoutModalOpen(true)}
                            />
                        )}
                        {activeTab === 'coach' && <TabAICoach />}
                        {activeTab === 'atlas' && (
                            <AtlasTerminalView
                                onNavigateToTrade={handleNavigateToTrade}
                                onTradeFromAtlas={handleTradeFromAtlas}
                                watchlist={watchlist}
                                onToggleWatchlist={onToggleWatchlist}
                                onAskTradyxAI={handleAskTradyxAI}
                                externalSelectedHub={requestedAtlasHub}
                                hideInternalTicker
                            />
                        )}
                    </SmoothViewTransition>
                </main>

                {/* Mobile-Only Fixed Bottom Navigation Bar (< 768px; replaced on Desktop by 2-Tier Top Header) */}
                <BottomNavBar activeTab={activeTab} setActiveTab={setActiveTab} />
            </div>

            {/* Global Wide Profile & Protocol Settings Modal (outside z-10 content wrapper so never clipped by z-50 header) */}
            <ProfileProtocolModal
                isOpen={isProfileModalOpen}
                onClose={() => setIsProfileModalOpen(false)}
                onRequestLogout={handleRequestLogoutFromProfile}
            />

            {/* Global Logout Confirmation Modal (30-day GDPR retention vs immediate wipe) */}
            <LogoutConfirmModal
                isOpen={isLogoutModalOpen}
                authUser={authUser}
                onConfirmLogout={handleConfirmLogout}
                onCancel={() => setIsLogoutModalOpen(false)}
            />
        </div>
    );
};

export default MobileAppLayout;
