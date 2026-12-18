// ============================================================================
// TRADYX OBSIDIAN GLASS UI — GLOW CARD
// (src/components/ui/GlowCard.tsx)
// Institutional dark obsidian glass surface with subtle specular border and
// lightweight radial pointer-follow sheen on hover (zero scroll jank).
// ============================================================================

import React, { useRef, useState, useCallback } from 'react';

export type GlowCardVariant = 'obsidian' | 'emerald' | 'amber' | 'crimson' | 'blue';

export interface GlowCardProps extends React.HTMLAttributes<HTMLElement> {
    as?: 'section' | 'div' | 'article';
    variant?: GlowCardVariant;
    interactive?: boolean;
    children: React.ReactNode;
}

const VARIANT_STYLES: Record<
    GlowCardVariant,
    { border: string; glowColor: string; topHairline: string }
> = {
    obsidian: {
        border: 'border-white/[0.12] hover:border-white/[0.22]',
        glowColor: 'rgba(245, 158, 11, 0.10)',
        topHairline: 'from-transparent via-white/25 to-transparent'
    },
    emerald: {
        border: 'border-[#10B981]/25 hover:border-[#10B981]/45',
        glowColor: 'rgba(16, 185, 129, 0.16)',
        topHairline: 'from-transparent via-[#10B981]/50 to-transparent'
    },
    amber: {
        border: 'border-amber-400/35 hover:border-amber-300/60',
        glowColor: 'rgba(245, 158, 11, 0.18)',
        topHairline: 'from-transparent via-amber-300/65 to-transparent'
    },
    crimson: {
        border: 'border-[#EF4444]/30 hover:border-[#EF4444]/50',
        glowColor: 'rgba(239, 68, 68, 0.14)',
        topHairline: 'from-transparent via-[#EF4444]/45 to-transparent'
    },
    blue: {
        border: 'border-blue-400/30 hover:border-blue-400/50',
        glowColor: 'rgba(37, 99, 235, 0.18)',
        topHairline: 'from-transparent via-blue-400/55 to-transparent'
    }
};

export const GlowCard: React.FC<GlowCardProps> = ({
    as = 'section',
    variant = 'obsidian',
    interactive = true,
    className = '',
    children,
    onPointerMove,
    onPointerLeave,
    ...rest
}) => {
    const cardRef = useRef<HTMLElement | null>(null);
    const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);

    const styles = VARIANT_STYLES[variant];

    const handlePointerMove = useCallback(
        (e: React.PointerEvent<HTMLElement>) => {
            if (interactive && cardRef.current && e.pointerType !== 'touch') {
                const rect = cardRef.current.getBoundingClientRect();
                setPointerPos({
                    x: e.clientX - rect.left,
                    y: e.clientY - rect.top
                });
            }
            onPointerMove?.(e);
        },
        [interactive, onPointerMove]
    );

    const handlePointerLeave = useCallback(
        (e: React.PointerEvent<HTMLElement>) => {
            if (pointerPos !== null) setPointerPos(null);
            onPointerLeave?.(e);
        },
        [pointerPos, onPointerLeave]
    );

    const Component = as as React.ElementType;

    return (
        <Component
            ref={cardRef}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            className={`group relative w-full min-w-0 rounded-xl bg-[#131B2E]/85 backdrop-blur-xl border ${styles.border} shadow-[0_10px_32px_rgba(0,0,0,0.38)] transition-colors duration-300 overflow-hidden ${className}`.trim()}
            {...rest}
        >
            {/* Subtle top glass hairline reflection */}
            <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r ${styles.topHairline} opacity-80`}
            />

            {/* Lightweight cursor-tracking radial spotlight (desktop hover only) */}
            {interactive && pointerPos && (
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-0 transition-opacity duration-300"
                    style={{
                        background: `radial-gradient(260px circle at ${pointerPos.x}px ${pointerPos.y}px, ${styles.glowColor}, transparent 70%)`
                    }}
                />
            )}

            <div className="relative z-10 w-full min-w-0">{children}</div>
        </Component>
    );
};

export default GlowCard;
