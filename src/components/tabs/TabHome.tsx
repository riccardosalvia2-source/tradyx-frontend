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
import { EquityChart, Sparkline } from '../ui/EquityChart';
import {
    AssetIcon,
    BarPart,
    Card,
    CARD_BUTTON,
    CardTitle,
    DirectionTag,
    fitText,
    formatDecimal,
    formatPct,
    HeroCard,
    HeroChip,
    Meter,
    Page,
    PageHeader,
    PRIMARY_BUTTON,
    Segmented,
    signTone,
    SplitBar,
    StatTile,
    Swatch,
    TEXT_LINK
} from '../ui/kit';
import { buildBalanceCurve, buildEquityCurve, EQUITY_RANGES, EquityRange } from '../../lib/equity';
import { computeDisciplineScore, disciplineNote } from '../../lib/discipline';
import { formatInstrumentPrice } from '../../utils/tradeMath';
import { Plus, Scale, Star, Target, TrendingDown, TrendingUp } from 'lucide-react';

const DEFAULT_WATCHLIST_SYMBOLS = ['FTSE MIB', 'EUR/USD', 'BTC/USD', 'TSLA', 'AAPL'];

const ALLOCATION_SECTORS: BarPart[] = [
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
    const drawdown = useMemo(
        () => buildEquityCurve(safeTrades, startingCapital),
        [safeTrades, startingCapital]
    );

    // Same discipline score as the Coach section
    const disciplineScore = useMemo(
        () => computeDisciplineScore(safeTrades, buildTradyxLiveContext().biasTelemetry),
        [safeTrades]
    );

    // Monthly Capital Allocation
    const budgetUsed = Math.min(startingCapital, Math.round(startingCapital * 0.12));
    const budgetRemaining = Math.max(0, startingCapital - budgetUsed);

    // Balance curve from the real trades of the chosen range, in the shown currency
    const [equityRange, setEquityRange] = useState<EquityRange>('ALL');
    const equityCurve = useMemo(
        () =>
            buildBalanceCurve(safeTrades, startingCapital, equityRange).points.map((p) => ({
                ...p,
                equity: convertFromLedger(p.equity)
            })),
        // baseCurrency and fxRates: convertFromLedger reads them from the store
        [safeTrades, startingCapital, equityRange, convertFromLedger, baseCurrency, fxRates]
    );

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
    const shortMoney = (amount: number, includeSign = true) =>
        formatCurrencyAmount(convertFromLedger(amount), baseCurrency, includeSign, 0);
    const closedCount = safeTrades.filter((t) => t.status !== 'OPEN').length;
    const lostCount = safeTrades.filter((t) => (Number(t?.pnl) || 0) < 0).length;

    return (
        <Page>
            {/* 1. Greeting */}
            <PageHeader
                title={firstName ? `Ciao, ${firstName}` : 'Ciao'}
                subtitle={`Piano ${planName}, account verificato`}
            >
                <button
                    type="button"
                    onClick={() => setActiveTab('trade')}
                    className={PRIMARY_BUTTON}
                >
                    <Plus className="w-[18px] h-[18px]" aria-hidden="true" />
                    Nuovo trade
                </button>
            </PageHeader>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-5">
                {/* 2. Balance and line */}
                <HeroCard aria-label="Saldo disponibile" className="lg:col-span-2 flex flex-col">
                    <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] md:items-start gap-x-3">
                        <div className="min-w-0 [container-type:inline-size]">
                            <h2 className="text-sm hero-muted">Saldo disponibile</h2>
                            <div
                                className="mt-1 font-semibold tracking-[-0.04em] leading-[1.12] whitespace-nowrap"
                                style={fitText(balanceText, 56)}
                            >
                                <AnimatedNumber
                                    value={convertFromLedger(availableBalance)}
                                    format="currency"
                                />
                            </div>
                        </div>

                        <p className="mt-2 md:row-start-2 md:col-span-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[14.5px] hero-muted">
                            <HeroChip>{formatPct(returnPct, 2)}</HeroChip>
                            <span>da {formatMoney(startingCapital, false)} iniziali, leva 1:30</span>
                        </p>

                        <Segmented<EquityRange>
                            on="hero"
                            label="Periodo del grafico"
                            options={EQUITY_RANGES}
                            value={equityRange}
                            onChange={setEquityRange}
                            className="mt-4 md:mt-0 md:row-start-1 md:col-start-2"
                        />
                    </div>

                    <div className="mt-4 h-[200px] md:h-auto md:min-h-[262px] md:flex-1">
                        <EquityChart
                            onHero
                            points={equityCurve}
                            minSpan={convertFromLedger(startingCapital * 0.08)}
                            formatValue={(v) => formatCurrencyAmount(v, baseCurrency)}
                        />
                    </div>
                </HeroCard>

                {/* 3. Figures and discipline */}
                <div className="grid grid-cols-2 lg:grid-rows-[1fr_1fr_auto] gap-3 md:gap-5 min-w-0">
                    <StatTile
                        label="P&L totale"
                        value={shortMoney(totalPnl)}
                        note={`${closedCount} trade chiusi`}
                        icon={TrendingUp}
                        tone="teal"
                    />
                    <StatTile
                        label="Win rate"
                        value={formatPct(winRateNum, 1, false)}
                        note={`${winningTrades} vinti, ${lostCount} persi`}
                        icon={Target}
                        tone="violet"
                    />
                    <StatTile
                        label="Profit factor"
                        value={grossLoss > 0 ? formatDecimal(profitFactorNum) : grossProfit > 0 ? '∞' : '0,00'}
                        note={
                            grossLoss === 0 || profitFactorNum >= 2
                                ? 'Ottimale'
                                : profitFactorNum >= 1
                                ? 'Positivo'
                                : 'Sotto parità'
                        }
                        icon={Scale}
                        tone="blue"
                    />
                    <StatTile
                        label="Drawdown"
                        value={shortMoney(-drawdown.maxDrawdownAmt, false)}
                        note={`${formatPct(-drawdown.maxDrawdownPct)} dal picco`}
                        icon={TrendingDown}
                        tone="rose"
                    />

                    <Card className="col-span-2 md:!px-[22px] md:!py-5">
                        <div className="flex items-center justify-between gap-3">
                            <CardTitle>Disciplina</CardTitle>
                            <span className="text-xl font-semibold tabular-nums">
                                {disciplineScore}%
                            </span>
                        </div>
                        <Meter
                            pct={disciplineScore}
                            color="linear-gradient(90deg, rgb(var(--blue)), rgb(var(--teal)))"
                            className="my-3"
                        />
                        <div className="flex items-center justify-between gap-3">
                            <p className="text-sm text-muted">{disciplineNote(disciplineScore)}</p>
                            <button
                                type="button"
                                onClick={() => setActiveTab('coach')}
                                className={TEXT_LINK}
                            >
                                Apri Coach
                            </button>
                        </div>
                    </Card>
                </div>
            </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 md:gap-5">
                    {/* 4. Watchlist */}
                    <Card>
                        <div className="mb-2 flex items-center justify-between gap-3">
                            <CardTitle>Watchlist</CardTitle>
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
                                        className="min-h-[62px] py-2 flex items-center gap-2.5 md:gap-3.5"
                                    >
                                        <AssetIcon symbol={row.displaySymbol} />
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

                                        <div className="hidden sm:block w-[72px] shrink-0">
                                            {row.spark.length >= 2 && (
                                                <Sparkline
                                                    data={row.spark}
                                                    color={`rgb(var(--${row.changePct >= 0 ? 'positive' : 'negative'}))`}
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
                                                            : signTone(row.changePct)
                                                    }`}
                                                >
                                                    {formatPct(row.changePct, 2)}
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
                                            className={`${CARD_BUTTON} md:!h-9 !text-link shrink-0`}
                                        >
                                            Trade
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>

                    {/* 5. Latest trades */}
                    <Card>
                        <div className="mb-2 flex items-center justify-between gap-3">
                            <CardTitle>Ultimi trade</CardTitle>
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
                                return (
                                    <li key={t.id}>
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab('history')}
                                            className="w-full min-h-[62px] py-2 flex items-center gap-2.5 md:gap-3.5 text-left cursor-pointer group"
                                        >
                                            <AssetIcon symbol={t.asset_pair} />
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-[15px] font-medium truncate group-hover:underline underline-offset-4">
                                                    {t.asset_pair}
                                                </span>
                                                <span className="block text-[13px] text-muted truncate">
                                                    Quantità{' '}
                                                    {qtyVal.toLocaleString('it-IT', {
                                                        maximumFractionDigits: 8
                                                    })}
                                                </span>
                                            </span>
                                            <DirectionTag direction={t.direction} />
                                            <span className="hidden md:block lg:hidden xl:block w-[112px] xl:w-[130px] text-right tabular-nums shrink-0">
                                                <span className="block text-[15px]">
                                                    {formatInstrumentPrice(t.entry_price || null)}
                                                </span>
                                                <span className="block text-[13px] text-muted">
                                                    {isOpen
                                                        ? 'in corso'
                                                        : `uscita ${formatInstrumentPrice(t.exit_price || null)}`}
                                                </span>
                                            </span>
                                            <span
                                                className={`min-w-[88px] md:min-w-[112px] text-right text-[15px] font-medium tabular-nums shrink-0 ${
                                                    isOpen ? 'text-text' : signTone(pnlNum)
                                                }`}
                                            >
                                                {isOpen ? 'Aperto' : formatMoney(pnlNum, true)}
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>
                </div>

                {/* 6. Monthly allocation */}
                <Card>
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-0.5 md:gap-3">
                        <CardTitle>Allocazione mensile</CardTitle>
                        <p className="text-sm text-muted tabular-nums">
                            <span className="font-semibold text-text">
                                {formatMoney(budgetRemaining, false)}
                            </span>{' '}
                            disponibili su {formatMoney(startingCapital, false)}
                        </p>
                    </div>

                    <SplitBar parts={ALLOCATION_SECTORS} className="mt-3" />

                    <ul className="mt-4 md:mt-5 grid grid-cols-2 md:grid-cols-3 lg:flex lg:justify-between gap-x-4 md:gap-x-7 gap-y-3 text-sm">
                        {ALLOCATION_SECTORS.map((seg) => (
                            <li key={seg.label} className="min-w-0 flex items-center gap-2">
                                <Swatch color={seg.color} />
                                <span className="flex-1 md:flex-none text-muted truncate">
                                    {seg.label}
                                </span>
                                <span className="font-semibold tabular-nums">{seg.pct}%</span>
                            </li>
                        ))}
                    </ul>
                </Card>
        </Page>
    );
};

export default TabHome;
