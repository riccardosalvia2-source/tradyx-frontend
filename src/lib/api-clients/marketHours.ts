// ============================================================================
// TRADYX MARKET HOURS & SESSION STATUS (src/lib/api-clients/marketHours.ts)
// Determines whether a market is open ("open") or closed ("closed") without
// ever blocking historical charts. Crypto is 24/7 open.
// ============================================================================

export type SimpleMarketStatus = 'open' | 'closed';

export interface MarketStatusInfo {
    status: SimpleMarketStatus;
    isOpen: boolean;
    isWeekend: boolean;
    badgeLabel: string;
    cacheTtlSeconds: number;
}

export function getMarketStatusInfo(
    category: string,
    now: Date = new Date()
): MarketStatusInfo {
    const cat = (category || 'STOCKS').toUpperCase();
    const utcDay = now.getUTCDay(); // 0 = Sun, 6 = Sat
    const utcHour = now.getUTCHours() + now.getUTCMinutes() / 60;

    // Crypto: 24/7 always open
    if (cat === 'CRYPTO') {
        return {
            status: 'open',
            isOpen: true,
            isWeekend: utcDay === 0 || utcDay === 6,
            badgeLabel: 'LIVE',
            cacheTtlSeconds: 60
        };
    }

    // Forex: open Sun 22:00 UTC -> Fri 22:00 UTC
    if (cat === 'FOREX') {
        const isClosed =
            utcDay === 6 ||
            (utcDay === 5 && utcHour >= 22) ||
            (utcDay === 0 && utcHour < 22);
        return {
            status: isClosed ? 'closed' : 'open',
            isOpen: !isClosed,
            isWeekend: isClosed,
            badgeLabel: isClosed ? 'CHIUSO • Ultima seduta' : 'LIVE',
            cacheTtlSeconds: isClosed ? 1800 : 60
        };
    }

    // Stocks, Indices, Commodities, Bonds, ETFs
    const isWeekend = utcDay === 0 || utcDay === 6;
    if (isWeekend) {
        return {
            status: 'closed',
            isOpen: false,
            isWeekend: true,
            badgeLabel: 'CHIUSO • Ultima seduta',
            cacheTtlSeconds: 1800 // 30 minutes
        };
    }

    const isOpen = utcHour >= 0 && utcHour < 21.5;
    return {
        status: isOpen ? 'open' : 'closed',
        isOpen,
        isWeekend: false,
        badgeLabel: isOpen ? 'LIVE' : 'CHIUSO • Ultima seduta',
        cacheTtlSeconds: isOpen ? 60 : 1800
    };
}
