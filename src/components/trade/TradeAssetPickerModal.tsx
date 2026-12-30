// ============================================================================
// TRADYX 2K OBSIDIAN GLASS — MULTI-ASSET & COUNTRY MARKET PICKER MODAL (TRADE)
// (src/components/trade/TradeAssetPickerModal.tsx)
// Reuses the full ATLAS global market catalog (Indices, Stocks, Forex, Crypto,
// Commodities, Bonds, ETF + 193 countries) with instant search, asset class
// pills, country filter, live 1s prices, and custom ticker fallback.
// ============================================================================

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
    Search,
    X,
    Globe,
    TrendingUp,
    TrendingDown,
    Sparkles,
    Check
} from 'lucide-react';
import { AtlasAssetCategory, AtlasLiveAsset, GlobalHub } from '../../types/atlas';
import { GLOBAL_HUBS } from '../../data/globalHubs';
import { buildCountryLocalAssets } from '../../services/atlasMarketService';
import { hasMarketFeed } from '../../lib/api-clients/symbolMapper';
import { fetchTradeSymbolQuotes, type TradeQuoteItem } from './tradeFeedService';

export interface TradeSelectedAsset {
    symbol: string;
    name: string;
    category: AtlasAssetCategory;
    price: number;
    changePct: number;
    dayHigh: number;
    dayLow: number;
    decimals: number;
    unit?: string;
    exchangeOrCountry: string;
    flag?: string;
    volumeDisplay: string;
    baseUnit: string;
}

type PickerFilterCategory = 'ALL' | Exclude<AtlasAssetCategory, 'COUNTRY'>;

const CATEGORY_PILLS: Array<{ id: PickerFilterCategory; label: string }> = [
    { id: 'ALL', label: 'Tutti' },
    { id: 'INDICES', label: 'Indici' },
    { id: 'STOCKS', label: 'Azioni' },
    { id: 'FOREX', label: 'Forex' },
    { id: 'CRYPTO', label: 'Crypto' },
    { id: 'COMMODITIES', label: 'Commodities' },
    { id: 'BONDS', label: 'Bond' },
    { id: 'ETF', label: 'ETF' }
];

const FEATURED_COUNTRY_ISOS = [
    'IT',
    'US',
    'DE',
    'GB',
    'FR',
    'CH',
    'ES',
    'JP',
    'CN',
    'DK',
    'NL',
    'CA',
    'AU',
    'BR',
    'IN',
    'KR',
    'AE',
    'SA'
];

const MAX_VISIBLE_ENTRIES = 80;

// La scheda Paese di ATLAS completa le prime 10 societa con titoli segnaposto: qui servono solo quelli reali
const buildTradableLocalAssets = (hub: GlobalHub): AtlasLiveAsset[] => {
    const placeholders = new Set(
        hub.topStocks.filter((s) => s.isPlaceholder).map((s) => s.symbol.toUpperCase())
    );
    return buildCountryLocalAssets(hub).filter(
        (asset) => !placeholders.has(asset.symbol.toUpperCase())
    );
};

export function formatAssetQuote(price: number, decimals: number, unit?: string): string {
    if (!Number.isFinite(price) || price <= 0) return '—';
    const dec = Math.max(0, Math.min(5, decimals));
    const formatted = price.toLocaleString('en-US', {
        minimumFractionDigits: dec,
        maximumFractionDigits: dec
    });
    if (unit === '%') return `${formatted}%`;
    if (unit === '$' || unit === '€' || unit === '£' || unit === '¥') {
        return `${unit}${formatted}`;
    }
    return formatted;
}

export function deriveBaseUnit(symbol: string, category: AtlasAssetCategory): string {
    const clean = symbol.trim().toUpperCase();
    if (clean.includes('/')) return clean.split('/')[0];
    if (category === 'CRYPTO') return clean.replace(/USDT?$/, '') || 'COIN';
    if (category === 'FOREX') return clean.slice(0, 3) || 'LOT';
    if (category === 'INDICES') return 'PTS';
    if (category === 'BONDS') return 'LOTS';
    if (category === 'COMMODITIES') return 'OZ';
    if (category === 'ETF') return 'SHS';
    return 'SHS';
}

export function deriveVolumeDisplay(symbol: string, category: AtlasAssetCategory, baseUnit: string): string {
    let hash = 17;
    for (let i = 0; i < symbol.length; i += 1) {
        hash = (hash * 31 + symbol.charCodeAt(i)) % 10000;
    }
    if (category === 'CRYPTO') {
        const n = 12000 + (hash % 38000);
        return `${n.toLocaleString('en-US')} ${baseUnit}`;
    }
    if (category === 'FOREX') {
        const m = (1.4 + (hash % 85) / 10).toFixed(1);
        return `$${m}B 24h`;
    }
    if (category === 'STOCKS' || category === 'ETF') {
        const m = (4.2 + (hash % 540) / 10).toFixed(1);
        return `${m}M ${baseUnit}`;
    }
    if (category === 'BONDS') {
        const m = (1.1 + (hash % 45) / 10).toFixed(1);
        return `$${m}B Yield Vol`;
    }
    const k = 120 + (hash % 680);
    return `${k.toLocaleString('en-US')}K Contr.`;
}

export function atlasAssetToSelectedTradeAsset(
    asset: AtlasLiveAsset,
    hub?: GlobalHub | null
): TradeSelectedAsset {
    const decimals =
        asset.decimals ??
        (asset.category === 'FOREX'
            ? asset.price > 20
                ? 2
                : 4
            : asset.category === 'BONDS'
            ? 2
            : asset.price < 5
            ? 4
            : 2);
    const baseUnit = deriveBaseUnit(asset.symbol, asset.category);
    const exchangeOrCountry = hub
        ? `${hub.exchangeCode} • ${hub.countryName}`
        : asset.category === 'CRYPTO'
        ? 'Crypto Spot • 24/7'
        : asset.category === 'FOREX'
        ? 'FX Interbank • 24/5'
        : asset.category === 'COMMODITIES'
        ? 'Global Futures'
        : asset.category === 'BONDS'
        ? 'Sovereign Debt'
        : 'Global Markets';

    return {
        symbol: asset.symbol.toUpperCase(),
        name: asset.name,
        category: asset.category,
        // I rendimenti di riferimento scritti nel codice non sono quote: meglio vuoto che finto
        price: asset.isRealQuote ? asset.price : 0,
        changePct: asset.changePct,
        dayHigh: asset.dayHigh && asset.dayHigh > 0 ? asset.dayHigh : 0,
        dayLow: asset.dayLow && asset.dayLow > 0 ? asset.dayLow : 0,
        decimals,
        unit: asset.unit,
        exchangeOrCountry,
        flag: hub?.flag,
        volumeDisplay: deriveVolumeDisplay(asset.symbol, asset.category, baseUnit),
        baseUnit
    };
}

export function createCustomTradeAsset(rawInput: string): TradeSelectedAsset {
    const sym = rawInput.trim().toUpperCase().slice(0, 16) || 'BTC/USD';
    const isFx =
        /^[A-Z]{3}\/[A-Z]{3}$/.test(sym) &&
        !sym.startsWith('BTC') &&
        !sym.startsWith('ETH') &&
        !sym.startsWith('SOL') &&
        !sym.startsWith('XAU') &&
        !sym.startsWith('XAG');
    const isCrypto =
        sym.includes('BTC') ||
        sym.includes('ETH') ||
        sym.includes('SOL') ||
        sym.includes('XRP') ||
        sym.includes('ADA') ||
        sym.includes('DOGE') ||
        sym.endsWith('USDT');
    const isBond = /10Y|2Y|5Y|30Y|BTP|BUND|GILT/.test(sym);
    const category: AtlasAssetCategory = isCrypto
        ? 'CRYPTO'
        : isFx
        ? 'FOREX'
        : isBond
        ? 'BONDS'
        : 'STOCKS';

    const decimals = isFx ? 4 : 2;
    const unit = isBond ? '%' : isFx ? undefined : '$';
    const baseUnit = deriveBaseUnit(sym, category);

    // Price starts at 0 so /api/candles hydrates 100% real last close — ZERO fake prices!
    return {
        symbol: sym,
        name: `${sym} • Mercato Personalizzato`,
        category,
        price: 0,
        changePct: 0,
        dayHigh: 0,
        dayLow: 0,
        decimals,
        unit,
        exchangeOrCountry: 'Ricerca Ticker Diretta',
        volumeDisplay: '—',
        baseUnit
    };
}

export interface TradeAssetPickerModalProps {
    isOpen: boolean;
    onClose: () => void;
    activeSymbol: string;
    liveGlobalAssets: AtlasLiveAsset[];
    onSelectAsset: (asset: TradeSelectedAsset) => void;
}

export const TradeAssetPickerModal: React.FC<TradeAssetPickerModalProps> = ({
    isOpen,
    onClose,
    activeSymbol,
    liveGlobalAssets,
    onSelectAsset
}) => {
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [activeCategory, setActiveCategory] = useState<PickerFilterCategory>('ALL');
    const [selectedCountryIso, setSelectedCountryIso] = useState<string>('ALL');
    const searchInputRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
        if (isOpen) {
            setTimeout(() => searchInputRef.current?.focus(), 60);
        } else {
            setSearchQuery('');
        }
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isOpen, onClose]);

    // Deduplicated unique countries from ATLAS GLOBAL_HUBS (193 countries!)
    const countryOptions = useMemo(() => {
        const seen = new Set<string>();
        const list: GlobalHub[] = [];
        // Put featured economies first, then alphabetical
        FEATURED_COUNTRY_ISOS.forEach((iso) => {
            const match = GLOBAL_HUBS.find((h) => h.iso2 === iso);
            if (match && !seen.has(match.iso2)) {
                seen.add(match.iso2);
                list.push(match);
            }
        });
        [...GLOBAL_HUBS]
            .sort((a, b) => a.countryName.localeCompare(b.countryName, 'it'))
            .forEach((h) => {
                if (!seen.has(h.iso2)) {
                    seen.add(h.iso2);
                    list.push(h);
                }
            });
        return list;
    }, []);

    // Build combined searchable catalog (Global live 1s pool + Featured & Selected Country markets)
    const catalogEntries = useMemo<TradeSelectedAsset[]>(() => {
        const result: TradeSelectedAsset[] = [];
        const seen = new Set<string>();

        const pushUnique = (item: TradeSelectedAsset) => {
            const key = item.symbol.toUpperCase();
            if (seen.has(key)) return;
            // Nessun provider reale lo quota: non avrebbe mai ne prezzo ne grafico
            if (!hasMarketFeed(key, item.category)) return;
            seen.add(key);
            result.push(item);
        };

        // 1. If a specific country is chosen, prioritize all local markets for that country
        if (selectedCountryIso !== 'ALL') {
            const hub = countryOptions.find((h) => h.iso2 === selectedCountryIso);
            if (hub) {
                buildTradableLocalAssets(hub).forEach((loc) => {
                    const liveMatch = liveGlobalAssets.find(
                        (g) => g.symbol.toUpperCase() === loc.symbol.toUpperCase()
                    );
                    pushUnique(atlasAssetToSelectedTradeAsset(liveMatch || loc, hub));
                });
            }
            return result;
        }

        // 2. All live 1s Global Baseline Assets (Indices, Stocks, Forex, Bonds, Commodities, Crypto, ETF)
        liveGlobalAssets.forEach((g) => {
            pushUnique(atlasAssetToSelectedTradeAsset(g, null));
        });

        // 3. Also enrich with flagship country equities & local indices (IT, US, DE, GB, FR, JP, DK, CH, ES, etc.)
        FEATURED_COUNTRY_ISOS.slice(0, 12).forEach((iso) => {
            const hub = countryOptions.find((h) => h.iso2 === iso);
            if (!hub) return;
            buildTradableLocalAssets(hub).forEach((loc) => {
                pushUnique(atlasAssetToSelectedTradeAsset(loc, hub));
            });
        });

        // 4. Include primary indices of remaining countries (price 0 until hydrated by real /api/candles)
        countryOptions.forEach((hub) => {
            const sym = hub.primaryIndex.symbol.toUpperCase();
            if (!seen.has(sym)) {
                pushUnique({
                    symbol: sym,
                    name: `${hub.primaryIndex.name} (${hub.countryName})`,
                    category: 'INDICES',
                    price: 0,
                    changePct: 0,
                    dayHigh: 0,
                    dayLow: 0,
                    decimals: 2,
                    exchangeOrCountry: `${hub.exchangeCode} • ${hub.countryName}`,
                    flag: hub.flag,
                    volumeDisplay: '—',
                    baseUnit: 'PTS'
                });
            }
        });

        return result;
    }, [selectedCountryIso, countryOptions, liveGlobalAssets]);

    const filteredEntries = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return catalogEntries.filter((item) => {
            const matchesCat =
                activeCategory === 'ALL' || item.category === activeCategory;
            if (!matchesCat) return false;
            if (!q) return true;
            return (
                item.symbol.toLowerCase().includes(q) ||
                item.name.toLowerCase().includes(q) ||
                item.exchangeOrCountry.toLowerCase().includes(q) ||
                item.category.toLowerCase().includes(q)
            );
        });
    }, [catalogEntries, activeCategory, searchQuery]);

    const visibleEntries = useMemo(
        () => filteredEntries.slice(0, MAX_VISIBLE_ENTRIES),
        [filteredEntries]
    );

    // Il catalogo globale arriva gia con il prezzo: per tutti gli altri mercati visibili lo chiediamo qui
    const [localQuotes, setLocalQuotes] = useState<Record<string, TradeQuoteItem>>({});
    const missingQuotesKey = useMemo(
        () =>
            visibleEntries
                .filter((item) => item.price <= 0 && item.category !== 'CRYPTO')
                .map((item) => item.symbol)
                .join(','),
        [visibleEntries]
    );

    useEffect(() => {
        if (!isOpen || !missingQuotesKey) return;
        let active = true;
        const load = async () => {
            const quotes = await fetchTradeSymbolQuotes(missingQuotesKey.split(','));
            if (active) setLocalQuotes((prev) => ({ ...prev, ...quotes }));
        };
        const debounce = setTimeout(() => void load(), 250);
        const poll = setInterval(() => void load(), 30_000);
        return () => {
            active = false;
            clearTimeout(debounce);
            clearInterval(poll);
        };
    }, [isOpen, missingQuotesKey]);

    const exactMatchExists = useMemo(() => {
        const q = searchQuery.trim().toUpperCase();
        if (!q) return true;
        return catalogEntries.some((item) => item.symbol.toUpperCase() === q);
    }, [catalogEntries, searchQuery]);

    if (!isOpen) return null;

    const withLocalQuote = (asset: TradeSelectedAsset): TradeSelectedAsset => {
        const quote = asset.price > 0 ? undefined : localQuotes[asset.symbol.toUpperCase()];
        if (!quote) return asset;
        return {
            ...asset,
            price: quote.price,
            changePct: quote.changePct,
            dayHigh: quote.dayHigh ?? 0,
            dayLow: quote.dayLow ?? 0
        };
    };

    const handlePick = (asset: TradeSelectedAsset) => {
        onSelectAsset(asset);
        onClose();
    };

    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (filteredEntries.length > 0) {
            handlePick(withLocalQuote(filteredEntries[0]));
            return;
        }
        if (searchQuery.trim()) {
            handlePick(createCustomTradeAsset(searchQuery));
        }
    };

    const modalNode = (
        <div
            className="fixed inset-0 z-[9995] bg-black/70 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-in fade-in"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-label="Seleziona Asset e Mercato"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-2xl max-h-[85dvh] rounded-2xl bg-surface border border-line flex flex-col overflow-hidden text-text"
            >
                {/* Modal Header */}
                <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3">
                    <div>
                        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-text block">
                            ATLAS MULTI-ASSET CATALOG
                        </span>
                        <h2 className="text-sm sm:text-base font-extrabold text-text">
                            Seleziona Strumento o Mercato
                        </h2>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 rounded-lg bg-bg hover:bg-raised border border-line text-muted hover:text-text flex items-center justify-center cursor-pointer transition"
                        aria-label="Chiudi selettore asset"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Search + Country Filter Bar */}
                <div className="px-5 py-3.5 border-b border-line space-y-3 bg-bg/50">
                    <form
                        onSubmit={handleSearchSubmit}
                        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
                    >
                        <div className="relative flex-1">
                            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                ref={searchInputRef}
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Cerca ticker, azienda o mercato (es. NVDA, EUR/USD, UCG.MI, Gold)..."
                                className="w-full h-10 pl-9 pr-8 rounded-xl bg-bg border border-line focus:border-primary text-xs font-mono text-text placeholder:text-muted outline-none transition"
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-text cursor-pointer"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>

                        {/* Country / Market Selector (Reusing ATLAS 193 Countries) */}
                        <div className="relative sm:w-52 shrink-0">
                            <Globe className="w-3.5 h-3.5 text-text absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <select
                                value={selectedCountryIso}
                                onChange={(e) => setSelectedCountryIso(e.target.value)}
                                aria-label="Filtra per Paese o Mercato"
                                className="w-full h-10 pl-8 pr-3 rounded-xl bg-bg border border-line focus:border-primary text-xs font-mono text-text outline-none transition cursor-pointer"
                            >
                                <option value="ALL">Tutti i Paesi ({countryOptions.length})</option>
                                {countryOptions.map((hub) => (
                                    <option key={hub.iso2} value={hub.iso2}>
                                        {hub.flag} {hub.countryName} ({hub.exchangeCode})
                                    </option>
                                ))}
                            </select>
                        </div>
                    </form>

                    {/* Asset Class Quick Filter Pills */}
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                        {CATEGORY_PILLS.map((pill) => {
                            const isActive = activeCategory === pill.id;
                            return (
                                <button
                                    key={pill.id}
                                    type="button"
                                    onClick={() => setActiveCategory(pill.id)}
                                    className={`px-3 py-1 rounded-lg text-[11px] font-mono font-bold border transition shrink-0 cursor-pointer ${
                                        isActive
                                            ? 'bg-raised border-muted/50 text-text'
                                            : 'bg-bg border-line text-muted hover:text-text'
                                    }`}
                                >
                                    {pill.label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Live Asset List */}
                <div className="flex-1 overflow-y-auto divide-y divide-line px-2 py-1.5">
                    {searchQuery.trim() && !exactMatchExists && (
                        <button
                            type="button"
                            onClick={() => handlePick(createCustomTradeAsset(searchQuery))}
                            className="w-full px-3.5 py-3 rounded-xl hover:bg-raised transition flex items-center justify-between gap-3 text-left cursor-pointer"
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-lg bg-raised border border-line flex items-center justify-center shrink-0">
                                    <Sparkles className="w-4 h-4 text-text" />
                                </div>
                                <div className="min-w-0">
                                    <div className="text-xs font-mono font-black text-text truncate">
                                        Usa ticker personalizzato &quot;{searchQuery.trim().toUpperCase()}&quot;
                                    </div>
                                    <div className="text-[11px] text-muted truncate">
                                        Aggiorna subito grafico e ticket ordine per questo simbolo
                                    </div>
                                </div>
                            </div>
                            <span className="px-2.5 py-1 rounded-md bg-primary text-on-primary text-[10px] font-mono font-black shrink-0">
                                SELEC.
                            </span>
                        </button>
                    )}

                    {visibleEntries.map(withLocalQuote).map((asset) => {
                        const isPos = asset.changePct >= 0;
                        const isCurrent = asset.symbol.toUpperCase() === activeSymbol.toUpperCase();
                        return (
                            <button
                                key={`${asset.symbol}-${asset.exchangeOrCountry}`}
                                type="button"
                                onClick={() => handlePick(asset)}
                                className={`w-full px-3.5 py-2.5 rounded-xl transition flex items-center justify-between gap-3 text-left cursor-pointer ${
                                    isCurrent
                                        ? 'bg-raised border border-muted/50'
                                        : 'hover:bg-raised border border-transparent'
                                }`}
                            >
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 min-w-0">
                                        {asset.flag && (
                                            <span className="text-sm leading-none shrink-0">
                                                {asset.flag}
                                            </span>
                                        )}
                                        <span className="text-xs sm:text-[13px] font-mono font-black text-text truncate">
                                            {asset.symbol}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded bg-raised text-[9px] font-mono font-bold text-muted uppercase shrink-0">
                                            {asset.category}
                                        </span>
                                        {isCurrent && (
                                            <Check className="w-3.5 h-3.5 text-text shrink-0" />
                                        )}
                                    </div>
                                    <div className="text-[11px] text-muted truncate mt-0.5">
                                        <span className="text-text">{asset.name}</span>
                                        <span className="mx-1.5 text-muted">•</span>
                                        <span>{asset.exchangeOrCountry}</span>
                                    </div>
                                </div>

                                <div className="text-right font-mono tabular-nums shrink-0">
                                    <div className="text-xs sm:text-[13px] font-extrabold text-text">
                                        {formatAssetQuote(asset.price, asset.decimals, asset.unit)}
                                    </div>
                                    {asset.price > 0 ? (
                                        <div
                                            className={`text-[10px] font-bold inline-flex items-center justify-end gap-0.5 ${
                                                isPos ? 'text-positive' : 'text-negative'
                                            }`}
                                        >
                                            {isPos ? (
                                                <TrendingUp className="w-2.5 h-2.5" />
                                            ) : (
                                                <TrendingDown className="w-2.5 h-2.5" />
                                            )}
                                            <span>
                                                {isPos ? '+' : ''}
                                                {asset.changePct.toFixed(2)}%
                                            </span>
                                        </div>
                                    ) : (
                                        <div className="text-[9px] font-bold text-muted uppercase">
                                            Carica su grafico
                                        </div>
                                    )}
                                </div>
                            </button>
                        );
                    })}

                    {filteredEntries.length === 0 && !searchQuery.trim() && (
                        <div className="p-8 text-center text-xs font-mono text-muted">
                            Nessuno strumento disponibile per questo filtro.
                        </div>
                    )}
                </div>

                {/* Footer Hint */}
                <div className="px-5 py-2.5 border-t border-line bg-bg flex items-center justify-between text-[10px] font-mono text-muted">
                    <span>
                        {filteredEntries.length} strumenti disponibili • Quote live 1s
                    </span>
                    <span className="text-text">Premi Invio per confermare</span>
                </div>
            </div>
        </div>
    );

    if (typeof document !== 'undefined') {
        return createPortal(modalNode, document.body);
    }
    return modalNode;
};

export default TradeAssetPickerModal;
