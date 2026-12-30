// Dark / light tone of the app. Stored on the device only (never sent to Supabase).
// The inline script in index.html applies the same key before the first paint.

export type AppTheme = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'tradyx_theme';

const BROWSER_BAR_COLOR: Record<AppTheme, string> = {
    dark: '#090D18',
    light: '#FFFFFF'
};

export function readStoredTheme(): AppTheme {
    if (typeof window === 'undefined') return 'dark';
    try {
        return localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
    } catch {
        return 'dark';
    }
}

export function storeTheme(theme: AppTheme): void {
    try {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
        // Private mode or full storage: the tone still applies until reload
    }
}

export function applyTheme(theme: AppTheme): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', BROWSER_BAR_COLOR[theme]);
}

/** Wipes localStorage but keeps the chosen tone, which belongs to the device, not the account. */
export function clearLocalStorageKeepingTheme(): void {
    const theme = localStorage.getItem(THEME_STORAGE_KEY);
    localStorage.clear();
    if (theme) localStorage.setItem(THEME_STORAGE_KEY, theme);
}

/** Resolves a theme variable to a concrete colour, for canvas charts that cannot read CSS. */
export function themeColor(name: string, alpha = 1): string {
    const triple = getComputedStyle(document.documentElement)
        .getPropertyValue(`--${name}`)
        .trim()
        .split(/\s+/)
        .join(', ');
    return `rgba(${triple}, ${alpha})`;
}
