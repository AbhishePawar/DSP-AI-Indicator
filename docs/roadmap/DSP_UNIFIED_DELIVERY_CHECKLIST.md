# DSP AI Indicator — unified product delivery checklist

Updated 2026-12-15. This checklist extends, not replaces, R08M–R11 and G01–G05.
Status legend: [x] confirmed milestone (scope stated); [ ] unfinished; CODE = committed but not independently accepted. Production status is based on last supplied deployment logs, not a new VPS inspection.

## Product direction
Conversation-first, evidence-led Indian financial research with original DSP branding, responsive minimal navigation and progressive disclosure. Consolidate redundant user journeys around the protected existing Copilot; do not create a second calculation engine or duplicate backend. StockPrompt is functional inspiration, not a verified internal architecture or a pixel-exact design specification. No copying its assets or proprietary code.

### Target customer navigation
- Research: new question, prompt recipes, conversations, security identity, evidence, report and follow-up.
- Explore: unified security search, screening, market overview and watchlists.
- Portfolio: existing authorized portfolio and holdings workflows.
- Saved: existing reports, comparisons and conversation history.
- Account: profile, settings, subscription and help.
- Admin / operations: permission-gated separate workspace, not ordinary investor navigation.
Retain existing public marketing, auth and legal routes. Use accessible mobile drawers, readable INR formatting, restrained colors, contextual side panels and no dashboard clutter. Existing analysis and comparison deep links remain until equivalent navigation and tested redirects exist.

## Mandatory DSP analytical framework preservation — owner instruction
The existing DSP AI Indicator Framework is the canonical analytical methodology, not a retirement candidate. Preserve its original stages, scoring dimensions, methodologies, calculation engines, committee logic, evidence requirements, and applicable report outputs during all UI, backend, and conversational research refactoring. StockPrompt-inspired methods are complementary research tools, never replacements for DSP's framework. Existing verified analytical behavior must remain available via the conversational interface and compatible existing APIs. Preserve original framework configuration and versioning; do not silently change weights, formulas, grade scales, thresholds or model assumptions. Correct proven errors through separately documented, versioned changes with regression and financial reference tests. Any substantive methodological change requires explicit owner review. Before retiring any UI or backend component, trace its relationship to the DSP framework, preserve required functionality, and prove parity with baseline tests. Add a mandatory acceptance gate: original DSP analysis workflow, financial scoring, business quality, valuation, investment committee, risk, source evidence and applicable asset-specific results remain accessible and correct in the simplified UI. Do not equate UI simplification with removal of analytical depth.

## A. Previously accepted milestones
- [x] VPS Docker deployment and domain/reverse proxy operational at last acceptance.
- [x] Local PostgreSQL 18; Neon runtime removal; local backup and isolated restore passed. Remote historical data completeness and credential revocation remain separate outstanding items.
- [x] Multi-source research orchestration, IndianAPI candidates, AMFI NAV and limited SEC candidates implemented; no claim of universal verified coverage.
- [x] Reviewed financial PDF extraction and PostgreSQL evidence cache deployed.
- [x] R08M-12 approved HDFC PDF live acceptance; 32 baseline metrics matched, six gaps remained; not independent verification.
- [x] R08M-13A production cutover passed; existing provider settings, other containers and database mounts preserved.
- [x] 1,061 previously reported regression tests passed. Do not count later tests before execution.
- [x] R08M-14 code committed on feature/r08m-unified-research at 8fa0331fb1cc71c3b6421b9b23aa5c490d04aad7.
- [x] G01 AI Studio reports 44 targeted tests passed locally; G01A source handover and independent acceptance still pending.

## B. Critical path — backend and security (retain)
- [ ] P0 R08M-14: import committed files; run targeted and consolidated offline regression; build candidate using verified package paths; isolated real PostgreSQL persistence, cache hit, expiry, concurrency and rollback tests; deploy only after passing.
- [ ] P0 G01A: obtain complete 11-file security patch; reconcile against GitHub; test HTML/CSV encoding, print CSP, preview export controls; integrate and deploy. Do not import preview auth changes.
- [ ] P0 G02: isolate development preview, never grant synthetic production privileges; prohibit unsafe production build flags.
- [ ] P0 R08M-15 / C05: universal identity and complementary acquisition; preserve current APIs and add eligible approved sources; source restrictions, provenance, bounded retries, independent evidence. Expand beyond one approved issuer.
- [ ] P0 R08N / C06: independently verify identity, source, period, currency, units, basis, accounting and conflicts; candidate-only data cannot drive valuations.
- [ ] P0 G03: verify auth/RBAC, OAuth state, debug OTP, streaming auth, user isolation, CSP; correct confirmed defects, not stale audit claims.
- [ ] P0 R09 / C07: explicit score units and asset-specific weights; separate health, quality, growth, valuation, risk, technical and evidence scores; no double counting or missing-data optimism. Do not invent grades.
- [ ] P1 R09 / C08: integrate verified inputs into existing DCF, bank residual-income/P/B, trust cash flow, fund and fixed-income models; scenarios, assumptions, confidence, valuation refusal when insufficient.
- [ ] P1 R10: customer research response schema, report integration, citations, freshness and export acceptance.
- [ ] P1 R11: full regression, independent financial accuracy, privacy, performance, commercial and regulatory acceptance.

## C. Conversational research / product simplification (parallel)
- [ ] C01 CODE: protected Copilot layout, categorized editable prompt recipes, multiline composer, context clearing, history ID handling, collapsible evidence. Five source/test files committed; tests/build/browser verification pending.
- [ ] C02: server-side intent classification and explicit ambiguity resolution (security IDs, asset class, comparison, screening, valuation, documents, portfolio, technicals). No frontend guessing of financial identity.
- [ ] C03: reuse existing authorized tool registry and orchestrator, typed calls, bounded research steps, safe parameterized queries and deterministic calculations; no arbitrary SQL/Python execution. Tool availability and error states visible.
- [ ] C04: map to R08M-14 (one implementation, not duplicate).
- [ ] C05: map to R08M-15.
- [ ] C06: map to R08N.
- [ ] C07/C08: map to R09.
- [ ] C09/G04: typed financial tables, charts, score breakdown, source references, verification states, scenario and sensitivity panels, responsive report layouts.
- [ ] C10: validated natural-language screening over known universe with missing-data and coverage disclosures.
- [ ] C11: per-user persistent conversations and follow-up context, history hydration, ownership/deletion tests, request isolation, retry and cancellation. Existing local storage is not proof of durable backend persistence.
- [ ] C12: watchlists and research alerts, opt-in scheduling, delivery controls; no unapproved personalized recommendations.
- [ ] C13: technical and backtesting tools, adjusted point-in-time series, costs, survivorship/look-ahead safeguards, out-of-sample checks. Never simulate unavailable results.
- [ ] C14: Hindi and multilingual research; original source language and units preserved.
- [ ] C15: commercial INR plans, entitlements, real billing and compliance gates; no unauthorized commercialization.
- [ ] G05: unified shell/navigation, progressive disclosure, mobile layout, comparison and portfolio integration; hide demo-only and duplicate surfaces from normal navigation once replacement tested.
- [ ] C16: user-journey consolidation; canonical research routes, verified aliases and redirects preserving symbol/query/intent, deep links, auth, browser history and bookmarks.
- [ ] C17: frontend performance budget and dependency audit; bundle size, loading, network requests, a11y, keyboard, mobile and reduced motion; establish baseline before optimizing.
- [ ] C18: backend redundancy audit (below); retire only proven unused components, not currently unavailable sources.
- [ ] C19: benchmark representative equity, bank, NBFC, REIT, InvIT, fund, ETF and fixed-income research with exact citations and no fabricated values.

## D. Authorized retirement protocol
User authorizes removal of obsolete UI/UX and genuinely unnecessary backend components to make DSP simple and lightweight. This is not authorization to delete live records or remove provider integrations indiscriminately.
1. Inventory route/component/endpoint/module/dependency, incoming references, imports, dynamic dispatch, feature flags, CI tests, API consumers, stored data, scheduled jobs and runtime usage. Mark unknown as retain.
2. Classify keep / consolidate / hide / deprecate / remove. Record replacement, affected users, scope, owner, evidence, migration and rollback.
3. Candidates (not yet verified redundant): overlapping research/analysis routes, duplicate registration screens, demo-only advisor routes, unused design prototypes, duplicate presentation mappers, redundant legacy providers of *logic* (not data source connections), abandoned dependencies. Preserve canonical protected paths and compliance features.
4. Hide/consolidate presentation first; avoid duplicate render/fetch. Keep compatibility aliases and contract adapters until browser and integration tests pass.
5. Remove code only on a reviewable feature branch after static references and runtime/contract usage verified. Do not delete existing financial providers, fallbacks, approved source policies, authentication, audit trails, financial authorization gates, backups, data or schemas. Any later data deletion or external credential change needs separately scoped approval.
6. Compare baseline vs candidate route coverage, API contracts, financial outputs, security, bundle and resource usage. Run existing regressions and negative tests; verify missing data stays missing. Preserve reversible commits and release rollback.
7. Deploy staged increments after R08M-14 acceptance and relevant security gates; no untested main merge or production restart.

## E. Financial research method
Business owner analysis, earnings bridge, cash conversion, capital allocation, governance, industry and moat, five-year comparable history, peer analysis, valuation and risk. Bank/NBFC, trust, fund and bond methods must be asset appropriate. Technical analysis and sentiment are separate from fundamental scores. Backtests and screens require reproducible data and rules. AI plans, retrieves and explains; verified evidence and deterministic tools govern financial numbers. Every report includes exact source, as-of date, currency/unit/basis, limitations and eligibility status. INR for Indian securities; no silent FX conversion.

## F. Integration gates and ownership
ChatGPT/VPS: backend, evidence, calculations, security, tests, deployments. AI Studio: isolated UI work and reviewed G01 patch. Branch feature/dsp-conversational-research starts at R08M-14 commit; reconcile future backend changes and G01 changes before merging. Do not overwrite newer files with stale AI Studio snapshots. No production credentials in AI Studio. Existing API source connections retained. No new hosting or database redesign.
Current next actions: run R08M-14 acceptance; obtain G01A handover; independently test C01; then canonical shell and route inventory, not wholesale deletion.

## Non-negotiable: DSP AI Indicator analysis framework preservation
The existing DSP AI Indicator analysis framework (DSP AI Protocol), including its current financial analysis, Buffett-style business-quality assessment, management, moat, earnings/growth quality, financial strength, valuation, risk, committee and evidence/eligibility controls where implemented, remains the authoritative core methodology. The conversational UI is a presentation and orchestration layer, not a replacement scoring system. Retain existing framework versions, calculations, weights, thresholds, inputs, output contracts and historical comparability. New research methods (owner analysis, earnings bridges, technical analysis, screening, backtesting, sector-specific extensions) supplement the framework; do not silently change existing scores or merge technical/sentiment scores into fundamental scores. Any substantive methodology revision requires a separately documented proposal, user approval, explicit versioning and reference-case regression tests. Before consolidating or removing any UI/backend component, trace its DSP protocol dependencies and prove equivalent functionality and outputs for retained features. Provide an explicit Complete DSP Analysis entry point in Research, with existing full DSP analysis and report accessible; freeform research must not bypass existing verification, valuation eligibility, compliance or authentication gates. Do not represent a generic AI answer as a complete DSP protocol result.

## 2026-12-15 — Gemini G00 and G05A/C01A handover checkpoint
- [x] G00 competitor research and transformation blueprint accepted for planning; authenticated StockPrompt workspace and proprietary methods unverified.
- [ ] G05A/C01A: AI Studio reports local implementation of Complete DSP Analysis via existing full analysis route, seven research modes, capability-gated future modes, cleaner composer, five investor navigation sections and separate administration. No route removal or financial formula changes reported. Targeted 93/93 tests across ten suites (includes G01A tests); 15 new conversational tests, zero lint errors in scope. Full local TypeScript check still fails on previewMode.ts TS2551; no real browser acceptance. These are reported results, not independently executed.
- [ ] Handover: obtain actual DSP-G05A-C01A-conversational-workspace.zip (reported 55,201 bytes; SHA-256 b5c5c2dee5a1a6fc4666cd15678f77898738b7cbc55cf1866dabaf463937828e) and separate DSP-G01-security-fixes.zip. G01A checksum strings differ between the G00 report and later handover; recompute on actual bytes, do not trust copied hashes. Verify manifests, patch scope, exact baseline 1aa7ac6f230dd4953fc49962c96036f69d1cf78a, no preview files, no credentials, no new dependencies or silent methodology changes.
- [ ] Independently review mode semantics/capability gating (a named memo mode alone does not establish deep research), security-context switching, CSRF/session isolation, direct route RBAC (not just menu visibility), secure exports and original DSP full-analysis routing. Run clean complete build, typecheck, regression and actual desktop/mobile browser tests, including CSP print tests. Preserve rollback and apply only accepted scoped patches. Reported dev-server failure remains unverified/resolution not established by targeted tests.
- [ ] G05B structured report blocks follow integration and typed backend contract review; R08M-14 backend acceptance remains immediate parallel priority. No production deployment or removal of old routes authorized by this checkpoint.
GitHub branch compared with Gemini baseline 1aa7ac6f: identical immediately before this documentation update; neither handover patch was present.

## G00B — authenticated StockPrompt screenshot benchmark / G05B refinement (2026-12-15)
Owner-provided screenshots now establish the observed logged-in UI: collapsible conversation history, new conversation icon, compact Home/Stock analysis/Watchlist navigation, central multiline composer with Fast/Thinking and attachment/voice controls, seven prompt-category tabs and example cards, progress panel with elapsed time/step count/stop control, in-chat score/price/trend/risk/catalyst summary and thesis/factor tables/shareholding chart, dedicated rules-based stock search/horizon/report page, watchlist search and empty-state performance/benchmark/capacity tiles, account/credit footer. Observed UI does not establish working voice/upload, exact scoring or orchestration, billing internals, or financial accuracy.
- [ ] G05B: adopt compact conversation-first shell and persistent non-obscuring composer, retain five-section information architecture but prioritize Research, Complete DSP Analysis and Watchlist shortcuts; keep Portfolio/Saved/Account accessible; reuse existing shell and C01 candidate rather than duplicate. Use original DSP navy/gold theme, mobile drawer, stable language preference, reduced-motion and accessible focus. Do not hardcode competitor identity, sample prices, scores or account balances.
- [ ] C02/C03: quick vs deeper research only with verified distinct backend execution; no memo-as-deep claim; real progress/stop semantics; canonical security resolution. Preserve explicit Complete DSP Analysis shortcut to existing full /analysis workflow.
- [ ] C09/G04: thesis-first compact summary plus expandable original DSP scorecard, asset-appropriate valuation, risk/committee, technicals separate, financial tables, ownership charts and exact sources. Use typed validated report blocks; lazy-load existing chart library; sticky composer must not cover content or focus; safe exports and eligibility gates remain.
- [ ] C12/C15: watchlist thesis and baseline-date returns/benchmark with honest empty states; show credits/entitlements only when backed by real authorized contract; no fake billing, unverified alerts or trading actions.
- [ ] C14/C17: language choice and IME support; optional voice/attachments only when real secure capability available; responsive checks 320/390/768/1440 CSS px, keyboard/focus, WCAG 2.2 AA, measured Core Web Vitals and bundle budget (LCP <=2.5s, INP <=200ms, CLS <=0.1 at 75th percentile as field targets, not observed measurements).
Frontend acceptance candidate of 22 files prepared on VPS per owner logs; test blocked by RAM guard, full acceptance remains pending. Prefer AI Studio for UI work and isolated GitHub CI for builds, but verify actual repo/branch and scoped sync before pushing; Google's current Build docs describe two-way sync, branch-specific support in owner's workspace unverified. No production or backend changes in this screenshot review. G01A/G05A acceptance and R08M-14 remain prior gates.
