# DSP AI Indicator — Phase 13 Safe Rollback Instructions

> **Non-Destructive Policy**: No production deployment or database mutation has been executed by Phase 13. Use this procedure if rolling back after a future operator-approved staging/production rollout.

## 1. Python FastAPI Rollback
1. Restore the previous container image tag (`DSP_PREVIOUS_IMAGE_TAG`) in Docker Compose without altering PostgreSQL volumes.
2. Disable the reviewed IndiaAPI valuation provider flag if reverting provider routing:
   - Set `DSP_INVESTMENT_DATA_PROVIDER=upstox` (or `http`/`auto` per prior snapshot).
   - Keep `DSP_INDIANAPI_OTHER_FISCAL_YEARS=false`.
3. Verify `/api/v1/health`, `/api/v1/version`, and `/api/v1/capabilities` return HTTP `200`.

## 2. Next.js Web Tier Rollback
1. Restore previous `DSP_PREVIOUS_IMAGE_TAG_WEB` image tag.
2. Remove `DSP_PYTHON_BACKEND_TOKEN` if reverting to prior bridge version.
3. Confirm `/api/v1/health` returns HTTP `200` and unauthenticated `/api/v1/admin/*` returns HTTP `403`.

## 3. PostgreSQL Migration Rollback (Strictly Additive & Safe)
- Migration `0002_phase13_governed_authority_and_quota.sql` only creates 6 new `dsp_governed_*` / `dsp_api_quota_reservations` / `dsp_issuer_document_policies` tables.
- To roll back migration `0002` cleanly without touching any existing production or `0001` tables:
  ```bash
  psql "$DSP_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0002_phase13_governed_authority_and_quota_rollback.sql
  ```
- To roll back migration `0001` (only if `0001` was newly applied and holds no retained production audit rows):
  ```bash
  psql "$DSP_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0001_durable_financial_evidence_rollback.sql
  ```
