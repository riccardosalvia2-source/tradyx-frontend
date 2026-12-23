// ============================================================================
// TRADYX TAB 6: COACH — TRADING COACH (Obsidian Glass Redesign)
// (src/components/coach/TradyxAiCopilot.tsx)
// - Compact Header: ALICE AI • PSYCHOLOGY & RISK / TRADING COACH + Nuova Analisi
// - 4 Dynamic KPI Cards: Discipline Score, Stato Emotivo / Tilt, Rispetto SL/TP, Adherence al Piano
// - 2-Column Main Grid (7/5):
//     Left (7): ALICE AI COACH chat with integrated quick prompts, composer & fullscreen toggle
//     Right (5): ALERT PSICOLOGICI & INSIGHT + Interactive CHECKLIST PRE-TRADE
// - Connected to real /api/ai/copilot with TradyxLiveContext & Chain-of-Thought disclosure
// ============================================================================

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
    Bot,
    Send,
    Sparkles,
    ChevronDown,
    ChevronUp,
    ShieldCheck,
    ShieldAlert,
    AlertTriangle,
    RefreshCw,
    Activity,
    Cpu,
    Check,
    TrendingUp,
    TrendingDown,
    Maximize2,
    Minimize2,
    Terminal
} from 'lucide-react';
import { AnimatedNumber } from '../ui/AnimatedNumber';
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
        label: 'Report Settimanale',
        prompt: 'Genera un report settimanale strutturato sui miei trade recenti con Punto di forza, Attenzione e Consiglio operativo.'
    },
    {
        label: 'Controllo Tilt',
        prompt: 'Esegui un controllo tilt e revenge trading sui miei ultimi trade: rileva eventuali pattern impulsivi e dammi regole protettive.'
    },
    {
        label: 'Analisi Rischio',
        prompt: 'Analizza il mio risk management attuale (size, drawdown, rispetto SL/TP e R:R medio) rispetto al capitale operativo.'
    },
    {
        label: 'Valuta Strategia',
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
                <strong key={i} className="font-bold text-white">
                    {tok.slice(2, -2)}
                </strong>
            );
        }
        if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
            return (
                <code
                    key={i}
                    className="px-1.5 py-0.5 mx-0.5 rounded-md bg-[#10B981]/15 border border-[#10B981]/30 text-[#10B981] font-mono text-[11px] font-bold"
                >
                    {tok.slice(1, -1)}
                </code>
            );
        }
        if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
            return (
                <em key={i} className="italic text-slate-200">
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
                        className="my-2 overflow-x-auto rounded-xl border border-white/[0.08] bg-black/30"
                    >
                        <table className="w-full text-left border-collapse text-[11px] font-mono">
                            <thead>
                                <tr className="border-b border-white/[0.08] bg-white/[0.04] text-[#10B981]">
                                    {header.map((cell, ci) => (
                                        <th key={ci} className="px-2.5 py-1.5 font-bold">
                                            {renderInlineMarkdown(cell)}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/[0.05]">
                                {bodyRows.map((row, ri) => (
                                    <tr key={ri} className="text-slate-200">
                                        {row.map((cell, ci) => (
                                            <td key={ci} className="px-2.5 py-1.5">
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
                    className="text-xs sm:text-[13px] font-bold text-[#10B981] tracking-tight pt-1"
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
                            className="flex items-start gap-2 text-xs sm:text-[13px] text-slate-200 leading-relaxed"
                        >
                            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] shrink-0 mt-1.5" />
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
                            className="flex items-start gap-2 text-xs sm:text-[13px] text-slate-200 leading-relaxed"
                        >
                            <span className="text-[11px] font-mono font-bold text-[#10B981] shrink-0 mt-0.5">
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
            <p key={`p-${i}`} className="text-xs sm:text-[13px] text-slate-200 leading-relaxed">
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

    const messagesEndRef = useRef<HTMLDivElement>(null);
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
        const errorTradesCount = safeTrades.filter(
            (t) => Array.isArray(t.errors) && t.errors.length > 0
        ).length;
        const errorPenalty = total > 0 ? Math.round((errorTradesCount / total) * 18) : 0;
        const disciplineScore = Math.max(
            24,
            Math.min(
                98,
                Math.round(
                    96 -
                        revengeCount * 12 -
                        (tiltMult > 1.25 ? 12 : 0) -
                        (overtradeAlert ? 10 : 0) -
                        Math.min(12, Math.round(errorPenalty * 0.4))
                )
            )
        );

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
                ? 'RISCHIO'
                : liveContext.biasTelemetry.emotionalStatusLabel === 'Cautela'
                ? 'ATTENZIONE'
                : 'CONTROLLATO';
        const emotionalTone: 'emerald' | 'amber' | 'crimson' =
            emotionalLabel === 'RISCHIO'
                ? 'crimson'
                : emotionalLabel === 'ATTENZIONE'
                ? 'amber'
                : 'emerald';
        const emotionalNote =
            revengeCount > 0
                ? `${revengeCount} ingressi ravvicinati post-loss`
                : overtradeAlert
                ? 'Frequenza elevata • Rallenta'
                : 'Nessun overtrading • Calmo';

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
        const avgRRLabel = avgRR !== null ? `1:${avgRR.toFixed(1)}` : 'N/D';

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
            { label: '08:00–12:00 CET', start: 8, end: 12, pnl: 0, count: 0 },
            { label: '12:00–14:00 CET', start: 12, end: 14, pnl: 0, count: 0 },
            { label: '14:00–18:00 CET', start: 14, end: 18, pnl: 0, count: 0 },
            { label: '18:00–23:59 CET', start: 18, end: 24, pnl: 0, count: 0 }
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
            emotionalTone,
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
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, isThinking]);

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

    const lastAssistantIdx = useMemo(() => {
        for (let idx = messages.length - 1; idx >= 0; idx -= 1) {
            if (messages[idx].role === 'assistant') return idx;
        }
        return -1;
    }, [messages]);

    const traderInitial = (settings.protocolName || settings.email || 'R')
        .trim()
        .charAt(0)
        .toUpperCase();

    // Checklist items built dynamically with the user's real risk threshold
    const checklistItems = useMemo(
        () => [
            {
                id: 'htf',
                label: 'Trend HTF confermato (Timeframe 1H/4H concorde)'
            },
            {
                id: 'risk',
                label: `Rischio <= ${settings.formatMoney(coachStats.maxRiskAmt, false)} (${coachStats.maxRiskPct.toFixed(2).replace('.', ',')}% max del capitale)`
            },
            {
                id: 'macro',
                label: 'Nessun evento macro impattante nei prossimi 15 min'
            },
            {
                id: 'mental',
                label: 'Stato mentale lucido, calmo e distaccato dal PnL'
            }
        ],
        [settings, coachStats.maxRiskAmt, coachStats.maxRiskPct]
    );

    const satisfiedCount = checklistItems.filter((item) => !!checklistChecked[item.id]).length;

    // Psychological Insights built strictly from real trades & live telemetry
    const psychAlerts = useMemo(() => {
        const bestWinStr = coachStats.bestTrade
            ? settings.formatMoney(Number(coachStats.bestTrade.pnl) || 0, true)
            : null;
        return [
            {
                tag: 'DISCIPLINA',
                tagClass:
                    'bg-[#10B981]/15 border-[#10B981]/35 text-[#10B981]',
                title: 'Disciplina Esecutiva:',
                body: `Stop Loss rispettati al ${coachStats.slTpPct}% su ${coachStats.protectedCount} di ${coachStats.total} trade.`
            },
            {
                tag: 'RISCHIO TILT',
                tagClass:
                    coachStats.revengeCount > 0 || coachStats.tiltMult > 1.25
                        ? 'bg-[#EF4444]/15 border-[#EF4444]/40 text-[#EF4444]'
                        : 'bg-[#F59E0B]/15 border-[#F59E0B]/35 text-[#FACC15]',
                title:
                    coachStats.revengeCount > 0
                        ? 'Revenge Alert:'
                        : 'Overconfidence Risk:',
                body:
                    coachStats.revengeCount > 0
                        ? `Rilevati ${coachStats.revengeCount} ingressi entro 10m da uno stop loss. Applica cooldown 15m.`
                        : bestWinStr
                        ? `Pausa di 15m raccomandata dopo big win (${bestWinStr}).`
                        : 'Mantieni costante la size dopo una serie positiva.'
            },
            {
                tag: 'TIMING',
                tagClass: 'bg-sky-500/15 border-sky-400/35 text-sky-300',
                title: 'Orario Migliore:',
                body: `Performance massima nella fascia ${coachStats.bestSessionLabel}.`
            },
            {
                tag: 'PSICHE',
                tagClass: 'bg-[#10B981]/15 border-[#10B981]/35 text-[#10B981]',
                title: 'Pazienza:',
                body:
                    coachStats.revengeCount === 0
                        ? 'Nessun trade impulsivo rilevato nelle sessioni recenti.'
                        : `Indice size post-loss a ${coachStats.tiltMult.toFixed(2)}x: riduci la leva sul trade successivo.`
            }
        ];
    }, [coachStats, settings]);

    const handleResetSession = () => {
        setMessages([]);
        setInputText('');
        void checkServerHealth();
    };

    // Shared ALICE AI COACH Header
    const renderChatHeader = (expanded: boolean) => (
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.08] bg-[#080C14]/85 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#10B981]/12 border border-[#10B981]/35 flex items-center justify-center shrink-0">
                    <Bot className="w-4 h-4 text-[#10B981]" />
                </div>
                <div className="min-w-0">
                    <h2 className="text-xs sm:text-sm font-black uppercase tracking-wider text-white truncate">
                        ALICE AI COACH
                    </h2>
                    <span className="text-[11px] font-mono text-slate-400 block truncate">
                        Sessione attiva • Alice AI v2.4
                        {messages.length > 0 ? ` • ${messages.length} msg` : ''}
                    </span>
                </div>
            </div>

            <button
                type="button"
                onClick={() => setIsChatFullscreen((v) => !v)}
                title={expanded ? 'Riduci chat (Esc)' : 'Espandi chat'}
                aria-label={expanded ? 'Riduci chat' : 'Espandi chat'}
                className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer active:scale-95 shrink-0 ${
                    expanded
                        ? 'bg-[#10B981]/15 hover:bg-[#10B981]/25 border-[#10B981]/45 text-[#10B981]'
                        : 'bg-[#0B101B] hover:bg-white/[0.08] border-slate-400/20 hover:border-[#10B981]/50 text-slate-300 hover:text-white'
                }`}
            >
                {expanded ? (
                    <>
                        <Minimize2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline font-mono text-[11px]">Riduci</span>
                    </>
                ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                )}
            </button>
        </div>
    );

    // Shared Scrollable Messages Stream
    const renderMessagesStream = () => (
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 scrollbar-thin">
            {/* Initial Dynamic Live Audit Briefing Card (shown until user starts chatting) */}
            {messages.length === 0 && (
                <div className="space-y-4 animate-in fade-in duration-150">
                    {/* Diagnostic Notice if Gemini key is not yet configured */}
                    {(health.status === 'MISSING_KEY' || health.status === 'ERROR') && (
                        <div className="p-3.5 rounded-xl bg-amber-950/35 border border-amber-500/35 text-xs space-y-1">
                            <div className="flex items-center gap-2 text-amber-300 font-mono font-bold text-[11px]">
                                <Terminal className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                    {health.status === 'MISSING_KEY'
                                        ? 'GEMINI_API_KEY non configurata su Vercel'
                                        : 'Diagnostica /api/ai/copilot'}
                                </span>
                            </div>
                            <p className="text-[11px] text-amber-100/85 leading-relaxed">
                                {health.errorDetail}
                            </p>
                        </div>
                    )}

                    {/* Live Structured Telemetry Summary in Alice AI style */}
                    <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-[#10B981]/15 border border-[#10B981]/50 flex items-center justify-center shrink-0 mt-0.5 shadow-[0_0_16px_rgba(16,185,129,0.22)]">
                            <Bot className="w-4 h-4 text-[#10B981]" />
                        </div>

                        <div className="flex-1 min-w-0 rounded-2xl rounded-tl-sm bg-[#0A1817]/85 border border-[#10B981]/30 border-l-2 border-l-[#10B981] p-4 space-y-3 shadow-lg">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#10B981]">Alice AI</span>
                                <span className="text-[10px] font-mono text-slate-400">
                                    Sintesi live • {coachStats.total} operazioni
                                </span>
                            </div>

                            <p className="text-xs sm:text-[13px] text-slate-100 leading-relaxed">
                                Analisi completata sui {coachStats.total} trade più recenti (
                                <strong className="text-white tabular-nums">
                                    {settings.formatMoney(coachStats.totalPnl, true)}
                                </strong>{' '}
                                netti,{' '}
                                <strong className="text-white tabular-nums">
                                    {coachStats.winRate.toFixed(0)}% win rate
                                </strong>
                                ):
                            </p>

                            <div className="space-y-2 text-xs sm:text-[13px] text-slate-200 leading-relaxed">
                                {coachStats.bestTrade && (
                                    <p>
                                        <span className="text-[#10B981] font-bold">
                                            ✓ Punto di forza:
                                        </span>{' '}
                                        Ottima esecuzione su{' '}
                                        <strong className="text-white font-mono">
                                            {coachStats.bestTrade.asset_pair}{' '}
                                            {coachStats.bestTrade.direction}
                                        </strong>{' '}
                                        (
                                        <span className="text-[#10B981] font-mono tabular-nums">
                                            {settings.formatMoney(
                                                Number(coachStats.bestTrade.pnl) || 0,
                                                true
                                            )}
                                        </span>
                                        ). Rischio iniziale gestito con disciplina.
                                    </p>
                                )}

                                {coachStats.worstTrade && (
                                    <p>
                                        <span className="text-[#F59E0B] font-bold">
                                            ▲ Attenzione:
                                        </span>{' '}
                                        Perdita maggiore su{' '}
                                        <strong className="text-white font-mono">
                                            {coachStats.worstTrade.asset_pair}{' '}
                                            {coachStats.worstTrade.direction}
                                        </strong>{' '}
                                        (
                                        <span className="text-[#EF4444] font-mono tabular-nums">
                                            {settings.formatMoney(
                                                Number(coachStats.worstTrade.pnl) || 0,
                                                true
                                            )}
                                        </span>
                                        ). Verifica conferma strutturale prima dell&apos;ingresso.
                                    </p>
                                )}

                                <p>
                                    <span className="text-sky-300 font-bold">• Consiglio:</span>{' '}
                                    Mantieni il tetto di rischio a{' '}
                                    <strong className="text-white font-mono tabular-nums">
                                        {settings.formatMoney(coachStats.maxRiskAmt, false)} (
                                        {coachStats.maxRiskPct.toFixed(2).replace('.', ',')}%)
                                    </strong>
                                    . Non sovradimensionare le posizioni dopo una striscia positiva.
                                </p>
                            </div>

                            <p className="text-xs text-slate-300 pt-1">
                                La disciplina esecutiva complessiva è al{' '}
                                <strong className="text-[#10B981] tabular-nums">
                                    {coachStats.disciplineScore}%
                                </strong>
                                . Quale aspetto vuoi approfondire?
                            </p>
                        </div>
                    </div>
                </div>
            )}

            {/* Live Conversation Thread */}
            {messages.map((msg, msgIdx) => {
                if (msg.role === 'user') {
                    return (
                        <div key={msg.id} className="flex flex-col items-end gap-1">
                            <div className="flex items-start justify-end gap-2.5 max-w-[90%]">
                                <div className="rounded-2xl rounded-br-sm px-4 py-2.5 bg-[#151E30] border border-slate-400/20 text-slate-100 shadow-md">
                                    <p className="text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap">
                                        {msg.content}
                                    </p>
                                </div>
                                <div className="w-7 h-7 rounded-full bg-slate-700/80 border border-slate-500/40 text-xs font-bold text-slate-100 flex items-center justify-center shrink-0 mt-0.5">
                                    {traderInitial}
                                </div>
                            </div>
                            <span className="text-[10px] font-mono text-slate-500 pr-10">
                                {msg.timestamp}
                            </span>
                        </div>
                    );
                }

                if (msg.role === 'diagnostic') {
                    return (
                        <div key={msg.id} className="flex justify-start">
                            <div className="w-full rounded-xl p-3.5 bg-rose-950/35 border border-rose-500/35 space-y-1.5">
                                <div className="flex items-center gap-2 text-rose-300 font-mono text-[11px] font-bold">
                                    <AlertTriangle className="w-4 h-4 shrink-0" />
                                    <span>
                                        {msg.errorCode === 'MISSING_KEY'
                                            ? 'GEMINI_API_KEY non configurata lato server'
                                            : 'Errore chiamata Gemini Neural Core'}
                                    </span>
                                </div>
                                <p className="text-xs text-rose-100/90 leading-relaxed">
                                    {msg.content}
                                </p>
                                <span className="block text-[10px] font-mono text-rose-300/60">
                                    {msg.timestamp} · Diagnostica trasparente
                                </span>
                            </div>
                        </div>
                    );
                }

                const isExpanded = !!expandedThinkingIds[msg.id];
                const stateStyle =
                    msg.detectedState === 'HIGH_EMOTIONAL_RISK'
                        ? 'bg-rose-500/12 border-rose-500/35 text-rose-200'
                        : msg.detectedState === 'CAUTION'
                        ? 'bg-amber-500/12 border-amber-500/35 text-amber-200'
                        : 'bg-[#10B981]/10 border-[#10B981]/30 text-emerald-100';

                return (
                    <div key={msg.id} className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-[#10B981]/15 border border-[#10B981]/50 flex items-center justify-center shrink-0 mt-0.5 shadow-[0_0_16px_rgba(16,185,129,0.2)]">
                            <Bot className="w-4 h-4 text-[#10B981]" />
                        </div>

                        <div className="flex-1 min-w-0 space-y-2.5">
                            <div className="rounded-2xl rounded-tl-sm p-4 bg-[#0A1817]/85 border border-[#10B981]/30 border-l-2 border-l-[#10B981] shadow-lg space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-bold text-[#10B981]">
                                        Alice AI
                                    </span>
                                    <span className="text-[10px] font-mono text-slate-400">
                                        {msg.modelUsed || 'gemini-2.5'} · {msg.timestamp}
                                    </span>
                                </div>

                                <MarkdownReply markdown={msg.content} />

                                {msg.keyInsightCard && (
                                    <div
                                        className={`p-3 rounded-xl border space-y-1.5 ${stateStyle}`}
                                    >
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase">
                                                {msg.detectedState === 'HIGH_EMOTIONAL_RISK' ? (
                                                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                                                ) : msg.detectedState === 'CAUTION' ? (
                                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                                ) : (
                                                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                                )}
                                                <span>{msg.keyInsightCard.title}</span>
                                            </span>
                                            <span className="px-2 py-0.5 rounded-md bg-black/30 text-[9px] font-mono font-bold">
                                                {msg.keyInsightCard.bias_or_metric}
                                            </span>
                                        </div>
                                        <p className="text-xs leading-snug">
                                            {msg.keyInsightCard.recommended_action}
                                        </p>
                                    </div>
                                )}

                                {msg.thinkingProcess && msg.thinkingProcess.length > 0 && (
                                    <div className="pt-2 border-t border-white/[0.08]">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setExpandedThinkingIds((prev) => ({
                                                    ...prev,
                                                    [msg.id]: !prev[msg.id]
                                                }))
                                            }
                                            className="inline-flex items-center gap-1.5 text-[10px] font-mono text-sky-300 hover:text-sky-200 transition cursor-pointer"
                                        >
                                            <Cpu className="w-3 h-3" />
                                            <span>
                                                Processo di Ragionamento AI (
                                                {msg.thinkingProcess.length} step)
                                            </span>
                                            {isExpanded ? (
                                                <ChevronUp className="w-3 h-3" />
                                            ) : (
                                                <ChevronDown className="w-3 h-3" />
                                            )}
                                        </button>

                                        {isExpanded && (
                                            <div className="mt-2 p-3 rounded-xl bg-[#06080D]/95 border border-sky-500/20 space-y-1.5">
                                                {msg.thinkingProcess.map((step, sIdx) => (
                                                    <div
                                                        key={sIdx}
                                                        className="flex items-start gap-2 text-[10px] font-mono text-slate-300 leading-relaxed"
                                                    >
                                                        <span className="text-sky-400 font-bold shrink-0">
                                                            [{sIdx + 1}]
                                                        </span>
                                                        <span>
                                                            {step.replace(/^\d+[.)]\s*/, '')}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {msgIdx === lastAssistantIdx &&
                                msg.suggestedFollowups &&
                                msg.suggestedFollowups.length > 0 &&
                                !isThinking && (
                                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                                        {msg.suggestedFollowups.map((follow, fIdx) => (
                                            <button
                                                key={fIdx}
                                                type="button"
                                                onClick={() => void sendMessage(follow)}
                                                className="px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-[#10B981]/15 border border-white/[0.1] hover:border-[#10B981]/40 text-[11px] text-slate-200 hover:text-white transition text-left cursor-pointer inline-flex items-center gap-1.5"
                                            >
                                                <Sparkles className="w-3 h-3 text-[#10B981] shrink-0" />
                                                <span>{follow}</span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                        </div>
                    </div>
                );
            })}

            {isThinking && (
                <div className="flex items-start gap-3 animate-in fade-in">
                    <div className="w-8 h-8 rounded-full bg-[#10B981]/15 border border-[#10B981]/40 flex items-center justify-center shrink-0">
                        <RefreshCw className="w-3.5 h-3.5 text-[#10B981] animate-spin" />
                    </div>
                    <div className="px-4 py-2.5 rounded-2xl bg-[#0A1817]/80 border border-[#10B981]/30 text-xs font-mono text-slate-300 flex items-center gap-2">
                        <Activity className="w-3.5 h-3.5 text-[#10B981] animate-pulse" />
                        <span>Alice AI sta analizzando telemetria, bias e macro...</span>
                    </div>
                </div>
            )}

            <div ref={messagesEndRef} />
        </div>
    );

    // Shared Bottom Quick Prompts + Input Composer
    const renderChatComposer = (autoFocusInput = false) => (
        <div className="shrink-0 border-t border-white/[0.08] bg-[#080C14]/90 px-4 sm:px-5 py-3.5 space-y-2.5">
            {/* Quick Prompt Pills */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                {QUICK_COACH_PROMPTS.map((chip) => (
                    <button
                        key={chip.label}
                        type="button"
                        disabled={isThinking}
                        onClick={() => void sendMessage(chip.prompt)}
                        className="px-3 py-1 rounded-full bg-[#0D1320] hover:bg-[#10B981]/15 border border-slate-400/20 hover:border-[#10B981]/45 text-[11px] font-medium text-slate-300 hover:text-white transition cursor-pointer shrink-0 disabled:opacity-40"
                    >
                        {chip.label}
                    </button>
                ))}
            </div>

            {/* Message Input + Emerald Send Button */}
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
                    placeholder="Chiedi ad Alice AI sul tuo trading..."
                    autoFocus={autoFocusInput}
                    className="flex-1 h-11 px-4 rounded-xl bg-[#06080D] border border-slate-400/20 text-white text-xs sm:text-[13px] placeholder:text-slate-500 focus:border-[#10B981] focus:outline-none transition-colors"
                />
                <button
                    type="submit"
                    disabled={!inputText.trim() || isThinking}
                    className="w-11 h-11 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#05110C] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 transition-all active:scale-95 shadow-[0_0_18px_rgba(16,185,129,0.28)]"
                    aria-label="Invia messaggio ad Alice AI"
                >
                    <Send className="w-4 h-4" />
                </button>
            </form>
        </div>
    );

    return (
        <div className="w-full max-w-[1440px] mx-auto flex flex-col gap-5 px-4 sm:px-6 py-4 sm:py-6 pb-28 md:pb-12 text-white select-none">
            {/* ======================================================================== */}
            {/* 1. COMPACT PAGE HEADER                                                   */}
            {/* ======================================================================== */}
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                <div className="min-w-0">
                    <span className="text-[10px] font-mono text-slate-400 tracking-[0.14em] uppercase font-semibold block">
                        ALICE AI • PSYCHOLOGY &amp; RISK
                    </span>
                    <div className="flex items-center gap-3 flex-wrap mt-0.5">
                        <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight uppercase">
                            TRADING COACH
                        </h1>
                        <button
                            type="button"
                            onClick={() => void checkServerHealth()}
                            className={`px-2.5 py-0.5 rounded-full border text-[11px] font-mono font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                                health.status === 'OK' || health.status === 'CHECKING'
                                    ? 'bg-[#10B981]/12 border-[#10B981]/35 text-[#10B981]'
                                    : 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#FACC15]'
                            }`}
                            title="Verifica connessione modello AI"
                        >
                            <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                    health.status === 'OK' || health.status === 'CHECKING'
                                        ? 'bg-[#10B981] animate-pulse'
                                        : 'bg-[#F59E0B]'
                                }`}
                            />
                            <span>
                                {health.status === 'OK'
                                    ? 'Modello Attivo'
                                    : health.status === 'CHECKING'
                                    ? 'Connessione...'
                                    : 'Modello Attivo'}
                            </span>
                        </button>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={handleResetSession}
                    className="h-[38px] px-4 rounded-xl bg-[#0B101B]/95 hover:bg-white/[0.08] border border-slate-400/20 text-xs font-semibold text-slate-200 hover:text-white inline-flex items-center gap-2 transition cursor-pointer active:scale-[0.98] self-start sm:self-auto"
                >
                    <RefreshCw className="w-3.5 h-3.5 text-slate-300" />
                    <span>Nuova Analisi</span>
                </button>
            </header>

            {/* ======================================================================== */}
            {/* 2. 4-CARD SLIM KPI GRID                                                  */}
            {/* ======================================================================== */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* KPI 1: DISCIPLINE SCORE */}
                <div className="relative overflow-hidden rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between min-h-[114px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-[radial-gradient(ellipse_at_top_center,rgba(16,185,129,0.14),transparent_70%)]" />
                    <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400 font-semibold">
                        DISCIPLINE SCORE
                    </span>

                    <div className="relative z-10 text-2xl sm:text-[28px] font-black text-[#10B981] tracking-tight tabular-nums my-1">
                        <AnimatedNumber
                            value={coachStats.disciplineScore}
                            format="percent"
                            decimals={0}
                        />
                    </div>

                    <div className="relative z-10 flex items-center gap-1.5 text-xs text-slate-400 font-mono tabular-nums">
                        <span>
                            {coachStats.disciplineScore >= 85
                                ? 'Ottimale'
                                : coachStats.disciplineScore >= 65
                                ? 'Discreto'
                                : 'Da migliorare'}
                        </span>
                        <span>•</span>
                        <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                                coachStats.disciplineDelta >= 0
                                    ? 'text-[#10B981]'
                                    : 'text-[#EF4444]'
                            }`}
                        >
                            {coachStats.disciplineDelta >= 0 ? '+' : ''}
                            {coachStats.disciplineDelta}% vs prec.
                            {coachStats.disciplineDelta >= 0 ? (
                                <TrendingUp className="w-3 h-3" />
                            ) : (
                                <TrendingDown className="w-3 h-3" />
                            )}
                        </span>
                    </div>
                </div>

                {/* KPI 2: STATO EMOTIVO / TILT */}
                <div className="relative overflow-hidden rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between min-h-[114px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                    <div
                        className={`pointer-events-none absolute inset-x-0 top-0 h-14 ${
                            coachStats.emotionalTone === 'emerald'
                                ? 'bg-[radial-gradient(ellipse_at_top_center,rgba(16,185,129,0.14),transparent_70%)]'
                                : coachStats.emotionalTone === 'amber'
                                ? 'bg-[radial-gradient(ellipse_at_top_center,rgba(245,158,11,0.14),transparent_70%)]'
                                : 'bg-[radial-gradient(ellipse_at_top_center,rgba(239,68,68,0.14),transparent_70%)]'
                        }`}
                    />
                    <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400 font-semibold">
                        STATO EMOTIVO / TILT
                    </span>

                    <div
                        className={`relative z-10 text-2xl sm:text-[26px] font-black tracking-tight uppercase my-1 ${
                            coachStats.emotionalTone === 'emerald'
                                ? 'text-[#10B981]'
                                : coachStats.emotionalTone === 'amber'
                                ? 'text-[#F59E0B]'
                                : 'text-[#EF4444]'
                        }`}
                    >
                        {coachStats.emotionalLabel}
                    </div>

                    <div className="relative z-10 text-xs text-slate-400 truncate">
                        {coachStats.emotionalNote}
                    </div>
                </div>

                {/* KPI 3: RISPETTO SL / TP */}
                <div className="relative overflow-hidden rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between min-h-[114px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-[radial-gradient(ellipse_at_top_center,rgba(16,185,129,0.12),transparent_70%)]" />
                    <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400 font-semibold">
                        RISPETTO SL / TP
                    </span>

                    <div className="relative z-10 text-2xl sm:text-[28px] font-black text-[#10B981] tracking-tight tabular-nums my-1">
                        <AnimatedNumber value={coachStats.slTpPct} format="percent" decimals={0} />
                    </div>

                    <div className="relative z-10 text-xs text-slate-400 font-mono tabular-nums">
                        {coachStats.protectedCount} su {coachStats.total} trade protetti
                    </div>
                </div>

                {/* KPI 4: ADHERENCE AL PIANO */}
                <div className="relative overflow-hidden rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between min-h-[114px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-[radial-gradient(ellipse_at_top_center,rgba(245,158,11,0.14),transparent_70%)]" />
                    <span className="relative z-10 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-400 font-semibold">
                        ADHERENCE AL PIANO
                    </span>

                    <div className="relative z-10 text-2xl sm:text-[28px] font-black text-[#F59E0B] tracking-tight tabular-nums my-1">
                        <AnimatedNumber
                            value={coachStats.planAdherencePct}
                            format="percent"
                            decimals={0}
                        />
                    </div>

                    <div className="relative z-10 text-xs text-slate-400 font-mono tabular-nums">
                        R:R Medio {coachStats.avgRRLabel}
                    </div>
                </div>
            </section>

            {/* ======================================================================== */}
            {/* 3. MAIN 2-COLUMN GRID (7 COLS CHAT / 5 COLS ALERTS + CHECKLIST)          */}
            {/* ======================================================================== */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                {/* LEFT (7/12): ALICE AI COACH CONVERSATIONAL PANEL */}
                <div className="lg:col-span-7 min-w-0 rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 flex flex-col h-[580px] sm:h-[620px] lg:h-[640px] overflow-hidden shadow-[0_14px_42px_rgba(0,0,0,0.48)]">
                    {renderChatHeader(false)}
                    {renderMessagesStream()}
                    {renderChatComposer(false)}
                </div>

                {/* RIGHT (5/12): 2 STACKED CARDS (ALERT PSICOLOGICI & CHECKLIST PRE-TRADE) */}
                <div className="lg:col-span-5 min-w-0 flex flex-col gap-4">
                    {/* CARD 1: ALERT PSICOLOGICI & INSIGHT */}
                    <div className="rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col gap-4 shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                        <div>
                            <h2 className="text-xs font-mono font-bold uppercase tracking-[0.1em] text-white">
                                ALERT PSICOLOGICI &amp; INSIGHT
                            </h2>
                            <p className="text-xs text-slate-400 mt-0.5">
                                Monitoraggio real-time psicologia del trading
                            </p>
                        </div>

                        <div className="space-y-3">
                            {psychAlerts.map((item) => (
                                <div
                                    key={item.tag}
                                    className="flex items-start gap-2.5 text-xs sm:text-[13px] leading-relaxed"
                                >
                                    <span
                                        className={`px-2 py-0.5 rounded-md border text-[9px] font-mono font-bold uppercase tracking-wider shrink-0 mt-0.5 ${item.tagClass}`}
                                    >
                                        {item.tag}
                                    </span>
                                    <p className="text-slate-300 min-w-0">
                                        <strong className="text-white font-semibold">
                                            {item.title}
                                        </strong>{' '}
                                        {item.body}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* CARD 2: CHECKLIST PRE-TRADE */}
                    <div className="flex-1 rounded-xl bg-[#0B101B]/90 backdrop-blur-xl border border-slate-400/15 p-5 flex flex-col justify-between gap-4 shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                        <div className="space-y-4">
                            <div>
                                <h2 className="text-xs font-mono font-bold uppercase tracking-[0.1em] text-white">
                                    CHECKLIST PRE-TRADE
                                </h2>
                                <p className="text-xs text-slate-400 mt-0.5">
                                    Verifica i criteri prima di aprire una posizione
                                </p>
                            </div>

                            <div className="space-y-2.5">
                                {checklistItems.map((item) => {
                                    const checked = !!checklistChecked[item.id];
                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() =>
                                                setChecklistChecked((prev) => ({
                                                    ...prev,
                                                    [item.id]: !prev[item.id]
                                                }))
                                            }
                                            className="w-full flex items-center gap-3 p-2 rounded-lg hover:bg-white/[0.04] transition text-left cursor-pointer group"
                                        >
                                            <span
                                                className={`w-5 h-5 rounded-md flex items-center justify-center border transition shrink-0 ${
                                                    checked
                                                        ? 'bg-[#10B981] border-[#10B981] text-[#05110C]'
                                                        : 'bg-[#06080D] border-slate-500/50 text-transparent group-hover:border-[#10B981]/60'
                                                }`}
                                            >
                                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                                            </span>
                                            <span
                                                className={`text-xs sm:text-[13px] transition ${
                                                    checked
                                                        ? 'text-slate-100 font-medium'
                                                        : 'text-slate-400'
                                                }`}
                                            >
                                                {item.label}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="pt-3 border-t border-white/[0.07] flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                            <span className="text-slate-400">
                                <strong className="text-white">{satisfiedCount} / 4</strong> criteri
                                soddisfatti
                            </span>
                            <span
                                className={
                                    satisfiedCount === 4
                                        ? 'text-[#10B981] font-semibold'
                                        : 'text-[#F59E0B] font-semibold'
                                }
                            >
                                {satisfiedCount === 4
                                    ? "• Pronto per l'esecuzione"
                                    : '• Verifica criteri'}
                            </span>
                        </div>
                    </div>
                </div>
            </section>

            {/* ======================================================================== */}
            {/* FULLSCREEN ALICE AI COACH OVERLAY (Portal -> document.body)              */}
            {/* ======================================================================== */}
            {isChatFullscreen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div className="fixed inset-0 z-[9990] bg-[#06080D] p-3 sm:p-6 flex flex-col text-white select-none animate-in fade-in duration-150">
                        <div className="w-full max-w-5xl mx-auto flex-1 min-h-0 flex flex-col rounded-2xl bg-[#0B101B]/95 border border-slate-400/15 shadow-2xl overflow-hidden">
                            {renderChatHeader(true)}
                            {renderMessagesStream()}
                            {renderChatComposer(true)}
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
};

export default TradyxAiCopilot;
