# DSP AI Indicator — Frontend Handover Manifest (v4.2)

**Package:** `DSP-V4.2-Frontend-Handover.zip`  
**Workspace:** `apps/web` (`dsp-web@2.0.0-rc.1`)  
**Target Repo:** `https://github.com/AbhishePawar/DSP-AI-Indicator`  
**Target Production Domain:** `https://dspaiindicator.com/`

---

## 1. Summary of Completed Frontend & BFF Changes

### Security & AUD-01..AUD-10 Hardening
- **Gemini BFF Fail-Closed Auth & CSRF (`apps/web/src/lib/gemini/serverClient.ts`, `apps/web/src/app/api/gemini/*/route.ts`):**
  - Default fail-closed authentication (`401` without Bearer token or session cookie; `DSP_GEMINI_REQUIRE_AUTH=false` ignored in `NODE_ENV=production`).
  - Cookie-authenticated POST CSRF defense checking `Origin`, `Referer`, and `Sec-Fetch-Site: cross-site` (`403` on cross-site/cross-origin).
  - Bounded `rateLimitStore` (`MAX_RATE_LIMIT_KEYS = 5_000`) with expired-entry pruning.
  - Prompt-injection & payload hardening: strict ticker symbol validation (`sanitizeSymbolContext`), bounded chat history (`16` turns, `8,000` chars/turn, `32,000` total chars), `4,000`-char upload prompt cap, and sanitized filenames.
- **Export XSS, CSV Formula Injection & Download Hardening:**
  - Hardened `portfolio-intelligence/exportSnapshot.ts`, `admin-console/exportHelpers.ts`, `portfolio/portfolioReports.ts`, `research-canvas.ts`, `analysis/sprint7Reports.ts`, and `advisor/presentationModels.ts` with `escapeHtml`, restrictive `EXPORT_HTML_CSP_META`, `escapeCsvCell`, `safeDownloadFilename`, active HTML/SVG MIME neutralization, and `finally`-scoped `URL.revokeObjectURL`.
- **JSON-LD & SSRF Hardening:**
  - Escaped `<` as `\u003c` in `apps/web/src/app/(marketing)/page.tsx` `application/ld+json`.
  - Restricted `DSP_PUBLICATIONS_API_URL` in `apps/web/src/lib/research/publicationsServer.ts` to `http:`/`https:` and blocked cloud metadata hosts (`169.254.169.254`, `metadata.google.internal`, `metadata.goog`).
- **Standard Next.js Standalone Server:**
  - Switched `apps/web/package.json` `dev`/`build`/`start` to standard Next.js webpack standalone (`next start -H 0.0.0.0 -p 3000`) with `Permissions-Policy: camera=(), microphone=(), geolocation=()`.

### Isolated Development Preview & Port-8000 Conflict Resolution
- Resolved container loopback port-8000 collision (`control-plane-api`) cleanly in `apps/web/src/lib/env.ts`, `apps/web/next.config.ts`, and `apps/web/src/lib/preview/previewMode.ts`.
- Isolated dev preview (`NEXT_PUBLIC_PREVIEW_MODE=true`, `NODE_ENV !== "production"`) routes locally to same-origin `/api/v1` synthetic fixtures without touching production.
- Production builds (`NODE_ENV=production`) and any real backend (`BACKEND` or non-8000/external `NEXT_PUBLIC_API_BASE_URL`) remain strictly fail-closed.
- Preview `/api/v1/health` honestly reports `status: "preview"` with `live_fastapi_backend: skipped`.

### Financial Integrity, Multi-Asset & UX Alignment
- **Fail-Closed Currency:** `StockResearchReport.tsx` renders `(currency unverified)` instead of defaulting to `₹`.
- **Universal Multi-Asset Stage Classification (`researchProgress.ts`):** Classifies `equity`, `bank_nbfc`, `reit_invit`, `mutual_fund`, `etf`, and `fixed_income` so non-industrial instruments never receive misleading industrial DCF labels.
- **5-Section Unified Nav & 2-Mode Copilot:** Unified navigation (`ConversationalWorkspaceShell.tsx`, `navigationRegistry.ts`, `/blog` under `Explore`) and aligned Copilot composer to strict `Simple Search` and `Detailed DSP AI Analysis` modes.
- **Honest Local Screening Disclosure:** Added `data-testid="screening-local-catalogue-notice"` on `/screening`.
- **INR Commercial Packaging:** Unified INR tiers (`₹0`, `₹499/mo · ₹4,999/yr`, Custom) and suppressed live `.example` `mailto:` links while `SUPPORT_CONTACT.channelsPublished === false`.

---

## 2. Verification Evidence

- **Production Build (`compile_applet` / `next build --webpack`):** **PASSED** (0 TypeScript errors, standalone output generated).
- **ESLint (`lint_applet` / `eslint .`):** **PASSED** (0 errors, 93 pre-existing non-blocking warnings).
- **Full Frontend Regression Suite (75 total test files in `apps/web/src`):**
  - **67/67 frontend application test files PASSED (460/460 tests)** — covering `src/app`, `src/components`, `src/foundation`, `src/lib` (including `architecture.test.ts` 5/5, `milestoneHardening.test.ts` 12/12, `env.test.ts` 10/10, `previewMode.test.ts` 5/5, `exportSecurity.test.ts`, `a11y`, `performance`, `shell`, `copilot`, `auth`, `api`), and UI journey tests (`journeys.test.tsx`, `ui-journeys.test.tsx`, `login.journey.test.tsx`, `release-smoke.test.ts`).
  - **8 monorepo-root docs/scripts/infra tests in `src/e2e/*.test.ts` (16 assertions)** expect `/docs/*`, `/scripts/*`, `/infra/*`, and `/monitoring/*` at the full GitHub monorepo root (not mounted in this frontend-only sandbox); re-run them automatically in GitHub CI after merging `apps/web`.
- **Live Isolated Preview & Security Verification (`http://127.0.0.1:3000`):**
  - **23/23 UI & health routes returned `HTTP 200`** with `next_error=0`.
  - **13/13 isolated preview `/api/v1/*` routes returned `HTTP 200`** with synthetic preview markers.
  - Live `POST /api/gemini/chat` unauthenticated returned `HTTP 401`; cross-origin cookie POST returned `HTTP 403`.

---

## 3. Backend Requirements Reference

See `apps/web/docs/BACKEND_INTEGRATION_HANDOVER.md` (included in this archive) for full FastAPI contracts, VPS `DSP_MARKET_QUOTE_API_KEY` / `DSP_MARKET_QUOTE_BASE_URL` remediation steps, and post-deployment acceptance verification.
