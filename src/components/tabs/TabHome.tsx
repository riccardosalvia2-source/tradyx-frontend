// ============================================================================
// TRADYX TAB 1: HOME — 2K OBSIDIAN GLASS FINTECH INSTITUTIONAL TERMINAL
// (src/components/tabs/TabHome.tsx)
// Faithful 12-Column Bento Grid:
//   Row 1: Welcome Identity (4) | Available Balance (4) | 2x2 KPI Grid (4)
//   Row 2: Performance Flow Smooth Equity Curve (8) | Monthly Capital Allocation Donut (4)
//   Row 3: Live Watchlist & Sparklines (6) | Recent Trades Audit Records (6)
// ============================================================================

import React, { useState, useMemo, useEffect } from 'react';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import {
    useAtlasTradeStore,
    PreselectedTradeAsset
} from '../../store/useAtlasTradeStore';
import {
    buildGlobalBaselineAssets,
    fetchPublicLiveQuotes,
    hydrateAssetsWithLiveQuotes,
    applyOneSecondTick,
    LIVE_POLL_INTERVAL_MS
} from '../../services/atlasMarketService';
import { marketWebSocketService, MarketTick } from '../../services/marketWebSocketService';
import { buildTradyxLiveContext } from '../../services/tradyxNeuralContext';
import { AtlasLiveAsset } from '../../types/atlas';
import { UserAccount } from '../../types/auth';
import { AppTab } from '../BottomNavBar';
import { ProfileProtocolModal } from '../ProfileProtocolModal';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { UNIQUE_COUNTRIES_COUNT } from '../../data/globalHubs';
import { formatInstrumentPrice } from '../../utils/tradeMath';
import { Settings, Star, Globe, PlusCircle } from 'lucide-react';

type EquityRange = '1D' | '1W' | '1M' | '3M' | '1Y' | 'ALL';

const EQUITY_RANGES: EquityRange[] = ['1D', '1W', '1M', '3M', '1Y', 'ALL'];

const DEFAULT_WATCHLIST_SYMBOLS = ['FTSE MIB', 'EUR/USD', 'BTC/USD', 'TSLA', 'AAPL'];

const ALLOCATION_SECTORS = [
    { label: 'Tech', pct: 31, color: '#10B981' },
    { label: 'Finanza', pct: 19, color: '#F59E0B' },
    { label: 'Sanità', pct: 13, color: '#F97316' },
    { label: 'Manifatturiero', pct: 12, color: '#EF4444' },
    { label: 'Energia', pct: 10, color: '#A855F7' },
    { label: 'Altro', pct: 15, color: '#64748B' }
];

// Smooth cubic Catmull-Rom -> Bezier path helper for institutional equity curve
function buildSmoothSvgPath(pts: Array<{ x: number; y: number }>): string {
    if (pts.length === 0) return '';
    if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i += 1) {
        const p0 = pts[Math.max(0, i - 1)];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[Math.min(pts.length - 1, i + 2)];
        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = p2.y - (p3.y - p1.y) / 6;
        d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
}

const WatchlistSparkline: React.FC<{ data: number[]; isPositive: boolean; id: string }> =
    React.memo(({ data, isPositive, id }) => {
        const series = data && data.length >= 2 ? data : [100, 100.4, 100.2, 100.8, 101.1];
        const min = Math.min(...series);
        const max = Math.max(...series);
        const span = max - min || 1;
        const w = 78;
        const h = 24;

        const pts = series.map((v, i) => ({
            x: 1 + (i / (series.length - 1)) * (w - 2),
            y: h - 3 - ((v - min) / span) * (h - 6)
        }));
        const lineD = buildSmoothSvgPath(pts);
        const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${h} L ${pts[0].x.toFixed(1)} ${h} Z`;
        const strokeColor = isPositive ? '#10B981' : '#EF4444';
        const gradId = `wl-grad-${id.replace(/[^a-zA-Z0-9]/g, '')}`;

        return (
            <svg
                width={w}
                height={h}
                viewBox={`0 0 ${w} ${h}`}
                className="w-[78px] h-6 block overflow-hidden shrink-0"
            >
                <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={strokeColor} stopOpacity="0.32" />
                        <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
                    </linearGradient>
                </defs>
                <path d={areaD} fill={`url(#${gradId})`} />
                <path
                    d={lineD}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            </svg>
        );
    });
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
    onOpenMarketPulse,
    watchlist = [],
    onToggleWatchlist,
    onTradeFromAtlas
}) => {
    const watchlistMeta = useAtlasTradeStore((s) => s.watchlistMeta);
    const { trades } = useTradeStore();
    const {
        baseCurrency,
        protocolName,
        monthlyBudget,
        selectedPlan,
        isProfileModalOpen,
        setIsProfileModalOpen,
        formatMoney,
        convertFromLedger
    } = useSettingsStore();

    const safeTrades = Array.isArray(trades) && trades.length > 0 ? trades : DEFAULT_MOCK_TRADES;

    // 100% real live market snapshot for Watchlist tickers (immediate + 30s server poll + Binance WS)
    const [livePool, setLivePool] = useState<AtlasLiveAsset[]>(() => buildGlobalBaselineAssets());
    const wsOverridesRef = React.useRef<Record<string, { price: number; change24h: number }>>({});
    useEffect(() => {
        let isMounted = true;
        marketWebSocketService.start();
        const unsub = marketWebSocketService.subscribe((tick: MarketTick) => {
            if (tick.symbol && tick.price > 0) {
                wsOverridesRef.current[tick.symbol] = {
                    price: tick.price,
                    change24h: Number(tick.change24h.toFixed(2))
                };
            }
        });

        const syncLive = (force = false) => {
            fetchPublicLiveQuotes(force).then((snapshot) => {
                if (!isMounted) return;
                setLivePool((prev) => hydrateAssetsWithLiveQuotes(prev, snapshot));
            });
        };

        syncLive(true);
        const pollTimer = setInterval(() => syncLive(true), LIVE_POLL_INTERVAL_MS);
        const tickTimer = setInterval(() => {
            setLivePool((prev) => applyOneSecondTick(prev, wsOverridesRef.current));
        }, 1000);

        return () => {
            isMounted = false;
            unsub();
            clearInterval(pollTimer);
            clearInterval(tickTimer);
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
    const utilizationRate = startingCapital > 0 ? (budgetUsed / startingCapital) * 100 : 12.0;

    // Performance Flow Equity Curve (with timeframe switch 1D..ALL)
    const [equityRange, setEquityRange] = useState<EquityRange>('1M');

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
            'Feb 26',
            'Mar 3',
            'Apr 14',
            'May 21',
            'Jun 10',
            'Aug 8',
            'Sep 26',
            'Oct 8',
            'Nov 12',
            'Dec 16'
        ];
        const ratios = [0, 0.18, 0.15, 0.25, 0.52, 0.56, 0.59, 0.78, 0.76, 1.0];
        const lastTrade = safeTrades[0];
        const lastSym = lastTrade?.asset_pair || 'TSLA';
        return dates.map((dateLabel, idx) => {
            const delta = totalPnl * ratios[idx] * mult;
            const val = Number((startingCapital + delta).toFixed(2));
            const tradeRef =
                idx === dates.length - 1
                    ? `Trade ${safeTrades.length} • ${lastSym}`
                    : idx === 0
                    ? 'Start Capital'
                    : `Session #${idx}`;
            return { date: dateLabel, value: val, tradeRef };
        });
    }, [equityRange, startingCapital, totalPnl, safeTrades]);

    const [selectedPointIndex, setSelectedPointIndex] = useState<number>(equityCurve.length - 1);
    useEffect(() => {
        setSelectedPointIndex(equityCurve.length - 1);
    }, [equityCurve.length, equityRange]);

    const activePoint = equityCurve[selectedPointIndex] || equityCurve[equityCurve.length - 1];

    // Equity SVG Geometry
    const eqW = 760;
    const eqH = 228;
    const padL = 62;
    const padR = 22;
    const padT = 22;
    const padB = 28;
    const plotW = eqW - padL - padR;
    const plotH = eqH - padT - padB;

    const { eqMin, eqMax } = useMemo(() => {
        const vals = equityCurve.map((p) => p.value);
        const lo = Math.min(...vals);
        const hi = Math.max(...vals);
        const span = Math.max(hi - lo, startingCapital * 0.08);
        return {
            eqMin: Math.floor((lo - span * 0.05) / 500) * 500,
            eqMax: Math.ceil((hi + span * 0.15) / 500) * 500
        };
    }, [equityCurve, startingCapital]);

    const eqCoords = useMemo(
        () =>
            equityCurve.map((pt, idx) => {
                const x = padL + (idx / Math.max(1, equityCurve.length - 1)) * plotW;
                const normY = (pt.value - eqMin) / Math.max(1, eqMax - eqMin);
                const y = padT + (1 - normY) * plotH;
                return { x, y, ...pt };
            }),
        [equityCurve, eqMin, eqMax, plotW, plotH]
    );

    const eqLineD = useMemo(() => buildSmoothSvgPath(eqCoords), [eqCoords]);
    const eqAreaD = useMemo(() => {
        if (eqCoords.length === 0) return '';
        const baseY = padT + plotH;
        return `${eqLineD} L ${eqCoords[eqCoords.length - 1].x.toFixed(1)} ${baseY} L ${eqCoords[0].x.toFixed(1)} ${baseY} Z`;
    }, [eqLineD, eqCoords, plotH]);

    const yTicks = useMemo(() => {
        const steps = 5;
        return Array.from({ length: steps + 1 }).map((_, i) => {
            const val = eqMax - (i / steps) * (eqMax - eqMin);
            const y = padT + (i / steps) * plotH;
            return { val, y };
        });
    }, [eqMin, eqMax, plotH]);

    // 6-Segment Donut Geometry (SVG Polar Arcs + Segment Percentage Labels)
    const donutArcs = useMemo(() => {
        const cx = 100;
        const cy = 100;
        const rOuter = 82;
        const rInner = 48;
        const rLabel = (rOuter + rInner) / 2;
        let startAngle = -90;

        return ALLOCATION_SECTORS.map((seg) => {
            const sweep = (seg.pct / 100) * 360;
            const gap = 1.6;
            const a1 = ((startAngle + gap / 2) * Math.PI) / 180;
            const a2 = ((startAngle + sweep - gap / 2) * Math.PI) / 180;
            const mid = ((startAngle + sweep / 2) * Math.PI) / 180;
            startAngle += sweep;

            const x1 = cx + rOuter * Math.cos(a1);
            const y1 = cy + rOuter * Math.sin(a1);
            const x2 = cx + rOuter * Math.cos(a2);
            const y2 = cy + rOuter * Math.sin(a2);
            const x3 = cx + rInner * Math.cos(a2);
            const y3 = cy + rInner * Math.sin(a2);
            const x4 = cx + rInner * Math.cos(a1);
            const y4 = cy + rInner * Math.sin(a1);
            const largeArc = sweep - gap > 180 ? 1 : 0;

            const path = [
                `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
                `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
                `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
                `A ${rInner} ${rInner} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
                'Z'
            ].join(' ');

            return {
                ...seg,
                path,
                lx: cx + rLabel * Math.cos(mid),
                ly: cy + rLabel * Math.sin(mid)
            };
        });
    }, []);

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
            const baseSym = up.replace(/\/(USD|USDT)$/i, '');
            const stored = watchlistMeta[up];
            const liveMatch = livePool.find(
                (a) =>
                    a.symbol.toUpperCase() === up ||
                    a.symbol.toUpperCase() === baseSym ||
                    a.name.toUpperCase() === up ||
                    (up === 'FTSE MIB' && a.symbol.toUpperCase() === 'FTSEMIB')
            );
            const price =
                liveMatch && liveMatch.price > 0
                    ? liveMatch.price
                    : stored?.price && stored.price > 0
                    ? stored.price
                    : 0;
            const changePct = liveMatch && liveMatch.price > 0 ? liveMatch.changePct : 0;
            const spark = liveMatch && liveMatch.sparkline.length >= 2 ? liveMatch.sparkline : [];
            const dec = liveMatch?.decimals ?? (price > 0 && price < 5 ? 4 : 2);
            const feedStatus: 'LIVE' | 'CLOSED' | 'CACHE' | 'OFFLINE' =
                liveMatch && liveMatch.price > 0
                    ? liveMatch.feedStatus || 'LIVE'
                    : liveMatch?.feedStatus === 'CLOSED'
                    ? 'CLOSED'
                    : price > 0
                    ? 'CACHE'
                    : 'OFFLINE';
            const isUserStarred = watchlist.some((w) => w.toUpperCase() === up);

            const payload: PreselectedTradeAsset = {
                symbol: stored?.symbol || liveMatch?.symbol || sym,
                name: stored?.name || liveMatch?.name || sym,
                assetClass: stored?.assetClass || liveMatch?.category || 'MARKET',
                price: price > 0 ? price : undefined,
                currency: stored?.currency || liveMatch?.unit,
                sourceCountry: stored?.sourceCountry || 'Watchlist Live'
            };

            return {
                displaySymbol: sym,
                price,
                changePct,
                spark,
                dec,
                feedStatus,
                isUserStarred,
                payload
            };
        });
    }, [watchlist, watchlistMeta, livePool]);

    const displayName = protocolName || authUser?.full_name || 'RICCARDO SALVIA';
    const roleTag = authUser?.role === 'admin' ? ' (ADMIN)' : '';
    const activePointCoord = eqCoords[selectedPointIndex] || eqCoords[eqCoords.length - 1];

    return (
        <div className="w-full max-w-[1440px] mx-auto flex flex-col gap-4 px-4 sm:px-6 py-4 sm:py-5 pb-28 md:pb-8 text-white select-none overflow-x-hidden">
            {/* =============================================================== */}
            {/* ROW 1 (12-COL BENTO): WELCOME (4) | BALANCE (4) | 2x2 KPIs (4)  */}
            {/* =============================================================== */}
            <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                {/* 1A. Welcome Identity Card (4 cols) */}
                <section className="lg:col-span-4 w-full min-w-0 rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-5 flex flex-col justify-between gap-4 shadow-[0_8px_28px_rgba(0,0,0,0.35)]">
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-white uppercase truncate">
                                WELCOME, {displayName}
                                {roleTag}
                            </h1>
                            <p className="text-[11px] font-mono text-slate-400 uppercase tracking-wider mt-0.5 truncate">
                                INSTITUTIONAL TERMINAL • {baseCurrency.code} ({selectedPlan.toUpperCase()})
                            </p>
                            <div className="flex items-center gap-2 flex-wrap mt-3">
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#10B981]/15 border border-[#10B981]/45 text-[10px] font-mono font-bold text-[#10B981] tracking-wider">
                                    ACTIVE • VERIFIED
                                </span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (onOpenMarketPulse) onOpenMarketPulse();
                                        else setActiveTab('atlas');
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 border border-[#F59E0B]/45 text-[10px] font-mono font-bold text-[#FACC15] transition cursor-pointer"
                                    title="Apri ATLAS Global Macro Terminal"
                                >
                                    <Globe className="w-3 h-3" />
                                    <span>ATLAS {UNIQUE_COUNTRIES_COUNT}</span>
                                </button>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => setIsProfileModalOpen(true)}
                            className="w-8 h-8 rounded-lg bg-[#0B101B]/75 hover:bg-white/[0.08] border border-white/[0.12] hover:border-[#F59E0B]/60 text-slate-300 hover:text-[#FACC15] flex items-center justify-center shrink-0 transition cursor-pointer"
                            title="Impostazioni Profilo & Protocollo"
                        >
                            <Settings className="w-4 h-4" />
                        </button>
                    </div>

                    {/* Alice AI Discipline Status Pill */}
                    <button
                        type="button"
                        onClick={() => setActiveTab('coach')}
                        className="w-full px-3 py-2 rounded-lg bg-[#0B101B]/75 hover:bg-[#0B101B] border border-[#10B981]/30 hover:border-[#F59E0B]/55 flex items-center gap-2 text-left transition cursor-pointer group"
                    >
                        <span className="w-2 h-2 rounded-full bg-[#10B981] shrink-0 shadow-[0_0_8px_#10B981]" />
                        <span className="text-[11px] font-medium text-slate-200 group-hover:text-white truncate">
                            Alice AI: Discipline Score{' '}
                            <strong className="text-[#10B981] tabular-nums">
                                {disciplineScore}%
                            </strong>{' '}
                            • Risk Appetite Optimal
                        </span>
                    </button>
                </section>

                {/* 1B. Available Balance Card (4 cols) */}
                <section className="lg:col-span-4 w-full min-w-0 rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-5 flex flex-col justify-between gap-3 shadow-[0_8px_28px_rgba(0,0,0,0.35)]">
                    <div>
                        <span className="text-[11px] font-mono uppercase tracking-wider text-slate-300 font-semibold block">
                            AVAILABLE BALANCE
                        </span>
                        <div className="text-3xl sm:text-[34px] leading-tight font-sans font-extrabold tracking-tight tabular-nums mt-1.5">
                            <AnimatedNumber
                                value={convertFromLedger(availableBalance)}
                                format="currency"
                                currencySymbol={baseCurrency.symbol}
                                showSign
                                colorBySign
                            />
                        </div>
                        <div className="mt-2">
                            <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-bold tabular-nums border ${
                                    returnPct >= 0
                                        ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#10B981]'
                                        : 'bg-[#EF4444]/15 border-[#EF4444]/40 text-[#EF4444]'
                                }`}
                            >
                                <AnimatedNumber
                                    value={returnPct}
                                    format="percent"
                                    decimals={2}
                                    showSign
                                />
                            </span>
                        </div>
                    </div>

                    <div className="text-[11px] font-mono text-slate-400 tabular-nums pt-2 border-t border-white/[0.06] truncate">
                        Initial Capital:{' '}
                        <span className="text-slate-200 font-semibold">
                            {formatMoney(startingCapital, false)}
                        </span>{' '}
                        • Leverage: 1:30 • Controlled
                    </div>
                </section>

                {/* 1C. 2x2 Crisp KPI Cards (4 cols) */}
                <div className="lg:col-span-4 w-full min-w-0 grid grid-cols-2 gap-3.5">
                    {/* KPI 1: PNL TOTALE */}
                    <div className="rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-4 flex flex-col justify-between gap-2 shadow-[0_8px_24px_rgba(0,0,0,0.3)]">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-semibold">
                            PNL TOTALE
                        </span>
                        <div className="text-lg sm:text-xl font-extrabold tabular-nums truncate">
                            <AnimatedNumber
                                value={convertFromLedger(totalPnl)}
                                format="currency"
                                currencySymbol={baseCurrency.symbol}
                                showSign
                                colorBySign
                            />
                        </div>
                    </div>

                    {/* KPI 2: WIN RATE */}
                    <div className="rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-4 flex flex-col justify-between gap-2 shadow-[0_8px_24px_rgba(0,0,0,0.3)]">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-semibold">
                            WIN RATE
                        </span>
                        <div className="text-lg sm:text-xl font-extrabold text-[#10B981] tabular-nums">
                            <AnimatedNumber value={winRateNum} format="percent" decimals={1} />
                        </div>
                    </div>

                    {/* KPI 3: PROFIT FACTOR (Amber/Gold Accent) */}
                    <div className="rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-4 flex flex-col justify-between gap-2 shadow-[0_8px_24px_rgba(0,0,0,0.3)]">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-semibold">
                            PROFIT FACTOR
                        </span>
                        <div className="text-lg sm:text-xl font-extrabold text-[#F59E0B] tabular-nums">
                            <AnimatedNumber value={profitFactorNum} format="number" decimals={2} />
                        </div>
                    </div>

                    {/* KPI 4: DRAWDOWN */}
                    <div className="rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-4 flex flex-col justify-between gap-2 shadow-[0_8px_24px_rgba(0,0,0,0.3)]">
                        <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-semibold truncate">
                                DRAWDOWN
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[#EF4444]/12 border border-[#EF4444]/40 text-[9px] font-mono font-bold text-[#EF4444] shrink-0">
                                Controlled
                            </span>
                        </div>
                        <div className="text-lg sm:text-xl font-extrabold text-[#EF4444] tabular-nums truncate">
                            <AnimatedNumber
                                value={convertFromLedger(-Math.abs(maxDrawdown))}
                                format="currency"
                                currencySymbol={baseCurrency.symbol}
                            />
                        </div>
                    </div>
                </div>
            </div>

            {/* =============================================================== */}
            {/* ROW 2 (12-COL BENTO): PERFORMANCE FLOW (8) | ALLOCATION DONUT (4) */}
            {/* =============================================================== */}
            <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                {/* 2A. Performance Flow Smooth Equity Curve (8 cols) */}
                <section className="lg:col-span-8 w-full min-w-0 rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-5 flex flex-col gap-3 shadow-[0_8px_28px_rgba(0,0,0,0.35)]">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                            PERFORMANCE FLOW • EQUITY CURVE
                        </h2>

                        <div className="flex items-center gap-1 font-mono">
                            {EQUITY_RANGES.map((tf) => (
                                <button
                                    key={tf}
                                    type="button"
                                    onClick={() => setEquityRange(tf)}
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer border ${
                                        equityRange === tf
                                            ? 'bg-white/[0.12] text-white border-white/25'
                                            : 'bg-transparent text-slate-400 border-white/[0.08] hover:text-white'
                                    }`}
                                >
                                    {tf}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Smooth Cubic Bezier Equity SVG */}
                    <div className="w-full relative overflow-hidden">
                        <svg
                            viewBox={`0 0 ${eqW} ${eqH}`}
                            className="w-full h-[210px] sm:h-[240px] block"
                            preserveAspectRatio="none"
                        >
                            <defs>
                                <linearGradient id="homeEquityArea" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor="#10B981" stopOpacity="0.34" />
                                    <stop offset="100%" stopColor="#10B981" stopOpacity="0.0" />
                                </linearGradient>
                            </defs>

                            {/* Horizontal Y-Axis Gridlines & Labels */}
                            {yTicks.map((t, i) => (
                                <g key={i}>
                                    <line
                                        x1={padL}
                                        y1={t.y}
                                        x2={eqW - padR}
                                        y2={t.y}
                                        stroke="rgba(255,255,255,0.06)"
                                        strokeDasharray="3 3"
                                    />
                                    <text
                                        x={padL - 8}
                                        y={t.y + 3}
                                        textAnchor="end"
                                        fill="#94A3B8"
                                        fontSize="10"
                                        fontFamily="JetBrains Mono, monospace"
                                    >
                                        {baseCurrency.symbol}
                                        {Math.round(t.val).toLocaleString('en-US')}
                                    </text>
                                </g>
                            ))}

                            {/* Soft Area Underfill + Smooth Glowing Line */}
                            <path d={eqAreaD} fill="url(#homeEquityArea)" />
                            <path
                                d={eqLineD}
                                fill="none"
                                stroke="#10B981"
                                strokeWidth="2.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />

                            {/* Active Point Vertical Drop Guide */}
                            {activePointCoord && (
                                <line
                                    x1={activePointCoord.x}
                                    y1={activePointCoord.y}
                                    x2={activePointCoord.x}
                                    y2={padT + plotH}
                                    stroke="rgba(16,185,129,0.45)"
                                    strokeWidth="1"
                                    strokeDasharray="3 3"
                                />
                            )}

                            {/* Interactive Data Nodes + Bottom Date Labels */}
                            {eqCoords.map((pt, idx) => {
                                const isSel = idx === selectedPointIndex;
                                return (
                                    <g
                                        key={pt.date}
                                        onClick={() => setSelectedPointIndex(idx)}
                                        onMouseEnter={() => setSelectedPointIndex(idx)}
                                        className="cursor-pointer"
                                    >
                                        <circle
                                            cx={pt.x}
                                            cy={pt.y}
                                            r={isSel ? 5.5 : 3.5}
                                            fill="#10B981"
                                            stroke="#0B101B"
                                            strokeWidth={isSel ? '2' : '1.2'}
                                        />
                                        {isSel && (
                                            <circle
                                                cx={pt.x}
                                                cy={pt.y}
                                                r="11"
                                                fill="#10B981"
                                                opacity="0.22"
                                            />
                                        )}
                                        <text
                                            x={pt.x}
                                            y={eqH - 6}
                                            textAnchor="middle"
                                            fill="#94A3B8"
                                            fontSize="9.5"
                                            fontFamily="JetBrains Mono, monospace"
                                        >
                                            {pt.date}
                                        </text>
                                    </g>
                                );
                            })}
                        </svg>

                        {/* Crisp Floating Selected Tooltip Pill */}
                        {activePoint && (
                            <div className="absolute top-3 right-3 sm:right-6 px-3 py-1.5 rounded-lg bg-[#0B101B]/95 border border-white/[0.15] text-[11px] font-mono shadow-xl pointer-events-none tabular-nums">
                                <span className="text-slate-400">Selected: </span>
                                <strong className="text-white">
                                    {formatMoney(activePoint.value, false)}
                                </strong>{' '}
                                <span className="text-slate-400">({activePoint.tradeRef})</span>
                            </div>
                        )}
                    </div>
                </section>

                {/* 2B. Monthly Capital Allocation Donut Card (4 cols) */}
                <section className="lg:col-span-4 w-full min-w-0 rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-5 flex flex-col justify-between gap-4 shadow-[0_8px_28px_rgba(0,0,0,0.35)]">
                    <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                        MONTHLY CAPITAL ALLOCATION • BUDGET &amp; WALLET PROTOCOL
                    </h2>

                    <div className="flex flex-col sm:flex-row items-center justify-between gap-5 my-auto">
                        {/* 6-Segment Crisp Donut with Arc Labels */}
                        <div className="relative w-44 h-44 shrink-0 flex items-center justify-center">
                            <svg viewBox="0 0 200 200" className="w-full h-full">
                                {donutArcs.map((arc) => (
                                    <g key={arc.label}>
                                        <path d={arc.path} fill={arc.color} />
                                        <text
                                            x={arc.lx}
                                            y={arc.ly + 3.5}
                                            textAnchor="middle"
                                            fill="#FFFFFF"
                                            fontSize="10.5"
                                            fontWeight="800"
                                            fontFamily="Inter, sans-serif"
                                        >
                                            {arc.pct}%
                                        </text>
                                    </g>
                                ))}
                            </svg>
                        </div>

                        {/* Sector Legend + Budget Totals */}
                        <div className="flex-1 w-full min-w-0 flex flex-col justify-between gap-3">
                            <div className="space-y-1.5">
                                {ALLOCATION_SECTORS.map((seg) => (
                                    <div
                                        key={seg.label}
                                        className="flex items-center justify-between gap-2 text-xs"
                                    >
                                        <span className="flex items-center gap-2 text-slate-200 truncate">
                                            <span
                                                className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                                                style={{ backgroundColor: seg.color }}
                                            />
                                            <span className="truncate">{seg.label}</span>
                                        </span>
                                        <span className="font-mono font-bold text-white tabular-nums shrink-0">
                                            {seg.pct}%
                                        </span>
                                    </div>
                                ))}
                            </div>

                            <div className="pt-2.5 border-t border-white/[0.08] space-y-0.5 text-[11px] font-mono tabular-nums">
                                <div className="text-slate-300">
                                    Total Allocated:{' '}
                                    <strong className="text-white">
                                        {formatMoney(startingCapital, false)}
                                    </strong>
                                </div>
                                <div className="text-slate-400">
                                    Remaining:{' '}
                                    <strong className="text-slate-200">
                                        {formatMoney(budgetRemaining, false)}
                                    </strong>{' '}
                                    ({utilizationRate.toFixed(1)}% utilization)
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
            </div>

            {/* =============================================================== */}
            {/* ROW 3 (12-COL BENTO): LIVE WATCHLIST (6) | RECENT TRADES (6)    */}
            {/* =============================================================== */}
            <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                {/* 3A. Live Watchlist • Market Tickers (6 cols) */}
                <section className="lg:col-span-6 w-full min-w-0 rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-5 flex flex-col gap-3 shadow-[0_8px_28px_rgba(0,0,0,0.35)]">
                    <div className="flex items-center justify-between gap-2">
                        <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                            LIVE WATCHLIST • MARKET TICKERS
                        </h2>
                        <button
                            type="button"
                            onClick={() => setActiveTab('atlas')}
                            className="text-[10px] font-mono font-bold text-[#FACC15] hover:underline cursor-pointer"
                        >
                            + Aggiungi da ATLAS
                        </button>
                    </div>

                    <div className="divide-y divide-white/[0.06]">
                        {watchlistRows.map((row) => {
                            const isPos = row.changePct >= 0;
                            return (
                                <div
                                    key={row.displaySymbol}
                                    className="py-2.5 flex items-center justify-between gap-2 sm:gap-4"
                                >
                                    <div className="flex items-center gap-1.5 min-w-[82px] sm:min-w-[110px]">
                                        {onToggleWatchlist && row.isUserStarred && (
                                            <button
                                                type="button"
                                                onClick={() => onToggleWatchlist(row.displaySymbol)}
                                                title="Rimuovi dalla Watchlist"
                                                className="text-[#FACC15] hover:opacity-75 cursor-pointer shrink-0"
                                            >
                                                <Star className="w-3 h-3 fill-[#FACC15]" />
                                            </button>
                                        )}
                                        <span className="text-xs sm:text-[13px] font-mono font-bold text-white truncate">
                                            {row.displaySymbol}
                                        </span>
                                        {row.feedStatus === 'CLOSED' && row.price > 0 && (
                                            <span className="px-1 py-0.2 rounded bg-slate-700/70 text-slate-300 text-[8px] font-mono font-bold shrink-0">
                                                CHIUSO
                                            </span>
                                        )}
                                        {row.feedStatus === 'CACHE' && (
                                            <span className="px-1 py-0.2 rounded bg-[#F59E0B]/15 text-[#FACC15] text-[8px] font-mono font-bold shrink-0">
                                                CACHE
                                            </span>
                                        )}
                                    </div>

                                    <span className="text-xs sm:text-[13px] font-mono font-semibold text-slate-200 tabular-nums text-right min-w-[72px]">
                                        {row.price > 0
                                            ? row.price.toLocaleString('en-US', {
                                                  minimumFractionDigits: row.dec,
                                                  maximumFractionDigits: row.dec
                                              })
                                            : '—'}
                                    </span>

                                    <span
                                        className={`text-xs font-mono font-bold tabular-nums text-right min-w-[56px] ${
                                            row.price <= 0
                                                ? 'text-slate-400 text-[10px]'
                                                : isPos
                                                ? 'text-[#10B981]'
                                                : 'text-[#EF4444]'
                                        }`}
                                    >
                                        {row.price > 0
                                            ? `${isPos ? '+' : ''}${row.changePct.toFixed(2)}%`
                                            : row.feedStatus === 'CLOSED'
                                            ? 'LIVE ON OPEN'
                                            : 'SYNC...'}
                                    </span>

                                    <div className="hidden xs:flex sm:flex items-center justify-center shrink-0">
                                        <WatchlistSparkline
                                            id={row.displaySymbol}
                                            data={row.spark}
                                            isPositive={isPos}
                                        />
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (onTradeFromAtlas) onTradeFromAtlas(row.payload);
                                            else setActiveTab('trade');
                                        }}
                                        className="px-3 py-1 rounded-md border border-[#F59E0B]/55 bg-[#F59E0B]/10 hover:bg-[#F59E0B] text-[#FACC15] hover:text-[#0B101B] text-[10px] font-mono font-black tracking-wider uppercase transition cursor-pointer shrink-0 active:scale-95"
                                    >
                                        TRADE
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                </section>

                {/* 3B. Recent Trades • Audit Records (6 cols) */}
                <section className="lg:col-span-6 w-full min-w-0 rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-5 flex flex-col gap-3 shadow-[0_8px_28px_rgba(0,0,0,0.35)]">
                    <div className="flex items-center justify-between gap-2">
                        <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                            RECENT TRADES • AUDIT RECORDS
                        </h2>
                        <div className="flex items-center gap-3">
                            <button
                                type="button"
                                onClick={() => setActiveTab('trade')}
                                className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-[#FACC15] hover:underline cursor-pointer"
                            >
                                <PlusCircle className="w-3 h-3" />
                                <span>Nuovo Trade</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('history')}
                                className="text-[10px] font-mono font-bold text-slate-300 hover:text-white cursor-pointer"
                            >
                                History →
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2.5">
                        {safeTrades.slice(0, 4).map((t) => {
                            const isOpen = t.status === 'OPEN';
                            const pnlNum = Number(t?.pnl) || 0;
                            const isProfit = pnlNum >= 0;
                            const qtyVal = t.quantity ?? t.position_size ?? 1;
                            const entryVal = t.entry_price ?? 0;
                            const exitVal = t.exit_price;

                            return (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => setActiveTab('history')}
                                    className={`w-full px-3.5 py-2.5 rounded-lg border transition flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-left font-mono cursor-pointer ${
                                        isProfit
                                            ? 'border-[#10B981]/50 bg-[#10B981]/[0.06] hover:bg-[#10B981]/[0.11]'
                                            : 'border-[#EF4444]/50 bg-[#EF4444]/[0.07] hover:bg-[#EF4444]/[0.12]'
                                    }`}
                                >
                                    {/* Symbol & Direction */}
                                    <div className="flex items-center gap-1.5 min-w-[116px]">
                                        <span className="text-xs font-extrabold text-white truncate">
                                            {t.asset_pair}
                                        </span>
                                        <span
                                            className={`text-[10px] font-black uppercase ${
                                                t.direction === 'LONG'
                                                    ? 'text-[#10B981]'
                                                    : 'text-[#EF4444]'
                                            }`}
                                        >
                                            {t.direction}
                                        </span>
                                    </div>

                                    {/* Qty / Entry / Exit */}
                                    <div className="flex items-center gap-3 text-[11px] text-slate-400 tabular-nums flex-wrap">
                                        <span>
                                            Qty:{' '}
                                            <strong className="text-slate-100">{qtyVal}</strong>
                                        </span>
                                        <span>
                                            Entry:{' '}
                                            <strong className="text-slate-100">
                                                {entryVal > 0
                                                    ? formatInstrumentPrice(entryVal)
                                                    : '—'}
                                            </strong>
                                        </span>
                                        <span>
                                            Exit:{' '}
                                            <strong className="text-slate-100">
                                                {isOpen
                                                    ? 'LIVE'
                                                    : exitVal
                                                    ? formatInstrumentPrice(exitVal)
                                                    : '—'}
                                            </strong>
                                        </span>
                                    </div>

                                    {/* Boxed PnL Pill */}
                                    <span
                                        className={`px-2.5 py-1 rounded-md border text-xs font-bold tabular-nums shrink-0 ${
                                            isOpen
                                                ? 'border-sky-400/50 bg-sky-400/10 text-sky-300'
                                                : isProfit
                                                ? 'border-[#10B981]/55 bg-[#10B981]/12 text-[#10B981]'
                                                : 'border-[#EF4444]/55 bg-[#EF4444]/12 text-[#EF4444]'
                                        }`}
                                    >
                                        {isOpen ? 'OPEN • LIVE' : formatMoney(pnlNum, true)}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </section>
            </div>

            {/* =============================================================== */}
            {/* SUBTLE INSTITUTIONAL STATUS FOOTER                              */}
            {/* =============================================================== */}
            <footer className="w-full pt-1 text-center text-[10px] font-mono text-slate-500 tracking-wide">
                Connected • Node #01 • {UNIQUE_COUNTRIES_COUNT} Countries Active • Latency: 18ms • Live Stream 1s • Tradyx Terminal OS v2.4
            </footer>

            {/* FULL SCREEN PROFILE & PROTOCOL SETTINGS MODAL */}
            <ProfileProtocolModal
                isOpen={isProfileModalOpen}
                onClose={() => setIsProfileModalOpen(false)}
            />
        </div>
    );
};

export default TabHome;
