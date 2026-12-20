// ============================================================================
// TRADYX API GATEWAY — COUNTRY NEWS & GEMINI 2.5 FLASH AI IMPACT
// (api/news/[countryCode].ts)
// GET /api/news/:countryCode
// Stack: NewsData.io -> Marketaux -> GNews -> Real Local RSS Feeds (20+/country)
// + Gemini 2.5 Flash batch analysis (impact_summary, affected_markets, sentiment).
// ============================================================================

import { ApiRequest, ApiResponse, getQueryParam, handleCorsAndMethod } from '../_lib/http';
import { verifyAuth } from '../_lib/authGuard';
import {
    AI_RATE_LIMIT,
    applyRateLimitOrReject,
    CACHE_TTL,
    withCache
} from '../_lib/cacheAndRateLimit';
import {
    fetchCountryNewsWithImpact,
    normalizeCountryCodes
} from '../../src/lib/api-clients/index';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!handleCorsAndMethod(req, res, ['GET'])) return;

    const auth = await verifyAuth(req, res, { requireAuth: false });
    const rawCountry = getQueryParam(req, 'countryCode') || getQueryParam(req, 'iso2') || 'US';
    const { iso2 } = normalizeCountryCodes(rawCountry);

    const allowed = await applyRateLimitOrReject(
        req,
        res,
        'news_country',
        auth?.userId || null,
        AI_RATE_LIMIT.MAX_REQUESTS,
        AI_RATE_LIMIT.WINDOW_SECONDS
    );
    if (!allowed) return;

    const cacheKey = `tradyx:news:v2:${iso2}`;

    try {
        const cached = await withCache(
            cacheKey,
            CACHE_TTL.NEWS_SECONDS,
            () => fetchCountryNewsWithImpact(iso2),
            {
                isValidPayload: (data) => Array.isArray(data.items) && data.items.length > 0
            }
        );

        res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=1800');
        res.status(200).json({
            ...cached.data,
            cacheHit: cached.hit,
            cacheLayer: cached.layer
        });
    } catch {
        res.status(200).json({
            countryCode: rawCountry.toUpperCase(),
            iso2,
            items: [],
            providersUsed: [],
            aiEnriched: false,
            cachedAt: new Date().toISOString()
        });
    }
}
