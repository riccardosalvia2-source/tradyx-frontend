// ============================================================================
// GET /api/health — Public runtime & provider circuit-breaker status probe
// Exposes zero secrets, zero keys, and zero internal error messages.
// ============================================================================

import { ApiRequest, ApiResponse, handleCorsAndMethod } from './_lib/http';
import { applyRateLimitOrReject, isRedisConfigured } from './_lib/cacheAndRateLimit';
import { getBreakerSnapshot } from './_lib/resilience';

const MONITORED_PROVIDERS = [
    'gemini:gemini-2.5-flash',
    'gemini:gemini-2.5-pro',
    'coingecko',
    'binance',
    'twelvedata',
    'finnhub',
    'yahoo',
    'open_er_api',
    'frankfurter',
    'marketaux',
    'newsdata',
    'gnews',
    'worldbank',
    'fred'
];

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!handleCorsAndMethod(req, res, ['GET'])) return;

    if (!(await applyRateLimitOrReject(req, res, 'health', null, 60, 60))) return;

    const circuitBreakers = await getBreakerSnapshot(MONITORED_PROVIDERS);

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
        ok: true,
        timestamp: new Date().toISOString(),
        cacheBackend: isRedisConfigured() ? 'upstash_redis' : 'memory',
        circuitBreakers
    });
}
