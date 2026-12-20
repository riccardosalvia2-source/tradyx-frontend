// ============================================================================
// TRADYX COINGECKO SERVER-SIDE API CLIENT (src/lib/api-clients/coingeckoClient.ts)
// Free CoinGecko v3 API with optional COINGECKO_API_KEY header support.
// Reads COINGECKO_API_KEY strictly from process.env on the server.
// ============================================================================

import {
    CandleInterval,
    NormalizedCandle,
    INTERVAL_SECONDS,
    resampleCandles,
    sanitizeAndSortCandles
} from './types';
import { resolveSymbol } from './symbolMapper';

const COINGECKO_BASE = 'https://api.coingecko.com/api/v3';

function getCoinGeckoHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
        Accept: 'application/json',
        'User-Agent': 'Tradyx-MarketData-Server/2.4'
    };
    const key = (process.env.COINGECKO_API_KEY || '').trim();
    if (key && key !== 'your_coingecko_api_key') {
        // Demo keys start with CG-; Pro keys use x-cg-pro-api-key
        if (key.startsWith('CG-')) {
            headers['x-cg-demo-api-key'] = key;
        } else {
            headers['x-cg-pro-api-key'] = key;
        }
    }
    return headers;
}

async function fetchCgJson<T>(path: string, timeoutMs = 5500): Promise<T | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(`${COINGECKO_BASE}${path}`, {
            signal: controller.signal,
            headers: getCoinGeckoHeaders()
        });
        if (!res.ok) return null;
        return (await res.json()) as T;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export async function fetchCoinGeckoSimplePrices(): Promise<
    Record<string, { price: number; change24h: number }>
> {
    const result: Record<string, { price: number; change24h: number }> = {};
    const ids =
        'bitcoin,ethereum,solana,binancecoin,ripple,chainlink,cardano,dogecoin,avalanche-2,polkadot';
    const data = await fetchCgJson<
        Record<string, { usd?: number; usd_24h_change?: number }>
    >(
        `/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`,
        4000
    );
    if (!data) return result;

    const mapping: Record<string, string> = {
        bitcoin: 'BTC',
        ethereum: 'ETH',
        solana: 'SOL',
        binancecoin: 'BNB',
        ripple: 'XRP',
        chainlink: 'LINK',
        cardano: 'ADA',
        dogecoin: 'DOGE',
        'avalanche-2': 'AVAX',
        polkadot: 'DOT'
    };

    for (const [cgId, sym] of Object.entries(mapping)) {
        const entry = data[cgId];
        if (entry && typeof entry.usd === 'number' && Number.isFinite(entry.usd)) {
            result[sym] = {
                price: Number(entry.usd),
                change24h: Number((entry.usd_24h_change ?? 0).toFixed(2))
            };
        }
    }

    return result;
}

/**
 * Fetches OHLC candles for Crypto assets via CoinGecko `/coins/{id}/ohlc` or `/market_chart`.
 */
export async function fetchCoinGeckoCandles(params: {
    symbol: string;
    interval: CandleInterval;
    from?: number;
    to?: number;
    limit?: number;
}): Promise<NormalizedCandle[] | null> {
    const mapped = resolveSymbol(params.symbol);
    if (!mapped.coingeckoId) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    const toSec = params.to && params.to > 0 ? Math.min(params.to, nowSec) : nowSec;
    const limit = Math.max(10, Math.min(params.limit || 500, 5000));

    // For multi-year full history (1D / 1W / 1M / ALL), use market_chart?days=365 (free tier max is 365 days; with key try max)
    const hasKey = Boolean(
        (process.env.COINGECKO_API_KEY || '').trim() &&
            process.env.COINGECKO_API_KEY !== 'your_coingecko_api_key'
    );

    if (
        params.interval === '1D' ||
        params.interval === '1W' ||
        params.interval === '1M' ||
        params.interval === 'ALL'
    ) {
        const days = hasKey ? 'max' : '365';
        const chart = await fetchCgJson<{
            prices?: Array<[number, number]>;
            total_volumes?: Array<[number, number]>;
        }>(`/coins/${encodeURIComponent(mapped.coingeckoId)}/market_chart?vs_currency=usd&days=${days}`, 6500);

        if (!chart?.prices || chart.prices.length < 5) return null;

        const volByTime = new Map<number, number>();
        for (const [tsMs, vol] of chart.total_volumes || []) {
            volByTime.set(Math.floor(tsMs / 1000), Number(vol) || 0);
        }

        const rawBars: NormalizedCandle[] = [];
        for (let i = 0; i < chart.prices.length; i += 1) {
            const [tsMs, price] = chart.prices[i];
            const prevPrice = i > 0 ? chart.prices[i - 1][1] : price;
            const time = Math.floor(tsMs / 1000);
            if (!Number.isFinite(price) || price <= 0 || time > toSec) continue;
            const open = Number.isFinite(prevPrice) && prevPrice > 0 ? prevPrice : price;
            const spread = Math.abs(price - open) * 0.35 + price * 0.004;
            rawBars.push({
                time,
                open,
                high: Math.max(open, price) + spread,
                low: Math.max(1e-8, Math.min(open, price) - spread),
                close: price,
                volume: volByTime.get(time) || 0
            });
        }

        const bucketSec = INTERVAL_SECONDS[params.interval];
        const bars = resampleCandles(rawBars, bucketSec);
        if (bars.length === 0) return null;
        return params.interval === 'ALL'
            ? bars
            : bars.length > limit
            ? bars.slice(bars.length - limit)
            : bars;
    }

    // Intraday: CoinGecko `/ohlc` returns 30m bars for days=1, 4h bars for days=7..30
    const daysParam =
        params.interval === '1m' || params.interval === '5m' || params.interval === '15m' || params.interval === '30m'
            ? '1'
            : params.interval === '1h'
            ? '7'
            : '30';

    const ohlc = await fetchCgJson<Array<[number, number, number, number, number]>>(
        `/coins/${encodeURIComponent(mapped.coingeckoId)}/ohlc?vs_currency=usd&days=${daysParam}`,
        5500
    );

    if (!Array.isArray(ohlc) || ohlc.length === 0) return null;

    const bars = sanitizeAndSortCandles(
        ohlc
            .map(([tsMs, open, high, low, close]) => ({
                time: Math.floor(tsMs / 1000),
                open: Number(open),
                high: Number(high),
                low: Number(low),
                close: Number(close),
                volume: 0
            }))
            .filter((b) => b.time <= toSec && (!params.from || b.time >= params.from))
    );

    if (bars.length === 0) return null;
    return bars.length > limit ? bars.slice(bars.length - limit) : bars;
}
