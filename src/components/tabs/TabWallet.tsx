// ============================================================================
// TRADYX MOBILE TAB 5: WALLET (Wallet Hub - Capital Allocation Protocol)
// Ultra-Modern Dark Fintech / Institutional Terminal Style
// ============================================================================

import React, { useState } from 'react';
import { UserAccount } from '../../types/auth';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { 
    Wallet, 
    Lock, 
    ShieldCheck, 
    ArrowUpRight, 
    Coins, 
    Sliders, 
    CheckCircle2, 
    LogOut,
    Sparkles,
    Database,
    KeyRound,
    User,
    Cloud,
    HardDrive
} from 'lucide-react';
import { PropFirmShieldWidget } from '../PropFirmShieldWidget';
import { isSupabaseConfigured } from '../../services/authService';
import { GlowCard } from '../ui/GlowCard';
import { AnimatedNumber } from '../ui/AnimatedNumber';

interface TabWalletProps {
    authUser: UserAccount | null;
    onLogout: () => void;
}

export const TabWallet: React.FC<TabWalletProps> = ({ authUser, onLogout }) => {
    const { trades } = useTradeStore();
    const { 
        baseCurrency, 
        monthlyBudget, 
        setMonthlyBudget, 
        formatMoney 
    } = useSettingsStore();

    const [monthlyBudgetInput, setMonthlyBudgetInput] = useState<string>(monthlyBudget.toString());
    const [utilizedCapital, setUtilizedCapital] = useState<number>(0);
    const [saveToast, setSaveToast] = useState<boolean>(false);

    const safeTrades = Array.isArray(trades) ? trades : [];
    const realizedPnl = safeTrades
        .filter((t) => t.status !== 'OPEN')
        .reduce((acc, t) => acc + (Number(t?.pnl) || 0), 0);

    const safeBudget = monthlyBudget > 0 ? monthlyBudget : 10000;
    const remainingBalance = Number((safeBudget + realizedPnl - utilizedCapital).toFixed(2));
    const saturationRate = ((utilizedCapital / safeBudget) * 100).toFixed(1);

    const handleSetBudget = (e: React.FormEvent) => {
        e.preventDefault();
        const parsed = parseFloat(monthlyBudgetInput) || 10000;
        setMonthlyBudget(parsed);
        setSaveToast(true);
        setTimeout(() => setSaveToast(false), 2500);
    };

    return (
        <div className="w-full max-w-[1440px] mx-auto flex flex-col gap-5 px-4 sm:px-6 py-4 sm:py-6 pb-28 md:pb-10 text-white select-none overflow-x-hidden">
            
            {/* Top Compact Section Header */}
            <header className="w-full flex items-center justify-between py-2.5 px-3 rounded-2xl glass-header">
                <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl glass-subcard flex items-center justify-center shadow-md shrink-0">
                        <span className="font-sans font-black text-base text-[#10B981]">T</span>
                    </div>
                    <div className="flex flex-col">
                        <span className="text-[10px] font-mono text-slate-400 tracking-wider uppercase font-semibold">
                            CAPITAL PROTOCOL
                        </span>
                        <h1 className="text-sm font-extrabold text-white tracking-tight font-mono">
                            WALLET HUB
                        </h1>
                    </div>
                </div>

                <span className="px-2.5 py-1 rounded-full glass-subcard text-[10px] font-mono text-[#10B981] font-bold">
                    VAULT SECURED
                </span>
            </header>

            {/* Notification Toast */}
            {saveToast && (
                <div className="w-full p-3 rounded-xl bg-[#10B981]/15 border border-[#10B981]/40 flex items-center gap-2 text-xs font-mono font-bold text-[#10B981] animate-in fade-in slide-in-from-top-2">
                    <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                    <span>BUDGET MENSILE AGGIORNATO CON SUCCESSO</span>
                </div>
            )}

            {/* 2-Column Balanced Wallet Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 flex flex-col gap-5">
            {/* 1. BOX "DEPOSITO FONDO MENSILE" */}
            <GlowCard className="p-4 sm:p-5">
                <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                        <span className="text-xs font-mono font-bold text-white uppercase flex items-center gap-2">
                            <Coins className="w-4 h-4 text-[#10B981]" />
                            DEPOSITO FONDO MENSILE ({baseCurrency.symbol})
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                            ALLOCATION ALLOTMENT
                        </span>
                    </div>

                    <form onSubmit={handleSetBudget} className="space-y-3 font-mono">
                        <div className="space-y-1">
                            <label className="text-[10px] text-slate-400 uppercase font-semibold block">
                                Importo Budget Mensile ({baseCurrency.code} {baseCurrency.symbol})
                            </label>
                            <input
                                type="number"
                                step="100"
                                value={monthlyBudgetInput}
                                onChange={(e) => setMonthlyBudgetInput(e.target.value)}
                                placeholder="10000"
                                className="w-full h-12 px-3.5 rounded-xl glass-subcard text-white text-sm font-bold font-mono focus:border-[#10B981] focus:outline-none transition-colors"
                                required
                            />
                        </div>

                        <button
                            type="submit"
                            className="w-full min-h-[46px] h-12 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-sans font-black text-xs uppercase tracking-wider transition-all duration-200 active:scale-[0.98] shadow-lg shadow-[#10B981]/20 flex items-center justify-center gap-2 cursor-pointer"
                        >
                            <Sliders className="w-4 h-4 text-white" />
                            <span>IMPOSTA BUDGET ({baseCurrency.code})</span>
                        </button>
                    </form>
                </div>
            </GlowCard>

            {/* 2. CARD "SALDO RIMANENTE" */}
            <GlowCard variant="emerald" className="p-4 sm:p-5">
                <div className="space-y-3">
                    <div className="space-y-0.5">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold block">
                            SALDO RIMANENTE
                        </span>
                        <div className="text-3xl sm:text-4xl font-sans font-black tracking-tight break-words tabular-nums">
                            <AnimatedNumber
                                value={remainingBalance}
                                format="currency"
                                currencySymbol={baseCurrency.symbol}
                                showSign
                                colorBySign
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/[0.08] font-mono">
                        <div className="p-2.5 rounded-xl glass-subcard">
                            <span className="text-[10px] text-slate-400 uppercase block">PnL Realizzato:</span>
                            <span className="text-sm font-black">
                                <AnimatedNumber
                                    value={realizedPnl}
                                    format="currency"
                                    currencySymbol={baseCurrency.symbol}
                                    showSign
                                    colorBySign
                                />
                            </span>
                        </div>

                        <div className="p-2.5 rounded-xl glass-subcard">
                            <span className="text-[10px] text-slate-400 uppercase block">Monthly Limit:</span>
                            <span className="text-sm font-black text-[#10B981]">
                                <AnimatedNumber
                                    value={monthlyBudget}
                                    format="currency"
                                    currencySymbol={baseCurrency.symbol}
                                />
                            </span>
                        </div>
                    </div>

                    {/* 3. BARRA "PROTOCOL SATURATION" */}
                    <div className="space-y-1.5 pt-1 font-mono">
                        <div className="flex justify-between text-[10px] text-slate-400">
                            <span>PROTOCOL SATURATION</span>
                            <span className="font-bold text-[#10B981]">
                                <AnimatedNumber value={Number(saturationRate) || 0} format="percent" decimals={1} />
                            </span>
                        </div>
                        <div className="w-full h-2.5 rounded-full bg-[#08090C] overflow-hidden border border-white/5">
                            <div 
                                className="h-full bg-gradient-to-r from-[#10B981] to-[#2563EB] rounded-full transition-all duration-500"
                                style={{ width: `${Math.max(2, Number(saturationRate))}%` }}
                            />
                        </div>
                    </div>
                </div>
            </GlowCard>

            </div>

            <div className="lg:col-span-5 flex flex-col gap-5">
            {/* PROP FIRM SHIELD PRESET WIDGET (4% ALERT / 5% DRAWDOWN GUARD) */}
            <PropFirmShieldWidget />

            {/* 4. BOX "ACTIVE MONTH ALLOCATIONS" */}
            <GlowCard className="p-4">
                <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                        <span className="text-xs font-mono font-bold text-white uppercase flex items-center gap-2">
                            <Database className="w-4 h-4 text-[#2563EB]" />
                            ACTIVE MONTH ALLOCATIONS
                        </span>
                        <span className="text-[10px] font-mono text-[#10B981]">
                            LIVE MONITOR
                        </span>
                    </div>

                    <div className="p-4 rounded-xl glass-subcard text-center font-mono space-y-1">
                        <span className="text-xs font-bold text-slate-300 block">
                            Zero protocol allocations
                        </span>
                        <span className="text-[10px] text-slate-500 block">
                            No capital overdraft or margin saturation detected for this cycle.
                        </span>
                    </div>
                </div>
            </GlowCard>

            {/* 5. BADGE INFORMATIVO "ENCRYPTED LIQUIDITY" */}
            <GlowCard variant="blue" className="p-4">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#2563EB]/20 border border-[#2563EB]/40 flex items-center justify-center shrink-0">
                        <Lock className="w-5 h-5 text-[#2563EB]" />
                    </div>
                    <div className="font-mono space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-extrabold text-white uppercase tracking-wider">
                                ENCRYPTED LIQUIDITY
                            </span>
                            <span className="px-1.5 py-0.2 rounded text-[8px] font-black bg-[#10B981]/20 text-[#10B981] border border-[#10B981]/40">
                                AES-256
                            </span>
                        </div>
                        <p className="text-[10px] text-slate-400 leading-tight">
                            Institutional multi-signature vault with cold storage capital governance.
                        </p>
                    </div>
                </div>
            </GlowCard>

            {/* 6. CARD ACCOUNT & SICUREZZA (DARK FINTECH GLASSMORPHISM + LOGOUT) */}
            <GlowCard className="p-4 sm:p-5">
                <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
                    <span className="text-xs font-mono font-bold text-white uppercase flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#10B981]" />
                        <span>ACCOUNT & SICUREZZA</span>
                    </span>
                    <span className="text-[9px] font-mono font-bold text-slate-400 uppercase">
                        GDPR 30G
                    </span>
                </div>

                <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#10B981]/15 border border-[#10B981]/35 flex items-center justify-center shrink-0">
                            <User className="w-5 h-5 text-[#10B981]" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-extrabold text-white truncate">
                                {authUser?.full_name || authUser?.email?.split('@')[0] || 'Trader Tradyx'}
                            </p>
                            <p className="text-[11px] font-mono text-slate-400 truncate">
                                {authUser?.email || 'sessione.locale@tradyx.ai'}
                            </p>
                        </div>
                    </div>

                    {isSupabaseConfigured() ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#10B981]/15 border border-[#10B981]/40 text-[10px] font-mono font-black text-[#10B981]">
                            <Cloud className="w-3 h-3" />
                            <span>Account Cloud Supabase</span>
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-[10px] font-mono font-black text-cyan-300">
                            <HardDrive className="w-3 h-3" />
                            <span>Account Locale</span>
                        </span>
                    )}
                </div>

                <button
                    type="button"
                    onClick={onLogout}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-sans font-extrabold text-xs uppercase tracking-wider transition flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] shadow-lg shadow-[#DC2626]/25"
                >
                    <LogOut className="w-4 h-4" />
                    <span>Esci dall&apos;account (Logout)</span>
                </button>
                </div>
            </GlowCard>
            </div>
            </div>

        </div>
    );
};

export default TabWallet;
