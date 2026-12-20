// ============================================================================
// TRADYX MACROECONOMICS SERVER-SIDE CLIENT (src/lib/api-clients/macroClient.ts)
// World Bank Open Data API v2 (free) + St. Louis Fed FRED API (FRED_API_KEY).
// ============================================================================

import { NormalizedMacroPayload } from './types';
import { normalizeCountryCodes } from './symbolMapper';

interface WbEntry {
    date: string;
    value: number;
}

async function fetchWorldBankIndicator(
    iso3: string,
    indicator: string,
    mrv = 5
): Promise<WbEntry[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
        const url = `https://api.worldbank.org/v2/country/${encodeURIComponent(
            iso3
        )}/indicator/${indicator}?format=json&mrv=${mrv}`;
        const res = await fetch(url, {
            signal: controller.signal,
            headers: { Accept: 'application/json' }
        });
        if (!res.ok) return [];
        const json = (await res.json()) as unknown;
        if (!Array.isArray(json) || !Array.isArray(json[1])) return [];
        return json[1]
            .filter((item: any) => item && item.value !== null && item.value !== undefined)
            .map((item: any) => ({
                date: String(item.date),
                value: Number(item.value)
            }))
            .filter((item: WbEntry) => Number.isFinite(item.value));
    } catch {
        return [];
    } finally {
        clearTimeout(timer);
    }
}

async function fetchFredSeriesLatest(
    seriesId: string,
    apiKey: string
): Promise<number | null> {
    if (!apiKey || apiKey === 'your_st_louis_fed_fred_api_key') return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);
    try {
        const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(
            seriesId
        )}&api_key=${encodeURIComponent(apiKey)}&file_type=json&sort_order=desc&limit=5`;
        const res = await fetch(url, {
            signal: controller.signal,
            headers: { Accept: 'application/json' }
        });
        if (!res.ok) return null;
        const json = (await res.json()) as { observations?: Array<{ value?: string }> };
        if (!Array.isArray(json?.observations)) return null;
        for (const obs of json.observations) {
            const val = Number(obs?.value);
            if (Number.isFinite(val)) return Number(val.toFixed(2));
        }
        return null;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export async function fetchCountryMacroData(
    rawCountryCode: string
): Promise<NormalizedMacroPayload> {
    const { iso2, iso3 } = normalizeCountryCodes(rawCountryCode);
    const fredKey = (process.env.FRED_API_KEY || '').trim();
    const providersUsed: string[] = [];

    const [
        gdpSeries,
        growthSeries,
        cpiSeries,
        unempSeries,
        fdiSeries,
        mcapSeries,
        fedFunds,
        us10y,
        ecbDeposit
    ] = await Promise.all([
        fetchWorldBankIndicator(iso3, 'NY.GDP.MKTP.CD', 2),
        fetchWorldBankIndicator(iso3, 'NY.GDP.MKTP.KD.ZG', 2),
        fetchWorldBankIndicator(iso3, 'FP.CPI.TOTL.ZG', 2),
        fetchWorldBankIndicator(iso3, 'SL.UEM.TOTL.ZS', 2),
        fetchWorldBankIndicator(iso3, 'BX.KLT.DINV.CD.WD', 5),
        fetchWorldBankIndicator(iso3, 'CM.MKT.LCAP.GD.ZS', 2),
        fredKey ? fetchFredSeriesLatest('FEDFUNDS', fredKey) : Promise.resolve(null),
        fredKey ? fetchFredSeriesLatest('DGS10', fredKey) : Promise.resolve(null),
        fredKey ? fetchFredSeriesLatest('ECBDFR', fredKey) : Promise.resolve(null)
    ]);

    const hasWb =
        gdpSeries.length > 0 ||
        growthSeries.length > 0 ||
        cpiSeries.length > 0 ||
        fdiSeries.length > 0;
    if (hasWb) providersUsed.push('world_bank');
    if (fedFunds !== null || us10y !== null || ecbDeposit !== null) {
        providersUsed.push('fred');
    }

    const fdiHistory5Y = [...fdiSeries]
        .reverse()
        .map((row) => ({
            year: row.date,
            inflowBn: Number((row.value / 1e9).toFixed(2))
        }));

    return {
        countryCode: rawCountryCode.toUpperCase(),
        iso2,
        iso3,
        gdpNominalBn: gdpSeries[0] ? Math.round(gdpSeries[0].value / 1e9) : null,
        gdpGrowth: growthSeries[0] ? Number(growthSeries[0].value.toFixed(2)) : null,
        inflationCpi: cpiSeries[0] ? Number(cpiSeries[0].value.toFixed(2)) : null,
        unemployment: unempSeries[0] ? Number(unempSeries[0].value.toFixed(2)) : null,
        policyRateFred: fedFunds,
        us10yYieldFred: us10y,
        ecbDepositRateFred: ecbDeposit,
        marketCapToGdpPct: mcapSeries[0] ? Number(mcapSeries[0].value.toFixed(1)) : null,
        fdiHistory5Y,
        providersUsed,
        isLive: providersUsed.length > 0,
        lastSyncedAt: new Date().toISOString()
    };
}
