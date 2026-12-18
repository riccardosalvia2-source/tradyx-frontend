// ============================================================================
// TRADYX ATLAS — FULL-ISOLATION COUNTRY DRILL-DOWN PANEL (ZERO OVERLAP)
// (src/components/atlas/CountryDrilldownDrawer.tsx)
// Rendered in a dedicated fixed inset-0 z-[100] bg-[#08090C] container while
// Mapbox3DGlobe is completely hidden (display: none) -> physically impossible
// for map lights or canvas elements to overlap charts or tables.
// ZERO 1-second setInterval in this component (delegated strictly to LiveMarketsTable).
// ============================================================================

import React, { useState, useEffect, useMemo } from 'react';
import {
    ArrowLeft,
    Activity,
    Newspaper,
    BarChart3,
    ExternalLink,
    Sparkles,
    Search,
    RefreshCw,
    Zap,
    Clock,
    Cpu,
    ChevronDown,
    ChevronUp,
    GitBranch,
    Star,
    ArrowUpRight,
    LayoutGrid,
    X,
    TrendingUp,
    TrendingDown
} from 'lucide-react';
import { GlobalHub, AtlasLiveAsset, AtlasNewsItem } from '../../types/atlas';
import { PreselectedTradeAsset } from '../../store/useAtlasTradeStore';
import { getExchangeStatus } from '../../data/globalHubs';
import {
    buildCountryLocalAssets,
    buildGlobalBaselineAssets
} from '../../services/atlasMarketService';
import { fetchCountryNewsWithAIImpact } from '../../services/atlasNewsService';
import { fetchCountryMacroData, EnrichedMacroResult } from '../../services/atlasMacroService';
import { LiveMarketsTable } from './LiveMarketsTable';
import { MacroFdiChartsSection } from './MacroFdiChartsSection';
import { SmoothViewTransition } from '../ui/SmoothViewTransition';
import { motion } from 'framer-motion';

type DrawerMainTab = 'OVERVIEW' | 'MARKETS' | 'NEWS' | 'MACRO';

const STATIC_GLOBAL_ASSETS = buildGlobalBaselineAssets();
const FDI_RING_COLORS = ['#10B981', '#38BDF8', '#FACC15', '#818CF8', '#F472B6', '#FB923C'];

function buildSafeNewsUrl(rawUrl?: string | null, title?: string): string {
    const trimmed = (rawUrl || '').trim();
    if (trimmed && trimmed !== '#' && !trimmed.toLowerCase().startsWith('javascript:')) {
        if (/^https?:\/\//i.test(trimmed)) {
            return trimmed;
        }
        if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) {
            return `https://${trimmed}`;
        }
    }
    const query = encodeURIComponent((title || 'global financial markets').trim());
    return `https://news.google.com/search?q=${query}&hl=it&gl=IT&ceid=IT:it`;
}

interface CountryDrilldownDrawerProps {
    hub: GlobalHub;
    onClose: () => void;
    onOpenAssetChart: (asset: AtlasLiveAsset) => void;
    onOpenInlineTrade?: (asset: AtlasLiveAsset) => void;
    onTickerClick: (tickerSymbol: string) => void;
    onTradeFromAtlas?: (asset: PreselectedTradeAsset) => void;
    watchlist?: string[];
    onToggleWatchlist?: (symbol: string, meta?: Partial<PreselectedTradeAsset>) => boolean;
    onAskTradyxAI?: (prompt: string, source: string) => void;
    layoutMode?: 'overlay' | 'embedded';
}

export const CountryDrilldownDrawer: React.FC<CountryDrilldownDrawerProps> = ({
    hub,
    onClose,
    onOpenAssetChart,
    onOpenInlineTrade,
    onTickerClick,
    onTradeFromAtlas,
    watchlist = [],
    onToggleWatchlist,
    onAskTradyxAI,
    layoutMode = 'overlay'
}) => {
    const [activeTab, setActiveTab] = useState<DrawerMainTab>('OVERVIEW');

    // News state (fetched once per hub)
    const [newsItems, setNewsItems] = useState<AtlasNewsItem[]>([]);
    const [isLoadingNews, setIsLoadingNews] = useState<boolean>(true);
    const [newsSentimentFilter, setNewsSentimentFilter] = useState<
        'ALL' | 'BULLISH' | 'BEARISH' | 'VOLATILITÀ'
    >('ALL');
    const [newsSearch, setNewsSearch] = useState<string>('');
    const [expandedNewsReasoning, setExpandedNewsReasoning] = useState<Record<string, boolean>>({});
    const [selectedNewsTickerPopover, setSelectedNewsTickerPopover] = useState<{
        newsId: string;
        ticker: string;
    } | null>(null);

    const resolveTickerToPreselected = (ticker: string): PreselectedTradeAsset => {
        const clean = ticker.trim().toUpperCase();
        const localPool = buildCountryLocalAssets(hub);
        const match =
            localPool.find((a) => a.symbol.toUpperCase() === clean) ||
            STATIC_GLOBAL_ASSETS.find(
                (a) =>
                    a.symbol.toUpperCase() === clean ||
                    a.symbol.toUpperCase().replace('/', '') === clean.replace('/', '')
            );
        if (match) {
            return {
                symbol: match.symbol,
                name: match.name,
                assetClass: match.category,
                price: match.price,
                currency: match.unit || hub.currencyCode,
                sourceCountry: `${hub.countryName} · ${hub.city}`
            };
        }
        return {
            symbol: clean,
            name: `${clean} (${hub.countryName})`,
            assetClass: clean.includes('/') ? 'FOREX' : 'MARKET',
            currency: hub.currencyCode,
            sourceCountry: `${hub.countryName} · ${hub.city}`
        };
    };

    // Macro state (fetched once per hub, NEVER re-rendered by 1s market ticks)
    const [macroData, setMacroData] = useState<EnrichedMacroResult>(() => ({
        macro: hub.macro,
        fdiHistory5Y: hub.fdiHistory5Y,
        marketCapToGdpPct: hub.equityMarket.marketCapToGdpPct,
        totalMarketCapBn: hub.equityMarket.totalMarketCapBn,
        isWorldBankLive: false,
        lastSyncedAt: new Date().toISOString()
    }));
    const [isLoadingMacro, setIsLoadingMacro] = useState<boolean>(false);

    const exchangeStatus = useMemo(() => getExchangeStatus(hub), [hub]);
    const previewAssets = useMemo(() => buildCountryLocalAssets(hub).slice(0, 5), [hub]);
    const watchlistSet = useMemo(
        () => new Set(watchlist.map((s) => s.toUpperCase())),
        [watchlist]
    );
    const fdiDonutSegments = useMemo(() => {
        const sectors = (hub.fdiSectors || []).slice(0, 5);
        const total = sectors.reduce((acc, s) => acc + s.share, 0) || 100;
        const r = 34;
        const c = 2 * Math.PI * r;
        let offset = 0;
        return sectors.map((sec, idx) => {
            const pct = sec.share / total;
            const dash = pct * c;
            const seg = {
                ...sec,
                color: FDI_RING_COLORS[idx % FDI_RING_COLORS.length],
                dash,
                circumference: c,
                offset
            };
            offset += dash;
            return seg;
        });
    }, [hub.fdiSectors]);

    const ratingLabel = macroData.macro.sovereignRating.includes(' ')
        ? macroData.macro.sovereignRating
        : `${macroData.macro.sovereignRating} Stable`;

    const isEmbedded = layoutMode === 'embedded';

    useEffect(() => {
        let isMounted = true;
        setNewsSentimentFilter('ALL');
        setNewsSearch('');
        setIsLoadingNews(true);
        setIsLoadingMacro(true);

        setMacroData({
            macro: hub.macro,
            fdiHistory5Y: hub.fdiHistory5Y,
            marketCapToGdpPct: hub.equityMarket.marketCapToGdpPct,
            totalMarketCapBn: hub.equityMarket.totalMarketCapBn,
            isWorldBankLive: false,
            lastSyncedAt: new Date().toISOString()
        });

        fetchCountryNewsWithAIImpact(hub)
            .then((items) => {
                if (isMounted) setNewsItems(items);
            })
            .finally(() => {
                if (isMounted) setIsLoadingNews(false);
            });

        fetchCountryMacroData(hub)
            .then((enriched) => {
                if (isMounted) setMacroData(enriched);
            })
            .finally(() => {
                if (isMounted) setIsLoadingMacro(false);
            });

        return () => {
            isMounted = false;
        };
    }, [hub]);

    const filteredNews = useMemo(() => {
        const q = newsSearch.trim().toLowerCase();
        return newsItems.filter((n) => {
            const normalizedSent =
                n.aiImpact.sentiment === 'NEUTRAL' ? 'VOLATILITÀ' : n.aiImpact.sentiment;
            const matchesSentiment =
                newsSentimentFilter === 'ALL' || normalizedSent === newsSentimentFilter;
            const matchesText =
                !q ||
                n.title.toLowerCase().includes(q) ||
                n.source.toLowerCase().includes(q) ||
                n.aiImpact.operationalImpact.toLowerCase().includes(q) ||
                (n.aiImpact.transmissionMechanism || '').toLowerCase().includes(q) ||
                n.aiImpact.impactedTickers.some((t) => t.toLowerCase().includes(q));
            return matchesSentiment && matchesText;
        });
    }, [newsItems, newsSentimentFilter, newsSearch]);

    const drawerInner = (
        <div className="w-full min-h-full flex flex-col">
            {/* ========================================================= */}
            {/* FIXED OBSIDIAN GLASS COUNTRY HEADER                       */}
            {/* ========================================================= */}
            <header
                className={`sticky top-0 z-20 px-4 ${
                    isEmbedded
                        ? 'pt-3.5 pb-3'
                        : 'sm:px-6 pt-[max(env(safe-area-inset-top,14px),14px)] pb-3.5'
                } border-b border-white/15 bg-[#161F30]/88 backdrop-blur-2xl space-y-2.5`}
            >
                {/* Row 1: Country Flag + Name • City + Rating + Close */}
                <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center text-xl shrink-0">
                            {hub.flag}
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <h2 className="text-sm sm:text-base font-black text-white tracking-tight truncate">
                                    {hub.countryName.toUpperCase()} • {hub.city.toUpperCase()}
                                </h2>
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-black bg-[#F59E0B]/20 text-[#FACC15] border border-[#F59E0B]/45 shrink-0">
                                    {ratingLabel}
                                </span>
                            </div>
                            <p className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                                {hub.exchangeCode} · {macroData.macro.centralBank} ({macroData.macro.policyRate.toFixed(2)}%) ·{' '}
                                <span className={exchangeStatus.isOpen ? 'text-[#10B981]' : 'text-slate-400'}>
                                    {exchangeStatus.label}
                                </span>
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        {onAskTradyxAI && (
                            <button
                                type="button"
                                onClick={() => {
                                    const prompt = `Valuta opportunità, rischi macro e correlazioni su ${hub.countryName} (${hub.city}, indice ${hub.primaryIndex.symbol}, ${hub.macro.centralBank} al ${hub.macro.policyRate}%, CPI ${hub.macro.inflationCpi}%, rendimento ${hub.iso2}10Y al ${hub.bondYields.y10}%, cambio ${hub.fxPairLabel}) in relazione al mio portafoglio, al mio drawdown attuale e al mio stile di trading.`;
                                    onAskTradyxAI(prompt, `ATLAS (${hub.countryName})`);
                                }}
                                title="Chiedi a Tradyx AI su questo paese"
                                className="h-8 px-2.5 rounded-xl bg-[#10B981]/15 hover:bg-[#10B981] text-[#10B981] hover:text-[#050A08] border border-[#10B981]/40 text-[10px] font-mono font-black inline-flex items-center gap-1 transition active:scale-95 cursor-pointer"
                            >
                                <Sparkles className="w-3 h-3" />
                                <span className="hidden sm:inline">AI</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            title={isEmbedded ? 'Chiudi pannello paese' : 'Torna alla Mappa'}
                            className="h-8 px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-bold text-slate-200 inline-flex items-center gap-1 transition active:scale-95 cursor-pointer"
                        >
                            {isEmbedded ? (
                                <X className="w-3.5 h-3.5" />
                            ) : (
                                <>
                                    <ArrowLeft className="w-3.5 h-3.5 text-[#10B981]" />
                                    <span className="text-[11px]">Mappa</span>
                                </>
                            )}
                        </button>
                    </div>
                </div>

                {/* Row 2: 4 Clean Institutional Tabs */}
                <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-900/60 border border-white/15 font-mono">
                    {[
                        { id: 'OVERVIEW' as DrawerMainTab, label: 'PANORAMICA & FDI' },
                        { id: 'MARKETS' as DrawerMainTab, label: 'MERCATI LIVE (1s)' },
                        { id: 'NEWS' as DrawerMainTab, label: 'NEWS & AI IMPACT' },
                        { id: 'MACRO' as DrawerMainTab, label: 'MACRO & FONDAMENTALI' }
                    ].map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveTab(tab.id)}
                            className={`py-1.5 px-1 rounded-lg text-[8.5px] sm:text-[9px] font-black tracking-tight text-center leading-tight transition cursor-pointer ${
                                activeTab === tab.id
                                    ? 'bg-[#F59E0B] text-[#0B0F19] shadow-sm shadow-[#F59E0B]/30'
                                    : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>
            </header>

            {/* ========================================================= */}
            {/* TAB CONTENT BODY                                          */}
            {/* ========================================================= */}
            <main className="flex-1 px-4 py-3.5 space-y-3.5 overflow-x-hidden">
                <SmoothViewTransition viewKey={`${hub.id}-${activeTab}`}>
                    {/* TAB 0: PANORAMICA & FDI (ALL-IN-ONE COMMAND SUMMARY) */}
                    {activeTab === 'OVERVIEW' && (
                        <div className="w-full min-w-0 flex flex-col gap-4">
                            {/* Macro Key Indicators Grid (Spacious 2x2) */}
                            <div className="grid grid-cols-2 gap-2.5 font-mono">
                                <div className="p-3 rounded-xl bg-[#131B2E]/85 backdrop-blur-xl border border-white/[0.12]">
                                    <span className="text-[9px] uppercase text-slate-300 block">
                                        PIL YoY
                                    </span>
                                    <strong
                                        className={`text-sm font-black tabular-nums ${
                                            macroData.macro.gdpGrowth >= 0
                                                ? 'text-[#10B981]'
                                                : 'text-[#EF4444]'
                                        }`}
                                    >
                                        {macroData.macro.gdpGrowth >= 0 ? '+' : ''}
                                        {macroData.macro.gdpGrowth.toFixed(1)}%
                                    </strong>
                                </div>
                                <div className="p-3 rounded-xl bg-[#131B2E]/85 backdrop-blur-xl border border-white/[0.12]">
                                    <span className="text-[9px] uppercase text-slate-300 block">
                                        Inflazione CPI
                                    </span>
                                    <strong className="text-sm font-black text-amber-300 tabular-nums">
                                        {macroData.macro.inflationCpi.toFixed(1)}%
                                    </strong>
                                </div>
                                <div className="p-3 rounded-xl bg-[#131B2E]/85 backdrop-blur-xl border border-white/[0.12]">
                                    <span className="text-[9px] uppercase text-slate-300 block">
                                        Tasso Centrale
                                    </span>
                                    <strong className="text-sm font-black text-sky-300 tabular-nums">
                                        {macroData.macro.policyRate.toFixed(2)}%
                                    </strong>
                                </div>
                                <div className="p-3 rounded-xl bg-[#131B2E]/85 backdrop-blur-xl border border-white/[0.12]">
                                    <span className="text-[9px] uppercase text-slate-300 block">
                                        Bond 10Y
                                    </span>
                                    <strong className="text-sm font-black text-[#FACC15] tabular-nums">
                                        {hub.bondYields.y10.toFixed(2)}%
                                    </strong>
                                </div>
                            </div>

                            {/* FDI Donut Ring + Sectoral Horizontal Bars */}
                            <div className="p-3.5 rounded-2xl bg-[#131B2E]/85 backdrop-blur-xl border border-white/[0.12] space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                        <LayoutGrid className="w-3.5 h-3.5 text-[#10B981]" />
                                        <span className="text-[10px] font-mono font-black uppercase tracking-wider text-white">
                                            FLUSSI FDI &amp; ALLOCAZIONE SETTORIALE
                                        </span>
                                    </div>
                                    <span className="text-[10px] font-mono font-bold text-[#10B981] tabular-nums">
                                        FDI/PIL {macroData.macro.fdiToGdpPct.toFixed(1)}%
                                    </span>
                                </div>

                                <div className="flex items-center gap-4">
                                    {/* Crisp SVG Donut Ring */}
                                    <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
                                        <svg className="w-full h-full -rotate-90" viewBox="0 0 88 88">
                                            <circle
                                                cx="44"
                                                cy="44"
                                                r="34"
                                                fill="transparent"
                                                stroke="rgba(255,255,255,0.06)"
                                                strokeWidth="10"
                                            />
                                            {fdiDonutSegments.map((seg) => (
                                                <circle
                                                    key={seg.sector}
                                                    cx="44"
                                                    cy="44"
                                                    r="34"
                                                    fill="transparent"
                                                    stroke={seg.color}
                                                    strokeWidth="10"
                                                    strokeDasharray={`${seg.dash} ${seg.circumference}`}
                                                    strokeDashoffset={-seg.offset}
                                                />
                                            ))}
                                        </svg>
                                        <div className="absolute inset-0 flex flex-col items-center justify-center font-mono text-center">
                                            <span className="text-xs font-black text-white tabular-nums">
                                                ${(macroData.fdiHistory5Y[macroData.fdiHistory5Y.length - 1]?.inflowBn ?? 24).toFixed(0)}B
                                            </span>
                                            <span className="text-[8px] text-slate-400 uppercase">
                                                FDI NET
                                            </span>
                                        </div>
                                    </div>

                                    {/* Sectoral Horizontal Bars */}
                                    <div className="flex-1 min-w-0 space-y-2 font-mono">
                                        {fdiDonutSegments.map((seg) => (
                                            <div key={seg.sector} className="space-y-0.5">
                                                <div className="flex items-center justify-between text-[10px]">
                                                    <span className="text-slate-300 truncate pr-2">
                                                        {seg.sector}
                                                    </span>
                                                    <span className="font-bold text-white tabular-nums shrink-0">
                                                        {seg.share}%
                                                    </span>
                                                </div>
                                                <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                                                    <div
                                                        className="h-full rounded-full"
                                                        style={{
                                                            width: `${Math.min(100, seg.share * 1.6)}%`,
                                                            backgroundColor: seg.color
                                                        }}
                                                    />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            {/* Compact Markets Table with Green/Red Mini-Sparklines */}
                            <div className="p-3.5 rounded-2xl bg-[#131B2E]/85 backdrop-blur-xl border border-white/[0.12] space-y-2.5">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-1.5">
                                        <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
                                        <span className="text-[10px] font-mono font-black uppercase tracking-wider text-white">
                                            MERCATI PRINCIPALI ({hub.exchangeCode})
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab('MARKETS')}
                                        className="text-[10px] font-mono font-bold text-[#10B981] hover:underline cursor-pointer"
                                    >
                                        Apri Terminal 1s →
                                    </button>
                                </div>

                                <div className="divide-y divide-white/[0.06]">
                                    {previewAssets.map((asset) => {
                                        const isPos = asset.changePct >= 0;
                                        const dec = asset.decimals ?? (asset.price < 5 ? 4 : 2);
                                        const sparkMin = Math.min(...asset.sparkline);
                                        const sparkMax = Math.max(...asset.sparkline);
                                        const sparkSpan = sparkMax - sparkMin || 1;
                                        const sparkPts = asset.sparkline
                                            .map((v, idx) => {
                                                const x = (idx / Math.max(1, asset.sparkline.length - 1)) * 52;
                                                const y = 18 - ((v - sparkMin) / sparkSpan) * 14 - 2;
                                                return `${x.toFixed(1)},${y.toFixed(1)}`;
                                            })
                                            .join(' ');
                                        const isStarred = watchlistSet.has(asset.symbol.toUpperCase());

                                        return (
                                            <div
                                                key={asset.id}
                                                onClick={() => setActiveTab('MARKETS')}
                                                className="py-2 flex items-center justify-between gap-2 hover:bg-white/[0.03] px-1 rounded-lg transition cursor-pointer"
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-xs font-mono font-black text-white truncate">
                                                        {asset.symbol}
                                                    </div>
                                                    <div className="text-[10px] text-slate-400 truncate">
                                                        {asset.name}
                                                    </div>
                                                </div>

                                                <div className="w-14 h-5 shrink-0 overflow-hidden flex items-center justify-center">
                                                    <svg width="52" height="18" viewBox="0 0 52 18" className="w-14 h-5 block overflow-hidden">
                                                        <polyline
                                                            fill="none"
                                                            stroke={isPos ? '#10B981' : '#EF4444'}
                                                            strokeWidth="1.6"
                                                            strokeLinecap="round"
                                                            strokeLinejoin="round"
                                                            points={sparkPts}
                                                        />
                                                    </svg>
                                                </div>

                                                <div className="text-right font-mono shrink-0 w-20">
                                                    <div className="text-xs font-black text-white tabular-nums">
                                                        {asset.price.toLocaleString('it-IT', {
                                                            minimumFractionDigits: dec,
                                                            maximumFractionDigits: dec
                                                        })}
                                                    </div>
                                                    <div
                                                        className={`text-[10px] font-bold tabular-nums inline-flex items-center justify-end gap-0.5 ${
                                                            isPos ? 'text-[#10B981]' : 'text-[#EF4444]'
                                                        }`}
                                                    >
                                                        {isPos ? (
                                                            <TrendingUp className="w-2.5 h-2.5" />
                                                        ) : (
                                                            <TrendingDown className="w-2.5 h-2.5" />
                                                        )}
                                                        {isPos ? '+' : ''}
                                                        {asset.changePct.toFixed(2)}%
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-1 shrink-0">
                                                    {onToggleWatchlist && (
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                onToggleWatchlist(asset.symbol, {
                                                                    symbol: asset.symbol,
                                                                    name: asset.name,
                                                                    assetClass: asset.category,
                                                                    price: asset.price,
                                                                    currency: asset.unit || hub.currencyCode,
                                                                    sourceCountry: `${hub.countryName} · ${hub.city}`
                                                                });
                                                            }}
                                                            className={`w-6 h-6 rounded-lg border flex items-center justify-center cursor-pointer ${
                                                                isStarred
                                                                    ? 'bg-[#FACC15]/15 border-[#FACC15]/50 text-[#FACC15]'
                                                                    : 'bg-white/[0.04] border-white/10 text-slate-400 hover:text-[#FACC15]'
                                                            }`}
                                                        >
                                                            <Star className={`w-3 h-3 ${isStarred ? 'fill-[#FACC15]' : ''}`} />
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            if (onOpenInlineTrade) {
                                                                onOpenInlineTrade(asset);
                                                            } else if (onTradeFromAtlas) {
                                                                onTradeFromAtlas({
                                                                    symbol: asset.symbol,
                                                                    name: asset.name,
                                                                    assetClass: asset.category,
                                                                    price: asset.price,
                                                                    currency: asset.unit || hub.currencyCode,
                                                                    sourceCountry: `${hub.countryName} · ${hub.city}`
                                                                });
                                                            } else {
                                                                onOpenAssetChart(asset);
                                                            }
                                                        }}
                                                        className="h-6 px-2 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#050A08] font-mono text-[9px] font-black uppercase cursor-pointer"
                                                    >
                                                        Trade
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* NEWS & AI IMPACT (ALICE & CORRADO) PREVIEW BOX */}
                            <div className="p-3.5 rounded-2xl bg-[#0B101B]/80 backdrop-blur-xl border border-amber-400/25 space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                                        <span className="text-[10px] font-mono font-black uppercase tracking-wider text-amber-200 truncate">
                                            NEWS &amp; AI IMPACT (ALICE &amp; CORRADO)
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab('NEWS')}
                                        className="text-[10px] font-mono font-bold text-[#10B981] hover:underline shrink-0 cursor-pointer"
                                    >
                                        Tutte ({newsItems.length}) →
                                    </button>
                                </div>

                                {isLoadingNews ? (
                                    <div className="py-4 text-center text-[11px] font-mono text-slate-400">
                                        Analisi AI news {hub.countryName} in corso...
                                    </div>
                                ) : (
                                    <div className="space-y-2.5">
                                        {newsItems.slice(0, 3).map((item) => {
                                            const safeHref = buildSafeNewsUrl(item.url, item.title);
                                            return (
                                                <div
                                                    key={item.id}
                                                    className="p-3 rounded-xl bg-[#101726]/75 border border-white/15 space-y-1.5"
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <a
                                                            href={safeHref}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            onClick={(e) => e.stopPropagation()}
                                                            className="text-[11px] font-bold text-white hover:text-[#10B981] leading-snug break-words whitespace-normal transition flex-1 min-w-0"
                                                        >
                                                            {item.title}
                                                        </a>
                                                        <span
                                                            className={`px-1.5 py-0.5 rounded text-[8px] font-mono font-black shrink-0 ${
                                                                item.aiImpact.sentiment === 'BULLISH'
                                                                    ? 'bg-[#10B981]/20 text-[#10B981]'
                                                                    : item.aiImpact.sentiment === 'BEARISH'
                                                                    ? 'bg-[#EF4444]/20 text-[#EF4444]'
                                                                    : 'bg-amber-500/20 text-amber-300'
                                                            }`}
                                                        >
                                                            {item.aiImpact.sentiment}
                                                        </span>
                                                    </div>
                                                    <p className="text-[10.5px] text-slate-300 leading-relaxed break-words whitespace-normal">
                                                        {item.aiImpact.operationalImpact}
                                                    </p>
                                                    <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                                                        <div className="flex items-center gap-1 flex-wrap">
                                                            {item.aiImpact.impactedTickers.slice(0, 3).map((tk) => (
                                                                <button
                                                                    key={tk}
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const resolved = resolveTickerToPreselected(tk);
                                                                        if (onOpenInlineTrade) {
                                                                            const localMatch = previewAssets.find(
                                                                                (a) => a.symbol.toUpperCase() === resolved.symbol.toUpperCase()
                                                                            ) || STATIC_GLOBAL_ASSETS.find(
                                                                                (a) => a.symbol.toUpperCase() === resolved.symbol.toUpperCase()
                                                                            );
                                                                            onOpenInlineTrade(
                                                                                localMatch || {
                                                                                    id: `news-${resolved.symbol}`,
                                                                                    symbol: resolved.symbol,
                                                                                    name: resolved.name,
                                                                                    category: 'STOCKS',
                                                                                    price: resolved.price ?? 100,
                                                                                    prevPrice: resolved.price ?? 100,
                                                                                    bid: (resolved.price ?? 100) * 0.9995,
                                                                                    ask: (resolved.price ?? 100) * 1.0005,
                                                                                    dayLow: (resolved.price ?? 100) * 0.985,
                                                                                    dayHigh: (resolved.price ?? 100) * 1.015,
                                                                                    changePct: 0.45,
                                                                                    changePts: 0.45,
                                                                                    flash: null,
                                                                                    decimals: (resolved.price ?? 100) < 5 ? 4 : 2,
                                                                                    sparkline: [99, 99.4, 99.8, 100],
                                                                                    source: 'live_engine'
                                                                                }
                                                                            );
                                                                        } else if (onTradeFromAtlas) {
                                                                            onTradeFromAtlas(resolved);
                                                                        } else {
                                                                            onTickerClick(tk);
                                                                        }
                                                                    }}
                                                                    className="px-1.5 py-0.5 rounded bg-white/[0.08] hover:bg-[#10B981]/20 border border-white/15 text-[9px] font-mono font-bold text-cyan-300 hover:text-[#10B981] cursor-pointer transition"
                                                                >
                                                                    {tk} ↗
                                                                </button>
                                                            ))}
                                                        </div>
                                                        <a
                                                            href={safeHref}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            onClick={(e) => e.stopPropagation()}
                                                            className="inline-flex items-center gap-1 text-[9.5px] font-mono font-bold text-slate-300 hover:text-[#10B981] transition shrink-0"
                                                        >
                                                            <span>Leggi articolo</span>
                                                            <ExternalLink className="w-3 h-3" />
                                                        </a>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* TAB 1: ISOLATED 1s LIVE MARKETS & BROKER LEAF */}
                    {activeTab === 'MARKETS' && (
                        <LiveMarketsTable
                            hub={hub}
                            onOpenAssetChart={onOpenAssetChart}
                            onOpenInlineTrade={onOpenInlineTrade}
                            onTradeFromAtlas={onTradeFromAtlas}
                            watchlist={watchlist}
                            onToggleWatchlist={onToggleWatchlist}
                        />
                    )}

                    {/* TAB 2: NEWS & AI IMPACT (CANONICAL PUBLISHER URLs, ZERO GOOGLE BLOCK) */}
                    {activeTab === 'NEWS' && (
                        <div className="space-y-3.5">
                            <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <Sparkles className="w-4 h-4 text-[#10B981]" />
                                        <span className="text-xs font-mono font-bold text-white">
                                            {filteredNews.length} / {newsItems.length} Notizie · AI
                                            Market Impact
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-1 flex-wrap">
                                        {(['ALL', 'BULLISH', 'BEARISH', 'VOLATILITÀ'] as const).map(
                                            (sent) => (
                                                <button
                                                    key={sent}
                                                    type="button"
                                                    onClick={() => setNewsSentimentFilter(sent)}
                                                    className={`px-2.5 py-1 rounded-lg text-[9px] font-mono font-black border transition cursor-pointer ${
                                                        newsSentimentFilter === sent
                                                            ? 'bg-[#10B981] text-[#050A08] border-[#10B981]'
                                                            : 'bg-white/[0.04] text-slate-400 border-white/[0.08] hover:text-white'
                                                    }`}
                                                >
                                                    {sent === 'ALL' ? 'TUTTE' : sent}
                                                </button>
                                            )
                                        )}
                                    </div>
                                </div>

                                <div className="relative">
                                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="text"
                                        value={newsSearch}
                                        onChange={(e) => setNewsSearch(e.target.value)}
                                        placeholder="Cerca notizie, banche centrali, ticker o settori..."
                                        className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#08090C] border border-white/[0.1] text-xs font-mono text-white placeholder-slate-500 focus:border-[#10B981] outline-none"
                                    />
                                </div>
                            </div>

                            {isLoadingNews ? (
                                <div className="py-12 flex flex-col items-center justify-center gap-3 text-xs font-mono text-slate-400">
                                    <RefreshCw className="w-5 h-5 text-[#10B981] animate-spin" />
                                    <span>
                                        Caricamento notizie e analisi AI per {hub.countryName}...
                                    </span>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-3 w-full min-w-0">
                                    {filteredNews.map((news) => {
                                        const displaySent =
                                            news.aiImpact.sentiment === 'NEUTRAL'
                                                ? 'NEUTRAL'
                                                : news.aiImpact.sentiment;
                                        const sentClasses =
                                            displaySent === 'BULLISH'
                                                ? 'bg-emerald-500/15 text-[#10B981] border-emerald-500/40'
                                                : displaySent === 'BEARISH'
                                                ? 'bg-rose-500/15 text-[#EF4444] border-rose-500/40'
                                                : 'bg-amber-500/15 text-amber-300 border-amber-500/40';
                                        const isReasoningOpen = !!expandedNewsReasoning[news.id];
                                        const safeArticleUrl = buildSafeNewsUrl(news.url, news.title);

                                        return (
                                            <article
                                                key={news.id}
                                                className="w-full min-w-0 p-3.5 rounded-xl bg-[#101726]/75 backdrop-blur-xl border border-white/15 flex flex-col gap-2.5"
                                            >
                                                {/* Row 1: Source + Time + Sentiment Badge */}
                                                <div className="w-full min-w-0 flex items-center justify-between gap-2 text-[10px] font-mono text-slate-300">
                                                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                                        <span className="px-1.5 py-0.5 rounded bg-white/[0.09] text-slate-100 font-bold uppercase shrink-0">
                                                            {news.source}
                                                        </span>
                                                        <span className="text-slate-400 shrink-0">
                                                            {news.timeAgo}
                                                        </span>
                                                    </div>
                                                    <span
                                                        className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-black border shrink-0 ${sentClasses}`}
                                                    >
                                                        {displaySent}
                                                    </span>
                                                </div>

                                                {/* Row 2: Complete Readable Headline + Direct Leggi Articolo Link */}
                                                <div className="w-full min-w-0 space-y-1.5">
                                                    <a
                                                        href={safeArticleUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        onClick={(e) => e.stopPropagation()}
                                                        className="group w-full min-w-0 flex items-start justify-between gap-2 text-xs sm:text-[13px] font-extrabold text-white hover:text-[#10B981] leading-snug transition"
                                                    >
                                                        <span className="break-words whitespace-normal min-w-0">
                                                            {news.title}
                                                        </span>
                                                        <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#10B981] shrink-0 mt-0.5" />
                                                    </a>
                                                    <div>
                                                        <a
                                                            href={safeArticleUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            onClick={(e) => e.stopPropagation()}
                                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-[#10B981]/20 border border-white/15 hover:border-[#10B981]/45 text-[9.5px] font-mono font-bold text-slate-200 hover:text-[#10B981] transition"
                                                        >
                                                            <span>Leggi articolo</span>
                                                            <ExternalLink className="w-2.5 h-2.5" />
                                                        </a>
                                                    </div>
                                                </div>

                                                {/* Row 3: Alice & Corrado AI Summary Box + Clickable Asset Pills */}
                                                <div className="w-full min-w-0 p-3 rounded-xl bg-[#050810]/90 border border-white/[0.08] space-y-2">
                                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                                        <span className="inline-flex items-center gap-1.5 text-[9.5px] font-mono font-black text-amber-200 uppercase">
                                                            <Zap className="w-3 h-3 text-[#10B981]" />
                                                            <span>AI IMPACT · ALICE &amp; CORRADO</span>
                                                        </span>
                                                        {news.aiImpact.horizon && (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-white/[0.06] text-slate-300 border border-white/[0.1]">
                                                                <Clock className="w-2.5 h-2.5 text-cyan-400" />
                                                                {news.aiImpact.horizon}
                                                            </span>
                                                        )}
                                                    </div>

                                                    {news.aiImpact.transmissionMechanism && (
                                                        <div className="w-full min-w-0 flex items-start gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500/[0.07] border border-cyan-500/20 text-[10px] font-mono text-cyan-200 leading-snug">
                                                            <GitBranch className="w-3 h-3 text-cyan-400 shrink-0 mt-0.5" />
                                                            <span className="break-words whitespace-normal min-w-0">
                                                                {news.aiImpact.transmissionMechanism}
                                                            </span>
                                                        </div>
                                                    )}

                                                    <p className="w-full min-w-0 text-[11px] text-slate-300 leading-relaxed break-words whitespace-normal">
                                                        {news.aiImpact.operationalImpact}
                                                    </p>

                                                    <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            {news.aiImpact.impactedTickers.map(
                                                                (ticker) => {
                                                                    const isPopoverTarget =
                                                                        selectedNewsTickerPopover?.newsId ===
                                                                            news.id &&
                                                                        selectedNewsTickerPopover?.ticker ===
                                                                            ticker;
                                                                    return (
                                                                        <button
                                                                            key={ticker}
                                                                            type="button"
                                                                            onClick={() =>
                                                                                setSelectedNewsTickerPopover(
                                                                                    isPopoverTarget
                                                                                        ? null
                                                                                        : {
                                                                                              newsId: news.id,
                                                                                              ticker
                                                                                          }
                                                                                )
                                                                            }
                                                                            className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-black transition cursor-pointer ${
                                                                                isPopoverTarget
                                                                                    ? 'bg-[#10B981] text-[#050A08] border-[#10B981]'
                                                                                    : 'bg-[#10B981]/10 hover:bg-[#10B981] text-[#10B981] hover:text-[#050A08] border-[#10B981]/30'
                                                                            }`}
                                                                        >
                                                                            {ticker}
                                                                        </button>
                                                                    );
                                                                }
                                                            )}
                                                        </div>

                                                        {news.aiImpact.internalReasoning &&
                                                            news.aiImpact.internalReasoning.length > 0 && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setExpandedNewsReasoning((prev) => ({
                                                                            ...prev,
                                                                            [news.id]: !prev[news.id]
                                                                        }))
                                                                    }
                                                                    className="inline-flex items-center gap-1 text-[9px] font-mono text-slate-400 hover:text-cyan-300 transition cursor-pointer"
                                                                >
                                                                    <Cpu className="w-3 h-3 text-cyan-400/80" />
                                                                    <span>
                                                                        {isReasoningOpen
                                                                            ? 'Nascondi Catena AI'
                                                                            : 'Catena Causale AI'}
                                                                    </span>
                                                                    {isReasoningOpen ? (
                                                                        <ChevronUp className="w-3 h-3" />
                                                                    ) : (
                                                                        <ChevronDown className="w-3 h-3" />
                                                                    )}
                                                                </button>
                                                            )}
                                                    </div>

                                                    {/* Micro-Popover Actions when clicking an AI News Impacted Ticker */}
                                                    {selectedNewsTickerPopover?.newsId === news.id && (() => {
                                                        const activeTicker = selectedNewsTickerPopover.ticker;
                                                        const resolved = resolveTickerToPreselected(activeTicker);
                                                        const isStarred = watchlist.includes(
                                                            resolved.symbol.toUpperCase()
                                                        );
                                                        return (
                                                            <div className="mt-1.5 p-2 rounded-xl bg-[#08090C] border border-[#10B981]/40 flex items-center justify-between gap-2 flex-wrap animate-in fade-in">
                                                                <div className="text-[10px] font-mono">
                                                                    <span className="text-white font-black">
                                                                        {resolved.symbol}
                                                                    </span>
                                                                    {resolved.price != null && (
                                                                        <span className="text-slate-400 ml-1.5">
                                                                            @ {resolved.price}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <div className="flex items-center gap-1.5">
                                                                    {(onOpenInlineTrade || onTradeFromAtlas) && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                setSelectedNewsTickerPopover(null);
                                                                                if (onOpenInlineTrade) {
                                                                                    const localMatch = buildCountryLocalAssets(hub).find(
                                                                                        (a) => a.symbol.toUpperCase() === resolved.symbol.toUpperCase()
                                                                                    ) || STATIC_GLOBAL_ASSETS.find(
                                                                                        (a) => a.symbol.toUpperCase() === resolved.symbol.toUpperCase()
                                                                                    );
                                                                                    onOpenInlineTrade(
                                                                                        localMatch || {
                                                                                            id: `news-pop-${resolved.symbol}`,
                                                                                            symbol: resolved.symbol,
                                                                                            name: resolved.name,
                                                                                            category: 'STOCKS',
                                                                                            price: resolved.price ?? 100,
                                                                                            prevPrice: resolved.price ?? 100,
                                                                                            bid: (resolved.price ?? 100) * 0.9995,
                                                                                            ask: (resolved.price ?? 100) * 1.0005,
                                                                                            dayLow: (resolved.price ?? 100) * 0.985,
                                                                                            dayHigh: (resolved.price ?? 100) * 1.015,
                                                                                            changePct: 0.45,
                                                                                            changePts: 0.45,
                                                                                            flash: null,
                                                                                            decimals: (resolved.price ?? 100) < 5 ? 4 : 2,
                                                                                            sparkline: [99, 99.4, 99.8, 100],
                                                                                            source: 'live_engine'
                                                                                        }
                                                                                    );
                                                                                } else if (onTradeFromAtlas) {
                                                                                    onTradeFromAtlas(resolved);
                                                                                }
                                                                            }}
                                                                            className="px-2.5 py-1 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#050A08] font-mono text-[10px] font-black inline-flex items-center gap-1 cursor-pointer active:scale-95"
                                                                        >
                                                                            <span>Trade</span>
                                                                            <ArrowUpRight className="w-3 h-3" />
                                                                        </button>
                                                                    )}
                                                                    {onToggleWatchlist && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() =>
                                                                                onToggleWatchlist(
                                                                                    resolved.symbol,
                                                                                    resolved
                                                                                )
                                                                            }
                                                                            className={`px-2 py-1 rounded-lg border font-mono text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                                                                                isStarred
                                                                                    ? 'bg-[#FACC15]/15 border-[#FACC15]/50 text-[#FACC15]'
                                                                                    : 'bg-white/[0.05] border-white/10 text-slate-300 hover:text-[#FACC15]'
                                                                            }`}
                                                                        >
                                                                            <Star
                                                                                className={`w-3 h-3 ${
                                                                                    isStarred ? 'fill-[#FACC15]' : ''
                                                                                }`}
                                                                            />
                                                                            <span>{isStarred ? 'Salvato' : 'Watchlist'}</span>
                                                                        </button>
                                                                    )}
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setSelectedNewsTickerPopover(null);
                                                                            onTickerClick(activeTicker);
                                                                        }}
                                                                        className="px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-slate-300 font-mono text-[10px] font-bold cursor-pointer"
                                                                    >
                                                                        Grafico
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        );
                                                    })()}

                                                    {isReasoningOpen && news.aiImpact.internalReasoning && (
                                                        <div className="mt-1.5 p-2 rounded-lg bg-black/50 border border-white/[0.08] space-y-1 text-[10px] font-mono text-slate-300 animate-in fade-in">
                                                            {news.aiImpact.internalReasoning.map((step, sIdx) => (
                                                                <div key={sIdx} className="leading-snug">
                                                                    <span className="text-cyan-400 font-bold mr-1">
                                                                        [{sIdx + 1}]
                                                                    </span>
                                                                    {step.replace(/^\d+[.)]\s*/, '')}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            </article>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {/* TAB 3: STABLE MEMOIZED MACRO, FDI & EQUITY MARKET CAP */}
                    {activeTab === 'MACRO' && (
                        <MacroFdiChartsSection
                            hub={hub}
                            macroData={macroData}
                            isLoadingMacro={isLoadingMacro}
                            exchangeIsOpen={exchangeStatus.isOpen}
                            onTickerClick={onTickerClick}
                        />
                    )}
                </SmoothViewTransition>
            </main>
        </div>
    );

    if (isEmbedded) {
        return (
            <motion.aside
                key={hub.id}
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="w-full h-full bg-[#131B2E]/85 backdrop-blur-2xl border-l border-white/[0.12] shadow-[-12px_0_36px_rgba(0,0,0,0.4)] overflow-y-auto text-white"
            >
                {drawerInner}
            </motion.aside>
        );
    }

    return (
        <div
            className="fixed inset-0 z-[100] bg-[#0D131F]/70 backdrop-blur-sm flex justify-end text-white"
            onClick={onClose}
        >
            <motion.div
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="w-full h-full bg-[#141D2E]/95 backdrop-blur-2xl overflow-y-auto pb-28 text-white"
            >
                {drawerInner}
            </motion.div>
        </div>
    );
};

export default CountryDrilldownDrawer;
