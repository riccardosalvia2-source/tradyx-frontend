// ============================================================================
// TRADYX API GATEWAY — COUNTRY MACROECONOMICS DYNAMIC ROUTE
// (api/macro/[countryCode].ts)
// GET /api/macro/:countryCode (accepts ISO-2 like IT/US or ISO-3 like ITA/USA)
// World Bank API v2 + St. Louis Fed FRED API with 6-hour distributed cache.
// ============================================================================

import { ApiRequest, ApiResponse, getQueryParam, handleCorsAndMethod } from '../_lib/http';
import { verifyAuth } from '../_lib/authGuard';
import { CACHE_TTL, withCache } from '../_lib/cacheAndRateLimit';
import {
    fetchCountryMacroData,
    normalizeCountryCodes
} from '../../src/lib/api-clients/index';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!handleCorsAndMethod(req, res, ['GET'])) return;

    await verifyAuth(req, res, { requireAuth: false });

    const rawCountry =
        getQueryParam(req, 'countryCode') ||
        getQueryParam(req, 'iso3') ||
        getQueryParam(req, 'iso2') ||
        'US';
    const { iso2, iso3 } = normalizeCountryCodes(rawCountry);
    const cacheKey = `tradyx:macro:v2:${iso3}`;

    try {
        const cached = await withCache(
            cacheKey,
            CACHE_TTL.MACRO_SECONDS,
            () => fetchCountryMacroData(iso3),
            {
                isValidPayload: (data) => data.isLive
            }
        );

        res.setHeader('Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=43200');
        res.status(200).json({
            ...cached.data,
            cacheHit: cached.hit,
            cacheLayer: cached.layer
        });
    } catch {
        res.status(200).json({
            countryCode: rawCountry.toUpperCase(),
            iso2,
            iso3,
            gdpNominalBn: null,
            gdpGrowth: null,
            inflationCpi: null,
            unemployment: null,
            policyRateFred: null,
            us10yYieldFred: null,
            marketCapToGdpPct: null,
            fdiHistory5Y: [],
            providersUsed: [],
            isLive: false,
            lastSyncedAt: new Date().toISOString()
        });
    }
}
