-- ============================================================================
-- DSP AI Indicator — Rollback for 0001_durable_financial_evidence.sql
-- WARNING: Execute ONLY under explicit operator authorization during staged
-- rollback before live governed approvals exist.
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS dsp_research_reports;
DROP TABLE IF EXISTS dsp_api_consumption;
DROP TABLE IF EXISTS dsp_agent_execution_history;
DROP TABLE IF EXISTS dsp_valuation_assumptions;
DROP TABLE IF EXISTS dsp_historical_financial_metrics;
DROP TABLE IF EXISTS dsp_market_quotes;
DROP TABLE IF EXISTS dsp_verification_revocations;
DROP TABLE IF EXISTS dsp_verification_approvals;
DROP TABLE IF EXISTS dsp_reconciliation_results;
DROP TABLE IF EXISTS dsp_financial_evidence;
DROP TABLE IF EXISTS dsp_financial_observations;
DROP TABLE IF EXISTS dsp_financial_statement_periods;
DROP TABLE IF EXISTS dsp_document_versions;
DROP TABLE IF EXISTS dsp_financial_documents;
DROP TABLE IF EXISTS dsp_source_provenance;
DROP TABLE IF EXISTS dsp_issuer_identity;
DROP TABLE IF EXISTS dsp_security_master;

COMMIT;
