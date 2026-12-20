// ============================================================================
// TRADYX MOBILE TAB 4: STATS (Performance Analytics)
// Institutional Standard / Dark Fintech Terminal
// Calibrated Palette: #10B981 Emerald, #DC2626 Crimson, #2563EB Navy
// ============================================================================

import React, { useState, useMemo } from 'react';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { 
    BarChart2, 
    TrendingUp, 
    TrendingDown, 
    Calendar, 
    Clock, 
    ShieldAlert, 
    Zap, 
    CheckCircle2, 
    AlertTriangle,
    Layers,
    Sparkles,
    Sliders,
    ArrowUpRight,
    ArrowDownRight,
    Target,
    HeartPulse,
    BrainCircuit,
    Scale,
    History
} from 'lucide-react';
import { 
    getCortisolClearingStatus, 
    analyzeDispositionEffect, 
    analyzeDelayDiscounting 
} from '../../services/neuroPsychService';
import { GlowCard } from '../ui/GlowCard';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { SmoothViewTransition } from '../ui/SmoothViewTransition';

export const TabStats: React.FC = () => {
    const { trades } = useTradeStore();
    const { baseCurrency, formatMoney, convertFromLedger } = useSettingsStore();
    const safeTrades = Array.isArray(trades) && trades.length > 0 ? trades : DEFAULT_MOCK_TRADES;

    const [chartMode, setChartMode] = useState<'LINE' | 'CANDLE'>('LINE');

    // Neuro-Behavioral Analytics & Kinetic Status
    const cortisolStatus = useMemo(() => getCortisolClearingStatus(safeTrades), [safeTrades]);
    const dispositionEffect = useMemo(() => analyzeDispositionEffect(safeTrades), [safeTrades]);
    const delayDiscounting = useMemo(() => analyzeDelayDiscounting(safeTrades), [safeTrades]);

    // Financial aggregation
    const totalPnl = safeTrades.reduce((acc, t) => acc + (Number(t?.pnl) || 0), 0);
    const winTrades = safeTrades.filter(t => (Number(t?.pnl) || 0) > 0);
    const lossTrades = safeTrades.filter(t => (Number(t?.pnl) || 0) < 0);
    const winCount = winTrades.length;
    const lossCount = lossTrades.length;
    const totalCount = safeTrades.length;
    const winRate = totalCount > 0 ? ((winCount / totalCount) * 100).toFixed(1) : '60.0';
    const grossProfit = winTrades.reduce((acc, t) => acc + Number(t.pnl), 0);
    const grossLoss = Math.abs(lossTrades.reduce((acc, t) => acc + Number(t.pnl), 0));

    // Equity progression curve
    const equityData = [
        { session: 'Start', equity: 10000, open: 10000, high: 10000, low: 10000, close: 10000 },
        { session: 'S1 (BTC)', equity: 13735, open: 10000, high: 13900, low: 9900, close: 13735 },
        { session: 'S2 (ETH)', equity: 13315, open: 13735, high: 13800, low: 13200, close: 13315 },
        { session: 'S3 (SOL)', equity: 14595, open: 13315, high: 14700, low: 13300, close: 14595 },
        { session: 'S4 (AAPL)', equity: 14975, open: 14595, high: 15100, low: 14500, close: 14975 },
        { session: 'S5 (TSLA)', equity: 14425, open: 14975, high: 15000, low: 14350, close: 14425 },
    ];

    const [selectedEquityPoint, setSelectedEquityPoint] = useState<number>(equityData.length - 1);
    const activePoint = equityData[selectedEquityPoint];

    // Donut chart math
    const radius = 38;
    const circumference = 2 * Math.PI * radius;
    const winRatio = totalCount > 0 ? (winCount / totalCount) : 0.6;
    const winDash = winRatio * circumference;
    const lossDash = circumference - winDash;

    // Monthly Heatmap Days (Intensity Scale based on daily P&L)
    const heatmapDays = [
        { day: 1, pnl: 0, intensity: 'EMPTY' },
        { day: 2, pnl: 0, intensity: 'EMPTY' },
        { day: 3, pnl: 0, intensity: 'EMPTY' },
        { day: 4, pnl: 3735, intensity: 'HIGH_WIN' },
        { day: 5, pnl: 0, intensity: 'EMPTY' },
        { day: 6, pnl: 0, intensity: 'EMPTY' },
        { day: 7, pnl: 0, intensity: 'EMPTY' },
        { day: 8, pnl: -420, intensity: 'MED_LOSS' },
        { day: 9, pnl: 0, intensity: 'EMPTY' },
        { day: 10, pnl: 0, intensity: 'EMPTY' },
        { day: 11, pnl: 0, intensity: 'EMPTY' },
        { day: 12, pnl: 1280, intensity: 'MED_WIN' },
        { day: 13, pnl: 0, intensity: 'EMPTY' },
        { day: 14, pnl: 0, intensity: 'EMPTY' },
        { day: 15, pnl: 0, intensity: 'EMPTY' },
        { day: 16, pnl: 0, intensity: 'EMPTY' },
        { day: 17, pnl: 380, intensity: 'LOW_WIN' },
        { day: 18, pnl: 0, intensity: 'EMPTY' },
        { day: 19, pnl: 0, intensity: 'EMPTY' },
        { day: 20, pnl: 0, intensity: 'EMPTY' },
        { day: 21, pnl: 0, intensity: 'EMPTY' },
        { day: 22, pnl: -550, intensity: 'HIGH_LOSS' },
        { day: 23, pnl: 0, intensity: 'EMPTY' },
        { day: 24, pnl: 0, intensity: 'EMPTY' },
        { day: 25, pnl: 0, intensity: 'EMPTY' },
        { day: 26, pnl: 0, intensity: 'EMPTY' },
        { day: 27, pnl: 0, intensity: 'EMPTY' },
        { day: 28, pnl: 0, intensity: 'EMPTY' },
        { day: 29, pnl: 0, intensity: 'EMPTY' },
        { day: 30, pnl: 0, intensity: 'EMPTY' },
        { day: 31, pnl: 0, intensity: 'EMPTY' },
    ];

    const [selectedHeatmapDay, setSelectedHeatmapDay] = useState<number | null>(4);
    const activeDayInfo = heatmapDays.find(d => d.day === selectedHeatmapDay);

    // Hourly distribution data
    const hourlyDistribution = [
        { hour: '08:00', count: 0, pnl: 0, isWin: null },
        { hour: '10:00', count: 1, pnl: 3735, isWin: true },
        { hour: '12:00', count: 0, pnl: 0, isWin: null },
        { hour: '14:00', count: 2, pnl: 860, isWin: true },
        { hour: '16:00', count: 1, pnl: -420, isWin: false },
        { hour: '18:00', count: 0, pnl: 0, isWin: null },
        { hour: '20:00', count: 1, pnl: -550, isWin: false },
    ];

    // Impact of errors data
    const errorImpacts = [
        { error: 'FOMO', avgLoss: -420, count: 1, barWidth: '45%' },
        { error: 'OVERTRADING', avgLoss: -550, count: 1, barWidth: '60%' },
        { error: 'EARLY EXIT', avgLoss: -550, count: 1, barWidth: '60%' },
        { error: 'NO STOP LOSS', avgLoss: 0, count: 0, barWidth: '0%' },
        { error: 'REVENGE TRADING', avgLoss: 0, count: 0, barWidth: '0%' },
    ];

    // SVG coordinates calculation for Equity Curve
    const minVal = 9000;
    const maxVal = 16000;
    const chartW = 320;
    const chartH = 130;

    const points = equityData.map((pt, idx) => {
        const x = (idx / (equityData.length - 1)) * (chartW - 24) + 12;
        const normalizedY = (pt.equity - minVal) / (maxVal - minVal);
        const y = chartH - normalizedY * (chartH - 24) - 12;
        return { x, y, ...pt };
    });

    const pathLine = points.reduce((acc, pt, idx) => {
        return idx === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`;
    }, '');

    const areaFill = `${pathLine} L ${points[points.length - 1].x} ${chartH} L ${points[0].x} ${chartH} Z`;

    // Long vs Short & Strategy Breakdown metrics computed live from trades
    const longTrades = safeTrades.filter((t) => t.direction === 'LONG');
    const shortTrades = safeTrades.filter((t) => t.direction === 'SHORT');
    const longPnl = longTrades.reduce((acc, t) => acc + (Number(t?.pnl) || 0), 0);
    const shortPnl = shortTrades.reduce((acc, t) => acc + (Number(t?.pnl) || 0), 0);
    const longWinRate =
        longTrades.length > 0
            ? (longTrades.filter((t) => (Number(t?.pnl) || 0) > 0).length / longTrades.length) * 100
            : 0;
    const shortWinRate =
        shortTrades.length > 0
            ? (shortTrades.filter((t) => (Number(t?.pnl) || 0) > 0).length / shortTrades.length) * 100
            : 0;
    const profitFactorVal = grossLoss > 0 ? grossProfit / grossLoss : 5.5;

    return (
        <div className="w-full max-w-[1440px] mx-auto flex flex-col gap-5 px-4 sm:px-6 py-4 sm:py-6 pb-28 md:pb-12 text-white select-none overflow-x-hidden">
            
            {/* Top Section Header */}
            <header className="glass-header px-4 py-3 rounded-2xl flex items-center justify-between shadow-xl">
                <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl glass-subcard border border-[#10B981]/40 flex items-center justify-center shadow-md shrink-0">
                        <span className="font-sans font-black text-base text-[#10B981]">T</span>
                    </div>
                    <div className="flex flex-col">
                        <span className="text-[10px] font-mono text-[#9CA3AF] tracking-wider uppercase font-semibold">
                            QUANT ANALYTICS TERMINAL
                        </span>
                        <h1 className="text-sm font-extrabold text-white tracking-tight font-mono">
                            PERFORMANCE STATS
                        </h1>
                    </div>
                </div>

                {/* SWITCH "LINE / CANDLE" */}
                <div className="flex items-center glass-subcard p-0.5 rounded-xl border border-white/[0.08] font-mono text-[10px]">
                    <button
                        type="button"
                        onClick={() => setChartMode('LINE')}
                        className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                            chartMode === 'LINE'
                                ? 'bg-[#10B981] text-[#08090C] shadow-md'
                                : 'text-[#9CA3AF] hover:text-white'
                        }`}
                    >
                        LINE
                    </button>
                    <button
                        type="button"
                        onClick={() => setChartMode('CANDLE')}
                        className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                            chartMode === 'CANDLE'
                                ? 'bg-[#10B981] text-[#08090C] shadow-md'
                                : 'text-[#9CA3AF] hover:text-white'
                        }`}
                    >
                        CANDLE
                    </button>
                </div>
            </header>

            {/* CORTISOL CLEARING WINDOW KINETIC ADVISORY */}
            {cortisolStatus.isClearingActive && (
                <div className="w-full p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 space-y-2 text-left font-mono animate-in fade-in">
                    <div className="flex items-center justify-between text-xs font-black text-rose-300">
                        <div className="flex items-center gap-2">
                            <HeartPulse className="w-4 h-4 text-rose-400 animate-pulse" />
                            <span>CORTISOL CLEARING WINDOW: ~25 MIN</span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 text-[10px] font-bold">
                            {cortisolStatus.percentCleared}% CLEARED
                        </span>
                    </div>

                    <p className="text-[11px] text-rose-200 leading-relaxed font-sans">
                        {cortisolStatus.clinicalNote}
                    </p>

                    <div className="w-full h-1.5 rounded-full bg-black/40 overflow-hidden">
                        <div 
                            className="h-full bg-rose-500 rounded-full transition-all duration-500" 
                            style={{ width: `${cortisolStatus.percentCleared}%` }}
                        />
                    </div>
                </div>
            )}

            {/* ROW 1: 4 INSTITUTIONAL KPI CARDS (INCL. AMBER WIN RATE RING) */}
            <div className="w-full min-w-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
                {/* KPI 1: Net Profit */}
                <GlowCard variant={totalPnl >= 0 ? 'emerald' : 'crimson'} className="p-5">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold block">
                        NET PROFIT
                    </span>
                    <div className="text-2xl sm:text-3xl font-sans font-black tracking-tight tabular-nums mt-1.5">
                        <AnimatedNumber
                            value={convertFromLedger(totalPnl)}
                            format="currency"
                            currencySymbol={baseCurrency.symbol}
                            showSign
                            colorBySign
                        />
                    </div>
                    <span className="inline-block mt-2 px-2 py-0.5 rounded-md bg-white/[0.06] text-[10px] font-mono text-slate-300">
                        {totalCount} operazioni chiuse/attive
                    </span>
                </GlowCard>

                {/* KPI 2: Win Rate with Amber Radial Ring */}
                <GlowCard variant="amber" className="p-5">
                    <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold block">
                                WIN RATE
                            </span>
                            <div className="text-2xl sm:text-3xl font-sans font-black text-[#FACC15] tabular-nums mt-1">
                                <AnimatedNumber value={Number(winRate) || 0} format="percent" decimals={1} />
                            </div>
                            <span className="text-[10px] font-mono text-slate-300 block mt-1">
                                {winCount}W / {lossCount}L
                            </span>
                        </div>
                        <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                            <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                                <circle
                                    cx="50"
                                    cy="50"
                                    r={radius}
                                    fill="transparent"
                                    stroke="rgba(255,255,255,0.08)"
                                    strokeWidth="12"
                                />
                                <circle
                                    cx="50"
                                    cy="50"
                                    r={radius}
                                    fill="transparent"
                                    stroke="#F59E0B"
                                    strokeWidth="12"
                                    strokeDasharray={`${winDash} ${circumference}`}
                                    strokeLinecap="round"
                                />
                            </svg>
                            <span className="absolute text-[10px] font-mono font-black text-[#FACC15]">
                                {Math.round(Number(winRate) || 0)}%
                            </span>
                        </div>
                    </div>
                </GlowCard>

                {/* KPI 3: Profit Factor */}
                <GlowCard className="p-5">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold block">
                        PROFIT FACTOR
                    </span>
                    <div className="text-2xl sm:text-3xl font-sans font-black text-[#10B981] tabular-nums mt-1.5">
                        <AnimatedNumber value={profitFactorVal} format="number" decimals={2} />
                    </div>
                    <span className="inline-block mt-2 px-2 py-0.5 rounded-md bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-[9px] font-mono font-black text-[#FACC15] uppercase">
                        HIGH EDGE
                    </span>
                </GlowCard>

                {/* KPI 4: Max Drawdown */}
                <GlowCard variant="crimson" className="p-5">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold block">
                        MAX DRAWDOWN
                    </span>
                    <div className="text-2xl sm:text-3xl font-sans font-black text-[#EF4444] tabular-nums mt-1.5">
                        <AnimatedNumber
                            value={convertFromLedger(-520)}
                            format="currency"
                            currencySymbol={baseCurrency.symbol}
                        />
                    </div>
                    <span className="inline-block mt-2 px-2 py-0.5 rounded-md bg-[#EF4444]/15 border border-[#EF4444]/35 text-[9px] font-mono font-black text-[#EF4444] uppercase">
                        CONTROLLED · CONSISTENCY 60%
                    </span>
                </GlowCard>
            </div>

            {/* ROW 2: EQUITY & DRAWDOWN (7 COLS) + LONG VS SHORT & PERFORMANCE HEATMAP (5 COLS) */}
            <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 w-full min-w-0 flex flex-col gap-5">
            {/* 3. GRAFICO "EQUITY PERFORMANCE" */}
            <GlowCard className="w-full min-w-0 p-5">
                <div className="space-y-3">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-mono font-bold text-white uppercase">
                            EQUITY PERFORMANCE ({chartMode} MODE)
                        </span>
                        <span className="text-[10px] font-mono text-[#9CA3AF] tabular-nums">
                            Peak: {formatMoney(14975, false)}
                        </span>
                    </div>

                    {/* Interactive Tooltip bar */}
                    <div className="px-3 py-1.5 rounded-lg glass-subcard flex items-center justify-between font-mono text-[11px]">
                        <span className="text-[#9CA3AF]">Punto Attivo:</span>
                        <span className="text-[#10B981] font-bold tabular-nums">
                            {activePoint.session} • {formatMoney(activePoint.equity, false)}
                        </span>
                    </div>

                    <SmoothViewTransition viewKey={chartMode}>
                        <div className="w-full h-44 glass-subcard rounded-xl p-2 relative flex items-center justify-center overflow-hidden">
                    {chartMode === 'LINE' ? (
                        <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-full overflow-visible">
                            <defs>
                                <linearGradient id="equityUnderfillGrad" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor="#10B981" stopOpacity="0.35" />
                                    <stop offset="100%" stopColor="#08090C" stopOpacity="0.0" />
                                </linearGradient>
                            </defs>

                            {/* Crisp grid lines */}
                            <line x1="0" y1="25" x2={chartW} y2="25" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" />
                            <line x1="0" y1="65" x2={chartW} y2="65" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" />
                            <line x1="0" y1="105" x2={chartW} y2="105" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" />

                            {/* Underfill Gradient */}
                            <path d={areaFill} fill="url(#equityUnderfillGrad)" />

                            {/* Crisp 2px Line */}
                            <path 
                                d={pathLine} 
                                fill="none" 
                                stroke="#10B981" 
                                strokeWidth="2.5" 
                                strokeLinecap="round" 
                                strokeLinejoin="round" 
                            />

                            {/* Interactive Data Nodes */}
                            {points.map((pt, idx) => {
                                const isSel = idx === selectedEquityPoint;
                                return (
                                    <g
                                        key={idx}
                                        onClick={() => setSelectedEquityPoint(idx)}
                                        className="cursor-pointer"
                                    >
                                        <circle
                                            cx={pt.x}
                                            cy={pt.y}
                                            r={isSel ? 6 : 3.5}
                                            fill={isSel ? '#10B981' : '#08090C'}
                                            stroke="#10B981"
                                            strokeWidth={isSel ? '2.5' : '1.5'}
                                        />
                                        {isSel && (
                                            <circle
                                                cx={pt.x}
                                                cy={pt.y}
                                                r="12"
                                                fill="#10B981"
                                                opacity="0.25"
                                            />
                                        )}
                                    </g>
                                );
                            })}
                        </svg>
                    ) : (
                        /* Candle Simulation */
                        <div className="w-full h-full flex items-center justify-around px-2 pt-2">
                            {equityData.slice(1).map((candle, idx) => {
                                const isGreen = candle.close >= candle.open;
                                return (
                                    <div key={idx} className="flex flex-col items-center h-full justify-center w-8">
                                        <div className={`w-[1.5px] h-3 ${isGreen ? 'bg-[#10B981]' : 'bg-[#DC2626]'}`} />
                                        <div className={`w-4 h-14 rounded-sm ${isGreen ? 'bg-[#10B981]' : 'bg-[#DC2626]'}`} />
                                        <div className={`w-[1.5px] h-3 ${isGreen ? 'bg-[#10B981]' : 'bg-[#DC2626]'}`} />
                                        <span className="text-[8px] font-mono text-slate-500 mt-1">{candle.session.split(' ')[0]}</span>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
                    </SmoothViewTransition>
                </div>
            </GlowCard>
            </div>

            <div className="lg:col-span-5 w-full min-w-0 flex flex-col gap-5">
            {/* LONG VS SHORT PERFORMANCE COMPARISON */}
            <GlowCard className="w-full min-w-0 p-5">
                <div className="space-y-3 font-mono">
                    <div className="flex items-center justify-between border-b border-white/[0.1] pb-2">
                        <span className="text-xs font-bold text-white uppercase">
                            LONG VS SHORT BREAKDOWN
                        </span>
                        <span className="text-[10px] font-bold text-[#FACC15]">DIRECTIONAL EDGE</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="p-3 rounded-xl bg-[#0B101B]/70 border border-emerald-500/35 space-y-1">
                            <span className="text-[10px] font-black text-[#10B981] uppercase">LONG ({longTrades.length})</span>
                            <div className={`text-sm font-black tabular-nums ${longPnl >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                                {formatMoney(longPnl, true)}
                            </div>
                            <span className="text-[10px] text-slate-300 block tabular-nums">
                                Win Rate: {longWinRate.toFixed(0)}%
                            </span>
                        </div>
                        <div className="p-3 rounded-xl bg-[#0B101B]/70 border border-rose-500/35 space-y-1">
                            <span className="text-[10px] font-black text-[#EF4444] uppercase">SHORT ({shortTrades.length})</span>
                            <div className={`text-sm font-black tabular-nums ${shortPnl >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                                {formatMoney(shortPnl, true)}
                            </div>
                            <span className="text-[10px] text-slate-300 block tabular-nums">
                                Win Rate: {shortWinRate.toFixed(0)}%
                            </span>
                        </div>
                    </div>
                </div>
            </GlowCard>

            {/* 4. PERFORMANCE HEATMAP */}
            <GlowCard className="w-full min-w-0 p-5">
                <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                    <span className="text-xs font-mono font-bold text-white uppercase flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-cyan-400" />
                        PERFORMANCE HEATMAP (MONTHLY INTENSITY)
                    </span>
                    <div className="flex items-center gap-2 text-[9px] font-mono">
                        <span className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded bg-[#10B981]" /> Win
                        </span>
                        <span className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded bg-[#DC2626]" /> Loss
                        </span>
                    </div>
                </div>

                {/* Day preview box when clicked */}
                {activeDayInfo && activeDayInfo.pnl !== 0 && (
                    <div className="p-2.5 rounded-xl glass-subcard flex items-center justify-between font-mono text-xs animate-in fade-in">
                        <span className="text-[#9CA3AF]">Giorno {activeDayInfo.day} Ottobre:</span>
                        <strong className={activeDayInfo.pnl > 0 ? 'text-[#10B981]' : 'text-[#DC2626]'}>
                            {formatMoney(activeDayInfo.pnl, true)}
                        </strong>
                    </div>
                )}

                <div className="grid grid-cols-7 gap-1.5 font-mono text-center">
                    {['L', 'M', 'M', 'G', 'V', 'S', 'D'].map((d, i) => (
                        <span key={i} className="text-[9px] text-slate-500 font-bold mb-1">
                            {d}
                        </span>
                    ))}
                    {heatmapDays.map((d) => {
                        let bgStyle = 'glass-subcard text-slate-500 border-white/[0.06]';
                        
                        if (d.intensity === 'HIGH_WIN') {
                            bgStyle = 'bg-[#10B981] text-[#08090C] font-black border-[#10B981] shadow-md';
                        } else if (d.intensity === 'MED_WIN') {
                            bgStyle = 'bg-[#059669] text-white font-bold border-[#059669]';
                        } else if (d.intensity === 'LOW_WIN') {
                            bgStyle = 'bg-[#10B981]/25 text-[#10B981] font-bold border-[#10B981]/40';
                        } else if (d.intensity === 'HIGH_LOSS') {
                            bgStyle = 'bg-[#DC2626] text-white font-black border-[#DC2626] shadow-md';
                        } else if (d.intensity === 'MED_LOSS') {
                            bgStyle = 'bg-[#DC2626]/60 text-white font-bold border-[#DC2626]/70';
                        }

                        const isSelected = selectedHeatmapDay === d.day;

                        return (
                            <div
                                key={d.day}
                                onClick={() => setSelectedHeatmapDay(d.day)}
                                title={d.pnl !== 0 ? `Day ${d.day}: ${d.pnl}` : `Day ${d.day}: No trades`}
                                className={`h-8 rounded-lg flex items-center justify-center text-[10px] border transition-transform duration-150 hover:scale-110 cursor-pointer ${bgStyle} ${
                                    isSelected ? 'ring-2 ring-white/80' : ''
                                }`}
                            >
                                {d.day}
                            </div>
                        );
                    })}
                </div>
                </div>
            </GlowCard>
            </div>
            </div>

            {/* ROW 3: 3-Column Metrics Grid (Hourly + Drawdown + Impact of Errors) */}
            <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            {/* 5. ISTOGRAMMA "HOURLY DISTRIBUTION" */}
            <GlowCard className="p-5">
                <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                    <span className="text-xs font-mono font-bold text-white uppercase flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-purple-400" />
                        HOURLY DISTRIBUTION (EXECUTION EFFICIENCY)
                    </span>
                    <span className="text-[10px] font-mono text-[#9CA3AF]">SESSION AUDIT</span>
                </div>

                <div className="flex items-end justify-between h-32 pt-2 px-1 font-mono">
                    {hourlyDistribution.map((h, i) => {
                        const height = h.count === 0 ? 8 : h.count === 1 ? 52 : 88;
                        const barColor = h.count === 0 
                            ? 'glass-subcard border-white/5' 
                            : h.isWin 
                            ? 'bg-[#10B981]' 
                            : 'bg-[#DC2626]';

                        return (
                            <div key={i} className="flex flex-col items-center gap-1.5 flex-1">
                                <span className={`text-[9px] font-bold tabular-nums ${
                                    h.count > 0 ? (h.isWin ? 'text-[#10B981]' : 'text-[#DC2626]') : 'text-slate-600'
                                }`}>
                                    {h.count > 0 ? `${h.count}t` : ''}
                                </span>
                                
                                <div 
                                    className={`w-6 rounded-t-md transition-all duration-300 ${barColor}`}
                                    style={{ height: `${height}px` }}
                                    title={h.count > 0 ? `${h.hour} - PnL: ${h.pnl} (${h.count} trades)` : `${h.hour} - No activity`}
                                />

                                <span className="text-[8px] text-[#9CA3AF] font-semibold">{h.hour}</span>
                            </div>
                        );
                    })}
                </div>
                </div>
            </GlowCard>

            {/* 6. GRAFICO A GRADINI "DRAWDOWN ANALYSIS" */}
            <GlowCard variant="crimson" className="p-4">
                <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                    <span className="text-xs font-mono font-bold text-white uppercase flex items-center gap-1.5">
                        <TrendingDown className="w-4 h-4 text-[#DC2626]" />
                        DRAWDOWN ANALYSIS (STEPPED GEOMETRIC CURVE)
                    </span>
                    <span className="text-[10px] font-mono text-[#DC2626] font-bold tabular-nums">
                        PEAK DD: {formatMoney(520, true)}
                    </span>
                </div>

                <div className="w-full h-32 glass-subcard rounded-xl p-2 flex items-center justify-center relative overflow-hidden">
                    <svg viewBox="0 0 320 80" className="w-full h-full overflow-visible">
                        <defs>
                            <linearGradient id="drawdownGradient" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#DC2626" stopOpacity="0.3" />
                                <stop offset="100%" stopColor="#08090C" stopOpacity="0.0" />
                            </linearGradient>
                        </defs>

                        {/* Subtle Gridlines */}
                        <line x1="0" y1="20" x2={320} y2="20" stroke="rgba(255,255,255,0.05)" />
                        <line x1="0" y1="50" x2={320} y2="50" stroke="rgba(255,255,255,0.05)" />

                        {/* Underfill polygon for stepped path */}
                        <path
                            d="M 10 15 L 70 15 L 70 45 L 130 45 L 130 20 L 190 20 L 190 10 L 250 10 L 250 65 L 310 65 L 310 80 L 10 80 Z"
                            fill="url(#drawdownGradient)"
                        />

                        {/* Stepped line path in sober crimson */}
                        <path
                            d="M 10 15 L 70 15 L 70 45 L 130 45 L 130 20 L 190 20 L 190 10 L 250 10 L 250 65 L 310 65"
                            fill="none"
                            stroke="#DC2626"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="miter"
                        />
                    </svg>
                </div>
                </div>
            </GlowCard>

            {/* 7. GRAFICO A BARRE "IMPACT OF ERRORS" */}
            <GlowCard className="p-4">
                <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                    <span className="text-xs font-mono font-bold text-white uppercase flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-[#DC2626]" />
                        IMPACT OF ERRORS (LEAKAGE AUDIT)
                    </span>
                    <span className="text-[10px] font-mono text-[#9CA3AF]">DISCIPLINE PENALTY</span>
                </div>

                <div className="space-y-2.5 font-mono">
                    {errorImpacts.map((item, idx) => (
                        <div key={idx} className="space-y-1">
                            <div className="flex justify-between text-[10px]">
                                <span className="font-bold text-slate-300">{item.error} ({item.count})</span>
                                <span className="font-extrabold text-[#DC2626] tabular-nums">
                                    {formatMoney(item.avgLoss, true)}
                                </span>
                            </div>
                            <div className="w-full h-2 rounded-full glass-subcard overflow-hidden">
                                <div
                                    className="h-full bg-[#DC2626] rounded-full transition-all duration-500"
                                    style={{ width: item.barWidth }}
                                />
                            </div>
                        </div>
                    ))}
                </div>
                </div>
            </GlowCard>
            </div>

            {/* 8. DIAGNOSTICA BIAS & NEURO-FINANZA CLINICA (DISPOSITION EFFECT & DELAY DISCOUNTING) */}
            <GlowCard className="p-5 sm:p-6">
                <div className="space-y-3.5">
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
                    <span className="text-xs font-mono font-bold text-white uppercase flex items-center gap-2">
                        <BrainCircuit className="w-4 h-4 text-cyan-400" />
                        DIAGNOSTICA BIAS & NEURO-FINANZA CLINICA
                    </span>
                    <span className="text-[10px] font-mono text-cyan-400 font-bold uppercase">
                        SISTEMA 2 AUDIT
                    </span>
                </div>

                <div className="grid grid-cols-1 gap-4 font-mono">
                    {/* BIAS 1: LOSS AVERSION / DISPOSITION EFFECT */}
                    <div className={`p-4 rounded-xl border space-y-2 text-left ${
                        dispositionEffect.detected 
                            ? 'bg-rose-950/20 border-rose-500/30' 
                            : 'glass-subcard border-white/5'
                    }`}>
                        <div className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2 font-black text-white">
                                <Scale className={`w-4 h-4 ${dispositionEffect.detected ? 'text-rose-400' : 'text-emerald-400'}`} />
                                <span>{dispositionEffect.headline}</span>
                            </div>
                            <span className={`px-2 py-0.5 rounded text-[9px] font-bold ${
                                dispositionEffect.detected ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'
                            }`}>
                                {dispositionEffect.detected ? 'ATTENZIONE BIAS' : 'EQUILIBRATO'}
                            </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-300 py-1 border-y border-white/[0.04]">
                            <div>Win Medio: <strong className="text-emerald-400">${dispositionEffect.avgWin.toLocaleString()}</strong></div>
                            <div>Loss Media: <strong className="text-rose-400">${dispositionEffect.avgLoss.toLocaleString()}</strong></div>
                            <div>Early Exits: <strong className="text-amber-400">{dispositionEffect.earlyExitCount}</strong></div>
                        </div>

                        <p className="text-[11px] text-slate-300 leading-relaxed font-sans">
                            {dispositionEffect.clinicalAssessment}
                        </p>

                        <div className="p-2.5 rounded-lg bg-black/30 border border-white/5 text-[10px] text-cyan-300">
                            <strong>Protocollo di Rimedio: </strong>{dispositionEffect.remediationProtocol}
                        </div>
                    </div>

                    {/* BIAS 2: DELAY DISCOUNTING (REVENGE SIZING) */}
                    <div className={`p-4 rounded-xl border space-y-2 text-left ${
                        delayDiscounting.detected 
                            ? 'bg-amber-950/20 border-amber-500/30' 
                            : 'glass-subcard border-white/5'
                    }`}>
                        <div className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2 font-black text-white">
                                <History className={`w-4 h-4 ${delayDiscounting.detected ? 'text-amber-400' : 'text-emerald-400'}`} />
                                <span>{delayDiscounting.headline}</span>
                            </div>
                            <span className={`px-2 py-0.5 rounded text-[9px] font-bold ${
                                delayDiscounting.detected ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'
                            }`}>
                                {delayDiscounting.detected ? 'LEVA COMPULSIVA' : 'SIZE COSTANTE'}
                            </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-300 py-1 border-y border-white/[0.04]">
                            <div>Post-Loss Multiplier: <strong className={delayDiscounting.detected ? 'text-rose-400' : 'text-emerald-400'}>{delayDiscounting.maxPostLossMultiplier}x</strong></div>
                            <div>Revenge Entries: <strong className="text-amber-400">{delayDiscounting.doubledSizeCount}</strong></div>
                        </div>

                        <p className="text-[11px] text-slate-300 leading-relaxed font-sans">
                            {delayDiscounting.clinicalAssessment}
                        </p>

                        <div className="p-2.5 rounded-lg bg-black/30 border border-white/5 text-[10px] text-cyan-300">
                            <strong>Protocollo di Rimedio: </strong>{delayDiscounting.remediationProtocol}
                        </div>
                    </div>
                </div>
                </div>
            </GlowCard>

            {/* 9. CARD BLU RISALTO "CONSISTENCY FACTOR" (#2563EB) */}
            <GlowCard variant="blue" className="p-4 sm:p-5 bg-gradient-to-r from-blue-600/65 to-blue-800/75 text-white">
                <div className="space-y-2.5">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 blur-2xl rounded-full pointer-events-none" />

                    <div className="flex items-center justify-between relative z-10">
                        <div className="flex items-center gap-2">
                            <CheckCircle2 className="w-5 h-5 text-white" />
                            <span className="text-xs font-black uppercase tracking-wider font-mono">
                                CONSISTENCY FACTOR
                            </span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full bg-white text-[#2563EB] font-mono font-black text-xs shadow-md">
                            <AnimatedNumber value={82} format="integer" /> / 100 EXCELLENT
                        </span>
                    </div>

                    <p className="text-xs leading-relaxed font-sans text-blue-100 relative z-10">
                        La tua disciplina di esecuzione sui setup trend-following continua a generare edge istituzionale. Eliminare le uscite premature (early exits) sui trade vincenti porterà il tuo profit factor sopra 6.0.
                    </p>
                </div>
            </GlowCard>

        </div>
    );
};

export default TabStats;
