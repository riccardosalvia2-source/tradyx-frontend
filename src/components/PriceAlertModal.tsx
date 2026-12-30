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
                className="w-full max-w-md bg-surface rounded-t-3xl sm:rounded-3xl p-5 max-h-[90vh] overflow-y-auto space-y-4 text-text animate-in slide-in-from-bottom duration-300"
                onClick={(e) => e.stopPropagation()}
            >
                {/* iOS Handle for Mobile */}
                <div className="w-12 h-1.5 bg-raised rounded-full mx-auto -mt-1 mb-2 sm:hidden" />

                {/* Header */}
                <div className="flex items-center justify-between border-b border-line pb-3">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-raised flex items-center justify-center">
                            <Bell className="w-4 h-4 text-text" />
                        </div>
                        <div>
                            <h3 className="text-sm font-semibold tracking-tight">
                                Allarme di prezzo
                            </h3>
                            <p className="text-[13px] text-muted">
                                {cleanSymbol}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 text-muted hover:text-text rounded-xl bg-raised hover:bg-line transition cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Current Price Reference Banner */}
                <div className="p-3 rounded-2xl bg-bg flex items-center justify-between">
                    <div>
                        <span className="text-[13px] text-muted">Prezzo attuale</span>
                        <div className="text-lg font-semibold text-text">
                            {formatPrice(currentPrice)}
                        </div>
                    </div>

                    <span className="px-2 py-1 rounded-lg text-[13px] font-medium bg-raised text-muted">
                        In diretta
                    </span>
                </div>

                {/* Condition Selector */}
                <div className="space-y-1.5">
                    <label className="text-[13px] text-muted block font-medium">
                        Avvisami quando il prezzo
                    </label>
                    <div className="grid grid-cols-2 gap-2 text-[13px] font-medium">
                        <button
                            type="button"
                            onClick={() => {
                                triggerHaptic('click');
                                setCondition('ABOVE');
                            }}
                            className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-1.5 transition cursor-pointer ${
                                condition === 'ABOVE'
                                    ? 'bg-primary text-on-primary border-primary font-semibold'
                                    : 'bg-bg text-muted border-line hover:bg-raised'
                            }`}
                        >
                            <TrendingUp className="w-3.5 h-3.5" />
                            <span>Sale fino a</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                triggerHaptic('click');
                                setCondition('BELOW');
                            }}
                            className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-1.5 transition cursor-pointer ${
                                condition === 'BELOW'
                                    ? 'bg-primary text-on-primary border-primary font-semibold'
                                    : 'bg-bg text-muted border-line hover:bg-raised'
                            }`}
                        >
                            <TrendingDown className="w-3.5 h-3.5" />
                            <span>Scende fino a</span>
                        </button>
                    </div>
                </div>

                {/* Target Price Input */}
                <div className="space-y-1.5">
                    <label className="text-[13px] text-muted block font-medium">
                        Prezzo in dollari
                    </label>
                    <div className="relative">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted text-sm">$</span>
                        <input
                            type="number"
                            step="any"
                            value={targetPriceInput}
                            onChange={(e) => setTargetPriceInput(e.target.value)}
                            placeholder="es. 68500.00"
                            className="w-full bg-bg rounded-xl py-2.5 pl-8 pr-4 text-sm font-medium text-text"
                        />
                    </div>

                    {/* Quick Percentage Buttons */}
                    <div className="flex items-center gap-1.5 pt-1 overflow-x-auto text-[13px]">
                        <button
                            type="button"
                            onClick={() => handleQuickOffset(0.95)}
                            className="h-11 md:h-9 px-3 rounded-lg bg-raised hover:bg-line text-text"
                        >
                            -5%
                        </button>
                        <button
                            type="button"
                            onClick={() => handleQuickOffset(0.98)}
                            className="h-11 md:h-9 px-3 rounded-lg bg-raised hover:bg-line text-text"
                        >
                            -2%
                        </button>
                        <button
                            type="button"
                            onClick={() => handleQuickOffset(0.99)}
                            className="h-11 md:h-9 px-3 rounded-lg bg-raised hover:bg-line text-text"
                        >
                            -1%
                        </button>
                        <button
                            type="button"
                            onClick={() => handleQuickOffset(1.01)}
                            className="h-11 md:h-9 px-3 rounded-lg bg-raised hover:bg-line text-text"
                        >
                            +1%
                        </button>
                        <button
                            type="button"
                            onClick={() => handleQuickOffset(1.02)}
                            className="h-11 md:h-9 px-3 rounded-lg bg-raised hover:bg-line text-text"
                        >
                            +2%
                        </button>
                        <button
                            type="button"
                            onClick={() => handleQuickOffset(1.05)}
                            className="h-11 md:h-9 px-3 rounded-lg bg-raised hover:bg-line text-text"
                        >
                            +5%
                        </button>
                    </div>
                </div>

                {/* Optional Note */}
                <div className="space-y-1.5">
                    <label className="text-[13px] text-muted block font-medium">
                        Nota, facoltativa
                    </label>
                    <input
                        type="text"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="es. Rottura resistenza chiave, take profit strategico..."
                        className="w-full bg-bg rounded-xl py-2 px-3 text-[13px] text-text"
                    />
                </div>

                {/* Save Button */}
                <button
                    type="button"
                    onClick={handleSaveAlert}
                    className={`w-full min-h-[46px] rounded-xl text-[13px] font-semibold transition-all duration-200 active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer ${
                        savedSuccess
                            ? 'bg-primary text-on-primary'
                            : 'bg-primary hover:bg-primary/90 text-on-primary border border-primary'
                    }`}
                >
                    {savedSuccess ? (
                        <>
                            <Check className="w-4 h-4 stroke-[3]" />
                            <span>Allarme creato</span>
                        </>
                    ) : (
                        <>
                            <Bell className="w-4 h-4" />
                            <span>Crea allarme</span>
                        </>
                    )}
                </button>

                {/* Existing Alerts List for this Symbol */}
                {alertsList.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-line">
                        <span className="text-[13px] text-muted font-medium block">
                            Allarmi su {cleanSymbol} ({alertsList.length})
                        </span>
                        <div className="space-y-1.5 max-h-40 overflow-y-auto">
                            {alertsList.map(item => (
                                <div
                                    key={item.id}
                                    className={`p-2.5 rounded-xl border flex items-center justify-between text-[13px] transition ${
                                        item.isTriggered 
                                            ? 'bg-raised border-line opacity-60' 
                                            : item.isActive 
                                            ? 'bg-bg border-line' 
                                            : 'bg-raised border-line opacity-50'
                                    }`}
                                >
                                    <div className="space-y-0.5">
                                        <div className="flex items-center gap-1.5 font-medium">
                                            <span className="text-text">
                                                {item.condition === 'ABOVE' ? 'Sopra' : 'Sotto'} {formatPrice(item.targetPrice)}
                                            </span>
                                            {item.isTriggered && (
                                                <span className="px-1.5 py-0.2 rounded text-[13px] bg-raised text-text font-medium">
                                                    Scattato
                                                </span>
                                            )}
                                        </div>
                                        {item.note && (
                                            <p className="text-[13px] text-muted truncate max-w-[200px]">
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
