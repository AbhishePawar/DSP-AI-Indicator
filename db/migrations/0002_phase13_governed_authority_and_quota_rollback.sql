-- ============================================================================
-- DSP AI Indicator — Phase 13 SAFE Non-Destructive Rollback Plan
-- Migration ID: 0002_phase13_governed_authority_and_quota_rollback
-- Governance:
--   - Drops ONLY the 6 additive Phase 13 tables in strict FK dependency order.
--   - Preserves ALL existing production tables and 0001 durable evidence tables.
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS dsp_issuer_document_policies;
DROP TABLE IF EXISTS dsp_api_quota_reservations;
DROP TABLE IF EXISTS dsp_governed_release_revocations;
DROP TABLE IF EXISTS dsp_governed_evidence_records;
DROP TABLE IF EXISTS dsp_governed_filings;
DROP TABLE IF EXISTS dsp_governed_releases;

COMMIT;
