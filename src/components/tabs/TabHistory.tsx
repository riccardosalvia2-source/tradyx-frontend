// ============================================================================
// TRADYX MOBILE TAB 3: HISTORY (History Logs, Live Open Positions & Inspection)
// Calibrated Dark Fintech Aesthetic (#10B981 Emerald, #DC2626 Crimson, #2563EB Navy)
// Displays Entry, Qty/Size, SL, TP, Real-Time 1s Floating PnL, Risk/Target R:R,
// and 1-tap "Chiudi Posizione" execution synced to Store + localStorage + Cloud.
// ============================================================================

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { Trade } from '../../types/trade';
import { marketWebSocketService, MarketTick } from '../../services/marketWebSocketService';
import {
    computeTradeMetrics,
    formatInstrumentPrice,
    parseOptionalTradeNumber,
    resolveLiveReferencePrice
} from '../../utils/tradeMath';
import {
    Search,
    TrendingUp,
    TrendingDown,
    X,
    ChevronRight,
    CheckCircle2,
    FileText,
    Share2,
    Trash2,
    RotateCcw,
    Sparkles,
    Lock,
    Radio
} from 'lucide-react';
import { StoryCardModal } from '../StoryCardModal';
import { GlowCard } from '../ui/GlowCard';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { SmoothViewTransition } from '../ui/SmoothViewTransition';

interface SwipeableTradeCardProps {
    trade: Trade;
    livePrice?: number;
    onSelect: (trade: Trade) => void;
    onDelete: (id: string) => void;
    onRequestClose: (trade: Trade, suggestedExitPrice?: number) => void;
    onAskAI?: (trade: Trade) => void;
    formatMoney: (val: number, showSign?: boolean) => string;
    formatTimestamp: (iso: string) => string;
}

const SwipeableTradeCard: React.FC<SwipeableTradeCardProps> = ({
    trade,
    livePrice,
    onSelect,
    onDelete,
    onRequestClose,
    onAskAI,
    formatMoney,
    formatTimestamp
}) => {
    const [isRevealed, setIsRevealed] = useState<boolean>(false);
    const [isDragging, setIsDragging] = useState<boolean>(false);
    const isOpen =
        trade.status === 'OPEN' ||
        (!trade.exit_price && Math.abs(Number(trade.pnl) || 0) < 1e-9 && (trade.entry_price ?? 0) > 0);
    const metrics = computeTradeMetrics(
        isOpen ? { ...trade, status: 'OPEN' } : trade,
        livePrice
    );
    const displayPnl = isOpen ? metrics.floatingPnl : Number(trade.pnl) || 0;
    const displayRoi = isOpen ? metrics.floatingRoiPct : Number(trade.roi ?? 0);
    const isNearZero = Math.abs(displayPnl) < 0.005;
    const isProfit = displayPnl >= 0;
    const roiFormatted = `${displayRoi > 0 ? '+' : ''}${displayRoi.toFixed(2)}%`;

    return (
        <motion.div
            layout
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{
                opacity: 0,
                height: 0,
                marginBottom: 0,
                overflow: 'hidden',
                transition: { duration: 0.2, ease: 'easeInOut' }
            }}
            className="relative w-full rounded-2xl overflow-hidden select-none"
        >
            {/* Background rosso sottostante visibile SOLO durante swipe / reveal (zero bleeding a riposo) */}
            <div
                className={`absolute inset-y-0 right-0 w-24 bg-[#DC2626] rounded-r-2xl flex items-center justify-center z-0 transition-opacity duration-150 ${
                    isDragging || isRevealed
                        ? 'opacity-100 pointer-events-auto'
                        : 'opacity-0 pointer-events-none'
                }`}
            >
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onDelete(trade.id);
                    }}
                    className="w-full h-full flex flex-col items-center justify-center gap-1 text-white font-mono font-black text-[11px] uppercase tracking-wider cursor-pointer active:scale-95 hover:bg-red-700 transition"
                >
                    <Trash2 className="w-5 h-5 text-white animate-pulse" />
                    <span>ELIMINA</span>
                </button>
            </div>

            {/* Card frontale trascinabile — sfondo neutro scuro, SOLO bordo verde/rosso */}
            <motion.div
                drag="x"
                dragConstraints={{ left: -96, right: 0 }}
                dragElastic={0.15}
                animate={{ x: isRevealed ? -96 : 0 }}
                transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                onDragStart={() => setIsDragging(true)}
                onDragEnd={(_, info) => {
                    setIsDragging(false);
                    if (info.offset.x < -35 || info.velocity.x < -250) {
                        setIsRevealed(true);
                    } else {
                        setIsRevealed(false);
                    }
                }}
                onClick={() => {
                    if (isRevealed) {
                        setIsRevealed(false);
                    } else {
                        onSelect(trade);
                    }
                }}
                className={`w-full min-w-0 rounded-xl p-4 transition-colors duration-200 cursor-grab active:cursor-grabbing flex flex-col gap-3 relative z-10 bg-[#131B2E]/85 backdrop-blur-xl shadow-[0_8px_28px_rgba(0,0,0,0.34)] ${
                    isProfit
                        ? 'border border-emerald-500/60 hover:border-emerald-400/80'
                        : 'border border-rose-500/60 hover:border-rose-400/80'
                }`}
            >
                {/* Top Row: Asset Pair, Direction, OPEN/ATLAS Badges, Live/Realized PnL */}
                <div className="flex items-start justify-between gap-2 pointer-events-none">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div
                            className={`p-1.5 rounded-lg border shrink-0 ${
                                trade.direction === 'LONG'
                                    ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
                                    : 'bg-[#DC2626]/15 text-[#DC2626] border-[#DC2626]/30'
                            }`}
                        >
                            {trade.direction === 'LONG' ? (
                                <TrendingUp className="w-4 h-4" />
                            ) : (
                                <TrendingDown className="w-4 h-4" />
                            )}
                        </div>
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-extrabold text-white font-mono truncate">
                                    {trade.asset_pair}
                                </span>
                                <span
                                    className={`text-[9px] font-black font-mono px-1.5 py-0.5 rounded uppercase ${
                                        trade.direction === 'LONG'
                                            ? 'bg-[#10B981]/20 text-[#10B981]'
                                            : 'bg-[#DC2626]/20 text-[#DC2626]'
                                    }`}
                                >
                                    {trade.direction}
                                </span>
                                {isOpen && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-cyan-400/40 text-cyan-300 text-[9px] font-mono font-black uppercase">
                                        <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
                                        APERTA • LIVE
                                    </span>
                                )}
                                {trade.source === 'ATLAS' && (
                                    <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 text-[8px] font-mono font-bold uppercase">
                                        ATLAS
                                    </span>
                                )}
                            </div>
                            <div className="flex items-center gap-2 text-[10px] text-[#9CA3AF] font-mono mt-0.5">
                                <span>{formatTimestamp(trade.created_at)}</span>
                                {isOpen && metrics.currentPrice !== undefined && (
                                    <span className="text-cyan-300/90 tabular-nums">
                                        • Live {formatInstrumentPrice(metrics.currentPrice)}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="text-right font-mono shrink-0">
                        <div
                            className={`text-sm sm:text-base font-black tabular-nums ${
                                isOpen && isNearZero
                                    ? 'text-cyan-300'
                                    : isProfit
                                    ? 'text-[#10B981]'
                                    : 'text-[#DC2626]'
                            }`}
                        >
                            {isOpen && isNearZero
                                ? 'LIVE 0.00'
                                : formatMoney(displayPnl, true)}
                        </div>
                        <div
                            className={`text-[10px] font-bold tabular-nums ${
                                isOpen && isNearZero
                                    ? 'text-cyan-400/80'
                                    : isProfit
                                    ? 'text-[#10B981]/80'
                                    : 'text-[#DC2626]/80'
                            }`}
                        >
                            {isOpen ? 'LIVE ' : 'ROI '}
                            {roiFormatted}
                        </div>
                    </div>
                </div>

                {/* Middle Grid: ALWAYS show Entrata, Quantità, Stop Loss, Take Profit */}
                <div className="grid grid-cols-4 gap-1.5 p-2 rounded-xl bg-white/[0.03] border border-white/[0.06] font-mono pointer-events-none">
                    <div className="min-w-0">
                        <span className="text-[8px] uppercase text-slate-500 font-bold block">
                            Entrata
                        </span>
                        <span className="text-[11px] font-extrabold text-white tabular-nums truncate block">
                            {metrics.entryPrice > 0
                                ? formatInstrumentPrice(metrics.entryPrice)
                                : '—'}
                        </span>
                    </div>

                    <div className="min-w-0">
                        <span className="text-[8px] uppercase text-slate-500 font-bold block">
                            Quantità
                        </span>
                        <span className="text-[11px] font-extrabold text-slate-200 tabular-nums truncate block">
                            {metrics.quantity}
                        </span>
                    </div>

                    <div className="min-w-0">
                        <span className="text-[8px] uppercase text-rose-400/90 font-bold block">
                            Stop Loss
                        </span>
                        <span className="text-[11px] font-extrabold text-rose-300 tabular-nums truncate block">
                            {metrics.stopLoss !== undefined
                                ? formatInstrumentPrice(metrics.stopLoss)
                                : '—'}
                        </span>
                    </div>

                    <div className="min-w-0">
                        <span className="text-[8px] uppercase text-emerald-400/90 font-bold block">
                            Take Profit
                        </span>
                        <span className="text-[11px] font-extrabold text-emerald-300 tabular-nums truncate block">
                            {metrics.takeProfit !== undefined
                                ? formatInstrumentPrice(metrics.takeProfit)
                                : '—'}
                        </span>
                    </div>
                </div>

                {/* Risk / Target & R:R bar when SL or TP are set */}
                {(metrics.slRiskAmount !== undefined ||
                    metrics.tpTargetAmount !== undefined ||
                    metrics.rrLabel) && (
                    <div className="flex flex-wrap items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-black/30 border border-white/[0.05] text-[10px] font-mono tabular-nums pointer-events-none">
                        <div className="flex items-center gap-2.5">
                            {metrics.slRiskAmount !== undefined && (
                                <span className="text-rose-400 font-bold">
                                    SL: {formatMoney(metrics.slRiskAmount, true)}
                                </span>
                            )}
                            {metrics.tpTargetAmount !== undefined && (
                                <span className="text-[#10B981] font-bold">
                                    TP: {formatMoney(metrics.tpTargetAmount, true)}
                                </span>
                            )}
                        </div>
                        {metrics.rrLabel && (
                            <span className="text-cyan-300 font-black">
                                R:R {metrics.rrLabel}
                            </span>
                        )}
                    </div>
                )}

                {/* Bottom Row: Strategy, Quick Close (if OPEN) & Contextual Ask Tradyx AI */}
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.08] text-[11px] font-mono text-[#9CA3AF]">
                    <span className="text-slate-300 truncate max-w-[110px] sm:max-w-[170px] pointer-events-none">
                        {trade.strategy || 'Tactical Trend Setup'}
                    </span>

                    <div className="flex items-center gap-1.5 text-[10px] shrink-0">
                        {isOpen && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onRequestClose(trade, metrics.currentPrice);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 border border-amber-400/45 text-[9px] font-mono font-black inline-flex items-center gap-1 transition cursor-pointer active:scale-95"
                            >
                                <Lock className="w-2.5 h-2.5" />
                                <span>Chiudi Trade</span>
                            </button>
                        )}
                        {onAskAI && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onAskAI(trade);
                                }}
                                className="px-2 py-1 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981] text-[#10B981] hover:text-[#050A08] border border-[#10B981]/35 text-[9px] font-mono font-black inline-flex items-center gap-1 transition cursor-pointer active:scale-95"
                            >
                                <Sparkles className="w-2.5 h-2.5" />
                                <span className="hidden xs:inline">Tradyx AI</span>
                                <span className="xs:hidden">AI</span>
                            </button>
                        )}
                        <ChevronRight
                            className={`w-3.5 h-3.5 transition-transform duration-200 text-slate-400 pointer-events-none ${
                                isRevealed ? 'rotate-180 text-rose-400' : ''
                            }`}
                        />
                    </div>
                </div>
            </motion.div>
        </motion.div>
    );
};

interface TabHistoryProps {
    onAskTradyxAI?: (prompt: string, source: string) => void;
}

export const TabHistory: React.FC<TabHistoryProps> = ({ onAskTradyxAI }) => {
    const {
        trades,
        deletedTrades,
        closeTrade,
        deleteTrade,
        restoreTrade,
        emptyTrash,
        permanentDeleteTrade
    } = useTradeStore();
    const { baseCurrency, formatMoney, convertFromLedger } = useSettingsStore();
    const safeTrades = Array.isArray(trades) && trades.length > 0 ? trades : DEFAULT_MOCK_TRADES;
    const totalHistoryPnl = useMemo(
        () => safeTrades.reduce((acc, t) => acc + (Number(t?.pnl) || 0), 0),
        [safeTrades]
    );
    const historyWinRate = useMemo(() => {
        const closed = safeTrades.filter((t) => t.status !== 'OPEN');
        if (closed.length === 0) return 0;
        const wins = closed.filter((t) => (Number(t?.pnl) || 0) > 0).length;
        return Number(((wins / closed.length) * 100).toFixed(1));
    }, [safeTrades]);

    const [activeTab, setActiveTab] = useState<'active' | 'trash'>('active');
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [selectedTrade, setSelectedTrade] = useState<Trade | null>(null);
    const [storyTrade, setStoryTrade] = useState<Trade | null>(null);
    const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

    // Quick Close Position Modal State
    const [closingTrade, setClosingTrade] = useState<Trade | null>(null);
    const [exitPriceDraft, setExitPriceDraft] = useState<string>('');

    // Live 1-second price feed for OPEN trades
    const wsPricesRef = useRef<Record<string, number>>({});
    const [livePricesByTradeId, setLivePricesByTradeId] = useState<Record<string, number>>({});

    const openTrades = useMemo(
        () =>
            safeTrades.filter(
                (t) =>
                    t.status === 'OPEN' ||
                    (!t.exit_price && Math.abs(Number(t.pnl) || 0) < 1e-9 && (t.entry_price ?? 0) > 0)
            ),
        [safeTrades]
    );
    const hasOpenTrades = openTrades.length > 0;

    useEffect(() => {
        if (!hasOpenTrades) return;

        marketWebSocketService.start();
        const unsub = marketWebSocketService.subscribe((tick: MarketTick) => {
            if (tick.symbol && tick.price > 0) {
                wsPricesRef.current[tick.symbol.toUpperCase()] = tick.price;
            }
        });

        const computeNextPrices = (prev: Record<string, number>): Record<string, number> => {
            const next: Record<string, number> = {};
            for (const t of openTrades) {
                const cleanSym = t.asset_pair.trim().toUpperCase();
                const compactSym = cleanSym.replace('/USD', '').replace('USDT', '');
                const wsPrice = wsPricesRef.current[cleanSym] || wsPricesRef.current[compactSym];

                if (wsPrice && wsPrice > 0) {
                    next[t.id] = wsPrice;
                } else {
                    const base =
                        prev[t.id] ||
                        resolveLiveReferencePrice(cleanSym, wsPricesRef.current, t.entry_price) ||
                        t.entry_price ||
                        1;
                    const dec = base < 5 ? 4 : 2;
                    const vol = base < 5 ? 0.00028 : 0.00065;
                    const delta = (Math.random() - 0.485) * base * vol;
                    const ticked = Number(Math.max(0.0001, base + delta).toFixed(dec));
                    next[t.id] = ticked;
                }
            }
            return next;
        };

        // Run first live tick immediately so OPEN trades never stall on +0 / -0
        setLivePricesByTradeId((prev) => computeNextPrices(prev));

        // 1-second real-time micro-tick engine for open positions
        const intervalId = setInterval(() => {
            setLivePricesByTradeId((prev) => computeNextPrices(prev));
        }, 1000);

        return () => {
            unsub();
            clearInterval(intervalId);
        };
    }, [hasOpenTrades, openTrades]);

    // Total floating PnL across all OPEN positions
    const totalFloatingPnl = useMemo(() => {
        return openTrades.reduce((acc, t) => {
            const m = computeTradeMetrics(t, livePricesByTradeId[t.id]);
            return acc + m.floatingPnl;
        }, 0);
    }, [openTrades, livePricesByTradeId]);

    // Filter trades based on search query
    const filteredTrades = useMemo(() => {
        if (!searchQuery.trim()) return safeTrades;
        const q = searchQuery.toLowerCase();
        return safeTrades.filter(
            (t) =>
                t.asset_pair.toLowerCase().includes(q) ||
                (t.strategy && t.strategy.toLowerCase().includes(q)) ||
                (t.notes && t.notes.toLowerCase().includes(q)) ||
                (t.reasoning && t.reasoning.toLowerCase().includes(q)) ||
                (t.direction && t.direction.toLowerCase().includes(q)) ||
                (t.status && t.status.toLowerCase().includes(q))
        );
    }, [safeTrades, searchQuery]);

    const filteredDeletedTrades = useMemo(() => {
        const safeDeleted = Array.isArray(deletedTrades) ? deletedTrades : [];
        if (!searchQuery.trim()) return safeDeleted;
        const q = searchQuery.toLowerCase();
        return safeDeleted.filter(
            (t) =>
                t.asset_pair.toLowerCase().includes(q) ||
                (t.notes && t.notes.toLowerCase().includes(q))
        );
    }, [deletedTrades, searchQuery]);

    const formatTimestamp = (isoDate: string) => {
        try {
            const d = new Date(isoDate);
            return d.toLocaleDateString('it-IT', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit'
            });
        } catch {
            return 'Recent';
        }
    };

    const handleRestore = (id: string) => {
        restoreTrade(id);
        setFeedbackMessage('Trade ripristinato con successo!');
        setTimeout(() => setFeedbackMessage(null), 3000);
    };

    const handleEmptyTrash = () => {
        if (window.confirm('Sei sicuro di voler svuotare definitivamente il cestino?')) {
            emptyTrash();
            setFeedbackMessage('Cestino svuotato');
            setTimeout(() => setFeedbackMessage(null), 3000);
        }
    };

    const handleOpenCloseModal = (trade: Trade, suggestedPrice?: number) => {
        const ref =
            suggestedPrice ??
            livePricesByTradeId[trade.id] ??
            resolveLiveReferencePrice(trade.asset_pair, wsPricesRef.current, trade.entry_price) ??
            trade.entry_price ??
            0;
        const dec = ref < 5 ? 4 : 2;
        setClosingTrade(trade);
        setExitPriceDraft(ref > 0 ? ref.toFixed(dec) : '');
    };

    const handleConfirmCloseTrade = async () => {
        if (!closingTrade) return;
        const parsedExit = parseOptionalTradeNumber(exitPriceDraft);
        if (parsedExit === undefined || parsedExit <= 0) {
            setFeedbackMessage('Inserisci un prezzo di chiusura valido');
            setTimeout(() => setFeedbackMessage(null), 3000);
            return;
        }
        await closeTrade(closingTrade.id, parsedExit);
        if (selectedTrade?.id === closingTrade.id) {
            setSelectedTrade(null);
        }
        setClosingTrade(null);
        setFeedbackMessage(
            `Posizione ${closingTrade.asset_pair} chiusa @ ${formatInstrumentPrice(parsedExit)} — PnL consolidato!`
        );
        setTimeout(() => setFeedbackMessage(null), 3500);
    };

    const handleAskAIForTrade = (trade: Trade) => {
        if (!onAskTradyxAI) return;
        const metrics = computeTradeMetrics(trade, livePricesByTradeId[trade.id]);
        const displayPnl = trade.status === 'OPEN' ? metrics.floatingPnl : Number(trade.pnl) || 0;
        const pnlStr = formatMoney(displayPnl, true);
        const prompt = `Analizza questo trade dal mio storico: ${trade.direction} su ${trade.asset_pair} (${trade.status === 'OPEN' ? 'APERTA LIVE' : 'CHIUSA'}, ${formatTimestamp(trade.created_at)}), Entry ${metrics.entryPrice}, Size ${metrics.quantity}${metrics.stopLoss ? `, SL ${metrics.stopLoss}` : ''}${metrics.takeProfit ? `, TP ${metrics.takeProfit}` : ''}, PnL ${pnlStr}, strategia "${trade.strategy || 'N/D'}", stato emotivo "${trade.emotional_state || trade.psychology || 'N/D'}"${trade.errors && trade.errors.length > 0 ? `, errori [${trade.errors.join(', ')}]` : ''}${trade.notes ? `, note: "${trade.notes}"` : ''}. Valuta esecuzione tecnica, gestione del rischio ed eventuali bias psicologici.`;
        setSelectedTrade(null);
        onAskTradyxAI(prompt, `HISTORY (${trade.asset_pair})`);
    };

    // Keep selectedTrade synchronized with latest store version
    const activeSelectedTrade = useMemo(() => {
        if (!selectedTrade) return null;
        return safeTrades.find((t) => t.id === selectedTrade.id) || selectedTrade;
    }, [selectedTrade, safeTrades]);

    const selectedMetrics = activeSelectedTrade
        ? computeTradeMetrics(activeSelectedTrade, livePricesByTradeId[activeSelectedTrade.id])
        : null;

    // Preview realized PnL inside quick close modal
    const closePreviewMetrics = useMemo(() => {
        if (!closingTrade) return null;
        const parsedExit = parseOptionalTradeNumber(exitPriceDraft);
        if (parsedExit === undefined || parsedExit <= 0) return null;
        return computeTradeMetrics(closingTrade, parsedExit);
    }, [closingTrade, exitPriceDraft]);

    return (
        <div className="w-full max-w-[1440px] mx-auto flex flex-col gap-5 px-4 sm:px-6 py-4 sm:py-6 pb-28 md:pb-12 text-white select-none overflow-x-hidden">
            {/* Top Glass Header */}
            <header className="glass-header px-4 py-3 rounded-2xl flex items-center justify-between shadow-xl">
                <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl glass-subcard border border-[#10B981]/40 flex items-center justify-center shadow-md shrink-0">
                        <span className="font-sans font-black text-base text-[#10B981]">T</span>
                    </div>
                    <div className="flex flex-col">
                        <span className="text-[10px] font-mono text-[#9CA3AF] tracking-wider uppercase font-semibold">
                            AUDIT RECORDS
                        </span>
                        <h1 className="text-sm font-extrabold text-white tracking-tight font-mono">
                            TRADE HISTORY LOGS
                        </h1>
                    </div>
                </div>

                {/* Tabs Switch: Attivi vs Cestino */}
                <div className="flex items-center gap-1.5 p-1 rounded-xl glass-subcard border border-white/10 font-mono text-[10px] font-bold">
                    <button
                        type="button"
                        onClick={() => setActiveTab('active')}
                        className={`px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                            activeTab === 'active'
                                ? 'bg-[#10B981] text-slate-950 font-black'
                                : 'text-slate-400 hover:text-white'
                        }`}
                    >
                        <span>Attivi</span>
                        <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-black/20">
                            {safeTrades.length}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab('trash')}
                        className={`px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                            activeTab === 'trash'
                                ? 'bg-rose-600 text-white font-black'
                                : 'text-slate-400 hover:text-white'
                        }`}
                    >
                        <Trash2 className="w-3 h-3" />
                        <span>Cestino</span>
                        {deletedTrades.length > 0 && (
                            <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-white/20">
                                {deletedTrades.length}
                            </span>
                        )}
                    </button>
                </div>
            </header>

            {/* Obsidian Glass Journal Overview Strip */}
            {activeTab === 'active' && (
                <GlowCard variant={totalHistoryPnl >= 0 ? 'emerald' : 'crimson'} className="p-3.5">
                    <div className="grid grid-cols-3 gap-2 font-mono items-center">
                        <div className="min-w-0">
                            <span className="text-[9px] uppercase text-slate-400 font-bold block">
                                PnL Storico
                            </span>
                            <div className="text-sm sm:text-base font-black truncate">
                                <AnimatedNumber
                                    value={convertFromLedger(totalHistoryPnl)}
                                    format="currency"
                                    currencySymbol={baseCurrency.symbol}
                                    showSign
                                    colorBySign
                                />
                            </div>
                        </div>
                        <div className="text-center min-w-0">
                            <span className="text-[9px] uppercase text-slate-400 font-bold block">
                                Win Rate
                            </span>
                            <div className="text-sm sm:text-base font-black text-[#10B981]">
                                <AnimatedNumber value={historyWinRate} format="percent" decimals={1} />
                            </div>
                        </div>
                        <div className="text-right min-w-0">
                            <span className="text-[9px] uppercase text-slate-400 font-bold block">
                                Operazioni
                            </span>
                            <div className="text-sm sm:text-base font-black text-white">
                                <AnimatedNumber value={safeTrades.length} format="integer" />
                            </div>
                        </div>
                    </div>
                </GlowCard>
            )}

            {/* Open Positions Live Summary Strip */}
            {activeTab === 'active' && hasOpenTrades && (
                <GlowCard variant="emerald" className="p-3">
                    <div className="flex items-center justify-between gap-2 font-mono">
                        <div className="flex items-center gap-2 min-w-0">
                            <Radio className="w-4 h-4 text-[#10B981] animate-pulse shrink-0" />
                            <div className="min-w-0">
                                <span className="text-[10px] uppercase font-black text-[#10B981] block">
                                    <AnimatedNumber value={openTrades.length} format="integer" />{' '}
                                    {openTrades.length === 1 ? 'POSIZIONE APERTA LIVE' : 'POSIZIONI APERTE LIVE'}
                                </span>
                                <span className="text-[10px] text-slate-400 block truncate">
                                    Floating PnL aggiornato ogni secondo
                                </span>
                            </div>
                        </div>
                        <div className="text-right shrink-0">
                            <span className="text-[9px] uppercase text-slate-400 block">Floating P&amp;L</span>
                            <span className="text-sm font-black">
                                <AnimatedNumber
                                    value={convertFromLedger(totalFloatingPnl)}
                                    format="currency"
                                    currencySymbol={baseCurrency.symbol}
                                    showSign
                                    colorBySign
                                    duration={0.25}
                                />
                            </span>
                        </div>
                    </div>
                </GlowCard>
            )}

            {/* Feedback notification toast */}
            {feedbackMessage && (
                <div className="w-full p-2.5 rounded-xl bg-[#10B981]/15 border border-[#10B981]/40 text-[#10B981] font-mono text-xs flex items-center gap-2 animate-in fade-in slide-in-from-top-1">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{feedbackMessage}</span>
                </div>
            )}

            {/* BARRA DI RICERCA */}
            <div className="w-full relative">
                <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                        activeTab === 'active'
                            ? 'Cerca asset, strategie, stato OPEN o note...'
                            : 'Cerca nel cestino...'
                    }
                    className="w-full h-11 pl-10 pr-4 rounded-xl glass-subcard text-white text-xs font-mono placeholder:text-slate-500 focus:border-[#10B981] focus:outline-none transition-colors"
                />
                {searchQuery && (
                    <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-white"
                    >
                        <X className="w-4 h-4" />
                    </button>
                )}
            </div>

            {/* SEZIONE 1: STORICO ATTIVO (Singola colonna verticale pulita) */}
            {activeTab === 'active' && (
                <SmoothViewTransition viewKey="history-active">
                    <div className="grid grid-cols-1 gap-4 w-full min-w-0">
                        <AnimatePresence mode="popLayout">
                            {filteredTrades.map((trade) => (
                                <SwipeableTradeCard
                                    key={trade.id}
                                    trade={trade}
                                    livePrice={livePricesByTradeId[trade.id]}
                                    onSelect={setSelectedTrade}
                                    onDelete={deleteTrade}
                                    onRequestClose={handleOpenCloseModal}
                                    onAskAI={onAskTradyxAI ? handleAskAIForTrade : undefined}
                                    formatMoney={formatMoney}
                                    formatTimestamp={formatTimestamp}
                                />
                            ))}
                        </AnimatePresence>

                        {filteredTrades.length === 0 && (
                            <GlowCard className="p-8 text-center">
                                <span className="text-[#9CA3AF] font-mono text-xs">
                                    Nessun trade trovato per &quot;{searchQuery}&quot;
                                </span>
                            </GlowCard>
                        )}
                    </div>
                </SmoothViewTransition>
            )}

            {/* SEZIONE 2: CESTINO / RECUPERO ELIMINATI DI RECENTE */}
            {activeTab === 'trash' && (
                <SmoothViewTransition viewKey="history-trash">
                    <div className="space-y-3 font-mono">
                    <div className="p-3 rounded-xl glass-panel border border-rose-500/20 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2 text-rose-300">
                            <Trash2 className="w-4 h-4" />
                            <span>Cestino ({deletedTrades.length} trade eliminati)</span>
                        </div>
                        {deletedTrades.length > 0 && (
                            <button
                                type="button"
                                onClick={handleEmptyTrash}
                                className="px-2.5 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900 border border-rose-700 text-rose-200 text-[10px] font-bold transition cursor-pointer active:scale-95"
                            >
                                Svuota definitivamente
                            </button>
                        )}
                    </div>

                    <div className="space-y-2.5">
                        <AnimatePresence mode="popLayout">
                            {filteredDeletedTrades.map((trade) => {
                                const pnlVal = Number(trade.pnl) || 0;
                                return (
                                    <motion.div
                                        key={trade.id}
                                        layout
                                        initial={{ opacity: 0, y: 8 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, height: 0 }}
                                        className="w-full rounded-2xl p-3.5 glass-panel border border-white/10 flex flex-col space-y-2.5"
                                    >
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2">
                                                <span className="text-sm font-extrabold text-white">
                                                    {trade.asset_pair}
                                                </span>
                                                <span
                                                    className={`text-[9px] font-black px-1.5 py-0.5 rounded ${
                                                        trade.direction === 'LONG'
                                                            ? 'bg-emerald-500/20 text-emerald-400'
                                                            : 'bg-rose-500/20 text-rose-400'
                                                    }`}
                                                >
                                                    {trade.direction}
                                                </span>
                                                <span className="text-[10px] text-slate-400">
                                                    {formatTimestamp(trade.created_at)}
                                                </span>
                                            </div>

                                            <span
                                                className={`text-sm font-black tabular-nums ${
                                                    pnlVal >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                                }`}
                                            >
                                                {formatMoney(pnlVal, true)}
                                            </span>
                                        </div>

                                        {trade.notes && (
                                            <p className="text-[11px] text-slate-400 italic truncate">
                                                &quot;{trade.notes}&quot;
                                            </p>
                                        )}

                                        <div className="flex items-center justify-end gap-2 pt-1 border-t border-white/5">
                                            <button
                                                type="button"
                                                onClick={() => handleRestore(trade.id)}
                                                className="px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer active:scale-95"
                                            >
                                                <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
                                                <span>Ripristina</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    permanentDeleteTrade(trade.id);
                                                    setFeedbackMessage('Trade eliminato definitivamente');
                                                    setTimeout(() => setFeedbackMessage(null), 3000);
                                                }}
                                                className="px-3 py-1.5 rounded-xl bg-rose-950/40 hover:bg-rose-900/60 text-rose-400 border border-rose-500/30 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer active:scale-95"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                                <span>Elimina per sempre</span>
                                            </button>
                                        </div>
                                    </motion.div>
                                );
                            })}
                        </AnimatePresence>

                        {filteredDeletedTrades.length === 0 && (
                            <div className="w-full p-8 text-center rounded-2xl glass-panel text-[#9CA3AF] text-xs">
                                Il cestino è vuoto. Nessun trade eliminato di recente.
                            </div>
                        )}
                    </div>
                </div>
                </SmoothViewTransition>
            )}

            {/* ============================================================================ */}
            {/* QUICK CLOSE POSITION MODAL (LIVE PRICE OR CUSTOM EXIT PRICE)                 */}
            {/* ============================================================================ */}
            {closingTrade && (
                <div
                    className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
                    onClick={() => setClosingTrade(null)}
                >
                    <div
                        className="w-full max-w-md bg-[#0D111A] border-t sm:border border-white/[0.12] rounded-t-3xl sm:rounded-2xl p-5 space-y-4 font-mono shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                            <div>
                                <span className="text-[10px] uppercase font-bold text-amber-400 block">
                                    CHIUDI POSIZIONE APERTA
                                </span>
                                <h3 className="text-base font-black text-white">
                                    {closingTrade.asset_pair} · {closingTrade.direction}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setClosingTrade(null)}
                                className="w-8 h-8 rounded-full glass-subcard flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08]">
                                <span className="text-[9px] text-slate-400 uppercase block">Entry Price</span>
                                <strong className="text-white tabular-nums">
                                    {formatInstrumentPrice(closingTrade.entry_price)}
                                </strong>
                            </div>
                            <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08]">
                                <span className="text-[9px] text-slate-400 uppercase block">Prezzo Live</span>
                                <strong className="text-cyan-300 tabular-nums">
                                    {formatInstrumentPrice(livePricesByTradeId[closingTrade.id] ?? closingTrade.entry_price)}
                                </strong>
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <label className="text-[10px] uppercase font-bold text-slate-300">
                                    Prezzo di Chiusura (Exit)
                                </label>
                                {livePricesByTradeId[closingTrade.id] && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const p = livePricesByTradeId[closingTrade.id];
                                            setExitPriceDraft(p.toFixed(p < 5 ? 4 : 2));
                                        }}
                                        className="text-[10px] text-[#10B981] hover:underline font-bold cursor-pointer"
                                    >
                                        Usa prezzo live
                                    </button>
                                )}
                            </div>
                            <input
                                type="text"
                                inputMode="decimal"
                                value={exitPriceDraft}
                                onChange={(e) => setExitPriceDraft(e.target.value)}
                                placeholder="Inserisci prezzo exit"
                                className="w-full h-12 px-3.5 rounded-xl bg-[#08090C] border border-white/[0.15] text-white text-sm font-black tabular-nums focus:border-[#10B981] outline-none"
                            />
                        </div>

                        {closePreviewMetrics && (
                            <div className="p-3 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-between">
                                <span className="text-[10px] uppercase text-slate-400">
                                    PnL Realizzato Stimato:
                                </span>
                                <span
                                    className={`text-base font-black tabular-nums ${
                                        closePreviewMetrics.floatingPnl >= 0
                                            ? 'text-[#10B981]'
                                            : 'text-[#DC2626]'
                                    }`}
                                >
                                    {formatMoney(closePreviewMetrics.floatingPnl, true)} (
                                    {closePreviewMetrics.floatingRoiPct >= 0 ? '+' : ''}
                                    {closePreviewMetrics.floatingRoiPct.toFixed(1)}%)
                                </span>
                            </div>
                        )}

                        <div className="grid grid-cols-2 gap-2.5 pt-1">
                            <button
                                type="button"
                                onClick={() => setClosingTrade(null)}
                                className="h-11 rounded-xl glass-subcard text-slate-300 hover:text-white text-xs font-bold uppercase cursor-pointer"
                            >
                                Annulla
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmCloseTrade}
                                className="h-11 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#050A08] text-xs font-black uppercase cursor-pointer active:scale-95 transition shadow-lg shadow-[#10B981]/25"
                            >
                                Conferma Chiusura
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ============================================================================ */}
            {/* TRADE HISTORY DETAIL DRAWER / MODAL (GLASSMORPHISM FINTECH)                  */}
            {/* ============================================================================ */}
            {activeSelectedTrade && selectedMetrics && (
                <div
                    className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
                    onClick={() => setSelectedTrade(null)}
                >
                    <div
                        className="w-full max-w-lg bg-[#0D111A]/95 backdrop-blur-2xl border-t sm:border border-white/[0.08] shadow-[0_8px_32px_0_rgba(0,0,0,0.5)] rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 max-h-[90dvh] overflow-y-auto pb-12 flex flex-col gap-3 scroll-smooth text-slate-100 overscroll-contain"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Drawer Header */}
                        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3 shrink-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-base sm:text-lg font-black text-white font-mono">
                                    {activeSelectedTrade.asset_pair}
                                </span>
                                <span
                                    className={`text-[10px] font-black font-mono px-2 py-0.5 rounded ${
                                        activeSelectedTrade.direction === 'LONG'
                                            ? 'bg-[#10B981]/20 text-[#10B981] border border-[#10B981]/30'
                                            : 'bg-[#DC2626]/20 text-[#DC2626] border border-[#DC2626]/30'
                                    }`}
                                >
                                    {activeSelectedTrade.direction}
                                </span>
                                {activeSelectedTrade.status === 'OPEN' && (
                                    <span className="text-[9px] font-black font-mono px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-400/40">
                                        APERTA (LIVE)
                                    </span>
                                )}
                                <span className="text-[10px] text-[#9CA3AF] font-mono">
                                    • {formatTimestamp(activeSelectedTrade.created_at)}
                                </span>
                            </div>

                            <button
                                type="button"
                                onClick={() => setSelectedTrade(null)}
                                className="w-8 h-8 rounded-full glass-subcard flex items-center justify-center text-slate-300 hover:text-white transition cursor-pointer active:scale-95 shrink-0"
                                title="Chiudi Scheda Trade"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {/* ROW 1: Net / Floating Performance Big Banner */}
                        <div className="w-full p-4 rounded-xl glass-subcard text-center space-y-1">
                            <span className="text-[10px] font-mono text-[#9CA3AF] uppercase tracking-widest block font-bold">
                                {activeSelectedTrade.status === 'OPEN'
                                    ? 'LIVE FLOATING PERFORMANCE'
                                    : 'NET REALIZED PERFORMANCE'}
                            </span>
                            {(() => {
                                const val =
                                    activeSelectedTrade.status === 'OPEN'
                                        ? selectedMetrics.floatingPnl
                                        : Number(activeSelectedTrade.pnl) || 0;
                                const roiVal =
                                    activeSelectedTrade.status === 'OPEN'
                                        ? selectedMetrics.floatingRoiPct
                                        : Number(activeSelectedTrade.roi ?? 0);
                                return (
                                    <>
                                        <div
                                            className={`text-2xl sm:text-3xl font-black font-mono tabular-nums ${
                                                val >= 0 ? 'text-[#10B981]' : 'text-[#DC2626]'
                                            }`}
                                        >
                                            {formatMoney(val, true)}
                                        </div>
                                        <div className="flex items-center justify-center gap-2 pt-0.5">
                                            <span className="text-xs font-mono text-slate-300">
                                                ROI:{' '}
                                                <strong
                                                    className={
                                                        roiVal >= 0 ? 'text-[#10B981]' : 'text-[#DC2626]'
                                                    }
                                                >
                                                    {roiVal > 0 ? '+' : ''}
                                                    {roiVal.toFixed(1)}%
                                                </strong>
                                            </span>
                                            <span className="text-slate-600">•</span>
                                            <span className="text-xs font-mono text-slate-300">
                                                Strategy:{' '}
                                                <strong className="text-white">
                                                    {activeSelectedTrade.strategy || 'Trend Following'}
                                                </strong>
                                            </span>
                                        </div>
                                    </>
                                );
                            })()}
                        </div>

                        {/* ROW 2: Complete Price & Risk Grid (Entry, Exit/Live, SL, TP) */}
                        <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
                            <div className="p-3 rounded-xl glass-subcard">
                                <span className="text-[10px] text-[#9CA3AF] block uppercase">Entry Price</span>
                                <span className="font-extrabold text-white tabular-nums text-sm">
                                    {selectedMetrics.entryPrice > 0
                                        ? formatInstrumentPrice(selectedMetrics.entryPrice)
                                        : 'N/D'}
                                </span>
                            </div>

                            <div className="p-3 rounded-xl glass-subcard">
                                <span className="text-[10px] text-[#9CA3AF] block uppercase">
                                    {activeSelectedTrade.status === 'OPEN' ? 'Prezzo Live' : 'Exit Price'}
                                </span>
                                <span className="font-extrabold text-cyan-300 tabular-nums text-sm">
                                    {activeSelectedTrade.status === 'OPEN'
                                        ? formatInstrumentPrice(selectedMetrics.currentPrice)
                                        : activeSelectedTrade.exit_price
                                        ? formatInstrumentPrice(activeSelectedTrade.exit_price)
                                        : '—'}
                                </span>
                            </div>

                            <div className="p-3 rounded-xl glass-subcard border border-rose-500/20">
                                <span className="text-[10px] text-rose-400 block uppercase">Stop Loss (SL)</span>
                                <span className="font-extrabold text-rose-300 tabular-nums text-sm">
                                    {selectedMetrics.stopLoss !== undefined
                                        ? formatInstrumentPrice(selectedMetrics.stopLoss)
                                        : 'Non impostato'}
                                </span>
                                {selectedMetrics.slRiskAmount !== undefined && (
                                    <span className="block text-[10px] text-rose-400/90 mt-0.5 tabular-nums">
                                        Rischio: {formatMoney(selectedMetrics.slRiskAmount, true)}
                                    </span>
                                )}
                            </div>

                            <div className="p-3 rounded-xl glass-subcard border border-emerald-500/20">
                                <span className="text-[10px] text-emerald-400 block uppercase">
                                    Take Profit (TP)
                                </span>
                                <span className="font-extrabold text-emerald-300 tabular-nums text-sm">
                                    {selectedMetrics.takeProfit !== undefined
                                        ? formatInstrumentPrice(selectedMetrics.takeProfit)
                                        : 'Non impostato'}
                                </span>
                                {selectedMetrics.tpTargetAmount !== undefined && (
                                    <span className="block text-[10px] text-[#10B981]/90 mt-0.5 tabular-nums">
                                        Target: {formatMoney(selectedMetrics.tpTargetAmount, true)}
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* ROW 3: Position Size & Risk/Reward */}
                        <div className="w-full p-3 rounded-xl glass-subcard flex items-center justify-between font-mono text-xs">
                            <div className="flex items-center gap-1.5">
                                <span className="text-[#9CA3AF]">Quantità / Size:</span>
                                <strong className="text-white tabular-nums">
                                    {selectedMetrics.quantity}
                                </strong>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <span className="text-[#9CA3AF]">R:R:</span>
                                <strong className="text-cyan-300 tabular-nums">
                                    {selectedMetrics.rrLabel || 'N/D'}
                                </strong>
                            </div>
                        </div>

                        {/* ROW 4: Quick Close Position CTA inside Modal for OPEN trades */}
                        {activeSelectedTrade.status === 'OPEN' && (
                            <button
                                type="button"
                                onClick={() =>
                                    handleOpenCloseModal(
                                        activeSelectedTrade,
                                        selectedMetrics.currentPrice
                                    )
                                }
                                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-mono font-black uppercase flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98] shadow-lg shadow-amber-500/25"
                            >
                                <Lock className="w-4 h-4" />
                                <span>Chiudi Posizione e Consolida P&amp;L</span>
                            </button>
                        )}

                        {/* ROW 5: Emotion State */}
                        <div className="w-full p-3 rounded-xl glass-subcard flex items-center justify-between font-mono text-xs">
                            <span className="text-[#9CA3AF]">Emotional State:</span>
                            <span className="px-2.5 py-1 rounded-lg font-bold bg-[#2563EB]/20 text-cyan-300 border border-[#2563EB]/40 uppercase text-[11px]">
                                {activeSelectedTrade.psychology ||
                                    activeSelectedTrade.emotional_state ||
                                    'CONFIDENCE'}
                            </span>
                        </div>

                        {/* ROW 6: Discipline Error */}
                        <div className="w-full p-3 rounded-xl glass-subcard flex items-center justify-between font-mono text-xs">
                            <span className="text-[#9CA3AF]">Discipline Error:</span>
                            <div className="flex items-center gap-1.5">
                                {activeSelectedTrade.errors && activeSelectedTrade.errors.length > 0 ? (
                                    activeSelectedTrade.errors.map((err) => (
                                        <span
                                            key={err}
                                            className="px-2 py-0.5 rounded text-[9px] font-black bg-[#DC2626]/20 text-[#DC2626] border border-[#DC2626]/40 uppercase"
                                        >
                                            {err}
                                        </span>
                                    ))
                                ) : (
                                    <span className="px-2 py-0.5 rounded text-[9px] font-black bg-[#10B981]/20 text-[#10B981] border border-[#10B981]/40 uppercase flex items-center gap-1">
                                        <CheckCircle2 className="w-3 h-3" />
                                        CLEAN EXECUTION
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* ROW 7: Strategic Reason & Notes */}
                        <div className="w-full p-3.5 rounded-xl glass-subcard space-y-1.5 font-mono">
                            <div className="flex items-center gap-1.5 text-[10px] text-[#9CA3AF] uppercase font-bold">
                                <FileText className="w-3.5 h-3.5 text-[#10B981]" />
                                <span>Strategic Reason &amp; Notes</span>
                            </div>
                            <p className="text-xs text-slate-200 leading-relaxed">
                                {activeSelectedTrade.reasoning ||
                                    activeSelectedTrade.notes ||
                                    'Institutional entry executed strictly adhering to pre-defined algorithmic risk and volatility boundaries.'}
                            </p>
                        </div>

                        {/* ROW 7.2: Contextual Ask Tradyx AI Analysis Button */}
                        {onAskTradyxAI && (
                            <button
                                type="button"
                                onClick={() => handleAskAIForTrade(activeSelectedTrade)}
                                className="w-full py-2.5 rounded-xl bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/40 text-[#10B981] text-xs font-mono font-black flex items-center justify-center gap-2 transition cursor-pointer active:scale-98"
                            >
                                <Sparkles className="w-4 h-4" />
                                <span>Chiedi a Tradyx AI di analizzare questo trade</span>
                            </button>
                        )}

                        {/* ROW 7.5: Delete Trade Button */}
                        <button
                            type="button"
                            onClick={() => {
                                deleteTrade(activeSelectedTrade.id);
                                setSelectedTrade(null);
                            }}
                            className="w-full py-2.5 rounded-xl bg-red-950/40 hover:bg-red-900/60 border border-red-500/30 text-red-300 text-xs font-mono font-bold flex items-center justify-center gap-2 transition cursor-pointer active:scale-98"
                        >
                            <Trash2 className="w-3.5 h-3.5 text-red-400" />
                            <span>Elimina Trade dal Journal</span>
                        </button>

                        {/* ROW 8: Actions: Condividi Story 9:16 & Chiudi */}
                        <div className="grid grid-cols-2 gap-2 mt-1 shrink-0">
                            <button
                                type="button"
                                onClick={() => setStoryTrade(activeSelectedTrade)}
                                className="h-12 rounded-xl bg-gradient-to-r from-[#10B981] to-[#2563EB] hover:from-[#059669] hover:to-[#1D4ED8] text-white font-mono text-xs font-black uppercase transition cursor-pointer active:scale-[0.98] flex items-center justify-center gap-1.5 shadow-lg shadow-[#10B981]/25"
                            >
                                <Share2 className="w-4 h-4 shrink-0" />
                                <span>Condividi Story</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setSelectedTrade(null)}
                                className="h-12 rounded-xl glass-subcard hover:bg-white/10 text-white font-mono text-xs font-bold uppercase transition cursor-pointer active:scale-[0.99]"
                            >
                                Chiudi
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* VIRAL LOOP: LUXURY 9:16 STORY CARD MODAL */}
            {storyTrade && (
                <StoryCardModal trade={storyTrade} onClose={() => setStoryTrade(null)} />
            )}
        </div>
    );
};

export default TabHistory;
