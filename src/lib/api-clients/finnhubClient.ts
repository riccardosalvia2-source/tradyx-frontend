// ============================================================================
// TRADYX FINNHUB SERVER-SIDE CLIENT (src/lib/api-clients/finnhubClient.ts)
// Reads FINNHUB_API_KEY exclusively from process.env on the server (60 req/min).
// Used for fast real-time & last-close stock quotes (`/api/v1/quote`).
// ============================================================================

import { NormalizedQuote } from './types';
import { resolveSymbol } from './symbolMapper';

const FINNHUB_BASE = 'https://finnhub.io/api/v1';

function getFinnhubKey(): string {
    return (process.env.FINNHUB_API_KEY || '').trim();
}

export function isFinnhubConfigured(): boolean {
    const key = getFinnhubKey();
    return Boolean(key) && key !== 'your_finnhub_api_key' && !key.startsWith('your_');
}

export async function fetchFinnhubQuotes(
    symbols: string[]
): Promise<Record<string, NormalizedQuote>> {
    const out: Record<string, NormalizedQuote> = {};
    if (!isFinnhubConfigured() || symbols.length === 0) return out;

    const apiKey = getFinnhubKey();
    const nowIso = new Date().toISOString();
    // Solo azioni/ETF USA. Indici, materie prime e bond vanno esclusi: su Finnhub WTI, DAX o GOLD
    // sono societa/ETF omonimi e restituirebbero un prezzo sbagliato.
    const eligible = symbols
        .map((s) => s.trim().toUpperCase())
        .filter((s) => {
            const mapped = resolveSymbol(s);
            return (
                /^[A-Z]{1,6}$/.test(s) && mapped.assetClass === 'STOCK' && mapped.yahoo === s
            );
        })
        .slice(0, 8);

    await Promise.all(
        eligible.map(async (sym) => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 3200);
            try {
                const res = await fetch(
                    `${FINNHUB_BASE}/quote?symbol=${encodeURIComponent(sym)}&token=${encodeURIComponent(apiKey)}`,
                    { signal: controller.signal, headers: { Accept: 'application/json' } }
                );
                if (!res.ok) {
                    console.warn(`[Tradyx Markets] provider=finnhub symbol=${sym} status=${res.status}`);
                    return;
                }
                const raw = (await res.json()) as {
                    c?: number;
                    pc?: number;
                    dp?: number;
                    h?: number;
                    l?: number;
                };
                const price =
                    typeof raw?.c === 'number' && raw.c > 0
                        ? raw.c
                        : typeof raw?.pc === 'number' && raw.pc > 0
                        ? raw.pc
                        : 0;
                if (price > 0) {
                    out[sym] = {
                        symbol: sym,
                        price,
                        changePct:
                            typeof raw?.dp === 'number' && Number.isFinite(raw.dp)
                                ? Number(raw.dp.toFixed(2))
                                : 0,
                        dayHigh: typeof raw?.h === 'number' && raw.h > 0 ? raw.h : undefined,
                        dayLow: typeof raw?.l === 'number' && raw.l > 0 ? raw.l : undefined,
                        source: 'finnhub',
                        updatedAt: nowIso
                    };
                }
            } catch {
                // ignore individual quote error
            } finally {
                clearTimeout(timer);
            }
        })
    );

    return out;
}
