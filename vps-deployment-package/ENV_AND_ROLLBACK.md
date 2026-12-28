# DSP AI Indicator — Environment Variables, Migration & Rollback Runbook

## 1. Unified Environment Variables (Server-Side Only — Never Expose to Browser)

| Variable | Scope | Purpose | Default / Safe Value |
| --- | --- | --- | --- |
| `DSP_INDIANAPI_API_KEY` / `INDIANAPI_API_KEY` | Python & Next.js | Primary Indian stock financial provider key (`stock.indianapi.in`) | _(secret — configure in environment vault)_ |
| `DSP_INDIANAPI_HOST` / `INDIANAPI_BASE_URL` | Python & Next.js | Upstream IndiaAPI host/origin | `stock.indianapi.in` / `https://stock.indianapi.in` |
| `DSP_INDIANAPI_ENABLED` | Python & Next.js | Explicit provider toggle | `true` |
| `DSP_INDIANAPI_ACCESS_AUTHORIZED` | Python & Next.js | Explicit provider access authorization flag | `true` |
| `INDIANAPI_PLAN_TIER` | Next.js | Free/Starter/Pro/Enterprise budget profile (`auto_upgrade_allowed=false`) | `free` |
| `INDIANAPI_DAILY_CREDIT_LIMIT` | Next.js | Daily spending cap | `50` |
| `INDIANAPI_MONTHLY_CREDIT_LIMIT` | Next.js | Monthly spending cap | `500` |
| `DSP_PYTHON_BACKEND_URL` | Next.js | Authenticated Python FastAPI microservice origin | _(unset until VPS endpoint authorized)_ |
| `DSP_ADMIN_API_TOKEN` | Next.js | Fail-closed server-side admin bearer token (`>= 16` chars) | _(secret — configure in environment vault)_ |
| `DSP_DATABASE_URL` | Python & Next.js | PostgreSQL 15+ connection string for durable evidence tables | _(secret — configure on VPS)_ |

## 2. Applying Durable Financial Evidence Storage Migration (VPS)

Apply ONLY after explicit operator authorization and PostgreSQL backup:

```bash
psql "$DSP_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0001_durable_financial_evidence.sql
```

This creates all 17 durable tables (`dsp_security_master` through `dsp_research_reports`) using idempotent `CREATE TABLE IF NOT EXISTS` statements without modifying or deleting existing tables or records.

## 3. Rollback Procedure

1. **Application Rollback**: Revert to the previous Docker image tag (`DSP_PREVIOUS_IMAGE_TAG` / `DSP_PREVIOUS_IMAGE_TAG_WEB`) via `docker compose up -d`.
2. **Database Rollback (only before live governed approvals are recorded)**:
   ```bash
   psql "$DSP_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0001_durable_financial_evidence_rollback.sql
   ```
3. **IndiaAPI Emergency Kill-Switch**: Set `DSP_INDIANAPI_ENABLED=false` to immediately halt IndiaAPI credit spend and route to secondary fallback providers without code changes.
