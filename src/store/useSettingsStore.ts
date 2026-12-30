// ============================================================================
// TRADYX GLOBAL SETTINGS & PROFILE PROTOCOL STORE
// (src/store/useSettingsStore.ts)
// ============================================================================

import { create } from 'zustand';
import { StoredDiagnosticProfile } from '../types/onboarding';
import { fetchProfileFromCloud, syncProfileToCloud } from '../services/authService';
import { AppTheme, applyTheme, readStoredTheme, storeTheme, THEME_STORAGE_KEY } from '../lib/theme';

export interface Currency {
    code: string;
    symbol: string;
    name: string;
    flag: string;
}

export const WORLD_CURRENCIES: Currency[] = [
    { code: 'EUR', symbol: '€', name: 'Euro', flag: '🇪🇺' },
    { code: 'USD', symbol: '$', name: 'US Dollar', flag: '🇺🇸' },
    { code: 'GBP', symbol: '£', name: 'British Pound', flag: '🇬🇧' },
    { code: 'CHF', symbol: 'CHF', name: 'Swiss Franc', flag: '🇨🇭' },
    { code: 'JPY', symbol: '¥', name: 'Japanese Yen', flag: '🇯🇵' },
    { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', flag: '🇦🇺' },
    { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', flag: '🇨🇦' },
    { code: 'NZD', symbol: 'NZ$', name: 'New Zealand Dollar', flag: '🇳🇿' },
    { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', flag: '🇸🇬' },
    { code: 'HKD', symbol: 'HK$', name: 'Hong Kong Dollar', flag: '🇭🇰' },
    { code: 'SEK', symbol: 'kr', name: 'Swedish Krona', flag: '🇸🇪' },
    { code: 'NOK', symbol: 'kr', name: 'Norwegian Krone', flag: '🇳🇴' },
    { code: 'BRL', symbol: 'R$', name: 'Brazilian Real', flag: '🇧🇷' },
    { code: 'INR', symbol: '₹', name: 'Indian Rupee', flag: '🇮🇳' },
    { code: 'CNY', symbol: '¥', name: 'Chinese Yuan', flag: '🇨🇳' },
    { code: 'AED', symbol: 'AED', name: 'UAE Dirham', flag: '🇦🇪' },
    { code: 'BTC', symbol: '₿', name: 'Bitcoin', flag: '⚡' },
    { code: 'ETH', symbol: 'Ξ', name: 'Ethereum', flag: '🔷' },
    { code: 'USDT', symbol: '₮', name: 'Tether USD', flag: '🟢' },
    { code: 'SOL', symbol: 'SOL', name: 'Solana', flag: '🟣' },
];

export type SubscriptionPlan = 'Free' | 'Plus' | 'Premium';

export interface PlanFeature {
    name: string;
    description: string;
    free: boolean | string;
    plus: boolean | string;
    premium: boolean | string;
}

export interface InvoiceItem {
    id: string;
    date: string;
    plan: SubscriptionPlan;
    amount: string;
    status: 'PAID' | 'SETTLED' | 'PENDING';
    pdfUrl?: string;
}

export interface ActiveSession {
    id: string;
    device: string;
    browser: string;
    ip: string;
    lastActive: string;
    isCurrent: boolean;
}

interface SettingsState {
    // Identity & Protocol
    email: string;
    protocolName: string;
    baseCurrency: Currency;
    /** Base ledger currency in which stored budgets & historical PnL are recorded (default EUR) */
    ledgerBaseCurrencyCode: string;
    /** Live USD-based FX rates from Frankfurter /api/fx-rates */
    fxRates: Record<string, number>;
    fxRatesStatus: 'LIVE' | 'CACHE' | 'OFFLINE';
    reinvestProfits: boolean;
    
    // Budget Allocation
    monthlyBudget: number;
    maxRiskPerTrade: number;
    maxRiskType: 'PERCENT' | 'FIXED';
    
    // Subscription & Pricing
    selectedPlan: SubscriptionPlan;
    
    // Security & Sessions
    encryptionBadge: string;
    activeSessions: ActiveSession[];
    
    // Payments
    paymentMethod: {
        type: 'STRIPE' | 'CARD' | 'WEB3_CRYPTO';
        label: string;
        expires?: string;
    };
    invoices: InvoiceItem[];
    
    /** Dark / light tone. Device only: never part of saveToCache or syncProfileToCloud. */
    theme: AppTheme;

    // Modal visibility
    isProfileModalOpen: boolean;
    
    // Prop Firm Shield Preset (Funded Account Protection)
    propFirmShieldEnabled: boolean;
    propFirmMaxDailyLossPercent: number; // e.g. 4.0% alert (before 5% hard breach)
    propFirmAccountSize: number; // e.g. 100,000 $ challenge

    // Neuro-Behavioral Diagnostic Onboarding Preferences
    ulyssesStrictMode: boolean;
    ulyssesLossThreshold: number;
    preferredMarket: string;
    diagnosticProfile: StoredDiagnosticProfile | null;

    // Actions
    setTheme: (theme: AppTheme) => void;
    setProtocolName: (name: string) => void;
    setEmail: (email: string) => void;
    setBaseCurrency: (currency: Currency) => void;
    setFxRates: (rates: Record<string, number>, status?: 'LIVE' | 'CACHE' | 'OFFLINE') => void;
    convertFromLedger: (amount: number, fromCode?: string) => number;
    setReinvestProfits: (val: boolean) => void;
    setMonthlyBudget: (amount: number) => void;
    setMaxRiskPerTrade: (amount: number, type?: 'PERCENT' | 'FIXED') => void;
    setSelectedPlan: (plan: SubscriptionPlan) => void;
    setIsProfileModalOpen: (open: boolean) => void;
    terminateOtherSessions: () => void;
    updatePaymentMethod: (pm: { type: 'STRIPE' | 'CARD' | 'WEB3_CRYPTO'; label: string; expires?: string }) => void;
    setPropFirmShield: (enabled: boolean, maxLossPercent?: number, accountSize?: number) => void;
    applyDiagnosticProfile: (profile: StoredDiagnosticProfile) => void;
    hydrateFromCloud: (userId: string) => Promise<void>;
    
    // Helper
    formatMoney: (amount: number, includeSign?: boolean) => string;
}

const ZERO_DECIMAL_CURRENCIES = ['JPY', 'KRW', 'IDR', 'VND', 'HUF', 'CLP'];
const SYMBOL_FIRST_CURRENCIES = ['USD', 'GBP', 'CAD', 'AUD', 'JPY'];

/**
 * The one written form of an amount already converted to `currency`:
 * "14.425,00 €", "$14.425,00", "−550,00 €". Used by formatMoney and AnimatedNumber.
 */
export function formatCurrencyAmount(
    amount: number,
    currency: Pick<Currency, 'code' | 'symbol'>,
    includeSign = false,
    decimals = ZERO_DECIMAL_CURRENCIES.includes(currency.code) ? 0 : 2
): string {
    const safe = Number.isFinite(amount) ? amount : 0;
    const sign = safe < 0 ? '−' : includeSign ? '+' : '';
    const abs = Math.abs(safe).toLocaleString('it-IT', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: true
    });
    return SYMBOL_FIRST_CURRENCIES.includes(currency.code)
        ? `${sign}${currency.symbol}${abs}`
        : `${sign}${abs} ${currency.symbol}`;
}

const STORAGE_KEY = 'tradyx_protocol_settings_v2';

const getInitialState = () => {
    if (typeof window !== 'undefined') {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) return JSON.parse(raw);
        } catch (e) {
            console.warn('Failed to parse settings cache:', e);
        }
    }
    return null;
};

const cached = getInitialState();

export const useSettingsStore = create<SettingsState>((set, get) => ({
    email: cached?.email || 'suca.quant@tradyx.ai',
    protocolName: cached?.protocolName || 'Riccardo Salvia',
    baseCurrency: cached?.baseCurrency || WORLD_CURRENCIES[0], // EUR default
    ledgerBaseCurrencyCode: 'EUR',
    fxRates: { USD: 1 },
    fxRatesStatus: 'OFFLINE',
    reinvestProfits: cached?.reinvestProfits !== undefined ? cached.reinvestProfits : true,
    
    monthlyBudget: cached?.monthlyBudget || 10000,
    maxRiskPerTrade: cached?.maxRiskPerTrade || 200,
    maxRiskType: cached?.maxRiskType || 'FIXED',
    
    selectedPlan: cached?.selectedPlan || 'Plus',
    encryptionBadge: 'AES-256 Protocol Active',
    
    // Prop Firm Shield Defaults
    propFirmShieldEnabled: cached?.propFirmShieldEnabled !== undefined ? cached.propFirmShieldEnabled : false,
    propFirmMaxDailyLossPercent: cached?.propFirmMaxDailyLossPercent || 4.0,
    propFirmAccountSize: cached?.propFirmAccountSize || 100000,

    // Neuro-Behavioral Diagnostic Onboarding Defaults
    ulyssesStrictMode: cached?.ulyssesStrictMode !== undefined ? cached.ulyssesStrictMode : false,
    ulyssesLossThreshold: cached?.ulyssesLossThreshold || 2,
    preferredMarket: cached?.preferredMarket || 'Crypto & Altcoins',
    diagnosticProfile: cached?.diagnosticProfile || null,

    activeSessions: [
        {
            id: 'sess-1',
            device: 'iPhone 16 Pro',
            browser: 'Safari PWA Mobile',
            ip: '151.78.44.12 • Milan, IT',
            lastActive: 'Adesso (Attiva)',
            isCurrent: true
        },
        {
            id: 'sess-2',
            device: 'MacBook Pro M3 Max',
            browser: 'Brave Browser / macOS',
            ip: '151.78.44.12 • Milan, IT',
            lastActive: '2 ore fa',
            isCurrent: false
        }
    ],
    
    paymentMethod: cached?.paymentMethod || {
        type: 'CARD',
        label: 'Mastercard •••• 8842',
        expires: '11/28'
    },
    
    invoices: [
        {
            id: 'INV-2026-003',
            date: '01 Ottobre 2026',
            plan: 'Plus',
            amount: '9,99 €',
            status: 'PAID'
        },
        {
            id: 'INV-2026-002',
            date: '01 Settembre 2026',
            plan: 'Plus',
            amount: '9,99 €',
            status: 'SETTLED'
        },
        {
            id: 'INV-2026-001',
            date: '01 Agosto 2026',
            plan: 'Plus',
            amount: '9,99 €',
            status: 'SETTLED'
        }
    ],
    
    theme: readStoredTheme(),

    isProfileModalOpen: false,

    setTheme: (theme: AppTheme) => {
        storeTheme(theme);
        applyTheme(theme);
        set({ theme });
    },
    
    setProtocolName: (name: string) => {
        set({ protocolName: name });
        saveToCache({ ...get(), protocolName: name });
    },
    
    setEmail: (email: string) => {
        set({ email });
        saveToCache({ ...get(), email });
    },
    
    setBaseCurrency: (baseCurrency: Currency) => {
        set({ baseCurrency });
        saveToCache({ ...get(), baseCurrency });
    },

    setFxRates: (fxRates: Record<string, number>, fxRatesStatus: 'LIVE' | 'CACHE' | 'OFFLINE' = 'LIVE') => {
        set({ fxRates: { USD: 1, ...fxRates }, fxRatesStatus });
    },

    convertFromLedger: (amount: number, fromCode?: string) => {
        if (!Number.isFinite(amount)) return 0;
        const { baseCurrency, ledgerBaseCurrencyCode, fxRates } = get();
        const from = (fromCode || ledgerBaseCurrencyCode || 'EUR').toUpperCase();
        const to = (baseCurrency?.code || 'EUR').toUpperCase();
        if (from === to) return amount;
        const rFrom = from === 'USD' ? 1 : fxRates[from];
        const rTo = to === 'USD' ? 1 : fxRates[to];
        if (!rFrom || !rTo || !Number.isFinite(rFrom) || !Number.isFinite(rTo) || rFrom <= 0) {
            return amount;
        }
        return amount * (rTo / rFrom);
    },
    
    setReinvestProfits: (reinvestProfits: boolean) => {
        set({ reinvestProfits });
        saveToCache({ ...get(), reinvestProfits });
    },
    
    setMonthlyBudget: (monthlyBudget: number) => {
        set({ monthlyBudget });
        saveToCache({ ...get(), monthlyBudget });
    },
    
    setMaxRiskPerTrade: (maxRiskPerTrade: number, maxRiskType?: 'PERCENT' | 'FIXED') => {
        set(state => {
            const nextType = maxRiskType || state.maxRiskType;
            const updated = { maxRiskPerTrade, maxRiskType: nextType };
            saveToCache({ ...get(), ...updated });
            return updated;
        });
    },
    
    setSelectedPlan: (selectedPlan: SubscriptionPlan) => {
        set({ selectedPlan });
        saveToCache({ ...get(), selectedPlan });
    },
    
    setIsProfileModalOpen: (isProfileModalOpen: boolean) => {
        set({ isProfileModalOpen });
    },
    
    terminateOtherSessions: () => {
        set(state => ({
            activeSessions: state.activeSessions.filter(s => s.isCurrent)
        }));
    },
    
    updatePaymentMethod: (pm) => {
        set({ paymentMethod: pm });
        saveToCache({ ...get(), paymentMethod: pm });
    },

    setPropFirmShield: (enabled: boolean, maxLossPercent?: number, accountSize?: number) => {
        set(state => {
            const updated = {
                propFirmShieldEnabled: enabled,
                propFirmMaxDailyLossPercent: maxLossPercent ?? state.propFirmMaxDailyLossPercent,
                propFirmAccountSize: accountSize ?? state.propFirmAccountSize
            };
            saveToCache({ ...get(), ...updated });
            return updated;
        });
    },

    applyDiagnosticProfile: (profile: StoredDiagnosticProfile) => {
        const prefs = profile.result.derivedPreferences;
        set(() => {
            const updated = {
                propFirmShieldEnabled: prefs.propFirmShieldEnabled,
                propFirmMaxDailyLossPercent: prefs.propFirmMaxDailyLossPercent,
                propFirmAccountSize: prefs.propFirmAccountSize,
                ulyssesStrictMode: prefs.ulyssesStrictMode,
                ulyssesLossThreshold: prefs.ulyssesLossThreshold,
                preferredMarket: prefs.preferredMarketLabel,
                diagnosticProfile: profile
            };
            saveToCache({ ...get(), ...updated });
            return updated;
        });
    },

    hydrateFromCloud: async (userId: string) => {
        const cloud = await fetchProfileFromCloud(userId);
        if (!cloud) return;

        set((state) => {
            const matchedCurrency =
                WORLD_CURRENCIES.find((c) => c.code === cloud.base_currency_code) ||
                state.baseCurrency;
            const merged = {
                email: cloud.email || state.email,
                protocolName: cloud.full_name || state.protocolName,
                baseCurrency: matchedCurrency,
                monthlyBudget: Number(cloud.monthly_budget ?? state.monthlyBudget),
                maxRiskPerTrade: Number(cloud.max_risk_per_trade ?? state.maxRiskPerTrade),
                maxRiskType:
                    cloud.max_risk_type === 'PERCENT' || cloud.max_risk_type === 'FIXED'
                        ? cloud.max_risk_type
                        : state.maxRiskType,
                propFirmShieldEnabled:
                    typeof cloud.prop_firm_shield_enabled === 'boolean'
                        ? cloud.prop_firm_shield_enabled
                        : state.propFirmShieldEnabled,
                propFirmMaxDailyLossPercent: Number(
                    cloud.prop_firm_max_daily_loss_pct ?? state.propFirmMaxDailyLossPercent
                ),
                propFirmAccountSize: Number(
                    cloud.prop_firm_account_size ?? state.propFirmAccountSize
                ),
                ulyssesStrictMode:
                    typeof cloud.ulysses_strict_mode === 'boolean'
                        ? cloud.ulysses_strict_mode
                        : state.ulyssesStrictMode,
                ulyssesLossThreshold: Number(
                    cloud.ulysses_loss_threshold ?? state.ulyssesLossThreshold
                ),
                preferredMarket: cloud.preferred_market || state.preferredMarket,
                diagnosticProfile: cloud.diagnostic_profile || state.diagnosticProfile
            };
            saveToCache({ ...state, ...merged }, false);
            return merged;
        });
    },
    
    formatMoney: (amount: number, includeSign = true) => {
        const { baseCurrency, convertFromLedger } = get();
        const converted = convertFromLedger(Number.isFinite(amount) ? amount : 0);
        return formatCurrencyAmount(converted, baseCurrency, includeSign);
    }
}));

// Follow a tone change made in another open tab
if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e: StorageEvent) => {
        if (e.key !== THEME_STORAGE_KEY) return;
        const theme = readStoredTheme();
        applyTheme(theme);
        useSettingsStore.setState({ theme });
    });
}

function saveToCache(state: any, pushToCloud = true) {
    if (typeof window !== 'undefined') {
        try {
            const toPersist = {
                email: state.email,
                protocolName: state.protocolName,
                baseCurrency: state.baseCurrency,
                reinvestProfits: state.reinvestProfits,
                monthlyBudget: state.monthlyBudget,
                maxRiskPerTrade: state.maxRiskPerTrade,
                maxRiskType: state.maxRiskType,
                selectedPlan: state.selectedPlan,
                paymentMethod: state.paymentMethod,
                propFirmShieldEnabled: state.propFirmShieldEnabled,
                propFirmMaxDailyLossPercent: state.propFirmMaxDailyLossPercent,
                propFirmAccountSize: state.propFirmAccountSize,
                ulyssesStrictMode: state.ulyssesStrictMode,
                ulyssesLossThreshold: state.ulyssesLossThreshold,
                preferredMarket: state.preferredMarket,
                diagnosticProfile: state.diagnosticProfile
            };
            localStorage.setItem(STORAGE_KEY, JSON.stringify(toPersist));
        } catch (e) {
            console.warn('Failed to save settings to localStorage:', e);
        }
    }

    if (pushToCloud) {
        void syncProfileToCloud({
            email: state.email,
            full_name: state.protocolName,
            base_currency_code: state.baseCurrency?.code || 'EUR',
            monthly_budget: state.monthlyBudget,
            max_risk_per_trade: state.maxRiskPerTrade,
            max_risk_type: state.maxRiskType,
            prop_firm_shield_enabled: state.propFirmShieldEnabled,
            prop_firm_max_daily_loss_pct: state.propFirmMaxDailyLossPercent,
            prop_firm_account_size: state.propFirmAccountSize,
            ulysses_strict_mode: state.ulyssesStrictMode,
            ulysses_loss_threshold: state.ulyssesLossThreshold,
            preferred_market: state.preferredMarket,
            diagnostic_profile: state.diagnosticProfile,
            onboarding_completed: true
        });
    }
}
