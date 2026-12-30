// ============================================================================
// TRADYX ULYSSES RE-CENTERING PROTOCOL MODAL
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
            <div className="relative w-full max-w-lg bg-surface border border-negative/30 rounded-3xl p-5 sm:p-6 flex flex-col font-sans space-y-4 max-h-[92vh] overflow-y-auto scrollbar-thin">
                
                {/* Header Badge & Close Button */}
                <div className="flex items-start justify-between gap-3 border-b border-line pb-3.5">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-full text-[9px] font-mono font-black uppercase tracking-wider bg-negative/[0.06] text-negative border border-negative/30 flex items-center gap-1.5">
                                <ShieldAlert className="w-3 h-3 text-negative animate-pulse" />
                                <span>FRIZIONE ATTIVA • SISTEMA 2 TRIGGER</span>
                            </span>
                        </div>
                        <h2 className="text-base sm:text-lg font-black text-text font-mono tracking-tight flex items-center gap-2">
                            <span>ULYSSES RE-CENTERING PROTOCOL</span>
                        </h2>
                        <p className="text-[11px] text-muted font-mono leading-relaxed">
                            L'amigdala sta bypassando la corteccia prefrontale (PFC). Risolvi la <strong className="text-text">Triade di Sblocco Razionale</strong> per ripristinare il controllo analitico.
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-xl glass-subcard text-muted hover:text-text hover:bg-raised transition cursor-pointer shrink-0"
                        title="Annulla inserimento"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Alarm Trigger Reason Banner */}
                <div className="p-3 rounded-xl bg-negative/[0.06] border border-negative/30 flex items-center gap-2.5 text-xs font-mono text-negative">
                    <AlertTriangle className="w-4 h-4 text-negative shrink-0" />
                    <div className="leading-tight">
                        <strong className="text-negative">Sequenza Critica Rilevata: </strong>
                        <span>{reason}</span>
                    </div>
                </div>

                {/* Step Progress Indicators */}
                <div className="grid grid-cols-3 gap-2 py-1 font-mono text-[10px]">
                    <div className={`p-2 rounded-xl text-center border transition-all ${
                        currentStep === 1 
                            ? 'bg-raised border-muted/50 text-text font-black'
                            : currentStep > 1 
                            ? 'bg-raised border-muted/50 text-text font-bold'
                            : 'glass-subcard text-muted'
                    }`}>
                        1. Fisiologia
                    </div>

                    <div className={`p-2 rounded-xl text-center border transition-all ${
                        currentStep === 2 
                            ? 'bg-raised border-muted/50 text-text font-black'
                            : currentStep > 2 
                            ? 'bg-raised border-muted/50 text-text font-bold'
                            : 'glass-subcard text-muted'
                    }`}>
                        2. Fatti vs Bias
                    </div>

                    <div className={`p-2 rounded-xl text-center border transition-all ${
                        currentStep === 3 
                            ? 'bg-raised border-muted/50 text-text font-black'
                            : currentStep === 4 
                            ? 'bg-raised border-muted/50 text-text font-bold'
                            : 'glass-subcard text-muted'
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
                            <span className="text-[10px] font-mono text-text uppercase tracking-widest font-bold">
                                Domanda 1 di 3 • Autoconsapevolezza Somatica
                            </span>
                            <h3 className="text-sm font-extrabold text-text">
                                Qual è il tuo livello di attivazione corporea attuale?
                            </h3>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {[
                                { key: 'CALMO', title: 'Calmo', desc: 'Respiro regolare, battito stabile, mente lucida' },
                                { key: 'BATTITO_ACCELERATO', title: 'Battito Accelerato', desc: 'Tachicardia da adrenalina, respiro toracico corto' },
                                { key: 'TENSIONE_MUSCOLARE', title: 'Tensione Muscolare', desc: 'Spalle/mascella serrate, agitazione motoria' },
                                { key: 'RUMINAZIONE', title: 'Ruminazione', desc: 'Pensieri ossessivi ricorrenti sulla perdita subita' }
                            ].map((opt) => (
                                <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() => handleSelectPhysiology(opt.key as PhysiologicalState)}
                                    className="p-3.5 rounded-2xl glass-panel hover:border-muted/50 hover:bg-raised text-left transition active:scale-98 cursor-pointer flex flex-col space-y-1 group border border-line"
                                >
                                    <div className="flex items-center justify-between text-xs font-mono font-black text-text group-hover:text-text">
                                        <span>{opt.title}</span>
                                        <ArrowRight className="w-3.5 h-3.5 text-muted group-hover:text-text group-hover:translate-x-1 transition-transform" />
                                    </div>
                                    <p className="text-[10px] text-muted font-mono leading-tight">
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
                            <span className="text-[10px] font-mono text-text uppercase tracking-widest font-bold">
                                Domanda 2 di 3 • Test di Oggettività
                            </span>
                            <h3 className="text-sm font-extrabold text-text">
                                L'operazione che stai per fare rispetta al 100% il tuo piano oggettivo scritto?
                            </h3>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5">
                            <button
                                type="button"
                                onClick={() => handleSelectCompliance('YES_PLANNED')}
                                className="p-4 rounded-2xl glass-panel hover:border-muted/50 hover:bg-raised text-left transition active:scale-98 cursor-pointer border border-line group"
                            >
                                <div className="flex items-center justify-between text-xs font-mono font-black text-text">
                                    <span>SÌ, È A PIANO</span>
                                    <CheckCircle2 className="w-4 h-4 text-text" />
                                </div>
                                <p className="text-[11px] text-muted font-mono mt-1 leading-snug">
                                    Setup valido con edge statistico, punto di invalidazione chiaro e Stop Loss predefinito.
                                </p>
                            </button>

                            <button
                                type="button"
                                onClick={() => handleSelectCompliance('NO_REVENGE')}
                                className="p-4 rounded-2xl glass-panel hover:border-muted/50 hover:bg-raised text-left transition active:scale-98 cursor-pointer border border-negative/30 group"
                            >
                                <div className="flex items-center justify-between text-xs font-mono font-black text-negative">
                                    <span>NO, VOGLIO RECUPERARE</span>
                                    <AlertTriangle className="w-4 h-4 text-negative" />
                                </div>
                                <p className="text-[11px] text-muted font-mono mt-1 leading-snug">
                                    Voglio compensare la perdita precedente e cancellare il drawdown con un trade rapido.
                                </p>
                            </button>
                        </div>
                    </div>
                )}

                {/* DOPAMINE LOOP WARNING (SE SCEGLIE "NO, VOGLIO RECUPERARE") */}
                {currentStep === 2 && showDopamineLoopWarning && (
                    <div className="space-y-3.5 animate-in zoom-in-95 duration-200">
                        <div className="p-4 rounded-2xl bg-negative/[0.06] border border-negative/30 text-left space-y-2.5">
                            <div className="flex items-center gap-2 text-negative font-mono font-black text-xs uppercase">
                                <AlertTriangle className="w-4 h-4 text-negative animate-pulse shrink-0" />
                                <span>LOOP DOPAMINERGICO RILEVATO</span>
                            </div>

                            <p className="text-xs text-negative leading-relaxed font-mono">
                                Stai agendo sotto l'impulso dell'amigdala: il cervello cerca una scarica dopaminergica immediata per sedare il dolore della perdita. In questo stato, la probabilità statistica di subire un'ulteriore perdita supera l'82%.
                            </p>

                            <div className="p-3 rounded-xl bg-bg/50 border border-negative/30 text-[11px] font-mono text-text">
                                <strong className="text-negative">Esortazione Clinica: </strong>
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
                                className="w-full py-3 px-4 rounded-xl bg-negative hover:bg-negative/90 text-on-primary font-mono text-xs font-black uppercase transition active:scale-95 cursor-pointer flex items-center justify-center gap-2"
                            >
                                <Clock className="w-4 h-4" />
                                <span>Chiudi Piattaforma (20 min)</span>
                            </button>

                            <button
                                type="button"
                                onClick={handleResetTriad}
                                className="w-full py-3 px-4 rounded-xl glass-subcard hover:bg-raised text-muted font-mono text-xs font-bold transition active:scale-95 cursor-pointer flex items-center justify-center gap-2"
                            >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Rivaluta con Rigore</span>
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
                            <span className="text-[10px] font-mono text-text uppercase tracking-widest font-bold">
                                Domanda 3 di 3 • Esecuzione Disciplinata
                            </span>
                            <h3 className="text-sm font-extrabold text-text">
                                Qual è la singola azione corretta adesso?
                            </h3>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5">
                            <button
                                type="button"
                                onClick={() => handleSelectProceduralAction('EXECUTE_WITH_SL')}
                                className="p-4 rounded-2xl glass-panel hover:border-muted/50 hover:bg-raised text-left transition active:scale-98 cursor-pointer border border-line group"
                            >
                                <div className="flex items-center justify-between text-xs font-mono font-black text-text">
                                    <span>ESEGUI CON STOP LOSS DEFINITO</span>
                                    <CheckCircle2 className="w-4 h-4 text-text" />
                                </div>
                                <p className="text-[11px] text-muted font-mono mt-1 leading-snug">
                                    Risk per trade entro i parametri, size regolata, Stop Loss posizionato a macchina senza eccezioni.
                                </p>
                            </button>

                            <button
                                type="button"
                                onClick={() => handleSelectProceduralAction('CLOSE_PLATFORM')}
                                className="p-4 rounded-2xl glass-panel hover:border-muted/50 hover:bg-raised text-left transition active:scale-98 cursor-pointer border border-line group"
                            >
                                <div className="flex items-center justify-between text-xs font-mono font-black text-text">
                                    <span>CHIUDI LA PIATTAFORMA PER 20 MINUTI</span>
                                    <Clock className="w-4 h-4 text-text" />
                                </div>
                                <p className="text-[11px] text-muted font-mono mt-1 leading-snug">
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
                            <h3 className="text-base font-black text-text font-mono">
                                CORTECCIA PREFRONTALE RIATTIVATA
                            </h3>
                            <p className="text-xs text-text font-mono">
                                Triade superata in 10 secondi. Il form di inserimento è sbloccato.
                            </p>
                        </div>
                    </div>
                )}

                {/* Footer Cancel Action */}
                {currentStep !== 4 && (
                    <div className="pt-2 border-t border-line flex items-center justify-between text-[11px] font-mono">
                        <span className="text-muted">
                            Frizione attiva: tempo stimato ~10s
                        </span>
                        <button
                            type="button"
                            onClick={onClose}
                            className="text-muted hover:text-negative transition cursor-pointer underline"
                        >
                            Annulla inserimento (Conserva capitale)
                        </button>
                    </div>
                )}

            </div>
        </div>
    );

    return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
