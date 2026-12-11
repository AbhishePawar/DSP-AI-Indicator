# R08 hybrid financial research

Base: 7354e804. VPS R07E changes are not yet committed to this branch; integrate separately without overwriting the working tree.

## Delivery gates
- R08A: provider-neutral candidate planning and collection, canonical asset classes and subtype routing (initial code and tests).
- R08B: OpenAI and Gemini adapters using supported APIs, existing credential management, independent fallback, timeouts and per-provider cost limits.
- R08C: structured document extraction, exact source location, issuer/period/currency/unit/accounting basis verification.
- R08D: missing *verified* field recovery; candidate availability alone is insufficient. Cross-check material metrics even if already supplied.
- R08E/F: GOV-001 source eligibility, field-level provenance and reconciliation, no silent averaging, no unsupported valuation.
- R08G: PostgreSQL job and verified evidence cache, AWS private evidence objects, budgets, freshness, tenant isolation and retention policies.
- R08H: canonical resolver and methodology dispatch for all supported asset classes; classify banks, NBFCs, REITs and InvITs using verified subtype metadata.
- R08I: authenticated API, progress UI, admin provider configuration and health, secrets server-side only.
- R08J: offline regression, diversified real-source acceptance, staged release and rollback.

Provider responses are unverified candidates, not permission to fetch, publish or value. Preserve source access policy, SSRF protection, identity ambiguity gates and research-only boundaries. Upstox is optional. No mandatory single AI provider. R08A does not yet implement real adapters, verification, persistent jobs, caching or API wiring. No production activation until all relevant gates pass.
