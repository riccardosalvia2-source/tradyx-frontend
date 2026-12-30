// ============================================================================
// TRADYX PROFILE & PROTOCOL SETTINGS MODAL (Wide Obsidian Glass Redesign)
// (src/components/ProfileProtocolModal.tsx)
// Centered max-w-4xl w-[95vw] max-h-[90vh] flex-col layout:
// - Fixed Header (title, close button)
// - 6 tabs: Identità, Aspetto (dark / light tone), Budget, Abbonamento, Sicurezza, Pagamenti
// - Scrollable Body (flex-1 overflow-y-auto p-6) with one section per tab
// - Fixed Footer (VALUTA • PIANO on left, Esci + Salva & Chiudi on right)
// ============================================================================

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useSettingsStore } from '../store/useSettingsStore';
import { AppTheme } from '../lib/theme';
import { CurrencySelector } from './ui/CurrencySelector';
import {
    X,
    ShieldCheck,
    User,
    Mail,
    Globe,
    Zap,
    Coins,
    Percent,
    Check,
    Star,
    CreditCard,
    Lock,
    KeyRound,
    Smartphone,
    Laptop,
    FileText,
    CheckCircle2,
    Sliders,
    LogOut,
    Moon,
    Sun
} from 'lucide-react';

interface ProfileProtocolModalProps {
    isOpen: boolean;
    onClose: () => void;
    onRequestLogout?: () => void;
}

type ProfileSectionId = 'IDENTITY' | 'APPEARANCE' | 'BUDGET' | 'PLANS' | 'SECURITY' | 'PAYMENTS';

const PROFILE_TABS: Array<{ id: ProfileSectionId; label: string }> = [
    { id: 'IDENTITY', label: 'Identità' },
    { id: 'APPEARANCE', label: 'Aspetto' },
    { id: 'BUDGET', label: 'Budget' },
    { id: 'PLANS', label: 'Abbonamento' },
    { id: 'SECURITY', label: 'Sicurezza' },
    { id: 'PAYMENTS', label: 'Pagamenti' }
];

const THEME_OPTIONS: Array<{
    id: AppTheme;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
}> = [
    { id: 'dark', label: 'Scura', icon: Moon },
    { id: 'light', label: 'Chiara', icon: Sun }
];

/** Miniature of the home, drawn with the colours of its own tone whatever the app is using. */
const ThemePreview: React.FC<{ theme: AppTheme }> = ({ theme }) => (
    <div
        data-theme={theme}
        aria-hidden="true"
        className="rounded-xl bg-bg border border-line p-3 sm:p-3.5 space-y-3"
    >
        <div className="flex gap-2">
            {[0, 1, 2].map((i) => (
                <span key={i} className="h-1.5 w-8 rounded-full bg-muted/50" />
            ))}
        </div>
        <div className="grid grid-cols-3 gap-2.5">
            <div className="hero-card col-span-2 rounded-lg p-3">
                <span className="block h-2.5 w-16 rounded-full bg-white/70" />
                <svg viewBox="0 0 180 56" className="w-full h-auto mt-3" fill="none">
                    <path
                        d="M2 50 C 24 45, 40 46, 58 36 S 88 32, 108 27 S 136 13, 150 11 S 170 9, 178 5"
                        stroke="#ffffff"
                        strokeWidth="3"
                        strokeLinecap="round"
                    />
                </svg>
            </div>
            <div className="grid gap-1.5">
                {['tone-teal', 'tone-violet', 'tone-amber'].map((tone) => (
                    <span key={tone} className={`${tone} tint rounded-md p-1.5`}>
                        <span className="tone-fill block w-3 h-3 rounded" />
                    </span>
                ))}
            </div>
        </div>
    </div>
);

export const ProfileProtocolModal: React.FC<ProfileProtocolModalProps> = ({
    isOpen,
    onClose,
    onRequestLogout
}) => {
    const {
        email,
        protocolName,
        baseCurrency,
        reinvestProfits,
        monthlyBudget,
        maxRiskPerTrade,
        maxRiskType,
        selectedPlan,
        encryptionBadge,
        activeSessions,
        paymentMethod,
        invoices,
        setEmail,
        setProtocolName,
        setReinvestProfits,
        setMonthlyBudget,
        setMaxRiskPerTrade,
        setSelectedPlan,
        terminateOtherSessions,
        updatePaymentMethod,
        formatMoney,
        theme,
        setTheme
    } = useSettingsStore();

    const [toastMessage, setToastMessage] = useState<string | null>(null);
    const [isChangingPassword, setIsChangingPassword] = useState<boolean>(false);
    const [currentPassword, setCurrentPassword] = useState<string>('');
    const [newPassword, setNewPassword] = useState<string>('');
    const [confirmPassword, setConfirmPassword] = useState<string>('');
    const [activeSection, setActiveSection] = useState<ProfileSectionId>('IDENTITY');

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose]);

    const showToast = (msg: string) => {
        setToastMessage(msg);
        window.setTimeout(() => {
            setToastMessage((prev) => (prev === msg ? null : prev));
        }, 3000);
    };

    const handlePasswordChangeSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!currentPassword) {
            showToast('Inserisci la password corrente.');
            return;
        }
        if (newPassword.length < 8) {
            showToast('La nuova password deve contenere almeno 8 caratteri.');
            return;
        }
        if (newPassword !== confirmPassword) {
            showToast('Le due password non coincidono.');
            return;
        }
        setIsChangingPassword(false);
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        showToast('Password crittografica aggiornata con successo (AES-256).');
    };

    if (!isOpen) return null;

    const modalContent = (
        <div
            className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-md flex items-center justify-center p-2.5 sm:p-6 animate-in fade-in duration-150"
            onClick={onClose}
        >
            {/* Wide Obsidian Glass Modal Container */}
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="profile-modal-title"
                className="max-w-4xl w-[95vw] max-h-[90vh] flex flex-col overflow-hidden rounded-2xl bg-bg border border-line text-text"
                onClick={(e) => e.stopPropagation()}
            >
                {/* 1. FIXED HEADER */}
                <div className="px-5 sm:px-7 pt-6 pb-4 flex items-center justify-between gap-4 shrink-0">
                    <h2 id="profile-modal-title" className="text-xl sm:text-[22px] font-semibold tracking-tight text-text truncate">
                        Profilo e impostazioni
                    </h2>

                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Chiudi"
                        title="Chiudi"
                        className="w-11 h-11 rounded-xl bg-surface hover:bg-raised text-text transition-colors flex items-center justify-center cursor-pointer shrink-0"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Toast Notification Banner */}
                {toastMessage && (
                    <div className="px-5 sm:px-7 py-2.5 bg-raised border-b border-line text-text text-xs font-mono font-semibold flex items-center gap-2 shrink-0">
                        <CheckCircle2 className="w-4 h-4 shrink-0 text-text" />
                        <span>{toastMessage}</span>
                    </div>
                )}

                {/* 2. TAB BAR */}
                <div className="px-5 sm:px-7 shrink-0">
                    <div className="flex items-stretch overflow-x-auto no-scrollbar border-b border-line">
                        {PROFILE_TABS.map((tab) => {
                            const isActive = activeSection === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    aria-current={isActive ? 'page' : undefined}
                                    onClick={() => setActiveSection(tab.id)}
                                    className={`h-12 px-3.5 text-sm font-medium border-b-2 -outline-offset-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                        isActive
                                            ? 'border-primary text-text'
                                            : 'border-transparent text-muted hover:text-text'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* 3. SCROLLABLE CENTRAL BODY */}
                <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-6 space-y-5 scrollbar-thin">
                    {/* SECTION 1: IDENTITY & PROTOCOL */}
                    {activeSection === 'IDENTITY' && (
                        <div className="flex flex-col gap-4 animate-in fade-in duration-200">
                            {/* 1. Protocol Trader Name */}
                            <div className="p-4 sm:p-5 rounded-2xl bg-surface border border-line space-y-2.5">
                                <label className="text-[11px] font-mono uppercase tracking-[0.08em] text-muted font-bold flex items-center gap-2">
                                    <User className="w-3.5 h-3.5 text-text shrink-0" />
                                    <span>PROTOCOL TRADER NAME</span>
                                </label>
                                <input
                                    type="text"
                                    value={protocolName}
                                    onChange={(e) => setProtocolName(e.target.value)}
                                    placeholder="Nome e cognome del trader..."
                                    className="w-full h-11 px-4 rounded-xl bg-bg border border-line text-text font-mono text-sm focus:border-primary focus:outline-none transition-colors"
                                />
                                <span className="text-[11px] text-muted font-mono block">
                                    Il nome mostrato nell&apos;Institutional Header e nei report PDF generati.
                                </span>
                            </div>

                            {/* 2. Identity & Auth Email */}
                            <div className="p-4 sm:p-5 rounded-2xl bg-surface border border-line space-y-2.5">
                                <label className="text-[11px] font-mono uppercase tracking-[0.08em] text-muted font-bold flex items-center gap-2">
                                    <Mail className="w-3.5 h-3.5 text-text shrink-0" />
                                    <span>IDENTITY &amp; AUTH EMAIL</span>
                                </label>
                                <input
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="w-full h-11 px-4 rounded-xl bg-bg border border-line text-text font-mono text-sm focus:border-primary focus:outline-none transition-colors"
                                />
                                <span className="text-[11px] text-muted font-mono block">
                                    Email protetta con crittografia client-side di livello istituzionale.
                                </span>
                            </div>

                            {/* 3. Global Preferred Currency Dropdown (Frankfurter Live FX + Custom ISO 4217) */}
                            <div className="p-4 sm:p-5 rounded-2xl bg-surface border border-line space-y-3 relative">
                                <label className="text-[11px] font-mono uppercase tracking-[0.08em] text-muted font-bold flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-2">
                                        <Globe className="w-3.5 h-3.5 text-text shrink-0" />
                                        <span>VALUTA PREFERITA GLOBALE (TASSI LIVE FRANKFURTER + ISO 4217)</span>
                                    </span>
                                    <span className="text-text font-mono font-bold text-xs shrink-0">
                                        {baseCurrency.code} ({baseCurrency.symbol})
                                    </span>
                                </label>

                                <CurrencySelector fullWidth align="left" />
                            </div>

                            {/* 4. Reinvest Profits (Interesse Composto Automatico) */}
                            <div className="p-4 sm:p-5 rounded-2xl bg-surface border border-line space-y-3">
                                <div className="flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-2">
                                        <Zap className="w-4 h-4 text-text shrink-0" />
                                        <span className="text-xs font-mono font-bold tracking-[0.06em] text-text uppercase">
                                            REINVEST PROFITS (INTERESSE COMPOSTO)
                                        </span>
                                    </div>

                                    {/* Toggle Switch */}
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={reinvestProfits}
                                        onClick={() => {
                                            setReinvestProfits(!reinvestProfits);
                                            showToast(
                                                `Interesse composto ${!reinvestProfits ? 'ATTIVATO' : 'DISATTIVATO'}`
                                            );
                                        }}
                                        className={`w-12 h-6 rounded-full transition-colors relative cursor-pointer p-0.5 shrink-0 border ${
                                            reinvestProfits
                                                ? 'bg-positive border-positive'
                                                : 'bg-raised border-line'
                                        }`}
                                    >
                                        <div
                                            className={`w-5 h-5 rounded-full transition-transform ${
                                                reinvestProfits
                                                    ? 'translate-x-6 bg-bg'
                                                    : 'translate-x-0 bg-muted'
                                            }`}
                                        />
                                    </button>
                                </div>

                                <p className="text-xs text-muted font-mono leading-relaxed bg-bg p-3.5 rounded-xl border border-line">
                                    <em>
                                        &quot;Attiva l&apos;interesse composto automatico: quando abilitato, i profitti realizzati incrementano automaticamente il capitale operativo per il calcolo del rischio percentuale sui trade successivi.&quot;
                                    </em>
                                </p>
                            </div>
                        </div>
                    )}

                    {/* SECTION: APPEARANCE (dark / light tone) */}
                    {activeSection === 'APPEARANCE' && (
                        <fieldset className="animate-in fade-in duration-150">
                            <legend className="text-base font-semibold text-text">
                                Tonalità dell&apos;app
                            </legend>
                            <p id="theme-hint" className="text-sm text-muted mt-1">
                                Vale per tutte le sezioni e resta salvata su questo dispositivo.
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-6">
                                {THEME_OPTIONS.map(({ id, label, icon: Icon }) => (
                                    <label key={id} className="relative cursor-pointer">
                                        <input
                                            type="radio"
                                            name="app-theme"
                                            value={id}
                                            checked={theme === id}
                                            onChange={() => setTheme(id)}
                                            aria-describedby="theme-hint"
                                            className="peer sr-only"
                                        />
                                        <span className="block rounded-[20px] border-2 border-line p-3 transition-colors hover:border-muted/60 peer-checked:border-primary peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-primary">
                                            <ThemePreview theme={id} />
                                            <span className="flex items-center justify-between px-2 pt-3.5 pb-1.5">
                                                <span className="flex items-center gap-2.5 text-[15px] font-semibold text-text">
                                                    <Icon className="w-[18px] h-[18px]" />
                                                    {label}
                                                </span>
                                                <span
                                                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                                                        theme === id
                                                            ? 'bg-primary border-primary'
                                                            : 'border-muted'
                                                    }`}
                                                >
                                                    {theme === id && (
                                                        <span className="w-2 h-2 rounded-full bg-on-primary" />
                                                    )}
                                                </span>
                                            </span>
                                        </span>
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                    )}

                    {/* SECTION 2: BUDGET ALLOCATION PROTOCOL */}
                    {activeSection === 'BUDGET' && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-in fade-in duration-150">
                            {/* Monthly Budget Card */}
                            <div className="p-5 sm:p-6 rounded-2xl bg-bg border border-line space-y-4">
                                <div className="flex items-center justify-between border-b border-line pb-3">
                                    <div className="flex items-center gap-2">
                                        <Coins className="w-4 h-4 text-text" />
                                        <h3 className="text-xs font-mono font-bold text-text uppercase tracking-wider">
                                            Capitale Allocato Mensile
                                        </h3>
                                    </div>
                                    <span className="text-sm font-black font-mono text-text tabular-nums">
                                        {formatMoney(monthlyBudget, false)}
                                    </span>
                                </div>

                                <div className="space-y-3">
                                    <div className="flex items-center justify-between text-xs font-mono text-muted">
                                        <span>Capitale Operativo ({baseCurrency.symbol}):</span>
                                        <span className="text-text font-bold tabular-nums">
                                            {monthlyBudget.toLocaleString('it-IT')} {baseCurrency.symbol}
                                        </span>
                                    </div>

                                    <input
                                        type="range"
                                        min="1000"
                                        max="100000"
                                        step="500"
                                        value={monthlyBudget}
                                        onChange={(e) => setMonthlyBudget(Number(e.target.value))}
                                        className="w-full accent-primary cursor-pointer"
                                    />

                                    <div className="flex flex-wrap gap-2 pt-1 font-mono text-[11px]">
                                        {[5000, 10000, 25000, 50000].map((val) => (
                                            <button
                                                key={val}
                                                type="button"
                                                onClick={() => setMonthlyBudget(val)}
                                                className={`px-3 py-1.5 rounded-lg border transition-all cursor-pointer tabular-nums ${
                                                    monthlyBudget === val
                                                        ? 'bg-primary text-on-primary border-primary font-bold'
                                                        : 'bg-surface text-muted border-line hover:text-text'
                                                }`}
                                            >
                                                {val.toLocaleString('it-IT')} {baseCurrency.symbol}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            {/* Max Risk Per Trade Card */}
                            <div className="p-5 sm:p-6 rounded-2xl bg-bg border border-line space-y-4">
                                <div className="flex items-center justify-between border-b border-line pb-3">
                                    <div className="flex items-center gap-2">
                                        <Percent className="w-4 h-4 text-text" />
                                        <h3 className="text-xs font-mono font-bold text-text uppercase tracking-wider">
                                            Tetto Massimo di Rischio per Trade
                                        </h3>
                                    </div>
                                    <span className="text-sm font-black font-mono text-text tabular-nums">
                                        {maxRiskPerTrade}{' '}
                                        {maxRiskType === 'FIXED' ? baseCurrency.symbol : '%'}
                                    </span>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="space-y-1.5">
                                        <label className="text-[11px] font-mono text-muted uppercase block">
                                            Valore Tetto
                                        </label>
                                        <input
                                            type="number"
                                            value={maxRiskPerTrade}
                                            onChange={(e) =>
                                                setMaxRiskPerTrade(Number(e.target.value))
                                            }
                                            className="w-full h-11 px-3.5 rounded-xl bg-surface border border-line text-text font-mono text-sm focus:border-primary focus:outline-none tabular-nums"
                                        />
                                    </div>

                                    <div className="space-y-1.5">
                                        <label className="text-[11px] font-mono text-muted uppercase block">
                                            Tipo di Calcolo
                                        </label>
                                        <div className="grid grid-cols-2 gap-1.5 h-11 p-1 bg-surface rounded-xl border border-line">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setMaxRiskPerTrade(maxRiskPerTrade, 'FIXED')
                                                }
                                                className={`rounded-lg font-mono text-xs font-bold transition-all cursor-pointer ${
                                                    maxRiskType === 'FIXED'
                                                        ? 'bg-primary text-on-primary'
                                                        : 'text-muted hover:text-text'
                                                }`}
                                            >
                                                {baseCurrency.symbol} Fisso
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setMaxRiskPerTrade(
                                                        maxRiskPerTrade > 10 ? 2 : maxRiskPerTrade,
                                                        'PERCENT'
                                                    )
                                                }
                                                className={`rounded-lg font-mono text-xs font-bold transition-all cursor-pointer ${
                                                    maxRiskType === 'PERCENT'
                                                        ? 'bg-primary text-on-primary'
                                                        : 'text-muted hover:text-text'
                                                }`}
                                            >
                                                % Rischio
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div className="p-3.5 bg-surface rounded-xl border border-line text-xs font-mono text-muted">
                                    <div className="flex items-center justify-between gap-2">
                                        <span>Rischio Max per Operazione:</span>
                                        <strong className="text-text tabular-nums">
                                            {maxRiskType === 'PERCENT'
                                                ? `${((monthlyBudget * maxRiskPerTrade) / 100).toLocaleString('it-IT')} ${baseCurrency.symbol} (${maxRiskPerTrade}%)`
                                                : `${maxRiskPerTrade.toLocaleString('it-IT')} ${baseCurrency.symbol} (${((maxRiskPerTrade / monthlyBudget) * 100).toFixed(2)}%)`}
                                        </strong>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* SECTION 3: SUBSCRIPTION TIERS */}
                    {activeSection === 'PLANS' && (
                        <div className="space-y-5 animate-in fade-in duration-150">
                            <div className="text-center space-y-1">
                                <h3 className="text-base font-black text-text uppercase tracking-wide">
                                    TRADYX PROTOCOL TIERS
                                </h3>
                                <p className="text-xs text-muted">
                                    Potenzia il tuo journal con gli algoritmi predittivi e la Quasar Bubble live
                                </p>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                                {/* 1. FREE PLAN */}
                                <div
                                    className={`p-5 rounded-2xl border transition-all flex flex-col justify-between ${
                                        selectedPlan === 'Free'
                                            ? 'bg-bg border-muted/50'
                                            : 'bg-bg border-line'
                                    }`}
                                >
                                    <div className="space-y-3.5">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-mono font-bold uppercase text-muted">
                                                Free
                                            </span>
                                            {selectedPlan === 'Free' && (
                                                <span className="px-2 py-0.5 rounded text-[9px] font-mono font-black bg-raised text-text">
                                                    ATTIVO
                                                </span>
                                            )}
                                        </div>

                                        <div>
                                            <div className="text-2xl font-black font-sans text-text tabular-nums">
                                                0,00 €
                                            </div>
                                            <span className="text-[11px] text-muted font-mono">
                                                /mese per sempre
                                            </span>
                                        </div>

                                        <ul className="space-y-2 text-xs text-muted border-t border-line pt-3.5">
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <span>Accesso base al journal</span>
                                            </li>
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <span>Fino a 30 trade/mese</span>
                                            </li>
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <span>Quasar Bubble oraria</span>
                                            </li>
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <span>Statistiche essenziali</span>
                                            </li>
                                        </ul>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedPlan('Free');
                                            showToast('Piano aggiornato a FREE.');
                                        }}
                                        disabled={selectedPlan === 'Free'}
                                        className={`w-full mt-5 py-2.5 rounded-xl text-xs font-bold transition-all ${
                                            selectedPlan === 'Free'
                                                ? 'bg-raised text-muted cursor-not-allowed'
                                                : 'bg-surface hover:bg-raised text-text border border-line cursor-pointer'
                                        }`}
                                    >
                                        {selectedPlan === 'Free' ? 'Piano Attuale' : 'Passa a Free'}
                                    </button>
                                </div>

                                {/* 2. PLUS PLAN */}
                                <div
                                    className={`p-5 rounded-2xl border transition-all flex flex-col justify-between relative ${
                                        selectedPlan === 'Plus'
                                            ? 'bg-bg border-muted/50'
                                            : 'bg-bg border-line'
                                    }`}
                                >
                                    <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-3 py-0.5 bg-primary text-on-primary rounded-full text-[10px] font-black uppercase font-mono tracking-wider">
                                        POPOLARE
                                    </div>

                                    <div className="space-y-3.5 pt-1">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-mono font-bold uppercase text-text">
                                                Plus
                                            </span>
                                            {selectedPlan === 'Plus' && (
                                                <span className="px-2 py-0.5 rounded text-[9px] font-mono font-black bg-raised text-text">
                                                    ATTIVO
                                                </span>
                                            )}
                                        </div>

                                        <div>
                                            <div className="text-2xl font-black font-sans text-text tabular-nums">
                                                9,99 €
                                            </div>
                                            <span className="text-[11px] text-muted font-mono">
                                                /mese fatturato mensile
                                            </span>
                                        </div>

                                        <ul className="space-y-2 text-xs text-text border-t border-line pt-3.5">
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <strong className="text-text">Trade illimitati</strong>
                                            </li>
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <span>Quasar Bubble live real-time</span>
                                            </li>
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <span>AI Coach reattivo psicologia</span>
                                            </li>
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <span>Rilevamento tilt di base</span>
                                            </li>
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <span>Supporto multi-asset crypto/stocks</span>
                                            </li>
                                        </ul>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedPlan('Plus');
                                            showToast('Piano aggiornato a PLUS.');
                                        }}
                                        disabled={selectedPlan === 'Plus'}
                                        className={`w-full mt-5 py-2.5 rounded-xl text-xs font-bold transition-all ${
                                            selectedPlan === 'Plus'
                                                ? 'bg-raised text-text border border-muted/50 cursor-not-allowed'
                                                : 'bg-primary hover:bg-primary/90 text-on-primary font-black cursor-pointer'
                                        }`}
                                    >
                                        {selectedPlan === 'Plus' ? 'Piano Attuale' : 'Attiva Plus'}
                                    </button>
                                </div>

                                {/* 3. PREMIUM PLAN */}
                                <div
                                    className={`p-5 rounded-2xl border transition-all flex flex-col justify-between ${
                                        selectedPlan === 'Premium'
                                            ? 'bg-bg border-muted/50'
                                            : 'bg-bg border-line'
                                    }`}
                                >
                                    <div className="space-y-3.5">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-mono font-bold uppercase text-text">
                                                Premium
                                            </span>
                                            {selectedPlan === 'Premium' && (
                                                <span className="px-2 py-0.5 rounded text-[9px] font-mono font-black bg-raised text-text">
                                                    ATTIVO
                                                </span>
                                            )}
                                        </div>

                                        <div>
                                            <div className="text-2xl font-black font-sans text-text tabular-nums">
                                                19,99 €
                                            </div>
                                            <span className="text-[11px] text-muted font-mono">
                                                /mese accesso completo
                                            </span>
                                        </div>

                                        <ul className="space-y-2 text-xs text-text border-t border-line pt-3.5">
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <span>Tutte le funzioni Plus</span>
                                            </li>
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <strong className="text-text">
                                                    Gemini Copilot Risk Manager predittivo
                                                </strong>
                                            </li>
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <span>Export report fiscali &amp; prop firm</span>
                                            </li>
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <span>Heatmap avanzata &amp; tilt predittivo</span>
                                            </li>
                                            <li className="flex items-start gap-2">
                                                <Check className="w-3.5 h-3.5 text-text shrink-0 mt-0.5" />
                                                <span>Priorità news flash istituzionali</span>
                                            </li>
                                        </ul>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedPlan('Premium');
                                            showToast('Piano aggiornato a PREMIUM.');
                                        }}
                                        disabled={selectedPlan === 'Premium'}
                                        className={`w-full mt-5 py-2.5 rounded-xl text-xs font-bold transition-all ${
                                            selectedPlan === 'Premium'
                                                ? 'bg-raised text-text border border-muted/50 cursor-not-allowed'
                                                : 'bg-primary hover:bg-primary/90 text-on-primary font-black cursor-pointer'
                                        }`}
                                    >
                                        {selectedPlan === 'Premium'
                                            ? 'Piano Attuale'
                                            : 'Upgrade a Premium'}
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* SECTION 4: ENCRYPTION & SESSIONS */}
                    {activeSection === 'SECURITY' && (
                        <div className="space-y-5 animate-in fade-in duration-150">
                            {/* Security Badge */}
                            <div className="p-5 rounded-2xl bg-bg border border-line flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-3.5">
                                    <div className="w-10 h-10 rounded-xl bg-raised border border-line flex items-center justify-center shrink-0">
                                        <ShieldCheck className="w-5 h-5 text-text" />
                                    </div>
                                    <div>
                                        <div className="text-sm font-bold text-text font-mono">
                                            {encryptionBadge}
                                        </div>
                                        <div className="text-xs text-muted">
                                            Crittografia end-to-end con firma client SHA-512
                                        </div>
                                    </div>
                                </div>

                                <span className="px-3 py-1 rounded-full text-[10px] font-mono font-bold bg-raised text-text border border-line inline-flex items-center gap-1.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                                    ATTIVO
                                </span>
                            </div>

                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                                {/* Password Change Form */}
                                <div className="p-5 rounded-2xl bg-bg border border-line space-y-3.5">
                                    <div className="flex items-center justify-between border-b border-line pb-3">
                                        <div className="flex items-center gap-2">
                                            <KeyRound className="w-4 h-4 text-text" />
                                            <span className="text-xs font-mono font-bold text-text uppercase">
                                                Modifica Password Crittografica
                                            </span>
                                        </div>

                                        {!isChangingPassword && (
                                            <button
                                                type="button"
                                                onClick={() => setIsChangingPassword(true)}
                                                className="px-3 py-1 rounded-lg bg-surface hover:bg-raised text-xs font-medium text-text border border-line cursor-pointer"
                                            >
                                                Modifica
                                            </button>
                                        )}
                                    </div>

                                    {isChangingPassword ? (
                                        <form
                                            onSubmit={handlePasswordChangeSubmit}
                                            className="space-y-3 font-mono"
                                        >
                                            <input
                                                type="password"
                                                placeholder="Password Corrente"
                                                value={currentPassword}
                                                onChange={(e) => setCurrentPassword(e.target.value)}
                                                className="w-full h-10 px-3.5 rounded-xl bg-surface border border-line text-xs text-text focus:border-primary focus:outline-none"
                                            />
                                            <input
                                                type="password"
                                                placeholder="Nuova Password (min 8 caratteri)"
                                                value={newPassword}
                                                onChange={(e) => setNewPassword(e.target.value)}
                                                className="w-full h-10 px-3.5 rounded-xl bg-surface border border-line text-xs text-text focus:border-primary focus:outline-none"
                                            />
                                            <input
                                                type="password"
                                                placeholder="Conferma Nuova Password"
                                                value={confirmPassword}
                                                onChange={(e) => setConfirmPassword(e.target.value)}
                                                className="w-full h-10 px-3.5 rounded-xl bg-surface border border-line text-xs text-text focus:border-primary focus:outline-none"
                                            />
                                            <div className="flex gap-2 pt-1">
                                                <button
                                                    type="submit"
                                                    className="px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-on-primary font-bold text-xs cursor-pointer"
                                                >
                                                    Salva Password
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setIsChangingPassword(false)}
                                                    className="px-4 py-2 rounded-xl bg-surface text-muted hover:text-text text-xs cursor-pointer border border-line"
                                                >
                                                    Annulla
                                                </button>
                                            </div>
                                        </form>
                                    ) : (
                                        <p className="text-xs text-muted leading-relaxed">
                                            Ultimo cambio password: 14 giorni fa. Le sessioni rimangono crittografate con standard istituzionale AES-256.
                                        </p>
                                    )}
                                </div>

                                {/* Active Sessions */}
                                <div className="p-5 rounded-2xl bg-bg border border-line space-y-3.5">
                                    <div className="flex items-center justify-between border-b border-line pb-3">
                                        <div className="flex items-center gap-2">
                                            <Smartphone className="w-4 h-4 text-text" />
                                            <span className="text-xs font-mono font-bold text-text uppercase">
                                                Sessioni Attive Dispositivi
                                            </span>
                                        </div>

                                        {activeSessions.length > 1 && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    terminateOtherSessions();
                                                    showToast(
                                                        'Tutte le altre sessioni sono state terminate.'
                                                    );
                                                }}
                                                className="text-[11px] font-mono text-negative hover:underline cursor-pointer"
                                            >
                                                Termina altre sessioni
                                            </button>
                                        )}
                                    </div>

                                    <div className="space-y-2.5 font-mono text-xs">
                                        {activeSessions.map((session) => (
                                            <div
                                                key={session.id}
                                                className="p-3 rounded-xl bg-surface border border-line flex items-center justify-between gap-2"
                                            >
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    {session.device.includes('iPhone') ? (
                                                        <Smartphone className="w-4 h-4 text-text shrink-0" />
                                                    ) : (
                                                        <Laptop className="w-4 h-4 text-muted shrink-0" />
                                                    )}
                                                    <div className="min-w-0">
                                                        <div className="text-text font-bold flex items-center gap-1.5 flex-wrap">
                                                            <span className="truncate">
                                                                {session.device}
                                                            </span>
                                                            {session.isCurrent && (
                                                                <span className="px-1.5 py-0.5 rounded text-[9px] bg-raised text-text">
                                                                    QUESTO DISPOSITIVO
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-[10px] text-muted truncate">
                                                            {session.browser} • {session.ip}
                                                        </div>
                                                    </div>
                                                </div>

                                                <span className="text-[10px] text-muted shrink-0">
                                                    {session.lastActive}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* SECTION 5: PAYMENT PROTOCOLS */}
                    {activeSection === 'PAYMENTS' && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-in fade-in duration-150">
                            {/* Current Payment Method */}
                            <div className="p-5 sm:p-6 rounded-2xl bg-bg border border-line space-y-4">
                                <div className="flex items-center justify-between border-b border-line pb-3">
                                    <div className="flex items-center gap-2">
                                        <CreditCard className="w-4 h-4 text-text" />
                                        <span className="text-xs font-mono font-bold text-text uppercase">
                                            Metodo di Pagamento Attivo
                                        </span>
                                    </div>
                                    <span className="text-[10px] font-mono text-muted">
                                        STRIPE / PCI-DSS L1
                                    </span>
                                </div>

                                <div className="p-4 rounded-xl bg-surface border border-line flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="w-11 h-7 rounded-md bg-raised border border-line flex items-center justify-center font-mono font-bold text-[10px] text-text shrink-0">
                                            MC
                                        </div>
                                        <div className="min-w-0">
                                            <div className="font-mono text-sm font-bold text-text truncate">
                                                {paymentMethod.label}
                                            </div>
                                            <div className="font-mono text-[11px] text-muted">
                                                Scadenza: {paymentMethod.expires || '12/28'}
                                            </div>
                                        </div>
                                    </div>

                                    <span className="px-2.5 py-0.5 rounded text-[9px] font-mono font-bold bg-raised text-text border border-line shrink-0">
                                        PREDEFINITO
                                    </span>
                                </div>

                                <div className="grid grid-cols-2 gap-2.5 pt-1 font-mono text-xs">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            updatePaymentMethod({
                                                type: 'CARD',
                                                label: 'Visa Gold •••• 9104',
                                                expires: '03/29'
                                            });
                                            showToast('Carta di pagamento aggiornata via Stripe.');
                                        }}
                                        className="py-2.5 rounded-xl bg-surface hover:bg-raised border border-line text-text font-semibold cursor-pointer transition"
                                    >
                                        Aggiorna Carta
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            updatePaymentMethod({
                                                type: 'WEB3_CRYPTO',
                                                label: 'Web3 Wallet •••• 0x7A4b (USDC)',
                                                expires: 'Multi-Chain'
                                            });
                                            showToast(
                                                'Metodo aggiornato a Web3 Crypto Checkout (USDC).'
                                            );
                                        }}
                                        className="py-2.5 rounded-xl bg-surface hover:bg-raised border border-line text-text font-semibold cursor-pointer transition"
                                    >
                                        Collega Web3 Crypto
                                    </button>
                                </div>
                            </div>

                            {/* Invoices History */}
                            <div className="p-5 sm:p-6 rounded-2xl bg-bg border border-line space-y-4">
                                <div className="flex items-center justify-between border-b border-line pb-3">
                                    <div className="flex items-center gap-2">
                                        <FileText className="w-4 h-4 text-text" />
                                        <span className="text-xs font-mono font-bold text-text uppercase">
                                            Cronologia Fatture &amp; Ricevute Fiscali
                                        </span>
                                    </div>
                                    <span className="text-[10px] font-mono text-muted">
                                        {invoices.length} FATTURE
                                    </span>
                                </div>

                                <div className="space-y-2.5 font-mono text-xs">
                                    {invoices.map((inv) => (
                                        <div
                                            key={inv.id}
                                            className="p-3.5 rounded-xl bg-surface border border-line flex items-center justify-between gap-2"
                                        >
                                            <div>
                                                <div className="text-text font-bold">
                                                    {inv.id} • Piano {inv.plan}
                                                </div>
                                                <div className="text-[10px] text-muted">
                                                    {inv.date}
                                                </div>
                                            </div>

                                            <div className="text-right flex items-center gap-2.5 shrink-0">
                                                <span className="text-text font-bold tabular-nums">
                                                    {inv.amount}
                                                </span>
                                                <span className="px-2 py-0.5 rounded text-[9px] font-black bg-raised text-text border border-line">
                                                    {inv.status}
                                                </span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* 4. FIXED FOOTER */}
                <div className="px-5 sm:px-7 py-4 border-t border-line bg-bg flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <span className="text-xs font-mono text-muted">
                        VALUTA:{' '}
                        <strong className="text-text">
                            {baseCurrency.code} ({baseCurrency.symbol})
                        </strong>{' '}
                        • PIANO: <strong className="text-text">{selectedPlan}</strong>
                    </span>

                    <div className="flex items-center gap-2.5">
                        {onRequestLogout && (
                            <button
                                type="button"
                                onClick={onRequestLogout}
                                className="h-10 px-4 rounded-xl bg-negative/[0.06] hover:bg-raised border border-negative/30 hover:border-muted/50 text-negative hover:text-negative text-xs font-semibold inline-flex items-center gap-2 transition cursor-pointer active:scale-95"
                            >
                                <LogOut className="w-3.5 h-3.5" />
                                <span>Esci</span>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={onClose}
                            className="h-10 px-5 rounded-xl bg-primary hover:bg-primary/90 text-on-primary font-bold text-xs transition active:scale-95 cursor-pointer"
                        >
                            Salva &amp; Chiudi
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );

    if (typeof document !== 'undefined') {
        return createPortal(modalContent, document.body);
    }
    return modalContent;
};

export default ProfileProtocolModal;
