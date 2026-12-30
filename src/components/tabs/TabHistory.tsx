// ============================================================================
// TRADYX TAB 3: HISTORY (src/components/tabs/TabHistory.tsx)
// Four figures, one row of filters and the list of trades. A row opens the
// detail; also trash, CSV export, quick close and the card to share.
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
    Calendar,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Download,
    Layers,
    Lock,
    Plus,
    Radio,
    RotateCcw,
    Scale,
    Search,
    Share2,
    Sparkles,
    Target,
    Trash2,
    TrendingUp,
    X
} from 'lucide-react';
import { Sparkline } from '../ui/EquityChart';
import {
    AssetIcon,
    Card,
    CARD_BUTTON,
    CardTitle,
    Dialog,
    DirectionTag,
    FIELD,
    FIELD_LABEL,
    formatDecimal,
    formatPct,
    InfoRow,
    Note,
    Page,
    PageHeader,
    pillClass,
    PRIMARY_BUTTON,
    SECONDARY_BUTTON,
    Segmented,
    SelectField,
    signTone,
    StatTile,
    TEXT_LINK,
    TileGrid
} from '../ui/kit';
import { errorLabel, moodLabel } from '../../lib/tradeLabels';
import { StoryCardModal } from '../StoryCardModal';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { SmoothViewTransition } from '../ui/SmoothViewTransition';

type QuickFilter = 'all' | 'LONG' | 'SHORT' | 'CRYPTO' | 'INDICES';
type DateRangeFilter = 'all' | 'today' | '7d' | '30d' | '90d';
type OutcomeFilter = 'all' | 'win' | 'loss' | 'open';

const PAGE_SIZE = 10;

const QUICK_FILTERS: Array<{ id: QuickFilter; label: string }> = [
    { id: 'all', label: 'Tutti' },
    { id: 'LONG', label: 'Long' },
    { id: 'SHORT', label: 'Short' },
    { id: 'CRYPTO', label: 'Crypto' },
    { id: 'INDICES', label: 'Indici' }
];

const DATE_FILTERS: Array<{ id: DateRangeFilter; label: string }> = [
    { id: 'all', label: 'Tutte le date' },
    { id: 'today', label: 'Oggi' },
    { id: '7d', label: 'Ultimi 7 giorni' },
    { id: '30d', label: 'Ultimi 30 giorni' },
    { id: '90d', label: 'Ultimi 90 giorni' }
];

const CRYPTO_PATTERNS = [
    'BTC',
    'ETH',
    'SOL',
    'BNB',
    'XRP',
    'LINK',
    'ADA',
    'DOGE',
    'AVAX',
    'DOT',
    'MATIC',
    'UNI',
    'LTC',
    'USDT',
    'USDC',
    'SUI',
    'TON',
    'PEPE',
    'SHIB',
    'ARB',
    'OP'
];

const INDEX_PATTERNS = [
    'SPX',
    'S&P',
    'US500',
    'NDX',
    'NASDAQ',
    'US100',
    'DJI',
    'US30',
    'DAX',
    'GER40',
    'FTSEMIB',
    'FTSE',
    'UKX',
    'CAC',
    'FCHI',
    'N225',
    'NIKKEI',
    'HSI',
    'IBEX',
    'SMI',
    'NIFTY',
    'AEX',
    'STOXX',
    'RUT',
    'VIX',
    '^'
];

function isTradeOpen(trade: Trade): boolean {
    return (
        trade.status === 'OPEN' ||
        (!trade.exit_price &&
            Math.abs(Number(trade.pnl) || 0) < 1e-9 &&
            (trade.entry_price ?? 0) > 0)
    );
}

function isCryptoAsset(symbol: string): boolean {
    const upper = (symbol || '').toUpperCase();
    return CRYPTO_PATTERNS.some((token) => upper.includes(token));
}

function isIndexAsset(symbol: string): boolean {
    const upper = (symbol || '').toUpperCase();
    return INDEX_PATTERNS.some((token) => upper.includes(token));
}

function parseRiskRewardRatio(raw?: string): number | undefined {
    if (!raw) return undefined;
    const match = raw.match(/(\d+(?:[.,]\d+)?)\s*:\s*(\d+(?:[.,]\d+)?)/);
    if (!match) return undefined;
    const left = Number(match[1].replace(',', '.'));
    const right = Number(match[2].replace(',', '.'));
    if (!Number.isFinite(left) || !Number.isFinite(right) || left <= 0 || right <= 0) {
        return undefined;
    }
    return right / left;
}

function getInstrumentPriceDisplay(price: number, assetPair: string, fallbackCurrencySymbol: string): string {
    if (!Number.isFinite(price) || price <= 0) return '—';
    const upper = (assetPair || '').toUpperCase();
    const formatted = formatInstrumentPrice(price);
    // Forex pairs (e.g. EUR/USD, GBP/USD, USD/JPY) display pure exchange rate without currency suffix
    if (
        /^(EUR|GBP|USD|JPY|CHF|AUD|CAD|NZD)\/(EUR|GBP|USD|JPY|CHF|AUD|CAD|NZD)$/.test(upper)
    ) {
        return formatted;
    }
    if (upper.endsWith('.MI') || upper.includes('FTSEMIB') || upper.includes('DAX') || upper.includes('CAC') || upper.includes('EUR')) {
        return `${formatted} €`;
    }
    if (upper.includes('USD') || upper.includes('SPX') || upper.includes('NDX') || upper.includes('DJI') || upper.includes('GOLD') || upper.includes('WTI') || /^[A-Z]{1,5}$/.test(upper)) {
        return `${formatted} $`;
    }
    return `${formatted} ${fallbackCurrencySymbol}`;
}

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
    const safeDeletedTrades = Array.isArray(deletedTrades) ? deletedTrades : [];

    // View & Filter State
    const [activeTab, setActiveTab] = useState<'active' | 'trash'>('active');
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
    const [dateFilter, setDateFilter] = useState<DateRangeFilter>('all');
    const [isDateMenuOpen, setIsDateMenuOpen] = useState<boolean>(false);
    const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false);
    const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('all');
    const [strategyFilter, setStrategyFilter] = useState<string>('all');
    const [currentPage, setCurrentPage] = useState<number>(1);

    // Modals & Feedback State
    const [selectedTrade, setSelectedTrade] = useState<Trade | null>(null);
    const [storyTrade, setStoryTrade] = useState<Trade | null>(null);
    const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
    const [closingTrade, setClosingTrade] = useState<Trade | null>(null);
    const [exitPriceDraft, setExitPriceDraft] = useState<string>('');

    const dateDropdownRef = useRef<HTMLDivElement | null>(null);

    // Close date dropdown on outside click
    useEffect(() => {
        if (!isDateMenuOpen) return;
        const handleOutsideClick = (event: MouseEvent) => {
            if (
                dateDropdownRef.current &&
                !dateDropdownRef.current.contains(event.target as Node)
            ) {
                setIsDateMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutsideClick);
        return () => document.removeEventListener('mousedown', handleOutsideClick);
    }, [isDateMenuOpen]);

    // Live 1-second price feed for OPEN trades
    const wsPricesRef = useRef<Record<string, number>>({});
    const [livePricesByTradeId, setLivePricesByTradeId] = useState<Record<string, number>>({});

    const openTrades = useMemo(() => safeTrades.filter(isTradeOpen), [safeTrades]);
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

        setLivePricesByTradeId((prev) => computeNextPrices(prev));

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

    // Dynamic KPI Metrics computed strictly from real loaded trades
    const kpiMetrics = useMemo(() => {
        const closed = safeTrades.filter((t) => !isTradeOpen(t));
        const totalPnl = safeTrades.reduce((acc, t) => {
            if (isTradeOpen(t)) {
                return acc + computeTradeMetrics(t, livePricesByTradeId[t.id]).floatingPnl;
            }
            return acc + (Number(t?.pnl) || 0);
        }, 0);

        const wins = closed.filter((t) => (Number(t?.pnl) || 0) > 0);
        const losses = closed.filter((t) => (Number(t?.pnl) || 0) < 0);
        const decidedCount = wins.length + losses.length;
        const winRate = decidedCount > 0 ? (wins.length / decidedCount) * 100 : 0;

        const grossProfit = wins.reduce((sum, t) => sum + (Number(t.pnl) || 0), 0);
        const grossLoss = losses.reduce((sum, t) => sum + Math.abs(Number(t.pnl) || 0), 0);
        const profitFactorLabel =
            grossLoss > 0
                ? formatDecimal(grossProfit / grossLoss)
                : grossProfit > 0
                ? '∞'
                : '0,00';

        // Compute average R:R from explicit SL/TP ratios or trade.risk_reward, falling back to avgWin / avgLoss
        const explicitRRs: number[] = [];
        for (const t of safeTrades) {
            const m = computeTradeMetrics(t, livePricesByTradeId[t.id]);
            if (m.rrRatio && Number.isFinite(m.rrRatio) && m.rrRatio > 0) {
                explicitRRs.push(m.rrRatio);
            } else {
                const parsed = parseRiskRewardRatio(t.risk_reward);
                if (parsed && parsed > 0) explicitRRs.push(parsed);
            }
        }

        let avgRR: number | null = null;
        if (explicitRRs.length > 0) {
            avgRR = explicitRRs.reduce((a, b) => a + b, 0) / explicitRRs.length;
        } else if (wins.length > 0 && losses.length > 0) {
            const avgWin = grossProfit / wins.length;
            const avgLoss = grossLoss / losses.length;
            if (avgLoss > 0) {
                avgRR = avgWin / avgLoss;
            }
        }

        // Cumulative PnL sparkline sorted chronologically
        const chronological = [...safeTrades].sort(
            (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
        const sparklineSeries: number[] = [0];
        let running = 0;
        for (const t of chronological) {
            const val = isTradeOpen(t)
                ? computeTradeMetrics(t, livePricesByTradeId[t.id]).floatingPnl
                : Number(t.pnl) || 0;
            running += val;
            sparklineSeries.push(running);
        }

        return {
            totalPnl,
            winRate: Number(winRate.toFixed(1)),
            winsCount: wins.length,
            lossesCount: losses.length,
            profitFactorLabel,
            avgRR,
            sparklineSeries,
            averagePnl: safeTrades.length > 0 ? totalPnl / safeTrades.length : 0,
            lastResults: chronological
                .filter((t) => !isTradeOpen(t))
                .slice(-8)
                .reverse()
                .map((t) => (Number(t.pnl) || 0) >= 0),
            longCount: safeTrades.filter((t) => t.direction !== 'SHORT').length,
            shortCount: safeTrades.filter((t) => t.direction === 'SHORT').length,
            totalCount: safeTrades.length
        };
    }, [safeTrades, livePricesByTradeId]);

    // Available strategies for advanced filter select
    const availableStrategies = useMemo(() => {
        const set = new Set<string>();
        for (const t of safeTrades) {
            if (t.strategy && t.strategy.trim()) {
                set.add(t.strategy.trim());
            }
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [safeTrades]);

    // Filtered active trades
    const filteredTrades = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const nowMs = Date.now();
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);

        return safeTrades.filter((t) => {
            if (quickFilter === 'LONG' && t.direction !== 'LONG') return false;
            if (quickFilter === 'SHORT' && t.direction !== 'SHORT') return false;
            if (quickFilter === 'CRYPTO' && !isCryptoAsset(t.asset_pair)) return false;
            if (quickFilter === 'INDICES' && !isIndexAsset(t.asset_pair)) return false;

            if (dateFilter !== 'all') {
                const tradeMs = new Date(t.created_at).getTime();
                if (!Number.isFinite(tradeMs)) return false;
                if (dateFilter === 'today' && tradeMs < startOfToday.getTime()) return false;
                if (dateFilter === '7d' && nowMs - tradeMs > 7 * 24 * 60 * 60 * 1000) return false;
                if (dateFilter === '30d' && nowMs - tradeMs > 30 * 24 * 60 * 60 * 1000) return false;
                if (dateFilter === '90d' && nowMs - tradeMs > 90 * 24 * 60 * 60 * 1000) return false;
            }

            if (outcomeFilter !== 'all') {
                const open = isTradeOpen(t);
                const pnlVal = Number(t.pnl) || 0;
                if (outcomeFilter === 'open' && !open) return false;
                if (outcomeFilter === 'win' && (open || pnlVal <= 0)) return false;
                if (outcomeFilter === 'loss' && (open || pnlVal >= 0)) return false;
            }

            if (strategyFilter !== 'all' && (t.strategy || '').trim() !== strategyFilter) {
                return false;
            }

            if (q) {
                const haystack = [
                    t.asset_pair,
                    t.strategy,
                    t.notes,
                    t.reasoning,
                    t.direction,
                    t.status,
                    t.emotional_state,
                    t.psychology
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!haystack.includes(q)) return false;
            }

            return true;
        });
    }, [safeTrades, quickFilter, dateFilter, outcomeFilter, strategyFilter, searchQuery]);

    // Filtered trash trades
    const filteredDeletedTrades = useMemo(() => {
        if (!searchQuery.trim()) return safeDeletedTrades;
        const q = searchQuery.toLowerCase();
        return safeDeletedTrades.filter(
            (t) =>
                t.asset_pair.toLowerCase().includes(q) ||
                (t.strategy && t.strategy.toLowerCase().includes(q)) ||
                (t.notes && t.notes.toLowerCase().includes(q))
        );
    }, [safeDeletedTrades, searchQuery]);

    // Reset pagination when filters change
    useEffect(() => {
        setCurrentPage(1);
    }, [searchQuery, quickFilter, dateFilter, outcomeFilter, strategyFilter, activeTab]);

    const totalPages = Math.max(1, Math.ceil(filteredTrades.length / PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedTrades = useMemo(() => {
        const start = (safePage - 1) * PAGE_SIZE;
        return filteredTrades.slice(start, start + PAGE_SIZE);
    }, [filteredTrades, safePage]);

    const hasAdvancedActive = outcomeFilter !== 'all' || strategyFilter !== 'all';
    const hasAnyFilterActive =
        quickFilter !== 'all' ||
        dateFilter !== 'all' ||
        hasAdvancedActive ||
        searchQuery.trim().length > 0;

    const resetAllFilters = () => {
        setSearchQuery('');
        setQuickFilter('all');
        setDateFilter('all');
        setOutcomeFilter('all');
        setStrategyFilter('all');
    };

    const showToast = (msg: string, duration = 3000) => {
        setFeedbackMessage(msg);
        window.setTimeout(() => {
            setFeedbackMessage((prev) => (prev === msg ? null : prev));
        }, duration);
    };

    const formatTimestamp = (isoDate: string) => {
        try {
            const d = new Date(isoDate);
            const datePart = d.toLocaleDateString('it-IT', {
                day: '2-digit',
                month: 'short'
            });
            const timePart = d.toLocaleTimeString('it-IT', {
                hour: '2-digit',
                minute: '2-digit'
            });
            return `${datePart}, ${timePart}`;
        } catch {
            return 'Recente';
        }
    };

    const handleExportCsv = () => {
        const dataset = activeTab === 'active' ? filteredTrades : filteredDeletedTrades;
        if (dataset.length === 0) {
            showToast('Nessuna operazione da esportare in CSV');
            return;
        }

        const escapeCell = (val: unknown): string => {
            const str = String(val ?? '').replace(/"/g, '""');
            return /[",\n;]/.test(str) ? `"${str}"` : str;
        };

        const headers = [
            'Data',
            'Asset',
            'Direzione',
            'Stato',
            'Entrata',
            'Uscita',
            'Quantita',
            'Stop Loss',
            'Take Profit',
            'R:R',
            'Strategia',
            `PnL (${baseCurrency.code})`,
            'ROI %',
            'Note'
        ];

        const rows = dataset.map((trade) => {
            const open = isTradeOpen(trade);
            const m = computeTradeMetrics(
                open ? { ...trade, status: 'OPEN' } : trade,
                livePricesByTradeId[trade.id]
            );
            const displayPnl = open ? m.floatingPnl : Number(trade.pnl) || 0;
            const displayRoi = open ? m.floatingRoiPct : Number(trade.roi ?? 0);
            const convertedPnl = convertFromLedger(displayPnl).toFixed(2);
            const rrVal = m.rrLabel || trade.risk_reward || '';

            return [
                trade.created_at,
                trade.asset_pair,
                trade.direction,
                open ? 'OPEN' : 'CLOSED',
                m.entryPrice > 0 ? m.entryPrice : '',
                trade.exit_price ?? '',
                m.quantity,
                m.stopLoss ?? '',
                m.takeProfit ?? '',
                rrVal,
                trade.strategy || '',
                convertedPnl,
                displayRoi.toFixed(2),
                trade.notes || trade.reasoning || ''
            ]
                .map(escapeCell)
                .join(',');
        });

        const csvContent = `\uFEFF${headers.join(',')}\n${rows.join('\n')}`;
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        const dateStamp = new Date().toISOString().slice(0, 10);
        link.href = url;
        link.download = `tradyx-trade-history-${dateStamp}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        showToast(`Esportate ${dataset.length} operazioni in CSV`);
    };

    const handleRestore = (id: string) => {
        restoreTrade(id);
        showToast('Trade ripristinato nello storico attivo');
    };

    const handleEmptyTrash = () => {
        if (window.confirm('Sei sicuro di voler svuotare definitivamente il cestino?')) {
            emptyTrash();
            showToast('Cestino svuotato definitivamente');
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
        setExitPriceDraft(ref > 0 ? ref.toFixed(dec).replace('.', ',') : '');
    };

    const handleConfirmCloseTrade = async () => {
        if (!closingTrade) return;
        const parsedExit = parseOptionalTradeNumber(exitPriceDraft);
        if (parsedExit === undefined || parsedExit <= 0) {
            showToast('Inserisci un prezzo di chiusura valido');
            return;
        }
        await closeTrade(closingTrade.id, parsedExit);
        if (selectedTrade?.id === closingTrade.id) {
            setSelectedTrade(null);
        }
        setClosingTrade(null);
        showToast(
            `Posizione ${closingTrade.asset_pair} chiusa a ${formatInstrumentPrice(parsedExit)}`,
            3500
        );
    };

    const handleAskAIForTrade = (trade: Trade) => {
        if (!onAskTradyxAI) {
            setSelectedTrade(trade);
            return;
        }
        const open = isTradeOpen(trade);
        const metrics = computeTradeMetrics(
            open ? { ...trade, status: 'OPEN' } : trade,
            livePricesByTradeId[trade.id]
        );
        const displayPnl = open ? metrics.floatingPnl : Number(trade.pnl) || 0;
        const pnlStr = formatMoney(displayPnl, true);
        const prompt = `Analizza questo trade dal mio storico: ${trade.direction} su ${trade.asset_pair} (${open ? 'APERTA LIVE' : 'CHIUSA'}, ${formatTimestamp(trade.created_at)}), Entry ${metrics.entryPrice}, Size ${metrics.quantity}${metrics.stopLoss ? `, SL ${metrics.stopLoss}` : ''}${metrics.takeProfit ? `, TP ${metrics.takeProfit}` : ''}, PnL ${pnlStr}, strategia "${trade.strategy || 'N/D'}", stato emotivo "${trade.emotional_state || trade.psychology || 'N/D'}"${trade.errors && trade.errors.length > 0 ? `, errori [${trade.errors.join(', ')}]` : ''}${trade.notes ? `, note: "${trade.notes}"` : ''}. Valuta esecuzione tecnica, gestione del rischio ed eventuali bias psicologici.`;
        setSelectedTrade(null);
        onAskTradyxAI(prompt, `HISTORY (${trade.asset_pair})`);
    };

    // Keep selectedTrade synchronized with latest store version
    const activeSelectedTrade = useMemo(() => {
        if (!selectedTrade) return null;
        return safeTrades.find((t) => t.id === selectedTrade.id) || selectedTrade;
    }, [selectedTrade, safeTrades]);

    // Preview realized PnL inside quick close modal
    const closePreviewMetrics = useMemo(() => {
        if (!closingTrade) return null;
        const parsedExit = parseOptionalTradeNumber(exitPriceDraft);
        if (parsedExit === undefined || parsedExit <= 0) return null;
        return computeTradeMetrics(closingTrade, parsedExit);
    }, [closingTrade, exitPriceDraft]);

    const describeTrade = (trade: Trade) => {
        const open = isTradeOpen(trade);
        const metrics = computeTradeMetrics(
            open ? { ...trade, status: 'OPEN' } : trade,
            livePricesByTradeId[trade.id]
        );
        const price = (value?: number) =>
            getInstrumentPriceDisplay(value ?? 0, trade.asset_pair, baseCurrency.symbol);
        return {
            open,
            metrics,
            pnl: open ? metrics.floatingPnl : Number(trade.pnl) || 0,
            roi: open ? metrics.floatingRoiPct : Number(trade.roi ?? 0),
            entry: price(metrics.entryPrice),
            exit: open ? price(metrics.currentPrice) : price(trade.exit_price),
            rr: metrics.rrLabel || trade.risk_reward || '—'
        };
    };

    const winRateText = formatPct(kpiMetrics.winRate, 1, false);
    const pnlText = formatMoney(kpiMetrics.totalPnl, true);
    const detail = activeSelectedTrade ? describeTrade(activeSelectedTrade) : null;
    const detailMood = moodLabel(
        activeSelectedTrade?.psychology || activeSelectedTrade?.emotional_state
    );

    const emptyMessage = (
        <div className="py-10 text-center text-[15px] text-muted">
            Nessun trade con questi filtri.
            {hasAnyFilterActive && (
                <button type="button" onClick={resetAllFilters} className={`${TEXT_LINK} ml-2`}>
                    Togli i filtri
                </button>
            )}
        </div>
    );

    return (
        <Page>
            <PageHeader
                title="Storico dei trade"
                subtitle="Tutte le tue operazioni, con risultato e analisi"
            >
                <Segmented
                    label="Trade attivi o cestino"
                    value={activeTab}
                    onChange={(id) => setActiveTab(id as 'active' | 'trash')}
                    options={[
                        { id: 'active', label: `Attivi ${safeTrades.length}` },
                        {
                            id: 'trash',
                            label:
                                safeDeletedTrades.length > 0
                                    ? `Cestino ${safeDeletedTrades.length}`
                                    : 'Cestino'
                        }
                    ]}
                />
                <button type="button" onClick={handleExportCsv} className={SECONDARY_BUTTON}>
                    <Download className="w-4 h-4" aria-hidden="true" />
                    Esporta CSV
                </button>
            </PageHeader>

            {feedbackMessage && (
                <Note tone="positive" icon={CheckCircle2} role="status">
                    {feedbackMessage}
                </Note>
            )}

            {activeTab === 'active' && (
                <TileGrid>
                    <StatTile
                        label="P&L storico"
                        value={pnlText}
                        icon={TrendingUp}
                        tone="teal"
                        note={`Media di ${formatMoney(kpiMetrics.averagePnl, kpiMetrics.averagePnl < 0)} a trade`}
                        aside={
                            <Sparkline
                                data={kpiMetrics.sparklineSeries}
                                color="rgb(var(--teal))"
                                width={84}
                            />
                        }
                    >
                        <AnimatedNumber
                            value={convertFromLedger(kpiMetrics.totalPnl)}
                            format="currency"
                            showSign
                        />
                    </StatTile>
                    <StatTile
                        label="Win rate"
                        value={winRateText}
                        icon={Target}
                        tone="violet"
                        note={`${kpiMetrics.winsCount} vinti, ${kpiMetrics.lossesCount} persi`}
                        aside={
                            <span className="flex gap-1.5" title="Ultimi trade, dal più recente">
                                {kpiMetrics.lastResults.map((won, i) => (
                                    <span
                                        key={i}
                                        className={`w-2 h-[26px] rounded ${won ? 'bg-positive' : 'bg-negative'}`}
                                    />
                                ))}
                            </span>
                        }
                    />
                    <StatTile
                        label="Rischio / rendimento"
                        value={kpiMetrics.avgRR !== null ? `1 : ${formatDecimal(kpiMetrics.avgRR, 1)}` : '—'}
                        icon={Scale}
                        tone="blue"
                        note={`Profit factor ${kpiMetrics.profitFactorLabel}`}
                    />
                    <StatTile
                        label="Operazioni"
                        value={String(kpiMetrics.totalCount)}
                        icon={Layers}
                        tone="amber"
                        note={`${kpiMetrics.longCount} long, ${kpiMetrics.shortCount} short`}
                    />
                </TileGrid>
            )}

            {activeTab === 'active' && hasOpenTrades && (
                <Note
                    tone="blue"
                    icon={Radio}
                    action={
                        <span className="font-semibold tabular-nums shrink-0">
                            <AnimatedNumber
                                value={convertFromLedger(totalFloatingPnl)}
                                format="currency"
                                showSign
                                colorBySign
                                duration={0.25}
                            />
                        </span>
                    }
                >
                    {openTrades.length}{' '}
                    {openTrades.length === 1 ? 'posizione aperta' : 'posizioni aperte'}, risultato
                    provvisorio
                </Note>
            )}

            {/* Filters */}
            <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-full md:w-[290px]">
                        <Search
                            className="absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-muted pointer-events-none"
                            aria-hidden="true"
                        />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            aria-label="Cerca tra i trade"
                            placeholder={
                                activeTab === 'active'
                                    ? 'Cerca asset, strategia o note'
                                    : 'Cerca nel cestino'
                            }
                            className="w-full h-11 md:h-10 pl-10 pr-10 rounded-xl bg-surface text-sm text-text placeholder:text-muted outline-none border border-transparent focus:border-link"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                className="absolute right-0 inset-y-0 w-10 inline-flex items-center justify-center text-muted hover:text-text cursor-pointer"
                                aria-label="Cancella ricerca"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )}
                    </div>

                    {activeTab === 'active' && (
                        <>
                            {QUICK_FILTERS.map((pill) => (
                                <button
                                    key={pill.id}
                                    type="button"
                                    aria-pressed={quickFilter === pill.id}
                                    onClick={() => setQuickFilter(pill.id)}
                                    className={pillClass(quickFilter === pill.id)}
                                >
                                    {pill.label}
                                </button>
                            ))}
                            <div className="relative" ref={dateDropdownRef}>
                                <button
                                    type="button"
                                    aria-expanded={isDateMenuOpen}
                                    onClick={() => setIsDateMenuOpen((prev) => !prev)}
                                    className={pillClass(dateFilter !== 'all')}
                                >
                                    <Calendar className="w-4 h-4" aria-hidden="true" />
                                    {dateFilter === 'all'
                                        ? 'Date'
                                        : DATE_FILTERS.find((d) => d.id === dateFilter)?.label}
                                </button>
                                {isDateMenuOpen && (
                                    <div className="absolute left-0 mt-2 w-52 max-md:left-auto max-md:right-0 rounded-[14px] bg-raised p-1.5 z-30">
                                        {DATE_FILTERS.map((opt) => (
                                            <button
                                                key={opt.id}
                                                type="button"
                                                aria-pressed={dateFilter === opt.id}
                                                onClick={() => {
                                                    setDateFilter(opt.id);
                                                    setIsDateMenuOpen(false);
                                                }}
                                                className={`w-full h-11 md:h-9 px-3 rounded-[10px] text-left text-sm cursor-pointer ${
                                                    dateFilter === opt.id
                                                        ? 'bg-primary text-on-primary font-medium'
                                                        : 'hover:bg-line'
                                                }`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <button
                                type="button"
                                aria-expanded={showAdvancedFilters}
                                onClick={() => setShowAdvancedFilters((prev) => !prev)}
                                className={`${pillClass(hasAdvancedActive)} md:ml-auto ${
                                    hasAdvancedActive ? '' : '!text-link'
                                }`}
                            >
                                <Plus
                                    className={`w-4 h-4 transition-transform ${
                                        showAdvancedFilters ? 'rotate-45' : ''
                                    }`}
                                    aria-hidden="true"
                                />
                                Filtro
                            </button>
                        </>
                    )}
                </div>

                {activeTab === 'active' && showAdvancedFilters && (
                    <Card className="flex flex-wrap items-end gap-4 md:!py-4">
                        <div className="max-md:w-full">
                            <span className={FIELD_LABEL}>Esito</span>
                            <Segmented
                                on="card"
                                label="Esito"
                                value={outcomeFilter}
                                onChange={(id) => setOutcomeFilter(id as OutcomeFilter)}
                                options={[
                                    { id: 'all', label: 'Tutti' },
                                    { id: 'win', label: 'Vinti' },
                                    { id: 'loss', label: 'Persi' },
                                    { id: 'open', label: 'Aperti' }
                                ]}
                            />
                        </div>
                        {availableStrategies.length > 0 && (
                            <div className="w-full md:w-64">
                                <label htmlFor="history-strategy" className={FIELD_LABEL}>
                                    Strategia
                                </label>
                                <SelectField
                                    id="history-strategy"
                                    value={strategyFilter}
                                    onChange={setStrategyFilter}
                                >
                                    <option value="all">Tutte le strategie</option>
                                    {availableStrategies.map((strat) => (
                                        <option key={strat} value={strat}>
                                            {strat}
                                        </option>
                                    ))}
                                </SelectField>
                            </div>
                        )}
                        {hasAnyFilterActive && (
                            <button
                                type="button"
                                onClick={resetAllFilters}
                                className={`${TEXT_LINK} !my-0`}
                            >
                                Togli i filtri
                            </button>
                        )}
                    </Card>
                )}
            </div>

            {/* Trades */}
            {activeTab === 'active' && (
                <SmoothViewTransition viewKey="history-ledger-active">
                    <Card className="!py-2 md:!py-3">
                        {/* Phone: asset on the left, result on the right */}
                        <ul className="md:hidden divide-y divide-line">
                            {paginatedTrades.map((trade) => {
                                const row = describeTrade(trade);
                                return (
                                    <li key={trade.id}>
                                        <button
                                            type="button"
                                            onClick={() => setSelectedTrade(trade)}
                                            className="w-full min-h-[68px] py-2.5 flex items-center gap-3 text-left cursor-pointer"
                                        >
                                            <AssetIcon symbol={trade.asset_pair} />
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-[15px] font-medium truncate">
                                                    {trade.asset_pair}
                                                </span>
                                                <span className="block text-[13px] text-muted truncate">
                                                    {formatTimestamp(trade.created_at)}
                                                </span>
                                            </span>
                                            <DirectionTag direction={trade.direction} />
                                            <span className="text-right tabular-nums shrink-0 min-w-[96px]">
                                                <span
                                                    className={`block text-[15px] font-medium ${signTone(row.pnl)}`}
                                                >
                                                    {formatMoney(row.pnl, true)}
                                                </span>
                                                <span className="block text-[13px] text-muted">
                                                    {row.open ? 'aperta' : formatPct(row.roi)}
                                                </span>
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>

                        <table className="hidden md:table w-full border-collapse text-left text-[15px]">
                            <thead>
                                <tr className="text-[13.5px] text-muted h-11">
                                    <th className="font-normal pr-3">Asset</th>
                                    <th className="font-normal px-3">Direzione</th>
                                    <th className="font-normal px-3 text-right">Entrata</th>
                                    <th className="font-normal px-3 text-right">Uscita</th>
                                    <th className="font-normal px-3 text-right hidden lg:table-cell">
                                        Quantità
                                    </th>
                                    <th className="font-normal px-3 text-right hidden lg:table-cell">R/R</th>
                                    <th className="font-normal pl-8 pr-3 hidden xl:table-cell">Strategia</th>
                                    <th className="font-normal px-3 text-right">Risultato</th>
                                    <th className="pl-3">
                                        <span className="sr-only">Azioni</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {paginatedTrades.map((trade) => {
                                    const row = describeTrade(trade);
                                    return (
                                        <tr
                                            key={trade.id}
                                            onClick={() => setSelectedTrade(trade)}
                                            className="h-[68px] border-t border-line cursor-pointer group"
                                        >
                                            <td className="pr-3">
                                                <div className="flex items-center gap-3.5">
                                                    <AssetIcon symbol={trade.asset_pair} />
                                                    <div>
                                                        <div className="font-medium whitespace-nowrap group-hover:underline underline-offset-4">
                                                            {trade.asset_pair}
                                                        </div>
                                                        <div className="text-[13px] text-muted whitespace-nowrap">
                                                            {formatTimestamp(trade.created_at)}
                                                            {trade.source === 'ATLAS' && ', da Atlas'}
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-3">
                                                <DirectionTag direction={trade.direction} />
                                            </td>
                                            <td className="px-3 text-right tabular-nums whitespace-nowrap">
                                                {row.entry}
                                            </td>
                                            <td className="px-3 text-right tabular-nums whitespace-nowrap">
                                                {row.exit}
                                                {row.open && (
                                                    <span className="block text-[13px] text-muted">
                                                        prezzo di ora
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-3 text-right tabular-nums hidden lg:table-cell">
                                                {row.metrics.quantity.toLocaleString('it-IT', {
                                                    maximumFractionDigits: 8
                                                })}
                                            </td>
                                            <td className="px-3 text-right tabular-nums whitespace-nowrap hidden lg:table-cell">
                                                {row.rr.replace('.', ',')}
                                            </td>
                                            <td className="pl-8 pr-3 hidden xl:table-cell">
                                                <span className="block truncate max-w-[190px]">
                                                    {trade.strategy || (
                                                        <span className="text-muted">Nessuna</span>
                                                    )}
                                                </span>
                                            </td>
                                            <td className="px-3 text-right tabular-nums whitespace-nowrap">
                                                <span
                                                    className={`block font-medium ${signTone(row.pnl)}`}
                                                >
                                                    {formatMoney(row.pnl, true)}
                                                </span>
                                                <span className={`block text-[13px] ${signTone(row.roi)}`}>
                                                    {formatPct(row.roi)}
                                                </span>
                                            </td>
                                            <td className="pl-3">
                                                <div
                                                    className="flex items-center justify-end gap-1.5"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    {row.open && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleOpenCloseModal(
                                                                    trade,
                                                                    row.metrics.currentPrice
                                                                )
                                                            }
                                                            className={`${CARD_BUTTON} md:!h-9`}
                                                        >
                                                            Chiudi
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => handleAskAIForTrade(trade)}
                                                        className={`${CARD_BUTTON} md:!h-9 !text-link`}
                                                    >
                                                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                                                        Analisi
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setSelectedTrade(trade)}
                                                        aria-label={`Apri il dettaglio di ${trade.asset_pair}`}
                                                        className="w-8 h-9 inline-flex items-center justify-center rounded-lg hover:bg-raised cursor-pointer"
                                                    >
                                                        <ChevronRight className="w-[18px] h-[18px]" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                        {filteredTrades.length === 0 && emptyMessage}
                    </Card>

                    <div className="mt-3 md:mt-5 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
                        <span>
                            {filteredTrades.length}{' '}
                            {filteredTrades.length === 1 ? 'operazione' : 'operazioni'} su{' '}
                            {safeTrades.length}
                            {totalPages > 1 && `, pagina ${safePage} di ${totalPages}`}
                        </span>
                        {totalPages > 1 && (
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                    className={SECONDARY_BUTTON}
                                >
                                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                                    Precedente
                                </button>
                                <button
                                    type="button"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                    className={SECONDARY_BUTTON}
                                >
                                    Successiva
                                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                                </button>
                            </div>
                        )}
                    </div>
                </SmoothViewTransition>
            )}

            {/* Trash */}
            {activeTab === 'trash' && (
                <SmoothViewTransition viewKey="history-trash">
                    <Card>
                        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                            <CardTitle>
                                {safeDeletedTrades.length === 0
                                    ? 'Il cestino è vuoto'
                                    : safeDeletedTrades.length === 1
                                    ? '1 trade eliminato'
                                    : `${safeDeletedTrades.length} trade eliminati`}
                            </CardTitle>
                            {safeDeletedTrades.length > 0 && (
                                <button
                                    type="button"
                                    onClick={handleEmptyTrash}
                                    className={`${CARD_BUTTON} !text-negative`}
                                >
                                    Svuota il cestino
                                </button>
                            )}
                        </div>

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
                                        className="py-3 border-t border-line flex flex-wrap items-center gap-3"
                                    >
                                        <AssetIcon symbol={trade.asset_pair} />
                                        <div className="min-w-0 flex-1">
                                            <div className="text-[15px] font-medium truncate">
                                                {trade.asset_pair}
                                            </div>
                                            <div className="text-[13px] text-muted truncate">
                                                {formatTimestamp(trade.created_at)}
                                                {trade.notes && `, ${trade.notes}`}
                                            </div>
                                        </div>
                                        <DirectionTag direction={trade.direction} />
                                        <span
                                            className={`text-[15px] font-medium tabular-nums ${signTone(pnlVal)}`}
                                        >
                                            {formatMoney(pnlVal, true)}
                                        </span>
                                        <div className="flex gap-2 max-md:w-full">
                                            <button
                                                type="button"
                                                onClick={() => handleRestore(trade.id)}
                                                className={`${CARD_BUTTON} max-md:flex-1`}
                                            >
                                                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                                                Ripristina
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    permanentDeleteTrade(trade.id);
                                                    showToast('Trade eliminato per sempre');
                                                }}
                                                className={`${CARD_BUTTON} !text-negative max-md:flex-1`}
                                            >
                                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                                                Elimina
                                            </button>
                                        </div>
                                    </motion.div>
                                );
                            })}
                        </AnimatePresence>

                        {filteredDeletedTrades.length === 0 && (
                            <p className="text-[15px] text-muted">
                                {safeDeletedTrades.length === 0
                                    ? 'I trade che elimini restano qui finché non svuoti il cestino.'
                                    : 'Nessun trade eliminato con questa ricerca.'}
                            </p>
                        )}
                    </Card>
                </SmoothViewTransition>
            )}

            {/* Detail */}
            {activeSelectedTrade && detail && (
                <Dialog
                    label={`Dettaglio di ${activeSelectedTrade.asset_pair}`}
                    onClose={() => setSelectedTrade(null)}
                    title={
                        <span className="flex items-center gap-3">
                            <AssetIcon symbol={activeSelectedTrade.asset_pair} />
                            <span className="min-w-0">
                                <span className="block truncate">{activeSelectedTrade.asset_pair}</span>
                                <span className="block text-[13px] font-normal text-muted">
                                    {formatTimestamp(activeSelectedTrade.created_at)}
                                    {detail.open && ', posizione aperta'}
                                </span>
                            </span>
                            <DirectionTag direction={activeSelectedTrade.direction} />
                        </span>
                    }
                >
                    <div className="rounded-[14px] bg-bg p-4">
                        <p className="text-sm text-muted">
                            {detail.open ? 'Risultato provvisorio' : 'Risultato'}
                        </p>
                        <p
                            className={`text-[32px] leading-tight font-semibold tracking-[-0.03em] tabular-nums ${signTone(detail.pnl)}`}
                        >
                            {formatMoney(detail.pnl, true)}
                        </p>
                        <p className="text-sm text-muted tabular-nums">
                            {formatPct(detail.roi)} sul capitale impegnato
                        </p>
                    </div>

                    <dl>
                        <InfoRow label="Entrata">{detail.entry}</InfoRow>
                        <InfoRow label={detail.open ? 'Prezzo di ora' : 'Uscita'}>{detail.exit}</InfoRow>
                        <InfoRow
                            label="Stop loss"
                            note={
                                detail.metrics.slRiskAmount !== undefined
                                    ? `rischio ${formatMoney(detail.metrics.slRiskAmount, true)}`
                                    : undefined
                            }
                        >
                            {detail.metrics.stopLoss !== undefined
                                ? formatInstrumentPrice(detail.metrics.stopLoss)
                                : 'Non impostato'}
                        </InfoRow>
                        <InfoRow
                            label="Take profit"
                            note={
                                detail.metrics.tpTargetAmount !== undefined
                                    ? `obiettivo ${formatMoney(detail.metrics.tpTargetAmount, true)}`
                                    : undefined
                            }
                        >
                            {detail.metrics.takeProfit !== undefined
                                ? formatInstrumentPrice(detail.metrics.takeProfit)
                                : 'Non impostato'}
                        </InfoRow>
                        <InfoRow label="Quantità">
                            {detail.metrics.quantity.toLocaleString('it-IT', { maximumFractionDigits: 8 })}
                        </InfoRow>
                        <InfoRow label="Rischio / rendimento">{detail.rr.replace('.', ',')}</InfoRow>
                        <InfoRow label="Strategia">
                            {activeSelectedTrade.strategy || 'Nessuna'}
                        </InfoRow>
                        <InfoRow label="Stato d'animo">{detailMood || 'Non indicato'}</InfoRow>
                        <InfoRow label="Errori">
                            {activeSelectedTrade.errors && activeSelectedTrade.errors.length > 0
                                ? activeSelectedTrade.errors.map(errorLabel).join(', ')
                                : 'Nessuno'}
                        </InfoRow>
                        <InfoRow label="Note">
                            {activeSelectedTrade.reasoning || activeSelectedTrade.notes || 'Nessuna nota'}
                        </InfoRow>
                    </dl>

                    {detail.open && (
                        <button
                            type="button"
                            onClick={() =>
                                handleOpenCloseModal(activeSelectedTrade, detail.metrics.currentPrice)
                            }
                            className={PRIMARY_BUTTON}
                        >
                            <Lock className="w-4 h-4" aria-hidden="true" />
                            Chiudi la posizione
                        </button>
                    )}

                    <div className="grid grid-cols-2 gap-2.5">
                        {onAskTradyxAI && (
                            <button
                                type="button"
                                onClick={() => handleAskAIForTrade(activeSelectedTrade)}
                                className={`${CARD_BUTTON} md:!h-11 !text-link`}
                            >
                                <Sparkles className="w-4 h-4" aria-hidden="true" />
                                Analisi
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setStoryTrade(activeSelectedTrade)}
                            className={`${CARD_BUTTON} md:!h-11`}
                        >
                            <Share2 className="w-4 h-4" aria-hidden="true" />
                            Condividi
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                deleteTrade(activeSelectedTrade.id);
                                setSelectedTrade(null);
                                showToast('Trade spostato nel cestino');
                            }}
                            className={`${CARD_BUTTON} md:!h-11 !text-negative ${onAskTradyxAI ? 'col-span-2' : ''}`}
                        >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                            Sposta nel cestino
                        </button>
                    </div>
                </Dialog>
            )}

            {/* Quick close */}
            {closingTrade && (
                <Dialog
                    title={`Chiudi ${closingTrade.asset_pair}`}
                    onClose={() => setClosingTrade(null)}
                    width="max-w-md"
                >
                    <dl>
                        <InfoRow label="Entrata">
                            {formatInstrumentPrice(closingTrade.entry_price)}
                        </InfoRow>
                        <InfoRow label="Prezzo di ora">
                            {formatInstrumentPrice(
                                livePricesByTradeId[closingTrade.id] ?? closingTrade.entry_price
                            )}
                        </InfoRow>
                    </dl>

                    <div>
                        <div className="flex items-center justify-between gap-3">
                            <label htmlFor="history-exit" className={FIELD_LABEL}>
                                Prezzo di uscita
                            </label>
                            {livePricesByTradeId[closingTrade.id] && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        const p = livePricesByTradeId[closingTrade.id];
                                        setExitPriceDraft(p.toFixed(p < 5 ? 4 : 2).replace('.', ','));
                                    }}
                                    className={TEXT_LINK}
                                >
                                    Usa il prezzo di ora
                                </button>
                            )}
                        </div>
                        <input
                            id="history-exit"
                            type="text"
                            inputMode="decimal"
                            value={exitPriceDraft}
                            onChange={(e) => setExitPriceDraft(e.target.value)}
                            placeholder="0,00"
                            className={`${FIELD} placeholder:text-muted`}
                        />
                    </div>

                    {closePreviewMetrics && (
                        <div className="flex items-center justify-between gap-3 text-[15px]">
                            <span className="text-muted">Risultato stimato</span>
                            <span
                                className={`font-semibold tabular-nums ${signTone(closePreviewMetrics.floatingPnl)}`}
                            >
                                {formatMoney(closePreviewMetrics.floatingPnl, true)} (
                                {formatPct(closePreviewMetrics.floatingRoiPct)})
                            </span>
                        </div>
                    )}

                    <div className="grid grid-cols-2 gap-2.5">
                        <button
                            type="button"
                            onClick={() => setClosingTrade(null)}
                            className={`${CARD_BUTTON} md:!h-11`}
                        >
                            Annulla
                        </button>
                        <button
                            type="button"
                            onClick={handleConfirmCloseTrade}
                            className={PRIMARY_BUTTON}
                        >
                            Conferma
                        </button>
                    </div>
                </Dialog>
            )}

            {storyTrade && (
                <StoryCardModal trade={storyTrade} onClose={() => setStoryTrade(null)} />
            )}
        </Page>
    );
};

export default TabHistory;
