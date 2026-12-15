// ============================================================================
// TRADYX OBSIDIAN GLASS UI — SMOOTH VIEW TRANSITION
// (src/components/ui/SmoothViewTransition.tsx)
// Lightweight motion.div wrapper for immediate, fluid tab & view transitions
// with zero horizontal overflow on mobile (< 768px).
// ============================================================================

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export interface SmoothViewTransitionProps {
    viewKey: string;
    className?: string;
    children: React.ReactNode;
}

export const SmoothViewTransition: React.FC<SmoothViewTransitionProps> = ({
    viewKey,
    className = '',
    children
}) => {
    const prefersReducedMotion = useReducedMotion();

    if (prefersReducedMotion) {
        return <div className={`w-full min-w-0 ${className}`.trim()}>{children}</div>;
    }

    return (
        <motion.div
            key={viewKey}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
                duration: 0.22,
                ease: [0.22, 1, 0.36, 1]
            }}
            className={`w-full min-w-0 ${className}`.trim()}
        >
            {children}
        </motion.div>
    );
};

export default SmoothViewTransition;
