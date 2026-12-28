# DSP AI Indicator — Phase 13 Production Deployment Readiness Checklist

> **Reminder**: Do NOT deploy directly to production without completing every gate in staging first.

- [ ] **1. Verify Archive Integrity**: Run `sha256sum -c SHA256SUMS.txt` on the extracted handover archive.
- [ ] **2. Run Offline Combined Verification**: Execute `bash scripts/combined_verify.sh` and confirm 109/109 automated checks pass (0 IndiaAPI credits spent).
- [ ] **3. Run Isolated Docker Image Verification on VPS**: Execute `bash scripts/docker_isolated_verify.sh` against the `dsp-production-api-1` image ID (network-disabled, read-only baseline check, zero live volumes).
- [ ] **4. Apply Additive PostgreSQL Migrations in Staging**:
  - Apply `db/migrations/0001_durable_financial_evidence.sql`
  - Apply `db/migrations/0002_phase13_governed_authority_and_quota.sql`
  - Verify existing production tables and rows are untouched.
- [ ] **5. Wire `DatabaseBackedAuthority` in Server Bootstrap**:
  - Construct `build_governed_reviewer(app.state.api.infrastructure.database)` at server startup and pass to `data_engine.indianapi_reviewed.install_reviewed_provider(reviewer)`.
  - Never expose any route or env var that injects a reviewer or bypasses `DatabaseBackedAuthority`.
- [ ] **6. Configure Secrets in Vault / Staging `.env` (Never in Git)**:
  - Set `DSP_PYTHON_BACKEND_URL`, `DSP_PYTHON_BACKEND_TOKEN`, `DSP_ADMIN_API_TOKEN`, `DSP_INDIANAPI_API_KEY`.
  - Keep `INDIANAPI_PLAN_TIER=free`, `INDIANAPI_DAILY_CREDIT_LIMIT=50`, `INDIANAPI_MONTHLY_CREDIT_LIMIT=500`, `DSP_INDIANAPI_OTHER_FISCAL_YEARS=false` (unless opting in for Dec-FY equities like VBL).
- [ ] **7. Perform Controlled Staging Smoke Test (TCS)**:
  - Verify unauthenticated `/api/v1/admin/*` returns HTTP `403`.
  - Verify `GET /api/v1/health` reports `PYTHON_BACKEND_CONNECTED`.
  - Verify pending release blocks valuation (`VALUATION_BLOCKED`), approved release allows valuation, and immediate revocation re-blocks valuation on the very next request.
- [ ] **8. Confirm Rollback Readiness**: Verify backup snapshot + `SAFE_ROLLBACK_INSTRUCTIONS.md` tested in staging before any production promotion.
