// ============================================================================
// TRADYX API GATEWAY — REAL-TIME FX RATES (api/fx-rates.ts)
// GET /api/fx-rates
// Primary: Frankfurter API (ECB reference rates, free, no API key)
// Secondary merge: Open ExchangeRate API (covers extended ISO 4217 currencies)
// Cached 12 minutes in-memory + Upstash Redis (anti-rate-limit).
// ============================================================================

import { ApiRequest, ApiResponse, handleCorsAndMethod } from './_lib/http';
import { verifyAuth } from './_lib/authGuard';
import { withCache } from './_lib/cacheAndRateLimit';

export interface FxRatesGatewayResponse {
    base: 'USD';
    date: string;
    rates: Record<string, number>;
    source: 'frankfurter' | 'open_er_api' | 'hybrid' | 'offline';
    isLive: boolean;
    cachedAt: string;
    cacheHit?: boolean;
    cacheLayer?: 'upstash_redis' | 'memory';
}

const FX_CACHE_TTL_SECONDS = 12 * 60; // 12 minutes

async function fetchJson(url: string, timeoutMs = 4500): Promise<any | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: {
                Accept: 'application/json',
                'User-Agent': 'Tradyx-FX-Gateway/2.5'
            }
        });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!handleCorsAndMethod(req, res, ['GET'])) return;

    await verifyAuth(req, res, { requireAuth: false });

    const cacheKey = 'tradyx:fx-rates:v1:USD';

    try {
        const cached = await withCache<FxRatesGatewayResponse>(
            cacheKey,
            FX_CACHE_TTL_SECONDS,
            async () => {
                const [frankfurter, openEr] = await Promise.all([
                    fetchJson('https://api.frankfurter.app/latest?from=USD', 4500),
                    fetchJson('https://open.er-api.com/v6/latest/USD', 4500)
                ]);

                const rates: Record<string, number> = { USD: 1 };
                let hasFrankfurter = false;
                let hasOpenEr = false;

                if (openEr?.rates && typeof openEr.rates === 'object') {
                    for (const [k, v] of Object.entries(openEr.rates)) {
                        const num = Number(v);
                        if (/^[A-Z]{3}$/.test(k) && Number.isFinite(num) && num > 0) {
                            rates[k] = num;
                        }
                    }
                    hasOpenEr = Object.keys(rates).length > 1;
                }

                // Frankfurter ECB rates take precedence for all supported currencies
                if (frankfurter?.rates && typeof frankfurter.rates === 'object') {
                    for (const [k, v] of Object.entries(frankfurter.rates)) {
                        const num = Number(v);
                        if (/^[A-Z]{3}$/.test(k) && Number.isFinite(num) && num > 0) {
                            rates[k] = num;
                        }
                    }
                    hasFrankfurter = true;
                }

                const source: FxRatesGatewayResponse['source'] =
                    hasFrankfurter && hasOpenEr
                        ? 'hybrid'
                        : hasFrankfurter
                        ? 'frankfurter'
                        : hasOpenEr
                        ? 'open_er_api'
                        : 'offline';

                return {
                    base: 'USD',
                    date: String(frankfurter?.date || new Date().toISOString().slice(0, 10)),
                    rates,
                    source,
                    isLive: hasFrankfurter || hasOpenEr,
                    cachedAt: new Date().toISOString()
                };
            },
            {
                isValidPayload: (data) => data.isLive && Object.keys(data.rates).length > 5
            }
        );

        res.setHeader('Cache-Control', 'public, s-maxage=720, stale-while-revalidate=1800');
        res.status(200).json({
            ...cached.data,
            cacheHit: cached.hit,
            cacheLayer: cached.layer
        });
    } catch {
        res.status(200).json({
            base: 'USD',
            date: new Date().toISOString().slice(0, 10),
            rates: { USD: 1 },
            source: 'offline',
            isLive: false,
            cachedAt: new Date().toISOString()
        });
    }
}
