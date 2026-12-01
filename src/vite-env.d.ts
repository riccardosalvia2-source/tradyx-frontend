// ============================================================================
// TRADYX VITE CLIENT & MODULE AMBIENT DECLARATIONS (src/vite-env.d.ts)
// ============================================================================

interface ImportMetaEnv {
    readonly VITE_SUPABASE_URL?: string;
    readonly VITE_SUPABASE_ANON_KEY?: string;
    readonly [key: string]: string | boolean | undefined;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}

declare module '*.css';
declare module '*?url' {
    const src: string;
    export default src;
}
declare module '../../security/ai_sanitizer' {
    export function sanitizeTextForAI(text: string): string;
}
declare module '../../security/disclaimer' {
    export const FINANCIAL_DISCLAIMER_IT: string;
}
declare module '../../security/input_sanitizer' {
    export function sanitizeInput(text: string): string;
}
