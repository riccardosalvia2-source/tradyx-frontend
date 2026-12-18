// ============================================================================
// TRADYX MOBILE TAB 1: HOME (Institutional Equity Terminal)
// Calibrated Dark Fintech Aesthetic (#10B981 Emerald, #DC2626 Crimson, #2563EB Navy)
// ============================================================================

import React, { useState } from 'react';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import {
    useAtlasTradeStore,
    PreselectedTradeAsset
} from '../../store/useAtlasTradeStore';
import { buildGlobalBaselineAssets } from '../../services/atlasMarketService';
import { UserAccount } from '../../types/auth';
import { AppTab } from '../BottomNavBar';
import { ProfileProtocolModal } from '../ProfileProtocolModal';
import { GlowCard } from '../ui/GlowCard';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { GLOBAL_HUBS, UNIQUE_COUNTRIES_COUNT } from '../../data/globalHubs';
import { 
    TrendingUp, 
    TrendingDown, 
    PlusCircle, 
    BrainCircuit, 
    ShieldCheck, 
    Activity, 
    ArrowUpRight, 
    ArrowDownRight, 
    CheckCircle2, 
    Layers, 
    BarChart3, 
    Sparkles, 
    Clock, 
    ChevronRight,
    Lock,
    Settings,
    Coins,
    Globe,
    Star
} from 'lucide-react';

const HOME_BASELINE_ASSETS = buildGlobalBaselineAssets();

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
        reinvestProfits, 
        selectedPlan,
        isProfileModalOpen, 
        setIsProfileModalOpen,
        formatMoney 
    } = useSettingsStore();

    const safeTrades = Array.isArray(trades) && trades.length > 0 ? trades : DEFAULT_MOCK_TRADES;

    // Financial calculations
    const totalPnl = safeTrades.reduce((acc, t) => acc + (Number(t?.pnl) || 0), 0);
    const startingCapital = monthlyBudget || 10000;
    const availableBalance = startingCapital + totalPnl;
    const isProfitable = totalPnl >= 0;

    const winningTrades = safeTrades.filter(t => (Number(t?.pnl) || 0) > 0).length;
    const totalTradeCount = safeTrades.length;
    const winRate = totalTradeCount > 0 ? ((winningTrades / totalTradeCount) * 100).toFixed(1) : '60.0';

    // Risk metrics
    const grossProfit = safeTrades.filter(t => (Number(t?.pnl) || 0) > 0).reduce((acc, t) => acc + Number(t.pnl), 0);
    const grossLoss = Math.abs(safeTrades.filter(t => (Number(t?.pnl) || 0) < 0).reduce((acc, t) => acc + Number(t.pnl), 0));
    const profitFactor = grossLoss > 0 ? (grossProfit / grossLoss).toFixed(2) : '5.50';
    const maxDrawdown = 520.00;

    // Monthly Allocation budget
    const budgetUsed = Math.min(startingCapital, 1200);
    const budgetRemaining = Math.max(0, startingCapital - budgetUsed);
    const utilizationRate = ((budgetUsed / startingCapital) * 100).toFixed(1);

    // Dynamic equity curve data points for Performance Flow
    const equityCurve = [
        { label: 'Start', value: 10000 },
        { label: 'Trade 1 (BTC)', value: 13735 },
        { label: 'Trade 2 (ETH)', value: 13315 },
        { label: 'Trade 3 (SOL)', value: 14595 },
        { label: 'Trade 4 (AAPL)', value: 14975 },
        { label: 'Trade 5 (TSLA)', value: 14425 },
    ];

    const [selectedPointIndex, setSelectedPointIndex] = useState<number>(equityCurve.length - 1);
    const activePoint = equityCurve[selectedPointIndex];

    // SVG coordinate calculations for responsive chart
    const minEquity = 9000;
    const maxEquity = 16000;
    const chartHeight = 120;
    const chartWidth = 320;

    const pointsCoordinates = equityCurve.map((pt, idx) => {
        const x = (idx / (equityCurve.length - 1)) * (chartWidth - 20) + 10;
        const normalizedY = (pt.value - minEquity) / (maxEquity - minEquity);
        const y = chartHeight - normalizedY * (chartHeight - 20) - 10;
        return { x, y, ...pt };
    });

    const pathD = pointsCoordinates.reduce((acc, pt, idx) => {
        return idx === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`;
    }, '');

    const areaD = `${pathD} L ${pointsCoordinates[pointsCoordinates.length - 1].x} ${chartHeight} L ${pointsCoordinates[0].x} ${chartHeight} Z`;

    const displayName = protocolName || authUser?.full_name || 'RICCARDO SALVIA';
    const displayInitial = displayName ? displayName.charAt(0).toUpperCase() : 'T';

    return (
        <div className="w-full max-w-[1440px] mx-auto flex flex-col gap-5 px-4 sm:px-6 py-4 sm:py-6 pb-28 md:pb-12 text-white select-none overflow-x-hidden">
            
            {/* 1. ROW 1 (BENTO 12-COL): WELCOME + ATLAS LAUNCHER (5 COLS) | AVAILABLE BALANCE + 4 KPI (7 COLS) */}
            <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-5 w-full min-w-0 flex flex-col gap-4">
                    <header className="w-full flex items-center justify-between p-4 sm:p-5 rounded-2xl glass-header">
                        <div className="flex items-center gap-3 min-w-0">
                            <button
                                type="button"
                                onClick={() => setIsProfileModalOpen(true)}
                                className="relative group cursor-pointer focus:outline-none shrink-0"
                                title="Apri Profile & Protocol Settings"
                            >
                                <div className="absolute -inset-0.5 rounded-full bg-gradient-to-tr from-[#10B981] to-[#2563EB] opacity-60 group-hover:opacity-100 blur-[2px] transition duration-300" />
                                <div className="relative w-11 h-11 rounded-full bg-[#111318] border border-[#10B981]/50 flex items-center justify-center shadow-md transition-transform group-hover:scale-105 active:scale-95">
                                    <span className="font-sans font-black text-base text-[#10B981]">
                                        {displayInitial}
                                    </span>
                                </div>
                                <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#10B981] border-2 border-[#08090C]" />
                            </button>

                            <div className="flex flex-col text-left min-w-0">
                                <div className="flex items-center gap-1.5">
                                    <span className="text-[10px] font-mono text-[#9CA3AF] tracking-wider uppercase font-semibold">
                                        INSTITUTIONAL TERMINAL
                                    </span>
                                    <span className="px-1.5 py-0.2 rounded text-[8px] font-mono font-bold bg-[#10B981]/15 text-[#10B981]">
                                        {baseCurrency.code} ({baseCurrency.symbol})
                                    </span>
                                </div>
                                <h1 className="text-sm sm:text-base font-extrabold text-white tracking-tight truncate uppercase">
                                    WELCOME, {displayName}
                                </h1>
                            </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                            <button
                                type="button"
                                onClick={() => {
                                    if (onOpenMarketPulse) onOpenMarketPulse();
                                    else setActiveTab('atlas');
                                }}
                                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#121620]/90 hover:bg-[#161B28] border border-[#10B981]/40 hover:border-[#10B981]/80 text-[10px] font-mono transition-all cursor-pointer group shadow-sm active:scale-95"
                                title="ATLAS - Global Macro & Market Intelligence"
                            >
                                <div className="relative flex items-center justify-center">
                                    <Globe className="w-3.5 h-3.5 text-[#10B981]" />
                                    <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[#10B981] animate-ping" />
                                </div>
                                <span className="text-slate-200 group-hover:text-white font-bold hidden xs:inline sm:inline">ATLAS</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setIsProfileModalOpen(true)}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-subcard hover:border-[#10B981]/40 text-[10px] font-mono transition-all cursor-pointer group"
                            >
                                <Settings className="w-3.5 h-3.5 text-[#9CA3AF] group-hover:text-[#10B981] transition-transform group-hover:rotate-45" />
                                <span className="text-[#10B981] font-bold">{selectedPlan.toUpperCase()}</span>
                            </button>
                        </div>
                    </header>

                    {/* ATLAS Global Macro Launcher Card */}
                    <GlowCard
                        variant="emerald"
                        onClick={() => setActiveTab('atlas')}
                        className="p-5 flex items-center cursor-pointer active:scale-[0.99] transition-transform"
                    >
                        <div className="w-full flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3.5 min-w-0">
                                <div className="relative w-12 h-12 flex items-center justify-center shrink-0">
                                    <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#064E3B] via-[#0F172A] to-[#030612] border border-[#10B981]/40 flex items-center justify-center shadow-[0_0_20px_rgba(16,185,129,0.25)]">
                                        <Globe className="w-5 h-5 text-[#10B981]" />
                                    </div>
                                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#FACC15] shadow-[0_0_8px_#FACC15] animate-pulse" />
                                </div>
                                <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-xs sm:text-sm font-mono font-black text-white uppercase tracking-tight">
                                            ATLAS • GLOBAL MACRO
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded text-[8px] font-mono font-bold bg-[#10B981]/20 text-[#10B981] border border-[#10B981]/35">
                                            {UNIQUE_COUNTRIES_COUNT} PAESI · {GLOBAL_HUBS.length} HUB
                                        </span>
                                    </div>
                                    <span className="text-[11px] text-[#9CA3AF] font-mono block mt-1">
                                        Globo 3D notturno, mercati live 1s, news AI e ordini inline
                                    </span>
                                </div>
                            </div>
                            <ChevronRight className="w-5 h-5 text-[#10B981] shrink-0" />
                        </div>
                    </GlowCard>
                </div>

                {/* Right 7 cols: Main Available Balance & 4 Key KPIs */}
                <div className="lg:col-span-7 w-full min-w-0">
                    <GlowCard variant="amber" className="p-5 sm:p-6">
                <div className="absolute top-0 right-0 w-44 h-44 bg-[#10B981]/5 blur-[60px] rounded-full pointer-events-none" />
                <div className="absolute bottom-0 left-0 w-36 h-36 bg-[#2563EB]/10 blur-[50px] rounded-full pointer-events-none" />

                <div className="relative z-10 space-y-3">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-mono uppercase tracking-wider text-[#9CA3AF] font-bold">
                                AVAILABLE BALANCE
                            </span>
                            {reinvestProfits && (
                                <span className="px-1.5 py-0.5 rounded text-[8px] font-mono bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30">
                                    COMPOUND
                                </span>
                            )}
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30 flex items-center gap-1 tabular-nums">
                            <ArrowUpRight className="w-3 h-3" />
                            <AnimatedNumber value={44.25} format="percent" decimals={2} showSign />
                        </span>
                    </div>

                    {/* Big figures formatted dynamically with baseCurrency */}
                    <div className="space-y-0.5">
                        <div className="text-3xl sm:text-4xl font-sans font-black tracking-tight break-words tabular-nums">
                            <AnimatedNumber
                                value={availableBalance}
                                format="currency"
                                currencySymbol={baseCurrency.symbol}
                                showSign
                                colorBySign
                            />
                        </div>
                        <div className="text-xs text-[#9CA3AF] font-mono flex items-center gap-1.5 pt-1">
                            <span>Initial Capital:</span>
                            <span className="text-slate-200 font-semibold tabular-nums">
                                <AnimatedNumber
                                    value={startingCapital}
                                    format="currency"
                                    currencySymbol={baseCurrency.symbol}
                                />
                            </span>
                        </div>
                    </div>

                    {/* MINI METRICHE AFFIANCATE RESPONSIVE */}
                    <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/[0.08] font-mono">
                        <div className="p-2 sm:p-2.5 rounded-xl glass-subcard flex flex-col justify-center min-w-0">
                            <span className="text-[9px] sm:text-[10px] text-[#9CA3AF] uppercase tracking-tight">PNL TOTALE</span>
                            <span className="text-xs sm:text-sm font-extrabold truncate">
                                <AnimatedNumber
                                    value={totalPnl}
                                    format="currency"
                                    currencySymbol={baseCurrency.symbol}
                                    showSign
                                    colorBySign
                                />
                            </span>
                        </div>
                        <div className="p-2 sm:p-2.5 rounded-xl glass-subcard flex flex-col justify-center text-center min-w-0">
                            <span className="text-[9px] sm:text-[10px] text-[#9CA3AF] uppercase tracking-tight">TRADE TOTALI</span>
                            <span className="text-xs sm:text-sm font-extrabold text-white">
                                <AnimatedNumber value={totalTradeCount} format="integer" />
                            </span>
                        </div>
                        <div className="p-2 sm:p-2.5 rounded-xl glass-subcard flex flex-col justify-center text-right min-w-0">
                            <span className="text-[9px] sm:text-[10px] text-[#9CA3AF] uppercase tracking-tight">WIN RATE</span>
                            <span className="text-xs sm:text-sm font-extrabold text-[#10B981]">
                                <AnimatedNumber value={Number(winRate) || 0} format="percent" decimals={1} />
                            </span>
                        </div>
                    </div>

                    {/* METRICHE DI RISCHIO: PROFIT FACTOR & DRAWDOWN */}
                    <div className="grid grid-cols-2 gap-2 pt-1 font-mono">
                        <div className="p-2 sm:p-2.5 rounded-xl glass-subcard flex items-center justify-between gap-1 min-w-0">
                            <div className="flex flex-col min-w-0">
                                <span className="text-[9px] sm:text-[10px] text-[#9CA3AF] uppercase">PROFIT FACTOR</span>
                                <span className="text-xs sm:text-sm font-black text-[#10B981]">
                                    <AnimatedNumber value={Number(profitFactor) || 5.5} format="number" decimals={2} />
                                </span>
                            </div>
                            <span className="px-1.5 py-0.5 rounded text-[8px] font-bold bg-[#2563EB] text-white shrink-0">
                                HIGH EDGE
                            </span>
                        </div>

                        <div className="p-2 sm:p-2.5 rounded-xl glass-subcard flex items-center justify-between gap-1 min-w-0">
                            <div className="flex flex-col min-w-0">
                                <span className="text-[9px] sm:text-[10px] text-[#9CA3AF] uppercase">DRAWDOWN</span>
                                <span className="text-xs sm:text-sm font-black text-[#EF4444]">
                                    <AnimatedNumber
                                        value={-Math.abs(maxDrawdown)}
                                        format="currency"
                                        currencySymbol={baseCurrency.symbol}
                                    />
                                </span>
                            </div>
                            <span className="px-1.5 py-0.5 rounded text-[8px] font-bold bg-[#EF4444]/20 text-[#EF4444] border border-[#EF4444]/30 shrink-0">
                                CONTROLLED
                            </span>
                        </div>
                    </div>
                </div>
            </GlowCard>
                </div>
            </div>

            {/* 2. ROW 2 (BENTO 12-COL): PERFORMANCE FLOW (8 COLS) + MONTHLY CAPITAL ALLOCATION DONUT (4 COLS) */}
            <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left 8 cols: Performance Flow Institutional Chart */}
                <GlowCard className="lg:col-span-8 w-full min-w-0 p-5 sm:p-6">
                    <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs sm:text-sm font-mono font-bold text-white">
                                <BarChart3 className="w-4 h-4 text-[#10B981]" />
                                <span>PERFORMANCE FLOW</span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-300">
                                <span>Selected:</span>
                                <span className="text-[#10B981] font-bold tabular-nums">
                                    {formatMoney(activePoint.value, false)} ({activePoint.label})
                                </span>
                            </div>
                        </div>

                        <div className="w-full h-[210px] sm:h-[260px] glass-subcard rounded-xl p-3 relative flex items-center justify-center">
                            <svg 
                                viewBox={`0 0 ${chartWidth} ${chartHeight}`} 
                                className="w-full h-full overflow-visible"
                            >
                                <defs>
                                    <linearGradient id="performanceFlowGradient" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor="#10B981" stopOpacity="0.35" />
                                        <stop offset="100%" stopColor="#08090C" stopOpacity="0.0" />
                                    </linearGradient>
                                </defs>
                                <line x1="0" y1="20" x2={chartWidth} y2="20" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" />
                                <line x1="0" y1="60" x2={chartWidth} y2="60" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" />
                                <line x1="0" y1="100" x2={chartWidth} y2="100" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" />
                                <path d={areaD} fill="url(#performanceFlowGradient)" />
                                <path 
                                    d={pathD} 
                                    fill="none" 
                                    stroke="#10B981" 
                                    strokeWidth="2.5" 
                                    strokeLinecap="round" 
                                    strokeLinejoin="round" 
                                />
                                {pointsCoordinates.map((pt, idx) => {
                                    const isSelected = idx === selectedPointIndex;
                                    return (
                                        <g 
                                            key={idx} 
                                            onClick={() => setSelectedPointIndex(idx)}
                                            className="cursor-pointer"
                                        >
                                            <circle
                                                cx={pt.x}
                                                cy={pt.y}
                                                r={isSelected ? 6 : 4}
                                                fill={isSelected ? '#10B981' : '#08090C'}
                                                stroke="#10B981"
                                                strokeWidth={isSelected ? '2.5' : '1.5'}
                                            />
                                            {isSelected && (
                                                <circle
                                                    cx={pt.x}
                                                    cy={pt.y}
                                                    r="11"
                                                    fill="#10B981"
                                                    opacity="0.25"
                                                />
                                            )}
                                        </g>
                                    );
                                })}
                            </svg>
                        </div>
                    </div>
                </GlowCard>

                {/* Right 4 cols: Monthly Capital Allocation with Donut Ring */}
                <div className="lg:col-span-4 w-full min-w-0 flex flex-col gap-5">
                    <GlowCard className="p-5">
                        <div className="space-y-4">
                            <div className="flex items-center justify-between gap-2 border-b border-white/[0.1] pb-2.5">
                                <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-slate-200 min-w-0">
                                    <Layers className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
                                    <span className="truncate">MONTHLY ALLOCATION</span>
                                </div>
                                <span className="px-2 py-0.5 rounded text-[9px] font-mono font-black bg-[#F59E0B]/20 text-[#FACC15] border border-[#F59E0B]/40 uppercase shrink-0">
                                    OPTIMAL
                                </span>
                            </div>

                            {/* Crisp Allocation Donut Ring + Figures */}
                            <div className="flex items-center gap-4">
                                <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
                                    <svg className="w-full h-full -rotate-90" viewBox="0 0 96 96">
                                        <circle
                                            cx="48"
                                            cy="48"
                                            r="36"
                                            fill="transparent"
                                            stroke="rgba(255,255,255,0.08)"
                                            strokeWidth="10"
                                        />
                                        <circle
                                            cx="48"
                                            cy="48"
                                            r="36"
                                            fill="transparent"
                                            stroke="#F59E0B"
                                            strokeWidth="10"
                                            strokeDasharray={`${(Math.min(100, Math.max(8, Number(utilizationRate) || 12)) / 100) * 226.2} 226.2`}
                                            strokeLinecap="round"
                                        />
                                    </svg>
                                    <div className="absolute inset-0 flex flex-col items-center justify-center font-mono">
                                        <span className="text-xs font-black text-[#FACC15] tabular-nums">
                                            <AnimatedNumber value={Number(utilizationRate) || 0} format="percent" decimals={1} />
                                        </span>
                                        <span className="text-[8px] text-slate-400 uppercase">USED</span>
                                    </div>
                                </div>

                                <div className="flex-1 min-w-0 space-y-2.5 text-xs font-mono">
                                    <div className="space-y-0.5">
                                        <span className="text-[10px] text-slate-400 uppercase block">Monthly Budget</span>
                                        <div className="text-sm sm:text-base font-extrabold text-white tabular-nums">
                                            <AnimatedNumber
                                                value={startingCapital}
                                                format="currency"
                                                currencySymbol={baseCurrency.symbol}
                                            />
                                        </div>
                                    </div>
                                    <div className="space-y-0.5">
                                        <span className="text-[10px] text-slate-400 uppercase block">Remaining</span>
                                        <div className="text-sm sm:text-base font-extrabold text-[#10B981] tabular-nums">
                                            <AnimatedNumber
                                                value={budgetRemaining}
                                                format="currency"
                                                currencySymbol={baseCurrency.symbol}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-1 pt-1 font-mono">
                                <div className="flex justify-between text-[10px] text-slate-400">
                                    <span>Capital Utilization</span>
                                    <span className="font-bold text-[#FACC15]">
                                        <AnimatedNumber value={Number(utilizationRate) || 0} format="percent" decimals={1} />
                                    </span>
                                </div>
                                <div className="w-full h-2 rounded-full bg-[#0B101B] overflow-hidden border border-white/10">
                                    <div 
                                        className="h-full bg-gradient-to-r from-[#F59E0B] to-[#FACC15] rounded-full transition-all duration-500"
                                        style={{ width: `${Math.max(6, Number(utilizationRate))}%` }}
                                    />
                                </div>
                            </div>
                        </div>
                    </GlowCard>
                </div>
            </div>

            {/* 3. ROW 3 (BENTO 12-COL): LIVE WATCHLIST (5 COLS) + RECENT TRADES & AI INSIGHT (7 COLS) */}
            <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-5 w-full min-w-0">
                    {/* Watchlist Live Card */}
                    <GlowCard className="p-5">
                        <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <Star className="w-4 h-4 text-[#FACC15] fill-[#FACC15]" />
                        <span className="text-xs font-mono font-black text-white uppercase tracking-tight">
                            WATCHLIST LIVE
                        </span>
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-mono font-bold bg-[#FACC15]/15 text-[#FACC15] border border-[#FACC15]/30">
                            {watchlist.length}
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setActiveTab('atlas')}
                        className="text-[10px] font-mono font-bold text-[#10B981] hover:text-emerald-300 inline-flex items-center gap-0.5 cursor-pointer"
                    >
                        <span>+ Da ATLAS</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                </div>

                {watchlist.length === 0 ? (
                    <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                        <span>
                            Tocca ★ su qualsiasi strumento in ATLAS per monitorarlo qui.
                        </span>
                        <button
                            type="button"
                            onClick={() => setActiveTab('atlas')}
                            className="px-2.5 py-1 rounded-lg bg-[#10B981]/15 border border-[#10B981]/35 text-[#10B981] font-bold text-[10px] shrink-0 cursor-pointer"
                        >
                            Esplora
                        </button>
                    </div>
                ) : (
                    <div className="space-y-2">
                        {watchlist.slice(0, 8).map((sym) => {
                            const storedMeta = watchlistMeta[sym.toUpperCase()];
                            const baseline = HOME_BASELINE_ASSETS.find(
                                (a) => a.symbol.toUpperCase() === sym.toUpperCase()
                            );
                            const assetPayload: PreselectedTradeAsset = {
                                symbol: storedMeta?.symbol || baseline?.symbol || sym,
                                name: storedMeta?.name || baseline?.name || sym,
                                assetClass: storedMeta?.assetClass || baseline?.category || 'MARKET',
                                price: storedMeta?.price ?? baseline?.price,
                                currency: storedMeta?.currency ?? baseline?.unit,
                                sourceCountry: storedMeta?.sourceCountry || 'Watchlist ATLAS'
                            };

                            return (
                                <div
                                    key={sym}
                                    className="px-3 py-2.5 rounded-xl bg-[#0F172A]/80 border border-white/12 flex items-center justify-between gap-2"
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-xs font-mono font-black text-white truncate">
                                                {assetPayload.symbol}
                                            </span>
                                            <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[8px] font-mono text-slate-400 uppercase">
                                                {assetPayload.assetClass}
                                            </span>
                                        </div>
                                        <p className="text-[10px] font-mono text-slate-400 truncate">
                                            {assetPayload.price != null
                                                ? `${assetPayload.price.toLocaleString('it-IT', {
                                                      maximumFractionDigits:
                                                          assetPayload.price < 5 ? 4 : 2
                                                  })} · `
                                                : ''}
                                            {assetPayload.sourceCountry || assetPayload.name}
                                        </p>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                        {onToggleWatchlist && (
                                            <button
                                                type="button"
                                                onClick={() => onToggleWatchlist(sym)}
                                                className="w-7 h-7 rounded-lg bg-[#FACC15]/10 border border-[#FACC15]/35 text-[#FACC15] flex items-center justify-center cursor-pointer active:scale-90"
                                                title="Rimuovi dalla Watchlist"
                                            >
                                                <Star className="w-3.5 h-3.5 fill-[#FACC15]" />
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (onTradeFromAtlas) {
                                                    onTradeFromAtlas(assetPayload);
                                                } else {
                                                    setActiveTab('trade');
                                                }
                                            }}
                                            className="px-2.5 py-1.5 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#050A08] font-mono text-[10px] font-black inline-flex items-center gap-1 cursor-pointer active:scale-95 shadow-sm shadow-[#10B981]/20"
                                        >
                                            <span>Apri in Trade</span>
                                            <ArrowUpRight className="w-3 h-3" />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
                </div>
            </GlowCard>
                </div>

                {/* Right 7 cols: Ultime Operazioni + Alice & Corrado AI Insight & Quick Actions */}
                <div className="lg:col-span-7 w-full min-w-0 flex flex-col gap-5">
                    {/* Ultime Operazioni */}
                    <GlowCard className="w-full min-w-0 p-5">
                    <div className="space-y-3">
                        <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                            <span className="text-xs font-mono font-black text-white uppercase tracking-wider">
                                ULTIME OPERAZIONI
                            </span>
                            <button
                                type="button"
                                onClick={() => setActiveTab('history')}
                                className="text-[10px] font-mono font-bold text-[#10B981] hover:underline cursor-pointer"
                            >
                                Apri History →
                            </button>
                        </div>

                        <div className="divide-y divide-white/[0.06]">
                            {safeTrades.slice(0, 4).map((t) => {
                                const isOpen = t.status === 'OPEN';
                                const pnlNum = Number(t?.pnl) || 0;
                                return (
                                    <div
                                        key={t.id}
                                        onClick={() => setActiveTab('history')}
                                        className="py-2.5 flex items-center justify-between gap-2 hover:bg-white/[0.03] px-2 rounded-xl transition cursor-pointer font-mono"
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <span
                                                className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                                    t.direction === 'LONG'
                                                        ? 'bg-[#10B981]/20 text-[#10B981]'
                                                        : 'bg-[#EF4444]/20 text-[#EF4444]'
                                                }`}
                                            >
                                                {t.direction}
                                            </span>
                                            <span className="text-xs font-extrabold text-white truncate">
                                                {t.asset_pair}
                                            </span>
                                            {isOpen && (
                                                <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[8px] font-black">
                                                    APERTA • LIVE
                                                </span>
                                            )}
                                        </div>
                                        <span
                                            className={`text-xs font-black tabular-nums shrink-0 ${
                                                isOpen
                                                    ? 'text-cyan-300'
                                                    : pnlNum >= 0
                                                    ? 'text-[#10B981]'
                                                    : 'text-[#EF4444]'
                                            }`}
                                        >
                                            {isOpen
                                                ? `Entry ${t.entry_price ?? '—'}`
                                                : formatMoney(pnlNum, true)}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </GlowCard>

                {/* Behavioral AI Insight & Quick Actions */}
                <div className="w-full min-w-0 flex flex-col gap-4">
                    <GlowCard variant="amber" className="p-5">
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-[10px] font-mono font-black uppercase tracking-wider text-amber-200 flex items-center gap-1.5">
                                    <BrainCircuit className="w-4 h-4 text-amber-300" />
                                    <span>ALICE &amp; CORRADO AI INSIGHT</span>
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-300 text-[8px] font-mono font-black">
                                    LIVE
                                </span>
                            </div>
                            <p className="text-xs text-slate-300 leading-relaxed">
                                Win Rate attuale <strong className="text-[#10B981]">{winRate}%</strong> su{' '}
                                <strong className="text-white">{totalTradeCount}</strong> operazioni. Apri Tradyx Copilot per un audit comportamentale completo o controlla le correlazioni macro su ATLAS.
                            </p>
                        </div>
                    </GlowCard>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                            type="button"
                            onClick={() => setActiveTab('coach')}
                            className="w-full min-h-[52px] px-4 py-3 rounded-xl glass-panel hover:border-[#2563EB] text-left transition-all active:scale-[0.98] flex items-center justify-between group cursor-pointer"
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-9 h-9 rounded-lg bg-[#2563EB]/20 border border-[#2563EB]/40 flex items-center justify-center shrink-0">
                                    <BrainCircuit className="w-4 h-4 text-cyan-400" />
                                </div>
                                <div className="min-w-0">
                                    <div className="text-xs font-bold text-white truncate">
                                        Gemini Copilot
                                    </div>
                                    <div className="text-[10px] text-[#9CA3AF] font-mono truncate">
                                        Risk Manager
                                    </div>
                                </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-[#9CA3AF] shrink-0" />
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab('trade')}
                            className="w-full min-h-[52px] px-4 py-3 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#050A08] font-black transition-all active:scale-[0.98] flex items-center justify-between group cursor-pointer shadow-lg shadow-[#10B981]/20"
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-9 h-9 rounded-lg bg-black/15 flex items-center justify-center shrink-0">
                                    <PlusCircle className="w-4 h-4 text-[#050A08]" />
                                </div>
                                <div className="text-left min-w-0">
                                    <div className="text-xs font-black uppercase tracking-tight truncate">
                                        Nuovo Trade
                                    </div>
                                    <div className="text-[10px] font-mono text-[#050A08]/80 font-bold truncate">
                                        Journal Rapido
                                    </div>
                                </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-[#050A08] shrink-0" />
                        </button>
                    </div>
                </div>
                </div>
            </div>

            {/* FULL SCREEN PROFILE & PROTOCOL SETTINGS MODAL */}
            <ProfileProtocolModal
                isOpen={isProfileModalOpen}
                onClose={() => setIsProfileModalOpen(false)}
            />

        </div>
    );
};

export default TabHome;
