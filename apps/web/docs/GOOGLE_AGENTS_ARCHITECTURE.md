# DSP AI Indicator — Google Built-in AI Agents Architecture & Cost Evaluation

## 1. Executive Summary

DSP AI Indicator adopts a **hybrid, cost-aware, verification-first architecture** that pairs Google's managed Gemini Interactions & Decisions capabilities with DSP AI Indicator's existing deterministic FastAPI financial engine, PostgreSQL 18 evidence store, Redis cache, and Bluehost VPS infrastructure.

**Core Architectural Boundary:**
- **Google Managed AI Handles:** web/filing discovery (`google_search`), direct public document inspection (`url_context`), multimodal annual-report/filing/chart extraction (`gemini-4-hydrogen` + structured JSON schema), multi-step tool orchestration (`gemini-helium` / `gemini-4-hydrogen`), and zero-output-token evidence verification (`gemini-decision-2`).
- **DSP Deterministic FastAPI Engine Preserves (100% Unchanged):** live market quotes & provider fallback chains, Financial Health Score (`/100`), Buffett/forensic checks, multi-asset classification (Equity, Bank/NBFC, REIT/InvIT, Mutual Fund, ETF, Fixed Income), DCF / Residual Income / NDCF / YTM valuation math, fail-closed currency enforcement, user auth/RBAC, and PostgreSQL/Redis/S3 persistence.
- **No Unapproved Paid Billing or Deletions:** Paid managed agents (`deep-research-preview-04-2026`, `deep-research-max-preview-04-2026`, `antigravity-preview-09-2026`) and paid-tier reasoning models (`gemini-4-neon`, `gemini-4-carbon`) are **disabled by default** behind `DSP_ENABLE_PAID_AGENTS=true`. All existing components and routes remain intact.

---

## 2. Capability Matrix: Active Standard Tier vs. Opt-In Paid Agents

| Capability | Model / Agent | Status in DSP | Primary Role in DSP AI Indicator | Cost Profile | Replaces Custom Code? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Simple Search & Grounded Q&A** | `gemini-helium` (`thinking_level: "low"`) + `google_search` | **Active (Default)** | Fast grounded company/sector Q&A, news catalysts, exchange disclosures | Standard / low token cost | Reduces custom web-scraping & search wrapper code |
| **URL Context Inspection** | `url_context` (with SSRF allowlist guard) | **Active** | Direct reading of public NSE/BSE/SEC/IR press release URLs | Standard input tokens | Eliminates brittle HTML/boilerplate fetchers |
| **Deterministic DSP Function Calling** | `type: "function"` (`classify_dsp_instrument`, `get_dsp_market_quote`, `get_dsp_company_analysis`) | **Active (Default)** | Forces Gemini to fetch verified DSP quotes, asset-class methodologies & scores from FastAPI | Standard tokens + existing FastAPI | Eliminates manual prompt-stuffing & prevents hallucinated numbers |
| **Multimodal Document Extraction** | `gemini-4-hydrogen` + `response_format` JSON Schema | **Active** | Extracts metrics, currency/unit scale, tables, and risks from PDFs, DOCX, XLSX, PPTX, charts | Standard tokens | Simplifies PDF/OCR/table parsing pipelines |
| **Independent Evidence Verification** | `gemini-decision-2` via `ai.decisions.create` (`v1beta`) | **Active** | Calibrated `noul`/`choice`/`score` gate checking provenance, explicit currency, non-fabrication & asset class before scoring | **Zero output tokens** (input-only) | Replaces custom heuristic LLM-as-judge chains |
| **Gemini Deep Research** | `deep-research-preview-04-2026` | **Gated OFF** (`DSP_ENABLE_PAID_AGENTS=true`) | Autonomous multi-step 2–5 min institutional brief with collaborative planning & visualizations | **Paid API key required** (high token volume; multi-step search) | Optional add-on for premium Detailed Research; not required for core DSP |
| **Antigravity Managed Agent** | `antigravity-preview-09-2026` | **Evaluated Only (Not Enabled)** | Long-running autonomous multi-tool agent with stateful sandboxes & MCP | **Paid API key required**; higher latency & governance overhead | Not recommended yet — DSP already owns deterministic Python calculations on VPS |
| **File Search / Managed RAG** | Gemini File Search / Corpus | **Future FastAPI Option** | Indexing multi-year annual reports / concalls per company | Storage + embedding/query fees | Evaluate once S3 filing corpus exceeds manual upload workflow |

---

## 3. Implemented BFF Endpoints (`apps/web/src/app/api/gemini/*`)

1. **`POST /api/gemini/chat`**
   - Defaults to **`gemini-helium`** (`resolveCostAwareChatModel`) — standard tier, automatically blocking paid-tier models unless `DSP_ENABLE_PAID_AGENTS=true`.
   - Combines `{ type: "google_search" }`, optional `{ type: "url_context" }` (with `sanitizePublicReferenceUrls` blocking private/loopback/cloud-metadata IPs and credentials), and `DSP_FUNCTION_TOOL_DECLARATIONS` in a single bounded multi-step loop (max 3 rounds, `store: false` stateless replay).
   - Executes `classify_dsp_instrument`, `get_dsp_market_quote`, and `get_dsp_company_analysis` against DSP's configured FastAPI backend using **only the caller's own Authorization/Cookie/CSRF headers**.
   - Never fabricates missing prices, currencies, or scores; propagates backend unavailability or synthetic preview flags transparently.

2. **`POST /api/gemini/analyze-file`**
   - Accepts PDF, DOCX, XLSX, PPTX, CSV, TXT, MD, JSON, PNG, JPG, WebP up to 18 MB using `gemini-4-hydrogen`.
   - Supports optional `structured=true` form field passing `response_format` JSON Schema to extract `documentType`, `companyName`, `symbol`, `reportingPeriod`, `currency`, `unitScale`, `keyMetrics[]`, `risks[]`, and `managementHighlights[]`.
   - Server unconditionally enforces `requiresIndependentVerification: true` on extracted JSON so document extractions never bypass DSP's deterministic verification layer.

3. **`POST /api/gemini/verify-evidence`**
   - Dedicated `v1beta` Decisions API client (`getGeminiDecisionsClient()`) invoking `gemini-decision-2` (**zero output tokens**).
   - Evaluates 5 calibrated signals in one call:
     - `has_verifiable_source` (`noul`)
     - `has_explicit_currency_and_units` (`noul`)
     - `free_of_fabricated_metrics` (`noul`)
     - `instrument_class` (`choice`: `equity | bank_nbfc | reit_invit | mutual_fund | etf | fixed_income | other`)
     - `evidence_reliability` (`score`: 4-level institutional rubric, `0.0`–`3.0`)
   - Deterministic `computeVerificationGate()` returns:
     - `"verified"` (`eligibleForDspScoring: true`) **only** when all three `noul` probabilities are `>= 0.75` AND `evidence_reliability >= 2.0`.
     - `"rejected"` (`eligibleForDspScoring: false`) when `free_of_fabricated_metrics < 0.50` or `evidence_reliability < 1.0`.
     - `"requires_primary_filing"` (`eligibleForDspScoring: false`) otherwise.

4. **`POST /api/gemini/deep-research` & `GET /api/gemini/deep-research/[id]`**
   - Preserved intact for future opt-in activation, **gated OFF by default** (`HTTP 403` when `DSP_ENABLE_PAID_AGENTS !== "true"`).
   - When explicitly enabled with a billing-enabled key, supports `collaborativePlanning`, validated `previousInteractionId` thread continuation, `visualization: "auto"`, and scoped `google_search` + `url_context` tools.

---

## 4. Security, Reliability & Governance Controls

- **Authentication & CSRF:** All Gemini BFF routes enforce `enforceGeminiAuth(request)` (Bearer token or same-origin session cookie check; cross-origin cookie POSTs rejected with `403`).
- **Rate Limiting:** Per-client sliding-window buckets (`chat: 24/min`, `analyze-file: 8/min`, `verify-evidence: 30/min`, `deep-research: 4/5min`, `deep-research-poll: 60/min`).
- **SSRF & Prompt-Injection Protection:**
  - `sanitizeSymbolContext()` restricts tickers to `/^[A-Za-z0-9._-]{1,24}$/`.
  - `sanitizePublicReferenceUrls()` restricts `url_context` URLs to public `http/https` hosts, blocking `localhost`, RFC1918 private networks, `169.254.169.254`, `metadata.google.internal`, and embedded credentials.
- **Zero Retention (`store: false`):** Interactive chat and file analysis run with `store: false` so sensitive user portfolios and uploaded filings are not stored server-side by Google.
- **Fail-Closed Error Policy:** Missing `GEMINI_API_KEY`, upstream 429/5xx errors, or unavailable FastAPI quotes return honest HTTP errors or structured tool errors — never fabricated numbers or fallback probabilities.

---

## 5. Evaluation of Deep Research & Antigravity (Why Gated / Deferred)

| Criterion | Gemini Deep Research (`deep-research-preview-04-2026`) | Antigravity (`antigravity-preview-09-2026`) | Recommendation for DSP |
| :--- | :--- | :--- | :--- |
| **Billing Requirement** | Paid API key required; 50k–200k+ tokens per deep report | Paid API key required; long autonomous loops | Gate behind `DSP_ENABLE_PAID_AGENTS=true` & premium plan quota |
| **Latency** | 2–5 minutes asynchronous polling | Multi-minute stateful runs | Suitable only as async background job, not interactive Simple Search |
| **Financial Determinism** | High qualitative depth, but prose calculations still need deterministic verification | Can run code, but duplicates DSP's audited Python math | Keep all scoring/valuation math in DSP FastAPI; verify agent claims via `gemini-decision-2` |
| **Infrastructure Fit** | Fits existing async job pattern (Redis/Postgres status table) | Requires MCP/sandbox governance | Adopt Deep Research first (opt-in tier); defer Antigravity until enterprise workflow demand justifies cost |

---

## 6. Mirroring in DSP's Python FastAPI Backend (Bluehost VPS / GitHub Repo)

To mirror this exact architecture in DSP's FastAPI backend (`AbhishePawar/DSP-AI-Indicator`) without migrating infrastructure:

1. Install the official Python SDK in the backend container: `pip install google-genai>=1.10.0`.
2. Reuse the existing `GEMINI_API_KEY` env var and add `DSP_ENABLE_PAID_AGENTS=false` in `.env` / Docker Compose.
3. Add a provider adapter `backend/app/providers/gemini_interactions_provider.py` that:
   - Calls `client.interactions.create(model="gemini-helium", tools=[{"type": "google_search"}, {"type": "url_context"}, ...dsp_tools], store=False)` for Simple Search and qualitative research enrichment.
   - Calls `decisions_client.decisions.create(model="gemini-decision-2", ...)` (`http_options={"api_version": "v1beta"}`) as a pre-ingestion evidence verification gate before saving any AI-extracted filing figures into PostgreSQL.
   - Persists verified filing citations and verification scores in the existing PostgreSQL 18 evidence table and caches verified quotes/analyses in Redis.
   - Keeps all Financial Health Score, Buffett check, forensic accounting, and multi-asset valuation modules 100% deterministic in Python.
