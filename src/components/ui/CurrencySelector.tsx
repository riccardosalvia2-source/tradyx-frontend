// ============================================================================
// TRADYX OBSIDIAN GLASS GLOBAL CURRENCY SELECTOR DROPDOWN
// (src/components/ui/CurrencySelector.tsx)
// Compact dropdown for DesktopTopHeader, Mobile Header & Profile/Wallet Settings:
// - Quick-pick major currencies: EUR, USD, GBP, CHF, JPY, CAD, AUD
// - Searchable full ISO 4217 list + custom 3-letter ISO 4217 input
// - Live Frankfurter FX rate indicator (LIVE / CACHE / OFFLINE)
// ============================================================================

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Check, Search, Plus, RefreshCw, Globe } from 'lucide-react';
import { PRIMARY_CURRENCIES, useCurrency } from '../../context/CurrencyContext';

interface CurrencySelectorProps {
    compact?: boolean;
    align?: 'left' | 'right';
    fullWidth?: boolean;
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
    const wrapperRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const onClickOutside = (e: MouseEvent) => {
            if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsOpen(false);
        };
        document.addEventListener('mousedown', onClickOutside);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onClickOutside);
            document.removeEventListener('keydown', onKey);
        };
    }, []);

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

    return (
        <div ref={wrapperRef} className={`relative ${fullWidth ? 'w-full' : 'shrink-0'}`}>
            <button
                type="button"
                onClick={() => setIsOpen((v) => !v)}
                className={`${
                    fullWidth ? 'w-full justify-between' : ''
                } ${
                    compact ? 'h-8 px-2 text-[10px]' : 'h-9 px-2.5 text-[11px]'
                } rounded-xl bg-[#161F30]/90 hover:bg-white/[0.1] border border-white/15 hover:border-[#F59E0B]/60 text-white font-mono font-bold inline-flex items-center gap-1.5 transition cursor-pointer`}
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

            {isOpen && (
                <div
                    className={`absolute ${
                        align === 'left' ? 'left-0' : 'right-0'
                    } mt-2 w-72 sm:w-80 rounded-2xl bg-[#0F172A]/98 backdrop-blur-2xl border border-white/15 shadow-[0_20px_56px_rgba(0,0,0,0.75)] z-[140] overflow-hidden text-white`}
                >
                    {/* Header + Live Rate Status */}
                    <div className="px-3 py-2.5 border-b border-white/[0.08] bg-[#131B2E]/90 flex items-center justify-between gap-2">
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
                        <div className="px-3 py-1.5 bg-[#0B101B]/80 border-b border-white/[0.06] flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                            <span>Tasso BCE / Frankfurter</span>
                            <span className="text-slate-200 font-bold">
                                1 USD = {usdToSelected.toFixed(usdToSelected > 20 ? 2 : 4)} {currency.code}
                            </span>
                        </div>
                    )}

                    {/* Quick-Pick Primary Currencies */}
                    <div className="p-2.5 border-b border-white/[0.08]">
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
                                                : 'bg-white/[0.03] border-white/[0.08] text-slate-300 hover:bg-white/[0.08] hover:text-white'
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
                    <div className="p-2.5 border-b border-white/[0.08]">
                        <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Cerca valuta (es. PLN, SEK, BRL, AED)..."
                                className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#0B101B] border border-white/[0.12] focus:border-[#F59E0B]/65 text-[11px] font-mono text-white placeholder-slate-400 outline-none"
                            />
                        </div>
                    </div>

                    {/* Scrollable ISO 4217 List */}
                    <div className="max-h-44 overflow-y-auto divide-y divide-white/[0.05]">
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
                                    className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                                        active ? 'bg-[#F59E0B]/12' : 'hover:bg-white/[0.05]'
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
                                            <span className="text-slate-400">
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
                        className="p-2.5 border-t border-white/[0.08] bg-[#0B101B]/85 space-y-1.5"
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
                                className="flex-1 h-8 px-2.5 rounded-lg bg-[#131B2E] border border-white/[0.12] focus:border-[#F59E0B]/65 text-[11px] font-mono font-bold text-white uppercase placeholder-slate-500 outline-none"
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
            )}
        </div>
    );
};

export default CurrencySelector;
