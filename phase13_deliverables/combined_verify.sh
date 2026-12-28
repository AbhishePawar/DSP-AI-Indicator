#!/usr/bin/env bash
# DSP AI Indicator — Phase 13 Combined Offline Verification Script
# Spends 0 live IndiaAPI credits, makes 0 production mutations.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== [1/4] Verifying 112 baseline + 20 v2 source checksums ==="
python3 phase13_backend/scripts/reconstruct_sources.py >/dev/null
echo "OK: 112 baseline + 20 v2 SHA-256 verified."

echo "=== [2/4] Running all 40 existing VPS V2 verification tests ==="
python3 phase13_backend/tests/run_v2_tests.py

echo "=== [3/4] Running Phase 13 convergence & PostgreSQL repository tests ==="
python3 phase13_backend/tests/test_phase13_convergence.py
python3 -m unittest discover -s vps-deployment-package/tests -v

echo "=== [4/4] Running TypeScript Vitest suites (55 tests) ==="
npm run test --workspace=apps/web -- \
  src/lib/server/indiaApiFreePlan.test.ts \
  src/lib/server/phase12Foundation.test.ts \
  src/lib/server/financialPipeline.test.ts \
  src/lib/server/institutionalGovernance.test.ts \
  src/lib/server/__tests__/phase13Convergence.test.ts

echo "=== ALL PHASE 13 VERIFICATION SUITES PASSED (109/109) ==="
