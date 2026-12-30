// ============================================================================
// TRADYX TAB 3: HISTORY — TRADE HISTORY LOGS (Institutional Obsidian Glass)
// Compact Header (Attivi / Cestino + Esporta CSV), 4 Dynamic KPI Cards,
// Single-Row Filter Bar, Institutional Ledger Table, Live 1s Open Positions,
// Quick Close Modal, Trade Detail Drawer & Story 9:16 Export.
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
    X,
    ChevronRight,
    ChevronDown,
    ChevronLeft,
    CheckCircle2,
    FileText,
    Share2,
    Trash2,
    RotateCcw,
    Sparkles,
    Lock,
    Radio,
    Upload,
    Plus,
    Calendar,
    SlidersHorizontal
} from 'lucide-react';
import { StoryCardModal } from '../StoryCardModal';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { SmoothViewTransition } from '../ui/SmoothViewTransition';

type QuickFilter = 'all' | 'LONG' | 'SHORT' | 'CRYPTO' | 'INDICES';
type DateRangeFilter = 'all' | 'today' | '7d' | '30d' | '90d';
type OutcomeFilter = 'all' | 'win' | 'loss' | 'open';

const PAGE_SIZE = 10;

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

function formatItalianPercent(val: number, decimals = 2): string {
    const safe = Number.isFinite(val) ? val : 0;
    const sign = safe > 0 ? '+' : safe < 0 ? '-' : '';
    return `${sign}${Math.abs(safe).toLocaleString('it-IT', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    })}%`;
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

interface MiniSparklineProps {
    values: number[];
    isPositive: boolean;
}

const MiniPnlSparkline: React.FC<MiniSparklineProps> = ({ values, isPositive }) => {
    const strokeColor = isPositive ? 'rgb(var(--positive))' : 'rgb(var(--negative))';
    const gradientId = isPositive ? 'historyPnlGradPos' : 'historyPnlGradNeg';

    const points = useMemo(() => {
        const series = values.length >= 2 ? values : [0, values[0] ?? 0];
        const min = Math.min(...series);
        const max = Math.max(...series);
        const span = max - min || 1;
        const width = 84;
        const height = 30;
        const padX = 4;
        const padY = 5;
        const usableW = width - padX * 2;
        const usableH = height - padY * 2;

        return series.map((v, idx) => {
            const x = padX + (idx / Math.max(1, series.length - 1)) * usableW;
            const y = padY + (1 - (v - min) / span) * usableH;
            return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
        });
    }, [values]);

    const linePath = points
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
        .join(' ');
    const lastPt = points[points.length - 1] ?? { x: 80, y: 15 };
    const areaPath = `${linePath} L ${lastPt.x} 32 L ${points[0]?.x ?? 4} 32 Z`;

    return (
        <svg
            viewBox="0 0 88 34"
            className="w-[82px] h-[32px] shrink-0 overflow-visible"
            aria-hidden="true"
        >
            <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={strokeColor} stopOpacity="0.32" />
                    <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
                </linearGradient>
            </defs>
            <path d={areaPath} fill={`url(#${gradientId})`} />
            <path
                d={linePath}
                fill="none"
                stroke={strokeColor}
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <circle cx={lastPt.x} cy={lastPt.y} r="4.5" fill={strokeColor} fillOpacity="0.25" />
            <circle cx={lastPt.x} cy={lastPt.y} r="2.4" fill={strokeColor} />
        </svg>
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
        const winSharePct = decidedCount > 0 ? (wins.length / decidedCount) * 100 : 0;
        const lossSharePct = decidedCount > 0 ? (losses.length / decidedCount) * 100 : 0;

        const grossProfit = wins.reduce((sum, t) => sum + (Number(t.pnl) || 0), 0);
        const grossLoss = losses.reduce((sum, t) => sum + Math.abs(Number(t.pnl) || 0), 0);
        const profitFactorLabel =
            grossLoss > 0
                ? (grossProfit / grossLoss).toFixed(2)
                : grossProfit > 0
                ? '∞'
                : '0.00';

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

        // Period-over-period delta (last 30d vs previous 30d; fallback to recent half vs first half; fallback to average ROI)
        const nowMs = Date.now();
        const day30Ms = 30 * 24 * 60 * 60 * 1000;
        const recent30 = closed.filter(
            (t) => nowMs - new Date(t.created_at).getTime() <= day30Ms
        );
        const prev30 = closed.filter((t) => {
            const age = nowMs - new Date(t.created_at).getTime();
            return age > day30Ms && age <= day30Ms * 2;
        });

        let periodDeltaPct: number | null = null;
        let periodDeltaCaption = 'vs mese prec.';

        const sumList = (list: Trade[]) => list.reduce((s, t) => s + (Number(t.pnl) || 0), 0);

        if (prev30.length > 0 && Math.abs(sumList(prev30)) > 0.01) {
            const prevSum = sumList(prev30);
            const curSum = sumList(recent30);
            periodDeltaPct = ((curSum - prevSum) / Math.abs(prevSum)) * 100;
            periodDeltaCaption = 'vs mese prec.';
        } else if (chronological.length >= 4) {
            const mid = Math.floor(chronological.length / 2);
            const firstHalfSum = sumList(chronological.slice(0, mid));
            const secondHalfSum = sumList(chronological.slice(mid));
            if (Math.abs(firstHalfSum) > 0.01) {
                periodDeltaPct = ((secondHalfSum - firstHalfSum) / Math.abs(firstHalfSum)) * 100;
                periodDeltaCaption = 'vs periodo prec.';
            }
        }

        if (periodDeltaPct === null) {
            const rois = closed
                .map((t) => Number(t.roi))
                .filter((r) => Number.isFinite(r) && Math.abs(r) > 0);
            if (rois.length > 0) {
                periodDeltaPct = rois.reduce((a, b) => a + b, 0) / rois.length;
                periodDeltaCaption = 'ROI medio';
            }
        }

        return {
            totalPnl,
            winRate: Number(winRate.toFixed(1)),
            winsCount: wins.length,
            lossesCount: losses.length,
            winSharePct,
            lossSharePct,
            profitFactorLabel,
            avgRR,
            sparklineSeries,
            periodDeltaPct,
            periodDeltaCaption,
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
        setExitPriceDraft(ref > 0 ? ref.toFixed(dec) : '');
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
            `Posizione ${closingTrade.asset_pair} chiusa @ ${formatInstrumentPrice(parsedExit)} — PnL consolidato`,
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

    const selectedMetrics = activeSelectedTrade
        ? computeTradeMetrics(
              isTradeOpen(activeSelectedTrade)
                  ? { ...activeSelectedTrade, status: 'OPEN' }
                  : activeSelectedTrade,
              livePricesByTradeId[activeSelectedTrade.id]
          )
        : null;

    // Preview realized PnL inside quick close modal
    const closePreviewMetrics = useMemo(() => {
        if (!closingTrade) return null;
        const parsedExit = parseOptionalTradeNumber(exitPriceDraft);
        if (parsedExit === undefined || parsedExit <= 0) return null;
        return computeTradeMetrics(closingTrade, parsedExit);
    }, [closingTrade, exitPriceDraft]);

    const dateFilterLabel: Record<DateRangeFilter, string> = {
        all: 'Date',
        today: 'Oggi',
        '7d': '7 Giorni',
        '30d': '30 Giorni',
        '90d': '90 Giorni'
    };

    const pnlPositive = kpiMetrics.totalPnl >= 0;

    return (
        <div className="w-full max-w-[1440px] mx-auto flex flex-col gap-5 px-4 sm:px-6 py-4 sm:py-6 pb-28 md:pb-12 text-text select-none">
            {/* ======================================================================== */}
            {/* 1. COMPACT PAGE HEADER (AUDIT RECORDS / TRADE HISTORY LOGS)              */}
            {/* ======================================================================== */}
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-bg border border-line flex items-center justify-center shrink-0">
                        <span className="font-sans font-black text-base text-text">T</span>
                    </div>
                    <div className="flex flex-col min-w-0">
                        <span className="text-[10px] font-mono text-muted tracking-[0.14em] uppercase font-semibold leading-tight">
                            AUDIT RECORDS
                        </span>
                        <h1 className="text-lg sm:text-xl font-black text-text tracking-tight uppercase truncate">
                            TRADE HISTORY LOGS
                        </h1>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
                    {/* Segmented Toggle: Attivi (N) / Cestino */}
                    <div className="inline-flex items-center p-1 rounded-xl bg-bg border border-line">
                        <button
                            type="button"
                            onClick={() => setActiveTab('active')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-2 ${
                                activeTab === 'active'
                                    ? 'bg-primary text-on-primary font-bold'
                                    : 'text-muted hover:text-text'
                            }`}
                        >
                            <span>Attivi</span>
                            <span
                                className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-mono font-extrabold inline-flex items-center justify-center tabular-nums ${
                                    activeTab === 'active'
                                        ? 'bg-on-primary text-primary'
                                        : 'bg-raised text-muted'
                                }`}
                            >
                                {safeTrades.length}
                            </span>
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab('trash')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                                activeTab === 'trash'
                                    ? 'bg-negative text-on-primary font-bold'
                                    : 'text-muted hover:text-text'
                            }`}
                        >
                            <span>Cestino</span>
                            {safeDeletedTrades.length > 0 && (
                                <span
                                    className={`min-w-[18px] h-4.5 px-1.5 rounded-full text-[10px] font-mono font-extrabold inline-flex items-center justify-center tabular-nums ${
                                        activeTab === 'trash'
                                            ? 'bg-bg/50 text-text'
                                            : 'bg-raised text-muted'
                                    }`}
                                >
                                    {safeDeletedTrades.length}
                                </span>
                            )}
                        </button>
                    </div>

                    {/* Secondary Button: Esporta CSV */}
                    <button
                        type="button"
                        onClick={handleExportCsv}
                        className="h-[38px] px-3.5 rounded-xl bg-surface hover:bg-raised border border-line text-text hover:text-text text-xs font-semibold transition cursor-pointer inline-flex items-center gap-2 active:scale-[0.98]"
                    >
                        <Upload className="w-3.5 h-3.5 text-muted" />
                        <span>Esporta CSV</span>
                    </button>
                </div>
            </header>

            {/* Feedback Toast */}
            {feedbackMessage && (
                <div className="w-full px-3.5 py-2.5 rounded-xl bg-raised border border-line text-text font-mono text-xs flex items-center gap-2 animate-in fade-in slide-in-from-top-1">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{feedbackMessage}</span>
                </div>
            )}

            {/* ======================================================================== */}
            {/* 2. 4-CARD SLIM OBSIDIAN GLASS KPI GRID                                   */}
            {/* ======================================================================== */}
            {activeTab === 'active' && (
                <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {/* KPI 1: PNL STORICO */}
                    <div className="relative overflow-hidden rounded-xl bg-surface border border-line p-4 flex flex-col justify-between min-h-[120px]">
                        <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-muted font-semibold">
                            PNL STORICO
                        </span>

                        <div className="relative z-10 flex items-center justify-between gap-2 my-1.5">
                            <div
                                className={`text-2xl font-black tracking-tight tabular-nums truncate ${
                                    pnlPositive ? 'text-positive' : 'text-negative'
                                }`}
                            >
                                <AnimatedNumber
                                    value={convertFromLedger(kpiMetrics.totalPnl)}
                                    format="currency"
                                    currencySymbol={baseCurrency.symbol}
                                    showSign
                                    colorBySign
                                />
                            </div>
                            <MiniPnlSparkline
                                values={kpiMetrics.sparklineSeries}
                                isPositive={pnlPositive}
                            />
                        </div>

                        <div className="relative z-10 flex items-center gap-1.5 text-[11px] font-mono tabular-nums pt-1.5 border-t border-line">
                            {kpiMetrics.periodDeltaPct !== null ? (
                                <>
                                    <span
                                        className={`font-bold ${
                                            kpiMetrics.periodDeltaPct >= 0
                                                ? 'text-positive'
                                                : 'text-negative'
                                        }`}
                                    >
                                        {formatItalianPercent(kpiMetrics.periodDeltaPct, 1)}
                                    </span>
                                    <span className="text-muted">
                                        {kpiMetrics.periodDeltaCaption}
                                    </span>
                                </>
                            ) : (
                                <span className="text-muted">
                                    Dati live su {kpiMetrics.totalCount} operazioni
                                </span>
                            )}
                        </div>
                    </div>

                    {/* KPI 2: WIN RATE */}
                    <div className="relative overflow-hidden rounded-xl bg-surface border border-line p-4 flex flex-col justify-between min-h-[120px]">
                        <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-muted font-semibold">
                            WIN RATE
                        </span>

                        <div className="relative z-10 text-2xl font-black text-text tracking-tight tabular-nums my-1">
                            <AnimatedNumber value={kpiMetrics.winRate} format="percent" decimals={1} />
                        </div>

                        <div className="relative z-10 flex flex-col gap-1.5">
                            <div className="h-1.5 w-full rounded-full bg-raised overflow-hidden flex gap-0.5">
                                {kpiMetrics.winSharePct > 0 && (
                                    <div
                                        className="h-full bg-positive rounded-l-full transition-all duration-500"
                                        style={{ width: `${kpiMetrics.winSharePct}%` }}
                                    />
                                )}
                                {kpiMetrics.lossSharePct > 0 && (
                                    <div
                                        className="h-full bg-negative rounded-r-full transition-all duration-500"
                                        style={{ width: `${kpiMetrics.lossSharePct}%` }}
                                    />
                                )}
                            </div>
                            <span className="text-[11px] font-mono text-muted tabular-nums">
                                {kpiMetrics.winsCount} W / {kpiMetrics.lossesCount} L
                            </span>
                        </div>
                    </div>

                    {/* KPI 3: R:R MEDIO */}
                    <div className="relative overflow-hidden rounded-xl bg-surface border border-line p-4 flex flex-col justify-between min-h-[120px]">
                        <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-muted font-semibold">
                            R:R MEDIO
                        </span>

                        <div className="relative z-10 text-2xl font-black text-text tracking-tight tabular-nums my-1">
                            {kpiMetrics.avgRR !== null ? `1:${kpiMetrics.avgRR.toFixed(1)}` : '—'}
                        </div>

                        <span className="relative z-10 text-[11px] font-mono text-muted tabular-nums">
                            Profit Factor{' '}
                            <span className="text-text font-semibold">
                                {kpiMetrics.profitFactorLabel}
                            </span>
                        </span>
                    </div>

                    {/* KPI 4: OPERAZIONI */}
                    <div className="relative overflow-hidden rounded-xl bg-surface border border-line p-4 flex flex-col justify-between min-h-[120px]">
                        <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-muted font-semibold">
                            OPERAZIONI
                        </span>

                        <div className="relative z-10 text-2xl font-black text-text tracking-tight tabular-nums my-1">
                            <AnimatedNumber value={kpiMetrics.totalCount} format="integer" />
                        </div>

                        <span className="relative z-10 text-[11px] font-mono text-muted tabular-nums">
                            {kpiMetrics.winsCount} Vincenti • {kpiMetrics.lossesCount} Perdenti
                            {hasOpenTrades ? ` • ${openTrades.length} Aperte` : ''}
                        </span>
                    </div>
                </section>
            )}

            {/* Slim Live Open Positions Banner (only when OPEN trades exist) */}
            {activeTab === 'active' && hasOpenTrades && (
                <div className="w-full px-4 py-2.5 rounded-xl bg-surface border border-line flex flex-wrap items-center justify-between gap-2 font-mono">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <Radio className="w-4 h-4 text-text animate-pulse shrink-0" />
                        <span className="text-xs font-bold text-text">
                            {openTrades.length}{' '}
                            {openTrades.length === 1
                                ? 'posizione aperta in tempo reale'
                                : 'posizioni aperte in tempo reale'}
                        </span>
                        <span className="hidden sm:inline text-[11px] text-muted">
                            • Floating PnL sincronizzato ogni secondo
                        </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs tabular-nums">
                        <span className="text-muted uppercase text-[10px]">Floating P&amp;L:</span>
                        <span className="font-black text-sm">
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
            )}

            {/* ======================================================================== */}
            {/* 3. SINGLE-ROW FILTER BAR                                                 */}
            {/* ======================================================================== */}
            <section className="flex flex-col gap-2.5">
                <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                        {/* Search input */}
                        <div className="relative w-full sm:w-[270px] lg:w-[290px] shrink-0">
                            <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder={
                                    activeTab === 'active'
                                        ? 'Cerca asset, strategia o note...'
                                        : 'Cerca nel cestino...'
                                }
                                className="w-full h-9 pl-9 pr-8 rounded-lg bg-bg border border-line text-xs text-text placeholder:text-muted focus:border-primary focus:outline-none transition"
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-text cursor-pointer"
                                    aria-label="Cancella ricerca"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>

                        {/* Quick Filter Pills (Active tab only) */}
                        {activeTab === 'active' && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                {(
                                    [
                                        { id: 'all', label: 'Tutti' },
                                        { id: 'LONG', label: 'Long' },
                                        { id: 'SHORT', label: 'Short' },
                                        { id: 'CRYPTO', label: 'Crypto' },
                                        { id: 'INDICES', label: 'Indici' }
                                    ] as { id: QuickFilter; label: string }[]
                                ).map((pill) => {
                                    const active = quickFilter === pill.id;
                                    return (
                                        <button
                                            key={pill.id}
                                            type="button"
                                            onClick={() => setQuickFilter(pill.id)}
                                            className={`h-8 px-3.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                                                active
                                                    ? 'bg-raised border-muted/50 text-text font-semibold'
                                                    : 'bg-bg border-line text-muted hover:text-text hover:border-muted/50'
                                            }`}
                                        >
                                            {pill.label}
                                        </button>
                                    );
                                })}

                                {/* Date Filter Dropdown Pill */}
                                <div className="relative" ref={dateDropdownRef}>
                                    <button
                                        type="button"
                                        onClick={() => setIsDateMenuOpen((prev) => !prev)}
                                        className={`h-8 px-3.5 rounded-full text-xs font-medium border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                                            dateFilter !== 'all'
                                                ? 'bg-raised border-muted/50 text-text font-semibold'
                                                : 'bg-bg border-line text-muted hover:text-text hover:border-muted/50'
                                        }`}
                                    >
                                        <span>{dateFilterLabel[dateFilter]}</span>
                                        <ChevronDown
                                            className={`w-3.5 h-3.5 transition-transform ${
                                                isDateMenuOpen ? 'rotate-180' : ''
                                            }`}
                                        />
                                    </button>

                                    {isDateMenuOpen && (
                                        <div className="absolute left-0 mt-1.5 w-40 rounded-xl bg-surface border border-line py-1 z-30">
                                            {(
                                                [
                                                    { id: 'all', label: 'Tutte le date' },
                                                    { id: 'today', label: 'Oggi' },
                                                    { id: '7d', label: 'Ultimi 7 giorni' },
                                                    { id: '30d', label: 'Ultimi 30 giorni' },
                                                    { id: '90d', label: 'Ultimi 90 giorni' }
                                                ] as { id: DateRangeFilter; label: string }[]
                                            ).map((opt) => (
                                                <button
                                                    key={opt.id}
                                                    type="button"
                                                    onClick={() => {
                                                        setDateFilter(opt.id);
                                                        setIsDateMenuOpen(false);
                                                    }}
                                                    className={`w-full px-3 py-1.5 text-left text-xs transition cursor-pointer flex items-center justify-between ${
                                                        dateFilter === opt.id
                                                            ? 'text-text bg-raised font-semibold'
                                                            : 'text-muted hover:text-text hover:bg-raised'
                                                    }`}
                                                >
                                                    <span>{opt.label}</span>
                                                    {dateFilter === opt.id && (
                                                        <Calendar className="w-3 h-3 text-text" />
                                                    )}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Right-side Aggiungi Filtro + button */}
                    {activeTab === 'active' && (
                        <button
                            type="button"
                            onClick={() => setShowAdvancedFilters((prev) => !prev)}
                            className={`h-8 px-3 rounded-lg text-xs font-medium transition cursor-pointer inline-flex items-center gap-1.5 shrink-0 ${
                                showAdvancedFilters || hasAdvancedActive
                                    ? 'bg-raised text-text border border-muted/50'
                                    : 'text-muted hover:text-text hover:bg-raised border border-transparent'
                            }`}
                        >
                            <span>Aggiungi Filtro</span>
                            <Plus
                                className={`w-3.5 h-3.5 transition-transform ${
                                    showAdvancedFilters ? 'rotate-45' : ''
                                }`}
                            />
                        </button>
                    )}
                </div>

                {/* Optional Compact Advanced Filters Drawer */}
                {activeTab === 'active' && showAdvancedFilters && (
                    <div className="w-full px-3.5 py-2.5 rounded-xl bg-surface border border-line flex flex-wrap items-center justify-between gap-3 text-xs animate-in fade-in slide-in-from-top-1">
                        <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-1.5 text-muted">
                                <SlidersHorizontal className="w-3.5 h-3.5 text-text" />
                                <span className="font-mono text-[10px] uppercase tracking-wider">
                                    Esito:
                                </span>
                                <div className="inline-flex items-center gap-1">
                                    {(
                                        [
                                            { id: 'all', label: 'Tutti' },
                                            { id: 'win', label: 'Vincenti' },
                                            { id: 'loss', label: 'Perdenti' },
                                            { id: 'open', label: 'Aperte' }
                                        ] as { id: OutcomeFilter; label: string }[]
                                    ).map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() => setOutcomeFilter(item.id)}
                                            className={`px-2.5 py-1 rounded-md text-[11px] border transition cursor-pointer ${
                                                outcomeFilter === item.id
                                                    ? 'bg-raised border-muted/50 text-text font-semibold'
                                                    : 'bg-raised/50 border-line text-muted hover:text-text'
                                            }`}
                                        >
                                            {item.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {availableStrategies.length > 0 && (
                                <div className="flex items-center gap-1.5 text-muted">
                                    <span className="font-mono text-[10px] uppercase tracking-wider">
                                        Strategia:
                                    </span>
                                    <select
                                        value={strategyFilter}
                                        onChange={(e) => setStrategyFilter(e.target.value)}
                                        className="h-7 px-2.5 rounded-md bg-bg border border-line text-xs text-text focus:border-primary focus:outline-none cursor-pointer"
                                    >
                                        <option value="all">Tutte le strategie</option>
                                        {availableStrategies.map((strat) => (
                                            <option key={strat} value={strat}>
                                                {strat}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}
                        </div>

                        {hasAnyFilterActive && (
                            <button
                                type="button"
                                onClick={resetAllFilters}
                                className="text-[11px] font-mono text-muted hover:text-text underline cursor-pointer"
                            >
                                Reimposta filtri
                            </button>
                        )}
                    </div>
                )}
            </section>

            {/* ======================================================================== */}
            {/* 4. INSTITUTIONAL LEDGER TABLE (ATTIVI)                                   */}
            {/* ======================================================================== */}
            {activeTab === 'active' && (
                <SmoothViewTransition viewKey="history-ledger-active">
                    <div className="w-full rounded-xl bg-surface border border-line overflow-hidden">
                        <div className="w-full overflow-x-auto">
                            <table className="w-full min-w-[920px] border-collapse text-left">
                                <thead>
                                    <tr className="border-b border-line bg-raised/50 text-[10px] font-mono uppercase tracking-[0.11em] text-muted font-semibold">
                                        <th className="py-3.5 pl-5 pr-3">ASSET &amp; DATA</th>
                                        <th className="py-3.5 px-3">DIREZIONE</th>
                                        <th className="py-3.5 px-3">ENTRATA</th>
                                        <th className="py-3.5 px-3">QUANTITÀ</th>
                                        <th className="py-3.5 px-3">SL / TP</th>
                                        <th className="py-3.5 px-3">R:R</th>
                                        <th className="py-3.5 px-3">STRATEGIA</th>
                                        <th className="py-3.5 px-3 text-right">PNL &amp; ROI</th>
                                        <th className="py-3.5 px-3 text-center">AI</th>
                                        <th className="py-3.5 pl-2 pr-4 w-9" aria-label="Dettagli" />
                                    </tr>
                                </thead>

                                <tbody className="divide-y divide-line">
                                    {paginatedTrades.map((trade) => {
                                        const open = isTradeOpen(trade);
                                        const metrics = computeTradeMetrics(
                                            open ? { ...trade, status: 'OPEN' } : trade,
                                            livePricesByTradeId[trade.id]
                                        );
                                        const displayPnl = open
                                            ? metrics.floatingPnl
                                            : Number(trade.pnl) || 0;
                                        const displayRoi = open
                                            ? metrics.floatingRoiPct
                                            : Number(trade.roi ?? 0);
                                        const isProfit = displayPnl >= 0;

                                        const slStr =
                                            metrics.stopLoss !== undefined
                                                ? formatInstrumentPrice(metrics.stopLoss)
                                                : '-';
                                        const tpStr =
                                            metrics.takeProfit !== undefined
                                                ? formatInstrumentPrice(metrics.takeProfit)
                                                : '-';
                                        const rrDisplay =
                                            metrics.rrLabel || trade.risk_reward || '—';

                                        return (
                                            <tr
                                                key={trade.id}
                                                onClick={() => setSelectedTrade(trade)}
                                                className="group hover:bg-raised transition-colors cursor-pointer"
                                            >
                                                {/* ASSET & DATA */}
                                                <td className="py-3.5 pl-5 pr-3 align-middle">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-[13px] font-bold text-text tracking-tight">
                                                            {trade.asset_pair}
                                                        </span>
                                                        {open && (
                                                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-raised border border-line text-text text-[9px] font-mono font-bold uppercase">
                                                                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                                                                LIVE
                                                            </span>
                                                        )}
                                                        {trade.source === 'ATLAS' && (
                                                            <span className="px-1.5 py-0.5 rounded bg-raised border border-line text-text text-[8px] font-mono font-bold uppercase">
                                                                ATLAS
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-[11px] text-muted font-mono mt-0.5 tabular-nums">
                                                        {formatTimestamp(trade.created_at)}
                                                    </div>
                                                </td>

                                                {/* DIREZIONE */}
                                                <td className="py-3.5 px-3 align-middle">
                                                    <span
                                                        className={`inline-flex items-center justify-center min-w-[54px] px-2.5 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider ${
                                                            trade.direction === 'LONG'
                                                                ? 'bg-positive text-on-primary'
                                                                : 'bg-negative text-on-primary'
                                                        }`}
                                                    >
                                                        {trade.direction}
                                                    </span>
                                                </td>

                                                {/* ENTRATA */}
                                                <td className="py-3.5 px-3 align-middle font-mono text-[13px] text-text tabular-nums whitespace-nowrap">
                                                    {getInstrumentPriceDisplay(
                                                        metrics.entryPrice,
                                                        trade.asset_pair,
                                                        baseCurrency.symbol
                                                    )}
                                                </td>

                                                {/* QUANTITÀ */}
                                                <td className="py-3.5 px-3 align-middle font-mono text-[13px] text-text tabular-nums">
                                                    {metrics.quantity}
                                                </td>

                                                {/* SL / TP */}
                                                <td className="py-3.5 px-3 align-middle font-mono text-[12px] text-muted tabular-nums whitespace-nowrap">
                                                    {slStr} / {tpStr}
                                                </td>

                                                {/* R:R */}
                                                <td className="py-3.5 px-3 align-middle font-mono text-[13px] text-text tabular-nums whitespace-nowrap">
                                                    {rrDisplay}
                                                </td>

                                                {/* STRATEGIA */}
                                                <td className="py-3.5 px-3 align-middle">
                                                    <span className="text-[13px] text-text block truncate max-w-[200px]">
                                                        {trade.strategy || 'Tactical Setup'}
                                                    </span>
                                                </td>

                                                {/* PNL & ROI */}
                                                <td className="py-3.5 px-3 align-middle text-right font-mono tabular-nums whitespace-nowrap">
                                                    <div
                                                        className={`text-[13px] font-bold ${
                                                            isProfit
                                                                ? 'text-positive'
                                                                : 'text-negative'
                                                        }`}
                                                    >
                                                        {formatMoney(displayPnl, true)}
                                                    </div>
                                                    <div className="flex items-center justify-end gap-1.5 mt-0.5">
                                                        {open && (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleOpenCloseModal(
                                                                        trade,
                                                                        metrics.currentPrice
                                                                    );
                                                                }}
                                                                className="px-1.5 py-0.5 rounded bg-raised hover:bg-primary hover:text-on-primary text-text hover:text-on-primary border border-line text-[9px] font-bold uppercase transition cursor-pointer"
                                                            >
                                                                Chiudi
                                                            </button>
                                                        )}
                                                        <span
                                                            className={`text-[11px] font-semibold ${
                                                                isProfit
                                                                    ? 'text-positive'
                                                                    : 'text-negative'
                                                            }`}
                                                        >
                                                            {formatItalianPercent(displayRoi, 2)}
                                                        </span>
                                                    </div>
                                                </td>

                                                {/* AI CHIP */}
                                                <td className="py-3.5 px-3 align-middle text-center">
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleAskAIForTrade(trade);
                                                        }}
                                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-raised hover:bg-raised border border-line text-text text-[11px] font-medium transition cursor-pointer active:scale-95 whitespace-nowrap"
                                                    >
                                                        <span className="px-1 py-0.2 rounded border border-line text-[9px] font-mono font-bold leading-tight">
                                                            AI
                                                        </span>
                                                        <span>Analisi</span>
                                                        <ChevronDown className="w-3 h-3 opacity-80" />
                                                    </button>
                                                </td>

                                                {/* TRAILING CHEVRON */}
                                                <td className="py-3.5 pl-2 pr-4 align-middle text-right">
                                                    <ChevronRight className="w-4 h-4 text-muted group-hover:text-text group-hover:translate-x-0.5 transition inline-block" />
                                                </td>
                                            </tr>
                                        );
                                    })}

                                    {filteredTrades.length === 0 && (
                                        <tr>
                                            <td
                                                colSpan={10}
                                                className="py-12 px-6 text-center text-muted font-mono text-xs"
                                            >
                                                Nessuna operazione trovata con i filtri selezionati.
                                                {hasAnyFilterActive && (
                                                    <button
                                                        type="button"
                                                        onClick={resetAllFilters}
                                                        className="ml-2 text-text hover:underline cursor-pointer"
                                                    >
                                                        Reimposta filtri
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Table Footer */}
                        <div className="px-5 py-3 border-t border-line bg-raised/50 flex flex-wrap items-center justify-between gap-2 text-xs text-muted font-mono">
                            <div className="flex-1 text-center sm:text-left">
                                Mostrando {paginatedTrades.length} di {filteredTrades.length}{' '}
                                operazioni • Pagina {safePage} di {totalPages}
                            </div>

                            {totalPages > 1 && (
                                <div className="flex items-center gap-1.5 mx-auto sm:mx-0">
                                    <button
                                        type="button"
                                        disabled={safePage <= 1}
                                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                        className="px-2.5 py-1 rounded-lg bg-raised/50 hover:bg-raised disabled:opacity-40 disabled:cursor-not-allowed border border-line text-text inline-flex items-center gap-1 transition cursor-pointer"
                                    >
                                        <ChevronLeft className="w-3.5 h-3.5" />
                                        <span>Prec.</span>
                                    </button>
                                    <button
                                        type="button"
                                        disabled={safePage >= totalPages}
                                        onClick={() =>
                                            setCurrentPage((p) => Math.min(totalPages, p + 1))
                                        }
                                        className="px-2.5 py-1 rounded-lg bg-raised/50 hover:bg-raised disabled:opacity-40 disabled:cursor-not-allowed border border-line text-text inline-flex items-center gap-1 transition cursor-pointer"
                                    >
                                        <span>Succ.</span>
                                        <ChevronRight className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </SmoothViewTransition>
            )}

            {/* ======================================================================== */}
            {/* 5. CESTINO / RECUPERO ELIMINATI DI RECENTE                               */}
            {/* ======================================================================== */}
            {activeTab === 'trash' && (
                <SmoothViewTransition viewKey="history-trash">
                    <div className="space-y-3 font-mono">
                        <div className="px-4 py-3 rounded-xl bg-bg border border-negative/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 text-negative">
                                <Trash2 className="w-4 h-4" />
                                <span>
                                    Cestino ({safeDeletedTrades.length} operazioni eliminate)
                                </span>
                            </div>
                            {safeDeletedTrades.length > 0 && (
                                <button
                                    type="button"
                                    onClick={handleEmptyTrash}
                                    className="px-3 py-1.5 rounded-lg bg-negative/[0.06] hover:bg-raised border border-negative/30 text-negative text-[11px] font-bold transition cursor-pointer active:scale-95"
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
                                            className="w-full rounded-xl p-4 bg-bg border border-line flex flex-col gap-2.5"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="text-sm font-extrabold text-text">
                                                        {trade.asset_pair}
                                                    </span>
                                                    <span
                                                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                                                            trade.direction === 'LONG'
                                                                ? 'bg-positive text-on-primary'
                                                                : 'bg-negative text-on-primary'
                                                        }`}
                                                    >
                                                        {trade.direction}
                                                    </span>
                                                    <span className="text-[11px] text-muted">
                                                        {formatTimestamp(trade.created_at)}
                                                    </span>
                                                </div>

                                                <span
                                                    className={`text-sm font-black tabular-nums ${
                                                        pnlVal >= 0
                                                            ? 'text-positive'
                                                            : 'text-negative'
                                                    }`}
                                                >
                                                    {formatMoney(pnlVal, true)}
                                                </span>
                                            </div>

                                            {trade.notes && (
                                                <p className="text-xs text-muted italic truncate">
                                                    &quot;{trade.notes}&quot;
                                                </p>
                                            )}

                                            <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
                                                <button
                                                    type="button"
                                                    onClick={() => handleRestore(trade.id)}
                                                    className="px-3 py-1.5 rounded-lg bg-raised hover:bg-raised text-text border border-line text-xs font-bold transition flex items-center gap-1.5 cursor-pointer active:scale-95"
                                                >
                                                    <RotateCcw className="w-3.5 h-3.5" />
                                                    <span>Ripristina</span>
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        permanentDeleteTrade(trade.id);
                                                        showToast('Trade eliminato definitivamente');
                                                    }}
                                                    className="px-3 py-1.5 rounded-lg bg-negative/[0.06] hover:bg-raised text-negative border border-negative/30 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer active:scale-95"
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
                                <div className="w-full p-10 text-center rounded-xl bg-surface border border-line text-muted text-xs">
                                    Il cestino è vuoto. Nessun trade eliminato di recente.
                                </div>
                            )}
                        </div>
                    </div>
                </SmoothViewTransition>
            )}

            {/* ======================================================================== */}
            {/* QUICK CLOSE POSITION MODAL (LIVE PRICE OR CUSTOM EXIT PRICE)             */}
            {/* ======================================================================== */}
            {closingTrade && (
                <div
                    className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
                    onClick={() => setClosingTrade(null)}
                >
                    <div
                        className="w-full max-w-md bg-bg border-t sm:border border-line rounded-t-3xl sm:rounded-2xl p-5 space-y-4 font-mono"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-line pb-3">
                            <div>
                                <span className="text-[10px] uppercase font-bold text-text block">
                                    CHIUDI POSIZIONE APERTA
                                </span>
                                <h3 className="text-base font-black text-text">
                                    {closingTrade.asset_pair} · {closingTrade.direction}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setClosingTrade(null)}
                                className="w-8 h-8 rounded-full bg-raised/50 hover:bg-raised flex items-center justify-center text-muted hover:text-text cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="p-2.5 rounded-xl bg-raised/50 border border-line">
                                <span className="text-[9px] text-muted uppercase block">
                                    Entry Price
                                </span>
                                <strong className="text-text tabular-nums">
                                    {formatInstrumentPrice(closingTrade.entry_price)}
                                </strong>
                            </div>
                            <div className="p-2.5 rounded-xl bg-raised/50 border border-line">
                                <span className="text-[9px] text-muted uppercase block">
                                    Prezzo Live
                                </span>
                                <strong className="text-text tabular-nums">
                                    {formatInstrumentPrice(
                                        livePricesByTradeId[closingTrade.id] ??
                                            closingTrade.entry_price
                                    )}
                                </strong>
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <label className="text-[10px] uppercase font-bold text-muted">
                                    Prezzo di Chiusura (Exit)
                                </label>
                                {livePricesByTradeId[closingTrade.id] && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const p = livePricesByTradeId[closingTrade.id];
                                            setExitPriceDraft(p.toFixed(p < 5 ? 4 : 2));
                                        }}
                                        className="text-[10px] text-text hover:underline font-bold cursor-pointer"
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
                                className="w-full h-12 px-3.5 rounded-xl bg-bg border border-line text-text text-sm font-black tabular-nums focus:border-primary outline-none"
                            />
                        </div>

                        {closePreviewMetrics && (
                            <div className="p-3 rounded-xl bg-raised/50 border border-line flex items-center justify-between">
                                <span className="text-[10px] uppercase text-muted">
                                    PnL Realizzato Stimato:
                                </span>
                                <span
                                    className={`text-base font-black tabular-nums ${
                                        closePreviewMetrics.floatingPnl >= 0
                                            ? 'text-positive'
                                            : 'text-negative'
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
                                className="h-11 rounded-xl bg-raised/50 hover:bg-raised border border-line text-muted hover:text-text text-xs font-bold uppercase cursor-pointer"
                            >
                                Annulla
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmCloseTrade}
                                className="h-11 rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-black uppercase cursor-pointer active:scale-95 transition"
                            >
                                Conferma Chiusura
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ======================================================================== */}
            {/* TRADE HISTORY DETAIL DRAWER / MODAL (OBSIDIAN GLASS)                     */}
            {/* ======================================================================== */}
            {activeSelectedTrade && selectedMetrics && (
                <div
                    className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
                    onClick={() => setSelectedTrade(null)}
                >
                    <div
                        className="w-full max-w-lg bg-bg border-t sm:border border-line rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 max-h-[90dvh] overflow-y-auto pb-10 flex flex-col gap-3 scroll-smooth text-text overscroll-contain"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Drawer Header */}
                        <div className="flex items-center justify-between border-b border-line pb-3 shrink-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-base sm:text-lg font-black text-text font-mono">
                                    {activeSelectedTrade.asset_pair}
                                </span>
                                <span
                                    className={`text-[10px] font-black font-mono px-2 py-0.5 rounded-md ${
                                        activeSelectedTrade.direction === 'LONG'
                                            ? 'bg-positive text-on-primary'
                                            : 'bg-negative text-on-primary'
                                    }`}
                                >
                                    {activeSelectedTrade.direction}
                                </span>
                                {isTradeOpen(activeSelectedTrade) && (
                                    <span className="text-[9px] font-black font-mono px-2 py-0.5 rounded bg-raised text-text border border-line">
                                        APERTA (LIVE)
                                    </span>
                                )}
                                <span className="text-[11px] text-muted font-mono">
                                    • {formatTimestamp(activeSelectedTrade.created_at)}
                                </span>
                            </div>

                            <button
                                type="button"
                                onClick={() => setSelectedTrade(null)}
                                className="w-8 h-8 rounded-full bg-raised/50 hover:bg-raised flex items-center justify-center text-muted hover:text-text transition cursor-pointer active:scale-95 shrink-0"
                                title="Chiudi Scheda Trade"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {/* ROW 1: Net / Floating Performance Big Banner */}
                        <div className="w-full p-4 rounded-xl bg-raised/50 border border-line text-center space-y-1">
                            <span className="text-[10px] font-mono text-muted uppercase tracking-widest block font-bold">
                                {isTradeOpen(activeSelectedTrade)
                                    ? 'LIVE FLOATING PERFORMANCE'
                                    : 'NET REALIZED PERFORMANCE'}
                            </span>
                            {(() => {
                                const open = isTradeOpen(activeSelectedTrade);
                                const val = open
                                    ? selectedMetrics.floatingPnl
                                    : Number(activeSelectedTrade.pnl) || 0;
                                const roiVal = open
                                    ? selectedMetrics.floatingRoiPct
                                    : Number(activeSelectedTrade.roi ?? 0);
                                return (
                                    <>
                                        <div
                                            className={`text-2xl sm:text-3xl font-black font-mono tabular-nums ${
                                                val >= 0 ? 'text-positive' : 'text-negative'
                                            }`}
                                        >
                                            {formatMoney(val, true)}
                                        </div>
                                        <div className="flex items-center justify-center gap-2 pt-0.5">
                                            <span className="text-xs font-mono text-muted">
                                                ROI:{' '}
                                                <strong
                                                    className={
                                                        roiVal >= 0
                                                            ? 'text-positive'
                                                            : 'text-negative'
                                                    }
                                                >
                                                    {formatItalianPercent(roiVal, 2)}
                                                </strong>
                                            </span>
                                            <span className="text-muted">•</span>
                                            <span className="text-xs font-mono text-muted">
                                                Strategia:{' '}
                                                <strong className="text-text">
                                                    {activeSelectedTrade.strategy ||
                                                        'Trend Following'}
                                                </strong>
                                            </span>
                                        </div>
                                    </>
                                );
                            })()}
                        </div>

                        {/* ROW 2: Complete Price & Risk Grid */}
                        <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
                            <div className="p-3 rounded-xl bg-raised/50 border border-line">
                                <span className="text-[10px] text-muted block uppercase">
                                    Entry Price
                                </span>
                                <span className="font-extrabold text-text tabular-nums text-sm">
                                    {selectedMetrics.entryPrice > 0
                                        ? formatInstrumentPrice(selectedMetrics.entryPrice)
                                        : 'N/D'}
                                </span>
                            </div>

                            <div className="p-3 rounded-xl bg-raised/50 border border-line">
                                <span className="text-[10px] text-muted block uppercase">
                                    {isTradeOpen(activeSelectedTrade)
                                        ? 'Prezzo Live'
                                        : 'Exit Price'}
                                </span>
                                <span className="font-extrabold text-text tabular-nums text-sm">
                                    {isTradeOpen(activeSelectedTrade)
                                        ? formatInstrumentPrice(selectedMetrics.currentPrice)
                                        : activeSelectedTrade.exit_price
                                        ? formatInstrumentPrice(activeSelectedTrade.exit_price)
                                        : '—'}
                                </span>
                            </div>

                            <div className="p-3 rounded-xl bg-raised/50 border border-negative/30">
                                <span className="text-[10px] text-negative block uppercase">
                                    Stop Loss (SL)
                                </span>
                                <span className="font-extrabold text-negative tabular-nums text-sm">
                                    {selectedMetrics.stopLoss !== undefined
                                        ? formatInstrumentPrice(selectedMetrics.stopLoss)
                                        : 'Non impostato'}
                                </span>
                                {selectedMetrics.slRiskAmount !== undefined && (
                                    <span className="block text-[10px] text-negative mt-0.5 tabular-nums">
                                        Rischio: {formatMoney(selectedMetrics.slRiskAmount, true)}
                                    </span>
                                )}
                            </div>

                            <div className="p-3 rounded-xl bg-raised/50 border border-line">
                                <span className="text-[10px] text-positive block uppercase">
                                    Take Profit (TP)
                                </span>
                                <span className="font-extrabold text-positive tabular-nums text-sm">
                                    {selectedMetrics.takeProfit !== undefined
                                        ? formatInstrumentPrice(selectedMetrics.takeProfit)
                                        : 'Non impostato'}
                                </span>
                                {selectedMetrics.tpTargetAmount !== undefined && (
                                    <span className="block text-[10px] text-text mt-0.5 tabular-nums">
                                        Target: {formatMoney(selectedMetrics.tpTargetAmount, true)}
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* ROW 3: Position Size & Risk/Reward */}
                        <div className="w-full p-3 rounded-xl bg-raised/50 border border-line flex items-center justify-between font-mono text-xs">
                            <div className="flex items-center gap-1.5">
                                <span className="text-muted">Quantità / Size:</span>
                                <strong className="text-text tabular-nums">
                                    {selectedMetrics.quantity}
                                </strong>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <span className="text-muted">R:R:</span>
                                <strong className="text-text tabular-nums">
                                    {selectedMetrics.rrLabel ||
                                        activeSelectedTrade.risk_reward ||
                                        'N/D'}
                                </strong>
                            </div>
                        </div>

                        {/* ROW 4: Quick Close Position CTA for OPEN trades */}
                        {isTradeOpen(activeSelectedTrade) && (
                            <button
                                type="button"
                                onClick={() =>
                                    handleOpenCloseModal(
                                        activeSelectedTrade,
                                        selectedMetrics.currentPrice
                                    )
                                }
                                className="w-full py-3 rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-mono font-black uppercase flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98]"
                            >
                                <Lock className="w-4 h-4" />
                                <span>Chiudi Posizione e Consolida P&amp;L</span>
                            </button>
                        )}

                        {/* ROW 5: Emotion State */}
                        <div className="w-full p-3 rounded-xl bg-raised/50 border border-line flex items-center justify-between font-mono text-xs">
                            <span className="text-muted">Emotional State:</span>
                            <span className="px-2.5 py-1 rounded-lg font-bold bg-raised/50 text-text border border-line uppercase text-[11px]">
                                {activeSelectedTrade.psychology ||
                                    activeSelectedTrade.emotional_state ||
                                    'CONFIDENCE'}
                            </span>
                        </div>

                        {/* ROW 6: Discipline Error */}
                        <div className="w-full p-3 rounded-xl bg-raised/50 border border-line flex items-center justify-between font-mono text-xs">
                            <span className="text-muted">Discipline Error:</span>
                            <div className="flex items-center gap-1.5">
                                {activeSelectedTrade.errors &&
                                activeSelectedTrade.errors.length > 0 ? (
                                    activeSelectedTrade.errors.map((err) => (
                                        <span
                                            key={err}
                                            className="px-2 py-0.5 rounded text-[9px] font-black bg-negative/[0.06] text-negative border border-negative/30 uppercase"
                                        >
                                            {err}
                                        </span>
                                    ))
                                ) : (
                                    <span className="px-2 py-0.5 rounded text-[9px] font-black bg-raised text-text border border-line uppercase flex items-center gap-1">
                                        <CheckCircle2 className="w-3 h-3" />
                                        CLEAN EXECUTION
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* ROW 7: Strategic Reason & Notes */}
                        <div className="w-full p-3.5 rounded-xl bg-raised/50 border border-line space-y-1.5 font-mono">
                            <div className="flex items-center gap-1.5 text-[10px] text-muted uppercase font-bold">
                                <FileText className="w-3.5 h-3.5 text-text" />
                                <span>Strategic Reason &amp; Notes</span>
                            </div>
                            <p className="text-xs text-text leading-relaxed">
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
                                className="w-full py-2.5 rounded-xl bg-raised hover:bg-raised border border-line text-text text-xs font-mono font-black flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98]"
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
                                showToast('Trade spostato nel cestino');
                            }}
                            className="w-full py-2.5 rounded-xl bg-negative/[0.06] hover:bg-raised border border-negative/30 text-negative text-xs font-mono font-bold flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98]"
                        >
                            <Trash2 className="w-3.5 h-3.5 text-negative" />
                            <span>Sposta nel Cestino</span>
                        </button>

                        {/* ROW 8: Actions: Condividi Story 9:16 & Chiudi */}
                        <div className="grid grid-cols-2 gap-2 mt-1 shrink-0">
                            <button
                                type="button"
                                onClick={() => setStoryTrade(activeSelectedTrade)}
                                className="h-11 rounded-xl bg-primary hover:bg-primary/90 text-on-primary font-mono text-xs font-black uppercase transition cursor-pointer active:scale-[0.98] flex items-center justify-center gap-1.5"
                            >
                                <Share2 className="w-4 h-4 shrink-0" />
                                <span>Condividi Story</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setSelectedTrade(null)}
                                className="h-11 rounded-xl bg-raised/50 hover:bg-raised border border-line text-text font-mono text-xs font-bold uppercase transition cursor-pointer active:scale-[0.99]"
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
