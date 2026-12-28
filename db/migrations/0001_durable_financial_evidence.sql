-- ============================================================================
-- DSP AI Indicator — Phase 6 Durable Financial Evidence Storage Migration
-- Migration ID: 0001_durable_financial_evidence
-- Target RDBMS: PostgreSQL 15+
-- Governance:
--   - Separate durable storage for authorized historical financial evidence
--     (distinct from the temporary <=24h reviewed_document_cache).
--   - Preserves BOTH original raw values and normalized canonical values.
--   - Enforces explicit retention_policy and access_policy metadata.
--   - Non-destructive & idempotent (CREATE TABLE IF NOT EXISTS).
--   - Never deletes existing database records.
-- ============================================================================

BEGIN;

-- 1. Security Master
CREATE TABLE IF NOT EXISTS dsp_security_master (
  security_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  symbol                VARCHAR(32) NOT NULL,
  exchange              VARCHAR(32) NOT NULL,
  isin                  VARCHAR(24),
  asset_class           VARCHAR(32) NOT NULL,
  sector                VARCHAR(128),
  industry              VARCHAR(128),
  reporting_currency    VARCHAR(8) NOT NULL DEFAULT 'INR',
  active                BOOLEAN NOT NULL DEFAULT TRUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (symbol, exchange)
);

-- 2. Issuer Identity
CREATE TABLE IF NOT EXISTS dsp_issuer_identity (
  issuer_id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  security_id           UUID NOT NULL REFERENCES dsp_security_master(security_id),
  legal_name            VARCHAR(256) NOT NULL,
  aliases_json          JSONB NOT NULL DEFAULT '[]'::jsonb,
  nse_code              VARCHAR(32),
  bse_code              VARCHAR(32),
  cik                   VARCHAR(32),
  amfi_scheme_code      VARCHAR(32),
  official_ir_domain    VARCHAR(256),
  verified_at           TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Source Provenance (with retention & licensing boundaries)
CREATE TABLE IF NOT EXISTS dsp_source_provenance (
  provenance_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id           VARCHAR(64) NOT NULL,
  source_category       VARCHAR(64) NOT NULL,
  source_url            TEXT,
  licensing_permitted   BOOLEAN NOT NULL DEFAULT FALSE,
  robots_compliant      BOOLEAN NOT NULL DEFAULT FALSE,
  retention_policy      VARCHAR(64) NOT NULL DEFAULT 'temporary_24h_cache',
  max_retention_hours   INTEGER NOT NULL DEFAULT 24,
  access_policy         VARCHAR(64) NOT NULL DEFAULT 'internal_research_only',
  retrieved_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at            TIMESTAMPTZ
);

-- 4. Financial Documents (Durable permitted filing metadata)
CREATE TABLE IF NOT EXISTS dsp_financial_documents (
  document_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  security_id           UUID NOT NULL REFERENCES dsp_security_master(security_id),
  provenance_id         UUID NOT NULL REFERENCES dsp_source_provenance(provenance_id),
  document_type         VARCHAR(64) NOT NULL,
  title                 TEXT NOT NULL,
  filing_date           DATE,
  financial_period      VARCHAR(32) NOT NULL,
  period_type           VARCHAR(16) NOT NULL CHECK (period_type IN ('annual', 'quarterly', 'ttm')),
  consolidation_basis   VARCHAR(16) NOT NULL CHECK (consolidation_basis IN ('consolidated', 'standalone')),
  accounting_basis      VARCHAR(32) NOT NULL,
  reporting_currency    VARCHAR(8) NOT NULL,
  unit_scale            VARCHAR(32) NOT NULL,
  object_storage_uri    TEXT,
  retention_policy      VARCHAR(64) NOT NULL DEFAULT 'durable_permitted_filing',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Document Versions (Immutable SHA-256 checksummed revisions)
CREATE TABLE IF NOT EXISTS dsp_document_versions (
  version_id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id           UUID NOT NULL REFERENCES dsp_financial_documents(document_id),
  version_number        INTEGER NOT NULL DEFAULT 1,
  sha256_checksum       CHAR(64) NOT NULL,
  content_type          VARCHAR(128) NOT NULL,
  byte_size             BIGINT NOT NULL CHECK (byte_size > 0),
  page_count            INTEGER,
  retrieved_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (document_id, sha256_checksum)
);

-- 6. Financial Statement Periods (Strict annual/quarterly/TTM & consolidated/standalone separation)
CREATE TABLE IF NOT EXISTS dsp_financial_statement_periods (
  period_id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  security_id           UUID NOT NULL REFERENCES dsp_security_master(security_id),
  period_label          VARCHAR(32) NOT NULL,
  period_type           VARCHAR(16) NOT NULL CHECK (period_type IN ('annual', 'quarterly', 'ttm')),
  period_start          DATE,
  period_end            DATE NOT NULL,
  duration_months       INTEGER NOT NULL CHECK (duration_months IN (3, 6, 9, 12)),
  consolidation_basis   VARCHAR(16) NOT NULL CHECK (consolidation_basis IN ('consolidated', 'standalone')),
  accounting_basis      VARCHAR(32) NOT NULL,
  reporting_currency    VARCHAR(8) NOT NULL,
  unit_scale            VARCHAR(32) NOT NULL,
  restated              BOOLEAN NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (security_id, period_end, period_type, consolidation_basis, restated)
);

-- 7. Financial Observations (Preserves original raw + normalized values, never coerces NULL to 0)
CREATE TABLE IF NOT EXISTS dsp_financial_observations (
  observation_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  security_id           UUID NOT NULL REFERENCES dsp_security_master(security_id),
  period_id             UUID NOT NULL REFERENCES dsp_financial_statement_periods(period_id),
  document_version_id   UUID REFERENCES dsp_document_versions(version_id),
  provenance_id         UUID NOT NULL REFERENCES dsp_source_provenance(provenance_id),
  canonical_metric_key  VARCHAR(64) NOT NULL,
  original_metric_label VARCHAR(128) NOT NULL,
  original_value        NUMERIC(24, 6),
  original_unit_scale   VARCHAR(32) NOT NULL,
  normalized_value      NUMERIC(24, 6),
  normalized_unit_scale VARCHAR(32) NOT NULL,
  extraction_method     VARCHAR(32) NOT NULL,
  ocr_uncertain         BOOLEAN NOT NULL DEFAULT FALSE,
  quarantined           BOOLEAN NOT NULL DEFAULT FALSE,
  page_number           INTEGER,
  source_snippet        TEXT,
  observed_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Financial Evidence (Governed evidence envelopes)
CREATE TABLE IF NOT EXISTS dsp_financial_evidence (
  evidence_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  security_id           UUID NOT NULL REFERENCES dsp_security_master(security_id),
  period_id             UUID NOT NULL REFERENCES dsp_financial_statement_periods(period_id),
  authority_level       VARCHAR(48) NOT NULL,
  governance_status     VARCHAR(32) NOT NULL CHECK (governance_status IN ('pending_review', 'approved', 'rejected', 'revoked')),
  allow_internal        BOOLEAN NOT NULL DEFAULT TRUE,
  allow_calculation     BOOLEAN NOT NULL DEFAULT FALSE,
  allow_customer_view   BOOLEAN NOT NULL DEFAULT FALSE,
  allow_valuation       BOOLEAN NOT NULL DEFAULT FALSE,
  allow_recommendation  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Reconciliation Results
CREATE TABLE IF NOT EXISTS dsp_reconciliation_results (
  reconciliation_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  security_id           UUID NOT NULL REFERENCES dsp_security_master(security_id),
  period_id             UUID NOT NULL REFERENCES dsp_financial_statement_periods(period_id),
  canonical_metric_key  VARCHAR(64) NOT NULL,
  india_api_value       NUMERIC(24, 6),
  independent_value     NUMERIC(24, 6),
  absolute_difference   NUMERIC(24, 6),
  percentage_difference NUMERIC(12, 4),
  reconciliation_status VARCHAR(32) NOT NULL CHECK (
    reconciliation_status IN (
      'VERIFIED', 'PARTIALLY_VERIFIED', 'CONFLICTING', 'MISSING',
      'STALE', 'REJECTED', 'REVIEW_REQUIRED', 'UNSUPPORTED'
    )
  ),
  explanation           TEXT NOT NULL,
  reconciled_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Verification Approvals (Append-only governed approvals)
CREATE TABLE IF NOT EXISTS dsp_verification_approvals (
  approval_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_id           UUID NOT NULL REFERENCES dsp_financial_evidence(evidence_id),
  reviewer_id           VARCHAR(128) NOT NULL,
  reviewer_email        VARCHAR(256) NOT NULL,
  reviewer_role         VARCHAR(64) NOT NULL,
  decision              VARCHAR(16) NOT NULL CHECK (decision IN ('approved', 'rejected')),
  rationale             TEXT NOT NULL,
  decided_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Verification Revocations (Append-only revocations)
CREATE TABLE IF NOT EXISTS dsp_verification_revocations (
  revocation_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  approval_id           UUID NOT NULL REFERENCES dsp_verification_approvals(approval_id),
  evidence_id           UUID NOT NULL REFERENCES dsp_financial_evidence(evidence_id),
  revoked_by_id         VARCHAR(128) NOT NULL,
  revoked_by_email      VARCHAR(256) NOT NULL,
  rationale             TEXT NOT NULL,
  revoked_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Market Quotes (Subject to provider retention limits)
CREATE TABLE IF NOT EXISTS dsp_market_quotes (
  quote_id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  security_id           UUID NOT NULL REFERENCES dsp_security_master(security_id),
  provenance_id         UUID NOT NULL REFERENCES dsp_source_provenance(provenance_id),
  price                 NUMERIC(18, 4),
  currency              VARCHAR(8) NOT NULL,
  week_52_high          NUMERIC(18, 4),
  week_52_low           NUMERIC(18, 4),
  observed_at           TIMESTAMPTZ NOT NULL,
  expires_at            TIMESTAMPTZ NOT NULL
);

-- 13. Historical Financial Metrics
CREATE TABLE IF NOT EXISTS dsp_historical_financial_metrics (
  metric_row_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  security_id           UUID NOT NULL REFERENCES dsp_security_master(security_id),
  period_id             UUID NOT NULL REFERENCES dsp_financial_statement_periods(period_id),
  evidence_id           UUID REFERENCES dsp_financial_evidence(evidence_id),
  metric_name           VARCHAR(64) NOT NULL,
  metric_value          NUMERIC(24, 6),
  calculation_version   VARCHAR(32) NOT NULL,
  computed_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. Valuation Assumptions
CREATE TABLE IF NOT EXISTS dsp_valuation_assumptions (
  assumption_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  security_id           UUID NOT NULL REFERENCES dsp_security_master(security_id),
  analysis_id           VARCHAR(64) NOT NULL,
  model_type            VARCHAR(64) NOT NULL,
  parameter_name        VARCHAR(64) NOT NULL,
  parameter_value       NUMERIC(24, 6),
  source_label          TEXT NOT NULL,
  classification        VARCHAR(32) NOT NULL CHECK (classification IN ('verified', 'estimated', 'provisional', 'unavailable')),
  recorded_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Agent Execution History
CREATE TABLE IF NOT EXISTS dsp_agent_execution_history (
  execution_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id                VARCHAR(64) NOT NULL,
  security_id           UUID REFERENCES dsp_security_master(security_id),
  agent_code            VARCHAR(16) NOT NULL,
  agent_id              VARCHAR(128) NOT NULL,
  status                VARCHAR(32) NOT NULL,
  provider_used         VARCHAR(128),
  elapsed_ms            INTEGER NOT NULL DEFAULT 0,
  llm_calls_used        INTEGER NOT NULL DEFAULT 0,
  http_calls_used       INTEGER NOT NULL DEFAULT 0,
  failure_reason        TEXT,
  executed_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. API Consumption (Account-wide non-process-local quota ledger)
CREATE TABLE IF NOT EXISTS dsp_api_consumption (
  consumption_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id           VARCHAR(64) NOT NULL,
  endpoint              VARCHAR(128) NOT NULL,
  symbol                VARCHAR(32),
  credits_consumed      INTEGER NOT NULL DEFAULT 1,
  http_status           INTEGER,
  upstream_limit        INTEGER,
  upstream_remaining    INTEGER,
  usage_day             DATE NOT NULL DEFAULT CURRENT_DATE,
  usage_month           CHAR(7) NOT NULL,
  recorded_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Research Reports
CREATE TABLE IF NOT EXISTS dsp_research_reports (
  report_id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id           VARCHAR(64) NOT NULL UNIQUE,
  security_id           UUID NOT NULL REFERENCES dsp_security_master(security_id),
  pipeline_version      VARCHAR(64) NOT NULL,
  execution_layer       VARCHAR(64) NOT NULL,
  overall_dsp_score     NUMERIC(6, 2),
  reconciliation_status VARCHAR(32) NOT NULL,
  section_matrix_json   JSONB NOT NULL,
  report_payload_json   JSONB NOT NULL,
  generated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Performance indexes for audit, quota tracking, and security diagnostics
CREATE INDEX IF NOT EXISTS idx_dsp_api_consumption_provider_day
  ON dsp_api_consumption (provider_id, usage_day);
CREATE INDEX IF NOT EXISTS idx_dsp_api_consumption_provider_month
  ON dsp_api_consumption (provider_id, usage_month);
CREATE INDEX IF NOT EXISTS idx_dsp_financial_observations_sec_period
  ON dsp_financial_observations (security_id, period_id, canonical_metric_key);
CREATE INDEX IF NOT EXISTS idx_dsp_reconciliation_sec_status
  ON dsp_reconciliation_results (security_id, reconciliation_status);
CREATE INDEX IF NOT EXISTS idx_dsp_agent_exec_run
  ON dsp_agent_execution_history (run_id, agent_code);

COMMIT;
