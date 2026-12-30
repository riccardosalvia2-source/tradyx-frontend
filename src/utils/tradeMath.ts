// ============================================================================
// TRADYX TRADE NUMERIC PARSER, NORMALIZATION & REAL-TIME PNL ENGINE
// (src/utils/tradeMath.ts)
// Eliminates NaN / +0 / -0 bugs across ATLAS -> TRADE -> HISTORY -> WALLET.
// ============================================================================

import { Trade } from '../types/trade';
import { buildGlobalBaselineAssets } from '../services/atlasMarketService';
import { GLOBAL_HUBS } from '../data/globalHubs';

/**
 * Strictly parses user numeric input supporting both '.' and ',' decimal
 * separators, thousands separators, spaces, and currency/percent symbols.
 * Examples:
 *  - "1,0850"     -> 1.085
 *  - "64.250,50"  -> 64250.5
 *  - "64,250.50"  -> 64250.5
 *  - "$142.80"    -> 142.8
 *  - "€ 1.250"    -> 1250
 *  - "" / "abc"   -> fallback (default 0)
 */
export function parseTradeNumber(value: unknown, fallback = 0): number {
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : fallback;
    }
    if (value === null || value === undefined) return fallback;

    let str = String(value).trim();
    if (!str) return fallback;

    // Remove currency symbols, spaces, non-breaking spaces, and percent signs
    str = str.replace(/[$€£¥%\s\u00A0]/g, '');
    if (!str) return fallback;

    // Keep only digits, sign, comma, and dot
    str = str.replace(/[^0-9.,+-]/g, '');
    if (!str || str === '+' || str === '-' || str === '.' || str === ',') {
        return fallback;
    }

    const lastComma = str.lastIndexOf(',');
    const lastDot = str.lastIndexOf('.');

    let normalized = str;
    if (lastComma !== -1 && lastDot !== -1) {
        // Both separators exist: whichever appears last is the decimal separator
        if (lastComma > lastDot) {
            // European style: "64.250,50" -> "64250.50"
            normalized = str.replace(/\./g, '').replace(',', '.');
        } else {
            // US style: "64,250.50" -> "64250.50"
            normalized = str.replace(/,/g, '');
        }
    } else if (lastComma !== -1) {
        // Only comma(s) present
        const parts = str.split(',');
        if (parts.length === 2) {
            // Single comma: treat as decimal separator (e.g. "1,0850" or "250,5")
            normalized = `${parts[0]}.${parts[1]}`;
        } else {
            // Multiple commas -> thousands separators
            normalized = str.replace(/,/g, '');
        }
    } else if (lastDot !== -1) {
        // Only dot(s) present
        const parts = str.split('.');
        if (parts.length > 2) {
            // Multiple dots -> thousands separators except possibly last
            const last = parts.pop() || '';
            normalized = `${parts.join('')}.${last}`;
        }
    }

    const num = Number(normalized);
    return Number.isFinite(num) ? num : fallback;
}

/**
 * Parses an optional numeric input, returning `undefined` if empty or invalid.
 */
export function parseOptionalTradeNumber(value: unknown): number | undefined {
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'string' && value.trim() === '') return undefined;
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : undefined;
    }
    const parsed = parseTradeNumber(value, Number.NaN);
    return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Generates a unique trade identifier (RFC-4122 UUID when available).
 */
export function generateTradeUuid(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

/**
 * Normalizes a Trade object so both canonical snake_case keys and legacy/camelCase
 * aliases are always populated and finite.
 */
export function normalizeTradeRecord(raw: Partial<Trade>): Trade {
    const assetPair = String(
        raw.asset_pair || raw.symbol || raw.asset || 'BTC/USD'
    )
        .trim()
        .toUpperCase();

    const direction: 'LONG' | 'SHORT' =
        raw.direction === 'SHORT' || raw.type === 'SHORT' ? 'SHORT' : 'LONG';

    const entry = parseOptionalTradeNumber(
        raw.entry_price ?? raw.entryPrice ?? raw.entry
    );
    const exit = parseOptionalTradeNumber(raw.exit_price);
    const size = parseTradeNumber(
        raw.position_size ?? raw.quantity ?? raw.size ?? raw.lots,
        1
    );
    const sl = parseOptionalTradeNumber(
        raw.stop_loss ?? raw.stopLoss ?? raw.sl
    );
    const tp = parseOptionalTradeNumber(
        raw.take_profit ?? raw.takeProfit ?? raw.tp
    );
    const fees = parseTradeNumber(raw.fees, 0);
    const pnl = parseTradeNumber(raw.pnl, 0);
    const roi = parseOptionalTradeNumber(raw.roi);

    const createdAt =
        raw.created_at ||
        raw.openedAt ||
        raw.timestamp ||
        new Date().toISOString();

    // Determine status: explicit status wins; otherwise OPEN if no exit and pnl === 0 and entry > 0
    let status: 'OPEN' | 'CLOSED';
    if (raw.status === 'OPEN' || raw.status === 'CLOSED') {
        status = raw.status;
    } else if (exit === undefined && Math.abs(pnl) < 1e-9 && entry !== undefined && entry > 0) {
        status = 'OPEN';
    } else {
        status = 'CLOSED';
    }

    // Compute R:R label if SL & TP & entry are all present
    let riskReward = raw.risk_reward;
    if (!riskReward && entry !== undefined && sl !== undefined && tp !== undefined) {
        const riskDist = Math.abs(entry - sl);
        const rewardDist = Math.abs(tp - entry);
        if (riskDist > 0 && rewardDist > 0) {
            riskReward = `1:${(rewardDist / riskDist).toFixed(1)}`;
        }
    }

    return {
        id: raw.id || generateTradeUuid(),
        user_id: raw.user_id || 'local-trader',
        asset_pair: assetPair,
        symbol: assetPair,
        asset: assetPair,
        direction,
        type: direction,
        status,
        source: raw.source || 'MANUAL',
        strategy: raw.strategy || 'Tactical Setup',
        entry_price: entry,
        entryPrice: entry,
        entry,
        exit_price: exit,
        position_size: size > 0 ? size : 1,
        quantity: size > 0 ? size : 1,
        size: size > 0 ? size : 1,
        lots: size > 0 ? size : 1,
        stop_loss: sl,
        stopLoss: sl,
        sl,
        take_profit: tp,
        takeProfit: tp,
        tp,
        pnl: Number(pnl.toFixed(2)),
        roi: roi !== undefined ? Number(roi.toFixed(2)) : 0,
        risk_reward: riskReward,
        fees: Number(fees.toFixed(2)),
        emotional_state: raw.emotional_state || 'Disciplined',
        psychology: raw.psychology,
        errors: Array.isArray(raw.errors) ? raw.errors : [],
        notes: raw.notes,
        reasoning: raw.reasoning,
        created_at: createdAt,
        openedAt: createdAt,
        timestamp: createdAt,
        closed_at: raw.closed_at,
        is_deleted: raw.is_deleted,
        deleted_at: raw.deleted_at
    };
}

export interface TradeMetricsSnapshot {
    entryPrice: number;
    quantity: number;
    stopLoss?: number;
    takeProfit?: number;
    currentPrice?: number;
    floatingPnl: number;
    floatingRoiPct: number;
    slRiskAmount?: number;
    tpTargetAmount?: number;
    rrRatio?: number;
    rrLabel?: string;
}

/**
 * Computes real-time floating (or realized) PnL, ROI%, Risk (SL), Target (TP), and R:R.
 */
export function computeTradeMetrics(
    trade: Trade,
    livePrice?: number
): TradeMetricsSnapshot {
    const entryPrice = parseTradeNumber(
        trade.entry_price ?? trade.entryPrice ?? trade.entry,
        0
    );
    const quantity = Math.max(
        0.000001,
        parseTradeNumber(trade.position_size ?? trade.quantity ?? trade.size, 1)
    );
    const stopLoss = parseOptionalTradeNumber(
        trade.stop_loss ?? trade.stopLoss ?? trade.sl
    );
    const takeProfit = parseOptionalTradeNumber(
        trade.take_profit ?? trade.takeProfit ?? trade.tp
    );
    const fees = parseTradeNumber(trade.fees, 0);

    const refPrice =
        livePrice !== undefined && Number.isFinite(livePrice) && livePrice > 0
            ? livePrice
            : trade.exit_price !== undefined && Number.isFinite(trade.exit_price)
            ? trade.exit_price
            : entryPrice;

    let floatingPnl = parseTradeNumber(trade.pnl, 0);
    let floatingRoiPct = parseTradeNumber(trade.roi, 0);

    if (trade.status === 'OPEN' && entryPrice > 0 && refPrice > 0) {
        const diff =
            trade.direction === 'LONG'
                ? refPrice - entryPrice
                : entryPrice - refPrice;
        floatingPnl = Number((diff * quantity - fees).toFixed(2));
        const notional = entryPrice * quantity;
        floatingRoiPct =
            notional > 0 ? Number(((floatingPnl / notional) * 100).toFixed(2)) : 0;
    }

    let slRiskAmount: number | undefined;
    if (entryPrice > 0 && stopLoss !== undefined && stopLoss > 0) {
        const diff =
            trade.direction === 'LONG'
                ? stopLoss - entryPrice
                : entryPrice - stopLoss;
        slRiskAmount = Number((diff * quantity).toFixed(2));
    }

    let tpTargetAmount: number | undefined;
    if (entryPrice > 0 && takeProfit !== undefined && takeProfit > 0) {
        const diff =
            trade.direction === 'LONG'
                ? takeProfit - entryPrice
                : entryPrice - takeProfit;
        tpTargetAmount = Number((diff * quantity).toFixed(2));
    }

    let rrRatio: number | undefined;
    let rrLabel: string | undefined = trade.risk_reward;
    if (
        entryPrice > 0 &&
        stopLoss !== undefined &&
        takeProfit !== undefined
    ) {
        const riskDist = Math.abs(entryPrice - stopLoss);
        const rewardDist = Math.abs(takeProfit - entryPrice);
        if (riskDist > 0 && rewardDist > 0) {
            rrRatio = Number((rewardDist / riskDist).toFixed(2));
            rrLabel = `1:${rrRatio.toFixed(1)}`;
        }
    }

    return {
        entryPrice,
        quantity,
        stopLoss,
        takeProfit,
        currentPrice: refPrice > 0 ? refPrice : undefined,
        floatingPnl,
        floatingRoiPct,
        slRiskAmount,
        tpTargetAmount,
        rrRatio,
        rrLabel
    };
}

/**
 * Formats an instrument price cleanly according to its magnitude (FX 4 dec, large indices 2 dec).
 */
export function formatInstrumentPrice(price?: number | null): string {
    if (price === null || price === undefined || !Number.isFinite(price)) {
        return '—';
    }
    const abs = Math.abs(price);
    const decimals = abs === 0 ? 2 : abs < 0.1 ? 5 : abs < 5 ? 4 : 2;
    return price.toLocaleString('it-IT', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: true
    });
}

// Lazily cached lookup map of baseline reference prices across all ATLAS assets & country hubs
let referencePriceCache: Record<string, number> | null = null;

function getReferencePriceMap(): Record<string, number> {
    if (referencePriceCache) return referencePriceCache;
    const map: Record<string, number> = {};

    try {
        const globalAssets = buildGlobalBaselineAssets();
        for (const a of globalAssets) {
            const key = a.symbol.toUpperCase();
            map[key] = a.price;
            map[key.replace('/', '')] = a.price;
            if (key.includes('/USD')) {
                map[key.replace('/USD', '')] = a.price;
            }
        }
        for (const hub of GLOBAL_HUBS) {
            const idxSym = hub.primaryIndex.symbol.toUpperCase();
            map[idxSym] = hub.primaryIndex.basePrice;
            const fxSym = hub.fxPairLabel.toUpperCase();
            map[fxSym] = hub.fxBaseRate;
            map[fxSym.replace('/', '')] = hub.fxBaseRate;
            for (const s of hub.topStocks) {
                map[s.symbol.toUpperCase()] = s.basePrice;
            }
        }
    } catch {
        // Safe fallback
    }

    referencePriceCache = map;
    return map;
}

/**
 * Resolves a live reference price for any symbol (from Binance WS overrides or ATLAS catalog).
 */
export function resolveLiveReferencePrice(
    symbol: string,
    wsPrices: Record<string, number>,
    fallbackEntry?: number
): number | undefined {
    const clean = symbol.trim().toUpperCase();
    const compact = clean.replace('/', '').replace('USDT', '').replace('USD', '');

    if (wsPrices[clean] && wsPrices[clean] > 0) return wsPrices[clean];
    if (wsPrices[compact] && wsPrices[compact] > 0) return wsPrices[compact];

    const refMap = getReferencePriceMap();
    if (refMap[clean] && refMap[clean] > 0) return refMap[clean];
    if (refMap[clean.replace('/', '')] && refMap[clean.replace('/', '')] > 0) {
        return refMap[clean.replace('/', '')];
    }
    if (refMap[compact] && refMap[compact] > 0) return refMap[compact];

    if (fallbackEntry !== undefined && Number.isFinite(fallbackEntry) && fallbackEntry > 0) {
        return fallbackEntry;
    }
    return undefined;
}
