// ============================================================================
// TRADYX OBSIDIAN GLASS UI — ANIMATED FINANCIAL NUMBER
// (src/components/ui/AnimatedNumber.tsx)
// Fluid tabular-nums counter supporting currencies (same form as formatMoney), signed percentages,
// and automatic institutional financial colors (positive / negative).
// ============================================================================

import React, { useEffect, useRef, useState } from 'react';
import { animate, useReducedMotion } from 'framer-motion';
import { Currency, formatCurrencyAmount, useSettingsStore } from '../../store/useSettingsStore';

export type AnimatedNumberFormat = 'currency' | 'percent' | 'number' | 'integer';

export interface AnimatedNumberProps {
    value: number;
    format?: AnimatedNumberFormat;
    decimals?: number;
    showSign?: boolean;
    colorBySign?: boolean;
    locale?: string;
    prefix?: string;
    suffix?: string;
    duration?: number;
    className?: string;
}

function formatNumericValue(
    num: number,
    format: AnimatedNumberFormat,
    decimals: number | undefined,
    showSign: boolean,
    currency: Currency,
    locale: string,
    prefix: string,
    suffix: string
): string {
    const safe = Number.isFinite(num) ? num : 0;
    const isNearZero = Math.abs(safe) < 0.00001;
    const normalized = isNearZero ? 0 : safe;
    const absVal = Math.abs(normalized);

    const sign =
        normalized < 0
            ? '−'
            : showSign && normalized > 0
            ? '+'
            : '';

    if (format === 'currency') {
        // Value already converted by the caller: only the written form is shared here
        const amount = formatCurrencyAmount(
            normalized,
            currency,
            showSign && normalized > 0,
            decimals
        );
        return `${prefix}${amount}${suffix}`;
    }

    const formattedAbs = absVal.toLocaleString(locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: true
    });

    if (format === 'percent') {
        return `${prefix}${sign}${formattedAbs}%${suffix}`;
    }
    return `${prefix}${sign}${formattedAbs}${suffix}`;
}

export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
    value,
    format = 'number',
    decimals,
    showSign = false,
    colorBySign = false,
    locale = 'it-IT',
    prefix = '',
    suffix = '',
    duration = 0.55,
    className = ''
}) => {
    const prefersReducedMotion = useReducedMotion();
    const baseCurrency = useSettingsStore((state) => state.baseCurrency);
    const safeTarget = Number.isFinite(value) ? value : 0;
    const resolvedDecimals =
        decimals !== undefined
            ? decimals
            : format === 'currency'
            ? undefined
            : format === 'percent'
            ? 1
            : format === 'integer'
            ? 0
            : 2;

    const prevValueRef = useRef<number>(safeTarget);
    const hasMountedRef = useRef<boolean>(false);
    const [displayValue, setDisplayValue] = useState<number>(safeTarget);

    useEffect(() => {
        if (prefersReducedMotion) {
            prevValueRef.current = safeTarget;
            setDisplayValue(safeTarget);
            return;
        }

        // Subtle count-up on initial mount from 85% -> 100%, then smooth delta transition on updates
        const fromVal = !hasMountedRef.current
            ? safeTarget * 0.85
            : prevValueRef.current;
        hasMountedRef.current = true;

        if (Math.abs(fromVal - safeTarget) < 1e-6) {
            setDisplayValue(safeTarget);
            prevValueRef.current = safeTarget;
            return;
        }

        const controls = animate(fromVal, safeTarget, {
            duration,
            ease: [0.22, 1, 0.36, 1],
            onUpdate: (latest) => {
                setDisplayValue(latest);
            },
            onComplete: () => {
                setDisplayValue(safeTarget);
                prevValueRef.current = safeTarget;
            }
        });

        return () => {
            controls.stop();
            prevValueRef.current = safeTarget;
        };
    }, [safeTarget, duration, prefersReducedMotion]);

    const colorClass = colorBySign
        ? safeTarget >= 0
            ? 'text-positive'
            : 'text-negative'
        : '';

    const formatted = formatNumericValue(
        displayValue,
        format,
        resolvedDecimals,
        showSign,
        baseCurrency,
        locale,
        prefix,
        suffix
    );

    return (
        <span className={`tabular-nums ${colorClass} ${className}`.trim()}>
            {formatted}
        </span>
    );
};

export default AnimatedNumber;
