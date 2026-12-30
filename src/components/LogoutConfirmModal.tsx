// ============================================================================
// TRADYX LOGOUT CONFIRMATION MODAL — 30-DAY GDPR DATA RETENTION POLICY
// (src/components/LogoutConfirmModal.tsx)
// ============================================================================

import React from 'react';
import { createPortal } from 'react-dom';
import { LogOut, ShieldCheck, Trash2, X, Clock, User } from 'lucide-react';
import { UserAccount } from '../types/auth';
import { isSupabaseConfigured, THIRTY_DAYS_MS } from '../services/authService';

export type LogoutMode = 'keep_30d' | 'wipe_now';

interface LogoutConfirmModalProps {
    isOpen: boolean;
    authUser: UserAccount | null;
    onConfirmLogout: (mode: LogoutMode) => void | Promise<void>;
    onCancel: () => void;
}

export const LogoutConfirmModal: React.FC<LogoutConfirmModalProps> = ({
    isOpen,
    authUser,
    onConfirmLogout,
    onCancel
}) => {
    if (!isOpen || typeof document === 'undefined') return null;

    const expiryDateFormatted = new Date(Date.now() + THIRTY_DAYS_MS).toLocaleDateString('it-IT', {
        day: '2-digit',
        month: 'long',
        year: 'numeric'
    });
    const isCloud = isSupabaseConfigured();

    const modalNode = (
        <div
            className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150 select-none"
            onClick={onCancel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-modal-title"
        >
            <div
                className="w-full max-w-md rounded-3xl bg-bg border border-line p-5 sm:p-6 space-y-5 text-text relative"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Close Icon */}
                <button
                    type="button"
                    onClick={onCancel}
                    aria-label="Chiudi modale"
                    className="absolute top-4 right-4 p-1.5 rounded-xl bg-raised/50 hover:bg-raised text-muted hover:text-text transition cursor-pointer"
                >
                    <X className="w-4 h-4" />
                </button>

                {/* Header */}
                <div className="flex items-start gap-3.5 pr-6">
                    <div className="w-11 h-11 rounded-2xl bg-negative/[0.06] border border-negative/30 flex items-center justify-center shrink-0">
                        <LogOut className="w-5 h-5 text-negative" />
                    </div>
                    <div className="space-y-1">
                        <span className="text-[10px] font-mono font-black uppercase tracking-wider text-muted">
                            GDPR DATA RETENTION · 30 GIORNI
                        </span>
                        <h2
                            id="logout-modal-title"
                            className="text-base sm:text-lg font-extrabold text-text leading-snug"
                        >
                            Sei sicuro di voler uscire dal tuo account?
                        </h2>
                    </div>
                </div>

                {/* Active Account Summary Pill */}
                {authUser && (
                    <div className="p-3 rounded-2xl bg-raised/50 border border-line flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-xl bg-raised border border-line flex items-center justify-center text-text shrink-0">
                                <User className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs font-bold text-text truncate">
                                    {authUser.full_name || authUser.email.split('@')[0]}
                                </p>
                                <p className="text-[10px] font-mono text-muted truncate">
                                    {authUser.email}
                                </p>
                            </div>
                        </div>
                        <span
                            className="px-2 py-0.5 rounded-full text-[9px] font-mono font-black border shrink-0 bg-raised text-text border-muted/50"
                        >
                            {isCloud ? 'Account Cloud Supabase' : 'Account Locale'}
                        </span>
                    </div>
                )}

                {/* Description */}
                <div className="space-y-2.5">
                    <p className="text-xs sm:text-[13px] text-muted leading-relaxed">
                        Puoi conservare i tuoi dati operativi (storico trade, saldo e impostazioni)
                        fino a 30 giorni per riprenderli al prossimo accesso, oppure eliminarli
                        subito.
                    </p>
                    <div className="px-3 py-2 rounded-xl bg-raised border border-line flex items-center gap-2 text-[10px] font-mono text-text">
                        <Clock className="w-3.5 h-3.5 text-text shrink-0" />
                        <span>
                            Scadenza automatica dati locali: <strong>{expiryDateFormatted}</strong>
                        </span>
                    </div>
                </div>

                {/* 3 Action Buttons */}
                <div className="space-y-2.5 pt-1">
                    {/* 1. Primary — Emerald #10B981 */}
                    <button
                        type="button"
                        onClick={() => void onConfirmLogout('keep_30d')}
                        className="w-full min-h-[46px] px-4 py-3 rounded-xl bg-primary hover:bg-primary/90 text-on-primary font-sans font-extrabold text-xs sm:text-[13px] transition flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
                    >
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        <span>Esci e conserva i dati per 30 giorni</span>
                    </button>

                    {/* 2. Secondary — Crimson #DC2626 */}
                    <button
                        type="button"
                        onClick={() => void onConfirmLogout('wipe_now')}
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-negative hover:bg-negative/90 text-on-primary font-sans font-bold text-xs sm:text-[13px] transition flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
                    >
                        <Trash2 className="w-4 h-4 shrink-0" />
                        <span>Esci e cancella tutti i dati subito</span>
                    </button>

                    {/* 3. Neutral — Cancel */}
                    <button
                        type="button"
                        onClick={onCancel}
                        className="w-full min-h-[42px] px-4 py-2.5 rounded-xl bg-raised/50 hover:bg-raised border border-line text-text hover:text-text font-mono font-bold text-xs transition cursor-pointer active:scale-[0.98]"
                    >
                        Annulla
                    </button>
                </div>
            </div>
        </div>
    );

    return createPortal(modalNode, document.body);
};

export default LogoutConfirmModal;
