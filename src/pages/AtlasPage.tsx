// ============================================================================
// TRADYX ATLAS — STANDALONE /atlas PAGE ENTRYPOINT
// (src/pages/AtlasPage.tsx)
// Renders the isolated AtlasTerminal connected to Tradyx's shared Watchlist
// and Trade Bridge store.
// ============================================================================

import React from 'react';
import { AtlasTerminal } from '../components/atlas/AtlasTerminal';
import {
    useAtlasTradeStore,
    PreselectedTradeAsset
} from '../store/useAtlasTradeStore';

interface AtlasPageProps {
    onTradeFromAtlas?: (asset: PreselectedTradeAsset) => void;
    onNavigateToTrade?: (symbol?: string) => void;
    onAskTradyxAI?: (prompt: string, source: string) => void;
}

export const AtlasPage: React.FC<AtlasPageProps> = ({
    onTradeFromAtlas,
    onNavigateToTrade,
    onAskTradyxAI
}) => {
    const watchlist = useAtlasTradeStore((s) => s.watchlist);
    const toggleWatchlistSymbol = useAtlasTradeStore((s) => s.toggleWatchlistSymbol);
    const setPreselectedTradeAsset = useAtlasTradeStore(
        (s) => s.setPreselectedTradeAsset
    );

    const handleTrade = (asset: PreselectedTradeAsset) => {
        if (onTradeFromAtlas) {
            onTradeFromAtlas(asset);
        } else {
            setPreselectedTradeAsset(asset);
            onNavigateToTrade?.(asset.symbol);
        }
    };

    return (
        <AtlasTerminal
            onNavigateToTrade={onNavigateToTrade}
            onTradeFromAtlas={handleTrade}
            watchlist={watchlist}
            onToggleWatchlist={toggleWatchlistSymbol}
            onAskTradyxAI={onAskTradyxAI}
        />
    );
};

export default AtlasPage;
