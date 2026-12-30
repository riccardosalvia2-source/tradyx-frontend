// Balance over time, from the user's trades. Shared by Home and Stats so the two
// sections always draw the same curve.

import { Trade } from '../types/trade';

export type EquityRange = '1D' | '1W' | '1M' | '3M' | '1Y' | 'ALL';

export const EQUITY_RANGES: Array<{
    id: EquityRange;
    label: string;
    name: string;
    days: number | null;
}> = [
    { id: '1D', label: '1G', name: '1 giorno', days: 1 },
    { id: '1W', label: '1S', name: '1 settimana', days: 7 },
    { id: '1M', label: '1M', name: '1 mese', days: 30 },
    { id: '3M', label: '3M', name: '3 mesi', days: 90 },
    { id: '1Y', label: '1A', name: '1 anno', days: 365 },
    { id: 'ALL', label: 'Tutto', name: 'Tutto il periodo', days: null }
];

const DAY_MS = 24 * 60 * 60 * 1000;
/** The opening deposit is shown two days before the first trade, as in the Wallet ledger */
const DEPOSIT_LEAD_MS = 2 * DAY_MS;

export interface EquityCurvePoint {
    time: number;
    date: string;
    equity: number;
    drawdownPct: number;
    asset: string | null;
}

export interface EquityCurve {
    points: EquityCurvePoint[];
    maxDrawdownAmt: number;
    maxDrawdownPct: number;
}

export function formatShortDate(value: string | number): string {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}

export function rangeStart(range: EquityRange, now = Date.now()): number | null {
    const days = EQUITY_RANGES.find((r) => r.id === range)?.days ?? null;
    return days === null ? null : now - days * DAY_MS;
}

const pnlOf = (t: Trade) => Number(t?.pnl) || 0;
const timeOf = (t: Trade) => new Date(t.created_at).getTime();

/** One point for the starting balance, then one after each trade */
export function buildEquityCurve(
    trades: Trade[],
    startingBalance: number,
    startTime?: number | null
): EquityCurve {
    const chronological = [...trades].sort((a, b) => timeOf(a) - timeOf(b));
    if (chronological.length === 0) {
        return { points: [], maxDrawdownAmt: 0, maxDrawdownPct: 0 };
    }

    const start = startTime ?? timeOf(chronological[0]) - DEPOSIT_LEAD_MS;
    const points: EquityCurvePoint[] = [
        {
            time: start,
            date: formatShortDate(start),
            equity: startingBalance,
            drawdownPct: 0,
            asset: null
        }
    ];

    let running = startingBalance;
    let peak = startingBalance;
    let maxDrawdownAmt = 0;
    let maxDrawdownPct = 0;
    for (const t of chronological) {
        running += pnlOf(t);
        peak = Math.max(peak, running);
        const ddAmt = Math.max(0, peak - running);
        const ddPct = peak > 0 ? (ddAmt / peak) * 100 : 0;
        maxDrawdownAmt = Math.max(maxDrawdownAmt, ddAmt);
        maxDrawdownPct = Math.max(maxDrawdownPct, ddPct);
        points.push({
            time: timeOf(t),
            date: formatShortDate(t.created_at),
            equity: running,
            drawdownPct: ddPct,
            asset: t.asset_pair
        });
    }
    return { points, maxDrawdownAmt, maxDrawdownPct };
}

/** Account balance inside a range: it starts from what earlier trades had left */
export function buildBalanceCurve(
    trades: Trade[],
    startingCapital: number,
    range: EquityRange,
    now = Date.now()
): EquityCurve {
    const from = rangeStart(range, now);
    if (from === null) return buildEquityCurve(trades, startingCapital);

    const before = trades.filter((t) => timeOf(t) < from);
    const inside = trades.filter((t) => timeOf(t) >= from);
    const opening = startingCapital + before.reduce((sum, t) => sum + pnlOf(t), 0);
    if (inside.length > 0) return buildEquityCurve(inside, opening, from);

    // No trade in the range: the balance did not move
    return {
        points: [from, now].map((time) => ({
            time,
            date: formatShortDate(time),
            equity: opening,
            drawdownPct: 0,
            asset: null
        })),
        maxDrawdownAmt: 0,
        maxDrawdownPct: 0
    };
}
