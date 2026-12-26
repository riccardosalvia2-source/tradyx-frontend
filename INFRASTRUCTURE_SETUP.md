# Tradyx — Guida al Setup Infrastrutturale di Produzione

Questa guida descrive passo per passo come attivare in produzione l'intera architettura backend di **Tradyx** su **Vercel**, **Supabase (PostgreSQL + RLS)**, **Upstash Redis** e **Stripe**, con isolamento multi-tenant, zero chiavi API esposte nel client, caching distribuito anti-stampede, circuit breaker automatici, protezione anti-abuso AI, log immutabili e cancellazione GDPR a 30 giorni.

---

## 1. Architettura Sicura & Resiliente Implementata

| Componente | Percorso nel Repository | Funzione |
| :--- | :--- | :--- |
| **API Gateway Mercati** | `api/atlas/markets.ts` | Proxy server-side (Twelve Data → Finnhub → Yahoo; CoinGecko → Binance; Open ER → Frankfurter) con circuit breaker, cache **10s** anti-stampede e `stale-if-error` |
| **API Gateway News + AI** | `api/atlas/news.ts` | Aggregatore news reali (Marketaux → NewsData → GNews) + analisi batch AI lato server con tag `<untrusted_news_headlines>`, cache **15 min**, chiave con hash del contesto, rate limit **30 req/min** |
| **API Gateway Macro & FDI** | `api/atlas/macro.ts` | World Bank v2 + FRED API con circuit breaker, cache **12 ore** e `stale-if-error` |
| **AI Coach / Ulysses / Voice / OCR** | `api/ai/coach.ts` | Endpoint `POST` protetto da JWT Supabase, quote AI (15/min + limite giornaliero Free/Pro), Zod, anti-prompt injection, output-leak guard e errori sanitizzati |
| **Tradyx Neural Core (Copilot)** | `api/ai/copilot.ts` | Copilot conversazionale Gemini 2.5 (fallback bidirezionale Flash ↔ Pro), separazione rigorosa `systemInstruction` / `<untrusted_*>`, quote AI e `GET ?health=1` |
| **Quasar Sentiment** | `api/quasar-sentiment.ts` | Endpoint protetto da CORS allowlist, rate limit, auth opzionale e validazione Zod |
| **Billing Stripe** | `api/billing/checkout.ts`, `portal.ts`, `status.ts`, `webhook.ts` | Checkout Session (prezzi da allowlist server-side), Customer Portal, stato piano senza esporre ID interni Stripe, webhook HMAC-SHA256 idempotente (unica sorgente di sblocco Pro) |
| **GDPR 30gg & Purge** | `api/account/retention.ts`, `api/cron/gdpr-purge.ts` | Scheduling cancellazione +30gg al logout, annullamento al rientro, cancellazione immediata (`wipe_now`) e Cron giornaliero protetto da `CRON_SECRET` |
| **Health Check** | `api/health.ts` | Stato pubblico runtime (backend cache + stato circuit breaker dei provider), zero segreti esposti |
| **Librerie Condivise** | `api/_lib/` | `http.ts` (CORS allowlist + CSRF origin check + errori standardizzati), `authGuard.ts` (Zero-Trust JWT + piano da DB), `cacheAndRateLimit.ts` (Redis L2 + single-flight + stale-if-error + quote AI), `resilience.ts` (circuit breaker distribuito), `aiGuard.ts`, `reasoningEngine.ts`, `stripe.ts`, `supabaseAdmin.ts`, `audit.ts`, `validators.ts` |
| **Schema DB + RLS (9 tabelle)** | `supabase/schema.sql`, `supabase/migrations/002_security_billing_gdpr.sql` | RLS attiva su tutte le 9 tabelle, trigger anti privilege-escalation su `profiles`, `audit_log` append-only e funzioni GDPR |
| **Header HTTP & Cron** | `vercel.json` | HSTS preload, CSP rigorosa, `X-Frame-Options: DENY`, `nosniff`, `COOP`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store` su `/api/*`, Cron `0 3 * * *` |

---

## 2. Configurazione Database & Auth su Supabase

1. Accedi a [Supabase Dashboard](https://supabase.com/dashboard) e crea (o apri) il progetto (regione consigliata: **Europe West — Frankfurt / Milan**).
2. Apri **SQL Editor** → **New Query**:
   - **Nuovo database:** esegui l'intero contenuto di [`supabase/schema.sql`](./supabase/schema.sql).
   - **Database già esistente:** esegui [`supabase/migrations/002_security_billing_gdpr.sql`](./supabase/migrations/002_security_billing_gdpr.sql) (script idempotente).
3. Verifica in **Table Editor** che tutte e **9 le tabelle** abbiano il badge **RLS Enabled**:
   - `public.profiles` (SELECT/INSERT/UPDATE propri; campi `role`, `tier`, `stripe_*`, `subscription_*`, `deletion_scheduled_at` protetti da trigger)
   - `public.trades` (isolamento `auth.uid() = user_id`)
   - `public.watchlists` (isolamento `auth.uid() = user_id`)
   - `public.price_alerts` (isolamento `auth.uid() = user_id`)
   - `public.ulysses_sessions` (isolamento `auth.uid() = user_id`)
   - `public.strategies` (isolamento `auth.uid() = user_id`)
   - `public.ai_sessions` (sola lettura per il proprietario; scrittura solo `service_role`)
   - `public.stripe_events` (nessuna policy client; accesso solo `service_role`)
   - `public.audit_log` (nessuna policy client; append-only tramite trigger; solo `service_role`)
4. Vai in **Authentication → URL Configuration**: imposta **Site URL** e **Redirect URLs** sul tuo dominio di produzione Vercel.
5. Recupera in **Project Settings → API**:
   - `Project URL` → `VITE_SUPABASE_URL` e `SUPABASE_URL`
   - `anon public key` → `VITE_SUPABASE_ANON_KEY` e `SUPABASE_ANON_KEY`
   - `service_role key` → `SUPABASE_SERVICE_ROLE_KEY` (**solo server**, MAI con prefisso `VITE_`)

> **Opzionale `pg_cron`:** la migrazione tenta automaticamente di schedulare `public.tradyx_purge_expired_accounts()` ogni notte alle `03:00 UTC` se l'estensione `pg_cron` è attiva. In ogni caso Vercel Cron chiama `/api/cron/gdpr-purge` allo stesso orario.

---

## 3. Upstash Redis: Cache Anti-Stampede, Circuit Breaker & Rate Limiting

1. Crea un database Redis su [Upstash Console](https://console.upstash.com/) nella stessa regione delle Vercel Functions.
2. Copia `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN` nelle Environment Variables di Vercel.

### Comportamento Attivo
- **Mercati (`/api/atlas/markets`)**: TTL `10s`, anti-stampede (in-process + lock Redis `SET NX`), fallback `stale-if-error` fino a 6 ore, catene provider CoinGecko→Binance, Twelve Data→Finnhub→Yahoo, Open ER→Frankfurter.
- **News + AI (`/api/atlas/news`)**: TTL `15 min`, chiave Redis isolata tramite hash del contesto macro, fallback `stale-if-error` 24 ore, limite `30 req/min`.
- **Macro & FDI (`/api/atlas/macro`)**: TTL `12 ore`, fallback `stale-if-error` 7 giorni, limite `60 req/min`.
- **Circuit Breaker (`api/_lib/resilience.ts`)**: 3 errori in 60s → stato `OPEN` (30s→5 min backoff); errori quota/crediti (`429`/`402`) → `OPEN` per 15 min, condiviso tra tutte le istanze via Redis.
- **Quote AI condivise (`coach.ts` + `copilot.ts`)**:
  - `15 richieste/minuto` per utente (`AI_RATE_LIMIT_PER_MINUTE`)
  - `30 richieste/giorno` per piano **Free** (`AI_DAILY_LIMIT_FREE`)
  - `500 richieste/giorno` per piano **Pro** (`AI_DAILY_LIMIT_PRO`)
  - Risposta `HTTP 429` con header `Retry-After` e logging in `audit_log` al superamento della quota giornaliera.

---

## 4. Configurazione Abbonamenti Stripe

1. Nel [Stripe Dashboard](https://dashboard.stripe.com/), crea il prodotto **Tradyx Pro** con due prezzi ricorrenti (mensile e annuale) e copia i `price_...` in `STRIPE_PRICE_PRO_MONTHLY` e `STRIPE_PRICE_PRO_YEARLY`.
2. Attiva il **Customer Portal** (Billing → Customer portal) così gli utenti possono gestire/disdire l'abbonamento da `/api/billing/portal`.
3. Crea un **Webhook Endpoint** puntato a `https://<tuo-dominio>/api/billing/webhook` con questi eventi:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `customer.subscription.paused`
   - `customer.subscription.resumed`
   - `invoice.paid`
   - `invoice.payment_failed`
4. Copia il **Signing secret** (`whsec_...`) in `STRIPE_WEBHOOK_SECRET` e la chiave segreta (`sk_...`) in `STRIPE_SECRET_KEY`.

> **Sicurezza Billing:** l'endpoint `/api/billing/checkout` non sblocca mai il piano Pro. Solo il webhook con firma HMAC-SHA256 valida sul raw body ri-interroga Stripe e aggiorna `profiles.tier` tramite `service_role`, in modo idempotente tramite la tabella `stripe_events`.

---

## 5. Variabili d'Ambiente su Vercel (Checklist Completa)

### A. Pubbliche Client (`VITE_*` — sicure perché protette da RLS)
| Variabile | Obbligatoria | Descrizione |
| :--- | :---: | :--- |
| `VITE_SUPABASE_URL` | **Sì** | URL progetto Supabase |
| `VITE_SUPABASE_ANON_KEY` | **Sì** | Chiave pubblica `anon` Supabase |

### B. Segrete Server-Only (MAI prefisso `VITE_`)
| Variabile | Obbligatoria | Utilizzata da |
| :--- | :---: | :--- |
| `GEMINI_API_KEY` | **Sì** | `coach.ts`, `copilot.ts`, `news.ts` |
| `SUPABASE_URL` | **Sì** | `authGuard.ts`, `supabaseAdmin.ts` |
| `SUPABASE_ANON_KEY` | **Sì** | `authGuard.ts` |
| `SUPABASE_SERVICE_ROLE_KEY` | **Sì** | Billing webhook, GDPR retention/cron, `audit_log`, `ai_sessions` |
| `UPSTASH_REDIS_REST_URL` | **Consigliata** | Cache, single-flight, circuit breaker, rate limiting |
| `UPSTASH_REDIS_REST_TOKEN` | **Consigliata** | Cache, single-flight, circuit breaker, rate limiting |
| `STRIPE_SECRET_KEY` | Per Billing | `checkout.ts`, `portal.ts`, `webhook.ts`, `retention.ts` |
| `STRIPE_WEBHOOK_SECRET` | Per Billing | Verifica HMAC `webhook.ts` |
| `STRIPE_PRICE_PRO_MONTHLY` | Per Billing | Allowlist piano Pro mensile |
| `STRIPE_PRICE_PRO_YEARLY` | Per Billing | Allowlist piano Pro annuale |
| `APP_URL` | **Consigliata** | Redirect URL Stripe e CORS allowlist |
| `ALLOWED_ORIGINS` | Opzionale | Domini extra autorizzati CORS (separati da virgola) |
| `CRON_SECRET` | **Sì** | Autenticazione `api/cron/gdpr-purge.ts` (fail-closed) |
| `AUDIT_IP_SALT` | **Consigliata** | Salt SHA-256 per anonimizzazione IP in `audit_log` |
| `AI_RATE_LIMIT_PER_MINUTE` | Opzionale | Default `15` |
| `AI_DAILY_LIMIT_FREE` | Opzionale | Default `30` |
| `AI_DAILY_LIMIT_PRO` | Opzionale | Default `500` |
| `TWELVEDATA_API_KEY` / `FINNHUB_API_KEY` | Opzionale | Quote live `markets.ts` |
| `MARKETAUX_API_KEY` / `NEWSDATA_API_KEY` / `GNEWS_API_KEY` | Opzionale | News `news.ts` |
| `FRED_API_KEY` | Opzionale | Tassi reali `macro.ts` |

Dopo ogni modifica alle variabili su Vercel, esegui un **Redeploy**.

---

## 6. Verifica Rapida Post-Deploy

```bash
# 1. Health check & circuit breaker
curl -i "https://<tuo-dominio>/api/health"

# 2. Validazione Zod (deve dare 400 VALIDATION_ERROR)
curl -i "https://<tuo-dominio>/api/atlas/news?iso2=INVALID"

# 3. Mercati + Header sicurezza + Cache
curl -i "https://<tuo-dominio>/api/atlas/markets"

# 4. Zero-Trust su AI Coach (senza JWT deve dare 401 UNAUTHORIZED)
curl -i -X POST "https://<tuo-dominio>/api/ai/coach" \
  -H "Content-Type: application/json" \
  -d '{"mode":"COACH","prompt":"Analizza la mia disciplina"}'

# 5. Webhook Stripe senza firma valida (deve dare 400 INVALID_SIGNATURE)
curl -i -X POST "https://<tuo-dominio>/api/billing/webhook" \
  -H "Content-Type: application/json" \
  -d '{}'

# 6. Cron GDPR senza Bearer CRON_SECRET (deve dare 401 UNAUTHORIZED o 503 se non configurato)
curl -i "https://<tuo-dominio>/api/cron/gdpr-purge"
```
