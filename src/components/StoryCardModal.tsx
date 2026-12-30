// ============================================================================
// TRADYX STORY CARD MODAL (9:16 SHAREABLE PREVIEW)
// (src/components/StoryCardModal.tsx)
// ============================================================================

import React, { useState, useEffect } from 'react';
import { Trade } from '../types/trade';
import { useSettingsStore } from '../store/useSettingsStore';
import { renderStoryCardCanvas, shareOrDownloadStoryCard } from '../services/storyCardGenerator';
import { triggerHaptic } from '../services/circuitBreakerService';
import { CheckCircle2, Download, Share2 } from 'lucide-react';
import { CARD_BUTTON, Dialog, Note, PRIMARY_BUTTON } from './ui/kit';

interface StoryCardModalProps {
    trade: Trade;
    onClose: () => void;
}

export const StoryCardModal: React.FC<StoryCardModalProps> = ({ trade, onClose }) => {
    const { formatMoney } = useSettingsStore();
    const [cardDataUrl, setCardDataUrl] = useState<string | null>(null);
    const [isRendering, setIsRendering] = useState<boolean>(true);
    const [isSharing, setIsSharing] = useState<boolean>(false);
    const [actionNotice, setActionNotice] = useState<string | null>(null);

    useEffect(() => {
        let isMounted = true;
        const generate = async () => {
            setIsRendering(true);
            try {
                const formatted = formatMoney(Number(trade.pnl) || 0, true);
                const url = await renderStoryCardCanvas(trade, formatted);
                if (isMounted) setCardDataUrl(url);
            } catch (err) {
                console.error('Failed to render story card:', err);
            } finally {
                if (isMounted) setIsRendering(false);
            }
        };

        generate();
        return () => { isMounted = false; };
    }, [trade, formatMoney]);

    const handleShare = async () => {
        if (!cardDataUrl || isSharing) return;
        setIsSharing(true);
        triggerHaptic('calm');
        try {
            const res = await shareOrDownloadStoryCard(trade, cardDataUrl);
            if (res.success) {
                setActionNotice(res.method === 'web-share' ? 'Immagine condivisa' : 'Immagine scaricata');
                setTimeout(() => setActionNotice(null), 3500);
            }
        } catch {
            setActionNotice('Condivisione non riuscita');
            setTimeout(() => setActionNotice(null), 3000);
        } finally {
            setIsSharing(false);
        }
    };

    const handleDownload = () => {
        if (!cardDataUrl) return;
        triggerHaptic('click');
        const filename = `tradyx-story-${trade.asset_pair.replace(/[^a-zA-Z0-9]/g, '_')}.png`;
        const link = document.createElement('a');
        link.href = cardDataUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setActionNotice('Immagine scaricata');
        setTimeout(() => setActionNotice(null), 3000);
    };

    return (
        <Dialog title="Condividi il trade" onClose={onClose} width="max-w-md">
            {actionNotice && (
                <Note tone="blue" icon={CheckCircle2} role="status">
                    {actionNotice}
                </Note>
            )}

            <div className="mx-auto w-full max-w-[300px] aspect-[9/16] max-h-[56dvh] rounded-[14px] overflow-hidden bg-bg flex items-center justify-center text-sm text-muted">
                {isRendering ? (
                    'Preparo l’immagine'
                ) : cardDataUrl ? (
                    <img
                        src={cardDataUrl}
                        alt={`Riepilogo del trade su ${trade.asset_pair}`}
                        className="w-full h-full object-contain select-none"
                    />
                ) : (
                    'Immagine non riuscita'
                )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
                <button
                    type="button"
                    onClick={handleShare}
                    disabled={!cardDataUrl || isSharing}
                    className={PRIMARY_BUTTON}
                >
                    <Share2 className="w-4 h-4" aria-hidden="true" />
                    Condividi
                </button>
                <button type="button" onClick={handleDownload} disabled={!cardDataUrl} className={CARD_BUTTON}>
                    <Download className="w-4 h-4" aria-hidden="true" />
                    Scarica
                </button>
            </div>
            <p className="text-sm text-muted text-center">Formato verticale, adatto a storie e messaggi.</p>
        </Dialog>
    );
};
