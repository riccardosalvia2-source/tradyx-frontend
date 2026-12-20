// ============================================================================
// TRADYX MARKET HOURS & EXCHANGE SESSION ENGINE
// (src/lib/api-clients/marketHours.ts)
// Shared by server endpoints & client UI:
// - Crypto: 24/7 ALWAYS OPEN (LIVE 1s even on weekends)
// - Forex: Open Sun 22:00 UTC -> Fri 22:00 UTC
// - Equities / Indices / Bonds / Commodities / ETF: Closed weekends & off-hours
//   -> Show last closing price + "CHIUSO • Live all'apertura" (never an error!)
// ============================================================================

export type MarketAssetCategory =
    | 'CRYPTO'
    | 'FOREX'
    | 'INDICES'
    | 'STOCKS'
    | 'BONDS'
    | 'COMMODITIES'
    | 'ETF'
    | 'INDEX'
    | 'STOCK'
    | 'COMMODITY'
    | 'BOND';

export interface MarketSessionStatus {
    isOpen: boolean;
    isWeekend: boolean;
    badgeLabel: string;
    shortLabel: string;
    /** Recommended server cache TTL in seconds: 45s when open, 20m when closed */
    recommendedCacheTtlSec: number;
}

export function isMarketOpenNow(
    category: MarketAssetCategory | string,
    options?: {
        now?: Date;
        utcOffset?: number;
        openHour?: number;
        closeHour?: number;
    }
): MarketSessionStatus {
    const cat = (category || 'STOCKS').toUpperCase();
    const now = options?.now ?? new Date();
    const utcDay = now.getUTCDay(); // 0 = Sun, 6 = Sat
    const utcHour = now.getUTCHours() + now.getUTCMinutes() / 60;

    // 1. CRYPTO: Always 24/7 live
    if (cat === 'CRYPTO') {
        return {
            isOpen: true,
            isWeekend: utcDay === 0 || utcDay === 6,
            badgeLabel: 'LIVE 1s',
            shortLabel: 'LIVE 1s',
            recommendedCacheTtlSec: 30
        };
    }

    // 2. FOREX: Open Sun 22:00 UTC through Fri 22:00 UTC
    if (cat === 'FOREX') {
        const isClosed =
            utcDay === 6 ||
            (utcDay === 5 && utcHour >= 22) ||
            (utcDay === 0 && utcHour < 22);
        return {
            isOpen: !isClosed,
            isWeekend: isClosed,
            badgeLabel: isClosed ? "CHIUSO • Live all'apertura" : 'LIVE 1s',
            shortLabel: isClosed ? 'CHIUSO' : 'LIVE 1s',
            recommendedCacheTtlSec: isClosed ? 1200 : 45
        };
    }

    // 3. Exchange-specific local session check when hub timezone is provided
    if (
        typeof options?.utcOffset === 'number' &&
        typeof options?.openHour === 'number' &&
        typeof options?.closeHour === 'number'
    ) {
        const localMs = now.getTime() + options.utcOffset * 3600 * 1000;
        const localDate = new Date(localMs);
        const localDay = localDate.getUTCDay();
        const localHour = localDate.getUTCHours() + localDate.getUTCMinutes() / 60;
        const isWeekend = localDay === 0 || localDay === 6;
        const isOpen =
            !isWeekend && localHour >= options.openHour && localHour < options.closeHour;
        return {
            isOpen,
            isWeekend,
            badgeLabel: isOpen ? 'LIVE 1s' : "CHIUSO • Live all'apertura",
            shortLabel: isOpen ? 'LIVE 1s' : 'CHIUSO',
            recommendedCacheTtlSec: isOpen ? 45 : 1200
        };
    }

    // 4. General Equities / Indices / Bonds / Commodities / ETF
    const isWeekend = utcDay === 0 || utcDay === 6;
    if (isWeekend) {
        return {
            isOpen: false,
            isWeekend: true,
            badgeLabel: "CHIUSO • Live all'apertura",
            shortLabel: 'CHIUSO',
            recommendedCacheTtlSec: 1200
        };
    }

    // Global weekday trading hours (Asia open ~00:00 UTC through US close 21:00 UTC)
    const isOpen = utcHour >= 0 && utcHour < 21.5;
    return {
        isOpen,
        isWeekend: false,
        badgeLabel: isOpen ? 'LIVE 1s' : "CHIUSO • Live all'apertura",
        shortLabel: isOpen ? 'LIVE 1s' : 'CHIUSO',
        recommendedCacheTtlSec: isOpen ? 45 : 900
    };
}

/**
 * Server-side diagnostic logger (NEVER prints secret API key values).
 * Helps operators spot missing keys or 401/403/429/timeout issues in Vercel logs.
 */
export function logProviderDiagnostic(
    provider: string,
    context: string,
    detail: { status?: number | string; reason?: string; keyConfigured?: boolean }
): void {
    const parts = [`[Tradyx Provider:${provider}]`, context];
    if (detail.status !== undefined) parts.push(`status=${detail.status}`);
    if (detail.keyConfigured !== undefined) {
        parts.push(`key=${detail.keyConfigured ? 'configured' : 'missing'}`);
    }
    if (detail.reason) parts.push(`detail="${detail.reason}"`);
    console.warn(parts.join(' | '));
}
