# DSP IndianAPI verification v2

Cumulative staging candidate based on 112 unique Python sources from two VPS exports. All 11 overlapping files matched. Use this package alone. No production deployment or activation is included.

## Run once from the freshly extracted directory

    bash check.sh

First verify.sh uses the image ID of dsp-production-api-1 for an isolated, network-disabled, temporary Docker run. It compares all baseline and overlay hashes before running tests. It mounts no live volumes and supplies no production credentials. A mismatch stops the check. If successful, check-routes.py runs in a separate Python process inside the existing API container with bytecode writes disabled. It parses the current route configuration and checks exact TCS FY2026 matches under both accounting bases. It never calls the document collector. It prints counts and match status only. The script does not query cached documents. NO MATCH concerns this route provider only. A match establishes neither PDF access nor accuracy.

## Changes

* Cumulative adapter changes keep previous provider choices and the INR trading hint for Indian venues. The reviewed adapter is restricted to NSE INR operating equities. The global provider setting is unsuitable for a mixed-market rollout.
* GovernedReviewer consumes a trusted, independently authorized Release. Each filing requires contextual, current, verified primary ResearchEvidenceRecord entries for nine metrics, covering revenue, net income, assets, equity, liabilities, operating and investing cash flows, gross capital expenditure and outstanding shares. These are minimum adapter inputs. A full valuation can require additional inputs.
* An adapter-specific request includes investing cash flow without altering the global research checklist. Research names net_profit, equity, capital_expenditure and outstanding_shares are checked against the corresponding valuation fields only after the authority confirms accounting semantics. Fixed asset purchases alone cannot establish total capital expenditure. Weighted shares cannot stand in for outstanding shares.
* Each filing must have its own reviewed scope, units, publication date, hash and independently reconciled amounts. A separate confirmed quote and identity are mandatory. The adapter checks revocation on reuse and rejects mixed snapshot hashes in authenticated valuation. It grants no display or recommendation permissions.
* The optional DSP_INDIANAPI_OTHER_FISCAL_YEARS setting extends the internal recovery window to other complete twelve-month calendars ending at month end. Default stays off to preserve free-plan behavior. This does not add banks, funds or trusts to the valuation adapter.

## Test boundaries

tests.log contains the local run using exported Python modules, synthetic evidence and a simulated release authority. Local tests bypassed the research package initializer because the exports omit top-level data_engine re-exports. Other missing core, contracts and cache dependencies came from the development checkout. The VPS verifier uses installed dependencies and normal package initialization. Loader and fiscal-window tests isolate expressions or functions with AST. No live prices, PDFs, customer requests, report sections or paid requests were tested locally.

## Remaining integration

No trusted production authority or application bootstrap is supplied. An authorized server service must implement Authority.ready, resolve_nse_isin and lookup, enforce issuer identity, subtype, entitlements, provenance, completeness and revocation, and supply all conflicting records. The vendor response, PDF candidates and the simulated authority are never acceptable substitutes. The exported reconciliation function only establishes eligibility for review. The document route is bound to one exact identity, basis and period per entry. A separate verified quote source and applicable permission are required. No automatic switch or subscription upgrade is included.

Keep live configuration unchanged. Before activation in isolated staging, add per-instrument routing, confirm credential and account-wide credit controls, and validate all required history and sector inputs. Test authenticated analysis through to the rendered report. Avoid applying the patch directly to installed packages. repair.patch and overlay are equivalent representations relative to package roots. Tests leave no persistent app changes to roll back.
