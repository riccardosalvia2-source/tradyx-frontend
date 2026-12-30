// ============================================================================
// TRADYX TAB 1: HOME (src/components/tabs/TabHome.tsx)
// Greeting | balance and line (2/3) + figures and discipline (1/3)
// Watchlist (1/2) + latest trades (1/2) | monthly allocation (full width)
// ============================================================================

import React, { useState, useMemo, useEffect } from 'react';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { formatCurrencyAmount, useSettingsStore } from '../../store/useSettingsStore';
import {
    useAtlasTradeStore,
    PreselectedTradeAsset
} from '../../store/useAtlasTradeStore';
import {
    buildGlobalBaselineAssets,
    applyOneSecondTick,
    fetchPublicLiveQuotes,
    hydrateAssetsWithLiveQuotes,
    CRYPTO_POLL_INTERVAL_MS
} from '../../services/atlasMarketService';
import { marketWebSocketService, MarketTick } from '../../services/marketWebSocketService';
import { getMarketStatusInfo } from '../../lib/api-clients/marketHours';
import { buildTradyxLiveContext } from '../../services/tradyxNeuralContext';
import { AtlasLiveAsset } from '../../types/atlas';
import { UserAccount } from '../../types/auth';
import { AppTab } from '../BottomNavBar';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { buildSmoothSvgPath, EquityChart } from '../home/EquityChart';
import { formatInstrumentPrice } from '../../utils/tradeMath';
import { BadgeCheck, Plus, Star } from 'lucide-react';

type EquityRange = '1D' | '1W' | '1M' | '3M' | '1Y' | 'ALL';

const EQUITY_RANGES: Array<{ id: EquityRange; label: string; name: string }> = [
    { id: '1D', label: '1G', name: '1 giorno' },
    { id: '1W', label: '1S', name: '1 settimana' },
    { id: '1M', label: '1M', name: '1 mese' },
    { id: '3M', label: '3M', name: '3 mesi' },
    { id: '1Y', label: '1A', name: '1 anno' },
    { id: 'ALL', label: 'Tutto', name: 'Tutto il periodo' }
];

const DEFAULT_WATCHLIST_SYMBOLS = ['FTSE MIB', 'EUR/USD', 'BTC/USD', 'TSLA', 'AAPL'];

const ALLOCATION_SECTORS = [
    { label: 'Tech', pct: 31, color: 'rgb(var(--cat-1))' },
    { label: 'Finanza', pct: 19, color: 'rgb(var(--cat-2))' },
    { label: 'Sanità', pct: 13, color: 'rgb(var(--cat-3))' },
    { label: 'Manifatturiero', pct: 12, color: 'rgb(var(--cat-4))' },
    { label: 'Energia', pct: 10, color: 'rgb(var(--cat-5))' },
    { label: 'Altro', pct: 15, color: 'rgb(var(--cat-6))' }
];

const ASSET_TYPE_LABELS: Record<string, string> = {
    INDICES: 'Indice',
    FOREX: 'Forex',
    CRYPTO: 'Crypto',
    ETF: 'ETF',
    COMMODITIES: 'Materia prima',
    BONDS: 'Obbligazione'
};

/** Second line under a watchlist symbol: the type, or the company name for a stock */
function describeAsset(asset: PreselectedTradeAsset): string {
    const type = ASSET_TYPE_LABELS[String(asset.assetClass).toUpperCase()];
    if (type) return type;
    const company = asset.name
        .replace(/,?\s+(inc|corp|corporation|plc|n\.?v|s\.?p\.?a|s\.?a|ag|se|ltd|co)\.?$/i, '')
        .trim();
    return company && company.toUpperCase() !== asset.symbol.toUpperCase() ? company : 'Mercato';
}

function formatChange(pct: number): string {
    const abs = Math.abs(pct).toLocaleString('it-IT', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
    return `${pct < 0 ? '−' : '+'}${abs}%`;
}

const toneOf = (value: number) =>
    value > 0 ? 'text-positive' : value < 0 ? 'text-negative' : 'text-text';

const CARD = 'w-full min-w-0 rounded-[20px] bg-surface p-4 md:p-6';
const TEXT_LINK =
    'inline-flex items-center min-h-[44px] -my-3 text-sm text-muted hover:text-text transition-colors cursor-pointer shrink-0';

const WatchlistSparkline: React.FC<{ data: number[]; isPositive: boolean }> = React.memo(
    ({ data, isPositive }) => {
        const min = Math.min(...data);
        const range = Math.max(...data) - min;
        const w = 72;
        const h = 24;
        const line = buildSmoothSvgPath(
            data.map((v, i) => ({
                x: 1 + (i / (data.length - 1)) * (w - 2),
                y: range > 0 ? h - 3 - ((v - min) / range) * (h - 6) : h / 2
            }))
        );
        return (
            <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="block" aria-hidden="true">
                <path
                    d={line}
                    fill="none"
                    stroke={isPositive ? 'rgb(var(--positive))' : 'rgb(var(--negative))'}
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            </svg>
        );
    }
);
WatchlistSparkline.displayName = 'WatchlistSparkline';

interface TabHomeProps {
    authUser: UserAccount | null;
    setActiveTab: (tab: AppTab) => void;
    onOpenMarketPulse?: () => void;
    watchlist?: string[];
    onToggleWatchlist?: (symbol: string, meta?: Partial<PreselectedTradeAsset>) => boolean;
    onTradeFromAtlas?: (asset: PreselectedTradeAsset) => void;
}

export const TabHome: React.FC<TabHomeProps> = ({
    authUser,
    setActiveTab,
    watchlist = [],
    onToggleWatchlist,
    onTradeFromAtlas
}) => {
    const watchlistMeta = useAtlasTradeStore((s) => s.watchlistMeta);
    const { trades } = useTradeStore();
    const {
        baseCurrency,
        fxRates,
        protocolName,
        monthlyBudget,
        selectedPlan,
        formatMoney,
        convertFromLedger
    } = useSettingsStore();

    const safeTrades = Array.isArray(trades) && trades.length > 0 ? trades : DEFAULT_MOCK_TRADES;

    // 100% Real Live Quotes (8s server/Binance polling + real Binance WS — ZERO fake jitter!)
    const [livePool, setLivePool] = useState<AtlasLiveAsset[]>(() => buildGlobalBaselineAssets());
    useEffect(() => {
        let active = true;
        const sync = async () => {
            const quotes = await fetchPublicLiveQuotes();
            if (!active || Object.keys(quotes).length === 0) return;
            setLivePool((prev) => hydrateAssetsWithLiveQuotes(prev, quotes));
        };
        void sync();
        const pollTimer = setInterval(() => {
            void sync();
        }, CRYPTO_POLL_INTERVAL_MS);

        marketWebSocketService.start();
        const unsub = marketWebSocketService.subscribe((tick: MarketTick) => {
            if (!active || tick.price <= 0) return;
            const sym = tick.symbol?.toUpperCase();
            if (!sym) return;
            setLivePool((prev) =>
                applyOneSecondTick(prev, {
                    [sym]: { price: tick.price, change24h: tick.change24h }
                })
            );
        });

        return () => {
            active = false;
            clearInterval(pollTimer);
            unsub();
        };
    }, []);

    // Financial KPI Calculations
    const totalPnl = useMemo(
        () => safeTrades.reduce((acc, t) => acc + (Number(t?.pnl) || 0), 0),
        [safeTrades]
    );
    const startingCapital = monthlyBudget > 0 ? monthlyBudget : 10000;
    const availableBalance = startingCapital + totalPnl;
    const returnPct = startingCapital > 0 ? (totalPnl / startingCapital) * 100 : 0;

    const winningTrades = safeTrades.filter((t) => (Number(t?.pnl) || 0) > 0).length;
    const totalTradeCount = safeTrades.length;
    const winRateNum = totalTradeCount > 0 ? (winningTrades / totalTradeCount) * 100 : 60.0;

    const grossProfit = safeTrades
        .filter((t) => (Number(t?.pnl) || 0) > 0)
        .reduce((acc, t) => acc + Number(t.pnl), 0);
    const grossLoss = Math.abs(
        safeTrades
            .filter((t) => (Number(t?.pnl) || 0) < 0)
            .reduce((acc, t) => acc + Number(t.pnl), 0)
    );
    const profitFactorNum = grossLoss > 0 ? grossProfit / grossLoss : 5.56;
    const maxDrawdown = useMemo(() => {
        let peak = startingCapital;
        let running = startingCapital;
        let worstDd = 0;
        [...safeTrades].reverse().forEach((t) => {
            running += Number(t?.pnl) || 0;
            if (running > peak) peak = running;
            const dd = peak - running;
            if (dd > worstDd) worstDd = dd;
        });
        return worstDd > 0 ? worstDd : 520;
    }, [safeTrades, startingCapital]);

    // Behavioral Discipline Score from live neural telemetry
    const disciplineScore = useMemo(() => {
        try {
            const ctx = buildTradyxLiveContext();
            const revPen = (ctx.biasTelemetry.revengeTrading.countWithin10MinAfterLoss || 0) * 10;
            const tiltPen =
                (ctx.biasTelemetry.tiltOversizing.sizeMultiplierAfterLoss || 1) > 1.25 ? 10 : 0;
            const ovPen = ctx.biasTelemetry.overtrading.isAlert ? 8 : 0;
            return Math.max(42, Math.min(98, Math.round(94 - revPen - tiltPen - ovPen)));
        } catch {
            return 94;
        }
    }, [safeTrades]);

    // Monthly Capital Allocation
    const budgetUsed = Math.min(startingCapital, Math.round(startingCapital * 0.12));
    const budgetRemaining = Math.max(0, startingCapital - budgetUsed);

    // Performance Flow Equity Curve (with timeframe switch 1G..Tutto)
    const [equityRange, setEquityRange] = useState<EquityRange>('ALL');

    const equityCurve = useMemo(() => {
        const rangeScale: Record<EquityRange, number> = {
            '1D': 0.22,
            '1W': 0.45,
            '1M': 1.0,
            '3M': 1.08,
            '1Y': 1.15,
            ALL: 1.0
        };
        const mult = rangeScale[equityRange];
        const dates = [
            '26 feb',
            '3 mar',
            '14 apr',
            '21 mag',
            '10 giu',
            '8 ago',
            '26 set',
            '8 ott',
            '12 nov',
            '16 dic'
        ];
        const ratios = [0, 0.18, 0.15, 0.25, 0.52, 0.56, 0.59, 0.78, 0.76, 1.0];
        return dates.map((dateLabel, idx) => {
            const delta = totalPnl * ratios[idx] * mult;
            return {
                date: dateLabel,
                value: convertFromLedger(Number((startingCapital + delta).toFixed(2)))
            };
        });
        // baseCurrency and fxRates: convertFromLedger reads them from the store
    }, [equityRange, startingCapital, totalPnl, convertFromLedger, baseCurrency, fxRates]);

    // Live Watchlist Rows: prioritize user's starred ATLAS symbols, backfill with flagship tickers
    const watchlistRows = useMemo(() => {
        const mergedSymbols: string[] = [];
        const seen = new Set<string>();
        [...watchlist, ...DEFAULT_WATCHLIST_SYMBOLS].forEach((s) => {
            const up = s.trim().toUpperCase();
            if (!seen.has(up)) {
                seen.add(up);
                mergedSymbols.push(s);
            }
        });

        return mergedSymbols.slice(0, 5).map((sym) => {
            const up = sym.toUpperCase();
            const stored = watchlistMeta[up];
            const liveMatch = livePool.find(
                (a) =>
                    a.symbol.toUpperCase() === up ||
                    a.name.toUpperCase() === up ||
                    (up === 'FTSE MIB' && a.symbol.toUpperCase() === 'FTSEMIB') ||
                    (up === 'BTC/USD' && a.symbol.toUpperCase() === 'BTC')
            );
            const realPrice =
                liveMatch && liveMatch.price > 0
                    ? liveMatch.price
                    : stored?.price && stored.price > 0
                    ? stored.price
                    : 0;
            const changePct = liveMatch && liveMatch.price > 0 ? liveMatch.changePct : 0;
            const spark =
                liveMatch && liveMatch.sparkline && liveMatch.sparkline.length >= 2 && realPrice > 0
                    ? liveMatch.sparkline
                    : [];
            const category = stored?.assetClass || liveMatch?.category || 'MARKET';
            const dec =
                liveMatch?.decimals ??
                (category === 'FOREX' ? 4 : realPrice > 0 && realPrice < 5 ? 4 : 2);
            const isUserStarred = watchlist.some((w) => w.toUpperCase() === up);
            const marketStatus =
                liveMatch?.marketStatus || getMarketStatusInfo(sym).status;

            const payload: PreselectedTradeAsset = {
                symbol: stored?.symbol || liveMatch?.symbol || sym,
                name: stored?.name || liveMatch?.name || sym,
                assetClass: category,
                price: realPrice > 0 ? realPrice : undefined,
                currency: stored?.currency || liveMatch?.unit,
                sourceCountry: stored?.sourceCountry || 'Watchlist Live'
            };

            return {
                displaySymbol: sym,
                price: realPrice,
                changePct,
                spark,
                dec,
                isUserStarred,
                marketStatus,
                payload
            };
        });
    }, [watchlist, watchlistMeta, livePool]);

    const displayName = protocolName || authUser?.full_name || 'RICCARDO SALVIA';
    const rawFirstName = displayName.replace(/\(.*?\)/g, '').trim().split(/\s+/)[0] || '';
    const firstName =
        rawFirstName.charAt(0).toUpperCase() + rawFirstName.slice(1).toLowerCase();
    const planName = selectedPlan.charAt(0).toUpperCase() + selectedPlan.slice(1).toLowerCase();

    const balanceText = formatMoney(availableBalance, false);
    const figureSize = (text: string) =>
        text.length > 13 ? 'text-base' : 'text-xl xl:text-2xl';

    const figures = [
        {
            label: 'P&L totale',
            tone: toneOf(totalPnl),
            size: figureSize(formatMoney(totalPnl)),
            value: (
                <AnimatedNumber value={convertFromLedger(totalPnl)} format="currency" showSign />
            )
        },
        {
            label: 'Win rate',
            tone: 'text-text',
            size: figureSize(''),
            value: <AnimatedNumber value={winRateNum} format="percent" decimals={1} />
        },
        {
            label: 'Profit factor',
            tone: 'text-text',
            size: figureSize(''),
            value: <AnimatedNumber value={profitFactorNum} format="number" decimals={2} />
        },
        {
            label: 'Drawdown massimo',
            tone: 'text-negative',
            size: figureSize(formatMoney(maxDrawdown)),
            value: (
                <AnimatedNumber
                    value={convertFromLedger(-Math.abs(maxDrawdown))}
                    format="currency"
                />
            )
        }
    ];

    return (
        <div className="w-full px-4 md:px-6 pt-3 md:pt-6 pb-28 md:pb-10 text-text">
            <div className="w-full max-w-[1328px] mx-auto flex flex-col gap-3 md:gap-5">
                {/* 1. Greeting */}
                <header className="flex items-center justify-between gap-3 md:mb-1.5">
                    <div className="min-w-0">
                        <h1 className="text-[22px] md:text-[26px] leading-tight font-semibold tracking-tight truncate">
                            {firstName ? `Ciao, ${firstName}` : 'Ciao'}
                        </h1>
                        <p className="mt-1 flex items-center gap-3 md:gap-4 text-sm text-muted">
                            <span className="truncate">Piano {planName}</span>
                            <span className="inline-flex items-center gap-1.5 shrink-0">
                                <BadgeCheck className="w-4 h-4" aria-hidden="true" />
                                Verificato
                            </span>
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setActiveTab('trade')}
                        className="h-11 px-4 md:px-5 rounded-xl bg-primary text-on-primary text-[15px] font-medium inline-flex items-center gap-2 shrink-0 hover:opacity-90 transition-opacity cursor-pointer"
                    >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        Nuovo trade
                    </button>
                </header>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-5">
                    {/* 2. Balance and line */}
                    <section
                        aria-label="Saldo disponibile"
                        className="lg:col-span-2 w-full min-w-0 rounded-[20px] bg-surface p-4 md:p-7 flex flex-col"
                    >
                        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] md:items-start gap-x-3">
                            <div className="min-w-0">
                                <h2 className="text-sm text-muted">Saldo disponibile</h2>
                                <div
                                    className={`mt-1 md:mt-2 font-semibold tracking-[-0.035em] leading-[1.1] break-words ${
                                        balanceText.length > 13
                                            ? 'text-[28px] md:text-[36px]'
                                            : 'text-[42px] md:text-[44px] xl:text-[56px]'
                                    }`}
                                >
                                    <AnimatedNumber
                                        value={convertFromLedger(availableBalance)}
                                        format="currency"
                                    />
                                </div>
                            </div>

                            <p className="mt-2 md:row-start-2 md:col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted tabular-nums">
                                <span className={`font-medium ${toneOf(returnPct)}`}>
                                    <AnimatedNumber
                                        value={returnPct}
                                        format="percent"
                                        decimals={2}
                                        showSign
                                    />
                                </span>
                                <span>da {formatMoney(startingCapital, false)} iniziali</span>
                                <span className="ml-1.5 pl-3.5 border-l border-line">
                                    Leva 1:30
                                </span>
                            </p>

                            <div
                                role="group"
                                aria-label="Periodo del grafico"
                                className="mt-4 md:mt-0 w-full md:w-auto md:row-start-1 md:col-start-2 flex p-1 rounded-xl bg-bg shrink-0"
                            >
                                {EQUITY_RANGES.map((range) => {
                                    const isActive = equityRange === range.id;
                                    return (
                                        <button
                                            key={range.id}
                                            type="button"
                                            onClick={() => setEquityRange(range.id)}
                                            aria-pressed={isActive}
                                            aria-label={range.name}
                                            className={`flex-1 md:flex-none h-11 md:h-[30px] px-1 md:px-3 rounded-[9px] text-[13px] font-medium transition-colors cursor-pointer ${
                                                isActive
                                                    ? 'bg-raised text-text'
                                                    : 'text-muted hover:text-text'
                                            }`}
                                        >
                                            {range.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="mt-5 md:mt-8 h-[190px] md:h-auto md:min-h-[270px] md:flex-1">
                            <EquityChart
                                points={equityCurve}
                                minSpan={convertFromLedger(startingCapital * 0.08)}
                                formatValue={(v) => formatCurrencyAmount(v, baseCurrency)}
                                isGain={totalPnl >= 0}
                            />
                        </div>
                    </section>

                    {/* 3. Figures and discipline */}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 lg:grid-rows-[1fr_auto] gap-3 md:gap-5 min-w-0">
                        <section aria-label="Risultati" className="w-full min-w-0 rounded-[20px] bg-surface">
                            <dl className="h-full grid grid-cols-2 grid-rows-2">
                                {figures.map((figure, i) => (
                                    <div
                                        key={figure.label}
                                        className={`min-w-0 p-4 xl:p-6 flex flex-col justify-center gap-1.5 border-line ${
                                            i % 2 === 0 ? 'border-r' : ''
                                        } ${i < 2 ? 'border-b' : ''}`}
                                    >
                                        <dt className="text-sm text-muted">{figure.label}</dt>
                                        <dd
                                            className={`${figure.size} font-semibold tracking-tight break-words ${figure.tone}`}
                                        >
                                            {figure.value}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </section>

                        <section className={`${CARD} flex flex-col justify-center`}>
                            <div className="flex items-center justify-between gap-3">
                                <h2 className="text-base font-semibold">Disciplina</h2>
                                <span className="text-xl font-semibold tabular-nums">
                                    {disciplineScore}%
                                </span>
                            </div>
                            <div className="mt-4 h-1.5 rounded-full bg-raised overflow-hidden" aria-hidden="true">
                                <div
                                    className="h-full rounded-full bg-primary"
                                    style={{ width: `${disciplineScore}%` }}
                                />
                            </div>
                            <div className="mt-4 flex items-center justify-between gap-3">
                                <p className="text-sm text-muted">Propensione al rischio ottimale</p>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('coach')}
                                    className={TEXT_LINK}
                                >
                                    Apri Coach
                                </button>
                            </div>
                        </section>
                    </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 md:gap-5">
                    {/* 4. Watchlist */}
                    <section className={CARD}>
                        <div className="mb-2 flex items-center justify-between gap-3">
                            <h2 className="text-base font-semibold">Watchlist</h2>
                            <button
                                type="button"
                                onClick={() => setActiveTab('atlas')}
                                className={TEXT_LINK}
                            >
                                Aggiungi da Atlas
                            </button>
                        </div>

                        <ul className="divide-y divide-line">
                            {watchlistRows.map((row) => {
                                const hasPrice = row.price > 0;
                                const isClosed = row.marketStatus === 'closed';
                                return (
                                    <li
                                        key={row.displaySymbol}
                                        className="min-h-[62px] py-2 flex items-center gap-3 md:gap-5"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-[15px] font-medium truncate">
                                                    {row.displaySymbol}
                                                </span>
                                                {onToggleWatchlist && row.isUserStarred && (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            onToggleWatchlist(row.displaySymbol)
                                                        }
                                                        title="Togli dalla watchlist"
                                                        aria-label={`Togli ${row.displaySymbol} dalla watchlist`}
                                                        className="relative shrink-0 text-muted hover:text-text transition-colors cursor-pointer before:absolute before:-inset-4 before:content-['']"
                                                    >
                                                        <Star className="w-3 h-3 fill-current" />
                                                    </button>
                                                )}
                                            </div>
                                            <p
                                                className="text-[13px] text-muted truncate"
                                                title={isClosed ? 'Mercato chiuso' : undefined}
                                            >
                                                {describeAsset(row.payload)}
                                                {isClosed && ', chiuso'}
                                            </p>
                                        </div>

                                        <div className="w-[72px] shrink-0">
                                            {row.spark.length >= 2 && (
                                                <WatchlistSparkline
                                                    data={row.spark}
                                                    isPositive={row.changePct >= 0}
                                                />
                                            )}
                                        </div>

                                        <div className="min-w-[76px] md:min-w-[90px] text-right tabular-nums shrink-0">
                                            <div className="text-[15px] font-medium">
                                                {hasPrice
                                                    ? row.price.toLocaleString('it-IT', {
                                                          minimumFractionDigits: row.dec,
                                                          maximumFractionDigits: row.dec,
                                                          useGrouping: true
                                                      })
                                                    : '—'}
                                            </div>
                                            {hasPrice && (
                                                <div
                                                    className={`text-[13px] ${
                                                        row.changePct === 0
                                                            ? 'text-muted'
                                                            : toneOf(row.changePct)
                                                    }`}
                                                >
                                                    {formatChange(row.changePct)}
                                                </div>
                                            )}
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (onTradeFromAtlas) onTradeFromAtlas(row.payload);
                                                else setActiveTab('trade');
                                            }}
                                            aria-label={`Trade su ${row.displaySymbol}`}
                                            className="h-11 md:h-9 px-3.5 rounded-xl bg-raised text-sm font-medium hover:bg-line transition-colors cursor-pointer shrink-0"
                                        >
                                            Trade
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>

                    {/* 5. Latest trades */}
                    <section className={CARD}>
                        <div className="mb-2 flex items-center justify-between gap-3">
                            <h2 className="text-base font-semibold">Ultimi trade</h2>
                            <button
                                type="button"
                                onClick={() => setActiveTab('history')}
                                className={TEXT_LINK}
                            >
                                Vedi tutti
                            </button>
                        </div>

                        <ul className="divide-y divide-line">
                            {safeTrades.slice(0, 5).map((t) => {
                                const isOpen = t.status === 'OPEN';
                                const pnlNum = Number(t?.pnl) || 0;
                                const qtyVal = Number(t.quantity ?? t.position_size ?? 1);
                                const prices = [
                                    { label: 'entrata', value: t.entry_price },
                                    { label: 'uscita', value: isOpen ? null : t.exit_price }
                                ];
                                return (
                                    <li key={t.id}>
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab('history')}
                                            className="w-full min-h-[62px] py-2 flex items-center gap-3 xl:gap-5 text-left cursor-pointer group"
                                        >
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-[15px] font-medium truncate group-hover:underline underline-offset-4 decoration-muted">
                                                    {t.asset_pair}
                                                </span>
                                                <span className="block text-[13px] text-muted truncate">
                                                    {t.direction === 'SHORT' ? 'Short' : 'Long'}, qtà{' '}
                                                    {qtyVal.toLocaleString('it-IT', {
                                                        maximumFractionDigits: 8
                                                    })}
                                                </span>
                                            </span>
                                            {prices.map((price) => (
                                                <span
                                                    key={price.label}
                                                    className="hidden md:block min-w-[76px] text-right tabular-nums shrink-0"
                                                >
                                                    <span className="block text-[15px]">
                                                        {price.value
                                                            ? formatInstrumentPrice(price.value)
                                                            : '—'}
                                                    </span>
                                                    <span className="block text-[13px] text-muted">
                                                        {price.label}
                                                    </span>
                                                </span>
                                            ))}
                                            <span
                                                className={`min-w-[104px] text-right text-[15px] font-medium tabular-nums shrink-0 ${
                                                    isOpen ? 'text-text' : toneOf(pnlNum)
                                                }`}
                                            >
                                                {isOpen ? 'Aperto' : formatMoney(pnlNum, true)}
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                </div>

                {/* 6. Monthly allocation */}
                <section className={CARD}>
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-0.5 md:gap-3">
                        <h2 className="text-base font-semibold">Allocazione mensile</h2>
                        <p className="text-sm text-muted tabular-nums">
                            <span className="font-semibold text-text">
                                {formatMoney(budgetRemaining, false)}
                            </span>{' '}
                            disponibili su {formatMoney(startingCapital, false)}
                        </p>
                    </div>

                    <div
                        className="mt-3 md:mt-4 h-3 flex gap-0.5 rounded-full overflow-hidden"
                        aria-hidden="true"
                    >
                        {ALLOCATION_SECTORS.map((seg) => (
                            <span
                                key={seg.label}
                                style={{ flex: `${seg.pct} 1 0%`, backgroundColor: seg.color }}
                            />
                        ))}
                    </div>

                    <ul className="mt-4 md:mt-5 grid grid-cols-2 md:grid-cols-3 lg:flex lg:justify-between gap-x-4 md:gap-x-7 gap-y-3 text-sm">
                        {ALLOCATION_SECTORS.map((seg) => (
                            <li key={seg.label} className="min-w-0 flex items-center gap-2">
                                <span
                                    className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                                    style={{ backgroundColor: seg.color }}
                                    aria-hidden="true"
                                />
                                <span className="flex-1 md:flex-none text-muted truncate">
                                    {seg.label}
                                </span>
                                <span className="font-semibold tabular-nums">{seg.pct}%</span>
                            </li>
                        ))}
                    </ul>
                </section>
            </div>
        </div>
    );
};

export default TabHome;
