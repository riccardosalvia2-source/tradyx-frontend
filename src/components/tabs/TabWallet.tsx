// ============================================================================
// TRADYX TAB 5: WALLET — WALLET & ALLOCATION (Obsidian Glass Redesign)
// (src/components/tabs/TabWallet.tsx)
// Dynamic Capital & Treasury dashboard calculated from real trades, settings,
// and user deposit/withdrawal cash flows:
// - Compact Header (Ribilancia + Deposito / Prelievo modals)
// - 4 Slim KPI Cards: Capitale Totale, Liquidità Disponibile, Margine Allocato, Rischio Max / Trade
// - 2-Column Middle Grid: Allocazione Capitale Donut + Esposizione Attiva Bars
// - Full-Width Movimenti & Cash Flow Ledger Table with running balance & pagination
// ============================================================================

import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { UserAccount } from '../../types/auth';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import {
    RefreshCw,
    Plus,
    X,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    ArrowDownLeft,
    ArrowUpRight
} from 'lucide-react';

interface TabWalletProps {
    authUser: UserAccount | null;
    onLogout: () => void;
}

interface SectorSlice {
    id: string;
    label: string;
    pct: number;
    color: string;
}

interface CashflowTransfer {
    id: string;
    type: 'DEPOSITO' | 'PRELIEVO';
    amount: number;
    description: string;
    createdAt: string;
    status: string;
}

interface LedgerMovement {
    id: string;
    createdAt: string;
    type: 'PNL TRADE' | 'DEPOSITO' | 'PRELIEVO';
    description: string;
    status: string;
    amount: number;
    runningBalance: number;
}

const DEFAULT_SECTOR_ALLOCATION: SectorSlice[] = [
    { id: 'tech', label: 'Tech', pct: 31, color: '#10B981' },
    { id: 'finanza', label: 'Finanza', pct: 19, color: '#3B82F6' },
    { id: 'sanita', label: 'Sanità', pct: 13, color: '#F97316' },
    { id: 'manifatturiero', label: 'Manifatturiero', pct: 12, color: '#EF4444' },
    { id: 'energia', label: 'Energia', pct: 10, color: '#FACC15' },
    { id: 'altro', label: 'Altro', pct: 15, color: '#8B5CF6' }
];

const SECTORS_STORAGE_KEY = 'tradyx_wallet_sectors_v1';
const TRANSFERS_STORAGE_KEY = 'tradyx_wallet_transfers_v1';
const PAGE_SIZE = 8;

const CRYPTO_TOKENS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'LINK', 'ADA', 'DOGE', 'AVAX', 'DOT', 'USDT', 'USDC'];
const COMMODITY_TOKENS = ['GOLD', 'XAU', 'SILVER', 'XAG', 'WTI', 'OIL', 'BRENT', 'GC=F', 'CL=F'];
const INDEX_TOKENS = ['SPX', 'S&P', 'US500', 'NDX', 'NASDAQ', 'US100', 'DJI', 'US30', 'DAX', 'FTSEMIB', 'FTSE', 'UKX', 'CAC', 'N225', 'NIKKEI', 'HSI', '^'];

function detectExposureBucket(symbol: string): { key: string; label: string; color: string } {
    const upper = (symbol || '').trim().toUpperCase();
    if (CRYPTO_TOKENS.some((t) => upper.includes(t))) {
        return { key: 'crypto', label: 'Crypto', color: '#818CF8' };
    }
    if (COMMODITY_TOKENS.some((t) => upper.includes(t))) {
        return { key: 'commodities', label: 'Materie Prime', color: '#EAB308' };
    }
    if (INDEX_TOKENS.some((t) => upper.includes(t))) {
        return { key: 'indices', label: 'Indici', color: '#F59E0B' };
    }
    if (/^(EUR|GBP|USD|JPY|CHF|AUD|CAD|NZD)\/(EUR|GBP|USD|JPY|CHF|AUD|CAD|NZD)$/.test(upper)) {
        return { key: 'forex', label: 'Forex', color: '#38BDF8' };
    }
    return { key: 'equities', label: 'Azioni', color: '#A78BFA' };
}

function shortTickerTag(symbol: string): string {
    return (symbol || '')
        .trim()
        .toUpperCase()
        .replace('/USD', '')
        .replace('USDT', '');
}

function formatItalianPercent(val: number, decimals = 2, showSign = false): string {
    const safe = Number.isFinite(val) ? val : 0;
    const sign = safe < 0 ? '-' : showSign && safe > 0 ? '+' : '';
    return `${sign}${Math.abs(safe).toLocaleString('it-IT', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    })}%`;
}

function formatMovementDate(iso: string): string {
    try {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '—';
        const dateStr = d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short' });
        const timeStr = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
        return `${dateStr}, ${timeStr}`;
    } catch {
        return '—';
    }
}

function loadStoredSectors(): SectorSlice[] {
    if (typeof window === 'undefined') return DEFAULT_SECTOR_ALLOCATION;
    try {
        const raw = localStorage.getItem(SECTORS_STORAGE_KEY);
        if (!raw) return DEFAULT_SECTOR_ALLOCATION;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length === DEFAULT_SECTOR_ALLOCATION.length) {
            return parsed;
        }
    } catch {
        // ignore storage errors
    }
    return DEFAULT_SECTOR_ALLOCATION;
}

function loadStoredTransfers(): CashflowTransfer[] {
    if (typeof window === 'undefined') return [];
    try {
        const raw = localStorage.getItem(TRANSFERS_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
    } catch {
        // ignore storage errors
    }
    return [];
}

export const TabWallet: React.FC<TabWalletProps> = ({ authUser: _authUser, onLogout: _onLogout }) => {
    const { trades } = useTradeStore();
    const {
        baseCurrency,
        monthlyBudget,
        maxRiskPerTrade,
        maxRiskType,
        setMonthlyBudget,
        formatMoney,
        convertFromLedger
    } = useSettingsStore();

    const safeTrades = useMemo(
        () => (Array.isArray(trades) && trades.length > 0 ? trades : DEFAULT_MOCK_TRADES),
        [trades]
    );

    const [sectors, setSectors] = useState<SectorSlice[]>(loadStoredSectors);
    const [transfers, setTransfers] = useState<CashflowTransfer[]>(loadStoredTransfers);
    const [hoveredSectorId, setHoveredSectorId] = useState<string | null>(null);
    const [selectedSectorId, setSelectedSectorId] = useState<string | null>(null);
    const [currentPage, setCurrentPage] = useState<number>(1);
    const [toastMessage, setToastMessage] = useState<string | null>(null);

    // Modals state
    const [isTransferModalOpen, setIsTransferModalOpen] = useState<boolean>(false);
    const [transferType, setTransferType] = useState<'DEPOSITO' | 'PRELIEVO'>('DEPOSITO');
    const [transferAmountInput, setTransferAmountInput] = useState<string>('1000');
    const [transferDescInput, setTransferDescInput] = useState<string>('');

    const [isRebalanceModalOpen, setIsRebalanceModalOpen] = useState<boolean>(false);
    const [draftSectors, setDraftSectors] = useState<SectorSlice[]>(sectors);
    const [draftBudgetInput, setDraftBudgetInput] = useState<string>(String(monthlyBudget || 10000));

    const showToast = (msg: string) => {
        setToastMessage(msg);
        window.setTimeout(() => {
            setToastMessage((prev) => (prev === msg ? null : prev));
        }, 3000);
    };

    // Persist sectors & transfers
    useEffect(() => {
        try {
            localStorage.setItem(SECTORS_STORAGE_KEY, JSON.stringify(sectors));
        } catch {
            // ignore
        }
    }, [sectors]);

    useEffect(() => {
        try {
            localStorage.setItem(TRANSFERS_STORAGE_KEY, JSON.stringify(transfers));
        } catch {
            // ignore
        }
    }, [transfers]);

    // Close modals on Escape
    useEffect(() => {
        if (!isTransferModalOpen && !isRebalanceModalOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setIsTransferModalOpen(false);
                setIsRebalanceModalOpen(false);
            }
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [isTransferModalOpen, isRebalanceModalOpen]);

    // Core Financial & Exposure Computations (100% Dynamic)
    const walletData = useMemo(() => {
        const baseBudget = monthlyBudget > 0 ? monthlyBudget : 10000;
        const closedTrades = safeTrades.filter((t) => t.status !== 'OPEN');
        const openTrades = safeTrades.filter((t) => t.status === 'OPEN');

        const realizedPnl = closedTrades.reduce((acc, t) => acc + (Number(t?.pnl) || 0), 0);
        const totalCapital = baseBudget + realizedPnl;
        const returnPct = baseBudget > 0 ? (realizedPnl / baseBudget) * 100 : 0;

        // Compute dynamic exposure by asset bucket from open trades (or recent active capital weights)
        const exposureSource = openTrades.length > 0 ? openTrades : safeTrades;
        const bucketMap = new Map<
            string,
            { label: string; color: string; weight: number; tickers: Set<string> }
        >();

        for (const t of exposureSource) {
            const bucket = detectExposureBucket(t.asset_pair);
            const cur = bucketMap.get(bucket.key) || {
                label: bucket.label,
                color: bucket.color,
                weight: 0,
                tickers: new Set<string>()
            };
            const entry = Number(t.entry_price) || 0;
            const size = Number(t.position_size) || 1;
            const pnlAbs = Math.abs(Number(t.pnl) || 0);
            // Use margin-scaled notional (~10% leverage factor) or fallback to PnL magnitude
            const rawNotional = entry > 0 ? Math.min(entry * size * 0.1, baseBudget * 0.35) : 0;
            const w = Math.max(250, rawNotional || pnlAbs || 500);
            cur.weight += w;
            cur.tickers.add(shortTickerTag(t.asset_pair));
            bucketMap.set(bucket.key, cur);
        }

        // Total allocated margin stays strictly bounded within 0%..75% of totalCapital
        const rawWeightSum = Array.from(bucketMap.values()).reduce((s, b) => s + b.weight, 0);
        const maxMarginCap = Math.max(0, totalCapital * 0.65);
        const targetAllocatedMargin =
            openTrades.length > 0
                ? Math.min(maxMarginCap, rawWeightSum)
                : totalCapital > 0 && rawWeightSum > 0
                ? Math.min(totalCapital * 0.39, rawWeightSum)
                : 0;

        const allocatedMargin = Number(targetAllocatedMargin.toFixed(2));
        const availableCash = Number(Math.max(0, totalCapital - allocatedMargin).toFixed(2));
        const freePct = totalCapital > 0 ? (availableCash / totalCapital) * 100 : 100;
        const usedPct = totalCapital > 0 ? (allocatedMargin / totalCapital) * 100 : 0;

        // Risk Max / Trade from user settings
        const maxRiskAmount =
            maxRiskType === 'PERCENT'
                ? (baseBudget * maxRiskPerTrade) / 100
                : maxRiskPerTrade;
        const maxRiskPct = baseBudget > 0 ? (maxRiskAmount / baseBudget) * 100 : 0;

        // Active Exposure rows (Cash first + proportional asset buckets)
        type ExposureRow = {
            id: string;
            label: string;
            amount: number;
            pct: number;
            color: string;
        };

        const exposureRows: ExposureRow[] = [
            {
                id: 'liquidity',
                label: `${baseCurrency.code} Liquidità`,
                amount: availableCash,
                pct: totalCapital > 0 ? Math.round((availableCash / totalCapital) * 100) : 100,
                color: '#10B981'
            }
        ];

        const bucketEntries = Array.from(bucketMap.entries())
            .sort((a, b) => b[1].weight - a[1].weight)
            .slice(0, 4);

        const topWeightSum = bucketEntries.reduce((s, [, v]) => s + v.weight, 0) || 1;
        for (const [key, info] of bucketEntries) {
            const amount = allocatedMargin * (info.weight / topWeightSum);
            const pct = totalCapital > 0 ? Math.max(1, Math.round((amount / totalCapital) * 100)) : 0;
            const tickerList = Array.from(info.tickers).slice(0, 2).join('/');
            exposureRows.push({
                id: key,
                label: tickerList ? `${info.label} (${tickerList})` : info.label,
                amount,
                pct,
                color: info.color
            });
        }

        // Chronological Cash Flow & Trade Settlement Ledger
        // Start from Initial Capital deposit anchored earlier than the oldest trade
        const oldestTradeMs = safeTrades.reduce((min, t) => {
            const ms = new Date(t.created_at).getTime();
            return Number.isFinite(ms) && ms < min ? ms : min;
        }, Date.now());
        const initialDepositIso = new Date(oldestTradeMs - 2 * 24 * 60 * 60 * 1000).toISOString();

        // Net transfers already reflected inside baseBudget
        const netTransfers = transfers.reduce(
            (sum, tr) => sum + (tr.type === 'DEPOSITO' ? tr.amount : -tr.amount),
            0
        );
        const initialCapitalAmount = Math.max(0, baseBudget - netTransfers);

        type RawMovement = {
            id: string;
            createdAt: string;
            type: 'PNL TRADE' | 'DEPOSITO' | 'PRELIEVO';
            description: string;
            status: string;
            amount: number;
        };

        const rawMovements: RawMovement[] = [];

        if (initialCapitalAmount > 0) {
            rawMovements.push({
                id: 'initial-capital-deposit',
                createdAt: initialDepositIso,
                type: 'DEPOSITO',
                description: 'Ricarica Capitale Iniziale',
                status: 'Completato',
                amount: initialCapitalAmount
            });
        }

        for (const tr of transfers) {
            rawMovements.push({
                id: tr.id,
                createdAt: tr.createdAt,
                type: tr.type,
                description: tr.description,
                status: tr.status,
                amount: tr.type === 'DEPOSITO' ? tr.amount : -tr.amount
            });
        }

        for (const t of safeTrades) {
            const isOpen = t.status === 'OPEN';
            rawMovements.push({
                id: `trade-${t.id}`,
                createdAt: t.closed_at || t.created_at,
                type: 'PNL TRADE',
                description: `${isOpen ? 'Posizione' : 'Chiusura'} ${t.asset_pair} ${t.direction}`,
                status: isOpen ? 'Aperto' : 'Regolato',
                amount: Number(t.pnl) || 0
            });
        }

        // Sort ascending to compute exact running balance, then reverse for newest-first display
        rawMovements.sort(
            (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );

        let running = 0;
        const ledgerAsc: LedgerMovement[] = rawMovements.map((m) => {
            running += m.amount;
            return {
                ...m,
                runningBalance: running
            };
        });

        const ledger = ledgerAsc.reverse();

        return {
            baseBudget,
            realizedPnl,
            totalCapital,
            returnPct,
            allocatedMargin,
            availableCash,
            freePct,
            usedPct,
            maxRiskAmount,
            maxRiskPct,
            exposureRows,
            ledger
        };
    }, [
        monthlyBudget,
        safeTrades,
        transfers,
        maxRiskPerTrade,
        maxRiskType,
        baseCurrency.code
    ]);

    // Donut SVG geometry (normalized to sum of sector percentages)
    // viewBox 200x200, r=82, strokeWidth=15 -> innerRadius ~74% (wide 154-166px hole, zero text overlap)
    const donutGeometry = useMemo(() => {
        const radius = 82;
        const circumference = 2 * Math.PI * radius;
        const totalPct = sectors.reduce((s, sec) => s + sec.pct, 0) || 100;
        let accumulated = 0;

        return sectors.map((sec) => {
            const normalizedPct = (sec.pct / totalPct) * 100;
            const segLen = (normalizedPct / 100) * circumference;
            const gap = 3.5;
            const dashLength = Math.max(2, segLen - gap);
            const dashOffset = -accumulated;
            accumulated += segLen;
            const amount = (walletData.baseBudget * normalizedPct) / 100;
            return {
                ...sec,
                normalizedPct: Math.round(normalizedPct),
                amount,
                dashArray: `${dashLength.toFixed(2)} ${circumference.toFixed(2)}`,
                dashOffset: dashOffset.toFixed(2)
            };
        });
    }, [sectors, walletData.baseBudget]);

    const activeSectorId = hoveredSectorId ?? selectedSectorId;
    const activeDonutSector = useMemo(
        () => donutGeometry.find((s) => s.id === activeSectorId) ?? null,
        [donutGeometry, activeSectorId]
    );

    // Pagination for Movimenti & Cash Flow
    const totalPages = Math.max(1, Math.ceil(walletData.ledger.length / PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedLedger = useMemo(() => {
        const start = (safePage - 1) * PAGE_SIZE;
        return walletData.ledger.slice(start, start + PAGE_SIZE);
    }, [walletData.ledger, safePage]);

    // Handle Deposit / Withdrawal submit
    const handleConfirmTransfer = (e: React.FormEvent) => {
        e.preventDefault();
        const parsed = parseFloat(transferAmountInput.replace(',', '.'));
        if (!Number.isFinite(parsed) || parsed <= 0) {
            showToast('Inserisci un importo valido maggiore di zero');
            return;
        }

        if (transferType === 'PRELIEVO' && parsed > walletData.totalCapital) {
            showToast('Importo superiore al capitale disponibile');
            return;
        }

        const nextBudget =
            transferType === 'DEPOSITO'
                ? walletData.baseBudget + parsed
                : Math.max(500, walletData.baseBudget - parsed);

        setMonthlyBudget(Number(nextBudget.toFixed(2)));
        const newTransfer: CashflowTransfer = {
            id: `cf-${Date.now()}`,
            type: transferType,
            amount: parsed,
            description:
                transferDescInput.trim() ||
                (transferType === 'DEPOSITO' ? 'Deposito Capitale Operativo' : 'Prelievo Liquidità'),
            createdAt: new Date().toISOString(),
            status: 'Completato'
        };
        setTransfers((prev) => [newTransfer, ...prev]);
        setCurrentPage(1);
        setIsTransferModalOpen(false);
        setTransferDescInput('');
        showToast(
            `${transferType === 'DEPOSITO' ? 'Deposito' : 'Prelievo'} di ${formatMoney(parsed, false)} registrato`
        );
    };

    // Handle Rebalance modal open & save
    const handleOpenRebalance = () => {
        setDraftSectors(sectors);
        setDraftBudgetInput(String(walletData.baseBudget));
        setIsRebalanceModalOpen(true);
    };

    const draftSectorSum = draftSectors.reduce((s, sec) => s + sec.pct, 0);

    const handleSaveRebalance = (e: React.FormEvent) => {
        e.preventDefault();
        const parsedBudget = parseFloat(draftBudgetInput.replace(',', '.'));
        if (Number.isFinite(parsedBudget) && parsedBudget >= 500) {
            setMonthlyBudget(Number(parsedBudget.toFixed(2)));
        }

        const total = draftSectors.reduce((s, sec) => s + Math.max(0, sec.pct), 0) || 100;
        const normalized = draftSectors.map((sec) => ({
            ...sec,
            pct: Math.round((Math.max(0, sec.pct) / total) * 100)
        }));
        // Adjust rounding delta on first item so sum is exactly 100
        const roundedSum = normalized.reduce((s, sec) => s + sec.pct, 0);
        if (roundedSum !== 100 && normalized.length > 0) {
            normalized[0].pct = Math.max(0, normalized[0].pct + (100 - roundedSum));
        }

        setSectors(normalized);
        setIsRebalanceModalOpen(false);
        showToast('Allocazione capitale ribilanciata con successo');
    };

    const isPositivePerformance = walletData.realizedPnl >= 0;

    return (
        <div className="w-full max-w-[1440px] mx-auto flex flex-col gap-5 px-4 sm:px-6 py-4 sm:py-6 pb-28 md:pb-12 text-white select-none">
            {/* ======================================================================== */}
            {/* 1. COMPACT PAGE HEADER                                                   */}
            {/* ======================================================================== */}
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                <div className="min-w-0">
                    <span className="text-[10px] font-mono text-slate-400 tracking-[0.14em] uppercase font-semibold block">
                        CAPITAL &amp; TREASURY
                    </span>
                    <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight uppercase mt-0.5 truncate">
                        WALLET &amp; ALLOCATION
                    </h1>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
                    <button
                        type="button"
                        onClick={handleOpenRebalance}
                        className="h-[38px] px-4 rounded-xl bg-[#0B101B]/95 hover:bg-white/[0.08] border border-slate-400/20 text-xs font-semibold text-slate-200 hover:text-white inline-flex items-center gap-2 transition cursor-pointer active:scale-[0.98]"
                    >
                        <RefreshCw className="w-3.5 h-3.5 text-slate-300" />
                        <span>Ribilancia</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            setTransferType('DEPOSITO');
                            setTransferAmountInput('1000');
                            setIsTransferModalOpen(true);
                        }}
                        className="h-[38px] px-4 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#05110C] font-bold text-xs inline-flex items-center gap-1.5 transition cursor-pointer active:scale-[0.98] shadow-[0_0_20px_rgba(16,185,129,0.28)]"
                    >
                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Deposito / Prelievo</span>
                    </button>
                </div>
            </header>

            {/* Feedback Toast */}
            {toastMessage && (
                <div className="w-full px-3.5 py-2.5 rounded-xl bg-[#10B981]/12 border border-[#10B981]/35 text-[#10B981] font-mono text-xs flex items-center gap-2 animate-in fade-in slide-in-from-top-1">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{toastMessage}</span>
                </div>
            )}

            {/* ======================================================================== */}
            {/* 2. 4-CARD SLIM KPI GRID                                                  */}
            {/* ======================================================================== */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* KPI 1: CAPITALE TOTALE */}
                <div className="relative overflow-hidden rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between min-h-[118px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                    <div
                        className={`pointer-events-none absolute inset-x-0 top-0 h-14 ${
                            isPositivePerformance
                                ? 'bg-[radial-gradient(ellipse_at_top_center,rgba(16,185,129,0.14),transparent_70%)]'
                                : 'bg-[radial-gradient(ellipse_at_top_center,rgba(239,68,68,0.14),transparent_70%)]'
                        }`}
                    />
                    <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400 font-semibold">
                        CAPITALE TOTALE
                    </span>

                    <div
                        className={`relative z-10 text-2xl sm:text-[28px] font-black tracking-tight tabular-nums my-1 ${
                            isPositivePerformance ? 'text-[#10B981]' : 'text-[#EF4444]'
                        }`}
                    >
                        <AnimatedNumber
                            value={convertFromLedger(walletData.totalCapital)}
                            format="currency"
                            currencySymbol={baseCurrency.symbol}
                        />
                    </div>

                    <div
                        className={`relative z-10 text-xs font-mono font-semibold tabular-nums ${
                            isPositivePerformance ? 'text-[#10B981]/90' : 'text-[#EF4444]/90'
                        }`}
                    >
                        {formatMoney(walletData.realizedPnl, true)} (
                        {formatItalianPercent(walletData.returnPct, 2, true)})
                    </div>
                </div>

                {/* KPI 2: LIQUIDITÀ DISPONIBILE */}
                <div className="relative overflow-hidden rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between min-h-[118px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-[radial-gradient(ellipse_at_top_center,rgba(148,163,184,0.1),transparent_70%)]" />
                    <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400 font-semibold">
                        LIQUIDITÀ DISPONIBILE
                    </span>

                    <div className="relative z-10 text-2xl sm:text-[28px] font-black text-white tracking-tight tabular-nums my-1">
                        <AnimatedNumber
                            value={convertFromLedger(walletData.availableCash)}
                            format="currency"
                            currencySymbol={baseCurrency.symbol}
                        />
                    </div>

                    <div className="relative z-10 text-xs font-mono text-slate-400 tabular-nums">
                        {formatItalianPercent(walletData.freePct, 1, false)} libero
                    </div>
                </div>

                {/* KPI 3: MARGINE ALLOCATO */}
                <div className="relative overflow-hidden rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between min-h-[118px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-[radial-gradient(ellipse_at_top_center,rgba(245,158,11,0.14),transparent_70%)]" />
                    <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400 font-semibold">
                        MARGINE ALLOCATO
                    </span>

                    <div className="relative z-10 text-2xl sm:text-[28px] font-black text-[#F59E0B] tracking-tight tabular-nums my-1">
                        <AnimatedNumber
                            value={convertFromLedger(walletData.allocatedMargin)}
                            format="currency"
                            currencySymbol={baseCurrency.symbol}
                        />
                    </div>

                    <div className="relative z-10 text-xs font-mono text-[#F59E0B]/85 tabular-nums">
                        {formatItalianPercent(walletData.usedPct, 1, false)} utilizzato
                    </div>
                </div>

                {/* KPI 4: RISCHIO MAX / TRADE */}
                <div className="relative overflow-hidden rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between min-h-[118px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-[radial-gradient(ellipse_at_top_center,rgba(148,163,184,0.1),transparent_70%)]" />
                    <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400 font-semibold">
                        RISCHIO MAX / TRADE
                    </span>

                    <div className="relative z-10 text-2xl sm:text-[28px] font-black text-white tracking-tight tabular-nums my-1">
                        <AnimatedNumber
                            value={convertFromLedger(walletData.maxRiskAmount)}
                            format="currency"
                            currencySymbol={baseCurrency.symbol}
                        />
                    </div>

                    <div className="relative z-10 text-xs font-mono text-slate-400 tabular-nums">
                        {formatItalianPercent(walletData.maxRiskPct, 2, false)} •{' '}
                        {maxRiskType === 'FIXED' ? 'Tetto Fisso' : 'Rischio %'}
                    </div>
                </div>
            </section>

            {/* ======================================================================== */}
            {/* 3. MIDDLE 2-COLUMN GRID (ALLOCAZIONE CAPITALE + ESPOSIZIONE ATTIVA)      */}
            {/* ======================================================================== */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                {/* LEFT: ALLOCAZIONE CAPITALE (DONUT + LEGEND) */}
                <div className="rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                    <div>
                        <h2 className="text-xs font-mono font-bold uppercase tracking-[0.1em] text-white">
                            ALLOCAZIONE CAPITALE
                        </h2>
                        <p className="text-xs text-slate-400 mt-0.5">
                            Budget allocato per settore macro
                        </p>
                    </div>

                    <div className="flex flex-col sm:flex-row items-center justify-between gap-6 my-auto">
                        {/* Interactive SVG Donut Chart (wide inner hole, perfectly centered label) */}
                        <div className="relative w-52 h-52 sm:w-56 sm:h-56 shrink-0 flex items-center justify-center">
                            <svg
                                viewBox="0 0 200 200"
                                className="w-full h-full -rotate-90 block"
                            >
                                <circle
                                    cx="100"
                                    cy="100"
                                    r="82"
                                    fill="transparent"
                                    stroke="rgba(255,255,255,0.06)"
                                    strokeWidth="15"
                                />
                                {donutGeometry.map((seg) => {
                                    const isFocused = activeSectorId === seg.id;
                                    const isDimmed =
                                        activeSectorId !== null && activeSectorId !== seg.id;
                                    return (
                                        <circle
                                            key={seg.id}
                                            cx="100"
                                            cy="100"
                                            r="82"
                                            fill="transparent"
                                            stroke={seg.color}
                                            strokeWidth={isFocused ? 17 : 15}
                                            strokeDasharray={seg.dashArray}
                                            strokeDashoffset={seg.dashOffset}
                                            opacity={isDimmed ? 0.32 : 1}
                                            className="transition-[stroke-width,opacity] duration-200 cursor-pointer"
                                            onMouseEnter={() => setHoveredSectorId(seg.id)}
                                            onMouseLeave={() => setHoveredSectorId(null)}
                                            onClick={() =>
                                                setSelectedSectorId((prev) =>
                                                    prev === seg.id ? null : seg.id
                                                )
                                            }
                                        />
                                    );
                                })}
                            </svg>

                            {/* Donut Center Label (single clean block, always inside the dark hole) */}
                            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-5">
                                <span className="text-base sm:text-lg font-bold text-white font-mono tabular-nums leading-tight whitespace-nowrap">
                                    {activeDonutSector
                                        ? formatMoney(activeDonutSector.amount, false)
                                        : formatMoney(walletData.baseBudget, false)}
                                </span>
                                <span className="text-[11px] text-slate-400 mt-0.5 max-w-[125px] inline-flex items-center justify-center gap-1.5">
                                    {activeDonutSector ? (
                                        <>
                                            <span
                                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                                style={{ backgroundColor: activeDonutSector.color }}
                                            />
                                            <span className="truncate">
                                                {activeDonutSector.label} ({activeDonutSector.normalizedPct}%)
                                            </span>
                                        </>
                                    ) : (
                                        <span className="truncate">Budget Mensile</span>
                                    )}
                                </span>
                            </div>
                        </div>

                        {/* Ordered Sector Legend */}
                        <div className="flex-1 w-full space-y-2.5">
                            {donutGeometry.map((seg) => {
                                const isFocused = activeSectorId === seg.id;
                                return (
                                    <div
                                        key={seg.id}
                                        onMouseEnter={() => setHoveredSectorId(seg.id)}
                                        onMouseLeave={() => setHoveredSectorId(null)}
                                        onClick={() =>
                                            setSelectedSectorId((prev) =>
                                                prev === seg.id ? null : seg.id
                                            )
                                        }
                                        className={`flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                                            isFocused
                                                ? 'bg-white/[0.06] ring-1 ring-white/10'
                                                : 'hover:bg-white/[0.03]'
                                        }`}
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <span
                                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                                style={{ backgroundColor: seg.color }}
                                            />
                                            <span className="text-xs sm:text-[13px] text-slate-200 truncate">
                                                {seg.label}
                                            </span>
                                        </div>

                                        <div className="flex items-center gap-4 font-mono text-xs sm:text-[13px] tabular-nums shrink-0">
                                            <span className="text-slate-300 w-9 text-right">
                                                {seg.normalizedPct}%
                                            </span>
                                            <span className="text-white font-bold w-24 text-right">
                                                {formatMoney(seg.amount, false)}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>

                {/* RIGHT: ESPOSIZIONE ATTIVA (HORIZONTAL BARS) */}
                <div className="rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                    <div>
                        <h2 className="text-xs font-mono font-bold uppercase tracking-[0.1em] text-white">
                            ESPOSIZIONE ATTIVA
                        </h2>
                        <p className="text-xs text-slate-400 mt-0.5">
                            Ripartizione corrente del patrimonio
                        </p>
                    </div>

                    <div className="flex-1 flex flex-col justify-center gap-5">
                        {walletData.exposureRows.map((row) => (
                            <div key={row.id} className="space-y-2">
                                <div className="flex items-center justify-between gap-2 text-xs sm:text-[13px]">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="font-semibold text-slate-100 truncate">
                                            {row.label}
                                        </span>
                                        <span className="text-slate-500">•</span>
                                        <span className="font-mono font-bold text-white tabular-nums shrink-0">
                                            {formatMoney(row.amount, false)}
                                        </span>
                                    </div>
                                    <span
                                        className="font-mono font-bold tabular-nums shrink-0"
                                        style={{ color: row.color }}
                                    >
                                        {row.pct}%
                                    </span>
                                </div>

                                <div className="h-2.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
                                    <div
                                        className="h-full rounded-full transition-all duration-500"
                                        style={{
                                            width: `${Math.max(4, Math.min(100, row.pct))}%`,
                                            backgroundColor: row.color,
                                            boxShadow: `0 0 12px ${row.color}55`
                                        }}
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ======================================================================== */}
            {/* 4. FULL-WIDTH MOVIMENTI & CASH FLOW LEDGER TABLE                         */}
            {/* ======================================================================== */}
            <section className="w-full rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 overflow-hidden shadow-[0_14px_42px_rgba(0,0,0,0.48)]">
                <div className="px-5 py-4 border-b border-white/[0.08]">
                    <h2 className="text-xs font-mono font-bold uppercase tracking-[0.1em] text-white">
                        MOVIMENTI &amp; CASH FLOW
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                        Storico depositi, prelievi e regolamenti trade
                    </p>
                </div>

                <div className="w-full overflow-x-auto">
                    <table className="w-full min-w-[760px] border-collapse text-left">
                        <thead>
                            <tr className="border-b border-white/[0.08] bg-white/[0.02] text-[10px] font-mono uppercase tracking-[0.11em] text-slate-400 font-semibold">
                                <th className="py-3 pl-5 pr-3">DATA</th>
                                <th className="py-3 px-3">TIPO</th>
                                <th className="py-3 px-3">DESCRIZIONE</th>
                                <th className="py-3 px-3">STATO</th>
                                <th className="py-3 px-3 text-right">IMPORTO</th>
                                <th className="py-3 pl-3 pr-5 text-right">SALDO</th>
                            </tr>
                        </thead>

                        <tbody className="divide-y divide-white/[0.07]">
                            {paginatedLedger.map((mov) => {
                                const isPos = mov.amount >= 0;
                                const badgeClass =
                                    mov.type === 'DEPOSITO'
                                        ? 'bg-sky-500/15 border-sky-400/35 text-sky-300'
                                        : mov.type === 'PRELIEVO'
                                        ? 'bg-[#F59E0B]/15 border-[#F59E0B]/35 text-[#FACC15]'
                                        : isPos
                                        ? 'bg-[#10B981]/15 border-[#10B981]/35 text-[#10B981]'
                                        : 'bg-[#EF4444]/15 border-[#EF4444]/35 text-[#EF4444]';

                                return (
                                    <tr
                                        key={mov.id}
                                        className="hover:bg-white/[0.025] transition-colors"
                                    >
                                        <td className="py-3.5 pl-5 pr-3 font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                                            {formatMovementDate(mov.createdAt)}
                                        </td>

                                        <td className="py-3.5 px-3 whitespace-nowrap">
                                            <span
                                                className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[10px] font-mono font-bold uppercase tracking-wider ${badgeClass}`}
                                            >
                                                {mov.type}
                                            </span>
                                        </td>

                                        <td className="py-3.5 px-3 text-[13px] text-slate-200">
                                            {mov.description}
                                        </td>

                                        <td className="py-3.5 px-3 text-xs text-slate-400 whitespace-nowrap">
                                            {mov.status}
                                        </td>

                                        <td
                                            className={`py-3.5 px-3 text-right font-mono text-[13px] font-bold tabular-nums whitespace-nowrap ${
                                                isPos ? 'text-[#10B981]' : 'text-[#EF4444]'
                                            }`}
                                        >
                                            {formatMoney(mov.amount, true)}
                                        </td>

                                        <td className="py-3.5 pl-3 pr-5 text-right font-mono text-[13px] font-bold text-white tabular-nums whitespace-nowrap">
                                            {formatMoney(mov.runningBalance, false)}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                {/* Footer */}
                <div className="px-5 py-3 border-t border-white/[0.07] bg-white/[0.015] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 font-mono">
                    <span>
                        Mostrando {paginatedLedger.length} di {walletData.ledger.length} movimenti •
                        Pagina {safePage} di {totalPages}
                    </span>

                    {totalPages > 1 && (
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                disabled={safePage <= 1}
                                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-40 disabled:cursor-not-allowed border border-white/10 text-slate-200 inline-flex items-center gap-1 transition cursor-pointer"
                            >
                                <ChevronLeft className="w-3.5 h-3.5" />
                                <span>Prec.</span>
                            </button>
                            <button
                                type="button"
                                disabled={safePage >= totalPages}
                                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-40 disabled:cursor-not-allowed border border-white/10 text-slate-200 inline-flex items-center gap-1 transition cursor-pointer"
                            >
                                <span>Succ.</span>
                                <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    )}
                </div>
            </section>

            {/* ======================================================================== */}
            {/* MODAL 1: DEPOSITO / PRELIEVO                                             */}
            {/* ======================================================================== */}
            {isTransferModalOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150"
                        onClick={() => setIsTransferModalOpen(false)}
                    >
                        <div
                            className="w-full max-w-md rounded-2xl bg-[#070B13] border border-slate-400/20 shadow-2xl overflow-hidden text-white"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
                                <div>
                                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block">
                                        CAPITAL TREASURY
                                    </span>
                                    <h3 className="text-sm font-black uppercase tracking-wide text-white">
                                        Deposito / Prelievo
                                    </h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsTransferModalOpen(false)}
                                    className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/10 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <form onSubmit={handleConfirmTransfer} className="p-5 space-y-4">
                                {/* Mode Switch */}
                                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0D1320] border border-slate-400/15">
                                    <button
                                        type="button"
                                        onClick={() => setTransferType('DEPOSITO')}
                                        className={`h-9 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                                            transferType === 'DEPOSITO'
                                                ? 'bg-[#10B981] text-[#05110C]'
                                                : 'text-slate-300 hover:text-white'
                                        }`}
                                    >
                                        <ArrowDownLeft className="w-3.5 h-3.5" />
                                        <span>Deposito</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setTransferType('PRELIEVO')}
                                        className={`h-9 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                                            transferType === 'PRELIEVO'
                                                ? 'bg-[#F59E0B] text-[#05110C]'
                                                : 'text-slate-300 hover:text-white'
                                        }`}
                                    >
                                        <ArrowUpRight className="w-3.5 h-3.5" />
                                        <span>Prelievo</span>
                                    </button>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="text-[11px] font-mono uppercase text-slate-400 font-semibold block">
                                        Importo ({baseCurrency.code} {baseCurrency.symbol})
                                    </label>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={transferAmountInput}
                                        onChange={(e) => setTransferAmountInput(e.target.value)}
                                        placeholder="1000"
                                        className="w-full h-11 px-3.5 rounded-xl bg-[#0D1320] border border-slate-400/20 text-white font-mono text-sm font-bold tabular-nums focus:border-[#10B981] focus:outline-none"
                                        required
                                    />
                                    <div className="flex flex-wrap gap-1.5 pt-1">
                                        {[500, 1000, 2500, 5000].map((preset) => (
                                            <button
                                                key={preset}
                                                type="button"
                                                onClick={() =>
                                                    setTransferAmountInput(String(preset))
                                                }
                                                className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-[11px] font-mono text-slate-300 hover:text-white cursor-pointer tabular-nums"
                                            >
                                                {preset.toLocaleString('it-IT')}{' '}
                                                {baseCurrency.symbol}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="text-[11px] font-mono uppercase text-slate-400 font-semibold block">
                                        Causale / Descrizione (opzionale)
                                    </label>
                                    <input
                                        type="text"
                                        value={transferDescInput}
                                        onChange={(e) => setTransferDescInput(e.target.value)}
                                        placeholder={
                                            transferType === 'DEPOSITO'
                                                ? 'Es. Ricarica Capitale Mensile'
                                                : 'Es. Prelievo Profitti'
                                        }
                                        className="w-full h-11 px-3.5 rounded-xl bg-[#0D1320] border border-slate-400/20 text-white text-xs focus:border-[#10B981] focus:outline-none"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-2.5 pt-1">
                                    <button
                                        type="button"
                                        onClick={() => setIsTransferModalOpen(false)}
                                        className="h-10 rounded-xl bg-white/[0.05] hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-300 cursor-pointer"
                                    >
                                        Annulla
                                    </button>
                                    <button
                                        type="submit"
                                        className={`h-10 rounded-xl font-bold text-xs cursor-pointer transition ${
                                            transferType === 'DEPOSITO'
                                                ? 'bg-[#10B981] hover:bg-[#059669] text-[#05110C]'
                                                : 'bg-[#F59E0B] hover:bg-[#D97706] text-[#05110C]'
                                        }`}
                                    >
                                        Conferma {transferType === 'DEPOSITO' ? 'Deposito' : 'Prelievo'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>,
                    document.body
                )}

            {/* ======================================================================== */}
            {/* MODAL 2: RIBILANCIA ALLOCAZIONE CAPITALE                                 */}
            {/* ======================================================================== */}
            {isRebalanceModalOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150"
                        onClick={() => setIsRebalanceModalOpen(false)}
                    >
                        <div
                            className="w-full max-w-lg rounded-2xl bg-[#070B13] border border-slate-400/20 shadow-2xl overflow-hidden text-white"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
                                <div>
                                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block">
                                        PORTFOLIO GOVERNANCE
                                    </span>
                                    <h3 className="text-sm font-black uppercase tracking-wide text-white">
                                        Ribilancia Allocazione Capitale
                                    </h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsRebalanceModalOpen(false)}
                                    className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/10 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <form onSubmit={handleSaveRebalance} className="p-5 space-y-4">
                                <div className="space-y-1.5">
                                    <label className="text-[11px] font-mono uppercase text-slate-400 font-semibold block">
                                        Budget Mensile Target ({baseCurrency.symbol})
                                    </label>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={draftBudgetInput}
                                        onChange={(e) => setDraftBudgetInput(e.target.value)}
                                        className="w-full h-11 px-3.5 rounded-xl bg-[#0D1320] border border-slate-400/20 text-white font-mono text-sm font-bold tabular-nums focus:border-[#10B981] focus:outline-none"
                                    />
                                </div>

                                <div className="space-y-3">
                                    <div className="flex items-center justify-between text-[11px] font-mono">
                                        <span className="text-slate-400 uppercase">
                                            Pesi Settori Macro
                                        </span>
                                        <span
                                            className={`font-bold tabular-nums ${
                                                draftSectorSum === 100
                                                    ? 'text-[#10B981]'
                                                    : 'text-[#F59E0B]'
                                            }`}
                                        >
                                            Totale: {draftSectorSum}% (auto-normalizzato a 100%)
                                        </span>
                                    </div>

                                    {draftSectors.map((sec, idx) => (
                                        <div key={sec.id} className="space-y-1">
                                            <div className="flex items-center justify-between text-xs font-mono">
                                                <span className="flex items-center gap-2 text-slate-200">
                                                    <span
                                                        className="w-2.5 h-2.5 rounded-full"
                                                        style={{ backgroundColor: sec.color }}
                                                    />
                                                    {sec.label}
                                                </span>
                                                <span className="text-white font-bold tabular-nums">
                                                    {sec.pct}%
                                                </span>
                                            </div>
                                            <input
                                                type="range"
                                                min={0}
                                                max={60}
                                                step={1}
                                                value={sec.pct}
                                                onChange={(e) => {
                                                    const val = Number(e.target.value);
                                                    setDraftSectors((prev) =>
                                                        prev.map((item, i) =>
                                                            i === idx ? { ...item, pct: val } : item
                                                        )
                                                    );
                                                }}
                                                className="w-full accent-[#10B981] cursor-pointer"
                                            />
                                        </div>
                                    ))}
                                </div>

                                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                                    <button
                                        type="button"
                                        onClick={() => setDraftSectors(DEFAULT_SECTOR_ALLOCATION)}
                                        className="text-xs font-mono text-slate-400 hover:text-white underline cursor-pointer"
                                    >
                                        Ripristina default
                                    </button>

                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setIsRebalanceModalOpen(false)}
                                            className="h-10 px-4 rounded-xl bg-white/[0.05] hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-300 cursor-pointer"
                                        >
                                            Annulla
                                        </button>
                                        <button
                                            type="submit"
                                            className="h-10 px-5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#05110C] font-bold text-xs cursor-pointer transition"
                                        >
                                            Applica Ribilanciamento
                                        </button>
                                    </div>
                                </div>
                            </form>
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
};

export default TabWallet;
