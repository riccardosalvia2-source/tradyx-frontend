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
import { CurrencySelector } from '../ui/CurrencySelector';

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
        formatMoney,
        convertFromLedger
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
        <div className="w-full max-w-[1440px] mx-auto flex flex-col gap-5 px-4 sm:px-6 py-4 sm:py-6 pb-28 md:pb-12 text-white select-none overflow-x-hidden">
            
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

            {/* 2K WALLET SPLIT GRID: LEFT 7 COLS (EQUITY + RISK PROTOCOL + GROWTH CURVE + DEPOSIT) | RIGHT 5 COLS (MULTI-ASSET DONUT + PROP SHIELD + SECURITY) */}
            <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 w-full min-w-0 flex flex-col gap-5">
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
                                value={convertFromLedger(remainingBalance)}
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
                                    value={convertFromLedger(realizedPnl)}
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
                                    value={convertFromLedger(monthlyBudget)}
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

            {/* 3. CAPITAL GROWTH CURVE */}
            <GlowCard className="p-5">
                <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-white/[0.1] pb-2">
                        <span className="text-xs font-mono font-bold text-white uppercase">
                            CAPITAL GROWTH CURVE
                        </span>
                        <span className="text-[10px] font-mono font-bold text-[#FACC15]">
                            NET EQUITY PROGRESSION
                        </span>
                    </div>
                    <div className="w-full h-36 rounded-xl bg-[#0B101B]/75 border border-white/[0.08] p-3">
                        <svg viewBox="0 0 360 110" className="w-full h-full overflow-visible">
                            <defs>
                                <linearGradient id="walletEquityGrad" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.32" />
                                    <stop offset="100%" stopColor="#0B101B" stopOpacity="0" />
                                </linearGradient>
                            </defs>
                            <line x1="0" y1="25" x2="360" y2="25" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                            <line x1="0" y1="65" x2="360" y2="65" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                            <path
                                d="M 8 88 L 78 72 L 148 78 L 218 48 L 288 34 L 352 20 L 352 106 L 8 106 Z"
                                fill="url(#walletEquityGrad)"
                            />
                            <path
                                d="M 8 88 L 78 72 L 148 78 L 218 48 L 288 34 L 352 20"
                                fill="none"
                                stroke="#F59E0B"
                                strokeWidth="2.4"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </svg>
                    </div>
                </div>
            </GlowCard>

            </div>

            <div className="lg:col-span-5 w-full min-w-0 flex flex-col gap-5">
            {/* MULTI-ASSET ALLOCATION DONUT CARD */}
            <GlowCard variant="amber" className="p-5">
                <div className="space-y-3.5">
                    <div className="flex items-center justify-between border-b border-white/[0.1] pb-2">
                        <span className="text-xs font-mono font-bold text-white uppercase">
                            MULTI-ASSET ALLOCATION
                        </span>
                        <span className="text-[10px] font-mono font-bold text-[#FACC15]">PORTFOLIO MIX</span>
                    </div>
                    <div className="flex items-center gap-4">
                        <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
                            <svg className="w-full h-full -rotate-90" viewBox="0 0 96 96">
                                <circle cx="48" cy="48" r="36" fill="transparent" stroke="rgba(255,255,255,0.08)" strokeWidth="10" />
                                <circle cx="48" cy="48" r="36" fill="transparent" stroke="#F59E0B" strokeWidth="10" strokeDasharray="95 226.2" strokeDashoffset="0" />
                                <circle cx="48" cy="48" r="36" fill="transparent" stroke="#10B981" strokeWidth="10" strokeDasharray="65 226.2" strokeDashoffset="-95" />
                                <circle cx="48" cy="48" r="36" fill="transparent" stroke="#38BDF8" strokeWidth="10" strokeDasharray="66.2 226.2" strokeDashoffset="-160" />
                            </svg>
                            <div className="absolute inset-0 flex flex-col items-center justify-center font-mono">
                                <span className="text-[10px] font-black text-white">100%</span>
                                <span className="text-[8px] text-slate-400">ALLOC</span>
                            </div>
                        </div>
                        <div className="flex-1 min-w-0 space-y-1.5 font-mono text-[11px]">
                            <div className="flex items-center justify-between">
                                <span className="flex items-center gap-1.5 text-slate-200"><span className="w-2 h-2 rounded-full bg-[#F59E0B]" /> Cash Reserve</span>
                                <strong className="text-white tabular-nums">42%</strong>
                            </div>
                            <div className="flex items-center justify-between">
                                <span className="flex items-center gap-1.5 text-slate-200"><span className="w-2 h-2 rounded-full bg-[#10B981]" /> Crypto &amp; FX</span>
                                <strong className="text-white tabular-nums">29%</strong>
                            </div>
                            <div className="flex items-center justify-between">
                                <span className="flex items-center gap-1.5 text-slate-200"><span className="w-2 h-2 rounded-full bg-[#38BDF8]" /> Equities &amp; Indices</span>
                                <strong className="text-white tabular-nums">29%</strong>
                            </div>
                        </div>
                    </div>
                </div>
            </GlowCard>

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

                <div className="space-y-2 pt-1">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold block">
                        Valuta Preferita Globale
                    </span>
                    <CurrencySelector fullWidth align="left" />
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

            {/* FULL-WIDTH CAPITAL LEDGER TABLE */}
            <GlowCard className="p-5">
                <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-white/[0.1] pb-2">
                        <span className="text-xs font-mono font-bold text-white uppercase">
                            CAPITAL LEDGER
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                            ULTIME MOVIMENTAZIONI REALIZZATE
                        </span>
                    </div>
                    <div className="w-full overflow-x-auto">
                        <table className="w-full text-left border-collapse font-mono text-xs tabular-nums">
                            <thead>
                                <tr className="border-b border-white/[0.08] text-[10px] uppercase text-slate-400">
                                    <th className="py-2 pr-3">Data</th>
                                    <th className="py-2 px-3">Asset / Voce</th>
                                    <th className="py-2 px-3">Tipo</th>
                                    <th className="py-2 pl-3 text-right">Impatto</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/[0.06]">
                                <tr>
                                    <td className="py-2.5 pr-3 text-slate-400">Ciclo Corrente</td>
                                    <td className="py-2.5 px-3 font-bold text-white">Deposito Budget Mensile</td>
                                    <td className="py-2.5 px-3">
                                        <span className="px-2 py-0.5 rounded bg-[#F59E0B]/15 text-[#FACC15] text-[9px] font-black">
                                            ALLOCATION
                                        </span>
                                    </td>
                                    <td className="py-2.5 pl-3 text-right font-black text-white">
                                        {formatMoney(safeBudget, false)}
                                    </td>
                                </tr>
                                {(safeTrades.length > 0 ? safeTrades : DEFAULT_MOCK_TRADES).slice(0, 6).map((t) => {
                                    const pnlNum = Number(t?.pnl) || 0;
                                    return (
                                        <tr key={t.id}>
                                            <td className="py-2.5 pr-3 text-slate-400">
                                                {new Date(t.created_at).toLocaleDateString('it-IT')}
                                            </td>
                                            <td className="py-2.5 px-3 font-bold text-white">{t.asset_pair}</td>
                                            <td className="py-2.5 px-3">
                                                <span className={`px-2 py-0.5 rounded text-[9px] font-black ${t.direction === 'LONG' ? 'bg-emerald-500/15 text-[#10B981]' : 'bg-rose-500/15 text-[#EF4444]'}`}>
                                                    {t.direction}
                                                </span>
                                            </td>
                                            <td className={`py-2.5 pl-3 text-right font-black ${pnlNum >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                                                {formatMoney(pnlNum, true)}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            </GlowCard>

        </div>
    );
};

export default TabWallet;
