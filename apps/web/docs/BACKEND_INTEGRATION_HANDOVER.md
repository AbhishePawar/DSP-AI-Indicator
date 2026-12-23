# DSP AI Indicator — Backend Integration Handover & API Contract (v4.2)

**Scope:** Verified frontend handover from `apps/web` (`dsp-web@2.0.0-rc.1`) for reconciliation with `github.com/AbhishePawar/DSP-AI-Indicator` and deployment on the existing Bluehost VPS stack (Docker, Caddy, Python/FastAPI, Next.js standalone, PostgreSQL 18, Redis, AWS S3).

---

## 1. Immediate Production Backend Blocker (Verified Live)

Live inspection of `GET https://dspaiindicator.com/api/v1/health` returned:

- **HTTP Status:** `200` (`platform_status: "ready"`, `ready: true`, **`status: "fail"`**)
- **Passing Subsystems:** PostgreSQL (`PostgresDatabasePort`), Redis (`RedisCachePort`, `fallback=False`), Auth/RBAC, Copilot, and 11-stage composition pipeline (`1.0.0-epic-001`).
- **Failing Check (`investment_data_provider: fail`):**
  > `P1-03: production requires an authenticated live market_quote provider; set DSP_MARKET_QUOTE_API_KEY and DSP_MARKET_QUOTE_BASE_URL. Non-production adapters are prohibited in production.`
  - Current `provider_settings` reports `enabled=['fred']` only.

### Required VPS Remediation (Do Not Bypass Health Checks)
1. Configure valid production credentials for your approved market quote provider in the VPS environment file (never commit secrets to Git):
   - `DSP_MARKET_QUOTE_API_KEY=<approved-provider-key>`
   - `DSP_MARKET_QUOTE_BASE_URL=<approved-provider-base-url>`
   - Verify financial statement provider variables (`DSP_FINANCIAL_STATEMENT_API_KEY`, `DSP_FINANCIAL_STATEMENT_BASE_URL`, `DSP_FMP_API_KEY`, `DSP_UPSTOX_ANALYTICS_TOKEN`) remain intact with existing fallback ordering preserved.
2. Recreate/restart only the FastAPI service via Docker Compose on Bluehost VPS after verifying `.env` syntax.
3. Verify health end-to-end:
   - `curl -sS https://dspaiindicator.com/api/v1/health` must report `status: "ok"` (or `"alive"`), `ready: true`, and `investment_data_provider: pass`.
   - Confirm `GET /api/v1/market/quote?symbol=TCS` (authenticated) returns live verified INR price, timestamp (`as_of`), and real provider provenance (never `"offline"` or synthetic seed).

---

## 2. Frontend ↔ FastAPI API Contracts

All browser calls resolve to same-origin `/api/v1/*` in production (proxied by Caddy `reverse_proxy api:8000`) or an explicit `NEXT_PUBLIC_API_BASE_URL` / `BACKEND` target.

### 2.1 Platform & Health Endpoints (Public Read-Only)
| Method | Endpoint | Frontend Expectation |
|---|---|---|
| `GET` | `/api/v1/health` | `{ status, ready, api_version, platform_version, pipeline_version, checks[], limitations[] }` |
| `GET` | `/api/v1/platform` | Platform metadata, active capabilities, environment |
| `GET` | `/api/v1/version` | API, platform, pipeline, and package versions |
| `GET` | `/api/v1/capabilities` | Registered analytical modules, pipeline stages, supported reports |
| `GET` | `/api/v1/auth/enterprise/providers` | Enabled auth providers (`oauth[]`, `sms`, `magic_link`, `mfa`). Frontend `/register` enforces Google-only self-registration policy. |

### 2.2 Authentication, Cookie Sessions & CSRF (Protected)
| Method | Endpoint | Contract Requirements |
|---|---|---|
| `GET` | `/api/v1/auth/session` | Returns `{ ok, payload: { authenticated, cookie_auth, csrf_token, session_id, user } }` using `credentials: "include"`. |
| `POST` | `/api/v1/auth/enterprise/login` | Sets `HttpOnly`, `Secure`, `SameSite=Lax` auth cookie (`dsp_session` / `dsp_access_token`) + returns `csrf_token` & user profile. |
| `POST` | `/api/v1/auth/rbac/login` | Legacy RBAC fallback; must enforce lockout (`DSP_AUTH_LOCKOUT_THRESHOLD`, `DSP_AUTH_LOCKOUT_SECONDS`). |
| `GET` | `/api/v1/auth/rbac/me` | Returns authenticated `RbacUser` envelope (`401` when unauthenticated). |
| `POST` | `/api/v1/auth/rbac/evaluate` | Evaluates RBAC permissions (`read_research`, `view_portfolio`, `use_copilot`, admin roles). |
| `POST` | `/api/v1/auth/rbac/refresh` | Rotates refresh token / cookie session cleanly. |
| `POST` | `/api/v1/auth/logout` & `/api/v1/auth/rbac/logout` | Revokes server session in Redis/PostgreSQL and clears `HttpOnly` cookies. |

**Next.js BFF (`/api/gemini/*`) Security Contract (AUD-01..AUD-10):**
- `/api/gemini/chat`, `/api/gemini/analyze-file`, `/api/gemini/deep-research`, and `/api/gemini/deep-research/[id]` fail **closed** by default (`401` without Bearer token or session cookie; `403` on cross-origin `Origin`, `Referer`, or `Sec-Fetch-Site: cross-site` cookie POSTs).
- **Recommended Backend Follow-Up:** Validate the presented session cookie/Bearer JWT cryptographically against FastAPI (`/api/v1/auth/session` or shared JWT verification) and move rate-limit counters to Redis if deploying multiple Next.js replicas.
- `DSP_GEMINI_REQUIRE_AUTH` must NEVER be set to `"false"` in production (and `serverClient.ts` ignores it whenever `NODE_ENV === "production"`).

### 2.3 Two Distinct Research Modes Contract
The frontend composer enforces strictly two modes: **`Simple Search`** and **`Detailed DSP AI Analysis`**. Backend workflows must stay meaningfully differentiated (never cosmetic-only):

1. **`Simple Search`** (`POST /api/v1/copilot/chat` / `POST /api/v1/copilot/complete` with lightweight mode flag):
   - Fast, low-latency retrieval of verified market quote, core company snapshot, primary ratio highlights, and concise cited synthesis.
   - Does NOT fabricate deep DCF valuations or claim full 11-stage committee completion.
2. **`Detailed DSP AI Analysis`** (`POST /api/v1/validate` → `POST /api/v1/analyse` / `POST /api/v1/analyze/company` → `GET /api/v1/report/{id}`):
   - Executes the deterministic multi-stage DSP AI Protocol: multi-source primary-source extraction, evidence caching (PostgreSQL/S3), Financial Health Score (`/100`), Buffett checklist, forensic accounting checks, dividend/capital-allocation analysis, intrinsic valuation, risk assessment, peer comparison, and investment committee synthesis.
   - AI models (Gemini/OpenAI) assist synthesis and document interpretation **only**; they must never invent financial figures or override deterministic DSP formulas.

### 2.4 Universal Multi-Asset & Financial Integrity Contract
The frontend (`apps/web/src/lib/research/researchProgress.ts` and `StockResearchReport.tsx`) classifies and renders six instrument classes and enforces fail-closed currency handling:

| Instrument Class | Required Backend Methodology (No Industrial DCF Substitution) |
|---|---|
| `equity` | Full DSP Financial Health Score (`/100`), ROE/ROCE, FCF, DCF + peer multiples, forensic accounting |
| `bank_nbfc` | NIM, GNPA/NNPA, CASA, CAR, ROA/ROE, P/B & Residual Income valuation (no industrial EV/EBITDA or FCFF DCF) |
| `reit_invit` | NDCF, distribution yield, occupancy, WALE, LTV, NAV premium/discount |
| `mutual_fund` | Rolling returns vs. benchmark, expense ratio, alpha/Sharpe/Sortino, portfolio overlap & AMC stewardship |
| `etf` | Tracking error, expense ratio, NAV vs. market price premium/discount, liquidity & index replication |
| `fixed_income` | YTM, modified duration, credit rating/covenant quality, spread vs. G-Sec benchmark, call/reinvestment risk |

**Fail-Closed Currency Rule:**
- Every monetary figure and company report payload MUST include an explicit verified ISO `currency` (e.g., `"INR"` for NSE/BSE securities, `"USD"` for US filings) plus verified unit scale.
- If `currency` is missing or unverified, the frontend explicitly renders `(currency unverified)` instead of silently substituting `₹`.

### 2.5 Portfolio, Screening, History, Reports & Publications
| Area | Backend Endpoints & Requirements |
|---|---|
| **Market Quotes & Data Health** | `GET /api/v1/market/quote?symbol=...`, `/api/v1/market/health`, `/api/v1/fundamentals/health`, `/api/v1/data/health` |
| **Portfolio Intelligence** | `GET /api/v1/portfolio/intelligence/schema`, `POST /api/v1/portfolio/intelligence` (cross-device persisted holdings in PostgreSQL) |
| **Research History & Saved Reports** | `GET /api/v1/copilot/history`, `GET /api/v1/research/intelligence/snapshots`, `/timeline`, `GET /api/v1/report/{report_id}` |
| **Dynamic Publications & Blog** | `DSP_PUBLICATIONS_API_URL` (server-side only; `publicationsServer.ts` blocks non-HTTP(S) schemes and cloud metadata IPs). Must return live published articles with `cache: "no-store"` semantics. |
| **Screener** | Frontend `/screening` currently labels its 16-company local reference catalogue transparently (`data-testid="screening-local-catalogue-notice"`). Wire live server-side screening endpoint when backend screener index is enabled. |

---

## 3. Environment Variable Separation

| Variable | Local AI Studio Preview (`.env.local`) | Staging / Production VPS |
|---|---|---|
| `NODE_ENV` | `development` | `production` |
| `NEXT_PUBLIC_PREVIEW_MODE` | `true` (isolated fixtures only) | **Unset / `false` (mandatory)** |
| `NEXT_PUBLIC_API_BASE_URL` | Isolated same-origin `/api/v1` (ignores colliding container loopback `:8000`) | `/api/v1` (behind Caddy) or `https://<domain>/api/v1` |
| `BACKEND` | Unset | Internal Docker service URL if Next.js rewrites directly, or unset when Caddy handles `/api/v1` |
| `NEXT_PUBLIC_COOKIE_AUTH` | `false` in `.env.local` | `true` |
| `DSP_GEMINI_REQUIRE_AUTH` | Unset (fail-closed `true`) | Unset / `true` (never `false`) |
| `DSP_PUBLICATIONS_API_URL` | Unset (dev fallback) | `https://dspaiindicator.com/api/v1/publications` (or internal FastAPI URL) |
| `GEMINI_API_KEY` | Server-only env | Server-only env |
| `DSP_MARKET_QUOTE_API_KEY` | N/A (frontend-only) | **Required on FastAPI VPS** |
| `DSP_MARKET_QUOTE_BASE_URL` | N/A (frontend-only) | **Required on FastAPI VPS** |

---

## 4. Docker & Standalone Deployment Verification

- `apps/web/package.json` uses standard Next.js standalone build (`next build --webpack`) and `next start -H 0.0.0.0 -p 3000` (eliminating the legacy custom `server.ts` WebSocket incompatibility).
- `apps/web/next.config.ts` pins `output: "standalone"` and `outputFileTracingRoot: appRoot` so `.next/standalone/server.js` matches the existing Dockerfile and Playwright config.
- `Permissions-Policy` remains `camera=(), microphone=(), geolocation=()` (matching AUD security posture).

---

## 5. Post-Reconciliation Backend Acceptance Checklist (VPS / Staging)

Run these against staging/production after setting `DSP_MARKET_QUOTE_*` and merging `apps/web`:
1. `GET /api/v1/health` → `HTTP 200`, `status: "ok"` / `"alive"`, `investment_data_provider: pass`.
2. Authenticated login (`POST /api/v1/auth/enterprise/login`) → `HttpOnly` cookie set, `GET /api/v1/auth/session` returns `authenticated: true`.
3. Authenticated `Simple Search` vs. `Detailed DSP AI Analysis` on at least:
   - Indian equity (`TCS.NS` / `INFY.NS`) — verify INR currency, Financial Health Score `/100`, ratios, DCF, citations.
   - Indian bank (`HDFCBANK.NS`) — verify bank-specific metrics (NIM/GNPA/CAR/P/B), no industrial DCF.
   - REIT/ETF/Fixed-Income sample — verify asset-class-appropriate methodology.
4. Full monorepo test suite in GitHub CI (`npm run test --workspace=apps/web` + `pytest` for `apps/api`) — including the 8 monorepo-root documentation/infrastructure `src/e2e/*.test.ts` suites that assert `/docs/*`, `/scripts/*`, `/infra/*`, and `/monitoring/*`.
5. Verify PostgreSQL backup/restore (`scripts/restore_database.sh`) and Redis session invalidation.
6. Confirm regulatory/legal review of commercial INR pricing (`₹0`, `₹499/mo · ₹4,999/yr`, Custom) and real support contact channels (`SUPPORT_CONTACT.channelsPublished`) before commercial launch.
