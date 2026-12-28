#!/usr/bin/env bash
set -euo pipefail

echo "=== DSP AI Indicator VPS Non-Destructive Verification Runner ==="
python3 -m unittest discover -s "$(dirname "$0")/tests" -v

echo "=== Checking PostgreSQL Migration Syntax Presence ==="
MIGRATION_FILE="$(dirname "$0")/../db/migrations/0001_durable_financial_evidence.sql"
if [ -f "$MIGRATION_FILE" ]; then
  echo "OK: Found durable evidence migration: $MIGRATION_FILE"
else
  echo "ERROR: Missing $MIGRATION_FILE" >&2
  exit 1
fi

echo "=== Verification Complete (No Production State Modified) ==="
