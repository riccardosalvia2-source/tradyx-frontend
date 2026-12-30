// ============================================================================
// TRADYX TAB 4: STATS (src/components/tabs/TabStats.tsx)
// Four figures, balance with drawdown, results by market type, by day, long and
// short, best and worst. Everything is computed from the filtered trades.
// ============================================================================

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { formatCurrencyAmount, useSettingsStore } from '../../store/useSettingsStore';
import { Trade } from '../../types/trade';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { SmoothViewTransition } from '../ui/SmoothViewTransition';
import {
    BarChart3,
    Bitcoin,
    Briefcase,
    Building2,
    ChevronDown,
    Coins,
    Euro,
    Fuel,
    Gauge,
    Lightbulb,
    ListFilter,
    LucideIcon,
    Scale,
    TrendingDown
} from 'lucide-react';
import {
    buildBalanceCurve,
    EQUITY_RANGES,
    EquityRange,
    formatShortDate,
    rangeStart
} from '../../lib/equity';
import { EquityChart } from '../ui/EquityChart';
import {
    AssetIcon,
    Card,
    CARD_BUTTON,
    CardTitle,
    DirectionTag,
    formatDecimal,
    formatPct,
    Meter,
    Note,
    Page,
    PageHeader,
    SECONDARY_BUTTON,
    Segmented,
    signTone,
    StatTile,
    TileGrid,
    Tone,
    ToneCircle
} from '../ui/kit';

type AssetClassName =
    | 'Crypto'
    | 'Materie Prime'
    | 'Indici'
    | 'Forex'
    | 'Azioni USA'
    | 'Azioni & ETF';

const CRYPTO_TOKENS = [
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
    'LTC',
    'USDT',
    'USDC',
    'SUI',
    'TON'
];

const COMMODITY_TOKENS = [
    'GOLD',
    'XAU',
    'SILVER',
    'XAG',
    'WTI',
    'OIL',
    'BRENT',
    'NGAS',
    'COPPER',
    'GC=F',
    'CL=F',
    'SI=F'
];

const INDEX_TOKENS = [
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
    'N225',
    'NIKKEI',
    'HSI',
    'IBEX',
    'STOXX',
    '^'
];

function classifyAssetClass(symbol: string): AssetClassName {
    const upper = (symbol || '').trim().toUpperCase();
    if (CRYPTO_TOKENS.some((t) => upper.includes(t))) return 'Crypto';
    if (COMMODITY_TOKENS.some((t) => upper.includes(t))) return 'Materie Prime';
    if (INDEX_TOKENS.some((t) => upper.includes(t))) return 'Indici';
    if (
        /^(EUR|GBP|USD|JPY|CHF|AUD|CAD|NZD)\/(EUR|GBP|USD|JPY|CHF|AUD|CAD|NZD)$/.test(upper) ||
        upper.endsWith('=X')
    ) {
        return 'Forex';
    }
    if (
        /^[A-Z]{1,5}$/.test(upper) &&
        !upper.includes('.') &&
        !upper.includes('/')
    ) {
        return 'Azioni USA';
    }
    return 'Azioni & ETF';
}

/** Colour, icon and wording of each market type */
const CLASS_LOOK: Record<AssetClassName, { tone: Tone; icon: LucideIcon; on: string }> = {
    Crypto: { tone: 'amber', icon: Bitcoin, on: 'sulle crypto' },
    'Azioni USA': { tone: 'blue', icon: Building2, on: 'sulle azioni USA' },
    'Azioni & ETF': { tone: 'blue', icon: Briefcase, on: 'su azioni ed ETF' },
    Indici: { tone: 'violet', icon: BarChart3, on: 'sugli indici' },
    Forex: { tone: 'teal', icon: Euro, on: 'sul forex' },
    'Materie Prime': { tone: 'rose', icon: Fuel, on: 'sulle materie prime' }
};

const classLabel = (name: string) => (name === 'Materie Prime' ? 'Materie prime' : name);

const countText = (count: number) => `${count} ${count === 1 ? 'operazione' : 'operazioni'}`;

/** "dal 20 al 29 dicembre", "dal 28 novembre al 3 dicembre" */
function periodText(from: number, to: number): string {
    const a = new Date(from);
    const b = new Date(to);
    const day = (d: Date) => (d.getDate() === 1 ? '1º' : String(d.getDate()));
    const month = (d: Date) => d.toLocaleDateString('it-IT', { month: 'long' });
    const join = (word: string, d: Date) =>
        d.getDate() === 8 || d.getDate() === 11 ? `${word}ll’` : `${word}l `;
    const sameMonth = a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
    const years = a.getFullYear() !== b.getFullYear();
    return `${join('da', a)}${day(a)}${sameMonth ? '' : ` ${month(a)}`}${
        years ? ` ${a.getFullYear()}` : ''
    } ${join('a', b)}${day(b)} ${month(b)}${years ? ` ${b.getFullYear()}` : ''}`;
}

export const TabStats: React.FC = () => {
    const { trades } = useTradeStore();
    const { baseCurrency, fxRates, monthlyBudget, formatMoney, convertFromLedger } =
        useSettingsStore();

    const allTrades = useMemo(
        () => (Array.isArray(trades) && trades.length > 0 ? trades : DEFAULT_MOCK_TRADES),
        [trades]
    );

    const [timeRange, setTimeRange] = useState<EquityRange>('ALL');
    const [assetFilter, setAssetFilter] = useState<string>('ALL');
    const [isAssetMenuOpen, setIsAssetMenuOpen] = useState<boolean>(false);
    const [hoveredDayKey, setHoveredDayKey] = useState<string | null>(null);

    const assetDropdownRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!isAssetMenuOpen) return;
        const onClickOutside = (e: MouseEvent) => {
            if (
                assetDropdownRef.current &&
                !assetDropdownRef.current.contains(e.target as Node)
            ) {
                setIsAssetMenuOpen(false);
            }
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsAssetMenuOpen(false);
        };
        document.addEventListener('mousedown', onClickOutside);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onClickOutside);
            document.removeEventListener('keydown', onKey);
        };
    }, [isAssetMenuOpen]);

    // Build dynamic asset filter options (Asset Classes + Individual Tickers)
    const assetFilterOptions = useMemo(() => {
        const classesSet = new Set<AssetClassName>();
        const symbolsSet = new Set<string>();
        for (const t of allTrades) {
            if (!t?.asset_pair) continue;
            classesSet.add(classifyAssetClass(t.asset_pair));
            symbolsSet.add(t.asset_pair.trim().toUpperCase());
        }
        return {
            classes: Array.from(classesSet),
            symbols: Array.from(symbolsSet).sort((a, b) => a.localeCompare(b))
        };
    }, [allTrades]);

    // Trades of the chosen asset or market type, then only those in the chosen period
    const assetTrades = useMemo(
        () =>
            allTrades.filter((t) => {
                if (assetFilter === 'ALL') return true;
                if (assetFilter.startsWith('CLASS:')) {
                    return classifyAssetClass(t.asset_pair) === assetFilter.slice(6);
                }
                return t.asset_pair.trim().toUpperCase() === assetFilter;
            }),
        [allTrades, assetFilter]
    );

    const filteredTrades = useMemo(() => {
        const from = rangeStart(timeRange);
        return from === null
            ? assetTrades
            : assetTrades.filter((t) => new Date(t.created_at).getTime() >= from);
    }, [assetTrades, timeRange]);

    const startingCapital = monthlyBudget > 0 ? monthlyBudget : 10000;

    // Master Analytics Engine (100% Dynamic from filteredTrades)
    const analytics = useMemo(() => {
        const chronological = [...filteredTrades].sort(
            (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );

        const totalCount = chronological.length;
        const totalPnl = chronological.reduce((sum, t) => sum + (Number(t?.pnl) || 0), 0);

        const wins = chronological.filter((t) => (Number(t?.pnl) || 0) > 0);
        const losses = chronological.filter((t) => (Number(t?.pnl) || 0) < 0);

        const grossProfit = wins.reduce((s, t) => s + (Number(t.pnl) || 0), 0);
        const grossLoss = losses.reduce((s, t) => s + Math.abs(Number(t.pnl) || 0), 0);

        // 1. Profit Factor
        let profitFactorNum: number | null = null;
        if (grossLoss > 0) {
            profitFactorNum = grossProfit / grossLoss;
        } else if (grossProfit > 0) {
            profitFactorNum = Infinity;
        } else {
            profitFactorNum = 0;
        }

        const profitFactorNote =
            totalCount === 0
                ? 'Nessun dato'
                : profitFactorNum >= 2
                ? 'Ottimale, sopra 2'
                : profitFactorNum >= 1.2
                ? 'Positivo, sopra 1,2'
                : profitFactorNum >= 1
                ? 'In equilibrio'
                : 'Sotto parità';

        // 2. Expectancy
        const expectancy = totalCount > 0 ? totalPnl / totalCount : 0;

        // 3. Balance and drawdown: same calculation as the Home balance card
        const curve = buildBalanceCurve(assetTrades, startingCapital, timeRange);

        // 4. Sharpe Ratio (computed dynamically from per-trade capital returns)
        let sharpeRatio = 0;
        if (chronological.length >= 2) {
            const returns = chronological.map((t) => (Number(t.pnl) || 0) / startingCapital);
            const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
            const variance =
                returns.reduce((acc, r) => acc + (r - mean) ** 2, 0) /
                Math.max(1, returns.length - 1);
            const stdDev = Math.sqrt(variance);
            if (stdDev > 1e-9) {
                // Scale by sqrt(sample size) capped reasonably so 5-trade samples reflect true risk-adjusted quality
                const annualScale = Math.sqrt(Math.min(52, Math.max(4, returns.length * 2)));
                sharpeRatio = (mean / stdDev) * annualScale;
            } else if (mean > 0) {
                sharpeRatio = 3.0;
            }
        } else if (chronological.length === 1) {
            sharpeRatio = totalPnl > 0 ? 1.5 : totalPnl < 0 ? -1.0 : 0;
        }

        const sharpeNote =
            totalCount === 0
                ? 'Nessun dato'
                : sharpeRatio >= 2.0
                ? 'Eccellente'
                : sharpeRatio >= 1.2
                ? 'Buono'
                : sharpeRatio >= 0.5
                ? 'Discreto'
                : 'Da migliorare';

        // 5. Performance per Asset Class
        const byClassMap = new Map<
            AssetClassName,
            { pnl: number; roiSum: number; roiCount: number; count: number; wins: number }
        >();
        for (const t of chronological) {
            const cls = classifyAssetClass(t.asset_pair);
            const entry = byClassMap.get(cls) || {
                pnl: 0,
                roiSum: 0,
                roiCount: 0,
                count: 0,
                wins: 0
            };
            const pnl = Number(t.pnl) || 0;
            entry.pnl += pnl;
            entry.count += 1;
            if (pnl > 0) entry.wins += 1;
            const roi = Number(t.roi);
            if (Number.isFinite(roi) && Math.abs(roi) > 0) {
                entry.roiSum += roi;
                entry.roiCount += 1;
            }
            byClassMap.set(cls, entry);
        }

        const assetClassList = Array.from(byClassMap.entries())
            .map(([name, info]) => {
                const avgRoi =
                    info.roiCount > 0
                        ? info.roiSum / info.roiCount
                        : (info.pnl / startingCapital) * 100;
                const winRatePct = info.count > 0 ? (info.wins / info.count) * 100 : 0;
                return {
                    name,
                    pnl: info.pnl,
                    avgRoi,
                    count: info.count,
                    winRatePct
                };
            })
            .sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl));

        const maxAbsClassPnl = Math.max(
            1,
            ...assetClassList.map((item) => Math.abs(item.pnl))
        );

        // 6. Performance per Giorno (Lun-Ven + Sab/Dom if weekend trades exist)
        const weekdayDefs = [
            { dayIdx: 1, short: 'Lun', full: 'Lunedì' },
            { dayIdx: 2, short: 'Mar', full: 'Martedì' },
            { dayIdx: 3, short: 'Mer', full: 'Mercoledì' },
            { dayIdx: 4, short: 'Gio', full: 'Giovedì' },
            { dayIdx: 5, short: 'Ven', full: 'Venerdì' },
            { dayIdx: 6, short: 'Sab', full: 'Sabato' },
            { dayIdx: 0, short: 'Dom', full: 'Domenica' }
        ];

        const dayMap = new Map<number, { pnl: number; count: number }>();
        for (const t of chronological) {
            const d = new Date(t.created_at);
            if (Number.isNaN(d.getTime())) continue;
            const wd = d.getDay();
            const cur = dayMap.get(wd) || { pnl: 0, count: 0 };
            cur.pnl += Number(t.pnl) || 0;
            cur.count += 1;
            dayMap.set(wd, cur);
        }

        const hasWeekendTrades =
            (dayMap.get(6)?.count || 0) > 0 || (dayMap.get(0)?.count || 0) > 0;
        const visibleDays = (hasWeekendTrades ? weekdayDefs : weekdayDefs.slice(0, 5)).map(
            (def) => {
                const stats = dayMap.get(def.dayIdx) || { pnl: 0, count: 0 };
                return { ...def, pnl: stats.pnl, count: stats.count };
            }
        );

        const bestDay = visibleDays
            .filter((d) => d.count > 0)
            .sort((a, b) => b.pnl - a.pnl)[0] || null;

        // 7. Long vs Short
        const longTrades = chronological.filter((t) => t.direction === 'LONG');
        const shortTrades = chronological.filter((t) => t.direction === 'SHORT');
        const longPnl = longTrades.reduce((s, t) => s + (Number(t.pnl) || 0), 0);
        const shortPnl = shortTrades.reduce((s, t) => s + (Number(t.pnl) || 0), 0);
        const longWins = longTrades.filter((t) => (Number(t.pnl) || 0) > 0).length;
        const shortWins = shortTrades.filter((t) => (Number(t.pnl) || 0) > 0).length;
        const longWinRate = longTrades.length > 0 ? (longWins / longTrades.length) * 100 : 0;
        const shortWinRate = shortTrades.length > 0 ? (shortWins / shortTrades.length) * 100 : 0;

        // 8. Best / Worst Trade
        let bestTrade: Trade | null = null;
        let worstTrade: Trade | null = null;
        for (const t of chronological) {
            const p = Number(t.pnl) || 0;
            if (!bestTrade || p > (Number(bestTrade.pnl) || 0)) {
                bestTrade = t;
            }
            if (!worstTrade || p < (Number(worstTrade.pnl) || 0)) {
                worstTrade = t;
            }
        }

        return {
            totalCount,
            totalPnl,
            profitFactorNum,
            profitFactorNote,
            expectancy,
            maxDrawdownAmt: curve.maxDrawdownAmt,
            maxDrawdownPct: curve.maxDrawdownPct,
            sharpeRatio,
            sharpeNote,
            curve: curve.points,
            assetClassList,
            maxAbsClassPnl,
            visibleDays,
            bestDay,
            longCount: longTrades.length,
            shortCount: shortTrades.length,
            longPnl,
            shortPnl,
            longWinRate,
            shortWinRate,
            bestTrade,
            worstTrade
        };
    }, [filteredTrades, assetTrades, startingCapital, timeRange]);

    const chartPoints = useMemo(
        () => analytics.curve.map((p) => ({ ...p, equity: convertFromLedger(p.equity) })),
        // baseCurrency and fxRates: convertFromLedger reads them from the store
        [analytics.curve, convertFromLedger, baseCurrency, fxRates]
    );

    const hasTrades = analytics.totalCount > 0;
    const firstPoint = analytics.curve[0];
    const lastPoint = analytics.curve[analytics.curve.length - 1];

    const activeAssetFilterLabel =
        assetFilter === 'ALL'
            ? 'Tutti gli asset'
            : assetFilter.startsWith('CLASS:')
            ? classLabel(assetFilter.slice(6))
            : assetFilter;

    const shortMoney = (amount: number) =>
        formatCurrencyAmount(convertFromLedger(amount), baseCurrency, true, 0);

    // Advice from the data: best market type against the worst, hidden when there is only one
    const classAdvice = useMemo(() => {
        const ranked = [...analytics.assetClassList].sort((a, b) => b.pnl - a.pnl);
        if (ranked.length < 2) return null;
        const best = ranked[0];
        const worst = ranked[ranked.length - 1];
        const bestOn = CLASS_LOOK[best.name].on;
        const worstOn = CLASS_LOOK[worst.name].on;
        const worstOnStart = worstOn.charAt(0).toUpperCase() + worstOn.slice(1);
        if (best.pnl <= 0) {
            return `Nel periodo nessun tipo di mercato è in guadagno. La perdita più grande è ${worstOn}.`;
        }
        if (worst.pnl < 0) {
            const isSmall = Math.abs(worst.pnl) < startingCapital * 0.05;
            const much = best.pnl > Math.abs(worst.pnl) * 3 ? 'molto ' : '';
            return `Rendi ${much}meglio ${bestOn}. ${worstOnStart} sei in ${isSmall ? 'leggera ' : ''}perdita.`;
        }
        return `Il risultato migliore è ${bestOn}, il più basso ${worstOn}.`;
    }, [analytics.assetClassList, startingCapital]);

    const filterOption = (key: string, label: string) => (
        <button
            key={key}
            type="button"
            aria-pressed={assetFilter === key}
            onClick={() => {
                setAssetFilter(key);
                setIsAssetMenuOpen(false);
            }}
            className={`w-full h-11 md:h-9 px-3 rounded-[10px] text-left text-sm truncate cursor-pointer ${
                assetFilter === key ? 'bg-primary text-on-primary font-medium' : 'hover:bg-line'
            }`}
        >
            {label}
        </button>
    );

    // Bars above and below one zero line, on the same scale
    const DAY_CHART = 150;
    const dayMax = Math.max(0, ...analytics.visibleDays.map((d) => d.pnl));
    const dayMin = Math.min(0, ...analytics.visibleDays.map((d) => d.pnl));
    const dayScale = DAY_CHART / Math.max(1, dayMax - dayMin);

    return (
        <Page>
            <PageHeader
                title="Statistiche"
                subtitle={
                    hasTrades && firstPoint && lastPoint
                        ? `Come stai andando, ${periodText(firstPoint.time, lastPoint.time)}`
                        : 'Nessuna operazione nel periodo scelto'
                }
            >
                <Segmented<EquityRange>
                    label="Periodo"
                    options={EQUITY_RANGES}
                    value={timeRange}
                    onChange={setTimeRange}
                    className="max-md:w-full"
                />
                <div className="relative" ref={assetDropdownRef}>
                    <button
                        type="button"
                        aria-expanded={isAssetMenuOpen}
                        onClick={() => setIsAssetMenuOpen((prev) => !prev)}
                        className={SECONDARY_BUTTON}
                    >
                        <ListFilter className="w-4 h-4" aria-hidden="true" />
                        <span className="max-w-[160px] truncate">{activeAssetFilterLabel}</span>
                        <ChevronDown
                            className={`w-4 h-4 transition-transform ${isAssetMenuOpen ? 'rotate-180' : ''}`}
                            aria-hidden="true"
                        />
                    </button>
                    {isAssetMenuOpen && (
                        <div className="absolute left-0 md:left-auto md:right-0 mt-2 w-60 max-h-80 overflow-y-auto rounded-[14px] bg-raised p-1.5 z-40">
                            {filterOption('ALL', 'Tutti gli asset')}
                            {assetFilterOptions.classes.length > 0 && (
                                <div className="px-3 pt-3 pb-1 text-[13px] text-muted">
                                    Tipo di mercato
                                </div>
                            )}
                            {assetFilterOptions.classes.map((cls) =>
                                filterOption(`CLASS:${cls}`, classLabel(cls))
                            )}
                            {assetFilterOptions.symbols.length > 0 && (
                                <div className="px-3 pt-3 pb-1 text-[13px] text-muted">Asset</div>
                            )}
                            {assetFilterOptions.symbols.map((sym) => filterOption(sym, sym))}
                        </div>
                    )}
                </div>
            </PageHeader>

            <SmoothViewTransition viewKey={`${timeRange}-${assetFilter}`}>
                <div className="flex flex-col gap-3 md:gap-5">
                    <TileGrid>
                        <StatTile
                            label="Profit factor"
                            value={
                                analytics.profitFactorNum === Infinity
                                    ? '∞'
                                    : formatDecimal(analytics.profitFactorNum ?? 0)
                            }
                            icon={Scale}
                            tone="blue"
                            note={analytics.profitFactorNote}
                        />
                        <StatTile
                            label="Guadagno medio"
                            value={formatMoney(analytics.expectancy, true)}
                            icon={Coins}
                            tone="teal"
                            note={`Per operazione, su ${analytics.totalCount}`}
                        >
                            <AnimatedNumber
                                value={convertFromLedger(analytics.expectancy)}
                                format="currency"
                                showSign
                            />
                        </StatTile>
                        <StatTile
                            label="Drawdown massimo"
                            value={formatMoney(-analytics.maxDrawdownAmt, false)}
                            icon={TrendingDown}
                            tone="rose"
                            note={`${formatPct(-analytics.maxDrawdownPct)} dal picco`}
                        />
                        <StatTile
                            label="Sharpe ratio"
                            value={hasTrades ? formatDecimal(analytics.sharpeRatio) : '—'}
                            icon={Gauge}
                            tone="amber"
                            note={analytics.sharpeNote}
                        />
                    </TileGrid>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-5">
                        <Card className="lg:col-span-2 flex flex-col">
                            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                                <div>
                                    <CardTitle>Andamento del capitale</CardTitle>
                                    {hasTrades && (
                                        <p className="mt-0.5 text-sm text-muted tabular-nums">
                                            Da {formatMoney(firstPoint.equity, false)} a{' '}
                                            {formatMoney(lastPoint.equity, false)}
                                        </p>
                                    )}
                                </div>
                                {hasTrades && (
                                    <span className="text-2xl font-semibold tracking-[-0.02em] tabular-nums">
                                        {formatMoney(lastPoint.equity, false)}
                                    </span>
                                )}
                            </div>
                            {hasTrades ? (
                                <div className="mt-4 h-[320px] md:h-auto md:min-h-[372px] md:flex-1">
                                    <EquityChart
                                        points={chartPoints}
                                        minSpan={convertFromLedger(startingCapital * 0.08)}
                                        formatValue={(v) => formatCurrencyAmount(v, baseCurrency)}
                                        withDrawdown
                                    />
                                </div>
                            ) : (
                                <div className="min-h-[260px] flex-1 flex flex-col items-center justify-center gap-3 text-[15px] text-muted">
                                    Nessuna operazione nel periodo scelto
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setTimeRange('ALL');
                                            setAssetFilter('ALL');
                                        }}
                                        className={CARD_BUTTON}
                                    >
                                        Mostra tutto lo storico
                                    </button>
                                </div>
                            )}
                        </Card>

                        <Card className="flex flex-col">
                            <CardTitle>Per tipo di mercato</CardTitle>
                            <ul className="mt-5 mb-5 space-y-6">
                                {analytics.assetClassList.map((cat) => {
                                    const look = CLASS_LOOK[cat.name];
                                    const ClassIcon = look.icon;
                                    return (
                                        <li key={cat.name}>
                                            <div className="flex items-center gap-3">
                                                <ToneCircle tone={look.tone}>
                                                    <ClassIcon className="w-[18px] h-[18px]" />
                                                </ToneCircle>
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-[15px] font-medium truncate">
                                                        {classLabel(cat.name)}
                                                    </div>
                                                    <div className="text-sm text-muted">
                                                        {countText(cat.count)},{' '}
                                                        {formatPct(cat.winRatePct, 0, false)} vinte
                                                    </div>
                                                </div>
                                                <div className="text-right tabular-nums">
                                                    <div
                                                        className={`text-[15px] font-medium ${signTone(cat.pnl)}`}
                                                    >
                                                        {formatMoney(cat.pnl, true)}
                                                    </div>
                                                    <div className="text-[13px] text-muted">
                                                        {formatPct(cat.avgRoi)}
                                                    </div>
                                                </div>
                                            </div>
                                            <Meter
                                                className="mt-3"
                                                color={`rgb(var(--${look.tone}))`}
                                                pct={Math.max(
                                                    3,
                                                    (Math.abs(cat.pnl) / analytics.maxAbsClassPnl) * 100
                                                )}
                                            />
                                        </li>
                                    );
                                })}
                            </ul>
                            <div className="mt-auto">
                                {classAdvice && (
                                    <Note tone="teal" icon={Lightbulb}>
                                        {classAdvice}
                                    </Note>
                                )}
                                <div className="mt-5 pt-4 border-t border-line flex items-center justify-between gap-3">
                                    <span className="text-sm text-muted">Totale</span>
                                    <span
                                        className={`text-lg font-semibold tabular-nums ${signTone(analytics.totalPnl)}`}
                                    >
                                        {formatMoney(analytics.totalPnl, true)}
                                    </span>
                                </div>
                            </div>
                        </Card>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-5">
                        <Card>
                            <div className="flex items-center justify-between gap-3">
                                <CardTitle>Per giorno</CardTitle>
                                {analytics.bestDay && analytics.bestDay.pnl > 0 && (
                                    <span className="text-sm text-muted">
                                        Il migliore:{' '}
                                        <strong className="font-semibold text-text">
                                            {analytics.bestDay.full.toLowerCase()}
                                        </strong>
                                    </span>
                                )}
                            </div>
                            <ul className="mt-9 grid grid-flow-col auto-cols-fr">
                                {analytics.visibleDays.map((day) => {
                                    const isBest = day.short === analytics.bestDay?.short && day.pnl > 0;
                                    const height = Math.max(4, Math.abs(day.pnl) * dayScale);
                                    const zeroY = dayMax * dayScale;
                                    const isShown = hoveredDayKey === day.short || (isBest && !hoveredDayKey);
                                    return (
                                        <li
                                            key={day.short}
                                            onMouseEnter={() => setHoveredDayKey(day.short)}
                                            onMouseLeave={() => setHoveredDayKey(null)}
                                            onClick={() => setHoveredDayKey(day.short)}
                                            className="text-center"
                                        >
                                            <span className="sr-only">
                                                {day.count > 0
                                                    ? `${day.full}: ${formatMoney(day.pnl, true)}, ${countText(day.count)}`
                                                    : `${day.full}: nessuna operazione`}
                                            </span>
                                            <div
                                                className="relative"
                                                style={{ height: DAY_CHART }}
                                                aria-hidden="true"
                                            >
                                                <span
                                                    className="absolute inset-x-0 border-t border-line"
                                                    style={{ top: zeroY }}
                                                />
                                                {day.count > 0 ? (
                                                    <span
                                                        className={`absolute left-1/2 -translate-x-1/2 w-[26px] rounded-md ${
                                                            day.pnl >= 0 ? 'bg-blue' : 'bg-rose'
                                                        }`}
                                                        style={{
                                                            height,
                                                            top: day.pnl >= 0 ? zeroY - height : zeroY
                                                        }}
                                                    />
                                                ) : (
                                                    <span
                                                        className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-muted"
                                                        style={{ top: zeroY }}
                                                    />
                                                )}
                                                {isShown && day.count > 0 && (
                                                    <span
                                                        className="absolute left-1/2 -translate-x-1/2 text-[13px] font-semibold whitespace-nowrap tabular-nums z-10"
                                                        style={{
                                                            top:
                                                                (day.pnl >= 0 ? zeroY - height : zeroY) - 23
                                                        }}
                                                    >
                                                        {shortMoney(day.pnl)}
                                                    </span>
                                                )}
                                            </div>
                                            <div
                                                className="mt-3 text-[13px] text-muted"
                                                aria-hidden="true"
                                            >
                                                {day.short}
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        </Card>

                        <Card>
                            <CardTitle>Long e short</CardTitle>
                            {[
                                {
                                    dir: 'LONG',
                                    color: 'blue',
                                    pnl: analytics.longPnl,
                                    count: analytics.longCount,
                                    winRate: analytics.longWinRate
                                },
                                {
                                    dir: 'SHORT',
                                    color: 'violet',
                                    pnl: analytics.shortPnl,
                                    count: analytics.shortCount,
                                    winRate: analytics.shortWinRate
                                }
                            ].map((side) => (
                                <div key={side.dir} className="mt-5 first-of-type:mt-4">
                                    <div className="flex items-center justify-between gap-3">
                                        <DirectionTag direction={side.dir} />
                                        <span
                                            className={`text-[15px] font-medium tabular-nums ${signTone(side.pnl)}`}
                                        >
                                            {formatMoney(side.pnl, true)}
                                        </span>
                                    </div>
                                    <Meter
                                        className="mt-3 mb-2"
                                        pct={side.winRate}
                                        color={`rgb(var(--${side.color}))`}
                                    />
                                    <p className="text-sm text-muted">
                                        {side.count > 0
                                            ? `${countText(side.count)}, ${formatPct(side.winRate, 0, false)} vinte`
                                            : 'Nessuna operazione'}
                                    </p>
                                </div>
                            ))}
                        </Card>

                        <Card>
                            <CardTitle>Migliore e peggiore</CardTitle>
                            {hasTrades ? (
                                <ul className="mt-2 divide-y divide-line">
                                    {(
                                        [
                                            ['Migliore', analytics.bestTrade],
                                            ['Peggiore', analytics.worstTrade]
                                        ] as Array<[string, Trade | null]>
                                    ).map(
                                        ([label, trade]) =>
                                            trade && (
                                                <li key={label} className="py-5 flex items-center gap-3.5">
                                                    <AssetIcon symbol={trade.asset_pair} />
                                                    <div className="min-w-0 flex-1">
                                                        <div className="text-[15px] font-medium truncate">
                                                            {trade.asset_pair}
                                                        </div>
                                                        <div className="text-[13px] text-muted">
                                                            {label}, {formatShortDate(trade.created_at)}
                                                        </div>
                                                    </div>
                                                    <div className="text-right tabular-nums">
                                                        <div
                                                            className={`text-[15px] font-medium ${signTone(Number(trade.pnl) || 0)}`}
                                                        >
                                                            {formatMoney(Number(trade.pnl) || 0, true)}
                                                        </div>
                                                        <div className="text-[13px] text-muted">
                                                            {formatPct(Number(trade.roi ?? 0))}
                                                        </div>
                                                    </div>
                                                </li>
                                            )
                                    )}
                                </ul>
                            ) : (
                                <p className="mt-4 text-[15px] text-muted">
                                    Nessuna operazione nel periodo scelto
                                </p>
                            )}
                        </Card>
                    </div>
                </div>
            </SmoothViewTransition>
        </Page>
    );
};

export default TabStats;
