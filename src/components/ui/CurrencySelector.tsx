// ============================================================================
// TRADYX OBSIDIAN GLASS GLOBAL CURRENCY SELECTOR DROPDOWN
// (src/components/ui/CurrencySelector.tsx)
// Portal-rendered (document.body, z-[9999]) solid opaque dropdown so it NEVER
// clips or overlaps behind cards/charts on HOME, TRADE, HISTORY, or Modals:
// - Quick-pick major currencies: EUR, USD, GBP, CHF, JPY, CAD, AUD
// - Searchable full ISO 4217 list + custom 3-letter ISO 4217 input
// - Live Frankfurter FX rate indicator (LIVE / CACHE / OFFLINE)
// ============================================================================

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, Search, Plus, RefreshCw, Globe } from 'lucide-react';
import { PRIMARY_CURRENCIES, useCurrency } from '../../context/CurrencyContext';

interface CurrencySelectorProps {
    compact?: boolean;
    align?: 'left' | 'right';
    fullWidth?: boolean;
}

interface PopoverCoords {
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
}

export const CurrencySelector: React.FC<CurrencySelectorProps> = ({
    compact = false,
    align = 'right',
    fullWidth = false
}) => {
    const {
        currency,
        availableCurrencies,
        rates,
        ratesStatus,
        setCurrencyCode,
        addCustomCurrency,
        getExchangeRate,
        refreshRates
    } = useCurrency();

    const [isOpen, setIsOpen] = useState(false);
    const [search, setSearch] = useState('');
    const [customIso, setCustomIso] = useState('');
    const [customError, setCustomError] = useState<string | null>(null);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [coords, setCoords] = useState<PopoverCoords | null>(null);

    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const dropdownRef = useRef<HTMLDivElement | null>(null);

    const updatePosition = useCallback(() => {
        if (!triggerRef.current || typeof window === 'undefined') return;
        const rect = triggerRef.current.getBoundingClientRect();
        const viewportW = window.innerWidth;
        const viewportH = window.innerHeight;
        const desiredWidth = fullWidth
            ? Math.min(Math.max(rect.width, 288), Math.min(420, viewportW - 16))
            : Math.min(320, viewportW - 16);

        const rawLeft = align === 'left' ? rect.left : rect.right - desiredWidth;
        const left = Math.max(8, Math.min(rawLeft, viewportW - desiredWidth - 8));

        const spaceBelow = viewportH - rect.bottom - 12;
        const spaceAbove = rect.top - 12;

        if (spaceBelow < 320 && spaceAbove > spaceBelow) {
            setCoords({
                bottom: viewportH - rect.top + 8,
                left,
                width: desiredWidth,
                maxHeight: Math.min(460, Math.max(240, spaceAbove - 8))
            });
        } else {
            setCoords({
                top: rect.bottom + 8,
                left,
                width: desiredWidth,
                maxHeight: Math.min(460, Math.max(240, spaceBelow - 4))
            });
        }
    }, [align, fullWidth]);

    useEffect(() => {
        if (!isOpen) return;
        updatePosition();

        const onClickOutside = (e: MouseEvent) => {
            const target = e.target as Node;
            if (
                triggerRef.current?.contains(target) ||
                dropdownRef.current?.contains(target)
            ) {
                return;
            }
            setIsOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsOpen(false);
        };
        const onViewportChange = () => updatePosition();

        document.addEventListener('mousedown', onClickOutside);
        document.addEventListener('keydown', onKey);
        window.addEventListener('resize', onViewportChange);
        window.addEventListener('scroll', onViewportChange, true);
        return () => {
            document.removeEventListener('mousedown', onClickOutside);
            document.removeEventListener('keydown', onKey);
            window.removeEventListener('resize', onViewportChange);
            window.removeEventListener('scroll', onViewportChange, true);
        };
    }, [isOpen, updatePosition]);

    const filteredList = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return availableCurrencies;
        return availableCurrencies.filter(
            (c) =>
                c.code.toLowerCase().includes(q) ||
                c.name.toLowerCase().includes(q) ||
                c.symbol.toLowerCase().includes(q)
        );
    }, [availableCurrencies, search]);

    const handleAddCustom = (e: React.FormEvent) => {
        e.preventDefault();
        setCustomError(null);
        const res = addCustomCurrency(customIso);
        if (!res.ok) {
            setCustomError(res.error || 'Codice non valido');
            return;
        }
        setCustomIso('');
        setSearch('');
        setIsOpen(false);
    };

    const usdToSelected = getExchangeRate('USD', currency.code);

    const dropdownPanel =
        isOpen && coords ? (
            <div
                ref={dropdownRef}
                style={{
                    position: 'fixed',
                    top: coords.top,
                    bottom: coords.bottom,
                    left: coords.left,
                    width: coords.width,
                    maxHeight: coords.maxHeight
                }}
                className="z-[9999] flex flex-col rounded-2xl bg-[#0B0F17] border border-slate-700/70 shadow-2xl shadow-black/90 overflow-hidden text-white"
            >
                {/* Header + Live Rate Status */}
                <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#111827] flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <Globe className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
                        <span className="text-[10px] font-mono font-black uppercase tracking-wider text-white truncate">
                            Valuta Preferita
                        </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-black border ${
                                ratesStatus === 'LIVE'
                                    ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/35'
                                    : ratesStatus === 'CACHE'
                                    ? 'bg-[#F59E0B]/15 text-[#FACC15] border-[#F59E0B]/35'
                                    : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                            }`}
                        >
                            {ratesStatus === 'LIVE'
                                ? 'FX LIVE'
                                : ratesStatus === 'CACHE'
                                ? 'FX CACHE'
                                : 'FX OFFLINE'}
                        </span>
                        <button
                            type="button"
                            onClick={async () => {
                                setIsRefreshing(true);
                                await refreshRates();
                                setIsRefreshing(false);
                            }}
                            className="p-1 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
                            title="Aggiorna tassi di cambio"
                        >
                            <RefreshCw
                                className={`w-3 h-3 ${isRefreshing ? 'animate-spin text-[#FACC15]' : ''}`}
                            />
                        </button>
                    </div>
                </div>

                {/* Active FX reference strip */}
                {usdToSelected !== null && (
                    <div className="px-3.5 py-1.5 bg-[#080B12] border-b border-slate-800/80 flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                        <span>Tasso BCE / Frankfurter</span>
                        <span className="text-slate-100 font-bold">
                            1 USD = {usdToSelected.toFixed(usdToSelected > 20 ? 2 : 4)}{' '}
                            {currency.code}
                        </span>
                    </div>
                )}

                {/* Quick-Pick Primary Currencies */}
                <div className="p-2.5 border-b border-slate-800 bg-[#0B0F17] shrink-0">
                    <div className="grid grid-cols-4 gap-1.5">
                        {PRIMARY_CURRENCIES.map((c) => {
                            const active = c.code === currency.code;
                            return (
                                <button
                                    key={c.code}
                                    type="button"
                                    onClick={() => {
                                        setCurrencyCode(c.code);
                                        setIsOpen(false);
                                    }}
                                    className={`px-2 py-1.5 rounded-lg text-[10px] font-mono font-bold border transition cursor-pointer flex items-center justify-center gap-1 ${
                                        active
                                            ? 'bg-[#F59E0B]/20 border-[#F59E0B]/70 text-[#FACC15]'
                                            : 'bg-[#111827] border-slate-700/60 text-slate-200 hover:bg-slate-800 hover:text-white'
                                    }`}
                                >
                                    <span>{c.flag}</span>
                                    <span>{c.code}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Search ISO 4217 */}
                <div className="p-2.5 border-b border-slate-800 bg-[#0B0F17] shrink-0">
                    <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Cerca valuta (es. PLN, SEK, BRL, AED)..."
                            className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#070A10] border border-slate-700/70 focus:border-[#F59E0B]/70 text-[11px] font-mono text-white placeholder-slate-400 outline-none"
                        />
                    </div>
                </div>

                {/* Scrollable ISO 4217 List */}
                <div className="flex-1 min-h-[120px] max-h-44 overflow-y-auto divide-y divide-slate-800/80 bg-[#0B0F17]">
                    {filteredList.map((c) => {
                        const active = c.code === currency.code;
                        const rateFromUsd = c.code === 'USD' ? 1 : rates[c.code];
                        return (
                            <button
                                key={c.code}
                                type="button"
                                onClick={() => {
                                    setCurrencyCode(c.code);
                                    setIsOpen(false);
                                }}
                                className={`w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                                    active
                                        ? 'bg-[#F59E0B]/15'
                                        : 'bg-[#0B0F17] hover:bg-[#131B2E]'
                                }`}
                            >
                                <div className="flex items-center gap-2 min-w-0">
                                    <span className="text-sm shrink-0">{c.flag}</span>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-xs font-mono font-black text-white">
                                                {c.code}
                                            </span>
                                            <span className="text-[10px] font-mono text-[#FACC15]">
                                                {c.symbol}
                                            </span>
                                        </div>
                                        <div className="text-[10px] text-slate-400 truncate">
                                            {c.name}
                                        </div>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0 font-mono text-[10px] tabular-nums">
                                    {rateFromUsd && (
                                        <span className="text-slate-300">
                                            {rateFromUsd.toFixed(rateFromUsd > 20 ? 1 : 3)}
                                        </span>
                                    )}
                                    {active && <Check className="w-3.5 h-3.5 text-[#FACC15]" />}
                                </div>
                            </button>
                        );
                    })}
                </div>

                {/* Custom ISO 4217 Input */}
                <form
                    onSubmit={handleAddCustom}
                    className="p-2.5 border-t border-slate-800 bg-[#080B12] space-y-1.5 shrink-0"
                >
                    <label className="text-[9px] font-mono font-bold uppercase tracking-wider text-slate-400 block">
                        Altra valuta ISO 4217 personalizzata
                    </label>
                    <div className="flex items-center gap-1.5">
                        <input
                            type="text"
                            maxLength={3}
                            value={customIso}
                            onChange={(e) => {
                                setCustomIso(e.target.value.toUpperCase());
                                setCustomError(null);
                            }}
                            placeholder="Es. SEK, PLN, ARS"
                            className="flex-1 h-8 px-2.5 rounded-lg bg-[#111827] border border-slate-700/70 focus:border-[#F59E0B]/70 text-[11px] font-mono font-bold text-white uppercase placeholder-slate-500 outline-none"
                        />
                        <button
                            type="submit"
                            className="h-8 px-2.5 rounded-lg bg-[#F59E0B] hover:bg-[#D97706] text-[#0B101B] font-mono font-black text-[10px] uppercase inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                            <Plus className="w-3 h-3" />
                            <span>Usa</span>
                        </button>
                    </div>
                    {customError && (
                        <p className="text-[10px] font-mono text-rose-400">{customError}</p>
                    )}
                </form>
            </div>
        ) : null;

    return (
        <div className={`relative ${fullWidth ? 'w-full' : 'shrink-0'}`}>
            <button
                ref={triggerRef}
                type="button"
                onClick={() => setIsOpen((v) => !v)}
                className={`${
                    fullWidth ? 'w-full justify-between' : ''
                } ${
                    compact ? 'h-8 px-2 text-[10px]' : 'h-9 px-2.5 text-[11px]'
                } rounded-xl bg-[#0D1320]/95 hover:bg-white/[0.1] border border-slate-400/20 hover:border-[#F59E0B]/60 text-white font-mono font-bold inline-flex items-center gap-1.5 transition cursor-pointer`}
                title="Valuta preferita globale (conversione tassi live Frankfurter)"
                aria-label="Seleziona valuta preferita"
            >
                <span className="inline-flex items-center gap-1.5">
                    <span className="text-xs leading-none">{currency.flag}</span>
                    <span className="text-[#FACC15] font-black">{currency.code}</span>
                    {!compact && (
                        <span className="text-slate-400 text-[10px] hidden xl:inline">
                            ({currency.symbol})
                        </span>
                    )}
                </span>
                <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-300 transition-transform ${
                        isOpen ? 'rotate-180 text-[#FACC15]' : ''
                    }`}
                />
            </button>

            {dropdownPanel &&
                (typeof document !== 'undefined'
                    ? createPortal(dropdownPanel, document.body)
                    : dropdownPanel)}
        </div>
    );
};

export default CurrencySelector;
