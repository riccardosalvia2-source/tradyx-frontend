export type EmotionalState = 'Calm' | 'Disciplined' | 'Greedy' | 'Anxious' | 'FOMO' | 'Frustrated';
export type PsychologyTag = 'FOMO' | 'FEAR' | 'GREED' | 'CONFIDENCE' | 'NEUTRAL' | 'REVENGE';
export type TradePsychology = PsychologyTag;
export type TradeDirection = 'LONG' | 'SHORT';
export type TradeStatus = 'OPEN' | 'CLOSED';
export type TradeSource = 'ATLAS' | 'MANUAL' | 'VOICE' | 'OCR' | 'TERMINAL';

export interface Trade {
    id: string;
    user_id: string;
    asset_pair: string;
    /** Aliases synchronized with asset_pair for cross-module compatibility */
    symbol?: string;
    asset?: string;
    direction: 'LONG' | 'SHORT';
    /** Alias synchronized with direction */
    type?: 'LONG' | 'SHORT';
    /** Position lifecycle status: OPEN trades compute live floating PnL in HISTORY */
    status?: TradeStatus;
    /** Origin of the trade entry */
    source?: TradeSource;
    strategy?: string;
    entry_price?: number;
    /** Aliases synchronized with entry_price */
    entryPrice?: number;
    entry?: number;
    exit_price?: number;
    position_size: number;
    /** Aliases synchronized with position_size */
    quantity?: number;
    size?: number;
    lots?: number;
    stop_loss?: number;
    /** Aliases synchronized with stop_loss */
    stopLoss?: number;
    sl?: number;
    take_profit?: number;
    /** Aliases synchronized with take_profit */
    takeProfit?: number;
    tp?: number;
    pnl: number;
    roi?: number;
    risk_reward?: string;
    fees?: number;
    emotional_state: EmotionalState;
    psychology?: PsychologyTag;
    errors?: string[];
    notes?: string;
    reasoning?: string;
    created_at: string;
    /** Aliases synchronized with created_at */
    openedAt?: string;
    timestamp?: string;
    closed_at?: string;
    is_deleted?: boolean;
    deleted_at?: string;
}

export interface NewTradeInput {
    user_id: string;
    asset_pair: string;
    symbol?: string;
    asset?: string;
    direction: 'LONG' | 'SHORT';
    type?: 'LONG' | 'SHORT';
    status?: TradeStatus;
    source?: TradeSource;
    strategy?: string;
    entry_price?: number;
    entryPrice?: number;
    entry?: number;
    exit_price?: number;
    position_size: number;
    quantity?: number;
    size?: number;
    lots?: number;
    stop_loss?: number;
    stopLoss?: number;
    sl?: number;
    take_profit?: number;
    takeProfit?: number;
    tp?: number;
    pnl: number;
    roi?: number;
    risk_reward?: string;
    fees?: number;
    emotional_state: EmotionalState;
    psychology?: PsychologyTag;
    errors?: string[];
    notes?: string;
    reasoning?: string;
    openedAt?: string;
    timestamp?: string;
    closed_at?: string;
}
