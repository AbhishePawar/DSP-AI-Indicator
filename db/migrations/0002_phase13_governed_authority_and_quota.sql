-- ============================================================================
-- DSP AI Indicator — Phase 13 Governed Authority & Transactional Quota Migration
-- Migration ID: 0002_phase13_governed_authority_and_quota
-- Target RDBMS: PostgreSQL 15+
-- Depends On: 0001_durable_financial_evidence.sql
-- Governance:
--   - Additive & idempotent (CREATE TABLE IF NOT EXISTS).
--   - Never drops, alters, or deletes existing production tables or rows.
--   - Supports exact V2 GovernedReviewer / Authority Release & Filing contracts,
--     immediate append-only revocations, and multi-worker transactional quota.
-- ============================================================================

BEGIN;

-- 1. Governed Independent Releases (Server-owned Authority persistence for V2 Release)
CREATE TABLE IF NOT EXISTS dsp_governed_releases (
  release_id            VARCHAR(64) PRIMARY KEY,
  symbol                VARCHAR(32) NOT NULL,
  isin                  VARCHAR(24) NOT NULL,
  exchange              VARCHAR(16) NOT NULL,
  currency              VARCHAR(8) NOT NULL,
  snapshot_sha256       CHAR(64) NOT NULL,
  accounting_basis      VARCHAR(24) NOT NULL CHECK (accounting_basis IN ('consolidated', 'standalone')),
  price_decimal         VARCHAR(48) NOT NULL,
  quote_time            TIMESTAMPTZ NOT NULL,
  quote_hash            CHAR(64) NOT NULL,
  expires_at            TIMESTAMPTZ NOT NULL,
  identity_verified     BOOLEAN NOT NULL DEFAULT FALSE,
  quote_verified        BOOLEAN NOT NULL DEFAULT FALSE,
  valuation_permitted   BOOLEAN NOT NULL DEFAULT FALSE,
  semantics_verified    BOOLEAN NOT NULL DEFAULT FALSE,
  governance_status     VARCHAR(24) NOT NULL DEFAULT 'pending_review'
    CHECK (governance_status IN ('pending_review', 'approved', 'rejected', 'revoked')),
  reviewer_id           VARCHAR(128),
  reviewer_email        VARCHAR(256),
  rationale             TEXT NOT NULL DEFAULT '',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Governed Filings (Exact V2 Filing context linked to a Release)
CREATE TABLE IF NOT EXISTS dsp_governed_filings (
  filing_id             VARCHAR(64) PRIMARY KEY,
  release_id            VARCHAR(64) NOT NULL REFERENCES dsp_governed_releases(release_id),
  period_start          DATE NOT NULL,
  period_end            DATE NOT NULL,
  fiscal_year           INTEGER NOT NULL,
  filed_date            DATE NOT NULL,
  document_sha256       CHAR(64) NOT NULL,
  money_scale           INTEGER NOT NULL,
  share_scale           INTEGER NOT NULL,
  revenue_key           VARCHAR(64) NOT NULL,
  restated              BOOLEAN NOT NULL DEFAULT FALSE,
  source_url            TEXT NOT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Governed Evidence Records (Stores ALL ResearchEvidenceRecord rows including conflicts)
CREATE TABLE IF NOT EXISTS dsp_governed_evidence_records (
  record_pk             VARCHAR(96) PRIMARY KEY,
  filing_id             VARCHAR(64) NOT NULL REFERENCES dsp_governed_filings(filing_id),
  evidence_id           VARCHAR(128) NOT NULL,
  ticker                VARCHAR(32) NOT NULL,
  claim                 TEXT NOT NULL,
  status                VARCHAR(24) NOT NULL,
  freshness             VARCHAR(24) NOT NULL,
  source_tier           VARCHAR(24) NOT NULL,
  source_name           VARCHAR(128) NOT NULL,
  provider              VARCHAR(128) NOT NULL,
  publisher             VARCHAR(256) NOT NULL DEFAULT '',
  retrieved_at          VARCHAR(64) NOT NULL,
  published_at          VARCHAR(64) NOT NULL,
  effective_period      VARCHAR(32) NOT NULL,
  document_id           VARCHAR(128),
  canonical_url         TEXT NOT NULL,
  original_url          TEXT NOT NULL,
  content_hash          CHAR(64) NOT NULL,
  metric_name           VARCHAR(64) NOT NULL,
  metric_value          DOUBLE PRECISION,
  units                 VARCHAR(32) NOT NULL,
  raw_excerpt           TEXT NOT NULL,
  document_location     VARCHAR(256),
  rejection_reason      TEXT,
  corroborated_by_json  TEXT NOT NULL DEFAULT '[]',
  conflicts_with_json   TEXT NOT NULL DEFAULT '[]',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Append-Only Release Revocations (Checked on EVERY Authority.lookup for immediate effect)
CREATE TABLE IF NOT EXISTS dsp_governed_release_revocations (
  revocation_id         VARCHAR(64) PRIMARY KEY,
  release_id            VARCHAR(64) NOT NULL REFERENCES dsp_governed_releases(release_id),
  revoked_by_id         VARCHAR(128) NOT NULL,
  revoked_by_email      VARCHAR(256) NOT NULL,
  rationale             TEXT NOT NULL,
  revoked_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Transactional Multi-Worker API Quota Reservations (Prevents free-plan races & duplicates)
CREATE TABLE IF NOT EXISTS dsp_api_quota_reservations (
  reservation_id        VARCHAR(64) PRIMARY KEY,
  idempotency_key       VARCHAR(128) NOT NULL UNIQUE,
  provider_id           VARCHAR(64) NOT NULL,
  endpoint              VARCHAR(128) NOT NULL,
  symbol                VARCHAR(32) NOT NULL,
  credits_reserved      INTEGER NOT NULL DEFAULT 1 CHECK (credits_reserved > 0),
  usage_day             CHAR(10) NOT NULL,
  usage_month           CHAR(7) NOT NULL,
  reservation_status    VARCHAR(16) NOT NULL DEFAULT 'reserved'
    CHECK (reservation_status IN ('reserved', 'committed', 'released')),
  worker_id             VARCHAR(128) NOT NULL,
  http_status           INTEGER,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Scalable Server-Owned Issuer Document Policies (Official IR / Regulatory / Rating allowlist)
CREATE TABLE IF NOT EXISTS dsp_issuer_document_policies (
  policy_id             VARCHAR(64) PRIMARY KEY,
  symbol                VARCHAR(32) NOT NULL,
  exchange              VARCHAR(16) NOT NULL,
  isin                  VARCHAR(24) NOT NULL,
  asset_class           VARCHAR(24) NOT NULL,
  subtype               VARCHAR(24),
  legal_name            VARCHAR(256) NOT NULL,
  approved_hosts_json   TEXT NOT NULL,
  allowed_prefixes_json TEXT NOT NULL,
  source_categories_json TEXT NOT NULL,
  fiscal_year_end_month INTEGER NOT NULL DEFAULT 3 CHECK (fiscal_year_end_month BETWEEN 1 AND 12),
  review_reference      VARCHAR(256) NOT NULL,
  active                BOOLEAN NOT NULL DEFAULT TRUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (symbol, exchange, isin)
);

CREATE INDEX IF NOT EXISTS idx_dsp_gov_releases_lookup
  ON dsp_governed_releases (symbol, isin, snapshot_sha256, governance_status);
CREATE INDEX IF NOT EXISTS idx_dsp_gov_filings_release
  ON dsp_governed_filings (release_id, period_end DESC);
CREATE INDEX IF NOT EXISTS idx_dsp_gov_evidence_filing
  ON dsp_governed_evidence_records (filing_id, metric_name);
CREATE INDEX IF NOT EXISTS idx_dsp_gov_revocations_release
  ON dsp_governed_release_revocations (release_id);
CREATE INDEX IF NOT EXISTS idx_dsp_quota_res_provider_day
  ON dsp_api_quota_reservations (provider_id, usage_day, reservation_status);
CREATE INDEX IF NOT EXISTS idx_dsp_quota_res_provider_month
  ON dsp_api_quota_reservations (provider_id, usage_month, reservation_status);

COMMIT;
