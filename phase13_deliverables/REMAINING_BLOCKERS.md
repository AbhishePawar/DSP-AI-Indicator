# DSP AI Indicator — Phase 13 Remaining Blockers & Production Gaps

Strict honesty audit of what remains outside the Google AI Studio offline convergence workspace and must be completed by an authorized operator in staging/production:

1. **Live Production VPS FastAPI Reachability (`DSP_PYTHON_BACKEND_URL`)**:
   - No live Python FastAPI backend URL or bearer token is configured inside the Google AI Studio sandbox. Consequently, `phase13_status` reports `PYTHON_BACKEND_UNAVAILABLE` and `python_authority_verified: false` until `DSP_PYTHON_BACKEND_URL` and `DSP_PYTHON_BACKEND_TOKEN` point to a live staging/production FastAPI instance.
2. **Production Docker Image Dependency Verification**:
   - The 112-file source export omits core Docker-installed packages (`core.exceptions`, `contracts._validation`, `contracts.exceptions`, `data_engine.cache`, `fastapi`, `pydantic`, `pypdf`, and internal scoring/valuation packages `valuation`, `business_quality`, `financial_strength`, `economic_moat`, `investment_committee`, `investment_recommendation`).
   - Run `scripts/docker_isolated_verify.sh` on the VPS against the real `dsp-production-api-1` image ID (network-disabled, zero live volumes) to validate full imports without local export shims.
3. **Live PostgreSQL Migration Execution & Real Human-Reviewed Filings**:
   - Migrations `0001_durable_financial_evidence.sql` and `0002_phase13_governed_authority_and_quota.sql` have been verified structurally and exercised via SQLite transactional concurrency tests, but have NOT been executed against production PostgreSQL.
   - No live issuer PDFs have been downloaded, SHA-256 verified, and signed off by an authorized human governance reviewer in production yet. Valuation remains intentionally fail-closed until at least one human-approved `dsp_governed_releases` row exists per NSE equity.
4. **26 Disconnected / 2 Configuration-Blocked Agents in 68-Agent Registry**:
   - In the offline TCS verification run, `40/68` agents are `Runtime verified`, `26/68` are `Implemented but disconnected` (sector-specific bank/NBFC/REIT/InvIT/mutual-fund specialists and standalone ops agents not invoked by an IT-equity run), and `2/68` are `Configuration blocked` (awaiting live Python FastAPI / external provider keys).
5. **Non-Operating Equity Subtypes & Multi-Market Scope**:
   - Per VPS V2 rules, `data_engine/indianapi_reviewed.py` strictly covers NSE INR operating equities (`TCS`, `INFY`, `ASIANPAINT`, `KPIGREEN`, plus `VBL` when `DSP_INDIANAPI_OTHER_FISCAL_YEARS=true`). Banks (`HDFCBANK`), NBFCs (`BAJFINANCE`), InvITs (`PGINVIT`), REITs (`MINDSPACE`), AMFI funds (`120716`), and US equities (`AAPL`) have scalable discovery policies registered, and require dedicated subtype valuation adapters before granting `valuation_permitted=True`.
