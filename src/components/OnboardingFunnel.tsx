// ============================================================================
// TRADYX PRE-LOGIN & DIAGNOSTIC ONBOARDING FUNNEL
// (src/components/OnboardingFunnel.tsx)
// High-conversion, mobile-first neuro-behavioral diagnostic sequence:
// Step 0: Hero Welcome -> Steps 1-6: Interactive Single-Tap Quiz ->
// 3s Cognitive Calibration -> Personalized Diagnostic Card -> Sign Up / Login
// ============================================================================

import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
    ArrowLeft,
    ArrowRight,
    BrainCircuit,
    ShieldAlert,
    ShieldCheck,
    CheckCircle2,
    Sparkles,
    TrendingUp,
    CandlestickChart,
    Globe2,
    Landmark,
    Wallet,
    Trophy,
    Layers,
    Compass,
    Flame,
    Zap,
    AlertTriangle,
    Target,
    Clock,
    BookOpen,
    Mic,
    Activity,
    Lock,
    Check,
    RotateCcw
} from 'lucide-react';
import {
    DiagnosticAnswers,
    DiagnosticResult,
    MarketPreference,
    CapitalType,
    LossTriggerType,
    MainEnemyType,
    RuleViolationFrequency,
    PrimaryGoalType
} from '../types/onboarding';
import {
    evaluateDiagnosticProfile,
    saveDiagnosticProfile,
    loadDiagnosticProfile
} from '../services/onboardingDiagnosticService';
import { triggerHaptic } from '../services/circuitBreakerService';

export type FunnelStage = 'WELCOME' | 'QUIZ' | 'CALIBRATING' | 'RESULT';

interface OnboardingFunnelProps {
    initialStage?: FunnelStage;
    onGoToLogin: () => void;
    onUnlockSignup: (result: DiagnosticResult, answers: Required<DiagnosticAnswers>) => void;
}

interface QuizOption<T extends string> {
    value: T;
    label: string;
    sublabel?: string;
    badge?: string;
    badgeTone?: 'rose' | 'amber' | 'emerald' | 'cyan';
    icon: React.ReactNode;
}

interface QuizStepConfig {
    id: keyof DiagnosticAnswers;
    stepNumber: number;
    category: string;
    question: string;
    subtitle: string;
    options: QuizOption<any>[];
}

const QUIZ_STEPS: QuizStepConfig[] = [
    {
        id: 'market',
        stepNumber: 1,
        category: 'Contesto Operativo',
        question: 'Su quali mercati operi principalmente?',
        subtitle: 'Calibriamo volatilità media e profili di rischio sul tuo asset class.',
        options: [
            {
                value: 'CRYPTO' as MarketPreference,
                label: 'Crypto & Altcoins',
                sublabel: 'Mercati 24/7 ad alta volatilità e momentum rapido',
                icon: <Zap className="w-4 h-4 text-text" />
            },
            {
                value: 'INDICES_FUTURES' as MarketPreference,
                label: 'Indici & Futures (NQ, ES)',
                sublabel: 'Sessioni NY/Londra, leva elevata e reazioni macro',
                icon: <CandlestickChart className="w-4 h-4 text-text" />
            },
            {
                value: 'FOREX_COMMODITIES' as MarketPreference,
                label: 'Forex & Commodities',
                sublabel: 'Valute major, Oro (XAU) e dinamiche banche centrali',
                icon: <Globe2 className="w-4 h-4 text-text" />
            },
            {
                value: 'STOCKS_OPTIONS' as MarketPreference,
                label: 'Azioni & Opzioni',
                sublabel: 'Equities US/EU, earnings e strategie direzionali',
                icon: <Landmark className="w-4 h-4 text-text" />
            }
        ]
    },
    {
        id: 'capitalType',
        stepNumber: 2,
        category: 'Tipologia di Capitale',
        question: 'Che tipo di capitale stai gestendo attualmente?',
        subtitle: 'Configuriamo le soglie di protezione drawdown in base alla tua struttura.',
        options: [
            {
                value: 'PERSONAL' as CapitalType,
                label: 'Conto Personale',
                sublabel: 'Capitale privato con gestione libera del rischio',
                icon: <Wallet className="w-4 h-4 text-text" />
            },
            {
                value: 'PROP_FIRM' as CapitalType,
                label: 'Sfida / Conto Prop Firm (es. FTMO)',
                sublabel: 'Regole rigide di daily drawdown 4-5% e max loss',
                badge: 'Prop Shield',
                badgeTone: 'amber',
                icon: <Trophy className="w-4 h-4 text-text" />
            },
            {
                value: 'BOTH' as CapitalType,
                label: 'Entrambi',
                sublabel: 'Gestione parallela di conto personale e account funded',
                badge: 'Multi-Account',
                badgeTone: 'cyan',
                icon: <Layers className="w-4 h-4 text-text" />
            },
            {
                value: 'STARTING' as CapitalType,
                label: 'Sto iniziando ora',
                sublabel: 'Costruzione delle abitudini corrette sin dal primo giorno',
                icon: <Compass className="w-4 h-4 text-text" />
            }
        ]
    },
    {
        id: 'lossTrigger',
        stepNumber: 3,
        category: 'Hot-Cold Empathy Gap',
        question: 'Cosa succede nella tua mente subito dopo una perdita inaspettata?',
        subtitle: 'Rispondi con onestà: identifica il tuo riflesso automatico del Sistema 1.',
        options: [
            {
                value: 'REVENGE_IMMEDIATE' as LossTriggerType,
                label: 'Cerco subito un altro trade per recuperare',
                badge: 'Rischio Revenge Trading',
                badgeTone: 'rose',
                icon: <Flame className="w-4 h-4 text-text" />
            },
            {
                value: 'OVERSIZE_RECOVERY' as LossTriggerType,
                label: 'Aumento la size per rifarmi velocemente',
                badge: 'Rischio Oversizing',
                badgeTone: 'rose',
                icon: <AlertTriangle className="w-4 h-4 text-text" />
            },
            {
                value: 'EARLY_PROFIT_CUT' as LossTriggerType,
                label: 'Chiudo i profitti successivi troppo presto per paura',
                badge: 'Loss Aversion',
                badgeTone: 'amber',
                icon: <ShieldAlert className="w-4 h-4 text-text" />
            },
            {
                value: 'DISCIPLINED' as LossTriggerType,
                label: 'Resto lucido e rispetto il piano',
                badge: 'Sistema 2 Stabile',
                badgeTone: 'emerald',
                icon: <ShieldCheck className="w-4 h-4 text-text" />
            }
        ]
    },
    {
        id: 'mainEnemy',
        stepNumber: 4,
        category: 'Ostacolo Numero Uno',
        question: 'Qual è il nemico principale dei tuoi risultati negli ultimi 3 mesi?',
        subtitle: 'Individuiamo la perdita invisibile che erode di più la tua curva equity.',
        options: [
            {
                value: 'FOMO_CHASING' as MainEnemyType,
                label: 'Entrare in FOMO su candele già partite',
                sublabel: 'Ingressi tardivi per paura di perdere il movimento',
                icon: <TrendingUp className="w-4 h-4 text-text" />
            },
            {
                value: 'MOVING_SL' as MainEnemyType,
                label: 'Spostare o togliere lo Stop Loss',
                sublabel: 'Rifiuto psicologico di accettare una perdita programmata',
                icon: <ShieldAlert className="w-4 h-4 text-text" />
            },
            {
                value: 'OVERTRADING' as MainEnemyType,
                label: 'Overtrading (troppe operazioni al giorno)',
                sublabel: 'Fatica decisionale e ricerca di azione anche senza setup',
                icon: <Activity className="w-4 h-4 text-text" />
            },
            {
                value: 'NO_JOURNAL' as MainEnemyType,
                label: 'Mancanza di un diario strutturato',
                sublabel: 'Ripetizione degli stessi errori per assenza di dati oggettivi',
                icon: <BookOpen className="w-4 h-4 text-text" />
            }
        ]
    },
    {
        id: 'ruleViolationFreq',
        stepNumber: 5,
        category: 'Gestione del Rischio',
        question: 'Quanto spesso violi le regole che ti eri dato prima di aprire i grafici?',
        subtitle: 'Misura la distanza tra la tua strategia a freddo e l\'esecuzione live.',
        options: [
            {
                value: 'WEEKLY' as RuleViolationFrequency,
                label: 'Quasi ogni settimana',
                sublabel: 'Deviazioni ricorrenti durante le sessioni operative',
                icon: <Flame className="w-4 h-4 text-text" />
            },
            {
                value: 'STRESS_DAYS' as RuleViolationFrequency,
                label: 'Solo nelle giornate stressanti',
                sublabel: 'Stanchezza o pressione esterna abbassano le difese cognitive',
                icon: <Clock className="w-4 h-4 text-text" />
            },
            {
                value: 'RARE_CATASTROPHIC' as RuleViolationFrequency,
                label: 'Raramente, ma quando succede brucio i profitti del mese',
                sublabel: 'Rischio coda (tail-risk): un singolo tilt annulla settimane di lavoro',
                icon: <AlertTriangle className="w-4 h-4 text-text" />
            },
            {
                value: 'NEVER' as RuleViolationFrequency,
                label: 'Mai',
                sublabel: 'Aderenza sistematica alle regole di risk management',
                icon: <CheckCircle2 className="w-4 h-4 text-text" />
            }
        ]
    },
    {
        id: 'primaryGoal',
        stepNumber: 6,
        category: 'Obiettivo a 90 Giorni',
        question: 'Qual è il tuo obiettivo principale nei prossimi 90 giorni?',
        subtitle: 'Ultimo passo: attiviamo i moduli prioritari del tuo Trading OS.',
        options: [
            {
                value: 'PROP_FIRM_PASS' as PrimaryGoalType,
                label: 'Superare o mantenere un conto Prop Firm',
                sublabel: 'Protezione drawdown giornaliero e payout costanti',
                icon: <Trophy className="w-4 h-4 text-text" />
            },
            {
                value: 'ELIMINATE_TILT' as PrimaryGoalType,
                label: 'Eliminare le giornate di tilt e perdita incontrollata',
                sublabel: 'Spezzare per sempre il ciclo perdita → rabbia → revenge',
                icon: <ShieldCheck className="w-4 h-4 text-text" />
            },
            {
                value: 'INSTITUTIONAL_DISCIPLINE' as PrimaryGoalType,
                label: 'Costruire costanza e disciplina istituzionale',
                sublabel: 'Trasformare il trading in un processo ripetibile e misurabile',
                icon: <Target className="w-4 h-4 text-text" />
            },
            {
                value: 'AI_VOICE_JOURNAL' as PrimaryGoalType,
                label: 'Tracciare i miei trade con AI e voce senza perdere tempo',
                sublabel: 'Diario istantaneo Voice-to-Trade + analisi psicologica automatica',
                icon: <Mic className="w-4 h-4 text-text" />
            }
        ]
    }
];

const CALIBRATION_CHECKLIST = [
    'Analisi del profilo di vulnerabilità emotiva (Sistema 1 vs Sistema 2)...',
    'Calibrazione soglie del Protocollo Ulysses e finestra di recupero...',
    'Configurazione AI Risk Manager e Prop Firm Shield...'
];

const badgeToneClasses: Record<'rose' | 'amber' | 'emerald' | 'cyan', string> = {
    rose: 'bg-bg text-negative border-negative/30',
    amber: 'bg-raised text-text border-muted/50',
    emerald: 'bg-raised text-text border-muted/50',
    cyan: 'bg-raised text-text border-muted/50'
};

/** Quiet rings behind the welcome hero and around the calibration icon. */
const AmbientQuasarOrb: React.FC<{ variant: 'ambient' | 'calibrating' }> = ({ variant }) => {
    if (variant === 'ambient') {
        return (
            <div className="pointer-events-none select-none absolute inset-0 overflow-hidden flex items-center justify-center">
                <div className="relative -translate-y-24 sm:-translate-y-20 w-64 h-64 sm:w-72 sm:h-72 rounded-full border border-line flex items-center justify-center">
                    <div className="w-52 h-52 sm:w-56 sm:h-56 rounded-full border border-line flex items-center justify-center">
                        <div className="w-36 h-36 sm:w-40 sm:h-40 rounded-full bg-surface" />
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="relative w-48 h-48 flex items-center justify-center select-none">
            <div
                className="absolute w-44 h-44 rounded-full border border-line border-t-primary animate-spin"
                style={{ animationDuration: '4.5s' }}
            />
            <motion.div
                animate={{ scale: [0.96, 1.04, 0.96] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                className="w-28 h-28 rounded-full bg-raised flex items-center justify-center"
            >
                <BrainCircuit className="w-8 h-8 text-text" />
            </motion.div>
        </div>
    );
};

export const OnboardingFunnel: React.FC<OnboardingFunnelProps> = ({
    initialStage = 'WELCOME',
    onGoToLogin,
    onUnlockSignup
}) => {
    const storedProfile = loadDiagnosticProfile();

    const [stage, setStage] = useState<FunnelStage>(() => {
        if (initialStage === 'RESULT' && storedProfile?.result) {
            return 'RESULT';
        }
        return initialStage === 'RESULT' ? 'WELCOME' : initialStage;
    });

    const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
    const [direction, setDirection] = useState<1 | -1>(1);
    const [answers, setAnswers] = useState<DiagnosticAnswers>(() => storedProfile?.answers || {});
    const [diagnosticResult, setDiagnosticResult] = useState<DiagnosticResult | null>(
        () => storedProfile?.result || null
    );
    const [tappedValue, setTappedValue] = useState<string | null>(null);

    // Calibration loading state (3 seconds total)
    const [checkedCount, setCheckedCount] = useState<number>(0);
    const [calibrationProgress, setCalibrationProgress] = useState<number>(0);

    const advanceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        return () => {
            if (advanceTimeoutRef.current) clearTimeout(advanceTimeoutRef.current);
        };
    }, []);

    // Run 3-second cognitive calibration animation when entering CALIBRATING stage
    useEffect(() => {
        if (stage !== 'CALIBRATING') return;

        setCheckedCount(0);
        setCalibrationProgress(10);

        const t1 = setTimeout(() => {
            setCheckedCount(1);
            setCalibrationProgress(42);
            triggerHaptic('click');
        }, 650);

        const t2 = setTimeout(() => {
            setCheckedCount(2);
            setCalibrationProgress(74);
            triggerHaptic('click');
        }, 1550);

        const t3 = setTimeout(() => {
            setCheckedCount(3);
            setCalibrationProgress(100);
            triggerHaptic('calm');
        }, 2400);

        const tDone = setTimeout(() => {
            setStage('RESULT');
        }, 3000);

        return () => {
            clearTimeout(t1);
            clearTimeout(t2);
            clearTimeout(t3);
            clearTimeout(tDone);
        };
    }, [stage]);

    const handleStartQuiz = () => {
        triggerHaptic('click');
        setDirection(1);
        setCurrentStepIndex(0);
        setStage('QUIZ');
    };

    const handleSelectOption = (stepId: keyof DiagnosticAnswers, value: string) => {
        if (tappedValue) return; // Prevent double-tap race
        triggerHaptic('click');
        setTappedValue(value);

        const updatedAnswers: DiagnosticAnswers = {
            ...answers,
            [stepId]: value
        };
        setAnswers(updatedAnswers);

        advanceTimeoutRef.current = setTimeout(() => {
            setTappedValue(null);
            if (currentStepIndex < QUIZ_STEPS.length - 1) {
                setDirection(1);
                setCurrentStepIndex((prev) => prev + 1);
            } else {
                const completedAnswers = updatedAnswers as Required<DiagnosticAnswers>;
                const result = evaluateDiagnosticProfile(completedAnswers);
                setDiagnosticResult(result);
                saveDiagnosticProfile(completedAnswers, result);
                setStage('CALIBRATING');
            }
        }, 180);
    };

    const handleBackInQuiz = () => {
        if (advanceTimeoutRef.current) {
            clearTimeout(advanceTimeoutRef.current);
            setTappedValue(null);
        }
        triggerHaptic('click');
        if (currentStepIndex === 0) {
            setStage('WELCOME');
        } else {
            setDirection(-1);
            setCurrentStepIndex((prev) => prev - 1);
        }
    };

    const handleReviewAnswers = () => {
        triggerHaptic('click');
        setDirection(-1);
        setCurrentStepIndex(QUIZ_STEPS.length - 1);
        setStage('QUIZ');
    };

    const handleRestartDiagnostic = () => {
        triggerHaptic('click');
        setDirection(-1);
        setCurrentStepIndex(0);
        setStage('QUIZ');
    };

    const currentStep = QUIZ_STEPS[currentStepIndex];
    const progressPercent = ((currentStepIndex + 1) / QUIZ_STEPS.length) * 100;

    // ========================================================================
    // RENDER: STEP 0 — OBSIDIAN GLASS PUBLIC HERO WELCOME SCREEN
    // ========================================================================
    if (stage === 'WELCOME') {
        return (
            <div className="w-full min-h-[100dvh] bg-bg text-text relative overflow-hidden flex flex-col">
                {/* Minimal Top Header: TRADYX Left + Accedi Right */}
                <header className="relative z-20 w-full max-w-[1280px] mx-auto px-5 sm:px-8 pt-[max(env(safe-area-inset-top,18px),20px)] pb-4 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-surface border border-line flex items-center justify-center">
                            <span className="font-sans font-black text-base text-text">T</span>
                        </div>
                        <div className="leading-tight">
                            <span className="text-sm sm:text-base font-black tracking-[0.18em] text-text block">
                                TRADYX
                            </span>
                            <span className="text-[9px] font-mono font-bold tracking-[0.18em] text-muted uppercase block">
                                OBSIDIAN QUANT TERMINAL
                            </span>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => {
                            triggerHaptic('click');
                            onGoToLogin();
                        }}
                        className="h-10 px-4 sm:px-5 rounded-xl bg-bg hover:bg-raised border border-line hover:border-muted/50 text-xs font-mono font-bold text-text hover:text-text transition cursor-pointer active:scale-95"
                    >
                        Accedi
                    </button>
                </header>

                {/* Main Institutional Hero Body */}
                <main className="relative z-10 flex-1 w-full max-w-[1280px] mx-auto px-5 sm:px-8 py-8 sm:py-12 flex flex-col justify-center items-center text-center space-y-10">
                    <motion.div
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                        className="max-w-3xl mx-auto space-y-5"
                    >
                        <h1 className="text-3xl sm:text-5xl lg:text-[54px] font-black leading-[1.08] tracking-tight text-text">
                            Macro globale, esecuzione lucida e{' '}
                            <span className="text-text">
                                disciplina istituzionale
                            </span>
                            .
                        </h1>

                        <p className="text-sm sm:text-base lg:text-lg text-muted leading-relaxed max-w-2xl mx-auto">
                            Un unico sistema operativo per monitorare 105+ economie in tempo reale su ATLAS, tracciare ogni operazione con precisione quantitativa e proteggere il tuo capitale dai bias emotivi.
                        </p>

                        {/* Primary & Secondary Clean CTAs */}
                        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                            <button
                                type="button"
                                onClick={handleStartQuiz}
                                className="group relative w-full sm:w-auto min-w-[210px] h-13 px-7 py-3.5 rounded-2xl bg-primary hover:bg-primary/90 active:scale-[0.98] text-on-primary font-black text-sm tracking-tight transition-all inline-flex items-center justify-center gap-2 overflow-hidden cursor-pointer"
                            >
                                <span>Inizia Ora</span>
                                <ArrowRight className="w-4 h-4" />
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    triggerHaptic('click');
                                    onGoToLogin();
                                }}
                                className="w-full sm:w-auto min-w-[210px] h-13 px-7 py-3.5 rounded-2xl bg-bg hover:bg-raised border border-line hover:border-muted/50 text-text font-bold text-sm transition-all inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
                            >
                                <span>Accedi al Terminale</span>
                            </button>
                        </div>
                    </motion.div>

                    {/* 3 Side-by-Side Smoked Glass Feature Preview Cards */}
                    <motion.div
                        initial={{ opacity: 0, y: 18 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.55, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
                        className="w-full grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-5 text-left"
                    >
                        {/* Card 1: ATLAS Global Macro */}
                        <div className="p-6 rounded-2xl bg-bg border border-line hover:border-muted/50 transition-colors space-y-3.5">
                            <div className="flex items-center justify-between">
                                <div className="w-10 h-10 rounded-xl bg-raised border border-line flex items-center justify-center">
                                    <Globe2 className="w-5 h-5 text-text" />
                                </div>
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-black bg-raised text-text border border-line">
                                    • LIVE 1s
                                </span>
                            </div>
                            <div className="space-y-1.5">
                                <h2 className="text-base font-extrabold text-text tracking-tight">
                                    ATLAS Global Macro
                                </h2>
                                <p className="text-xs text-muted leading-relaxed">
                                    Globo 3D orbitale con 105+ paesi, quotazioni live al secondo, flussi FDI, curve rendimenti sovrani e ordini rapidi integrati.
                                </p>
                            </div>
                        </div>

                        {/* Card 2: Trading Journal & Analytics */}
                        <div className="p-6 rounded-2xl bg-bg border border-line hover:border-muted/50 transition-colors space-y-3.5">
                            <div className="flex items-center justify-between">
                                <div className="w-10 h-10 rounded-xl bg-raised border border-line flex items-center justify-center">
                                    <CandlestickChart className="w-5 h-5 text-text" />
                                </div>
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-black bg-raised text-text border border-line">
                                    QUANT VAULT
                                </span>
                            </div>
                            <div className="space-y-1.5">
                                <h2 className="text-base font-extrabold text-text tracking-tight">
                                    Trading Journal &amp; Analytics
                                </h2>
                                <p className="text-xs text-muted leading-relaxed">
                                    PnL flottante live, Profit Factor, Equity Flow, Heatmap mensile, gestione rischio Prop Firm Shield e chiusura posizioni 1-tap.
                                </p>
                            </div>
                        </div>

                        {/* Card 3: Alice & Corrado Behavioral AI */}
                        <div className="p-6 rounded-2xl bg-bg border border-line hover:border-muted/50 transition-colors space-y-3.5">
                            <div className="flex items-center justify-between">
                                <div className="w-10 h-10 rounded-xl bg-raised border border-line flex items-center justify-center">
                                    <BrainCircuit className="w-5 h-5 text-text" />
                                </div>
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-black bg-raised text-text border border-line">
                                    TRADYX PLUS
                                </span>
                            </div>
                            <div className="space-y-1.5">
                                <h2 className="text-base font-extrabold text-text tracking-tight">
                                    Alice &amp; Corrado Behavioral AI
                                </h2>
                                <p className="text-xs text-muted leading-relaxed">
                                    Copilot neuro-comportamentale che rileva revenge trading e oversizing in tempo reale, con news AI e report settimanali dedicati.
                                </p>
                            </div>
                        </div>
                    </motion.div>
                </main>

                <footer className="relative z-10 w-full max-w-[1280px] mx-auto px-5 sm:px-8 pb-[max(env(safe-area-inset-bottom,16px),20px)] text-center">
                    <span className="text-[10px] font-mono text-muted uppercase tracking-widest">
                        TRADYX OS • INSTITUTIONAL MACRO &amp; BEHAVIORAL TRADING ARCHITECTURE
                    </span>
                </footer>
            </div>
        );
    }

    // ========================================================================
    // RENDER: STEPS 1–6 — INTERACTIVE DIAGNOSTIC QUIZ
    // ========================================================================
    if (stage === 'QUIZ') {
        return (
            <div className="w-full min-h-[100dvh] bg-bg text-text relative overflow-hidden flex flex-col">
                <div className="w-full max-w-md mx-auto min-h-[100dvh] flex flex-col px-5 pt-[max(env(safe-area-inset-top,18px),20px)] pb-[max(env(safe-area-inset-bottom,20px),24px)] relative z-10">
                    {/* Top Navigation & Thin Progress Bar */}
                    <header className="space-y-3.5 pb-4">
                        <div className="flex items-center justify-between">
                            <button
                                type="button"
                                onClick={handleBackInQuiz}
                                className="inline-flex items-center gap-1.5 px-3 py-2 -ml-1 rounded-xl bg-raised/50 hover:bg-raised border border-line text-xs font-semibold text-text transition active:scale-95 cursor-pointer"
                                aria-label="Indietro"
                            >
                                <ArrowLeft className="w-4 h-4 text-muted" />
                                <span>Indietro</span>
                            </button>

                            <span className="text-[11px] font-mono font-bold tracking-wider uppercase text-muted">
                                Step{' '}
                                <span className="text-text font-black">
                                    {currentStep.stepNumber}
                                </span>{' '}
                                di {QUIZ_STEPS.length}
                            </span>

                            <button
                                type="button"
                                onClick={() => {
                                    triggerHaptic('click');
                                    onGoToLogin();
                                }}
                                className="text-[11px] font-semibold text-muted hover:text-text transition px-2 py-1.5 cursor-pointer"
                            >
                                Accedi
                            </button>
                        </div>

                        {/* Thin Progress Bar */}
                        <div className="w-full h-1.5 rounded-full bg-raised/50 overflow-hidden">
                            <motion.div
                                className="h-full rounded-full bg-primary"
                                initial={false}
                                animate={{ width: `${progressPercent}%` }}
                                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                            />
                        </div>
                    </header>

                    {/* Animated Question Container */}
                    <div className="flex-1 flex flex-col justify-center py-3">
                        <AnimatePresence mode="wait" custom={direction}>
                            <motion.div
                                key={currentStep.id}
                                custom={direction}
                                initial={{ opacity: 0, x: direction * 28 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: direction * -28 }}
                                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                                className="space-y-6"
                            >
                                {/* Question Header */}
                                <div className="space-y-2">
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-raised border border-line text-[10px] font-mono font-bold uppercase tracking-widest text-text">
                                        {currentStep.category}
                                    </span>

                                    <h2 className="text-[22px] sm:text-2xl font-black text-text leading-snug tracking-tight">
                                        {currentStep.question}
                                    </h2>

                                    <p className="text-xs text-muted leading-relaxed">
                                        {currentStep.subtitle}
                                    </p>
                                </div>

                                {/* Single-Tap Answer Cards */}
                                <div className="space-y-3">
                                    {currentStep.options.map((opt) => {
                                        const isSelected =
                                            tappedValue === opt.value ||
                                            answers[currentStep.id] === opt.value;

                                        return (
                                            <button
                                                key={opt.value}
                                                type="button"
                                                onClick={() =>
                                                    handleSelectOption(currentStep.id, opt.value)
                                                }
                                                className={`w-full text-left bg-raised/50 border rounded-2xl p-4 transition-all duration-200 cursor-pointer active:scale-[0.985] flex items-start gap-3.5 group ${
                                                    isSelected
                                                        ? 'border-muted/50 bg-raised'
                                                        : 'border-line hover:border-muted/50 hover:bg-raised'
                                                }`}
                                            >
                                                <div
                                                    className={`w-9 h-9 rounded-xl shrink-0 flex items-center justify-center border transition-colors mt-0.5 ${
                                                        isSelected
                                                            ? 'bg-raised border-muted/50'
                                                            : 'bg-raised/50 border-line group-hover:border-muted/50'
                                                    }`}
                                                >
                                                    {opt.icon}
                                                </div>

                                                <div className="flex-1 min-w-0 space-y-1">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-sm font-bold text-text leading-snug">
                                                            {opt.label}
                                                        </span>
                                                        <div
                                                            className={`w-5 h-5 rounded-full shrink-0 border flex items-center justify-center transition-all ${
                                                                isSelected
                                                                    ? 'bg-primary border-primary text-on-primary'
                                                                    : 'border-line group-hover:border-muted/50'
                                                            }`}
                                                        >
                                                            {isSelected && (
                                                                <Check className="w-3 h-3 stroke-[3]" />
                                                            )}
                                                        </div>
                                                    </div>

                                                    {opt.sublabel && (
                                                        <p className="text-[11px] text-muted leading-snug">
                                                            {opt.sublabel}
                                                        </p>
                                                    )}

                                                    {opt.badge && (
                                                        <span
                                                            className={`inline-block mt-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border ${
                                                                badgeToneClasses[
                                                                    opt.badgeTone || 'emerald'
                                                                ]
                                                            }`}
                                                        >
                                                            {opt.badge}
                                                        </span>
                                                    )}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </motion.div>
                        </AnimatePresence>
                    </div>

                    {/* Subtle Footer Note */}
                    <footer className="pt-3 text-center">
                        <span className="text-[10px] font-mono text-muted inline-flex items-center gap-1.5">
                            <Lock className="w-3 h-3 text-text" />
                            <span>Profilo crittografato localmente • Calibrazione istantanea</span>
                        </span>
                    </footer>
                </div>
            </div>
        );
    }

    // ========================================================================
    // RENDER: STEP 3 — COGNITIVE CALIBRATION LOADING (3 SECONDS)
    // ========================================================================
    if (stage === 'CALIBRATING') {
        return (
            <div className="w-full min-h-[100dvh] bg-bg text-text relative overflow-hidden flex flex-col items-center justify-center px-5 py-8">
                <div className="w-full max-w-md mx-auto flex flex-col items-center text-center space-y-7 relative z-10">
                    {/* Top Telemetry Tag */}
                    <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-raised/50 border border-line text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-text">
                        <Sparkles className="w-3.5 h-3.5 text-text animate-pulse" />
                        <span>CALIBRAZIONE COGNITIVA IN CORSO</span>
                    </div>

                    {/* Central Pulsing Quasar Bubble */}
                    <AmbientQuasarOrb variant="calibrating" />

                    {/* Progress Readout */}
                    <div className="w-full max-w-xs space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-mono">
                            <span className="text-muted">Sintesi Neuro-Comportamentale</span>
                            <span className="text-text font-black tabular-nums">
                                {calibrationProgress}%
                            </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-raised overflow-hidden">
                            <motion.div
                                className="h-full rounded-full bg-primary"
                                initial={{ width: '8%' }}
                                animate={{ width: `${calibrationProgress}%` }}
                                transition={{ duration: 0.55, ease: 'easeOut' }}
                            />
                        </div>
                    </div>

                    {/* Animated Sequential Checklist */}
                    <div className="w-full space-y-2.5 text-left">
                        {CALIBRATION_CHECKLIST.map((item, idx) => {
                            const isChecked = checkedCount > idx;
                            const isActive = checkedCount === idx;

                            return (
                                <motion.div
                                    key={item}
                                    initial={{ opacity: 0.35, y: 6 }}
                                    animate={{
                                        opacity: isChecked || isActive ? 1 : 0.4,
                                        y: 0
                                    }}
                                    transition={{ duration: 0.3 }}
                                    className={`p-3.5 rounded-2xl border flex items-center gap-3 transition-colors ${
                                        isChecked
                                            ? 'bg-raised border-muted/50 text-text'
                                            : isActive
                                            ? 'bg-raised/50 border-line text-text'
                                            : 'bg-raised/50 border-line text-muted'
                                    }`}
                                >
                                    <div
                                        className={`w-5 h-5 rounded-full shrink-0 flex items-center justify-center transition-all ${
                                            isChecked
                                                ? 'bg-primary text-on-primary'
                                                : isActive
                                                ? 'border-2 border-muted/50 border-t-transparent animate-spin'
                                                : 'border border-line'
                                        }`}
                                    >
                                        {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                                    </div>
                                    <span className="text-xs font-medium leading-snug">{item}</span>
                                </motion.div>
                            );
                        })}
                    </div>
                </div>
            </div>
        );
    }

    // ========================================================================
    // RENDER: STEP 4 — PERSONALIZED DIAGNOSTIC RESULT & SIGNUP CONVERSION
    // ========================================================================
    const activeResult = diagnosticResult;
    if (!activeResult) {
        return null;
    }

    const riskTheme =
        activeResult.riskLevel === 'CRITICO'
            ? {
                  badgeBg: 'bg-negative/[0.06] border-negative/30 text-negative',
                  scoreColor: 'text-negative',
                  barColor: 'bg-negative',
                  cardBorder: 'border-negative/30'
              }
            : activeResult.riskLevel === 'ALTO'
            ? {
                  badgeBg: 'bg-raised border-muted/50 text-text',
                  scoreColor: 'text-text',
                  barColor: 'bg-primary',
                  cardBorder: 'border-muted/50'
              }
            : activeResult.riskLevel === 'MODERATO'
            ? {
                  badgeBg: 'bg-raised border-muted/50 text-text',
                  scoreColor: 'text-text',
                  barColor: 'bg-primary',
                  cardBorder: 'border-muted/50'
              }
            : {
                  badgeBg: 'bg-raised border-muted/50 text-text',
                  scoreColor: 'text-text',
                  barColor: 'bg-primary',
                  cardBorder: 'border-muted/50'
              };

    const protocolAccentDot: Record<'emerald' | 'amber' | 'rose' | 'cyan', string> = {
        emerald: 'bg-raised text-text border-muted/50',
        amber: 'bg-raised text-text border-muted/50',
        rose: 'bg-bg text-negative border-negative/30',
        cyan: 'bg-raised text-text border-muted/50'
    };

    return (
        <div className="w-full min-h-[100dvh] bg-bg text-text relative overflow-x-hidden flex flex-col">
            <div className="w-full max-w-md mx-auto min-h-[100dvh] flex flex-col px-5 pt-[max(env(safe-area-inset-top,18px),20px)] pb-[max(env(safe-area-inset-bottom,22px),26px)] relative z-10 space-y-5">
                {/* Top Action Row */}
                <header className="flex items-center justify-between">
                    <button
                        type="button"
                        onClick={handleReviewAnswers}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 -ml-1 rounded-xl bg-raised/50 hover:bg-raised border border-line text-xs font-semibold text-muted transition cursor-pointer"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Rivedi risposte</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleRestartDiagnostic}
                        className="inline-flex items-center gap-1 text-[11px] font-mono text-muted hover:text-text transition cursor-pointer"
                    >
                        <RotateCcw className="w-3 h-3" />
                        <span>Rifai test</span>
                    </button>
                </header>

                {/* Main Premium Diagnosis Card */}
                <motion.section
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45 }}
                    className={`rounded-3xl bg-raised/50 border ${riskTheme.cardBorder} p-5 space-y-5`}
                >
                    {/* Alert Badge + Title */}
                    <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-black uppercase tracking-wider border ${riskTheme.badgeBg}`}
                            >
                                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                                <span>RISCHIO EMOTIVO: {activeResult.riskLevel}</span>
                            </span>

                            <span className="text-[11px] font-mono text-muted">
                                {activeResult.derivedPreferences.preferredMarketLabel}
                            </span>
                        </div>

                        <h2 className="text-xl sm:text-2xl font-black text-text leading-tight tracking-tight">
                            La tua Diagnosi Comportamentale è pronta
                        </h2>
                    </div>

                    {/* Emotional Risk Indicator Box */}
                    <div className="p-4 rounded-2xl bg-bg border border-line space-y-3">
                        <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1">
                                <span className="text-[10px] font-mono uppercase tracking-wider text-muted block">
                                    Indice di Rischio Emotivo
                                </span>
                                <p className="text-xs sm:text-[13px] font-extrabold text-text leading-snug">
                                    {activeResult.riskBadgeTitle}
                                </p>
                            </div>
                            <div className="text-right shrink-0">
                                <span
                                    className={`text-2xl font-black font-mono tabular-nums ${riskTheme.scoreColor}`}
                                >
                                    {activeResult.riskScore}
                                </span>
                                <span className="text-[10px] font-mono text-muted block">
                                    / 100
                                </span>
                            </div>
                        </div>

                        {/* Risk Bar */}
                        <div className="w-full h-2 rounded-full bg-raised/50 overflow-hidden">
                            <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${activeResult.riskScore}%` }}
                                transition={{ duration: 0.7, ease: 'easeOut' }}
                                className={`h-full rounded-full ${riskTheme.barColor}`}
                            />
                        </div>

                        {/* System 1 vs System 2 Balance */}
                        <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[10px]">
                            <div className="p-2.5 rounded-xl bg-raised/50 border border-line">
                                <span className="text-muted block">Sistema 1 (Impulsivo)</span>
                                <strong className={`text-sm font-black ${riskTheme.scoreColor}`}>
                                    {activeResult.system1Percent}%
                                </strong>
                            </div>
                            <div className="p-2.5 rounded-xl bg-raised/50 border border-line">
                                <span className="text-muted block">Sistema 2 (Analitico)</span>
                                <strong className="text-sm font-black text-text">
                                    {activeResult.system2Percent}%
                                </strong>
                            </div>
                        </div>

                        <p className="text-[11px] text-muted leading-relaxed pt-0.5">
                            {activeResult.riskSummary}
                        </p>
                    </div>

                    {/* Recommended Tailored Protocols */}
                    <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-text">
                                Protocollo Consigliato su Misura
                            </span>
                            <span className="text-[10px] font-mono text-muted">
                                Auto-configurato
                            </span>
                        </div>

                        <div className="space-y-2.5">
                            {activeResult.recommendedProtocols.map((protocol) => (
                                <div
                                    key={protocol.id}
                                    className="p-3.5 rounded-2xl bg-raised/50 border border-line space-y-1.5"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="flex items-start gap-2">
                                            <CheckCircle2 className="w-4 h-4 text-text shrink-0 mt-0.5" />
                                            <h3 className="text-xs font-extrabold text-text leading-snug">
                                                {protocol.title}
                                            </h3>
                                        </div>
                                        <span
                                            className={`shrink-0 px-2 py-0.5 rounded-md text-[9px] font-mono font-black border ${
                                                protocolAccentDot[protocol.accent]
                                            }`}
                                        >
                                            {protocol.tag}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-muted leading-relaxed pl-6">
                                        {protocol.description}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </div>
                </motion.section>

                {/* Primary Unlock CTA -> Sign Up */}
                <motion.footer
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45, delay: 0.15 }}
                    className="space-y-3 pt-1 mt-auto"
                >
                    <button
                        type="button"
                        onClick={() => {
                            triggerHaptic('calm');
                            const completedAnswers = answers as Required<DiagnosticAnswers>;
                            saveDiagnosticProfile(completedAnswers, activeResult);
                            onUnlockSignup(activeResult, completedAnswers);
                        }}
                        className="group relative w-full min-h-[56px] px-5 py-4 rounded-2xl bg-primary hover:bg-primary/90 active:scale-[0.98] text-on-primary font-black text-sm sm:text-[15px] tracking-tight transition-all flex items-center justify-center gap-2 overflow-hidden cursor-pointer"
                    >
                        <span>Crea il tuo Account e Attiva il Protocollo →</span>
                    </button>

                    <div className="text-center">
                        <button
                            type="button"
                            onClick={() => {
                                triggerHaptic('click');
                                onGoToLogin();
                            }}
                            className="text-xs text-muted hover:text-text transition py-1.5 px-3 cursor-pointer"
                        >
                            Hai già un account?{' '}
                            <span className="text-text font-bold underline underline-offset-4">
                                Accedi
                            </span>
                        </button>
                    </div>
                </motion.footer>
            </div>
        </div>
    );
};

export default OnboardingFunnel;
