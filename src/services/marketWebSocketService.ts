// ============================================================================
// TRADYX REAL-TIME MARKET WEBSOCKET SERVICE (src/services/marketWebSocketService.ts)
// Connects directly to Binance Public Combined Stream WebSocket:
//   wss://stream.binance.com:9443/stream?streams=btcusdt@ticker/ethusdt@ticker/solusdt@ticker/...
// With automatic fallback mirror (`data-stream.binance.vision`) AND automatic
// REST `/api/v3/ticker/24hr` backup polling if WebSocket disconnects!
// ============================================================================

export interface MarketTick {
    symbol: string; // e.g. "BTC", "ETH", "SOL", "BNB", "XRP", "LINK"
    price: number;
    change24h: number; // 24h % change directly from Binance ticker
    high24h: number;
    low24h: number;
    volume: number;
    timestamp: number;
    viaWs?: boolean;
}

type TickListener = (tick: MarketTick) => void;

const TRACKED_STREAMS = [
    'btcusdt@ticker',
    'ethusdt@ticker',
    'solusdt@ticker',
    'bnbusdt@ticker',
    'xrpusdt@ticker',
    'linkusdt@ticker',
    'adausdt@ticker',
    'dogeusdt@ticker'
];

const REST_PAIRS = [
    'BTCUSDT',
    'ETHUSDT',
    'SOLUSDT',
    'BNBUSDT',
    'XRPUSDT',
    'LINKUSDT',
    'ADAUSDT',
    'DOGEUSDT'
];

class MarketWebSocketService {
    private ws: WebSocket | null = null;
    private listeners: Set<TickListener> = new Set();
    private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
    private restFallbackInterval: ReturnType<typeof setInterval> | null = null;
    private isDestroyed: boolean = false;
    private wsEndpointIndex: number = 0;
    private wsOpen: boolean = false;
    private lastWsMessageAt: number = 0;

    private readonly BINANCE_WS_ENDPOINTS = [
        `wss://stream.binance.com:9443/stream?streams=${TRACKED_STREAMS.join('/')}`,
        `wss://data-stream.binance.vision/stream?streams=${TRACKED_STREAMS.join('/')}`
    ];

    constructor() {
        if (typeof window !== 'undefined') {
            window.addEventListener('online', () => this.handleNetworkOnline());
        }
    }

    /**
     * Returns true when Binance WebSocket is actively streaming live frames.
     */
    public isConnected(): boolean {
        return this.wsOpen && Date.now() - this.lastWsMessageAt < 15_000;
    }

    /**
     * Start Binance Combined WebSocket + dormant REST fallback safety monitor.
     */
    public start(): void {
        this.isDestroyed = false;
        this.connectBinance();
        this.startRestFallbackMonitor();
    }

    private connectBinance(): void {
        if (this.isDestroyed || typeof window === 'undefined') return;
        if (
            this.ws &&
            (this.ws.readyState === WebSocket.OPEN ||
                this.ws.readyState === WebSocket.CONNECTING)
        ) {
            return;
        }

        try {
            if (this.ws) {
                try {
                    this.ws.close();
                } catch {}
                this.ws = null;
            }

            const wsUrl =
                this.BINANCE_WS_ENDPOINTS[
                    this.wsEndpointIndex % this.BINANCE_WS_ENDPOINTS.length
                ];
            this.ws = new WebSocket(wsUrl);

            this.ws.onopen = () => {
                this.wsOpen = true;
                this.lastWsMessageAt = Date.now();
            };

            this.ws.onmessage = (event: MessageEvent) => {
                try {
                    const raw = JSON.parse(event.data);
                    // Combined stream wraps each ticker in { stream, data }
                    const items = Array.isArray(raw)
                        ? raw
                        : raw?.data
                        ? [raw.data]
                        : [raw];

                    const now = Date.now();
                    this.lastWsMessageAt = now;

                    for (let i = 0; i < items.length; i += 1) {
                        const item = items[i];
                        const pair: string = item?.s || '';
                        if (!pair.endsWith('USDT')) continue;

                        const symbol = pair.slice(0, -4).toUpperCase();
                        const price = parseFloat(item.c);
                        const open = parseFloat(item.o);
                        const pctField = parseFloat(item.P);
                        const high = parseFloat(item.h);
                        const low = parseFloat(item.l);
                        const volume = parseFloat(item.q || item.v);

                        if (!Number.isFinite(price) || price <= 0) continue;

                        const change24h = Number.isFinite(pctField)
                            ? Number(pctField.toFixed(2))
                            : open > 0
                            ? Number((((price - open) / open) * 100).toFixed(2))
                            : 0;

                        this.dispatchTick({
                            symbol,
                            price,
                            change24h,
                            high24h: Number.isFinite(high) ? high : price,
                            low24h: Number.isFinite(low) ? low : price,
                            volume: Number.isFinite(volume) ? volume : 0,
                            timestamp: now,
                            viaWs: true
                        });
                    }
                } catch {
                    // Ignore malformed frame
                }
            };

            this.ws.onerror = () => {
                this.wsOpen = false;
            };

            this.ws.onclose = () => {
                this.wsOpen = false;
                if (!this.isDestroyed) {
                    this.scheduleReconnect();
                }
            };
        } catch {
            this.wsOpen = false;
            this.scheduleReconnect();
        }
    }

    /**
     * Automatic REST `/api/v3/ticker/24hr` fallback ONLY when WebSocket is down or silent > 7s.
     */
    private startRestFallbackMonitor(): void {
        if (this.restFallbackInterval || typeof window === 'undefined') return;
        this.restFallbackInterval = setInterval(() => {
            if (this.isDestroyed || this.listeners.size === 0) return;
            if (this.wsOpen && Date.now() - this.lastWsMessageAt < 7_000) return;
            void this.pollBinanceRestFallback();
        }, 8_000);
    }

    private async pollBinanceRestFallback(): Promise<void> {
        const qs = `symbols=${encodeURIComponent(JSON.stringify(REST_PAIRS))}`;
        for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
            try {
                const res = await fetch(`${host}/api/v3/ticker/24hr?${qs}`);
                if (!res.ok) continue;
                const rows = await res.json();
                if (!Array.isArray(rows)) continue;
                const now = Date.now();
                for (const row of rows) {
                    const pair = String(row?.symbol || '');
                    if (!pair.endsWith('USDT')) continue;
                    const price = parseFloat(row.lastPrice);
                    if (!Number.isFinite(price) || price <= 0) continue;
                    const change24h = parseFloat(row.priceChangePercent);
                    const high = parseFloat(row.highPrice);
                    const low = parseFloat(row.lowPrice);
                    const volume = parseFloat(row.quoteVolume || row.volume);
                    this.dispatchTick({
                        symbol: pair.slice(0, -4).toUpperCase(),
                        price,
                        change24h: Number.isFinite(change24h) ? Number(change24h.toFixed(2)) : 0,
                        high24h: Number.isFinite(high) ? high : price,
                        low24h: Number.isFinite(low) ? low : price,
                        volume: Number.isFinite(volume) ? volume : 0,
                        timestamp: now,
                        viaWs: false
                    });
                }
                return;
            } catch {
                // Try secondary Binance host
            }
        }
    }

    private scheduleReconnect(): void {
        if (this.reconnectTimeout || this.isDestroyed) return;
        this.wsEndpointIndex =
            (this.wsEndpointIndex + 1) % this.BINANCE_WS_ENDPOINTS.length;
        this.reconnectTimeout = setTimeout(() => {
            this.reconnectTimeout = null;
            this.connectBinance();
        }, 3000);
    }

    private handleNetworkOnline(): void {
        if (this.ws?.readyState !== WebSocket.OPEN) {
            this.connectBinance();
        }
    }

    private dispatchTick(tick: MarketTick): void {
        this.listeners.forEach((listener) => {
            try {
                listener(tick);
            } catch {
                // isolate subscriber error
            }
        });
    }

    public subscribe(listener: TickListener): () => void {
        this.listeners.add(listener);
        if (this.listeners.size === 1) {
            this.start();
        }
        return () => {
            this.listeners.delete(listener);
            if (this.listeners.size === 0) {
                this.stop();
            }
        };
    }

    public stop(): void {
        this.isDestroyed = true;
        this.wsOpen = false;
        if (this.reconnectTimeout) {
            clearTimeout(this.reconnectTimeout);
            this.reconnectTimeout = null;
        }
        if (this.restFallbackInterval) {
            clearInterval(this.restFallbackInterval);
            this.restFallbackInterval = null;
        }
        if (this.ws) {
            try {
                this.ws.onclose = null;
                this.ws.onerror = null;
                this.ws.onmessage = null;
                this.ws.close();
            } catch {}
            this.ws = null;
        }
    }
}

export const marketWebSocketService = new MarketWebSocketService();
