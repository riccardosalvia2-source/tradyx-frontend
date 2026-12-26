// ============================================================================
// TRADYX SERVERLESS HTTP TYPES & SECURITY HELPERS (api/_lib/http.ts)
// - Strict CORS allowlist (no origin reflection) + CSRF origin check on writes
// - Standardized, sanitized error responses (never leak provider/internal detail)
// - Raw body reader (needed for Stripe webhook signature verification)
// ============================================================================

import { randomUUID } from 'node:crypto';

export interface ApiRequest {
    method?: string;
    url?: string;
    headers: Record<string, string | string[] | undefined>;
    query?: Record<string, string | string[] | undefined>;
    body?: unknown;
    socket?: {
        remoteAddress?: string;
    };
}

export interface ApiResponse {
    status: (code: number) => ApiResponse;
    json: (body: unknown) => ApiResponse | void;
    send: (body: unknown) => ApiResponse | void;
    end: (body?: unknown) => ApiResponse | void;
    setHeader: (name: string, value: string | number | readonly string[]) => ApiResponse | void;
}

/** True on Vercel Production/Preview (or NODE_ENV=production outside Vercel). */
export function isStrictEnv(): boolean {
    const vercelEnv = (process.env.VERCEL_ENV || '').trim();
    if (vercelEnv) return vercelEnv !== 'development';
    return process.env.NODE_ENV === 'production';
}

export function getHeader(req: ApiRequest, name: string): string | undefined {
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(req.headers || {})) {
        if (k.toLowerCase() === lower) {
            if (Array.isArray(v)) return v[0];
            return v;
        }
    }
    return undefined;
}

export function getClientIp(req: ApiRequest): string {
    // On Vercel, x-real-ip / the first x-forwarded-for entry are set by the edge (not spoofable).
    const realIp = getHeader(req, 'x-real-ip');
    if (realIp) return realIp.trim();
    const xff = getHeader(req, 'x-forwarded-for');
    if (xff) {
        const first = xff.split(',')[0]?.trim();
        if (first) return first;
    }
    return req.socket?.remoteAddress || 'unknown-ip';
}

export function getQueryParam(req: ApiRequest, key: string): string | undefined {
    const val = req.query?.[key];
    if (Array.isArray(val)) return val[0];
    return typeof val === 'string' ? val : undefined;
}

export function getRequestId(req: ApiRequest): string {
    return getHeader(req, 'x-vercel-id') || randomUUID();
}

export function parseJsonBody(req: ApiRequest): unknown {
    if (req.body === undefined || req.body === null) return {};
    if (typeof req.body === 'string') {
        if (req.body.length > 2_000_000) return null;
        try {
            return JSON.parse(req.body);
        } catch {
            return null;
        }
    }
    return req.body;
}

/** Reads the untouched request body stream (do NOT access req.body before calling). */
export async function readRawBody(req: ApiRequest, maxBytes = 1_000_000): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req as unknown as AsyncIterable<Buffer | string>) {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        total += buf.length;
        if (total > maxBytes) throw new Error('PAYLOAD_TOO_LARGE');
        chunks.push(buf);
    }
    return Buffer.concat(chunks);
}

// ----------------------------------------------------------------------------
// STANDARDIZED ERRORS — clients only ever see a stable code + clean message.
// ----------------------------------------------------------------------------
export const PUBLIC_ERROR_MESSAGES = {
    BAD_REQUEST: 'Richiesta non valida.',
    INVALID_JSON: 'Il corpo della richiesta non è un JSON valido.',
    VALIDATION_ERROR: 'Alcuni dati inviati non sono validi.',
    UNAUTHORIZED: 'Autenticazione richiesta. Effettua il login.',
    INVALID_TOKEN: 'Sessione scaduta o non valida. Effettua nuovamente il login.',
    FORBIDDEN: 'Operazione non consentita.',
    ORIGIN_NOT_ALLOWED: 'Origine della richiesta non autorizzata.',
    NOT_FOUND: 'Risorsa non trovata.',
    METHOD_NOT_ALLOWED: 'Metodo HTTP non consentito.',
    PAYLOAD_TOO_LARGE: 'Richiesta troppo grande.',
    TOO_MANY_REQUESTS: 'Hai raggiunto il limite di richieste. Riprova tra poco.',
    DAILY_QUOTA_EXCEEDED: 'Hai raggiunto il limite giornaliero del tuo piano.',
    SERVICE_UNAVAILABLE: 'Servizio temporaneamente non disponibile. Riprova tra poco.',
    UPSTREAM_ERROR: 'Il servizio esterno non ha risposto correttamente. Riprova tra poco.',
    INTERNAL_ERROR: 'Si è verificato un errore interno. Riprova più tardi.'
} as const;

export type PublicErrorCode = keyof typeof PUBLIC_ERROR_MESSAGES;

export function sendError(
    res: ApiResponse,
    status: number,
    code: PublicErrorCode,
    extra: Record<string, unknown> = {},
    messageOverride?: string
): void {
    res.setHeader('Cache-Control', 'no-store');
    res.status(status).json({
        error: code,
        message: messageOverride || PUBLIC_ERROR_MESSAGES[code],
        ...extra
    });
}

/** Logs full detail server-side only (Vercel logs), never to the client. */
export function logServerError(context: string, err: unknown, meta: Record<string, unknown> = {}): void {
    const e = err as { message?: string; status?: number; name?: string };
    console.error(
        JSON.stringify({
            level: 'error',
            context,
            name: e?.name,
            status: e?.status,
            message: String(e?.message || err).slice(0, 500),
            ...meta,
            ts: new Date().toISOString()
        })
    );
}

export function applySecurityHeaders(res: ApiResponse): void {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}

// ----------------------------------------------------------------------------
// CORS ALLOWLIST
// ----------------------------------------------------------------------------
export function getAllowedOrigins(): string[] {
    const list = new Set<string>();
    for (const o of (process.env.ALLOWED_ORIGINS || '').split(',')) {
        const t = o.trim().replace(/\/+$/, '');
        if (t) list.add(t);
    }
    const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (appUrl) list.add(appUrl);
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) list.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
    if (process.env.VERCEL_URL) list.add(`https://${process.env.VERCEL_URL}`);
    if (process.env.VERCEL_BRANCH_URL) list.add(`https://${process.env.VERCEL_BRANCH_URL}`);
    if (!isStrictEnv()) {
        list.add('http://localhost:3000');
        list.add('http://127.0.0.1:3000');
        list.add('http://localhost:5173');
    }
    return [...list];
}

export function isOriginAllowed(origin: string | undefined): boolean {
    if (!origin) return true; // same-origin GETs / server-to-server (no Origin header)
    return getAllowedOrigins().includes(origin.replace(/\/+$/, ''));
}

export function handleCorsAndMethod(
    req: ApiRequest,
    res: ApiResponse,
    allowedMethods: string[]
): boolean {
    applySecurityHeaders(res);

    const origin = getHeader(req, 'origin');
    const allowed = isOriginAllowed(origin);
    if (origin && allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', `${allowedMethods.join(', ')}, OPTIONS`);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Tradyx-Session');
    res.setHeader('Access-Control-Max-Age', '600');

    if (req.method === 'OPTIONS') {
        res.status(allowed ? 204 : 403).end();
        return false;
    }

    // CSRF defense: state-changing requests from a foreign Origin are rejected outright.
    const method = (req.method || '').toUpperCase();
    if (!allowed && method !== 'GET' && method !== 'HEAD') {
        sendError(res, 403, 'ORIGIN_NOT_ALLOWED');
        return false;
    }

    if (!method || !allowedMethods.includes(method)) {
        res.setHeader('Allow', allowedMethods.join(', '));
        sendError(res, 405, 'METHOD_NOT_ALLOWED');
        return false;
    }

    return true;
}
