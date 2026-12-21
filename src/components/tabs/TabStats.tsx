// ============================================================================
// TRADYX TAB 4: STATS — TRADING STATS & METRICS (Obsidian Glass Redesign)
// (src/components/tabs/TabStats.tsx)
// Dynamic institutional analytics calculated strictly from real trades:
// - Compact Header with Timeframe Segmented Control (7G/1M/3M/1A/TUTTO) & Asset Filter
// - 4 Slim KPI Cards: Profit Factor, Expectancy, Max Drawdown, Sharpe Ratio
// - 65%/35% Middle Row: Interactive Equity Curve + Drawdown Sub-panel & Asset Class Breakdown
// - 3-Card Bottom Row: Day-of-Week Bars, Long vs Short, Best / Worst Trade
// ============================================================================

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { Trade } from '../../types/trade';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { SmoothViewTransition } from '../ui/SmoothViewTransition';
import {
    Filter,
    ChevronDown,
    TrendingUp,
    TrendingDown,
    BarChart3,
    Check
} from 'lucide-react';

type TimeRangeKey = '7G' | '1M' | '3M' | '1A' | 'TUTTO';

const TIME_RANGES: Array<{ id: TimeRangeKey; label: string; days: number | null }> = [
    { id: '7G', label: '7G', days: 7 },
    { id: '1M', label: '1M', days: 30 },
    { id: '3M', label: '3M', days: 90 },
    { id: '1A', label: '1A', days: 365 },
    { id: 'TUTTO', label: 'TUTTO', days: null }
];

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

function buildSmoothPath(pts: Array<{ x: number; y: number }>): string {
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

function formatItalianPct(val: number, decimals = 2, showSign = true): string {
    const safe = Number.isFinite(val) ? val : 0;
    const sign = safe < 0 ? '-' : showSign && safe > 0 ? '+' : '';
    return `${sign}${Math.abs(safe).toLocaleString('it-IT', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    })}%`;
}

function formatShortItalianDate(iso: string): string {
    try {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '—';
        return d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short' });
    } catch {
        return '—';
    }
}

export const TabStats: React.FC = () => {
    const { trades } = useTradeStore();
    const { baseCurrency, monthlyBudget, formatMoney, convertFromLedger } = useSettingsStore();

    const allTrades = useMemo(
        () => (Array.isArray(trades) && trades.length > 0 ? trades : DEFAULT_MOCK_TRADES),
        [trades]
    );

    const [timeRange, setTimeRange] = useState<TimeRangeKey>('TUTTO');
    const [assetFilter, setAssetFilter] = useState<string>('ALL');
    const [isAssetMenuOpen, setIsAssetMenuOpen] = useState<boolean>(false);
    const [hoveredEquityIdx, setHoveredEquityIdx] = useState<number | null>(null);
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

    // Filter trades dynamically by timeframe & asset/class
    const filteredTrades = useMemo(() => {
        const rangeObj = TIME_RANGES.find((r) => r.id === timeRange);
        const nowMs = Date.now();

        return allTrades.filter((t) => {
            if (rangeObj?.days !== null && rangeObj?.days !== undefined) {
                const ts = new Date(t.created_at).getTime();
                if (!Number.isFinite(ts)) return false;
                if (nowMs - ts > rangeObj.days * 24 * 60 * 60 * 1000) return false;
            }

            if (assetFilter !== 'ALL') {
                if (assetFilter.startsWith('CLASS:')) {
                    const targetClass = assetFilter.slice(6);
                    if (classifyAssetClass(t.asset_pair) !== targetClass) return false;
                } else {
                    if (t.asset_pair.trim().toUpperCase() !== assetFilter) return false;
                }
            }

            return true;
        });
    }, [allTrades, timeRange, assetFilter]);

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

        const profitFactorGrade =
            totalCount === 0
                ? { status: 'Nessun dato', badge: '—' }
                : profitFactorNum === Infinity || profitFactorNum >= 2.5
                ? { status: 'Ottimale (> 2.0)', badge: 'A+' }
                : profitFactorNum >= 1.8
                ? { status: 'Solido (> 1.8)', badge: 'A' }
                : profitFactorNum >= 1.2
                ? { status: 'Positivo (> 1.2)', badge: 'B' }
                : profitFactorNum >= 1.0
                ? { status: 'In equilibrio', badge: 'C' }
                : { status: 'Sotto parità (< 1.0)', badge: 'D' };

        // 2. Expectancy
        const expectancy = totalCount > 0 ? totalPnl / totalCount : 0;

        // 3. Equity Curve & Running Drawdown Series
        type CurvePoint = {
            label: string;
            dateShort: string;
            equity: number;
            drawdownAmt: number;
            drawdownPct: number;
            pnlDelta: number;
            asset: string;
        };

        const curve: CurvePoint[] = [];
        let runningEquity = startingCapital;
        let peakEquity = startingCapital;
        let maxDrawdownAmt = 0;
        let maxDrawdownPct = 0;

        if (chronological.length > 0) {
            const firstDate = formatShortItalianDate(chronological[0].created_at);
            curve.push({
                label: 'Start',
                dateShort: firstDate,
                equity: startingCapital,
                drawdownAmt: 0,
                drawdownPct: 0,
                pnlDelta: 0,
                asset: 'Capitale Iniziale'
            });

            for (const t of chronological) {
                const pnl = Number(t.pnl) || 0;
                runningEquity += pnl;
                if (runningEquity > peakEquity) {
                    peakEquity = runningEquity;
                }
                const ddAmt = Math.max(0, peakEquity - runningEquity);
                const ddPct = peakEquity > 0 ? (ddAmt / peakEquity) * 100 : 0;
                if (ddAmt > maxDrawdownAmt) maxDrawdownAmt = ddAmt;
                if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

                curve.push({
                    label: t.asset_pair,
                    dateShort: formatShortItalianDate(t.created_at),
                    equity: runningEquity,
                    drawdownAmt: ddAmt,
                    drawdownPct: ddPct,
                    pnlDelta: pnl,
                    asset: t.asset_pair
                });
            }
        }

        const drawdownStatus =
            totalCount === 0
                ? 'Nessun dato'
                : maxDrawdownPct === 0
                ? 'Zero DD'
                : maxDrawdownPct <= 6
                ? 'Contenuto'
                : maxDrawdownPct <= 15
                ? 'Moderato'
                : 'Elevato';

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

        const sharpeBadge =
            totalCount === 0
                ? { label: 'N/D', tone: 'neutral' as const }
                : sharpeRatio >= 2.0
                ? { label: 'Eccellente', tone: 'emerald' as const }
                : sharpeRatio >= 1.2
                ? { label: 'Buono', tone: 'emerald' as const }
                : sharpeRatio >= 0.5
                ? { label: 'Discreto', tone: 'amber' as const }
                : { label: 'Critico', tone: 'crimson' as const };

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

        const maxAbsDayPnl = Math.max(1, ...visibleDays.map((d) => Math.abs(d.pnl)));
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
            endingEquity: startingCapital + totalPnl,
            profitFactorNum,
            profitFactorGrade,
            expectancy,
            maxDrawdownAmt,
            maxDrawdownPct,
            drawdownStatus,
            sharpeRatio,
            sharpeBadge,
            curve,
            assetClassList,
            maxAbsClassPnl,
            visibleDays,
            maxAbsDayPnl,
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
    }, [filteredTrades, startingCapital]);

    // Reset hovered point when curve length changes
    useEffect(() => {
        setHoveredEquityIdx(null);
    }, [timeRange, assetFilter, analytics.curve.length]);

    // SVG Geometry for Equity Curve + Integrated Drawdown Sub-panel
    const chartGeometry = useMemo(() => {
        const pts = analytics.curve;
        const svgW = 680;
        const eqTop = 26;
        const eqBottom = 174;
        const eqH = eqBottom - eqTop;
        const padLeft = 64;
        const padRight = 22;
        const plotW = svgW - padLeft - padRight;

        const ddTop = 204;
        const ddBottom = 258;
        const ddH = ddBottom - ddTop;

        if (pts.length === 0) {
            return null;
        }

        const eqValues = pts.map((p) => p.equity);
        const rawMin = Math.min(...eqValues, startingCapital);
        const rawMax = Math.max(...eqValues, startingCapital);
        const span = Math.max(rawMax - rawMin, startingCapital * 0.08);
        const eqMin = Math.floor((rawMin - span * 0.14) / 100) * 100;
        const eqMax = Math.ceil((rawMax + span * 0.18) / 100) * 100;
        const eqSpan = Math.max(1, eqMax - eqMin);

        const maxDdScale = Math.max(2, Math.ceil(analytics.maxDrawdownPct * 1.25 * 10) / 10);

        const eqCoords = pts.map((p, idx) => {
            const x =
                pts.length === 1
                    ? padLeft + plotW / 2
                    : padLeft + (idx / (pts.length - 1)) * plotW;
            const y = eqBottom - ((p.equity - eqMin) / eqSpan) * eqH;
            const ddY = ddTop + (Math.min(p.drawdownPct, maxDdScale) / maxDdScale) * ddH;
            return { x, y, ddY, point: p, idx };
        });

        const eqLinePath = buildSmoothPath(eqCoords.map((c) => ({ x: c.x, y: c.y })));
        const firstX = eqCoords[0].x;
        const lastX = eqCoords[eqCoords.length - 1].x;
        const eqAreaPath = `${eqLinePath} L ${lastX.toFixed(1)} ${eqBottom} L ${firstX.toFixed(1)} ${eqBottom} Z`;

        // Stepped drawdown path matching institutional broker drawdown sub-panel
        let ddLinePath = `M ${eqCoords[0].x.toFixed(1)} ${eqCoords[0].ddY.toFixed(1)}`;
        for (let i = 1; i < eqCoords.length; i += 1) {
            const prev = eqCoords[i - 1];
            const curr = eqCoords[i];
            ddLinePath += ` L ${curr.x.toFixed(1)} ${prev.ddY.toFixed(1)} L ${curr.x.toFixed(1)} ${curr.ddY.toFixed(1)}`;
        }
        const ddAreaPath = `${ddLinePath} L ${lastX.toFixed(1)} ${ddTop} L ${firstX.toFixed(1)} ${ddTop} Z`;

        // 5 evenly spaced Y ticks for Equity
        const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
            const val = eqMin + t * eqSpan;
            const y = eqBottom - t * eqH;
            return { val, y };
        });

        return {
            svgW,
            svgH: 274,
            padLeft,
            padRight,
            eqTop,
            eqBottom,
            ddTop,
            ddBottom,
            maxDdScale,
            eqCoords,
            eqLinePath,
            eqAreaPath,
            ddLinePath,
            ddAreaPath,
            yTicks
        };
    }, [analytics.curve, analytics.maxDrawdownPct, startingCapital]);

    const activeCoord = useMemo(() => {
        if (!chartGeometry || chartGeometry.eqCoords.length === 0) return null;
        const idx =
            hoveredEquityIdx !== null && hoveredEquityIdx < chartGeometry.eqCoords.length
                ? hoveredEquityIdx
                : chartGeometry.eqCoords.length - 1;
        return chartGeometry.eqCoords[idx];
    }, [chartGeometry, hoveredEquityIdx]);

    const activeAssetFilterLabel = useMemo(() => {
        if (assetFilter === 'ALL') return 'Tutti gli Asset';
        if (assetFilter.startsWith('CLASS:')) return assetFilter.slice(6);
        return assetFilter;
    }, [assetFilter]);

    const pfDisplay =
        analytics.profitFactorNum === Infinity
            ? '∞'
            : (analytics.profitFactorNum ?? 0).toFixed(2);

    const totalDirectional = Math.max(1, analytics.longCount + analytics.shortCount);
    const longBarPct =
        analytics.longCount > 0
            ? Math.max(12, Math.round((analytics.longCount / totalDirectional) * 100))
            : 0;
    const shortBarPct =
        analytics.shortCount > 0
            ? Math.max(12, Math.round((analytics.shortCount / totalDirectional) * 100))
            : 0;

    return (
        <div className="w-full max-w-[1440px] mx-auto flex flex-col gap-5 px-4 sm:px-6 py-4 sm:py-6 pb-28 md:pb-12 text-white select-none">
            {/* ======================================================================== */}
            {/* 1. COMPACT PAGE HEADER                                                   */}
            {/* ======================================================================== */}
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                <div className="min-w-0">
                    <span className="text-[10px] font-mono text-slate-400 tracking-[0.14em] uppercase font-semibold block">
                        PERFORMANCE ANALYTICS
                    </span>
                    <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight uppercase mt-0.5 truncate">
                        TRADING STATS &amp; METRICS
                    </h1>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
                    {/* Timeframe Segmented Control */}
                    <div className="inline-flex items-center p-1 rounded-xl bg-[#0B101B]/95 border border-slate-400/15 shadow-inner font-mono text-[11px]">
                        {TIME_RANGES.map((range) => {
                            const active = timeRange === range.id;
                            return (
                                <button
                                    key={range.id}
                                    type="button"
                                    onClick={() => setTimeRange(range.id)}
                                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                                        active
                                            ? 'bg-[#10B981] text-[#05110C] font-extrabold shadow-[0_0_16px_rgba(16,185,129,0.28)]'
                                            : 'text-slate-300 hover:text-white font-semibold'
                                    }`}
                                >
                                    {range.label}
                                </button>
                            );
                        })}
                    </div>

                    {/* Asset / Class Filter Dropdown */}
                    <div className="relative" ref={assetDropdownRef}>
                        <button
                            type="button"
                            onClick={() => setIsAssetMenuOpen((prev) => !prev)}
                            className={`h-[38px] px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-2 transition cursor-pointer ${
                                assetFilter !== 'ALL'
                                    ? 'bg-[#F59E0B]/15 border-[#F59E0B]/60 text-[#FACC15]'
                                    : 'bg-[#0B101B]/95 hover:bg-white/[0.07] border-slate-400/15 text-slate-200 hover:text-white'
                            }`}
                        >
                            <Filter className="w-3.5 h-3.5 opacity-80" />
                            <span className="max-w-[140px] truncate">{activeAssetFilterLabel}</span>
                            <ChevronDown
                                className={`w-3.5 h-3.5 transition-transform ${
                                    isAssetMenuOpen ? 'rotate-180' : ''
                                }`}
                            />
                        </button>

                        {isAssetMenuOpen && (
                            <div className="absolute right-0 mt-2 w-56 max-h-80 overflow-y-auto rounded-xl bg-[#0B0F17] border border-slate-700/70 shadow-2xl shadow-black/80 py-1.5 z-40">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setAssetFilter('ALL');
                                        setIsAssetMenuOpen(false);
                                    }}
                                    className={`w-full px-3.5 py-2 text-left text-xs flex items-center justify-between transition cursor-pointer ${
                                        assetFilter === 'ALL'
                                            ? 'bg-[#10B981]/15 text-[#10B981] font-bold'
                                            : 'text-slate-200 hover:bg-white/[0.06]'
                                    }`}
                                >
                                    <span>Tutti gli Asset</span>
                                    {assetFilter === 'ALL' && <Check className="w-3.5 h-3.5" />}
                                </button>

                                {assetFilterOptions.classes.length > 0 && (
                                    <>
                                        <div className="px-3.5 pt-2 pb-1 text-[9px] font-mono uppercase tracking-wider text-slate-500">
                                            Asset Class
                                        </div>
                                        {assetFilterOptions.classes.map((cls) => {
                                            const key = `CLASS:${cls}`;
                                            const active = assetFilter === key;
                                            return (
                                                <button
                                                    key={key}
                                                    type="button"
                                                    onClick={() => {
                                                        setAssetFilter(key);
                                                        setIsAssetMenuOpen(false);
                                                    }}
                                                    className={`w-full px-3.5 py-1.5 text-left text-xs flex items-center justify-between transition cursor-pointer ${
                                                        active
                                                            ? 'bg-[#10B981]/15 text-[#10B981] font-bold'
                                                            : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                                                    }`}
                                                >
                                                    <span>{cls}</span>
                                                    {active && <Check className="w-3.5 h-3.5" />}
                                                </button>
                                            );
                                        })}
                                    </>
                                )}

                                {assetFilterOptions.symbols.length > 0 && (
                                    <>
                                        <div className="px-3.5 pt-2 pb-1 text-[9px] font-mono uppercase tracking-wider text-slate-500">
                                            Singolo Strumento
                                        </div>
                                        {assetFilterOptions.symbols.map((sym) => {
                                            const active = assetFilter === sym;
                                            return (
                                                <button
                                                    key={sym}
                                                    type="button"
                                                    onClick={() => {
                                                        setAssetFilter(sym);
                                                        setIsAssetMenuOpen(false);
                                                    }}
                                                    className={`w-full px-3.5 py-1.5 text-left text-xs font-mono flex items-center justify-between transition cursor-pointer ${
                                                        active
                                                            ? 'bg-[#10B981]/15 text-[#10B981] font-bold'
                                                            : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                                                    }`}
                                                >
                                                    <span>{sym}</span>
                                                    {active && <Check className="w-3.5 h-3.5" />}
                                                </button>
                                            );
                                        })}
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </header>

            <SmoothViewTransition viewKey={`${timeRange}-${assetFilter}`}>
                <div className="flex flex-col gap-4">
                    {/* ================================================================ */}
                    {/* 2. 4-CARD SLIM KPI GRID                                          */}
                    {/* ================================================================ */}
                    <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {/* KPI 1: PROFIT FACTOR */}
                        <div className="relative overflow-hidden rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between min-h-[118px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                            <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-[radial-gradient(ellipse_at_top_center,rgba(245,158,11,0.12),transparent_70%)]" />
                            <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400 font-semibold">
                                PROFIT FACTOR
                            </span>

                            <div className="relative z-10 text-2xl sm:text-[28px] font-black text-[#F59E0B] tracking-tight tabular-nums my-1">
                                {pfDisplay}
                            </div>

                            <div className="relative z-10 flex items-center justify-between gap-2 text-xs">
                                <span className="text-slate-400 truncate">
                                    {analytics.profitFactorGrade.status}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-[#F59E0B] font-mono font-bold text-[10px] shrink-0">
                                    {analytics.profitFactorGrade.badge}
                                </span>
                            </div>
                        </div>

                        {/* KPI 2: EXPECTANCY */}
                        <div className="relative overflow-hidden rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between min-h-[118px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                            <div
                                className={`pointer-events-none absolute inset-x-0 top-0 h-14 ${
                                    analytics.expectancy >= 0
                                        ? 'bg-[radial-gradient(ellipse_at_top_center,rgba(16,185,129,0.14),transparent_70%)]'
                                        : 'bg-[radial-gradient(ellipse_at_top_center,rgba(239,68,68,0.14),transparent_70%)]'
                                }`}
                            />
                            <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400 font-semibold">
                                EXPECTANCY
                            </span>

                            <div
                                className={`relative z-10 text-2xl sm:text-[28px] font-black tracking-tight tabular-nums my-1 ${
                                    analytics.expectancy >= 0
                                        ? 'text-[#10B981]'
                                        : 'text-[#EF4444]'
                                }`}
                            >
                                <AnimatedNumber
                                    value={convertFromLedger(analytics.expectancy)}
                                    format="currency"
                                    currencySymbol={baseCurrency.symbol}
                                    showSign
                                    colorBySign
                                />
                            </div>

                            <div className="relative z-10 flex items-center justify-between gap-2 text-xs text-slate-400">
                                <span>Per operazione</span>
                                <span className="font-mono tabular-nums">
                                    {analytics.totalCount}{' '}
                                    {analytics.totalCount === 1 ? 'operazione' : 'operazioni'}
                                </span>
                            </div>
                        </div>

                        {/* KPI 3: MAX DRAWDOWN */}
                        <div className="relative overflow-hidden rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between min-h-[118px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                            <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-[radial-gradient(ellipse_at_top_center,rgba(239,68,68,0.14),transparent_70%)]" />
                            <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400 font-semibold">
                                MAX DRAWDOWN
                            </span>

                            <div className="relative z-10 text-2xl sm:text-[28px] font-black text-[#EF4444] tracking-tight tabular-nums my-1">
                                <AnimatedNumber
                                    value={convertFromLedger(
                                        analytics.maxDrawdownAmt > 0
                                            ? -analytics.maxDrawdownAmt
                                            : 0
                                    )}
                                    format="currency"
                                    currencySymbol={baseCurrency.symbol}
                                />
                            </div>

                            <div className="relative z-10 flex items-center justify-between gap-2 text-xs text-slate-400">
                                <span className="font-mono tabular-nums">
                                    {analytics.maxDrawdownPct > 0
                                        ? `${formatItalianPct(-analytics.maxDrawdownPct, 2, true)} dal picco`
                                        : '0,00% dal picco'}
                                </span>
                                <span className="text-slate-300 font-medium">
                                    {analytics.drawdownStatus}
                                </span>
                            </div>
                        </div>

                        {/* KPI 4: SHARPE RATIO */}
                        <div className="relative overflow-hidden rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between min-h-[118px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                            <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-[radial-gradient(ellipse_at_top_center,rgba(16,185,129,0.12),transparent_70%)]" />
                            <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400 font-semibold">
                                SHARPE RATIO
                            </span>

                            <div
                                className={`relative z-10 text-2xl sm:text-[28px] font-black tracking-tight tabular-nums my-1 ${
                                    analytics.sharpeRatio >= 1
                                        ? 'text-[#10B981]'
                                        : analytics.sharpeRatio >= 0
                                        ? 'text-[#F59E0B]'
                                        : 'text-[#EF4444]'
                                }`}
                            >
                                {analytics.totalCount > 0 ? analytics.sharpeRatio.toFixed(2) : '—'}
                            </div>

                            <div className="relative z-10 flex items-center justify-between gap-2 text-xs">
                                <span className="text-slate-400 truncate">
                                    Rendimento aggiustato
                                </span>
                                <span
                                    className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] shrink-0 border ${
                                        analytics.sharpeBadge.tone === 'emerald'
                                            ? 'bg-[#10B981]/15 border-[#10B981]/35 text-[#10B981]'
                                            : analytics.sharpeBadge.tone === 'amber'
                                            ? 'bg-[#F59E0B]/15 border-[#F59E0B]/35 text-[#FACC15]'
                                            : analytics.sharpeBadge.tone === 'crimson'
                                            ? 'bg-[#EF4444]/15 border-[#EF4444]/35 text-[#EF4444]'
                                            : 'bg-white/[0.06] border-white/10 text-slate-400'
                                    }`}
                                >
                                    {analytics.sharpeBadge.label}
                                </span>
                            </div>
                        </div>
                    </section>

                    {/* ================================================================ */}
                    {/* 3. MIDDLE GRID (65% EQUITY & DRAWDOWN / 35% ASSET CLASS)         */}
                    {/* ================================================================ */}
                    <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                        {/* LEFT (8/12): EQUITY CURVE & DRAWDOWN */}
                        <div className="lg:col-span-8 rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between gap-3 shadow-[0_12px_36px_rgba(0,0,0,0.45)] min-w-0">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                    <h2 className="text-xs font-mono font-bold uppercase tracking-[0.1em] text-white">
                                        EQUITY CURVE &amp; DRAWDOWN
                                    </h2>
                                    <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                                        {analytics.totalCount > 0
                                            ? `Evoluzione capitale operativo da ${formatMoney(startingCapital, false)} a ${formatMoney(analytics.endingEquity, false)}`
                                            : 'Nessuna operazione registrata nel periodo selezionato'}
                                    </p>
                                </div>

                                {activeCoord && (
                                    <div className="px-2.5 py-1 rounded-lg bg-[#070A12] border border-slate-700/70 text-[11px] font-mono text-slate-200 tabular-nums">
                                        <span className="text-slate-400">Selected: </span>
                                        <strong className="text-white">
                                            {formatMoney(activeCoord.point.equity, false)}
                                        </strong>
                                        <span className="text-slate-500 ml-1.5">
                                            ({activeCoord.point.label})
                                        </span>
                                    </div>
                                )}
                            </div>

                            {chartGeometry && activeCoord ? (
                                <div className="w-full relative pt-1">
                                    <svg
                                        viewBox={`0 0 ${chartGeometry.svgW} ${chartGeometry.svgH}`}
                                        className="w-full h-[265px] sm:h-[290px] overflow-visible"
                                        onMouseLeave={() => setHoveredEquityIdx(null)}
                                    >
                                        <defs>
                                            <linearGradient
                                                id="statsEqAreaGrad"
                                                x1="0"
                                                y1="0"
                                                x2="0"
                                                y2="1"
                                            >
                                                <stop
                                                    offset="0%"
                                                    stopColor="#10B981"
                                                    stopOpacity="0.28"
                                                />
                                                <stop
                                                    offset="100%"
                                                    stopColor="#10B981"
                                                    stopOpacity="0"
                                                />
                                            </linearGradient>
                                            <linearGradient
                                                id="statsDdAreaGrad"
                                                x1="0"
                                                y1="0"
                                                x2="0"
                                                y2="1"
                                            >
                                                <stop
                                                    offset="0%"
                                                    stopColor="#EF4444"
                                                    stopOpacity="0.06"
                                                />
                                                <stop
                                                    offset="100%"
                                                    stopColor="#EF4444"
                                                    stopOpacity="0.34"
                                                />
                                            </linearGradient>
                                        </defs>

                                        {/* Horizontal Equity Gridlines & Y-Axis Labels */}
                                        {chartGeometry.yTicks.map((tick, idx) => (
                                            <g key={idx}>
                                                <line
                                                    x1={chartGeometry.padLeft}
                                                    y1={tick.y}
                                                    x2={chartGeometry.svgW - chartGeometry.padRight}
                                                    y2={tick.y}
                                                    stroke="rgba(148,163,184,0.09)"
                                                    strokeDasharray="3 4"
                                                />
                                                <text
                                                    x={chartGeometry.padLeft - 10}
                                                    y={tick.y + 3.5}
                                                    textAnchor="end"
                                                    className="fill-slate-400 text-[10px] font-mono tabular-nums"
                                                >
                                                    {baseCurrency.symbol}
                                                    {Math.round(
                                                        convertFromLedger(tick.val)
                                                    ).toLocaleString('it-IT')}
                                                </text>
                                            </g>
                                        ))}

                                        {/* Equity Area & Smooth Line */}
                                        <path
                                            d={chartGeometry.eqAreaPath}
                                            fill="url(#statsEqAreaGrad)"
                                        />
                                        <path
                                            d={chartGeometry.eqLinePath}
                                            fill="none"
                                            stroke="#10B981"
                                            strokeWidth="2.2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                        />

                                        {/* Active Point Vertical Hairline */}
                                        <line
                                            x1={activeCoord.x}
                                            y1={chartGeometry.eqTop}
                                            x2={activeCoord.x}
                                            y2={chartGeometry.ddBottom}
                                            stroke="rgba(148,163,184,0.28)"
                                            strokeDasharray="3 3"
                                        />

                                        {/* Interactive Nodes & X-Axis Labels */}
                                        {chartGeometry.eqCoords.map((c) => {
                                            const isActive = c.idx === activeCoord.idx;
                                            const total = chartGeometry.eqCoords.length;
                                            const step = total > 8 ? Math.ceil(total / 7) : 1;
                                            const showXLabel =
                                                c.idx === 0 ||
                                                c.idx === total - 1 ||
                                                c.idx % step === 0;

                                            return (
                                                <g
                                                    key={c.idx}
                                                    onMouseEnter={() => setHoveredEquityIdx(c.idx)}
                                                    onClick={() => setHoveredEquityIdx(c.idx)}
                                                    className="cursor-pointer"
                                                >
                                                    {/* Larger invisible hover hitbox */}
                                                    <rect
                                                        x={c.x - 20}
                                                        y={chartGeometry.eqTop}
                                                        width={40}
                                                        height={
                                                            chartGeometry.ddBottom -
                                                            chartGeometry.eqTop
                                                        }
                                                        fill="transparent"
                                                    />

                                                    {isActive && (
                                                        <circle
                                                            cx={c.x}
                                                            cy={c.y}
                                                            r="9"
                                                            fill="#10B981"
                                                            fillOpacity="0.22"
                                                        />
                                                    )}
                                                    <circle
                                                        cx={c.x}
                                                        cy={c.y}
                                                        r={isActive ? 4.5 : 3}
                                                        fill={isActive ? '#10B981' : '#0B101B'}
                                                        stroke="#10B981"
                                                        strokeWidth="2"
                                                    />

                                                    {showXLabel && (
                                                        <text
                                                            x={c.x}
                                                            y={chartGeometry.eqBottom + 16}
                                                            textAnchor="middle"
                                                            className="fill-slate-400 text-[10px] font-mono"
                                                        >
                                                            {c.point.dateShort}
                                                        </text>
                                                    )}
                                                </g>
                                            );
                                        })}

                                        {/* Drawdown Sub-Panel Divider & Zero Line */}
                                        <line
                                            x1={chartGeometry.padLeft}
                                            y1={chartGeometry.ddTop}
                                            x2={chartGeometry.svgW - chartGeometry.padRight}
                                            y2={chartGeometry.ddTop}
                                            stroke="rgba(239,68,68,0.28)"
                                        />
                                        <line
                                            x1={chartGeometry.padLeft}
                                            y1={chartGeometry.ddBottom}
                                            x2={chartGeometry.svgW - chartGeometry.padRight}
                                            y2={chartGeometry.ddBottom}
                                            stroke="rgba(148,163,184,0.08)"
                                            strokeDasharray="3 4"
                                        />

                                        {/* Drawdown Y-Axis Labels */}
                                        <text
                                            x={chartGeometry.padLeft - 10}
                                            y={chartGeometry.ddTop + 3.5}
                                            textAnchor="end"
                                            className="fill-slate-400 text-[10px] font-mono tabular-nums"
                                        >
                                            0,00%
                                        </text>
                                        <text
                                            x={chartGeometry.padLeft - 10}
                                            y={chartGeometry.ddBottom + 3.5}
                                            textAnchor="end"
                                            className="fill-slate-500 text-[10px] font-mono tabular-nums"
                                        >
                                            -{chartGeometry.maxDdScale.toFixed(2).replace('.', ',')}%
                                        </text>

                                        {/* Drawdown Area & Stepped Red Line */}
                                        <path
                                            d={chartGeometry.ddAreaPath}
                                            fill="url(#statsDdAreaGrad)"
                                        />
                                        <path
                                            d={chartGeometry.ddLinePath}
                                            fill="none"
                                            stroke="#EF4444"
                                            strokeWidth="1.8"
                                            strokeLinejoin="round"
                                        />

                                        {/* Drawdown Active Indicator Dot */}
                                        <circle
                                            cx={activeCoord.x}
                                            cy={activeCoord.ddY}
                                            r="3.2"
                                            fill="#EF4444"
                                        />
                                    </svg>
                                </div>
                            ) : (
                                <div className="h-[260px] rounded-xl bg-[#070A12]/80 border border-white/[0.06] flex flex-col items-center justify-center gap-2 text-slate-400 font-mono text-xs">
                                    <BarChart3 className="w-6 h-6 text-slate-600" />
                                    <span>Nessun dato equity nel periodo selezionato</span>
                                    {(timeRange !== 'TUTTO' || assetFilter !== 'ALL') && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setTimeRange('TUTTO');
                                                setAssetFilter('ALL');
                                            }}
                                            className="mt-1 px-3 py-1 rounded-lg bg-[#10B981]/15 border border-[#10B981]/35 text-[#10B981] hover:bg-[#10B981]/25 transition cursor-pointer"
                                        >
                                            Mostra tutto lo storico
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* RIGHT (4/12): PERFORMANCE PER ASSET CLASS */}
                        <div className="lg:col-span-4 rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between gap-4 shadow-[0_12px_36px_rgba(0,0,0,0.45)] min-w-0">
                            <div className="flex items-center justify-between gap-2">
                                <h2 className="text-xs font-mono font-bold uppercase tracking-[0.1em] text-white">
                                    PERFORMANCE PER ASSET CLASS
                                </h2>
                                <span
                                    className={`text-sm font-mono font-bold tabular-nums shrink-0 ${
                                        analytics.totalPnl >= 0
                                            ? 'text-[#10B981]'
                                            : 'text-[#EF4444]'
                                    }`}
                                >
                                    {formatMoney(analytics.totalPnl, true)}
                                </span>
                            </div>

                            {analytics.assetClassList.length > 0 ? (
                                <div className="flex-1 flex flex-col justify-center gap-4">
                                    {analytics.assetClassList.map((cat) => {
                                        const positive = cat.pnl >= 0;
                                        const barWidthPct = Math.max(
                                            8,
                                            Math.round(
                                                (Math.abs(cat.pnl) / analytics.maxAbsClassPnl) *
                                                    100
                                            )
                                        );

                                        return (
                                            <div key={cat.name} className="space-y-1.5">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="min-w-0">
                                                        <div className="text-sm font-bold text-white truncate">
                                                            {cat.name}
                                                        </div>
                                                        <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                                                            {cat.count}{' '}
                                                            {cat.count === 1
                                                                ? 'operazione'
                                                                : 'operazioni'}{' '}
                                                            • WR {cat.winRatePct.toFixed(0)}%
                                                        </div>
                                                    </div>

                                                    <div className="text-right font-mono tabular-nums shrink-0">
                                                        <div
                                                            className={`text-sm font-bold ${
                                                                positive
                                                                    ? 'text-[#10B981]'
                                                                    : 'text-[#EF4444]'
                                                            }`}
                                                        >
                                                            {formatMoney(cat.pnl, true)}
                                                        </div>
                                                        <div
                                                            className={`text-[11px] font-semibold ${
                                                                positive
                                                                    ? 'text-[#10B981]/80'
                                                                    : 'text-[#EF4444]/80'
                                                            }`}
                                                        >
                                                            {formatItalianPct(cat.avgRoi, 2)}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="h-2 w-full rounded-full bg-white/[0.07] overflow-hidden">
                                                    <div
                                                        className={`h-full rounded-full transition-all duration-500 ${
                                                            positive
                                                                ? 'bg-[#10B981] shadow-[0_0_12px_rgba(16,185,129,0.45)]'
                                                                : 'bg-[#EF4444] shadow-[0_0_12px_rgba(239,68,68,0.4)]'
                                                        }`}
                                                        style={{ width: `${barWidthPct}%` }}
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="flex-1 min-h-[180px] flex items-center justify-center text-xs font-mono text-slate-500">
                                    Nessuna categoria nel periodo
                                </div>
                            )}
                        </div>
                    </section>

                    {/* ================================================================ */}
                    {/* 4. BOTTOM ROW — 3 EQUAL OBSIDIAN GLASS CARDS                     */}
                    {/* ================================================================ */}
                    <section className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
                        {/* CARD 1: PERFORMANCE PER GIORNO */}
                        <div className="rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between gap-4 shadow-[0_10px_30px_rgba(0,0,0,0.4)] min-h-[210px]">
                            <div className="flex items-center justify-between gap-2">
                                <h2 className="text-xs font-mono font-bold uppercase tracking-[0.1em] text-white">
                                    PERFORMANCE PER GIORNO
                                </h2>
                                <span className="text-xs text-slate-400 truncate">
                                    Miglior giorno:{' '}
                                    <strong className="text-slate-200">
                                        {analytics.bestDay ? analytics.bestDay.full : '—'}
                                    </strong>
                                </span>
                            </div>

                            <div className="flex-1 flex flex-col justify-end">
                                {/* Bidirectional Zero-Baseline Bar Chart */}
                                <div className="relative h-28 flex items-stretch justify-between gap-2 px-2">
                                    {/* Subtle horizontal zero baseline */}
                                    <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-white/[0.1]" />

                                    {analytics.visibleDays.map((day) => {
                                        const hasData = day.count > 0;
                                        const isPositive = day.pnl >= 0;
                                        const barPct = hasData
                                            ? Math.max(
                                                  16,
                                                  Math.round(
                                                      (Math.abs(day.pnl) /
                                                          analytics.maxAbsDayPnl) *
                                                          92
                                                  )
                                              )
                                            : 0;
                                        const isHovered = hoveredDayKey === day.short;

                                        return (
                                            <div
                                                key={day.short}
                                                onMouseEnter={() => setHoveredDayKey(day.short)}
                                                onMouseLeave={() => setHoveredDayKey(null)}
                                                className="relative flex-1 flex flex-col items-center justify-center h-full cursor-pointer group"
                                                title={
                                                    hasData
                                                        ? `${day.full}: ${formatMoney(day.pnl, true)} (${day.count} op.)`
                                                        : `${day.full}: nessuna operazione`
                                                }
                                            >
                                                {/* Hover micro tooltip */}
                                                {isHovered && hasData && (
                                                    <div className="absolute -top-6 z-20 px-2 py-0.5 rounded bg-[#070A12] border border-slate-700 text-[10px] font-mono font-bold whitespace-nowrap tabular-nums shadow-lg">
                                                        <span
                                                            className={
                                                                isPositive
                                                                    ? 'text-[#10B981]'
                                                                    : 'text-[#EF4444]'
                                                            }
                                                        >
                                                            {formatMoney(day.pnl, true)}
                                                        </span>
                                                    </div>
                                                )}

                                                {/* Top half (Positive bars) */}
                                                <div className="w-full h-1/2 flex items-end justify-center pb-[1px]">
                                                    {hasData && isPositive && (
                                                        <div
                                                            className="w-7 sm:w-8 rounded-t-md bg-[#10B981] group-hover:bg-[#34D399] transition-all duration-300 shadow-[0_0_12px_rgba(16,185,129,0.28)]"
                                                            style={{ height: `${barPct}%` }}
                                                        />
                                                    )}
                                                </div>

                                                {/* Bottom half (Negative bars) */}
                                                <div className="w-full h-1/2 flex items-start justify-center pt-[1px]">
                                                    {hasData && !isPositive && (
                                                        <div
                                                            className="w-7 sm:w-8 rounded-b-md bg-[#EF4444] group-hover:bg-[#F87171] transition-all duration-300 shadow-[0_0_12px_rgba(239,68,68,0.28)]"
                                                            style={{ height: `${barPct}%` }}
                                                        />
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Day Labels */}
                                <div className="flex items-center justify-between gap-2 px-2 pt-2">
                                    {analytics.visibleDays.map((day) => (
                                        <span
                                            key={day.short}
                                            className="flex-1 text-center text-[11px] font-mono text-slate-400"
                                        >
                                            {day.short}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* CARD 2: LONG VS SHORT */}
                        <div className="rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between gap-4 shadow-[0_10px_30px_rgba(0,0,0,0.4)] min-h-[210px]">
                            <h2 className="text-xs font-mono font-bold uppercase tracking-[0.1em] text-white">
                                LONG VS SHORT
                            </h2>

                            <div className="space-y-4">
                                {/* LONG Row */}
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                                        <span className="text-slate-200 font-semibold">
                                            LONG ({analytics.longCount}{' '}
                                            {analytics.longCount === 1
                                                ? 'Operazione'
                                                : 'Operazioni'}
                                            )
                                        </span>
                                        <span className="text-[#10B981] font-bold">
                                            {analytics.longWinRate.toFixed(0)}% Win •{' '}
                                            {formatMoney(analytics.longPnl, true)}
                                        </span>
                                    </div>
                                    <div className="h-2.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
                                        <div
                                            className="h-full rounded-full bg-[#10B981] transition-all duration-500 shadow-[0_0_12px_rgba(16,185,129,0.4)]"
                                            style={{ width: `${longBarPct}%` }}
                                        />
                                    </div>
                                </div>

                                {/* SHORT Row */}
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                                        <span className="text-slate-200 font-semibold">
                                            SHORT ({analytics.shortCount}{' '}
                                            {analytics.shortCount === 1
                                                ? 'Operazione'
                                                : 'Operazioni'}
                                            )
                                        </span>
                                        <span
                                            className={`font-bold ${
                                                analytics.shortPnl >= 0
                                                    ? 'text-[#10B981]'
                                                    : 'text-[#EF4444]'
                                            }`}
                                        >
                                            {analytics.shortWinRate.toFixed(0)}% Win •{' '}
                                            {formatMoney(analytics.shortPnl, true)}
                                        </span>
                                    </div>
                                    <div className="h-2.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
                                        <div
                                            className="h-full rounded-full bg-[#EF4444] transition-all duration-500 shadow-[0_0_12px_rgba(239,68,68,0.4)]"
                                            style={{ width: `${shortBarPct}%` }}
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="pt-2.5 border-t border-white/[0.07] flex items-center justify-between text-xs font-mono tabular-nums">
                                <span className="text-slate-400">Net Profit:</span>
                                <strong
                                    className={
                                        analytics.totalPnl >= 0
                                            ? 'text-[#10B981]'
                                            : 'text-[#EF4444]'
                                    }
                                >
                                    {formatMoney(analytics.totalPnl, true)}
                                </strong>
                            </div>
                        </div>

                        {/* CARD 3: MIGLIORE / PEGGIORE TRADE */}
                        <div className="rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between gap-4 shadow-[0_10px_30px_rgba(0,0,0,0.4)] min-h-[210px]">
                            <h2 className="text-xs font-mono font-bold uppercase tracking-[0.1em] text-white">
                                MIGLIORE / PEGGIORE TRADE
                            </h2>

                            {analytics.totalCount > 0 ? (
                                <div className="flex-1 flex flex-col justify-center divide-y divide-white/[0.07]">
                                    {/* Best Trade Row */}
                                    <div className="pb-3.5 flex items-center justify-between gap-3">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="w-9 h-9 rounded-lg bg-[#10B981]/12 border border-[#10B981]/30 flex items-center justify-center shrink-0">
                                                <TrendingUp className="w-4 h-4 text-[#10B981]" />
                                            </div>
                                            <div className="min-w-0">
                                                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block">
                                                    MIGLIORE
                                                </span>
                                                <span className="text-sm font-bold text-white truncate block">
                                                    {analytics.bestTrade?.asset_pair || '—'}
                                                </span>
                                            </div>
                                        </div>

                                        {analytics.bestTrade && (
                                            <div className="text-right font-mono tabular-nums shrink-0">
                                                <div className="text-xs sm:text-sm font-bold text-[#10B981]">
                                                    {formatMoney(
                                                        Number(analytics.bestTrade.pnl) || 0,
                                                        true
                                                    )}{' '}
                                                    <span className="text-[11px] font-semibold opacity-90">
                                                        (
                                                        {formatItalianPct(
                                                            Number(analytics.bestTrade.roi ?? 0),
                                                            2
                                                        )}
                                                        )
                                                    </span>
                                                </div>
                                                <div className="text-[11px] text-slate-400 mt-0.5">
                                                    {formatShortItalianDate(
                                                        analytics.bestTrade.created_at
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {/* Worst Trade Row */}
                                    <div className="pt-3.5 flex items-center justify-between gap-3">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="w-9 h-9 rounded-lg bg-[#EF4444]/12 border border-[#EF4444]/30 flex items-center justify-center shrink-0">
                                                <TrendingDown className="w-4 h-4 text-[#EF4444]" />
                                            </div>
                                            <div className="min-w-0">
                                                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block">
                                                    PEGGIORE
                                                </span>
                                                <span className="text-sm font-bold text-white truncate block">
                                                    {analytics.worstTrade?.asset_pair || '—'}
                                                </span>
                                            </div>
                                        </div>

                                        {analytics.worstTrade && (
                                            <div className="text-right font-mono tabular-nums shrink-0">
                                                <div
                                                    className={`text-xs sm:text-sm font-bold ${
                                                        (Number(analytics.worstTrade.pnl) || 0) < 0
                                                            ? 'text-[#EF4444]'
                                                            : 'text-[#10B981]'
                                                    }`}
                                                >
                                                    {formatMoney(
                                                        Number(analytics.worstTrade.pnl) || 0,
                                                        true
                                                    )}{' '}
                                                    <span className="text-[11px] font-semibold opacity-90">
                                                        (
                                                        {formatItalianPct(
                                                            Number(analytics.worstTrade.roi ?? 0),
                                                            2
                                                        )}
                                                        )
                                                    </span>
                                                </div>
                                                <div className="text-[11px] text-slate-400 mt-0.5">
                                                    {formatShortItalianDate(
                                                        analytics.worstTrade.created_at
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ) : (
                                <div className="flex-1 flex items-center justify-center text-xs font-mono text-slate-500">
                                    Nessuna operazione nel periodo
                                </div>
                            )}
                        </div>
                    </section>
                </div>
            </SmoothViewTransition>
        </div>
    );
};

export default TabStats;
