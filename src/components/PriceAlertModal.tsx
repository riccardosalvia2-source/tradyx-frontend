// ============================================================================
// TRADYX PRICE ALERT CONFIGURATION MODAL (src/components/PriceAlertModal.tsx)
// Dark Fintech Glassmorphic Modal with Quick Target Offsets & Notification Sync
// ============================================================================

import React, { useState, useEffect } from 'react';
import { 
    Bell, 
    X, 
    Check, 
    TrendingUp, 
    TrendingDown, 
    Trash2, 
    ToggleLeft, 
    ToggleRight, 
    Sparkles, 
    AlertCircle, 
    Clock 
} from 'lucide-react';
import { 
    PriceAlert, 
    getStoredAlerts, 
    createPriceAlert, 
    deletePriceAlert, 
    togglePriceAlert, 
    requestNotificationPermission 
} from '../services/priceAlertService';
import { formatPrice } from '../services/marketWatchService';
import { triggerHaptic } from '../services/circuitBreakerService';
import { recordNeuralEvent } from '../services/tradyxNeuralContext';

interface PriceAlertModalProps {
    symbol: string;
    currentPrice: number;
    isOpen: boolean;
    onClose: () => void;
    onAlertCreated?: (alert: PriceAlert) => void;
}

export const PriceAlertModal: React.FC<PriceAlertModalProps> = ({
    symbol,
    currentPrice,
    isOpen,
    onClose,
    onAlertCreated
}) => {
    const cleanSymbol = symbol.replace('/USD', '').replace('USDT', '').toUpperCase();

    const [targetPriceInput, setTargetPriceInput] = useState<string>(
        currentPrice > 0 ? (currentPrice * 1.01).toFixed(currentPrice > 100 ? 2 : 4) : ''
    );
    const [condition, setCondition] = useState<'ABOVE' | 'BELOW'>('ABOVE');
    const [note, setNote] = useState<string>('');
    const [alertsList, setAlertsList] = useState<PriceAlert[]>([]);
    const [permissionStatus, setPermissionStatus] = useState<string>('default');
    const [savedSuccess, setSavedSuccess] = useState<boolean>(false);

    useEffect(() => {
        if (typeof window !== 'undefined' && 'Notification' in window) {
            setPermissionStatus(Notification.permission);
        }
        if (isOpen) {
            refreshAlerts();
            setTargetPriceInput(
                currentPrice > 0 ? (currentPrice * (condition === 'ABOVE' ? 1.015 : 0.985)).toFixed(currentPrice > 100 ? 2 : 4) : ''
            );
        }
    }, [isOpen, cleanSymbol, currentPrice]);

    const refreshAlerts = () => {
        const all = getStoredAlerts();
        setAlertsList(all.filter(a => a.symbol === cleanSymbol));
    };

    const handleQuickOffset = (multiplier: number) => {
        triggerHaptic('click');
        const calculated = currentPrice * multiplier;
        setTargetPriceInput(calculated.toFixed(currentPrice > 100 ? 2 : 4));
        if (multiplier >= 1) {
            setCondition('ABOVE');
        } else {
            setCondition('BELOW');
        }
    };

    const handleSaveAlert = async () => {
        const parsedTarget = parseFloat(targetPriceInput);
        if (isNaN(parsedTarget) || parsedTarget <= 0) return;

        triggerHaptic('success');
        await requestNotificationPermission();

        const created = createPriceAlert({
            symbol: cleanSymbol,
            targetPrice: parsedTarget,
            condition,
            note
        });
        recordNeuralEvent(
            'PRICE_ALERT_CREATED',
            `Creato Price Alert su ${cleanSymbol} (${condition} ${parsedTarget})`,
            { symbol: cleanSymbol, targetPrice: parsedTarget }
        );

        refreshAlerts();
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 2000);

        if (onAlertCreated) {
            onAlertCreated(created);
        }
    };

    const handleDeleteAlert = (id: string) => {
        triggerHaptic('click');
        deletePriceAlert(id);
        recordNeuralEvent('PRICE_ALERT_DELETED', `Eliminato Price Alert su ${cleanSymbol}`, {
            symbol: cleanSymbol
        });
        refreshAlerts();
    };

    const handleToggleAlert = (id: string) => {
        triggerHaptic('click');
        togglePriceAlert(id);
        refreshAlerts();
    };

    if (!isOpen) return null;

    return (
        <div 
            className="fixed inset-0 z-[10000] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
            onClick={onClose}
        >
            <div 
                className="w-full max-w-md bg-surface border border-line rounded-t-3xl sm:rounded-3xl p-5 max-h-[90vh] overflow-y-auto space-y-4 font-sans text-text animate-in slide-in-from-bottom duration-300"
                onClick={(e) => e.stopPropagation()}
            >
                {/* iOS Handle for Mobile */}
                <div className="w-12 h-1.5 bg-raised rounded-full mx-auto -mt-1 mb-2 sm:hidden" />

                {/* Header */}
                <div className="flex items-center justify-between border-b border-line pb-3">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-raised border border-line flex items-center justify-center">
                            <Bell className="w-4 h-4 text-text" />
                        </div>
                        <div>
                            <h3 className="text-sm font-black font-mono tracking-tight uppercase">
                                CREA ALLARME PREZZO
                            </h3>
                            <p className="text-[10px] font-mono text-muted">
                                Asset: <strong className="text-text">{cleanSymbol}</strong> • Notifiche Real-Time
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 text-muted hover:text-text rounded-xl bg-raised/50 hover:bg-raised transition cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Current Price Reference Banner */}
                <div className="p-3 rounded-2xl bg-surface border border-line flex items-center justify-between">
                    <div>
                        <span className="text-[10px] font-mono uppercase text-muted">Prezzo Corrente</span>
                        <div className="text-lg font-black font-mono text-text">
                            {formatPrice(currentPrice)}
                        </div>
                    </div>

                    <span className="px-2 py-1 rounded-lg text-[9px] font-mono font-bold bg-raised/50 border border-line text-muted">
                        STREAM LIVE
                    </span>
                </div>

                {/* Condition Selector */}
                <div className="space-y-1.5">
                    <label className="text-[10px] font-mono uppercase tracking-wider text-muted block font-bold">
                        Condizione di Trigger
                    </label>
                    <div className="grid grid-cols-2 gap-2 font-mono text-xs font-bold">
                        <button
                            type="button"
                            onClick={() => {
                                triggerHaptic('click');
                                setCondition('ABOVE');
                            }}
                            className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-1.5 transition cursor-pointer ${
                                condition === 'ABOVE'
                                    ? 'bg-primary text-on-primary border-primary font-black'
                                    : 'bg-surface text-muted border-line hover:bg-raised'
                            }`}
                        >
                            <TrendingUp className="w-3.5 h-3.5" />
                            <span>Supera o Uguale (&gt;=)</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                triggerHaptic('click');
                                setCondition('BELOW');
                            }}
                            className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-1.5 transition cursor-pointer ${
                                condition === 'BELOW'
                                    ? 'bg-primary text-on-primary border-primary font-black'
                                    : 'bg-surface text-muted border-line hover:bg-raised'
                            }`}
                        >
                            <TrendingDown className="w-3.5 h-3.5" />
                            <span>Scende o Uguale (&lt;=)</span>
                        </button>
                    </div>
                </div>

                {/* Target Price Input */}
                <div className="space-y-1.5">
                    <label className="text-[10px] font-mono uppercase tracking-wider text-muted block font-bold">
                        Prezzo Soglia Bersaglio (USD)
                    </label>
                    <div className="relative">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted font-mono text-sm">$</span>
                        <input
                            type="number"
                            step="any"
                            value={targetPriceInput}
                            onChange={(e) => setTargetPriceInput(e.target.value)}
                            placeholder="es. 68500.00"
                            className="w-full bg-surface border border-line focus:border-primary rounded-xl py-2.5 pl-8 pr-4 text-sm font-mono font-bold text-text outline-none"
                        />
                    </div>

                    {/* Quick Percentage Buttons */}
                    <div className="flex items-center gap-1.5 pt-1 overflow-x-auto text-[10px] font-mono">
                        <button
                            type="button"
                            onClick={() => handleQuickOffset(0.95)}
                            className="px-2.5 py-1 rounded-lg bg-negative/[0.06] hover:bg-raised text-negative border border-negative/30"
                        >
                            -5%
                        </button>
                        <button
                            type="button"
                            onClick={() => handleQuickOffset(0.98)}
                            className="px-2.5 py-1 rounded-lg bg-negative/[0.06] hover:bg-raised text-negative border border-negative/30"
                        >
                            -2%
                        </button>
                        <button
                            type="button"
                            onClick={() => handleQuickOffset(0.99)}
                            className="px-2.5 py-1 rounded-lg bg-negative/[0.06] hover:bg-raised text-negative border border-negative/30"
                        >
                            -1%
                        </button>
                        <button
                            type="button"
                            onClick={() => handleQuickOffset(1.01)}
                            className="px-2.5 py-1 rounded-lg bg-raised hover:bg-raised text-text border border-line"
                        >
                            +1%
                        </button>
                        <button
                            type="button"
                            onClick={() => handleQuickOffset(1.02)}
                            className="px-2.5 py-1 rounded-lg bg-raised hover:bg-raised text-text border border-line"
                        >
                            +2%
                        </button>
                        <button
                            type="button"
                            onClick={() => handleQuickOffset(1.05)}
                            className="px-2.5 py-1 rounded-lg bg-raised hover:bg-raised text-text border border-line"
                        >
                            +5%
                        </button>
                    </div>
                </div>

                {/* Optional Note */}
                <div className="space-y-1.5">
                    <label className="text-[10px] font-mono uppercase tracking-wider text-muted block font-bold">
                        Nota Descrittiva (Opzionale)
                    </label>
                    <input
                        type="text"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="es. Rottura resistenza chiave, take profit strategico..."
                        className="w-full bg-surface border border-line focus:border-primary rounded-xl py-2 px-3 text-xs font-mono text-text outline-none"
                    />
                </div>

                {/* Save Button */}
                <button
                    type="button"
                    onClick={handleSaveAlert}
                    className={`w-full min-h-[46px] rounded-xl font-mono text-xs font-black uppercase tracking-wider transition-all duration-200 active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer ${
                        savedSuccess
                            ? 'bg-primary text-on-primary'
                            : 'bg-primary hover:bg-primary/90 text-on-primary border border-primary'
                    }`}
                >
                    {savedSuccess ? (
                        <>
                            <Check className="w-4 h-4 stroke-[3]" />
                            <span>Allarme Creato con Successo!</span>
                        </>
                    ) : (
                        <>
                            <Bell className="w-4 h-4 fill-text" />
                            <span>Attiva Allarme Prezzo</span>
                        </>
                    )}
                </button>

                {/* Existing Alerts List for this Symbol */}
                {alertsList.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-line">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-muted font-bold block">
                            Allarmi Configurati per {cleanSymbol} ({alertsList.length})
                        </span>
                        <div className="space-y-1.5 max-h-40 overflow-y-auto">
                            {alertsList.map(item => (
                                <div
                                    key={item.id}
                                    className={`p-2.5 rounded-xl border flex items-center justify-between text-xs font-mono transition ${
                                        item.isTriggered 
                                            ? 'bg-raised/50 border-line opacity-60' 
                                            : item.isActive 
                                            ? 'bg-surface border-line' 
                                            : 'bg-raised/50 border-line opacity-50'
                                    }`}
                                >
                                    <div className="space-y-0.5">
                                        <div className="flex items-center gap-1.5 font-bold">
                                            <span className="text-text">
                                                {item.condition === 'ABOVE' ? '>=' : '<='} {formatPrice(item.targetPrice)}
                                            </span>
                                            {item.isTriggered && (
                                                <span className="px-1.5 py-0.2 rounded text-[8px] bg-raised text-text font-bold">
                                                    ESEGUITO
                                                </span>
                                            )}
                                        </div>
                                        {item.note && (
                                            <p className="text-[10px] text-muted truncate max-w-[200px]">
                                                {item.note}
                                            </p>
                                        )}
                                    </div>

                                    <div className="flex items-center gap-2">
                                        {!item.isTriggered && (
                                            <button
                                                type="button"
                                                onClick={() => handleToggleAlert(item.id)}
                                                className="text-muted hover:text-text transition"
                                                title={item.isActive ? 'Disattiva' : 'Attiva'}
                                            >
                                                {item.isActive ? (
                                                    <ToggleRight className="w-5 h-5 text-text" />
                                                ) : (
                                                    <ToggleLeft className="w-5 h-5 text-muted" />
                                                )}
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteAlert(item.id)}
                                            className="p-1 text-muted hover:text-negative transition"
                                            title="Elimina allarme"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

            </div>
        </div>
    );
};
