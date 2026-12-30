// ============================================================================
// TRADYX Tre domande prima di entrare MODAL
// (src/components/UlyssesProtocolModal.tsx)
// Active Neuro-Behavioral Friction Protocol (Prefrontal Cortex Activation)
// Clinical Framework: Rational Unlock Triad to neutralize amygdala hijacking
// ============================================================================

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
    BrainCircuit, 
    ShieldAlert, 
    CheckCircle2, 
    AlertTriangle, 
    HeartPulse, 
    Scale, 
    Compass, 
    X, 
    ArrowRight, 
    RotateCcw,
    Sparkles,
    Clock
} from 'lucide-react';
import { triggerHaptic } from '../services/circuitBreakerService';
import { recordNeuralEvent } from '../services/tradyxNeuralContext';

interface UlyssesProtocolModalProps {
    isOpen: boolean;
    reason: string;
    onUnlockSuccess: () => void;
    onClose: () => void;
    onTakeBreak?: (minutes: number) => void;
}

type PhysiologicalState = 'CALMO' | 'BATTITO_ACCELERATO' | 'TENSIONE_MUSCOLARE' | 'RUMINAZIONE';

export const UlyssesProtocolModal: React.FC<UlyssesProtocolModalProps> = ({
    isOpen,
    reason,
    onUnlockSuccess,
    onClose,
    onTakeBreak
}) => {
    // Triad Step: 1 = Stato Fisiologico, 2 = Fatti vs Interpretazioni, 3 = Azione Procedurale, 4 = Success
    const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);

    // Answers state
    const [physiologicalState, setPhysiologicalState] = useState<PhysiologicalState | null>(null);
    const [planCompliance, setPlanCompliance] = useState<'YES_PLANNED' | 'NO_REVENGE' | null>(null);
    const [proceduralAction, setProceduralAction] = useState<'EXECUTE_WITH_SL' | 'CLOSE_PLATFORM' | null>(null);

    // Dopamine Loop Warning Flag
    const [showDopamineLoopWarning, setShowDopamineLoopWarning] = useState<boolean>(false);

    useEffect(() => {
        if (isOpen) {
            recordNeuralEvent(
                'ULYSSES_TRIGGERED',
                `Attivato Protocollo Ulysses: ${reason.slice(0, 120)}`
            );
        }
    }, [isOpen, reason]);

    if (!isOpen) return null;

    const handleSelectPhysiology = (state: PhysiologicalState) => {
        triggerHaptic('click');
        setPhysiologicalState(state);
        setCurrentStep(2);
    };

    const handleSelectCompliance = (choice: 'YES_PLANNED' | 'NO_REVENGE') => {
        triggerHaptic('click');
        setPlanCompliance(choice);
        if (choice === 'NO_REVENGE') {
            triggerHaptic('tilt');
            setShowDopamineLoopWarning(true);
        } else {
            setShowDopamineLoopWarning(false);
            setCurrentStep(3);
        }
    };

    const handleSelectProceduralAction = (action: 'EXECUTE_WITH_SL' | 'CLOSE_PLATFORM') => {
        setProceduralAction(action);
        if (action === 'CLOSE_PLATFORM') {
            triggerHaptic('calm');
            recordNeuralEvent('ULYSSES_BREAK', 'Utente ha scelto pausa disciplinata di 20 min nel Protocollo Ulysses');
            if (onTakeBreak) onTakeBreak(20);
            onClose();
        } else {
            triggerHaptic('calm');
            recordNeuralEvent('ULYSSES_UNLOCKED', 'Superata Triade di Sblocco Razionale Ulysses (esecuzione con SL rigido)');
            setCurrentStep(4);
            setTimeout(() => {
                onUnlockSuccess();
            }, 900);
        }
    };

    const handleResetTriad = () => {
        triggerHaptic('click');
        setCurrentStep(1);
        setPhysiologicalState(null);
        setPlanCompliance(null);
        setShowDopamineLoopWarning(false);
        setProceduralAction(null);
    };

    const modalContent = (
        <div className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 select-none animate-in fade-in duration-200">
            <div className="relative w-full max-w-lg bg-surface border border-negative/30 rounded-3xl p-5 sm:p-6 flex flex-col space-y-4 max-h-[92vh] overflow-y-auto scrollbar-thin">
                
                {/* Header Badge & Close Button */}
                <div className="flex items-start justify-between gap-3 border-b border-line pb-3.5">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-full text-[13px] font-semibold tint tone-negative tone-text flex items-center gap-1.5">
                                <ShieldAlert className="w-3 h-3 text-negative" />
                                <span>Fermati un momento</span>
                            </span>
                        </div>
                        <h2 className="text-lg font-semibold text-text tracking-tight flex items-center gap-2">
                            <span>Tre domande prima di entrare</span>
                        </h2>
                        <p className="text-[13px] text-muted leading-relaxed">
                            Rispondi con calma, poi potrai registrare il trade.
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-xl bg-bg text-muted hover:text-text hover:bg-raised transition cursor-pointer shrink-0"
                        title="Annulla inserimento"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Alarm Trigger Reason Banner */}
                <div className="p-3 rounded-xl tint tone-negative flex items-center gap-2.5 text-sm text-text">
                    <AlertTriangle className="w-4 h-4 text-negative shrink-0" />
                    <div className="leading-tight">
                        <strong className="font-semibold">Perché ti fermiamo: </strong>
                        <span>{reason}</span>
                    </div>
                </div>

                {/* Step Progress Indicators */}
                <div className="grid grid-cols-3 gap-2 py-1 text-[13px]">
                    <div className={`p-2 rounded-xl text-center border transition-all ${
                        currentStep === 1 
                            ? 'bg-raised border-muted/50 text-text font-semibold'
                            : currentStep > 1 
                            ? 'bg-raised border-muted/50 text-text font-medium'
                            : 'bg-bg text-muted border-transparent'
                    }`}>
                        1. Corpo
                    </div>

                    <div className={`p-2 rounded-xl text-center border transition-all ${
                        currentStep === 2 
                            ? 'bg-raised border-muted/50 text-text font-semibold'
                            : currentStep > 2 
                            ? 'bg-raised border-muted/50 text-text font-medium'
                            : 'bg-bg text-muted border-transparent'
                    }`}>
                        2. Piano
                    </div>

                    <div className={`p-2 rounded-xl text-center border transition-all ${
                        currentStep === 3 
                            ? 'bg-raised border-muted/50 text-text font-semibold'
                            : currentStep === 4 
                            ? 'bg-raised border-muted/50 text-text font-medium'
                            : 'bg-bg text-muted border-transparent'
                    }`}>
                        3. Azione
                    </div>
                </div>

                {/* ========================================================================= */}
                {/* STEP 1: STATO FISIOLOGICO                                                 */}
                {/* ========================================================================= */}
                {currentStep === 1 && (
                    <div className="space-y-3.5 animate-in fade-in duration-200">
                        <div className="space-y-1">
                            <span className="text-[13px] text-text font-medium">
                                Domanda 1 di 3
                            </span>
                            <h3 className="text-sm font-semibold text-text">
                                Come ti senti in questo momento?
                            </h3>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {[
                                { key: 'CALMO', title: 'Calmo', desc: 'Respiro regolare, battito stabile, mente lucida' },
                                { key: 'BATTITO_ACCELERATO', title: 'Battito accelerato', desc: 'Tachicardia da adrenalina, respiro toracico corto' },
                                { key: 'TENSIONE_MUSCOLARE', title: 'Tensione muscolare', desc: 'Spalle/mascella serrate, agitazione motoria' },
                                { key: 'RUMINAZIONE', title: 'Ruminazione', desc: 'Pensieri ossessivi ricorrenti sulla perdita subita' }
                            ].map((opt) => (
                                <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() => handleSelectPhysiology(opt.key as PhysiologicalState)}
                                    className="p-3.5 rounded-2xl bg-bg hover:bg-raised text-left transition active:scale-98 cursor-pointer flex flex-col space-y-1 group border border-line"
                                >
                                    <div className="flex items-center justify-between text-[13px] font-semibold text-text group-hover:text-text">
                                        <span>{opt.title}</span>
                                        <ArrowRight className="w-3.5 h-3.5 text-muted group-hover:text-text group-hover:translate-x-1 transition-transform" />
                                    </div>
                                    <p className="text-[13px] text-muted leading-tight">
                                        {opt.desc}
                                    </p>
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* ========================================================================= */}
                {/* STEP 2: FATTI VS INTERPRETAZIONI                                          */}
                {/* ========================================================================= */}
                {currentStep === 2 && !showDopamineLoopWarning && (
                    <div className="space-y-3.5 animate-in fade-in duration-200">
                        <div className="space-y-1">
                            <span className="text-[13px] text-text font-medium">
                                Domanda 2 di 3
                            </span>
                            <h3 className="text-sm font-semibold text-text">
                                L'operazione che stai per fare rispetta al 100% il tuo piano oggettivo scritto?
                            </h3>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5">
                            <button
                                type="button"
                                onClick={() => handleSelectCompliance('YES_PLANNED')}
                                className="p-4 rounded-2xl bg-bg hover:bg-raised text-left transition active:scale-98 cursor-pointer border border-line group"
                            >
                                <div className="flex items-center justify-between text-[13px] font-semibold text-text">
                                    <span>Sì, è nel piano</span>
                                    <CheckCircle2 className="w-4 h-4 text-text" />
                                </div>
                                <p className="text-[13px] text-muted mt-1 leading-snug">
                                    Setup valido con edge statistico, punto di invalidazione chiaro e Stop Loss predefinito.
                                </p>
                            </button>

                            <button
                                type="button"
                                onClick={() => handleSelectCompliance('NO_REVENGE')}
                                className="p-4 rounded-2xl bg-bg hover:bg-raised text-left transition active:scale-98 cursor-pointer border border-negative/30 group"
                            >
                                <div className="flex items-center justify-between text-[13px] font-semibold text-negative">
                                    <span>No, voglio recuperare</span>
                                    <AlertTriangle className="w-4 h-4 text-negative" />
                                </div>
                                <p className="text-[13px] text-muted mt-1 leading-snug">
                                    Voglio compensare la perdita precedente e cancellare il drawdown con un trade rapido.
                                </p>
                            </button>
                        </div>
                    </div>
                )}

                {/* DOPAMINE LOOP WARNING (SE SCEGLIE "No, voglio recuperare") */}
                {currentStep === 2 && showDopamineLoopWarning && (
                    <div className="space-y-3.5 animate-in zoom-in-95 duration-200">
                        <div className="p-4 rounded-2xl tint tone-negative text-left space-y-2.5">
                            <div className="flex items-center gap-2 tone-text font-semibold text-sm">
                                <AlertTriangle className="w-4 h-4 text-negative shrink-0" />
                                <span>Stai cercando di recuperare</span>
                            </div>

                            <p className="text-sm text-text leading-relaxed">
                                Stai agendo sotto l'impulso dell'amigdala: il cervello cerca una scarica dopaminergica immediata per sedare il dolore della perdita. In questo stato, la probabilità statistica di subire un'ulteriore perdita supera l'82%.
                            </p>

                            <div className="p-3 rounded-xl bg-bg/50 border border-negative/30 text-[13px] text-text">
                                <strong className="text-negative">Il consiglio: </strong>
                                Fermati adesso. La disciplina non si misura quando il mercato è facile, ma nella capacità di astenersi dall'operare durante il tilt.
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                            <button
                                type="button"
                                onClick={() => {
                                    if (onTakeBreak) onTakeBreak(20);
                                    onClose();
                                }}
                                className="w-full py-3 px-4 rounded-xl bg-negative hover:bg-negative/90 text-bg text-[13px] font-semibold transition active:scale-95 cursor-pointer flex items-center justify-center gap-2"
                            >
                                <Clock className="w-4 h-4" />
                                <span>Mi fermo per 20 minuti</span>
                            </button>

                            <button
                                type="button"
                                onClick={handleResetTriad}
                                className="w-full py-3 px-4 rounded-xl bg-raised hover:bg-line text-muted text-[13px] font-medium transition active:scale-95 cursor-pointer flex items-center justify-center gap-2"
                            >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Ricomincia</span>
                            </button>
                        </div>
                    </div>
                )}

                {/* ========================================================================= */}
                {/* STEP 3: AZIONE PROCEDURALE                                                */}
                {/* ========================================================================= */}
                {currentStep === 3 && (
                    <div className="space-y-3.5 animate-in fade-in duration-200">
                        <div className="space-y-1">
                            <span className="text-[13px] text-text font-medium">
                                Domanda 3 di 3
                            </span>
                            <h3 className="text-sm font-semibold text-text">
                                Qual è la singola azione corretta adesso?
                            </h3>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5">
                            <button
                                type="button"
                                onClick={() => handleSelectProceduralAction('EXECUTE_WITH_SL')}
                                className="p-4 rounded-2xl bg-bg hover:bg-raised text-left transition active:scale-98 cursor-pointer border border-line group"
                            >
                                <div className="flex items-center justify-between text-[13px] font-semibold text-text">
                                    <span>Entro con lo stop loss definito</span>
                                    <CheckCircle2 className="w-4 h-4 text-text" />
                                </div>
                                <p className="text-[13px] text-muted mt-1 leading-snug">
                                    Risk per trade entro i parametri, size regolata, Stop Loss posizionato a macchina senza eccezioni.
                                </p>
                            </button>

                            <button
                                type="button"
                                onClick={() => handleSelectProceduralAction('CLOSE_PLATFORM')}
                                className="p-4 rounded-2xl bg-bg hover:bg-raised text-left transition active:scale-98 cursor-pointer border border-line group"
                            >
                                <div className="flex items-center justify-between text-[13px] font-semibold text-text">
                                    <span>Mi fermo per 20 minuti</span>
                                    <Clock className="w-4 h-4 text-text" />
                                </div>
                                <p className="text-[13px] text-muted mt-1 leading-snug">
                                    Pausa fisiologica per consentire il decadimento del cortisolo e azzerare il sovraccarico cognitivo.
                                </p>
                            </button>
                        </div>
                    </div>
                )}

                {/* ========================================================================= */}
                {/* STEP 4: SUCCESS RE-CENTERED                                               */}
                {/* ========================================================================= */}
                {currentStep === 4 && (
                    <div className="py-6 text-center space-y-3 animate-in zoom-in-95 duration-200">
                        <div className="w-14 h-14 mx-auto rounded-full bg-raised border border-primary flex items-center justify-center text-text">
                            <CheckCircle2 className="w-8 h-8" />
                        </div>

                        <div className="space-y-1">
                            <h3 className="text-base font-semibold text-text">
                                Puoi continuare
                            </h3>
                            <p className="text-[13px] text-text">
                                Il modulo per registrare il trade è di nuovo attivo.
                            </p>
                        </div>
                    </div>
                )}

                {/* Footer Cancel Action */}
                {currentStep !== 4 && (
                    <div className="pt-2 border-t border-line flex items-center justify-between text-[13px]">
                        <span className="text-muted">
                            Circa 10 secondi
                        </span>
                        <button
                            type="button"
                            onClick={onClose}
                            className="text-muted hover:text-negative transition cursor-pointer underline"
                        >
                            Annulla il trade
                        </button>
                    </div>
                )}

            </div>
        </div>
    );

    return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
