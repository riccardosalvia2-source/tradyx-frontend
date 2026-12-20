// ============================================================================
// TRADYX GLOBAL PREFERRED CURRENCY CONTEXT (src/context/CurrencyContext.tsx)
// - Persisted in localStorage (`tradyx_preferred_currency_v1`, default `EUR`)
// - Live ECB/global FX rates from `/api/fx-rates` (Frankfurter API + 12m cache)
// - Supports EUR, USD, GBP, CHF, JPY, CAD, AUD + any custom ISO 4217 currency
// - Syncs seamlessly with `useSettingsStore` so HOME, TRADE, HISTORY, STATS,
//   WALLET, and ATLAS all convert consistently without mutating native prices!
// ============================================================================

import React, {
    createContext,
    useContext,
    useState,
    useEffect,
    useCallback,
    useMemo
} from 'react';
import { Currency, useSettingsStore } from '../store/useSettingsStore';
import { getApiAuthHeaders } from '../services/authService';

const PREFERRED_CURRENCY_KEY = 'tradyx_preferred_currency_v1';
const CUSTOM_CURRENCIES_KEY = 'tradyx_custom_currencies_v1';
const FX_RATES_CACHE_KEY = 'tradyx_fx_rates_cache_v1';
const FX_REFRESH_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes

export const PRIMARY_CURRENCIES: Currency[] = [
    { code: 'EUR', symbol: '€', name: 'Euro', flag: '🇪🇺' },
    { code: 'USD', symbol: '$', name: 'US Dollar', flag: '🇺🇸' },
    { code: 'GBP', symbol: '£', name: 'British Pound', flag: '🇬🇧' },
    { code: 'CHF', symbol: 'CHF', name: 'Swiss Franc', flag: '🇨🇭' },
    { code: 'JPY', symbol: '¥', name: 'Japanese Yen', flag: '🇯🇵' },
    { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', flag: '🇨🇦' },
    { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', flag: '🇦🇺' }
];

export const EXTENDED_ISO_CURRENCIES: Currency[] = [
    ...PRIMARY_CURRENCIES,
    { code: 'NZD', symbol: 'NZ$', name: 'New Zealand Dollar', flag: '🇳🇿' },
    { code: 'SEK', symbol: 'kr', name: 'Swedish Krona', flag: '🇸🇪' },
    { code: 'NOK', symbol: 'kr', name: 'Norwegian Krone', flag: '🇳🇴' },
    { code: 'DKK', symbol: 'kr', name: 'Danish Krone', flag: '🇩🇰' },
    { code: 'PLN', symbol: 'zł', name: 'Polish Zloty', flag: '🇵🇱' },
    { code: 'CZK', symbol: 'Kč', name: 'Czech Koruna', flag: '🇨🇿' },
    { code: 'HUF', symbol: 'Ft', name: 'Hungarian Forint', flag: '🇭🇺' },
    { code: 'RON', symbol: 'lei', name: 'Romanian Leu', flag: '🇷🇴' },
    { code: 'TRY', symbol: '₺', name: 'Turkish Lira', flag: '🇹🇷' },
    { code: 'CNY', symbol: '¥', name: 'Chinese Yuan', flag: '🇨🇳' },
    { code: 'HKD', symbol: 'HK$', name: 'Hong Kong Dollar', flag: '🇭🇰' },
    { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', flag: '🇸🇬' },
    { code: 'KRW', symbol: '₩', name: 'South Korean Won', flag: '🇰🇷' },
    { code: 'INR', symbol: '₹', name: 'Indian Rupee', flag: '🇮🇳' },
    { code: 'BRL', symbol: 'R$', name: 'Brazilian Real', flag: '🇧🇷' },
    { code: 'MXN', symbol: 'MX$', name: 'Mexican Peso', flag: '🇲🇽' },
    { code: 'ZAR', symbol: 'R', name: 'South African Rand', flag: '🇿🇦' },
    { code: 'AED', symbol: 'AED', name: 'UAE Dirham', flag: '🇦🇪' },
    { code: 'SAR', symbol: 'SAR', name: 'Saudi Riyal', flag: '🇸🇦' },
    { code: 'ILS', symbol: '₪', name: 'Israeli Shekel', flag: '🇮🇱' },
    { code: 'THB', symbol: '฿', name: 'Thai Baht', flag: '🇹🇭' },
    { code: 'IDR', symbol: 'Rp', name: 'Indonesian Rupiah', flag: '🇮🇩' },
    { code: 'MYR', symbol: 'RM', name: 'Malaysian Ringgit', flag: '🇲🇾' },
    { code: 'PHP', symbol: '₱', name: 'Philippine Peso', flag: '🇵🇭' },
    { code: 'TWD', symbol: 'NT$', name: 'Taiwan Dollar', flag: '🇹🇼' }
];

const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'IDR', 'VND', 'HUF', 'CLP']);

export function resolveIsoCurrencyMeta(rawCode: string, customList: Currency[] = []): Currency {
    const code = (rawCode || 'EUR').trim().toUpperCase().slice(0, 3);
    const known =
        EXTENDED_ISO_CURRENCIES.find((c) => c.code === code) ||
        customList.find((c) => c.code === code);
    if (known) return known;

    let symbol = code;
    let name = `${code} (ISO 4217)`;
    try {
        const parts = new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: code,
            currencyDisplay: 'narrowSymbol'
        }).formatToParts(1);
        const symPart = parts.find((p) => p.type === 'currency')?.value;
        if (symPart) symbol = symPart;
    } catch {
        symbol = code;
    }

    try {
        const dn = new Intl.DisplayNames(['it', 'en'], { type: 'currency' });
        const displayName = dn.of(code);
        if (displayName) name = displayName;
    } catch {
        // fallback name
    }

    return {
        code,
        symbol,
        name,
        flag: '🌐'
    };
}

export function unitToIsoCode(unit?: string): string {
    if (!unit) return 'USD';
    const u = unit.trim();
    if (u === '€') return 'EUR';
    if (u === '$') return 'USD';
    if (u === '£') return 'GBP';
    if (u === '¥') return 'JPY';
    if (u === 'kr') return 'DKK';
    if (/^[A-Z]{3}$/.test(u.toUpperCase())) return u.toUpperCase();
    return 'USD';
}

export interface FormatCurrencyOptions {
    /** Source currency of the input amount (default 'EUR' for account ledger, 'USD' for market quotes) */
    fromCurrency?: string;
    includeSign?: boolean;
    decimals?: number;
}

export interface CurrencyContextValue {
    currency: Currency;
    currencyCode: string;
    availableCurrencies: Currency[];
    customCurrencies: Currency[];
    rates: Record<string, number>;
    ratesDate: string | null;
    ratesStatus: 'LIVE' | 'CACHE' | 'OFFLINE';
    setCurrencyCode: (code: string) => void;
    addCustomCurrency: (isoCode: string) => { ok: boolean; error?: string };
    convertAmount: (amount: number, fromCurrency?: string) => number;
    getExchangeRate: (fromCurrency: string, toCurrency?: string) => number | null;
    formatCurrency: (amount: number, options?: FormatCurrencyOptions) => string;
    refreshRates: () => Promise<void>;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

function loadInitialCustomCurrencies(): Currency[] {
    if (typeof window === 'undefined') return [];
    try {
        const raw = localStorage.getItem(CUSTOM_CURRENCIES_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed;
        }
    } catch {
        // ignore
    }
    return [];
}

function loadInitialCurrencyCode(): string {
    if (typeof window !== 'undefined') {
        try {
            const saved = localStorage.getItem(PREFERRED_CURRENCY_KEY);
            if (saved && /^[A-Z]{3}$/.test(saved.trim().toUpperCase())) {
                return saved.trim().toUpperCase();
            }
            const settingsBase = useSettingsStore.getState().baseCurrency?.code;
            if (settingsBase && /^[A-Z]{3}$/.test(settingsBase)) {
                return settingsBase;
            }
        } catch {
            // ignore
        }
    }
    return 'EUR';
}

function loadCachedFxRates(): {
    rates: Record<string, number>;
    date: string | null;
    hasCache: boolean;
} {
    if (typeof window !== 'undefined') {
        try {
            const raw = localStorage.getItem(FX_RATES_CACHE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw) as {
                    rates?: Record<string, number>;
                    date?: string;
                };
                if (parsed?.rates && Object.keys(parsed.rates).length > 3) {
                    return {
                        rates: { USD: 1, ...parsed.rates },
                        date: parsed.date || null,
                        hasCache: true
                    };
                }
            }
        } catch {
            // ignore
        }
    }
    return { rates: { USD: 1 }, date: null, hasCache: false };
}

export const CurrencyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [customCurrencies, setCustomCurrencies] = useState<Currency[]>(() =>
        loadInitialCustomCurrencies()
    );
    const [currencyCode, setCurrencyCodeState] = useState<string>(() => loadInitialCurrencyCode());
    const initialFx = useMemo(() => loadCachedFxRates(), []);
    const [rates, setRates] = useState<Record<string, number>>(initialFx.rates);
    const [ratesDate, setRatesDate] = useState<string | null>(initialFx.date);
    const [ratesStatus, setRatesStatus] = useState<'LIVE' | 'CACHE' | 'OFFLINE'>(
        initialFx.hasCache ? 'CACHE' : 'OFFLINE'
    );

    const availableCurrencies = useMemo(() => {
        const seen = new Set<string>();
        const merged: Currency[] = [];
        for (const c of [...EXTENDED_ISO_CURRENCIES, ...customCurrencies]) {
            if (!seen.has(c.code)) {
                seen.add(c.code);
                merged.push(c);
            }
        }
        return merged;
    }, [customCurrencies]);

    const currency = useMemo(
        () => resolveIsoCurrencyMeta(currencyCode, customCurrencies),
        [currencyCode, customCurrencies]
    );

    // Sync active currency & live FX rates into Zustand useSettingsStore
    useEffect(() => {
        const store = useSettingsStore.getState();
        if (store.baseCurrency?.code !== currency.code) {
            store.setBaseCurrency(currency);
        }
    }, [currency]);

    useEffect(() => {
        useSettingsStore.getState().setFxRates(rates, ratesStatus);
    }, [rates, ratesStatus]);

    const refreshRates = useCallback(async () => {
        let fetchedRates: Record<string, number> | null = null;
        let fetchedDate: string | null = null;

        // 1. Primary: Server-side cached `/api/fx-rates` (Frankfurter + Open ER merge)
        try {
            const headers = await getApiAuthHeaders();
            const controller = new AbortController();
            const t = setTimeout(() => controller.abort(), 5000);
            const res = await fetch('/api/fx-rates', { headers, signal: controller.signal });
            clearTimeout(t);
            const ct = res.headers.get('content-type') || '';
            if (res.ok && ct.includes('application/json')) {
                const payload = await res.json();
                if (payload?.isLive && payload?.rates && Object.keys(payload.rates).length > 5) {
                    fetchedRates = { USD: 1, ...payload.rates };
                    fetchedDate = payload.date || new Date().toISOString().slice(0, 10);
                }
            }
        } catch {
            // Fall through to direct Frankfurter API in pure local Vite dev
        }

        // 2. Direct Frankfurter API fallback when running local Vite dev without serverless
        if (!fetchedRates) {
            try {
                const controller = new AbortController();
                const t = setTimeout(() => controller.abort(), 4500);
                const res = await fetch('https://api.frankfurter.app/latest?from=USD', {
                    signal: controller.signal
                });
                clearTimeout(t);
                if (res.ok) {
                    const json = await res.json();
                    if (json?.rates && typeof json.rates === 'object') {
                        fetchedRates = { USD: 1, ...json.rates };
                        fetchedDate = json.date || new Date().toISOString().slice(0, 10);
                    }
                }
            } catch {
                // Keep cached rates if available
            }
        }

        if (fetchedRates) {
            setRates(fetchedRates);
            setRatesDate(fetchedDate);
            setRatesStatus('LIVE');
            if (typeof window !== 'undefined') {
                try {
                    localStorage.setItem(
                        FX_RATES_CACHE_KEY,
                        JSON.stringify({ rates: fetchedRates, date: fetchedDate, savedAt: Date.now() })
                    );
                } catch {
                    // ignore
                }
            }
        } else {
            setRatesStatus((prev) => (prev === 'LIVE' || Object.keys(rates).length > 3 ? 'CACHE' : 'OFFLINE'));
        }
    }, [rates]);

    useEffect(() => {
        void refreshRates();
        const timer = setInterval(() => {
            void refreshRates();
        }, FX_REFRESH_INTERVAL_MS);
        return () => clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const setCurrencyCode = useCallback(
        (rawCode: string) => {
            const code = rawCode.trim().toUpperCase();
            if (!/^[A-Z]{3}$/.test(code)) return;
            setCurrencyCodeState(code);
            if (typeof window !== 'undefined') {
                try {
                    localStorage.setItem(PREFERRED_CURRENCY_KEY, code);
                } catch {
                    // ignore
                }
            }
            const resolved = resolveIsoCurrencyMeta(code, customCurrencies);
            useSettingsStore.getState().setBaseCurrency(resolved);
        },
        [customCurrencies]
    );

    const addCustomCurrency = useCallback(
        (rawIso: string): { ok: boolean; error?: string } => {
            const code = rawIso.trim().toUpperCase();
            if (!/^[A-Z]{3}$/.test(code)) {
                return { ok: false, error: 'Inserisci un codice ISO 4217 valido a 3 lettere (es. PLN, SEK, AED).' };
            }
            const meta = resolveIsoCurrencyMeta(code, customCurrencies);
            const alreadyInStandard = EXTENDED_ISO_CURRENCIES.some((c) => c.code === code);
            const alreadyInCustom = customCurrencies.some((c) => c.code === code);
            if (!alreadyInStandard && !alreadyInCustom) {
                const updated = [...customCurrencies, meta];
                setCustomCurrencies(updated);
                if (typeof window !== 'undefined') {
                    try {
                        localStorage.setItem(CUSTOM_CURRENCIES_KEY, JSON.stringify(updated));
                    } catch {
                        // ignore
                    }
                }
            }
            setCurrencyCode(code);
            return { ok: true };
        },
        [customCurrencies, setCurrencyCode]
    );

    const getExchangeRate = useCallback(
        (fromCurrency: string, toCurrency?: string): number | null => {
            const from = (fromCurrency || 'EUR').toUpperCase();
            const to = (toCurrency || currency.code).toUpperCase();
            if (from === to) return 1;
            const rFrom = from === 'USD' ? 1 : rates[from];
            const rTo = to === 'USD' ? 1 : rates[to];
            if (!rFrom || !rTo || !Number.isFinite(rFrom) || !Number.isFinite(rTo) || rFrom <= 0) {
                return null;
            }
            return rTo / rFrom;
        },
        [currency.code, rates]
    );

    const convertAmount = useCallback(
        (amount: number, fromCurrency = 'EUR'): number => {
            if (!Number.isFinite(amount)) return 0;
            const rate = getExchangeRate(fromCurrency, currency.code);
            if (rate === null) return amount;
            return amount * rate;
        },
        [currency.code, getExchangeRate]
    );

    const formatCurrency = useCallback(
        (amount: number, options?: FormatCurrencyOptions): string => {
            const safeAmount = Number.isFinite(amount) ? amount : 0;
            const fromCurr = options?.fromCurrency ?? 'EUR';
            const converted = convertAmount(safeAmount, fromCurr);
            const isPos = converted >= 0;
            const sign = options?.includeSign ? (isPos ? '+' : '-') : isPos ? '' : '-';
            const dec =
                options?.decimals !== undefined
                    ? options.decimals
                    : ZERO_DECIMAL_CURRENCIES.has(currency.code)
                    ? 0
                    : 2;

            const absStr = Math.abs(converted).toLocaleString('it-IT', {
                minimumFractionDigits: dec,
                maximumFractionDigits: dec
            });

            if (
                currency.code === 'USD' ||
                currency.code === 'GBP' ||
                currency.code === 'CAD' ||
                currency.code === 'AUD' ||
                currency.code === 'JPY'
            ) {
                return `${sign}${currency.symbol}${absStr}`;
            }
            return `${sign}${absStr} ${currency.symbol}`;
        },
        [convertAmount, currency.code, currency.symbol]
    );

    const value = useMemo<CurrencyContextValue>(
        () => ({
            currency,
            currencyCode: currency.code,
            availableCurrencies,
            customCurrencies,
            rates,
            ratesDate,
            ratesStatus,
            setCurrencyCode,
            addCustomCurrency,
            convertAmount,
            getExchangeRate,
            formatCurrency,
            refreshRates
        }),
        [
            addCustomCurrency,
            availableCurrencies,
            convertAmount,
            currency,
            customCurrencies,
            formatCurrency,
            getExchangeRate,
            rates,
            ratesDate,
            ratesStatus,
            refreshRates,
            setCurrencyCode
        ]
    );

    return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
};

export function useCurrency(): CurrencyContextValue {
    const ctx = useContext(CurrencyContext);
    if (!ctx) {
        throw new Error('useCurrency must be used within a CurrencyProvider');
    }
    return ctx;
}
