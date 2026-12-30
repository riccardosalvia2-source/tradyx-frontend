// ============================================================================
// TRADYX ATLAS: COUNTRY PANEL (src/components/atlas/CountryDrilldownDrawer.tsx)
// Overview, live markets, news and macro of one country. Beside the globe on a
// computer, full screen on a phone (the globe is hidden while it is open).
// The one-second updates stay inside LiveMarketsTable.
// ============================================================================

import React, { useState, useEffect, useMemo } from 'react';
import {
    ArrowLeft,
    ChevronDown,
    ExternalLink,
    Landmark,
    LucideIcon,
    RefreshCw,
    ScrollText,
    Search,
    ShoppingBasket,
    Sparkles,
    Star,
    TrendingUp,
    X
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
import {
    AssetIcon,
    CARD_BUTTON,
    CardTitle,
    FIELD,
    formatDecimal,
    formatPct,
    pillClass,
    PRIMARY_BUTTON,
    SECONDARY_BUTTON,
    Segmented,
    signTone,
    SplitBar,
    Swatch,
    TEXT_LINK,
    Tone
} from '../ui/kit';
import {
    assetNameParts,
    centralBankShortName,
    sentimentLabel,
    sentimentTone
} from '../../lib/atlasLabels';

type DrawerMainTab = 'OVERVIEW' | 'MARKETS' | 'NEWS' | 'MACRO';

const STATIC_GLOBAL_ASSETS = buildGlobalBaselineAssets();
const PANEL_CARD = 'w-full min-w-0 rounded-[20px] bg-surface p-4 md:p-[18px]';

const DRAWER_TABS: Array<{ id: DrawerMainTab; label: string }> = [
    { id: 'OVERVIEW', label: 'Panoramica' },
    { id: 'MARKETS', label: 'Mercati' },
    { id: 'NEWS', label: 'Notizie' },
    { id: 'MACRO', label: 'Macro' }
];

const NEWS_FILTERS = [
    { id: 'ALL', label: 'Tutte' },
    { id: 'BULLISH', label: 'Rialziste' },
    { id: 'BEARISH', label: 'Ribassiste' },
    { id: 'VOLATILITÀ', label: 'Volatili' }
] as const;

const IndicatorTile: React.FC<{
    label: string;
    value: string;
    icon: LucideIcon;
    tone: Tone;
    title?: string;
}> = ({ label, value, icon: Icon, tone, title }) => (
    <div
        title={title}
        className={`tone-${tone} tint min-w-0 rounded-2xl px-3 md:px-[15px] py-[13px] flex items-center gap-3`}
    >
        <span className="tone-fill w-9 h-9 rounded-[11px] inline-flex items-center justify-center shrink-0">
            <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
            <div className="text-[13.5px] leading-snug text-text/80">{label}</div>
            <div className="text-xl font-semibold tracking-[-0.02em] leading-tight tabular-nums">{value}</div>
        </div>
    </div>
);

const SentimentTag: React.FC<{ sentiment: string }> = ({ sentiment }) => (
    <span
        className={`tone-${sentimentTone(sentiment)} tint-strong tone-text rounded-lg px-2 py-1 text-[13px] leading-none font-semibold shrink-0`}
    >
        {sentimentLabel(sentiment)}
    </span>
);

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
                sourceCountry: `${hub.countryName}, ${hub.city}`
            };
        }
        return {
            symbol: clean,
            name: `${clean} (${hub.countryName})`,
            assetClass: clean.includes('/') ? 'FOREX' : 'MARKET',
            currency: hub.currencyCode,
            sourceCountry: `${hub.countryName}, ${hub.city}`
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
    // Five main sectors; "Altro" is what is left to reach 100
    const fdiParts = useMemo(() => {
        const parts = (hub.fdiSectors || []).slice(0, 5).map((sec, idx) => ({
            label: sec.sector.replace(' & ', ' e '),
            pct: sec.share,
            color: `rgb(var(--cat-${idx + 1}))`
        }));
        const rest = Math.round((100 - parts.reduce((sum, p) => sum + p.pct, 0)) * 10) / 10;
        if (rest > 0) parts.push({ label: 'Altro', pct: rest, color: 'rgb(var(--cat-6))' });
        return parts;
    }, [hub.fdiSectors]);
    const latestFdiBn = macroData.fdiHistory5Y[macroData.fdiHistory5Y.length - 1]?.inflowBn ?? 0;

    const ratingLabel = macroData.macro.sovereignRating.split(' ')[0];
    const centralBankName = centralBankShortName(macroData.macro.centralBank);

    const toPreselected = (asset: AtlasLiveAsset): PreselectedTradeAsset => ({
        symbol: asset.symbol,
        name: asset.name,
        assetClass: asset.category,
        price: asset.price,
        currency: asset.unit || hub.currencyCode,
        sourceCountry: `${hub.countryName}, ${hub.city}`
    });

    const openAssetTrade = (asset: AtlasLiveAsset) => {
        if (onOpenInlineTrade) onOpenInlineTrade(asset);
        else if (onTradeFromAtlas) onTradeFromAtlas(toPreselected(asset));
        else onOpenAssetChart(asset);
    };

    /** Trade window for a ticker named in a news item */
    const openTickerTrade = (ticker: string) => {
        const resolved = resolveTickerToPreselected(ticker);
        if (!onOpenInlineTrade) {
            if (onTradeFromAtlas) onTradeFromAtlas(resolved);
            else onTickerClick(ticker);
            return;
        }
        const symbol = resolved.symbol.toUpperCase();
        const known = [...buildCountryLocalAssets(hub), ...STATIC_GLOBAL_ASSETS].find(
            (a) => a.symbol.toUpperCase() === symbol
        );
        const price = resolved.price ?? 100;
        onOpenInlineTrade(
            known || {
                id: `news-${resolved.symbol}`,
                symbol: resolved.symbol,
                name: resolved.name,
                category: 'STOCKS',
                price,
                prevPrice: price,
                bid: price * 0.9995,
                ask: price * 1.0005,
                dayLow: price * 0.985,
                dayHigh: price * 1.015,
                changePct: 0.45,
                changePts: 0.45,
                flash: null,
                decimals: price < 5 ? 4 : 2,
                sparkline: [99, 99.4, 99.8, 100],
                source: 'live_engine'
            }
        );
    };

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

    const starButton = (symbol: string, meta: PreselectedTradeAsset) => {
        const isStarred = watchlistSet.has(symbol.toUpperCase());
        return (
            <button
                type="button"
                aria-pressed={isStarred}
                aria-label={`${symbol} tra i preferiti`}
                title={isStarred ? 'Togli dai preferiti' : 'Aggiungi ai preferiti'}
                onClick={(e) => {
                    e.stopPropagation();
                    onToggleWatchlist?.(symbol, meta);
                }}
                className={`w-11 h-11 md:w-7 md:h-9 -mx-1.5 md:mx-0 inline-flex items-center justify-center shrink-0 cursor-pointer ${
                    isStarred ? 'text-amber' : 'text-muted hover:text-text'
                }`}
            >
                <Star className={`w-4 h-4 ${isStarred ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>
        );
    };

    const articleLink = (item: AtlasNewsItem) => (
        <a
            href={buildSafeNewsUrl(item.url, item.title)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 text-sm font-medium text-link hover:underline underline-offset-4"
        >
            Leggi l’articolo
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
    );

    const overview = (
        <div className="flex flex-col gap-3 md:gap-4">
            <div className="grid grid-cols-2 gap-3">
                <IndicatorTile
                    label="PIL annuo"
                    value={formatPct(macroData.macro.gdpGrowth)}
                    icon={TrendingUp}
                    tone="teal"
                />
                <IndicatorTile
                    label="Inflazione"
                    value={formatPct(macroData.macro.inflationCpi, 1, false)}
                    icon={ShoppingBasket}
                    tone="amber"
                />
                <IndicatorTile
                    label={centralBankName ? `Tasso ${centralBankName}` : 'Tasso centrale'}
                    title={macroData.macro.centralBank}
                    value={formatPct(macroData.macro.policyRate, 2, false)}
                    icon={Landmark}
                    tone="blue"
                />
                <IndicatorTile
                    label="Bond 10 anni"
                    value={formatPct(hub.bondYields.y10, 2, false)}
                    icon={ScrollText}
                    tone="violet"
                />
            </div>

            <section className={PANEL_CARD}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <CardTitle>Investimenti esteri</CardTitle>
                    <span className="text-sm text-muted tabular-nums">
                        <strong className="font-semibold text-text">
                            {latestFdiBn.toLocaleString('it-IT', { maximumFractionDigits: 0 })} mld $
                        </strong>
                        , {formatPct(macroData.macro.fdiToGdpPct, 1, false)} del PIL
                    </span>
                </div>
                <SplitBar className="my-3.5" parts={fdiParts} />
                <ul className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)] gap-x-3 md:gap-x-5 gap-y-2">
                    {fdiParts.map((part) => (
                        <li key={part.label} className="min-w-0 flex items-center gap-2 text-sm">
                            <Swatch color={part.color} />
                            <span className="min-w-0 flex-1 truncate text-muted" title={part.label}>
                                {part.label}
                            </span>
                            <span className="font-medium tabular-nums">
                                {part.pct.toLocaleString('it-IT', { maximumFractionDigits: 1 })}%
                            </span>
                        </li>
                    ))}
                </ul>
            </section>

            <section className={PANEL_CARD}>
                <div className="flex items-center justify-between gap-3">
                    <CardTitle>Mercati principali</CardTitle>
                    <button type="button" onClick={() => setActiveTab('MARKETS')} className={TEXT_LINK}>
                        Vedi tutti
                    </button>
                </div>
                <ul className="mt-1.5 divide-y divide-line">
                    {previewAssets.map((asset) => {
                        const { title, detail } = assetNameParts(asset);
                        const dec = asset.decimals ?? (asset.price < 5 ? 4 : 2);
                        const hasPrice = Number.isFinite(asset.price) && asset.price > 0;
                        return (
                            <li key={asset.id} className="min-h-[58px] py-2 flex items-center gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('MARKETS')}
                                    className="min-w-0 flex-1 flex items-center gap-2.5 text-left cursor-pointer"
                                >
                                    <AssetIcon symbol={asset.symbol} />
                                    <span className="min-w-0">
                                        <span className="block text-[14.5px] font-medium truncate">{title}</span>
                                        <span className="block text-[13px] text-muted truncate">{detail}</span>
                                    </span>
                                </button>
                                <div className="text-right tabular-nums shrink-0">
                                    <div className="text-[14.5px] font-medium">
                                        {hasPrice ? formatDecimal(asset.price, dec) : '—'}
                                        {hasPrice && asset.unit === '%' && '%'}
                                    </div>
                                    {hasPrice && (
                                        <div className={`text-[13px] ${signTone(asset.changePct)}`}>
                                            {formatPct(asset.changePct, 2)}
                                        </div>
                                    )}
                                </div>
                                {onToggleWatchlist && starButton(asset.symbol, toPreselected(asset))}
                                <button
                                    type="button"
                                    onClick={() => openAssetTrade(asset)}
                                    aria-label={`Trade su ${title}`}
                                    className={`${CARD_BUTTON} md:!h-[34px] !px-[11px] !text-link`}
                                >
                                    Trade
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </section>

            <section className={PANEL_CARD}>
                <div className="flex items-center justify-between gap-3">
                    <CardTitle>Notizie</CardTitle>
                    <button type="button" onClick={() => setActiveTab('NEWS')} className={TEXT_LINK}>
                        Vedi tutte
                    </button>
                </div>
                {isLoadingNews ? (
                    <p className="py-6 text-center text-sm text-muted" role="status">
                        Carico le notizie
                    </p>
                ) : (
                    <ul className="mt-1.5 divide-y divide-line">
                        {newsItems.slice(0, 3).map((item) => (
                            <li key={item.id} className="py-3.5 space-y-2">
                                <div className="flex items-start gap-3">
                                    <h3 className="min-w-0 flex-1 text-[15px] font-medium leading-snug break-words">
                                        {item.title}
                                    </h3>
                                    <SentimentTag sentiment={item.aiImpact.sentiment} />
                                </div>
                                <p className="text-sm text-muted leading-relaxed break-words">
                                    {item.aiImpact.operationalImpact}
                                </p>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap gap-1.5">
                                        {item.aiImpact.impactedTickers.slice(0, 3).map((ticker) => (
                                            <button
                                                key={ticker}
                                                type="button"
                                                onClick={() => openTickerTrade(ticker)}
                                                aria-label={`Trade su ${ticker}`}
                                                className={`${CARD_BUTTON} md:!h-8 !px-2.5 !text-[13px]`}
                                            >
                                                {ticker}
                                            </button>
                                        ))}
                                    </div>
                                    {articleLink(item)}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );

    const newsTab = (
        <div className="flex flex-col gap-3 md:gap-4">
            <div className="relative">
                <Search
                    className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                />
                <input
                    type="text"
                    value={newsSearch}
                    onChange={(e) => setNewsSearch(e.target.value)}
                    aria-label="Cerca nelle notizie"
                    placeholder="Cerca nelle notizie"
                    className={`${FIELD} !bg-surface !pl-10 !font-normal placeholder:text-muted`}
                />
            </div>
            <div className="flex flex-wrap items-center gap-2">
                {NEWS_FILTERS.map((filter) => (
                    <button
                        key={filter.id}
                        type="button"
                        aria-pressed={newsSentimentFilter === filter.id}
                        onClick={() => setNewsSentimentFilter(filter.id)}
                        className={pillClass(newsSentimentFilter === filter.id)}
                    >
                        {filter.label}
                    </button>
                ))}
            </div>

            {isLoadingNews ? (
                <div className="py-12 flex flex-col items-center gap-3 text-sm text-muted" role="status">
                    <RefreshCw className="w-5 h-5 motion-safe:animate-spin" aria-hidden="true" />
                    Carico le notizie su {hub.countryName}
                </div>
            ) : filteredNews.length === 0 ? (
                <p className="py-10 text-center text-[15px] text-muted">Nessuna notizia trovata</p>
            ) : (
                filteredNews.map((news) => {
                    const impact = news.aiImpact;
                    const isReasoningOpen = !!expandedNewsReasoning[news.id];
                    const openTicker =
                        selectedNewsTickerPopover?.newsId === news.id ? selectedNewsTickerPopover.ticker : null;
                    const resolved = openTicker ? resolveTickerToPreselected(openTicker) : null;
                    return (
                        <article key={news.id} className={`${PANEL_CARD} space-y-3`}>
                            <div className="flex items-center justify-between gap-3">
                                <span className="min-w-0 truncate text-[13px] text-muted">
                                    {news.source}, {news.timeAgo}
                                </span>
                                <SentimentTag sentiment={impact.sentiment} />
                            </div>
                            <h3 className="text-base font-semibold leading-snug break-words">{news.title}</h3>
                            {articleLink(news)}

                            <div className="rounded-[14px] bg-bg p-3.5 space-y-2.5">
                                <div className="flex items-center justify-between gap-3 text-sm">
                                    <span className="font-medium">L’analisi di Alice</span>
                                    {impact.horizon && (
                                        <span className="text-muted">
                                            {impact.horizon === 'Multi-day' ? 'Più giorni' : 'In giornata'}
                                        </span>
                                    )}
                                </div>
                                {impact.transmissionMechanism && (
                                    <p className="text-sm break-words">{impact.transmissionMechanism}</p>
                                )}
                                <p className="text-sm text-muted leading-relaxed break-words">
                                    {impact.operationalImpact}
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    {impact.impactedTickers.map((ticker) => (
                                        <button
                                            key={ticker}
                                            type="button"
                                            aria-expanded={openTicker === ticker}
                                            onClick={() =>
                                                setSelectedNewsTickerPopover(
                                                    openTicker === ticker ? null : { newsId: news.id, ticker }
                                                )
                                            }
                                            className={`${pillClass(openTicker === ticker, true)} md:!h-8`}
                                        >
                                            {ticker}
                                        </button>
                                    ))}
                                </div>

                                {openTicker && resolved && (
                                    <div className="flex flex-wrap items-center gap-2 pt-1">
                                        {(onOpenInlineTrade || onTradeFromAtlas) && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSelectedNewsTickerPopover(null);
                                                    openTickerTrade(openTicker);
                                                }}
                                                className={`${PRIMARY_BUTTON} md:!h-9 md:!px-3.5 !text-sm`}
                                            >
                                                Trade su {resolved.symbol}
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setSelectedNewsTickerPopover(null);
                                                onTickerClick(openTicker);
                                            }}
                                            className={`${CARD_BUTTON} md:!h-9`}
                                        >
                                            Grafico
                                        </button>
                                        {onToggleWatchlist && starButton(resolved.symbol, resolved)}
                                    </div>
                                )}

                                {impact.internalReasoning && impact.internalReasoning.length > 0 && (
                                    <div>
                                        <button
                                            type="button"
                                            aria-expanded={isReasoningOpen}
                                            onClick={() =>
                                                setExpandedNewsReasoning((prev) => ({
                                                    ...prev,
                                                    [news.id]: !prev[news.id]
                                                }))
                                            }
                                            className="min-h-[44px] md:min-h-0 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text cursor-pointer"
                                        >
                                            Come ci è arrivata
                                            <ChevronDown
                                                className={`w-4 h-4 transition-transform ${isReasoningOpen ? 'rotate-180' : ''}`}
                                                aria-hidden="true"
                                            />
                                        </button>
                                        {isReasoningOpen && (
                                            <ol className="mt-2 pl-5 list-decimal space-y-1.5 text-sm text-muted">
                                                {impact.internalReasoning.map((step, i) => (
                                                    <li key={i}>{step.replace(/^\d+[.)]\s*/, '')}</li>
                                                ))}
                                            </ol>
                                        )}
                                    </div>
                                )}
                            </div>
                        </article>
                    );
                })
            )}
        </div>
    );

    const drawerInner = (
        <div className="w-full min-h-full flex flex-col">
            <header
                className={`sticky top-0 z-20 bg-bg space-y-4 ${
                    isEmbedded ? 'px-5 pt-5 pb-4' : 'px-4 pt-3.5 pb-3'
                }`}
            >
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <span className="text-[34px] leading-none shrink-0" aria-hidden="true">
                            {hub.flag}
                        </span>
                        <div className="min-w-0">
                            <h2 className="flex items-center gap-2 text-[19px] font-semibold tracking-[-0.01em]">
                                <span className="truncate">{hub.countryName}</span>
                                <span
                                    title={exchangeStatus.isOpen ? 'Borsa aperta' : 'Borsa chiusa'}
                                    className={`w-2 h-2 rounded-full shrink-0 ${
                                        exchangeStatus.isOpen ? 'bg-positive' : 'bg-muted/50'
                                    }`}
                                >
                                    <span className="sr-only">
                                        {exchangeStatus.isOpen ? 'Borsa aperta' : 'Borsa chiusa'}
                                    </span>
                                </span>
                            </h2>
                            <p className="text-sm text-muted leading-snug">
                                {hub.city}, {hub.exchangeCode}, rating {ratingLabel}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {onAskTradyxAI && (
                            <button
                                type="button"
                                onClick={() => {
                                    const prompt = `Valuta opportunità, rischi macro e correlazioni su ${hub.countryName} (${hub.city}, indice ${hub.primaryIndex.symbol}, ${hub.macro.centralBank} al ${hub.macro.policyRate}%, CPI ${hub.macro.inflationCpi}%, rendimento ${hub.iso2}10Y al ${hub.bondYields.y10}%, cambio ${hub.fxPairLabel}) in relazione al mio portafoglio, al mio drawdown attuale e al mio stile di trading.`;
                                    onAskTradyxAI(prompt, `Atlas (${hub.countryName})`);
                                }}
                                aria-label="Chiedi ad Alice un parere su questo paese"
                                title="Chiedi ad Alice"
                                className={`${SECONDARY_BUTTON} !text-link ${isEmbedded ? '' : '!w-11 !px-0'}`}
                            >
                                <Sparkles className="w-4 h-4" aria-hidden="true" />
                                {isEmbedded && 'AI'}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label={isEmbedded ? 'Chiudi il pannello' : 'Torna alla mappa'}
                            className={`${SECONDARY_BUTTON} ${isEmbedded ? '!w-10 !px-0' : ''}`}
                        >
                            {isEmbedded ? (
                                <X className="w-[18px] h-[18px]" aria-hidden="true" />
                            ) : (
                                <>
                                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                                    Mappa
                                </>
                            )}
                        </button>
                    </div>
                </div>

                <Segmented<DrawerMainTab>
                    label="Sezioni del paese"
                    stretch
                    options={DRAWER_TABS}
                    value={activeTab}
                    onChange={setActiveTab}
                />
            </header>

            <div className={`flex-1 pb-5 overflow-x-hidden ${isEmbedded ? 'px-5' : 'px-4'}`}>
                <SmoothViewTransition viewKey={`${hub.id}-${activeTab}`}>
                    {activeTab === 'OVERVIEW' && overview}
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
                    {activeTab === 'NEWS' && newsTab}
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
            </div>
        </div>
    );

    if (isEmbedded) {
        return (
            <motion.aside
                key={hub.id}
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="w-full h-full bg-bg border-l border-line overflow-y-auto scrollbar-thin text-text"
            >
                {drawerInner}
            </motion.aside>
        );
    }

    return (
        <div
            className="fixed inset-x-0 bottom-0 top-[calc(env(safe-area-inset-top,0px)+2rem)] sm:top-[calc(env(safe-area-inset-top,0px)+2.25rem)] z-[100] bg-bg flex justify-end text-text"
            onClick={onClose}
        >
            <motion.div
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="w-full h-full bg-bg overflow-y-auto pb-28 text-text"
            >
                {drawerInner}
            </motion.div>
        </div>
    );
};

export default CountryDrilldownDrawer;
