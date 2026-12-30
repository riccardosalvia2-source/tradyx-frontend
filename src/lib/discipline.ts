// One discipline score for the whole app (Home and Coach).

import { Trade } from '../types/trade';

export interface DisciplineSignals {
    revengeTrading: { countWithin10MinAfterLoss: number };
    tiltOversizing: { sizeMultiplierAfterLoss: number };
    overtrading: { isAlert: boolean };
}

export const countTradesWithErrors = (trades: Trade[]) =>
    trades.filter((t) => Array.isArray(t.errors) && t.errors.length > 0).length;

export function computeDisciplineScore(trades: Trade[], signals: DisciplineSignals): number {
    const revengeCount = signals.revengeTrading.countWithin10MinAfterLoss || 0;
    const tiltMult = signals.tiltOversizing.sizeMultiplierAfterLoss || 1;
    const errorPenalty =
        trades.length > 0 ? Math.round((countTradesWithErrors(trades) / trades.length) * 18) : 0;
    return Math.max(
        24,
        Math.min(
            98,
            Math.round(
                96 -
                    revengeCount * 12 -
                    (tiltMult > 1.25 ? 12 : 0) -
                    (signals.overtrading.isAlert ? 10 : 0) -
                    Math.min(12, Math.round(errorPenalty * 0.4))
            )
        )
    );
}

export const disciplineTitle = (score: number) =>
    score >= 85 ? 'Disciplina ottima' : score >= 65 ? 'Disciplina buona' : 'Disciplina da ritrovare';

export const disciplineNote = (score: number) =>
    score >= 85
        ? 'Rischio sotto controllo'
        : score >= 65
        ? 'Qualche errore da correggere'
        : 'Rischio alto, rallenta';
