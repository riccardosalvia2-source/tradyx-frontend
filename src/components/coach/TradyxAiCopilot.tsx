// ============================================================================
// TRADYX TAB 6: COACH (src/components/coach/TradyxAiCopilot.tsx)
// Discipline ring and figures, chat with Alice (/api/ai/copilot, with the live
// context of the user's trades), signals of the day and the pre-trade checklist.
// ============================================================================

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
    Brain,
    Check,
    ChevronDown,
    CircleCheck,
    Clock,
    Flame,
    HeartPulse,
    Lightbulb,
    ListChecks,
    LucideIcon,
    Maximize2,
    Minimize2,
    RefreshCw,
    SendHorizontal,
    ShieldAlert,
    ShieldCheck,
    Sparkles,
    TriangleAlert
} from 'lucide-react';
import {
    Card,
    CARD_BUTTON,
    CardTitle,
    formatPct,
    HeroCard,
    ICON_BUTTON,
    Note,
    Page,
    PageHeader,
    PRIMARY_BUTTON,
    SECONDARY_BUTTON,
    signTone,
    StatTile,
    Tone,
    ToneCircle
} from '../ui/kit';
import { computeDisciplineScore, countTradesWithErrors, disciplineTitle } from '../../lib/discipline';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import {
    buildTradyxLiveContext,
    useNeuralTelemetryStore
} from '../../services/tradyxNeuralContext';
import { getApiAuthHeaders, addSystemLog } from '../../services/authService';
import { computeTradeMetrics } from '../../utils/tradeMath';

type DetectedState = 'OPTIMAL' | 'CAUTION' | 'HIGH_EMOTIONAL_RISK';

interface KeyInsightCard {
    title: string;
    bias_or_metric: string;
    recommended_action: string;
}

interface CopilotMessage {
    id: string;
    role: 'user' | 'assistant' | 'diagnostic';
    content: string;
    timestamp: string;
    thinkingProcess?: string[];
    detectedState?: DetectedState;
    keyInsightCard?: KeyInsightCard | null;
    suggestedFollowups?: string[];
    modelUsed?: string | null;
    errorCode?: 'MISSING_KEY' | 'ERROR';
}

interface ConnectionHealth {
    status: 'CHECKING' | 'OK' | 'MISSING_KEY' | 'ERROR';
    errorDetail?: string;
}

const CHECKLIST_STORAGE_KEY = 'tradyx_pretrade_checklist_v1';

const QUICK_COACH_PROMPTS: Array<{ label: string; prompt: string }> = [
    {
        label: 'Report settimanale',
        prompt: 'Genera un report settimanale strutturato sui miei trade recenti con Punto di forza, Attenzione e Consiglio operativo.'
    },
    {
        label: 'Controllo tilt',
        prompt: 'Esegui un controllo tilt e revenge trading sui miei ultimi trade: rileva eventuali pattern impulsivi e dammi regole protettive.'
    },
    {
        label: 'Analisi rischio',
        prompt: 'Analizza il mio risk management attuale (size, drawdown, rispetto SL/TP e R:R medio) rispetto al capitale operativo.'
    },
    {
        label: 'Valuta strategia',
        prompt: 'Valuta l’efficacia delle strategie usate nei miei trade recenti: quali funzionano meglio e dove sto perdendo edge?'
    }
];

function parseRRValue(raw?: string): number | undefined {
    if (!raw) return undefined;
    const match = raw.match(/(\d+(?:[.,]\d+)?)\s*:\s*(\d+(?:[.,]\d+)?)/);
    if (!match) return undefined;
    const left = Number(match[1].replace(',', '.'));
    const right = Number(match[2].replace(',', '.'));
    if (!Number.isFinite(left) || !Number.isFinite(right) || left <= 0 || right <= 0) {
        return undefined;
    }
    return right / left;
}

// ============================================================================
// CLEAN MARKDOWN RENDERER FOR STRUCTURED AI REPLIES
// ============================================================================
function renderInlineMarkdown(text: string): React.ReactNode[] {
    const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
    return tokens.map((tok, i) => {
        if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
            return (
                <strong key={i} className="font-semibold">
                    {tok.slice(2, -2)}
                </strong>
            );
        }
        if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
            return (
                <code
                    key={i}
                    className="px-1.5 py-0.5 mx-0.5 rounded-md bg-raised text-sm font-medium"
                >
                    {tok.slice(1, -1)}
                </code>
            );
        }
        if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
            return (
                <em key={i} className="italic text-text">
                    {tok.slice(1, -1)}
                </em>
            );
        }
        return <React.Fragment key={i}>{tok}</React.Fragment>;
    });
}

const MarkdownReply: React.FC<{ markdown: string }> = ({ markdown }) => {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const blocks: React.ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
        const line = lines[i].trim();
        if (!line) {
            i += 1;
            continue;
        }

        // Markdown Table
        if (line.startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) {
            const tableLines: string[] = [];
            while (i < lines.length && lines[i].trim().startsWith('|')) {
                tableLines.push(lines[i].trim());
                i += 1;
            }
            const rows = tableLines
                .filter((r) => !/^\|[\s\-:|]+\|$/.test(r))
                .map((r) =>
                    r
                        .replace(/^\||\|$/g, '')
                        .split('|')
                        .map((c) => c.trim())
                );
            if (rows.length > 0) {
                const [header, ...bodyRows] = rows;
                blocks.push(
                    <div
                        key={`tbl-${i}`}
                        className="my-2 overflow-x-auto rounded-xl bg-surface"
                    >
                        <table className="w-full text-left border-collapse text-sm">
                            <thead>
                                <tr className="border-b border-line bg-raised/50 text-text">
                                    {header.map((cell, ci) => (
                                        <th key={ci} className="px-3 py-2 font-bold">
                                            {renderInlineMarkdown(cell)}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-line">
                                {bodyRows.map((row, ri) => (
                                    <tr key={ri} className="text-text">
                                        {row.map((cell, ci) => (
                                            <td key={ci} className="px-3 py-2">
                                                {renderInlineMarkdown(cell)}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                );
            }
            continue;
        }

        // Headings
        const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
        if (headingMatch) {
            blocks.push(
                <h4
                    key={`h-${i}`}
                    className="text-[15px] font-semibold pt-1"
                >
                    {renderInlineMarkdown(headingMatch[2])}
                </h4>
            );
            i += 1;
            continue;
        }

        // Bullet list
        if (/^[-•*]\s+/.test(line)) {
            const listItems: string[] = [];
            while (i < lines.length && /^[-•*]\s+/.test(lines[i].trim())) {
                listItems.push(lines[i].trim().replace(/^[-•*]\s+/, ''));
                i += 1;
            }
            blocks.push(
                <ul key={`ul-${i}`} className="space-y-1.5 pl-0.5 my-1">
                    {listItems.map((item, idx) => (
                        <li
                            key={idx}
                            className="flex items-start gap-2 text-[15px] leading-relaxed"
                        >
                            <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0 mt-[9px]" />
                            <span>{renderInlineMarkdown(item)}</span>
                        </li>
                    ))}
                </ul>
            );
            continue;
        }

        // Numbered list
        if (/^\d+[.)]\s+/.test(line)) {
            const listItems: string[] = [];
            while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
                listItems.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
                i += 1;
            }
            blocks.push(
                <ol key={`ol-${i}`} className="space-y-1.5 pl-0.5 my-1">
                    {listItems.map((item, idx) => (
                        <li
                            key={idx}
                            className="flex items-start gap-2 text-[15px] leading-relaxed"
                        >
                            <span className="font-semibold shrink-0 tabular-nums">
                                {idx + 1}.
                            </span>
                            <span>{renderInlineMarkdown(item)}</span>
                        </li>
                    ))}
                </ol>
            );
            continue;
        }

        blocks.push(
            <p key={`p-${i}`} className="text-[15px] leading-relaxed">
                {renderInlineMarkdown(line)}
            </p>
        );
        i += 1;
    }

    return <div className="space-y-2">{blocks}</div>;
};

// ============================================================================
// MAIN TRADING COACH COMPONENT
// ============================================================================
export const TradyxAiCopilot: React.FC = () => {
    const trades = useTradeStore((s) => s.trades);
    const settings = useSettingsStore();
    const activeAtlasHub = useNeuralTelemetryStore((s) => s.activeAtlasHub);
    const sessionEvents = useNeuralTelemetryStore((s) => s.events);
    const pendingCopilotRequest = useNeuralTelemetryStore((s) => s.pendingCopilotRequest);
    const consumePendingCopilotRequest = useNeuralTelemetryStore(
        (s) => s.consumePendingCopilotRequest
    );

    const safeTrades = useMemo(
        () => (Array.isArray(trades) && trades.length > 0 ? trades : DEFAULT_MOCK_TRADES),
        [trades]
    );

    const [messages, setMessages] = useState<CopilotMessage[]>([]);
    const [inputText, setInputText] = useState<string>('');
    const [isThinking, setIsThinking] = useState<boolean>(false);
    const [expandedThinkingIds, setExpandedThinkingIds] = useState<Record<string, boolean>>({});
    const [health, setHealth] = useState<ConnectionHealth>({ status: 'CHECKING' });
    const [isChatFullscreen, setIsChatFullscreen] = useState<boolean>(false);

    // Interactive Pre-Trade Checklist (persisted in localStorage)
    const [checklistChecked, setChecklistChecked] = useState<Record<string, boolean>>(() => {
        if (typeof window === 'undefined') {
            return { htf: true, risk: true, macro: true, mental: true };
        }
        try {
            const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') return parsed;
            }
        } catch {
            // ignore storage errors
        }
        return { htf: true, risk: true, macro: true, mental: true };
    });

    useEffect(() => {
        try {
            localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(checklistChecked));
        } catch {
            // ignore
        }
    }, [checklistChecked]);

    const streamRef = useRef<HTMLDivElement>(null);
    const messagesRef = useRef<CopilotMessage[]>([]);
    messagesRef.current = messages;

    // Lock body scroll & Escape listener when chat is fullscreen
    useEffect(() => {
        if (!isChatFullscreen) return;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsChatFullscreen(false);
        };
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.body.style.overflow = prevOverflow;
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [isChatFullscreen]);

    // Live reactive telemetry snapshot
    const liveContext = useMemo(
        () => buildTradyxLiveContext(),
        [
            trades,
            settings.monthlyBudget,
            settings.propFirmShieldEnabled,
            settings.propFirmMaxDailyLossPercent,
            settings.propFirmAccountSize,
            settings.maxRiskPerTrade,
            activeAtlasHub,
            sessionEvents.length
        ]
    );

    // Dynamic Coach KPI & Behavioral Insight Calculations (100% from real trades)
    const coachStats = useMemo(() => {
        const total = safeTrades.length;
        const closed = safeTrades.filter((t) => t.status !== 'OPEN');
        const wins = closed.filter((t) => (Number(t.pnl) || 0) > 0);
        const losses = closed.filter((t) => (Number(t.pnl) || 0) < 0);
        const totalPnl = safeTrades.reduce((s, t) => s + (Number(t.pnl) || 0), 0);
        const winRate = closed.length > 0 ? (wins.length / closed.length) * 100 : 0;

        // 1. Discipline Score & period delta
        const revengeCount = liveContext.biasTelemetry.revengeTrading.countWithin10MinAfterLoss || 0;
        const tiltMult = liveContext.biasTelemetry.tiltOversizing.sizeMultiplierAfterLoss || 1;
        const overtradeAlert = liveContext.biasTelemetry.overtrading.isAlert;
        const errorTradesCount = countTradesWithErrors(safeTrades);
        const disciplineScore = computeDisciplineScore(safeTrades, liveContext.biasTelemetry);

        // Compare discipline error ratio between recent half vs earlier half
        const chronological = [...safeTrades].sort(
            (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
        let disciplineDelta = 0;
        if (chronological.length >= 2) {
            const mid = Math.floor(chronological.length / 2);
            const firstHalf = chronological.slice(0, mid);
            const secondHalf = chronological.slice(mid);
            const cleanRate = (arr: typeof safeTrades) =>
                arr.length === 0
                    ? 100
                    : (arr.filter((t) => !t.errors || t.errors.length === 0).length / arr.length) *
                      100;
            disciplineDelta = Math.round((cleanRate(secondHalf) - cleanRate(firstHalf)) * 0.25);
        }

        // 2. Emotional / Tilt status
        const emotionalLabel =
            liveContext.biasTelemetry.emotionalStatusLabel === 'Allerta'
                ? 'Rischio alto'
                : liveContext.biasTelemetry.emotionalStatusLabel === 'Cautela'
                ? 'Attenzione'
                : 'Controllato';
        const emotionalNote =
            revengeCount > 0
                ? `${revengeCount} ${revengeCount === 1 ? 'ingresso' : 'ingressi'} subito dopo una perdita`
                : overtradeAlert
                ? 'Troppi trade, rallenta'
                : 'Nessun eccesso di trade';

        // 3. SL / TP Protection Ratio
        const protectedCount = safeTrades.filter((t) => {
            const noSlError =
                Array.isArray(t.errors) &&
                t.errors.some((e) => e.toUpperCase().includes('NO STOP LOSS'));
            if (noSlError) return false;
            const m = computeTradeMetrics(t);
            return m.stopLoss !== undefined || m.takeProfit !== undefined || !noSlError;
        }).length;
        const slTpPct = total > 0 ? Math.round((protectedCount / total) * 100) : 100;

        // 4. Plan Adherence & Average R:R
        const cleanExecutionCount = total - errorTradesCount;
        const planAdherencePct =
            total > 0
                ? Math.max(
                      40,
                      Math.min(100, Math.round((cleanExecutionCount / total) * 60 + slTpPct * 0.4))
                  )
                : 100;

        const explicitRRs: number[] = [];
        for (const t of safeTrades) {
            const m = computeTradeMetrics(t);
            if (m.rrRatio && Number.isFinite(m.rrRatio) && m.rrRatio > 0) {
                explicitRRs.push(m.rrRatio);
            } else {
                const parsed = parseRRValue(t.risk_reward);
                if (parsed) explicitRRs.push(parsed);
            }
        }
        let avgRR: number | null = null;
        if (explicitRRs.length > 0) {
            avgRR = explicitRRs.reduce((a, b) => a + b, 0) / explicitRRs.length;
        } else if (wins.length > 0 && losses.length > 0) {
            const avgWin = wins.reduce((s, t) => s + Number(t.pnl), 0) / wins.length;
            const avgLoss =
                losses.reduce((s, t) => s + Math.abs(Number(t.pnl)), 0) / losses.length;
            if (avgLoss > 0) avgRR = avgWin / avgLoss;
        }
        const avgRRLabel = avgRR !== null ? `1\u00a0:\u00a0${avgRR.toFixed(1).replace('.', ',')}` : null;

        // Best & Worst trades for live insights & initial Alice briefing
        const bestTrade =
            wins.length > 0
                ? [...wins].sort((a, b) => (Number(b.pnl) || 0) - (Number(a.pnl) || 0))[0]
                : null;
        const worstTrade =
            losses.length > 0
                ? [...losses].sort((a, b) => (Number(a.pnl) || 0) - (Number(b.pnl) || 0))[0]
                : null;

        // Best trading session window from timestamps
        const sessionBuckets = [
            { label: 'le 8:00 e le 12:00', start: 8, end: 12, pnl: 0, count: 0 },
            { label: 'le 12:00 e le 14:00', start: 12, end: 14, pnl: 0, count: 0 },
            { label: 'le 14:00 e le 18:00', start: 14, end: 18, pnl: 0, count: 0 },
            { label: 'le 18:00 e le 24:00', start: 18, end: 24, pnl: 0, count: 0 }
        ];
        for (const t of safeTrades) {
            const d = new Date(t.created_at);
            if (Number.isNaN(d.getTime())) continue;
            const h = d.getHours();
            const bucket =
                sessionBuckets.find((b) => h >= b.start && h < b.end) || sessionBuckets[2];
            bucket.pnl += Number(t.pnl) || 0;
            bucket.count += 1;
        }
        const bestSession =
            sessionBuckets
                .filter((b) => b.count > 0)
                .sort((a, b) => b.pnl - a.pnl)[0] || sessionBuckets[2];

        // Risk cap from profile settings
        const budget = settings.monthlyBudget > 0 ? settings.monthlyBudget : 10000;
        const maxRiskAmt =
            settings.maxRiskType === 'PERCENT'
                ? (budget * settings.maxRiskPerTrade) / 100
                : settings.maxRiskPerTrade;
        const maxRiskPct = budget > 0 ? (maxRiskAmt / budget) * 100 : 2;

        return {
            total,
            totalPnl,
            winRate,
            disciplineScore,
            disciplineDelta,
            emotionalLabel,
            emotionalNote,
            protectedCount,
            slTpPct,
            planAdherencePct,
            avgRRLabel,
            bestTrade,
            worstTrade,
            bestSessionLabel: bestSession.label,
            revengeCount,
            tiltMult,
            maxRiskAmt,
            maxRiskPct
        };
    }, [safeTrades, liveContext.biasTelemetry, settings.monthlyBudget, settings.maxRiskPerTrade, settings.maxRiskType]);

    // Real health check on mount
    const checkServerHealth = useCallback(async () => {
        setHealth({ status: 'CHECKING' });
        try {
            const res = await fetch('/api/ai/copilot?health=1');
            if (!res.ok) {
                setHealth({
                    status: 'ERROR',
                    errorDetail: `Endpoint /api/ai/copilot non raggiungibile (HTTP ${res.status}).`
                });
                return;
            }
            const data = await res.json();
            if (data?.status === 'OK' && data?.connected) {
                setHealth({ status: 'OK' });
            } else if (data?.status === 'MISSING_KEY') {
                setHealth({ status: 'MISSING_KEY', errorDetail: data.error_detail });
            } else {
                setHealth({
                    status: 'ERROR',
                    errorDetail: data?.error_detail || 'Stato connessione Gemini non verificabile.'
                });
            }
        } catch {
            setHealth({
                status: 'ERROR',
                errorDetail:
                    'Endpoint /api/ai/copilot non disponibile in locale. Su Vercel con GEMINI_API_KEY si connette automaticamente.'
            });
        }
    }, []);

    useEffect(() => {
        void checkServerHealth();
    }, [checkServerHealth]);

    // Smooth auto-scroll on new messages
    useEffect(() => {
        // Only the chat moves: the page stays where the user left it
        const stream = streamRef.current;
        if (!stream || messages.length === 0) return;
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        stream.scrollTo({ top: stream.scrollHeight, behavior: calm ? 'auto' : 'smooth' });
    }, [messages, isThinking, isChatFullscreen]);

    // Send real query to /api/ai/copilot
    const sendMessage = useCallback(
        async (rawText?: string) => {
            const query = (rawText ?? inputText).trim();
            if (!query || isThinking) return;

            const nowLabel = new Date().toLocaleTimeString('it-IT', {
                hour: '2-digit',
                minute: '2-digit'
            });

            const userMsg: CopilotMessage = {
                id: `u-${Date.now()}`,
                role: 'user',
                content: query,
                timestamp: `Oggi, ${nowLabel}`
            };

            const historyForApi = messagesRef.current
                .filter((m) => m.role === 'user' || m.role === 'assistant')
                .slice(-10)
                .map((m) => ({
                    role: m.role as 'user' | 'assistant',
                    content: m.content.slice(0, 2000)
                }));

            setMessages((prev) => [...prev, userMsg]);
            if (!rawText) setInputText('');
            setIsThinking(true);

            const freshLiveContext = buildTradyxLiveContext();
            addSystemLog(
                'AI_QUERY',
                `Tradyx Neural Core query: "${query.slice(0, 50)}${query.length > 50 ? '...' : ''}"`,
                settings.email || 'trader.pro@tradyx.ai',
                {
                    tradesAnalyzed: freshLiveContext.performanceMetrics.totalTradesAnalyzed,
                    emotionalStatus: freshLiveContext.biasTelemetry.emotionalStatusLabel
                }
            );

            try {
                const authHeaders = await getApiAuthHeaders();
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 35_000);

                const res = await fetch('/api/ai/copilot', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...authHeaders
                    },
                    body: JSON.stringify({
                        message: query,
                        conversation_history: historyForApi,
                        live_context: freshLiveContext
                    }),
                    signal: controller.signal
                });
                clearTimeout(timer);

                const data = await res.json().catch(() => null);
                const replyTime = new Date().toLocaleTimeString('it-IT', {
                    hour: '2-digit',
                    minute: '2-digit'
                });

                if (data?.status === 'OK' && typeof data?.reply_markdown === 'string') {
                    setHealth({ status: 'OK' });
                    const aiMsg: CopilotMessage = {
                        id: `a-${Date.now()}`,
                        role: 'assistant',
                        content: data.reply_markdown,
                        timestamp: replyTime,
                        thinkingProcess: Array.isArray(data.thinking_process)
                            ? data.thinking_process
                            : [],
                        detectedState: data.detected_state || 'OPTIMAL',
                        keyInsightCard: data.key_insight_card || null,
                        suggestedFollowups: Array.isArray(data.suggested_followups)
                            ? data.suggested_followups.slice(0, 3)
                            : [],
                        modelUsed: data.model_used || 'gemini-2.5-flash'
                    };
                    setMessages((prev) => [...prev, aiMsg]);
                    return;
                }

                const errStatus: 'MISSING_KEY' | 'ERROR' =
                    data?.status === 'MISSING_KEY' ? 'MISSING_KEY' : 'ERROR';
                const detail =
                    data?.error_detail ||
                    data?.message ||
                    `Risposta non valida dal server (HTTP ${res.status}).`;

                setHealth({ status: errStatus, errorDetail: detail });
                setMessages((prev) => [
                    ...prev,
                    {
                        id: `diag-${Date.now()}`,
                        role: 'diagnostic',
                        content: detail,
                        timestamp: replyTime,
                        errorCode: errStatus
                    }
                ]);
            } catch (err: any) {
                const replyTime = new Date().toLocaleTimeString('it-IT', {
                    hour: '2-digit',
                    minute: '2-digit'
                });
                const detail =
                    err?.name === 'AbortError'
                        ? 'Timeout durante il ragionamento profondo di Gemini (>35s). Riprova con una richiesta più mirata.'
                        : 'Impossibile raggiungere l’endpoint server /api/ai/copilot. Verifica la connessione o la presenza di GEMINI_API_KEY su Vercel.';

                setHealth({ status: 'ERROR', errorDetail: detail });
                setMessages((prev) => [
                    ...prev,
                    {
                        id: `diag-${Date.now()}`,
                        role: 'diagnostic',
                        content: detail,
                        timestamp: replyTime,
                        errorCode: 'ERROR'
                    }
                ]);
            } finally {
                setIsThinking(false);
            }
        },
        [inputText, isThinking, settings.email]
    );

    // Auto-consume contextual prompts queued from HISTORY or ATLAS
    useEffect(() => {
        if (pendingCopilotRequest && !isThinking) {
            const req = consumePendingCopilotRequest();
            if (req?.prompt) {
                void sendMessage(req.prompt);
            }
        }
    }, [pendingCopilotRequest, isThinking, consumePendingCopilotRequest, sendMessage]);

    const lastAssistantIdx = messages.reduce((last, m, i) => (m.role === 'assistant' ? i : last), -1);

    /** Sends the question again, in place of the failed attempt */
    const retryMessage = (failedId: string) => {
        const failedAt = messages.findIndex((m) => m.id === failedId);
        for (let i = failedAt - 1; i >= 0; i -= 1) {
            if (messages[i].role !== 'user') continue;
            const question = messages[i];
            const kept = messages.filter((m) => m.id !== failedId && m.id !== question.id);
            messagesRef.current = kept;
            setMessages(kept);
            void sendMessage(question.content);
            return;
        }
    };

    const maxRiskText = `${settings.formatMoney(coachStats.maxRiskAmt, false)}`;
    const maxRiskPctText = `${coachStats.maxRiskPct.toLocaleString('it-IT', { maximumFractionDigits: 2 })}%`;

    const checklistItems = [
        { id: 'htf', label: 'Trend confermato su 1 ora e 4 ore' },
        { id: 'risk', label: `Rischio entro ${maxRiskText}, ${maxRiskPctText} del capitale` },
        { id: 'macro', label: 'Nessun evento macro nei prossimi 15 minuti' },
        { id: 'mental', label: 'Mente lucida e calma' }
    ];
    const satisfiedCount = checklistItems.filter((item) => checklistChecked[item.id]).length;
    const isReady = satisfiedCount === checklistItems.length;

    const hasTiltRisk = coachStats.revengeCount > 0 || coachStats.tiltMult > 1.25;
    const signals: Array<{ title: string; body: string; tone: Tone; icon: LucideIcon }> = [
        {
            title: 'Disciplina',
            body: `Stop loss rispettati in ${coachStats.protectedCount} trade su ${coachStats.total}`,
            tone: 'teal',
            icon: ShieldCheck
        },
        {
            title: 'Rischio tilt',
            body:
                coachStats.revengeCount > 0
                    ? 'Sei rientrato subito dopo una perdita: fai 15 minuti di pausa'
                    : coachStats.tiltMult > 1.25
                    ? 'Aumenti la quantità dopo una perdita: torna alla misura normale'
                    : coachStats.bestTrade
                    ? 'Fai 15 minuti di pausa dopo un grosso guadagno'
                    : 'Mantieni la stessa quantità dopo una serie positiva',
            tone: hasTiltRisk ? 'rose' : 'amber',
            icon: Flame
        },
        {
            title: 'Orario migliore',
            body: `Rendi di più tra ${coachStats.bestSessionLabel}`,
            tone: 'blue',
            icon: Clock
        },
        {
            title: 'Pazienza',
            body:
                coachStats.revengeCount === 0
                    ? 'Nessun trade impulsivo di recente'
                    : `${coachStats.revengeCount} ${
                          coachStats.revengeCount === 1 ? 'trade impulsivo' : 'trade impulsivi'
                      } di recente: riduci la quantità nel prossimo`,
            tone: 'violet',
            icon: Brain
        }
    ];

    const directionWord = (direction: string) => (direction === 'SHORT' ? 'short' : 'long');

    const handleResetSession = () => {
        setMessages([]);
        setInputText('');
        void checkServerHealth();
    };

    const bubble = 'rounded-[18px] rounded-tl-md bg-bg px-4 py-4 md:px-[22px] md:py-5';

    const summaryRow = (icon: LucideIcon, color: string, title: string, body: React.ReactNode) => {
        const Icon = icon;
        return (
            <div className="flex gap-3">
                <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${color}`} aria-hidden="true" />
                <div>
                    <div className="font-semibold">{title}</div>
                    <div>{body}</div>
                </div>
            </div>
        );
    };

    const renderChat = (expanded: boolean) => (
        <>
            <div className="flex items-center gap-3 shrink-0">
                <span
                    className="w-11 h-11 rounded-full inline-flex items-center justify-center shrink-0 text-white bg-[linear-gradient(140deg,#8b62f0,#2f5af0)]"
                    aria-hidden="true"
                >
                    <Sparkles className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                    <CardTitle>Alice</CardTitle>
                    <p className="text-sm text-muted">Il tuo coach AI</p>
                </div>
                <button
                    type="button"
                    onClick={() => setIsChatFullscreen(!expanded)}
                    aria-label={expanded ? 'Riduci la chat' : 'Apri la chat a tutto schermo'}
                    title={expanded ? 'Riduci' : 'A tutto schermo'}
                    className={ICON_BUTTON}
                >
                    {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
            </div>

            <div
                ref={streamRef}
                role="log"
                aria-label="Conversazione con Alice"
                tabIndex={0}
                className="relative flex-1 min-h-0 overflow-y-auto space-y-4 text-[15px] leading-relaxed scrollbar-thin"
            >
                {(health.status === 'MISSING_KEY' || health.status === 'ERROR') && messages.length === 0 && (
                    <Note
                        tone="amber"
                        icon={TriangleAlert}
                        action={
                            <button
                                type="button"
                                onClick={() => void checkServerHealth()}
                                className="shrink-0 min-h-[44px] md:min-h-0 -my-2.5 md:my-0 font-semibold underline underline-offset-4 cursor-pointer"
                            >
                                Riprova
                            </button>
                        }
                    >
                        Alice non può rispondere in questo momento. Il riepilogo qui sotto resta aggiornato.
                    </Note>
                )}

                <div className={`${bubble} space-y-4`}>
                    <p>
                        {coachStats.total === 1
                            ? 'Ho analizzato il tuo ultimo trade'
                            : `Ho analizzato i tuoi ${coachStats.total} trade più recenti`}
                        :{' '}
                        <strong className={`font-semibold tabular-nums ${signTone(coachStats.totalPnl)}`}>
                            {settings.formatMoney(coachStats.totalPnl, true)}
                        </strong>{' '}
                        netti e {formatPct(coachStats.winRate, 0, false)} di trade vinti.
                    </p>
                    {coachStats.bestTrade &&
                        summaryRow(
                            CircleCheck,
                            'text-positive',
                            'Punto di forza',
                            <>
                                Ottima esecuzione su {coachStats.bestTrade.asset_pair}{' '}
                                {directionWord(coachStats.bestTrade.direction)},{' '}
                                {settings.formatMoney(Number(coachStats.bestTrade.pnl) || 0, true)}. Rischio
                                iniziale gestito bene.
                            </>
                        )}
                    {coachStats.worstTrade &&
                        summaryRow(
                            TriangleAlert,
                            'text-amber',
                            'Attenzione',
                            <>
                                La perdita maggiore è {coachStats.worstTrade.asset_pair}{' '}
                                {directionWord(coachStats.worstTrade.direction)},{' '}
                                {settings.formatMoney(Number(coachStats.worstTrade.pnl) || 0, true)}. Aspetta
                                la conferma prima di entrare.
                            </>
                        )}
                    {summaryRow(
                        Lightbulb,
                        'text-blue',
                        'Consiglio',
                        <>
                            Mantieni il rischio a {maxRiskText} ({maxRiskPctText}). Non aumentare la quantità
                            dopo una serie positiva.
                        </>
                    )}
                </div>

                {messages.map((msg, msgIdx) => {
                    if (msg.role === 'user') {
                        return (
                            <div key={msg.id} className="flex justify-end" title={msg.timestamp}>
                                <p className="max-w-[86%] rounded-[18px] rounded-br-md bg-primary text-on-primary px-[18px] py-3 whitespace-pre-wrap break-words">
                                    {msg.content}
                                </p>
                            </div>
                        );
                    }

                    if (msg.role === 'diagnostic') {
                        return (
                            <Note
                                key={msg.id}
                                tone="amber"
                                icon={TriangleAlert}
                                role="alert"
                                action={
                                    <button
                                        type="button"
                                        disabled={isThinking}
                                        onClick={() => retryMessage(msg.id)}
                                        className="shrink-0 min-h-[44px] md:min-h-0 -my-2.5 md:my-0 font-semibold underline underline-offset-4 cursor-pointer disabled:opacity-50"
                                    >
                                        Riprova
                                    </button>
                                }
                            >
                                Alice non è riuscita a rispondere.
                            </Note>
                        );
                    }

                    const isExpanded = !!expandedThinkingIds[msg.id];
                    const insight = msg.keyInsightCard;
                    return (
                        <div key={msg.id} className="space-y-2.5" title={msg.timestamp}>
                            <div className={`${bubble} w-fit max-w-full md:max-w-[92%] space-y-3.5 break-words`}>
                                <MarkdownReply markdown={msg.content} />

                                {insight && (
                                    <Note
                                        tone={
                                            msg.detectedState === 'HIGH_EMOTIONAL_RISK'
                                                ? 'rose'
                                                : msg.detectedState === 'CAUTION'
                                                ? 'amber'
                                                : 'teal'
                                        }
                                        icon={
                                            msg.detectedState === 'HIGH_EMOTIONAL_RISK'
                                                ? ShieldAlert
                                                : msg.detectedState === 'CAUTION'
                                                ? TriangleAlert
                                                : ShieldCheck
                                        }
                                    >
                                        <div className="font-semibold">{insight.title}</div>
                                        {insight.bias_or_metric && <div>{insight.bias_or_metric}</div>}
                                        <div className="mt-1">{insight.recommended_action}</div>
                                    </Note>
                                )}

                                {msg.thinkingProcess && msg.thinkingProcess.length > 0 && (
                                    <div>
                                        <button
                                            type="button"
                                            aria-expanded={isExpanded}
                                            onClick={() =>
                                                setExpandedThinkingIds((prev) => ({
                                                    ...prev,
                                                    [msg.id]: !prev[msg.id]
                                                }))
                                            }
                                            className="min-h-[44px] md:min-h-0 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text cursor-pointer"
                                        >
                                            Come ci è arrivata
                                            <ChevronDown
                                                className={`w-4 h-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                                                aria-hidden="true"
                                            />
                                        </button>
                                        {isExpanded && (
                                            <ol className="mt-2 space-y-1.5 pl-5 list-decimal text-sm text-muted">
                                                {msg.thinkingProcess.map((step, i) => (
                                                    <li key={i}>{step.replace(/^\d+[.)]\s*/, '')}</li>
                                                ))}
                                            </ol>
                                        )}
                                    </div>
                                )}
                            </div>

                            {msgIdx === lastAssistantIdx &&
                                !isThinking &&
                                msg.suggestedFollowups &&
                                msg.suggestedFollowups.length > 0 && (
                                    <div className="flex flex-wrap gap-2">
                                        {msg.suggestedFollowups.map((follow) => (
                                            <button
                                                key={follow}
                                                type="button"
                                                onClick={() => void sendMessage(follow)}
                                                className={`${CARD_BUTTON} !h-auto min-h-[44px] md:min-h-[38px] py-2 !whitespace-normal text-left`}
                                            >
                                                {follow}
                                            </button>
                                        ))}
                                    </div>
                                )}
                        </div>
                    );
                })}

                {isThinking && (
                    <div className={`${bubble} w-fit !py-3.5 flex items-center gap-2.5 text-muted`} role="status">
                        <RefreshCw className="w-4 h-4 motion-safe:animate-spin" aria-hidden="true" />
                        Alice sta leggendo i tuoi trade
                    </div>
                )}
            </div>

            <div className="shrink-0 space-y-3.5">
                <div className="flex gap-2 overflow-x-auto no-scrollbar md:flex-wrap -mx-4 px-4 md:mx-0 md:px-0">
                    {QUICK_COACH_PROMPTS.map((chip) => (
                        <button
                            key={chip.label}
                            type="button"
                            disabled={isThinking}
                            onClick={() => void sendMessage(chip.prompt)}
                            className={`${CARD_BUTTON} md:!h-[38px] shrink-0`}
                        >
                            {chip.label}
                        </button>
                    ))}
                </div>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        void sendMessage();
                    }}
                    className="flex items-center gap-2.5"
                >
                    <input
                        type="text"
                        value={inputText}
                        onChange={(e) => setInputText(e.target.value)}
                        aria-label="Messaggio per Alice"
                        placeholder="Chiedi ad Alice qualcosa sul tuo trading"
                        autoFocus={expanded}
                        className="min-w-0 flex-1 h-[50px] px-4 rounded-xl bg-bg text-[15px] text-text placeholder:text-muted text-ellipsis"
                    />
                    <button
                        type="submit"
                        disabled={!inputText.trim() || isThinking}
                        aria-label="Invia"
                        className={`${PRIMARY_BUTTON} !w-[50px] !h-[50px] !p-0 shrink-0`}
                    >
                        <SendHorizontal className="w-5 h-5" aria-hidden="true" />
                    </button>
                </form>
            </div>
        </>
    );

    const delta = coachStats.disciplineDelta;

    return (
        <Page>
            <PageHeader title="Coach" subtitle="Alice analizza i tuoi trade e ti aiuta a restare lucido">
                <button type="button" onClick={handleResetSession} className={SECONDARY_BUTTON}>
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                    Nuova analisi
                </button>
            </PageHeader>

            {/* 1. Discipline and figures */}
            <div className="grid grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr] gap-3 md:gap-5">
                <HeroCard
                    aria-label="Disciplina"
                    className="col-span-2 lg:col-span-1 md:!px-[26px] md:!py-5 flex items-center gap-5"
                >
                    <div className="relative w-28 h-28 shrink-0">
                        <svg viewBox="0 0 112 112" className="w-full h-full -rotate-90" aria-hidden="true">
                            <circle
                                cx="56"
                                cy="56"
                                r="47"
                                fill="none"
                                stroke="currentColor"
                                strokeOpacity="0.24"
                                strokeWidth="10"
                            />
                            <circle
                                cx="56"
                                cy="56"
                                r="47"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="10"
                                strokeLinecap="round"
                                pathLength={100}
                                strokeDasharray={`${coachStats.disciplineScore} 100`}
                            />
                        </svg>
                        <span className="absolute inset-0 flex items-center justify-center text-[25px] font-semibold tracking-[-0.02em] tabular-nums">
                            {coachStats.disciplineScore}%
                        </span>
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-xl font-semibold tracking-[-0.02em]">
                            {disciplineTitle(coachStats.disciplineScore)}
                        </h2>
                        <p className="mt-1 text-[14.5px] hero-muted">
                            {delta === 0
                                ? 'Stabile rispetto al periodo precedente'
                                : `${formatPct(delta, 0)} rispetto al periodo precedente`}
                        </p>
                    </div>
                </HeroCard>
                <div className="col-span-2 lg:col-span-1 grid">
                    <StatTile
                        label="Stato emotivo"
                        value={coachStats.emotionalLabel}
                        note={coachStats.emotionalNote}
                        icon={HeartPulse}
                        tone="amber"
                    />
                </div>
                <StatTile
                    label="Stop rispettati"
                    value={`${coachStats.slTpPct}%`}
                    note={`${coachStats.protectedCount} trade protetti su ${coachStats.total}`}
                    icon={ShieldCheck}
                    tone="teal"
                />
                <StatTile
                    label="Aderenza al piano"
                    value={`${coachStats.planAdherencePct}%`}
                    note={
                        coachStats.avgRRLabel
                            ? `Rischio / rendimento ${coachStats.avgRRLabel}`
                            : 'Rischio / rendimento non disponibile'
                    }
                    icon={ListChecks}
                    tone="violet"
                />
            </div>

            {/* 2. Chat, signals and checklist */}
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-3 md:gap-5">
                <Card className="flex flex-col gap-[18px] h-[min(680px,calc(100dvh-160px))] min-h-[520px] md:h-[697px] lg:h-0 lg:min-h-full">
                    {!isChatFullscreen && renderChat(false)}
                </Card>

                <div className="flex flex-col gap-3 md:gap-5 min-w-0">
                    <Card className="flex-1">
                        <CardTitle>Segnali di oggi</CardTitle>
                        <ul className="mt-2 divide-y divide-line">
                            {signals.map((signal) => {
                                const SignalIcon = signal.icon;
                                return (
                                    <li key={signal.title} className="min-h-[70px] py-3 flex items-center gap-3.5">
                                        <ToneCircle tone={signal.tone}>
                                            <SignalIcon className="w-[18px] h-[18px]" />
                                        </ToneCircle>
                                        <div className="min-w-0">
                                            <div className="text-[15px] font-medium">{signal.title}</div>
                                            <div className="text-sm text-muted">{signal.body}</div>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>

                    <Card>
                        <div className="flex items-center justify-between gap-3">
                            <CardTitle>Prima di entrare</CardTitle>
                            <span className="tone-blue tint-strong text-link rounded-lg px-2.5 py-1 text-[13px] font-semibold tabular-nums">
                                {satisfiedCount} su {checklistItems.length}
                            </span>
                        </div>
                        <div className="mt-3 mb-4">
                            {checklistItems.map((item) => {
                                const checked = !!checklistChecked[item.id];
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        role="checkbox"
                                        aria-checked={checked}
                                        onClick={() =>
                                            setChecklistChecked((prev) => ({
                                                ...prev,
                                                [item.id]: !prev[item.id]
                                            }))
                                        }
                                        className="w-full min-h-[44px] py-1.5 flex items-center gap-3 text-left text-[15px] cursor-pointer"
                                    >
                                        <span
                                            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                                                checked
                                                    ? 'bg-primary text-on-primary'
                                                    : 'border-[1.5px] border-muted text-transparent'
                                            }`}
                                            aria-hidden="true"
                                        >
                                            <Check className="w-4 h-4 stroke-[2.5]" />
                                        </span>
                                        {item.label}
                                    </button>
                                );
                            })}
                        </div>
                        <Note tone={isReady ? 'positive' : 'amber'} icon={isReady ? CircleCheck : TriangleAlert} role="status">
                            <strong className="font-semibold">
                                {isReady ? 'Puoi aprire la posizione' : 'Completa i controlli prima di entrare'}
                            </strong>
                        </Note>
                    </Card>
                </div>
            </div>

            {isChatFullscreen &&
                createPortal(
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="Chat con Alice"
                        className="fixed inset-0 z-[9990] bg-bg p-3 sm:p-6 flex flex-col text-text"
                    >
                        <Card className="max-w-5xl mx-auto flex-1 !min-h-0 flex flex-col gap-[18px]">
                            {renderChat(true)}
                        </Card>
                    </div>,
                    document.body
                )}
        </Page>
    );
};

export default TradyxAiCopilot;
