// ============================================================================
// TRADYX API DIAGNOSTICS HELPER — MARKET DATA PROVIDERS HEALTH CHECK
// (api/_lib/marketsHealth.ts)
// Shared helper invoked by api/atlas/markets.ts when rewritten from
// GET /api/health/markets (keeps total Vercel Serverless Functions <= 10).
// Lightly tests Binance, Finnhub, Twelve Data, Yahoo Finance, EODHD & CoinGecko
// and reports HTTP status + env var presence (`configured: true/false`).
// NEVER exposes any secret key value!
// ============================================================================

import { ApiResponse } from './http';
import { withCache } from './cacheAndRateLimit';
import { getMarketStatusInfo } from '../../src/lib/api-clients/marketHours';
import { isEodhdConfigured } from '../../src/lib/api-clients/eodhdClient';
import { isFinnhubConfigured } from '../../src/lib/api-clients/finnhubClient';
import { isTwelveDataConfigured } from '../../src/lib/api-clients/twelveDataClient';
import { probeBinanceHealth } from '../../src/lib/api-clients/binanceClient';
import { probeYahooHealth } from '../../src/lib/api-clients/yahooClient';
import { probeCnbcHealth } from '../../src/lib/api-clients/cnbcClient';

interface ProviderHealth {
    configured: boolean;
    requiresKey: boolean;
    ok: boolean;
    httpStatus: number | string;
    latencyMs: number;
    samplePrice?: number;
    note?: string;
}

export interface MarketsHealthResponse {
    status: 'OK' | 'DEGRADED' | 'DOWN';
    checkedAt: string;
    marketStatus: {
        crypto: 'open' | 'closed';
        equities: 'open' | 'closed';
        forex: 'open' | 'closed';
    };
    providers: {
        binance: ProviderHealth;
        coingecko: ProviderHealth;
        cnbc: ProviderHealth;
        yahoo: ProviderHealth;
        finnhub: ProviderHealth;
        twelvedata: ProviderHealth;
        eodhd: ProviderHealth;
    };
    cacheHit?: boolean;
}

async function probeHttpJson(
    url: string,
    headers?: Record<string, string>,
    timeoutMs = 3500
): Promise<{ ok: boolean; status: number | string; latencyMs: number; json?: any }> {
    const start = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: { Accept: 'application/json', ...(headers || {}) }
        });
        const latencyMs = Date.now() - start;
        if (!res.ok) {
            return { ok: false, status: res.status, latencyMs };
        }
        const json = await res.json().catch(() => null);
        return { ok: true, status: res.status, latencyMs, json };
    } catch (err: any) {
        return {
            ok: false,
            status: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR',
            latencyMs: Date.now() - start
        };
    } finally {
        clearTimeout(timer);
    }
}

export async function sendMarketsHealthResponse(res: ApiResponse): Promise<void> {
    const cacheKey = 'tradyx:health:markets:v1';

    try {
        const cached = await withCache<MarketsHealthResponse>(cacheKey, 60, async () => {
            const finnhubConfigured = isFinnhubConfigured();
            const tdConfigured = isTwelveDataConfigured();
            const eodhdConfigured = isEodhdConfigured();
            const cgKeyConfigured = Boolean(
                (process.env.COINGECKO_API_KEY || '').trim() &&
                    !process.env.COINGECKO_API_KEY?.startsWith('your_')
            );

            const [binanceProbe, cnbcProbe, yahooProbe, cgProbe, finnhubProbe, tdProbe, eodhdProbe] =
                await Promise.all([
                    probeBinanceHealth(),
                    probeCnbcHealth(),
                    probeYahooHealth(),
                    probeHttpJson(
                        'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd'
                    ),
                    finnhubConfigured
                        ? probeHttpJson(
                              `https://finnhub.io/api/v1/quote?symbol=AAPL&token=${encodeURIComponent(
                                  (process.env.FINNHUB_API_KEY || '').trim()
                              )}`
                          )
                        : Promise.resolve(null),
                    tdConfigured
                        ? probeHttpJson(
                              `https://api.twelvedata.com/price?symbol=AAPL&apikey=${encodeURIComponent(
                                  (process.env.TWELVEDATA_API_KEY || '').trim()
                              )}`
                          )
                        : Promise.resolve(null),
                    eodhdConfigured
                        ? probeHttpJson(
                              `https://eodhd.com/api/real-time/AAPL.US?api_token=${encodeURIComponent(
                                  (process.env.EODHD_API_KEY || '').trim()
                              )}&fmt=json`
                          )
                        : Promise.resolve(null)
                ]);

            const providers: MarketsHealthResponse['providers'] = {
                binance: {
                    configured: true,
                    requiresKey: false,
                    ok: binanceProbe.ok,
                    httpStatus: binanceProbe.httpStatus,
                    latencyMs: binanceProbe.latencyMs,
                    samplePrice: binanceProbe.samplePrice
                },
                coingecko: {
                    configured: cgKeyConfigured,
                    requiresKey: false,
                    ok: Boolean(cgProbe.ok && cgProbe.json?.bitcoin?.usd > 0),
                    httpStatus: cgProbe.status,
                    latencyMs: cgProbe.latencyMs,
                    samplePrice: cgProbe.json?.bitcoin?.usd
                },
                cnbc: {
                    configured: true,
                    requiresKey: false,
                    ok: cnbcProbe.ok,
                    httpStatus: cnbcProbe.httpStatus,
                    latencyMs: cnbcProbe.latencyMs,
                    samplePrice: cnbcProbe.samplePrice
                },
                yahoo: {
                    configured: true,
                    requiresKey: false,
                    ok: yahooProbe.ok,
                    httpStatus: yahooProbe.httpStatus,
                    latencyMs: yahooProbe.latencyMs,
                    samplePrice: yahooProbe.samplePrice
                },
                finnhub: finnhubProbe
                    ? {
                          configured: true,
                          requiresKey: true,
                          ok: Boolean(
                              finnhubProbe.ok &&
                                  (finnhubProbe.json?.c > 0 || finnhubProbe.json?.pc > 0)
                          ),
                          httpStatus: finnhubProbe.status,
                          latencyMs: finnhubProbe.latencyMs,
                          samplePrice: finnhubProbe.json?.c || finnhubProbe.json?.pc
                      }
                    : {
                          configured: false,
                          requiresKey: true,
                          ok: false,
                          httpStatus: 'NOT_CONFIGURED',
                          latencyMs: 0,
                          note: 'FINNHUB_API_KEY non configurata su Vercel'
                      },
                twelvedata: tdProbe
                    ? {
                          configured: true,
                          requiresKey: true,
                          ok: Boolean(tdProbe.ok && Number(tdProbe.json?.price) > 0),
                          httpStatus: tdProbe.json?.code || tdProbe.status,
                          latencyMs: tdProbe.latencyMs,
                          samplePrice: Number(tdProbe.json?.price) || undefined,
                          note:
                              tdProbe.json?.status === 'error'
                                  ? String(tdProbe.json?.message || 'API error')
                                  : undefined
                      }
                    : {
                          configured: false,
                          requiresKey: true,
                          ok: false,
                          httpStatus: 'NOT_CONFIGURED',
                          latencyMs: 0,
                          note: 'TWELVEDATA_API_KEY non configurata su Vercel'
                      },
                eodhd: eodhdProbe
                    ? {
                          configured: true,
                          requiresKey: true,
                          ok: Boolean(eodhdProbe.ok && Number(eodhdProbe.json?.close) > 0),
                          httpStatus: eodhdProbe.status,
                          latencyMs: eodhdProbe.latencyMs,
                          samplePrice: Number(eodhdProbe.json?.close) || undefined
                      }
                    : {
                          configured: false,
                          requiresKey: true,
                          ok: false,
                          httpStatus: 'NOT_CONFIGURED',
                          latencyMs: 0,
                          note: 'EODHD_API_KEY non configurata su Vercel'
                      }
            };

            const cryptoHealthy = providers.binance.ok || providers.coingecko.ok;
            const tradHealthy =
                providers.cnbc.ok ||
                providers.yahoo.ok ||
                providers.finnhub.ok ||
                providers.twelvedata.ok ||
                providers.eodhd.ok;

            return {
                status:
                    cryptoHealthy && tradHealthy
                        ? 'OK'
                        : cryptoHealthy || tradHealthy
                        ? 'DEGRADED'
                        : 'DOWN',
                checkedAt: new Date().toISOString(),
                marketStatus: {
                    crypto: getMarketStatusInfo('CRYPTO').status,
                    equities: getMarketStatusInfo('STOCKS').status,
                    forex: getMarketStatusInfo('FOREX').status
                },
                providers
            };
        });

        res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
        res.status(200).json({ ...cached.data, cacheHit: cached.hit });
    } catch {
        res.status(200).json({
            status: 'DOWN',
            checkedAt: new Date().toISOString(),
            error: 'Health check error'
        });
    }
}
