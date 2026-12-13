# R08L — Provider-independent financial data policy

## Decisions
- Reuse fresh, eligible retained evidence before network retrieval.
- Prefer IndianAPI for supported Indian listed-instrument structured data, AMFI for fund NAV, and independently approved official or licensed data sources as appropriate.
- Use permitted public internet sources for necessary missing data, including OpenAI discovery. Discovery is not permission to fetch, retain, redistribute, or authorize financial calculations.
- SEC and World Bank are supplementary sources; they cannot replace incompatible reporting contexts.
- NSE direct/licensed data is deferred until funding is available. Gemini and Upstox are optional and not mandatory for a research request.
- Skip blocked, exhausted or unavailable providers; retain successful results, reconcile conflicts, and return partial coverage instead of fabricating data. Do not circumvent access controls or source terms.

## Staged implementation
The IndianAPI acquisition client allows fixed vendor hosts and reviewed endpoint types, refuses redirects, bounds response size, and records response hash/retrieval time. The staging identity boundary uses this client before existing discovery, returning status only. It never exposes the vendor payload or grants financial verification, valuation, or display authority. The process-local cooldown and request limits are not a distributed quota system.

Flags: DSP_INDIANAPI_ENABLED=true, DSP_INDIANAPI_ACCESS_AUTHORIZED=true, DSP_INDIANAPI_HOST=stock.indianapi.in, DSP_INDIANAPI_API_KEY supplied through protected runtime secrets. The bridge is restricted to test/staging and disabled by default. Never commit keys or live payloads.

## Release gates
1. Merge the tested VPS-local extraction/recovery work without overwriting it with the older remote branch.
2. Run combined regression and live identity matching using approved subscription access. Validate nested financial row semantics, units, reporting dates and accounting basis against primary evidence.
3. Integrate normalized candidates with unified recovery, persistent evidence policy and independent verification. Test fund, ETF, bank, NBFC, REIT, InvIT and debt coverage individually.
4. Verify provider terms for commercial use, retention and public display. Do not expose financial data or enable valuation until corresponding gates pass.
5. Build and smoke-test a separate candidate deployment; use existing deployment/rollback controls and preserve production database volumes. Promote only an accepted candidate.
