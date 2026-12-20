// ============================================================================
// TRADYX CRYPTO SERVER-SIDE API CLIENT (src/lib/api-clients/coingeckoClient.ts)
// Fast zero-key cascade to eliminate CoinGecko 429 rate limits on Vercel:
//   1. Binance Public 24hr Ticker (1 batched call, zero key, ultra-fast)
//   2. Kraken Public Ticker + Coinbase Spot API (zero key, zero 429)
//   3. CoinGecko v3 API (backup only when needed, optional COINGECKO_API_KEY)
// ============================================================================

import {
    CandleInterval,
    NormalizedCandle,
    INTERVAL_SECONDS,
    resampleCandles,
    sanitizeAndSortCandles
} from './types';
import { resolveSymbol } from './symbolMapper';
import { logProviderDiagnostic } from './marketHours';

const COINGECKO_BASE = 'https://api.coingecko.com/api/v3';

const BINANCE_TICKER_HOSTS = [
    'https://data-api.binance.vision/api/v3/ticker/24hr',
    'https://api.binance.com/api/v3/ticker/24hr'
];

const BINANCE_PAIRS: Array<{ pair: string; sym: string }> = [
    { pair: 'BTCUSDT', sym: 'BTC' },
    { pair: 'ETHUSDT', sym: 'ETH' },
    { pair: 'SOLUSDT', sym: 'SOL' },
    { pair: 'BNBUSDT', sym: 'BNB' },
    { pair: 'XRPUSDT', sym: 'XRP' },
    { pair: 'LINKUSDT', sym: 'LINK' },
    { pair: 'ADAUSDT', sym: 'ADA' },
    { pair: 'DOGEUSDT', sym: 'DOGE' },
    { pair: 'AVAXUSDT', sym: 'AVAX' },
    { pair: 'DOTUSDT', sym: 'DOT' }
];

// Persistent per-ticker warm cache for Crypto (SWR fallback on transient network hiccups)
const lastKnownCryptoMap = new Map<
    string,
    { price: number; change24h: number; source: string; savedAt: number }
>();

function getCoinGeckoHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
        Accept: 'application/json',
        'User-Agent': 'Tradyx-MarketData-Server/2.6'
    };
    const key = (process.env.COINGECKO_API_KEY || '').trim();
    if (key && key !== 'your_coingecko_api_key') {
        if (key.startsWith('CG-')) {
            headers['x-cg-demo-api-key'] = key;
        } else {
            headers['x-cg-pro-api-key'] = key;
        }
    }
    return headers;
}

async function fetchCgJson<T>(path: string, timeoutMs = 5000): Promise<T | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const hasKey = Boolean(
        (process.env.COINGECKO_API_KEY || '').trim() &&
            process.env.COINGECKO_API_KEY !== 'your_coingecko_api_key'
    );
    try {
        const res = await fetch(`${COINGECKO_BASE}${path}`, {
            signal: controller.signal,
            headers: getCoinGeckoHeaders()
        });
        if (!res.ok) {
            logProviderDiagnostic('CoinGecko', path.split('?')[0], {
                status: res.status,
                keyConfigured: hasKey,
                reason: res.status === 429 ? 'Rate limit exceeded' : res.statusText
            });
            return null;
        }
        return (await res.json()) as T;
    } catch (err: any) {
        logProviderDiagnostic('CoinGecko', path.split('?')[0], {
            status: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR',
            keyConfigured: hasKey
        });
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * 1. PRIMARY: Binance Public 24hr Ticker (1 batched call, zero API key, 24/7 live).
 */
export async function fetchBinancePublicCryptoPrices(): Promise<
    Record<string, { price: number; change24h: number; source: 'binance' }>
> {
    const out: Record<string, { price: number; change24h: number; source: 'binance' }> = {};
    const symbolsParam = encodeURIComponent(JSON.stringify(BINANCE_PAIRS.map((p) => p.pair)));

    for (const host of BINANCE_TICKER_HOSTS) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3800);
        try {
            const res = await fetch(`${host}?symbols=${symbolsParam}`, {
                signal: controller.signal,
                headers: { Accept: 'application/json' }
            });
            if (!res.ok) {
                logProviderDiagnostic('Binance', host, {
                    status: res.status,
                    reason: res.statusText
                });
                continue;
            }
            const rows = (await res.json()) as Array<{
                symbol?: string;
                lastPrice?: string;
                priceChangePercent?: string;
            }>;
            if (!Array.isArray(rows)) continue;

            for (const row of rows) {
                const match = BINANCE_PAIRS.find((p) => p.pair === row?.symbol);
                const price = Number(row?.lastPrice);
                const changePct = Number(row?.priceChangePercent ?? 0);
                if (match && Number.isFinite(price) && price > 0) {
                    out[match.sym] = {
                        price,
                        change24h: Number.isFinite(changePct) ? Number(changePct.toFixed(2)) : 0,
                        source: 'binance'
                    };
                }
            }
            if (Object.keys(out).length > 0) return out;
        } catch (err: any) {
            logProviderDiagnostic('Binance', host, {
                status: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR'
            });
        } finally {
            clearTimeout(timer);
        }
    }

    return out;
}

/**
 * 2. FAST SECONDARY: Kraken Public Ticker + Coinbase Public Spot (no API key, zero 429).
 */
export async function fetchKrakenCoinbaseCryptoPrices(): Promise<
    Record<string, { price: number; change24h: number; source: 'kraken' | 'coinbase' }>
> {
    const out: Record<string, { price: number; change24h: number; source: 'kraken' | 'coinbase' }> = {};

    // Kraken batched public ticker
    const krakenMap: Array<{ keyHint: string; sym: string }> = [
        { keyHint: 'XBT', sym: 'BTC' },
        { keyHint: 'ETH', sym: 'ETH' },
        { keyHint: 'SOL', sym: 'SOL' },
        { keyHint: 'XRP', sym: 'XRP' },
        { keyHint: 'LINK', sym: 'LINK' },
        { keyHint: 'ADA', sym: 'ADA' },
        { keyHint: 'XDG', sym: 'DOGE' },
        { keyHint: 'AVAX', sym: 'AVAX' },
        { keyHint: 'DOT', sym: 'DOT' }
    ];

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);
    try {
        const res = await fetch(
            'https://api.kraken.com/0/public/Ticker?pair=XBTUSD,ETHUSD,SOLUSD,XRPUSD,LINKUSD,ADAUSD,DOGEUSD,AVAXUSD,DOTUSD',
            { signal: controller.signal, headers: { Accept: 'application/json' } }
        );
        if (res.ok) {
            const json = (await res.json()) as { result?: Record<string, { c?: string[]; o?: string }> };
            if (json?.result && typeof json.result === 'object') {
                for (const [pairKey, ticker] of Object.entries(json.result)) {
                    const matched = krakenMap.find((m) => pairKey.toUpperCase().includes(m.keyHint));
                    const lastPx = Number(ticker?.c?.[0]);
                    const openPx = Number(ticker?.o);
                    if (matched && Number.isFinite(lastPx) && lastPx > 0) {
                        const pct =
                            Number.isFinite(openPx) && openPx > 0
                                ? Number((((lastPx - openPx) / openPx) * 100).toFixed(2))
                                : 0;
                        out[matched.sym] = { price: lastPx, change24h: pct, source: 'kraken' };
                    }
                }
            }
        } else {
            logProviderDiagnostic('Kraken', '/0/public/Ticker', { status: res.status });
        }
    } catch (err: any) {
        logProviderDiagnostic('Kraken', '/0/public/Ticker', {
            status: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR'
        });
    } finally {
        clearTimeout(timer);
    }

    // Coinbase Spot fallback for BTC/ETH/SOL if Kraken missed them
    const cbTargets: Array<{ pair: string; sym: string }> = [
        { pair: 'BTC-USD', sym: 'BTC' },
        { pair: 'ETH-USD', sym: 'ETH' },
        { pair: 'SOL-USD', sym: 'SOL' }
    ].filter((t) => !out[t.sym]);

    if (cbTargets.length > 0) {
        await Promise.all(
            cbTargets.map(async (t) => {
                const c2 = new AbortController();
                const t2 = setTimeout(() => c2.abort(), 3000);
                try {
                    const r = await fetch(`https://api.coinbase.com/v2/prices/${t.pair}/spot`, {
                        signal: c2.signal
                    });
                    if (!r.ok) {
                        logProviderDiagnostic('Coinbase', t.pair, { status: r.status });
                        return;
                    }
                    const j = (await r.json()) as { data?: { amount?: string } };
                    const px = Number(j?.data?.amount);
                    if (Number.isFinite(px) && px > 0) {
                        out[t.sym] = { price: px, change24h: 0, source: 'coinbase' };
                    }
                } catch {
                    // ignore
                } finally {
                    clearTimeout(t2);
                }
            })
        );
    }

    return out;
}

/**
 * Ordered low-rate-limit Crypto quote cascade:
 *   1. Binance Public Ticker (primary, 1 batched call)
 *   2. Kraken / Coinbase Public API (secondary if Binance fails or misses coins)
 *   3. CoinGecko (backup only if still missing core coins)
 *   4. Warm per-ticker SWR memory cache (never returns empty if previously seen)
 */
export async function fetchCoinGeckoSimplePrices(): Promise<
    Record<string, { price: number; change24h: number }>
> {
    const result: Record<string, { price: number; change24h: number }> = {};
    const now = Date.now();

    // 1. Primary: Binance Public Ticker
    const binance = await fetchBinancePublicCryptoPrices();
    for (const [sym, entry] of Object.entries(binance)) {
        result[sym] = { price: entry.price, change24h: entry.change24h };
        lastKnownCryptoMap.set(sym, { ...entry, savedAt: now });
    }

    // 2. Secondary: Kraken / Coinbase Public API if Binance missed coins
    if (Object.keys(result).length < 6) {
        const secondary = await fetchKrakenCoinbaseCryptoPrices();
        for (const [sym, entry] of Object.entries(secondary)) {
            if (!result[sym]) {
                result[sym] = { price: entry.price, change24h: entry.change24h };
                lastKnownCryptoMap.set(sym, { ...entry, savedAt: now });
            }
        }
    }

    // 3. Backup: CoinGecko only if primary + secondary didn't cover major coins
    if (Object.keys(result).length < 5) {
        const ids =
            'bitcoin,ethereum,solana,binancecoin,ripple,chainlink,cardano,dogecoin,avalanche-2,polkadot';
        const data = await fetchCgJson<
            Record<string, { usd?: number; usd_24h_change?: number }>
        >(`/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`, 3800);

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

        if (data) {
            for (const [cgId, sym] of Object.entries(mapping)) {
                const entry = data[cgId];
                if (
                    !result[sym] &&
                    entry &&
                    typeof entry.usd === 'number' &&
                    Number.isFinite(entry.usd) &&
                    entry.usd > 0
                ) {
                    result[sym] = {
                        price: Number(entry.usd),
                        change24h: Number((entry.usd_24h_change ?? 0).toFixed(2))
                    };
                    lastKnownCryptoMap.set(sym, {
                        price: result[sym].price,
                        change24h: result[sym].change24h,
                        source: 'coingecko',
                        savedAt: now
                    });
                }
            }
        }
    }

    // 4. Stale-While-Revalidate per-ticker memory fallback for any coin still missing
    for (const [sym, cached] of lastKnownCryptoMap.entries()) {
        if (!result[sym] && now - cached.savedAt < 24 * 3600 * 1000) {
            result[sym] = { price: cached.price, change24h: cached.change24h };
        }
    }

    return result;
}

/**
 * Fetches OHLC candles for Crypto assets via Binance Public Klines (fast/free) -> CoinGecko backup.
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

    // 1. Try Binance Public Klines first (100% free, no API key, real OHLCV, exact 1m..1M intervals!)
    const baseCoin = mapped.canonical.replace(/\/(USD|USDT|EUR)$/i, '').replace(/USDT$/i, '');
    const binanceIntervalMap: Record<CandleInterval, string> = {
        '1m': '1m',
        '5m': '5m',
        '15m': '15m',
        '30m': '30m',
        '1h': '1h',
        '4h': '4h',
        '1D': '1d',
        '1W': '1w',
        '1M': '1M',
        ALL: '1w'
    };
    const klineQs = new URLSearchParams({
        symbol: `${baseCoin}USDT`,
        interval: binanceIntervalMap[params.interval],
        limit: String(Math.min(1000, limit))
    });
    if (params.to && params.to > 0) {
        klineQs.set('endTime', String(Math.floor(toSec * 1000)));
    }
    if (params.from && params.from > 0) {
        klineQs.set('startTime', String(Math.floor(params.from * 1000)));
    }

    for (const host of [
        'https://data-api.binance.vision/api/v3/klines',
        'https://api.binance.com/api/v3/klines'
    ]) {
        const c = new AbortController();
        const t = setTimeout(() => c.abort(), 5000);
        try {
            const res = await fetch(`${host}?${klineQs.toString()}`, { signal: c.signal });
            if (!res.ok) {
                logProviderDiagnostic('BinanceKlines', `${baseCoin}USDT:${params.interval}`, {
                    status: res.status
                });
                continue;
            }
            const rows = (await res.json()) as Array<any>;
            if (Array.isArray(rows) && rows.length > 0) {
                const bars = sanitizeAndSortCandles(
                    rows.map((r) => ({
                        time: Math.floor(Number(r[0]) / 1000),
                        open: Number(r[1]),
                        high: Number(r[2]),
                        low: Number(r[3]),
                        close: Number(r[4]),
                        volume: Number(r[5] || 0)
                    }))
                ).filter((b) => b.time <= toSec);
                if (bars.length > 0) return bars;
            }
        } catch (err: any) {
            logProviderDiagnostic('BinanceKlines', `${baseCoin}USDT:${params.interval}`, {
                status: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR'
            });
        } finally {
            clearTimeout(t);
        }
    }

    // 2. CoinGecko Backup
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
        }>(`/coins/${encodeURIComponent(mapped.coingeckoId)}/market_chart?vs_currency=usd&days=${days}`, 6000);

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

    const daysParam =
        params.interval === '1m' || params.interval === '5m' || params.interval === '15m' || params.interval === '30m'
            ? '1'
            : params.interval === '1h'
            ? '7'
            : '30';

    const ohlc = await fetchCgJson<Array<[number, number, number, number, number]>>(
        `/coins/${encodeURIComponent(mapped.coingeckoId)}/ohlc?vs_currency=usd&days=${daysParam}`,
        5000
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
