// ============================================================================
// TRADYX SHARED PIECES (src/components/ui/kit.tsx)
// Card, blue card, number tile, asset circle, Long/Short label, selector,
// buttons, page title, notes and bars. Every section is built from these.
// Colours come from src/index.css: tone-* sets the accent, tint paints it.
// ============================================================================

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownRight, ArrowUpRight, ChevronDown, LucideIcon, X } from 'lucide-react';

export type Tone = 'blue' | 'violet' | 'amber' | 'teal' | 'rose';

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

/** Text colour of a gain or a loss */
export const signTone = (value: number) =>
    value > 0 ? 'text-positive' : value < 0 ? 'text-negative' : 'text-text';

/** Percentages in one form: "+24,9%", "−5,5%" */
export function formatPct(value: number, decimals = 1, showSign = true): string {
    const safe = Number.isFinite(value) ? value : 0;
    const abs = Math.abs(safe).toLocaleString('it-IT', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: true
    });
    return `${safe < 0 ? '−' : showSign && safe > 0 ? '+' : ''}${abs}%`;
}

export function formatDecimal(value: number, decimals = 2): string {
    return value.toLocaleString('it-IT', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: true
    });
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

/** Page frame: 1328px of content, 20px between cards (16px and 12px on a phone) */
export const Page: React.FC<{ children: React.ReactNode; className?: string }> = ({
    children,
    className
}) => (
    <div className="w-full px-4 md:px-6 pt-4 md:pt-7 pb-28 md:pb-11 text-text">
        <div className={cx('w-full max-w-[1328px] mx-auto flex flex-col gap-3 md:gap-5', className)}>
            {children}
        </div>
    </div>
);

export const PageHeader: React.FC<{
    title: string;
    subtitle?: React.ReactNode;
    children?: React.ReactNode;
}> = ({ title, subtitle, children }) => (
    <header className="flex flex-wrap items-center justify-between gap-3 md:mb-0.5">
        <div className="min-w-0">
            <h1 className="text-2xl md:text-[28px] leading-tight font-semibold tracking-[-0.025em]">
                {title}
            </h1>
            {subtitle && <p className="mt-1 text-[15px] text-muted">{subtitle}</p>}
        </div>
        {children && <div className="flex flex-wrap items-center gap-2.5">{children}</div>}
    </header>
);

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

type SectionProps = React.HTMLAttributes<HTMLElement>;

export const CARD_CLASS = 'w-full min-w-0 rounded-[20px] bg-surface p-4 md:p-6';

export const Card: React.FC<SectionProps> = ({ className, ...rest }) => (
    <section className={cx(CARD_CLASS, className)} {...rest} />
);

/** Only one per page */
export const HeroCard: React.FC<SectionProps> = ({ className, ...rest }) => (
    <section className={cx('hero-card w-full min-w-0 rounded-[20px] p-4 md:p-7', className)} {...rest} />
);

export const HeroChip: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <span className="hero-chip inline-block rounded-lg px-2 py-0.5 text-sm font-semibold tabular-nums">
        {children}
    </span>
);

export const CardTitle: React.FC<{ children: React.ReactNode; className?: string }> = ({
    children,
    className
}) => <h2 className={cx('text-base font-semibold tracking-[-0.01em]', className)}>{children}</h2>;

/** Font size that shrinks only when the amount would not fit its box */
export const fitText = (text: string, max: number): React.CSSProperties => ({
    fontSize: `min(${max}px, calc(100cqi / ${(Math.max(1, text.length) * 0.6).toFixed(2)}))`
});

export const StatTile: React.FC<{
    label: string;
    /** Written value: sets the size, and is shown unless children replace it */
    value: string;
    note?: React.ReactNode;
    icon: LucideIcon;
    tone: Tone;
    aside?: React.ReactNode;
    children?: React.ReactNode;
}> = ({ label, value, note, icon: Icon, tone, aside, children }) => (
    <section
        className={cx(
            `tone-${tone} tint`,
            'w-full min-w-0 rounded-[20px] p-4 md:px-[22px] md:py-5 flex flex-col md:justify-center'
        )}
    >
        <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm text-text/80 min-w-0">{label}</h2>
            <span className="tone-fill w-9 h-9 rounded-[11px] inline-flex items-center justify-center shrink-0">
                <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
            </span>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1 [container-type:inline-size]">
                <div
                    className="font-semibold tracking-[-0.03em] leading-[1.2] whitespace-nowrap"
                    style={fitText(value, 27)}
                >
                    {children ?? value}
                </div>
            </div>
            {aside && <div className="hidden xl:block shrink-0">{aside}</div>}
        </div>
        {note && <p className="mt-1 text-[13.5px] leading-snug text-text/80">{note}</p>}
    </section>
);

export const TileGrid: React.FC<{ children: React.ReactNode; className?: string }> = ({
    children,
    className
}) => (
    <div className={cx('grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-5', className)}>{children}</div>
);

// ---------------------------------------------------------------------------
// Assets and direction
// ---------------------------------------------------------------------------

const TONES: Tone[] = ['blue', 'violet', 'amber', 'teal', 'rose'];

const KNOWN_ASSETS: Record<string, { tone: Tone; glyph?: string }> = {
    BTC: { tone: 'amber', glyph: '₿' },
    ETH: { tone: 'violet', glyph: 'Ξ' },
    SOL: { tone: 'teal' },
    AAPL: { tone: 'blue' },
    TSLA: { tone: 'rose' },
    FTSEMIB: { tone: 'blue' },
    EUR: { tone: 'teal', glyph: '€' },
    GBP: { tone: 'violet', glyph: '£' },
    USD: { tone: 'blue', glyph: '$' },
    JPY: { tone: 'rose', glyph: '¥' }
};

/** "BTC/USD", "BTCUSDT" and "BTC-USD" are the same asset: same colour everywhere */
function assetKey(symbol: string): string {
    const clean = (symbol || '').trim().toUpperCase().replace(/=X$/, '');
    const base = clean.split(/[/:]/)[0].replace(/-USDT?$/, '').replace(/[\s.^]/g, '');
    if (/^[A-Z]{6}$/.test(base) && KNOWN_ASSETS[base.slice(0, 3)]?.glyph && /(USD|EUR|GBP|JPY|CHF)$/.test(base)) {
        return base.slice(0, 3);
    }
    return base.length > 5 ? base.replace(/USDT?$/, '') || base : base;
}

export function assetLook(symbol: string): { tone: Tone; glyph: string } {
    const key = assetKey(symbol);
    const known = KNOWN_ASSETS[key];
    if (known) return { tone: known.tone, glyph: known.glyph || key.charAt(0) };
    let hash = 7;
    for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return { tone: TONES[hash % TONES.length], glyph: key.charAt(0) || '?' };
}

export const ToneCircle: React.FC<{
    tone: Tone;
    size?: 'sm' | 'md' | 'lg';
    children: React.ReactNode;
}> = ({ tone, size = 'md', children }) => (
    <span
        aria-hidden="true"
        className={cx(
            `tone-${tone} tint-strong tone-text`,
            'rounded-full inline-flex items-center justify-center shrink-0 font-bold leading-none',
            size === 'lg'
                ? 'w-12 h-12 text-[22px]'
                : size === 'sm'
                ? 'w-8 h-8 text-sm'
                : 'w-[38px] h-[38px] text-base'
        )}
    >
        {children}
    </span>
);

export const AssetIcon: React.FC<{ symbol: string; size?: 'sm' | 'md' | 'lg' }> = ({
    symbol,
    size
}) => {
    const look = assetLook(symbol);
    return (
        <ToneCircle tone={look.tone} size={size}>
            {look.glyph}
        </ToneCircle>
    );
};

export const DirectionTag: React.FC<{ direction: string | undefined; className?: string }> = ({
    direction,
    className
}) => {
    const isShort = direction === 'SHORT';
    const Icon = isShort ? ArrowDownRight : ArrowUpRight;
    return (
        <span
            className={cx(
                isShort ? 'tone-violet tone-text' : 'tone-blue text-link',
                'tint-strong inline-flex items-center gap-1 rounded-lg pl-1.5 pr-2.5 py-1 text-[13px] leading-none font-semibold shrink-0',
                className
            )}
        >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
            {isShort ? 'Short' : 'Long'}
        </span>
    );
};

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

export interface SegmentOption<T extends string> {
    id: T;
    label: React.ReactNode;
    /** Full name for screen readers, when the label is short */
    name?: string;
    disabled?: boolean;
}

export function Segmented<T extends string>({
    options,
    value,
    onChange,
    label,
    on = 'page',
    stretch = false,
    className
}: {
    options: Array<SegmentOption<T>>;
    value: T;
    onChange: (id: T) => void;
    label: string;
    /** What it sits on: the page, a card or the blue card */
    on?: 'page' | 'card' | 'hero';
    stretch?: boolean;
    className?: string;
}) {
    const track = on === 'hero' ? 'hero-track' : on === 'card' ? 'bg-bg' : 'bg-surface';
    return (
        <div
            role="group"
            aria-label={label}
            className={cx(
                'flex gap-0.5 p-1 rounded-xl max-w-full overflow-x-auto no-scrollbar',
                track,
                className
            )}
        >
            {options.map((option) => {
                const isActive = option.id === value;
                const look =
                    on === 'hero'
                        ? isActive
                            ? 'hero-chip'
                            : 'hero-muted hover:text-white'
                        : isActive
                        ? 'bg-primary text-on-primary'
                        : 'text-muted hover:text-text';
                return (
                    <button
                        key={option.id}
                        type="button"
                        disabled={option.disabled}
                        aria-pressed={isActive}
                        aria-label={option.name}
                        onClick={() => onChange(option.id)}
                        className={cx(
                            'h-11 md:h-8 px-2.5 md:px-3 rounded-lg text-[13.5px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
                            stretch ? 'flex-1' : 'max-md:flex-1',
                            look
                        )}
                    >
                        {option.label}
                    </button>
                );
            })}
        </div>
    );
}

const BUTTON_BASE =
    'rounded-xl font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export const PRIMARY_BUTTON = `${BUTTON_BASE} h-11 px-4 md:px-5 text-[15px] font-semibold bg-primary text-on-primary hover:bg-primary/90`;
/** On the page background */
export const SECONDARY_BUTTON = `${BUTTON_BASE} h-11 md:h-10 px-3.5 text-sm bg-surface text-text hover:bg-raised`;
/** Inside a card */
export const CARD_BUTTON = `${BUTTON_BASE} h-11 md:h-10 px-3.5 text-sm bg-raised text-text hover:bg-line`;
export const ICON_BUTTON = `${BUTTON_BASE} w-11 h-11 md:w-10 md:h-10 bg-raised text-text hover:bg-line shrink-0`;
export const TEXT_LINK =
    'inline-flex items-center min-h-[44px] -my-3 text-sm font-medium text-link hover:underline underline-offset-4 cursor-pointer shrink-0';
/** Filled field on a card */
export const FIELD =
    'w-full min-w-0 h-11 px-3.5 rounded-xl bg-bg text-[15px] font-medium text-text tabular-nums border border-transparent focus:border-link outline-none';
export const FIELD_LABEL = 'block mb-1.5 text-[13.5px] text-muted';

export const SelectField: React.FC<{
    id: string;
    value: string;
    onChange: (value: string) => void;
    children: React.ReactNode;
}> = ({ id, value, onChange, children }) => (
    <div className="relative">
        <select
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={`${FIELD} appearance-none !pr-10 truncate cursor-pointer`}
        >
            {children}
        </select>
        <ChevronDown
            className="absolute right-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-muted pointer-events-none"
            aria-hidden="true"
        />
    </div>
);

export const pillClass = (isActive: boolean, onCard = false) =>
    cx(
        BUTTON_BASE,
        'h-11 md:h-10 px-3.5 text-sm shrink-0',
        isActive
            ? 'bg-primary text-on-primary'
            : `${onCard ? 'bg-raised' : 'bg-surface'} text-muted hover:text-text`
    );

// ---------------------------------------------------------------------------
// Bars and notes
// ---------------------------------------------------------------------------

export const Meter: React.FC<{ pct: number; color?: string; className?: string }> = ({
    pct,
    color = 'rgb(var(--blue))',
    className
}) => (
    <div className={cx('h-2 rounded-full bg-raised overflow-hidden', className)} aria-hidden="true">
        <div
            className="h-full rounded-full"
            style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }}
        />
    </div>
);

export interface BarPart {
    label: string;
    pct: number;
    color: string;
}

export const SplitBar: React.FC<{ parts: BarPart[]; className?: string }> = ({
    parts,
    className
}) => (
    <div className={cx('h-3.5 flex gap-0.5 rounded-[7px] overflow-hidden', className)} aria-hidden="true">
        {parts
            .filter((part) => part.pct > 0)
            .map((part) => (
                <span
                    key={part.label}
                    style={{ flex: `${part.pct} 1 0%`, backgroundColor: part.color }}
                />
            ))}
    </div>
);

export const Swatch: React.FC<{ color: string }> = ({ color }) => (
    <span
        className="w-2.5 h-2.5 rounded-[3px] shrink-0"
        style={{ backgroundColor: color }}
        aria-hidden="true"
    />
);

export const Note: React.FC<{
    tone: Tone | 'positive' | 'negative';
    icon: LucideIcon;
    children: React.ReactNode;
    action?: React.ReactNode;
    className?: string;
    role?: string;
}> = ({ tone, icon: Icon, children, action, className, role }) => (
    <div
        role={role}
        className={cx(
            `tone-${tone} tint`,
            'w-full rounded-[14px] px-4 py-3 flex items-start gap-3 text-[14.5px] leading-normal text-text',
            className
        )}
    >
        <Icon
            className="w-[18px] h-[18px] mt-0.5 shrink-0"
            style={{ color: 'rgb(var(--t))' }}
            aria-hidden="true"
        />
        <div className="min-w-0 flex-1">{children}</div>
        {action}
    </div>
);

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

const openDialogs: symbol[] = [];

/** Window over the page: sheet from the bottom on a phone. Escape closes the top one. */
export const Dialog: React.FC<{
    title: React.ReactNode;
    /** Spoken name, when the title is not plain text */
    label?: string;
    onClose: () => void;
    children: React.ReactNode;
    width?: string;
}> = ({ title, label, onClose, children, width = 'max-w-lg' }) => {
    const panelRef = useRef<HTMLDivElement | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        const id = Symbol('dialog');
        const previous = document.activeElement as HTMLElement | null;
        openDialogs.push(id);
        panelRef.current?.focus({ preventScroll: true });
        const onKey = (e: KeyboardEvent) => {
            if (openDialogs[openDialogs.length - 1] !== id) return;
            if (e.key === 'Escape') {
                onCloseRef.current();
                return;
            }
            if (e.key !== 'Tab' || !panelRef.current) return;
            const items = Array.from(
                panelRef.current.querySelectorAll<HTMLElement>(
                    'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]'
                )
            );
            if (items.length === 0) return;
            const first = items[0];
            const last = items[items.length - 1];
            const active = document.activeElement;
            if (e.shiftKey && (active === first || active === panelRef.current)) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && active === last) {
                e.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('keydown', onKey);
            openDialogs.splice(openDialogs.indexOf(id), 1);
            previous?.focus?.({ preventScroll: true });
        };
    }, []);

    return createPortal(
        <div
            className="fixed inset-0 z-[9000] bg-black/70 flex items-end sm:items-center justify-center sm:p-4 motion-safe:animate-in fade-in duration-150"
            onClick={onClose}
        >
            <div
                ref={panelRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-label={label || (typeof title === 'string' ? title : undefined)}
                onClick={(e) => e.stopPropagation()}
                className={cx(
                    'w-full max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-[20px] sm:rounded-[20px] bg-surface text-text p-4 pb-8 sm:p-6 flex flex-col gap-4 outline-none',
                    width
                )}
            >
                <div className="flex items-center justify-between gap-3">
                    <h2 className="min-w-0 text-lg font-semibold tracking-[-0.01em]">{title}</h2>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Chiudi"
                        className={ICON_BUTTON}
                    >
                        <X className="w-[18px] h-[18px]" aria-hidden="true" />
                    </button>
                </div>
                {children}
            </div>
        </div>,
        document.body
    );
};

/** Label on the left, value on the right */
export const InfoRow: React.FC<{ label: string; children: React.ReactNode; note?: React.ReactNode }> = ({
    label,
    children,
    note
}) => (
    <div className="flex items-start justify-between gap-4 py-2.5 border-t border-line first:border-t-0 text-[15px]">
        <dt className="text-muted">{label}</dt>
        <dd className="text-right font-medium tabular-nums min-w-0">
            {children}
            {note && <span className="block text-[13px] font-normal text-muted">{note}</span>}
        </dd>
    </div>
);
