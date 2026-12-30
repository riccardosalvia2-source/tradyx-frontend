// ============================================================================
// TRADYX TAB 5: WALLET (src/components/tabs/TabWallet.tsx)
// Capital, liquidity, margin and risk; budget by sector; where the money is;
// deposits, withdrawals and closed trades with the running balance.
// ============================================================================

import React, { useState, useMemo, useEffect } from 'react';
import { UserAccount } from '../../types/auth';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import {
    ArrowDownToLine,
    ArrowDownUp,
    ArrowUpFromLine,
    Banknote,
    BarChart3,
    Bitcoin,
    Building2,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Clock,
    Coins,
    Euro,
    Fuel,
    Lock,
    LucideIcon,
    RefreshCw,
    Shield,
    TriangleAlert
} from 'lucide-react';
import {
    AssetIcon,
    Card,
    CARD_BUTTON,
    CardTitle,
    Dialog,
    FIELD,
    FIELD_LABEL,
    fitText,
    formatPct,
    HeroCard,
    HeroChip,
    Note,
    Page,
    PageHeader,
    pillClass,
    PRIMARY_BUTTON,
    SECONDARY_BUTTON,
    Segmented,
    signTone,
    SplitBar,
    StatTile,
    Swatch,
    TEXT_LINK,
    Tone,
    ToneCircle
} from '../ui/kit';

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
    /** Set on trades only: picks the asset circle */
    asset?: string;
    status: string;
    amount: number;
    runningBalance: number;
}

const DEFAULT_SECTOR_ALLOCATION: SectorSlice[] = [
    { id: 'tech', label: 'Tech', pct: 31, color: 'rgb(var(--cat-1))' },
    { id: 'finanza', label: 'Finanza', pct: 19, color: 'rgb(var(--cat-2))' },
    { id: 'sanita', label: 'Sanità', pct: 13, color: 'rgb(var(--cat-3))' },
    { id: 'manifatturiero', label: 'Manifatturiero', pct: 12, color: 'rgb(var(--cat-4))' },
    { id: 'energia', label: 'Energia', pct: 10, color: 'rgb(var(--cat-5))' },
    { id: 'altro', label: 'Altro', pct: 15, color: 'rgb(var(--cat-6))' }
];

const SECTORS_STORAGE_KEY = 'tradyx_wallet_sectors_v1';
const TRANSFERS_STORAGE_KEY = 'tradyx_wallet_transfers_v1';
const PAGE_SIZE = 8;

const CRYPTO_TOKENS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'LINK', 'ADA', 'DOGE', 'AVAX', 'DOT', 'USDT', 'USDC'];
const COMMODITY_TOKENS = ['GOLD', 'XAU', 'SILVER', 'XAG', 'WTI', 'OIL', 'BRENT', 'GC=F', 'CL=F'];
const INDEX_TOKENS = ['SPX', 'S&P', 'US500', 'NDX', 'NASDAQ', 'US100', 'DJI', 'US30', 'DAX', 'FTSEMIB', 'FTSE', 'UKX', 'CAC', 'N225', 'NIKKEI', 'HSI', '^'];

interface ExposureBucket {
    key: string;
    label: string;
    color: string;
    tone: Tone;
    icon: LucideIcon;
}

function detectExposureBucket(symbol: string): ExposureBucket {
    const upper = (symbol || '').trim().toUpperCase();
    if (CRYPTO_TOKENS.some((t) => upper.includes(t))) {
        return { key: 'crypto', label: 'Crypto', color: 'rgb(var(--amber))', tone: 'amber', icon: Bitcoin };
    }
    if (COMMODITY_TOKENS.some((t) => upper.includes(t))) {
        return { key: 'commodities', label: 'Materie prime', color: 'rgb(var(--rose))', tone: 'rose', icon: Fuel };
    }
    if (INDEX_TOKENS.some((t) => upper.includes(t))) {
        return { key: 'indices', label: 'Indici', color: 'rgb(var(--violet))', tone: 'violet', icon: BarChart3 };
    }
    if (/^(EUR|GBP|USD|JPY|CHF|AUD|CAD|NZD)\/(EUR|GBP|USD|JPY|CHF|AUD|CAD|NZD)$/.test(upper)) {
        return { key: 'forex', label: 'Forex', color: 'rgb(var(--cat-6))', tone: 'violet', icon: Coins };
    }
    return { key: 'equities', label: 'Azioni', color: 'rgb(var(--blue))', tone: 'blue', icon: Building2 };
}

function shortTickerTag(symbol: string): string {
    return (symbol || '')
        .trim()
        .toUpperCase()
        .replace('/USD', '')
        .replace('USDT', '');
}

/** One slice of the budget ring, between two fractions of the circle */
function ringSlice(from: number, to: number, isFocused: boolean): string {
    const center = 120;
    const outer = isFocused ? 118 : 114;
    const inner = 82;
    const gap = 1.8;
    const at = (radius: number, fraction: number, shift: number) => {
        const angle = fraction * 2 * Math.PI - Math.PI / 2 + shift / radius;
        return `${(center + radius * Math.cos(angle)).toFixed(2)} ${(center + radius * Math.sin(angle)).toFixed(2)}`;
    };
    // A lone sector would start and end on the same point: stop just short of it
    const end = Math.min(to, from + 0.9999);
    const large = end - from > 0.5 ? 1 : 0;
    return `M${at(outer, from, gap)}A${outer} ${outer} 0 ${large} 1 ${at(outer, end, -gap)}L${at(inner, end, -gap)}A${inner} ${inner} 0 ${large} 0 ${at(inner, from, gap)}Z`;
}

const CURRENCY_NAMES: Record<string, string> = {
    EUR: 'euro',
    USD: 'dollari',
    GBP: 'sterline',
    CHF: 'franchi',
    JPY: 'yen'
};

function formatMovementDate(iso: string): string {
    try {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '—';
        const dateStr = d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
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
            // Colours always come from the theme, never from an older saved copy
            return parsed.map((sector: SectorSlice, i: number) => ({
                ...sector,
                color: (
                    DEFAULT_SECTOR_ALLOCATION.find((d) => d.id === sector.id) ||
                    DEFAULT_SECTOR_ALLOCATION[i]
                ).color
            }));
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
    const [transferError, setTransferError] = useState<string | null>(null);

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
            ExposureBucket & { weight: number; tickers: Set<string> }
        >();

        for (const t of exposureSource) {
            const bucket = detectExposureBucket(t.asset_pair);
            const cur = bucketMap.get(bucket.key) || {
                ...bucket,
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
            detail?: string;
            amount: number;
            pct: number;
            color: string;
            tone: Tone;
            icon: LucideIcon;
        };

        const exposureRows: ExposureRow[] = [
            {
                id: 'liquidity',
                label: `Liquidità in ${CURRENCY_NAMES[baseCurrency.code] ?? baseCurrency.code}`,
                amount: availableCash,
                pct: totalCapital > 0 ? Math.round((availableCash / totalCapital) * 100) : 100,
                color: 'rgb(var(--teal))',
                tone: 'teal',
                icon: baseCurrency.code === 'EUR' ? Euro : Banknote
            }
        ];

        const bucketEntries = Array.from(bucketMap.entries())
            .sort((a, b) => b[1].weight - a[1].weight)
            .slice(0, 4);

        const topWeightSum = bucketEntries.reduce((s, [, v]) => s + v.weight, 0) || 1;
        for (const [key, info] of bucketEntries) {
            const amount = allocatedMargin * (info.weight / topWeightSum);
            const pct = totalCapital > 0 ? Math.max(1, Math.round((amount / totalCapital) * 100)) : 0;
            exposureRows.push({
                id: key,
                label: info.label,
                detail: Array.from(info.tickers).slice(0, 3).join(', '),
                amount,
                pct,
                color: info.color,
                tone: info.tone,
                icon: info.icon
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
            asset?: string;
            status: string;
            amount: number;
        };

        const rawMovements: RawMovement[] = [];

        if (initialCapitalAmount > 0) {
            rawMovements.push({
                id: 'initial-capital-deposit',
                createdAt: initialDepositIso,
                type: 'DEPOSITO',
                description: 'Deposito iniziale',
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
                description: `${isOpen ? 'Posizione aperta' : 'Chiusura'} ${t.asset_pair}, ${
                    t.direction === 'SHORT' ? 'short' : 'long'
                }`,
                asset: t.asset_pair,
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

    // Budget ring, normalised to the sum of the sector weights
    const budgetSlices = useMemo(() => {
        const totalPct = sectors.reduce((s, sec) => s + sec.pct, 0) || 100;
        let accumulated = 0;
        return sectors.map((sec) => {
            const share = sec.pct / totalPct;
            const from = accumulated;
            accumulated += share;
            return {
                ...sec,
                from,
                to: accumulated,
                normalizedPct: Math.round(share * 100),
                amount: walletData.baseBudget * share
            };
        });
    }, [sectors, walletData.baseBudget]);

    const activeSectorId = hoveredSectorId ?? selectedSectorId;
    const activeSector = budgetSlices.find((s) => s.id === activeSectorId) ?? null;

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
            setTransferError('Scrivi un importo maggiore di zero.');
            return;
        }

        if (transferType === 'PRELIEVO' && parsed > walletData.totalCapital) {
            setTransferError('L’importo supera il capitale totale.');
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
                (transferType === 'DEPOSITO' ? 'Deposito' : 'Prelievo'),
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
        showToast('Allocazione del budget aggiornata');
    };

    const openTransfer = () => {
        setTransferType('DEPOSITO');
        setTransferAmountInput('1000');
        setTransferError(null);
        setIsTransferModalOpen(true);
    };

    const totalText = formatMoney(walletData.totalCapital, false);

    const statusLabel = (status: string) => (
        <span className="inline-flex items-center gap-1.5 text-sm">
            {status === 'Aperto' ? (
                <Clock className="w-4 h-4 text-muted" aria-hidden="true" />
            ) : (
                <CheckCircle2 className="w-4 h-4 text-positive" aria-hidden="true" />
            )}
            {status}
        </span>
    );

    const movementIcon = (mov: LedgerMovement) =>
        mov.asset ? (
            <AssetIcon symbol={mov.asset} />
        ) : (
            <ToneCircle tone={mov.type === 'DEPOSITO' ? 'blue' : 'violet'}>
                {mov.type === 'DEPOSITO' ? (
                    <ArrowDownToLine className="w-[18px] h-[18px]" />
                ) : (
                    <ArrowUpFromLine className="w-[18px] h-[18px]" />
                )}
            </ToneCircle>
        );

    /** The type, only where the user's own text does not already say it */
    const movementType = (mov: LedgerMovement) => {
        if (mov.asset) return null;
        const type = mov.type === 'DEPOSITO' ? 'Deposito' : 'Prelievo';
        return mov.description.toLowerCase().includes(type.toLowerCase()) ? null : type;
    };

    return (
        <Page>
            <PageHeader title="Wallet" subtitle="Capitale, allocazione e movimenti">
                <button type="button" onClick={handleOpenRebalance} className={SECONDARY_BUTTON}>
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                    Ribilancia
                </button>
                <button type="button" onClick={openTransfer} className={PRIMARY_BUTTON}>
                    <ArrowDownUp className="w-[18px] h-[18px]" aria-hidden="true" />
                    Deposito o prelievo
                </button>
            </PageHeader>

            {toastMessage && (
                <Note tone="positive" icon={CheckCircle2} role="status">
                    {toastMessage}
                </Note>
            )}

            {/* 1. Capital and figures */}
            <div className="grid grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr] gap-3 md:gap-5">
                <HeroCard
                    aria-label="Capitale totale"
                    className="col-span-2 lg:col-span-1 md:!px-[26px] md:!py-[22px]"
                >
                    <div className="[container-type:inline-size]">
                        <h2 className="text-sm hero-muted">Capitale totale</h2>
                        <div
                            className="mt-1 font-semibold tracking-[-0.04em] leading-[1.12] whitespace-nowrap"
                            style={fitText(totalText, 40)}
                        >
                            <AnimatedNumber
                                value={convertFromLedger(walletData.totalCapital)}
                                format="currency"
                            />
                        </div>
                        <p className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[14.5px] hero-muted tabular-nums">
                            <HeroChip>{formatPct(walletData.returnPct, 2)}</HeroChip>
                            {formatMoney(walletData.realizedPnl, true)}
                        </p>
                    </div>
                </HeroCard>
                <StatTile
                    label="Liquidità"
                    value={formatMoney(walletData.availableCash, false)}
                    note={`${formatPct(walletData.freePct, 0, false)} libero`}
                    icon={Banknote}
                    tone="teal"
                />
                <StatTile
                    label="Margine allocato"
                    value={formatMoney(walletData.allocatedMargin, false)}
                    note={`${formatPct(walletData.usedPct, 0, false)} utilizzato`}
                    icon={Lock}
                    tone="violet"
                />
                <div className="col-span-2 md:col-span-2 lg:col-span-1 grid">
                    <StatTile
                        label="Rischio massimo"
                        value={formatMoney(walletData.maxRiskAmount, false)}
                        note={`A trade, ${walletData.maxRiskPct.toLocaleString('it-IT', {
                            maximumFractionDigits: 2
                        })}% del capitale${maxRiskType === 'FIXED' ? ', tetto fisso' : ''}`}
                        icon={Shield}
                        tone="amber"
                    />
                </div>
            </div>

            {/* 2. Budget by sector, and where the money is */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 md:gap-5">
                <Card>
                    <CardTitle>Allocazione del budget</CardTitle>
                    <div className="mt-5 flex flex-col sm:flex-row items-center gap-6 xl:gap-10">
                        <div className="relative w-[220px] xl:w-60 shrink-0">
                            <svg viewBox="0 0 240 240" className="w-full block" aria-hidden="true">
                                {budgetSlices
                                    .filter((sec) => sec.to - sec.from > 0.002)
                                    .map((sec) => (
                                        <path
                                            key={sec.id}
                                            d={ringSlice(sec.from, sec.to, activeSectorId === sec.id)}
                                            fill={sec.color}
                                            opacity={activeSectorId && activeSectorId !== sec.id ? 0.4 : 1}
                                            className="transition-opacity cursor-pointer"
                                            onMouseEnter={() => setHoveredSectorId(sec.id)}
                                            onMouseLeave={() => setHoveredSectorId(null)}
                                            onClick={() =>
                                                setSelectedSectorId((prev) =>
                                                    prev === sec.id ? null : sec.id
                                                )
                                            }
                                        />
                                    ))}
                            </svg>
                            <div className="absolute inset-[17%] flex flex-col items-center justify-center text-center pointer-events-none">
                                <span className="w-full [container-type:inline-size]">
                                    <span
                                        className="block font-semibold tracking-[-0.03em] whitespace-nowrap tabular-nums"
                                        style={fitText(
                                            formatMoney(activeSector?.amount ?? walletData.baseBudget, false),
                                            23
                                        )}
                                    >
                                        {formatMoney(activeSector?.amount ?? walletData.baseBudget, false)}
                                    </span>
                                </span>
                                <span className="mt-0.5 text-sm text-muted">
                                    {activeSector ? activeSector.label : 'budget mensile'}
                                </span>
                            </div>
                        </div>

                        <ul className="w-full min-w-0 flex-1 divide-y divide-line">
                            {budgetSlices.map((sec) => (
                                <li key={sec.id}>
                                    <button
                                        type="button"
                                        aria-pressed={selectedSectorId === sec.id}
                                        onMouseEnter={() => setHoveredSectorId(sec.id)}
                                        onMouseLeave={() => setHoveredSectorId(null)}
                                        onClick={() =>
                                            setSelectedSectorId((prev) => (prev === sec.id ? null : sec.id))
                                        }
                                        className="w-full h-11 md:h-[42px] flex items-center gap-2.5 text-left text-[15px] cursor-pointer"
                                    >
                                        <Swatch color={sec.color} />
                                        <span
                                            className={`min-w-0 flex-1 truncate ${
                                                activeSectorId === sec.id ? 'font-semibold' : ''
                                            }`}
                                        >
                                            {sec.label}
                                        </span>
                                        <span className="text-sm text-muted tabular-nums">
                                            {sec.normalizedPct}%
                                        </span>
                                        <span className="min-w-[92px] text-right font-medium tabular-nums">
                                            {formatMoney(sec.amount, false)}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                </Card>

                <Card className="flex flex-col">
                    <CardTitle>Dove sono i tuoi soldi</CardTitle>
                    <SplitBar
                        className="!h-7 !rounded-[9px] mt-6 mb-3"
                        parts={walletData.exposureRows.map((row) => ({
                            label: row.label,
                            pct: row.pct,
                            color: row.color
                        }))}
                    />
                    <ul className="flex-1 flex flex-col divide-y divide-line">
                        {walletData.exposureRows.map((row) => {
                            const RowIcon = row.icon;
                            return (
                                <li key={row.id} className="flex-1 min-h-[64px] flex items-center gap-3.5">
                                    <ToneCircle tone={row.tone}>
                                        <RowIcon className="w-[18px] h-[18px]" />
                                    </ToneCircle>
                                    <div className="min-w-0 flex-1">
                                        <div className="text-[15px] font-medium truncate">{row.label}</div>
                                        {row.detail && (
                                            <div className="text-[13px] text-muted truncate">{row.detail}</div>
                                        )}
                                    </div>
                                    <span className="text-sm text-muted tabular-nums">{row.pct}%</span>
                                    <span className="min-w-[92px] md:min-w-[110px] text-right text-[15px] font-medium tabular-nums">
                                        {formatMoney(row.amount, false)}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </Card>
            </div>

            {/* 3. Movements */}
            <Card className="md:!pb-2">
                <CardTitle>Movimenti</CardTitle>

                <ul className="md:hidden mt-2 divide-y divide-line">
                    {paginatedLedger.map((mov) => (
                        <li key={mov.id} className="py-3.5 flex items-center gap-3">
                            {movementIcon(mov)}
                            <div className="min-w-0 flex-1">
                                <div className="text-[15px] font-medium leading-snug">{mov.description}</div>
                                <div className="text-[13px] text-muted">
                                    {formatMovementDate(mov.createdAt)}
                                    {mov.status === 'Aperto' && ', aperto'}
                                </div>
                            </div>
                            <div className="text-right tabular-nums whitespace-nowrap">
                                <div className={`text-[15px] font-medium ${signTone(mov.amount)}`}>
                                    {formatMoney(mov.amount, true)}
                                </div>
                                <div className="text-[13px] text-muted">
                                    <span className="sr-only">Saldo </span>
                                    {formatMoney(mov.runningBalance, false)}
                                </div>
                            </div>
                        </li>
                    ))}
                </ul>

                <table className="hidden md:table mt-2 w-full border-collapse text-left text-[15px]">
                    <thead>
                        <tr className="text-[13.5px] text-muted h-11">
                            <th className="font-normal pr-3">Descrizione</th>
                            <th className="font-normal px-3">Data</th>
                            <th className="font-normal px-3">Stato</th>
                            <th className="font-normal px-3 text-right">Importo</th>
                            <th className="font-normal pl-3 text-right">Saldo</th>
                        </tr>
                    </thead>
                    <tbody>
                        {paginatedLedger.map((mov) => (
                            <tr key={mov.id} className="h-[68px] border-t border-line">
                                <td className="pr-3">
                                    <div className="flex items-center gap-3.5">
                                        {movementIcon(mov)}
                                        <div>
                                            <div className="font-medium">{mov.description}</div>
                                            {movementType(mov) && (
                                                <div className="text-[13px] text-muted">{movementType(mov)}</div>
                                            )}
                                        </div>
                                    </div>
                                </td>
                                <td className="px-3 text-sm text-muted tabular-nums whitespace-nowrap">
                                    {formatMovementDate(mov.createdAt)}
                                </td>
                                <td className="px-3 whitespace-nowrap">{statusLabel(mov.status)}</td>
                                <td
                                    className={`px-3 text-right font-medium tabular-nums whitespace-nowrap ${signTone(mov.amount)}`}
                                >
                                    {formatMoney(mov.amount, true)}
                                </td>
                                <td className="pl-3 text-right tabular-nums whitespace-nowrap">
                                    {formatMoney(mov.runningBalance, false)}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>

                {totalPages > 1 && (
                    <div className="py-3 border-t border-line flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
                        <span>
                            Pagina {safePage} di {totalPages}, {walletData.ledger.length} movimenti
                        </span>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                disabled={safePage <= 1}
                                onClick={() => setCurrentPage(safePage - 1)}
                                className={CARD_BUTTON}
                            >
                                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                                Precedenti
                            </button>
                            <button
                                type="button"
                                disabled={safePage >= totalPages}
                                onClick={() => setCurrentPage(safePage + 1)}
                                className={CARD_BUTTON}
                            >
                                Successivi
                                <ChevronRight className="w-4 h-4" aria-hidden="true" />
                            </button>
                        </div>
                    </div>
                )}
            </Card>

            {isTransferModalOpen && (
                <Dialog
                    title="Deposito o prelievo"
                    width="max-w-md"
                    onClose={() => setIsTransferModalOpen(false)}
                >
                    <form onSubmit={handleConfirmTransfer} className="space-y-5" noValidate>
                        <Segmented<'DEPOSITO' | 'PRELIEVO'>
                            label="Tipo di movimento"
                            on="card"
                            stretch
                            options={[
                                { id: 'DEPOSITO', label: 'Deposito' },
                                { id: 'PRELIEVO', label: 'Prelievo' }
                            ]}
                            value={transferType}
                            onChange={(type) => {
                                setTransferType(type);
                                setTransferError(null);
                            }}
                        />

                        <div>
                            <label htmlFor="wallet-amount" className={FIELD_LABEL}>
                                Importo in {baseCurrency.code}
                            </label>
                            <input
                                id="wallet-amount"
                                type="text"
                                inputMode="decimal"
                                value={transferAmountInput}
                                onChange={(e) => {
                                    setTransferAmountInput(e.target.value);
                                    setTransferError(null);
                                }}
                                aria-invalid={Boolean(transferError)}
                                aria-describedby={transferError ? 'wallet-amount-error' : undefined}
                                placeholder="1000"
                                className={`${FIELD} tabular-nums`}
                            />
                            <div className="mt-2.5 flex flex-wrap gap-2">
                                {[500, 1000, 2500, 5000].map((preset) => (
                                    <button
                                        key={preset}
                                        type="button"
                                        onClick={() => {
                                            setTransferAmountInput(String(preset));
                                            setTransferError(null);
                                        }}
                                        className={pillClass(transferAmountInput === String(preset), true)}
                                    >
                                        {preset.toLocaleString('it-IT', { useGrouping: true })}{' '}
                                        {baseCurrency.symbol}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {transferError && (
                            <div id="wallet-amount-error">
                                <Note tone="negative" icon={TriangleAlert} role="alert">
                                    {transferError}
                                </Note>
                            </div>
                        )}

                        <div>
                            <label htmlFor="wallet-description" className={FIELD_LABEL}>
                                Descrizione, facoltativa
                            </label>
                            <input
                                id="wallet-description"
                                type="text"
                                value={transferDescInput}
                                onChange={(e) => setTransferDescInput(e.target.value)}
                                placeholder={
                                    transferType === 'DEPOSITO'
                                        ? 'Es. ricarica mensile'
                                        : 'Es. prelievo profitti'
                                }
                                className={FIELD}
                            />
                        </div>

                        <div className="flex justify-end gap-2.5">
                            <button
                                type="button"
                                onClick={() => setIsTransferModalOpen(false)}
                                className={`${CARD_BUTTON} md:!h-11`}
                            >
                                Annulla
                            </button>
                            <button type="submit" className={PRIMARY_BUTTON}>
                                Conferma {transferType === 'DEPOSITO' ? 'deposito' : 'prelievo'}
                            </button>
                        </div>
                    </form>
                </Dialog>
            )}

            {isRebalanceModalOpen && (
                <Dialog title="Ribilancia il budget" onClose={() => setIsRebalanceModalOpen(false)}>
                    <form onSubmit={handleSaveRebalance} className="space-y-5">
                        <div>
                            <label htmlFor="wallet-budget" className={FIELD_LABEL}>
                                Budget mensile in {baseCurrency.code}
                            </label>
                            <input
                                id="wallet-budget"
                                type="text"
                                inputMode="decimal"
                                value={draftBudgetInput}
                                onChange={(e) => setDraftBudgetInput(e.target.value)}
                                className={`${FIELD} tabular-nums`}
                            />
                        </div>

                        <div>
                            <div className="flex items-center justify-between gap-3 text-sm">
                                <span className="text-muted">Peso dei settori</span>
                                <span className="tabular-nums">Totale {draftSectorSum}%</span>
                            </div>
                            <SplitBar
                                className="mt-3 mb-4"
                                parts={draftSectors.map(({ label, pct, color }) => ({ label, pct, color }))}
                            />
                            {draftSectors.map((sec, idx) => (
                                <label key={sec.id} className="block py-1.5">
                                    <span className="flex items-center gap-2.5 text-[15px]">
                                        <Swatch color={sec.color} />
                                        <span className="flex-1">{sec.label}</span>
                                        <span className="font-medium tabular-nums">{sec.pct}%</span>
                                    </span>
                                    <input
                                        type="range"
                                        min={0}
                                        max={60}
                                        step={1}
                                        value={sec.pct}
                                        onChange={(e) => {
                                            const val = Number(e.target.value);
                                            setDraftSectors((prev) =>
                                                prev.map((item, i) => (i === idx ? { ...item, pct: val } : item))
                                            );
                                        }}
                                        className="mt-1 w-full h-7 accent-primary cursor-pointer"
                                    />
                                </label>
                            ))}
                            <p className="mt-2 text-[13px] text-muted">
                                Se il totale non fa 100, i pesi vengono riportati a 100 in proporzione.
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <button
                                type="button"
                                onClick={() => setDraftSectors(DEFAULT_SECTOR_ALLOCATION)}
                                className={`${TEXT_LINK} min-h-[44px] md:min-h-0`}
                            >
                                Ripristina i pesi iniziali
                            </button>
                            <div className="flex gap-2.5 ml-auto">
                                <button
                                    type="button"
                                    onClick={() => setIsRebalanceModalOpen(false)}
                                    className={`${CARD_BUTTON} md:!h-11`}
                                >
                                    Annulla
                                </button>
                                <button type="submit" className={PRIMARY_BUTTON}>
                                    Applica
                                </button>
                            </div>
                        </div>
                    </form>
                </Dialog>
            )}
        </Page>
    );
};

export default TabWallet;
