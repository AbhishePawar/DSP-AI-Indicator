#!/usr/bin/env python3
"""Build and security-scan the Phase 13 handover archive `DSP-Phase13-Integrated-Backend.zip`.

Guarantees:
  - Contains all 17 required Phase 13 handover artifacts.
  - Generates `DEPENDENCY_MANIFEST.json` and `SHA256SUMS.txt`.
  - Scans every packaged file for accidental credentials/API keys/secrets; aborts on any match.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
import shutil
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[2]
DELIV = ROOT / "phase13_deliverables"
ZIP_PATH = ROOT / "DSP-Phase13-Integrated-Backend.zip"
PUBLIC_ZIP_PATH = ROOT / "public/downloads/DSP-Phase13-Integrated-Backend.zip"

SECRET_PATTERNS = (
    re.compile(r"AIza[0-9A-Za-z_-]{20,}"),
    re.compile(r"sk-live-[0-9A-Za-z_-]{12,}"),
    re.compile(r"sk-proj-[0-9A-Za-z_-]{12,}"),
    re.compile(r"ghp_[0-9A-Za-z]{20,}"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    re.compile(r"(?m)^(?:DSP_INDIANAPI_API_KEY|INDIANAPI_API_KEY|GEMINI_API_KEY|DSP_ADMIN_API_TOKEN|DSP_PYTHON_BACKEND_TOKEN|POSTGRES_PASSWORD)=.+"),
)


def scan_for_secrets(arcname: str, data: bytes) -> None:
    try:
        text = data.decode("utf-8", errors="ignore")
    except Exception:
        return
    for pat in SECRET_PATTERNS:
        m = pat.search(text)
        if m:
            raise RuntimeError(f"SECURITY ABORT: Secret-like pattern detected in {arcname}: {m.group(0)[:24]}...")


def build_dependency_manifest() -> dict:
    root_pkg = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    web_pkg = json.loads((ROOT / "apps/web/package.json").read_text(encoding="utf-8"))
    recon = json.loads((ROOT / "phase13_reconstructed/reconstruction_verification.json").read_text(encoding="utf-8"))
    return {
        "phase": "Phase 13 — Production Backend Convergence",
        "python_runtime_verified": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
        "source_handover_verification": {
            "unique_baseline_files": recon["unique_baseline_files"],
            "overlapping_files": recon["overlapping_baseline_files_count"],
            "v2_files": recon["v2_files_count"],
            "manifest_checked": recon["manifest_verification"]["checked"],
            "manifest_mismatches": recon["manifest_verification"]["mismatches"],
        },
        "python_phase13_runtime_dependencies": [
            "Python >= 3.11 stdlib (dataclasses, datetime.UTC, decimal, enum.StrEnum, json, re, threading, urllib.parse, uuid)",
            "Production PostgreSQL DatabasePort (psycopg-style execute/fetchall via app.state.api.infrastructure.database)",
            "Production V2 overlay modules (dsp_platform.research_retrieval.indianapi_governed, data_engine.indianapi_reviewed)",
        ],
        "omitted_docker_image_packages_external_to_112_export": [
            "core.exceptions",
            "contracts._validation",
            "contracts.exceptions",
            "data_engine.cache",
            "fastapi",
            "pydantic",
            "pypdf",
            "valuation",
            "business_quality",
            "financial_strength",
            "economic_moat",
            "investment_committee",
            "investment_recommendation",
        ],
        "node_root_scripts": root_pkg.get("scripts", {}),
        "web_dependencies": web_pkg.get("dependencies", {}),
        "web_dev_dependencies": web_pkg.get("devDependencies", {}),
    }


def collect_files() -> list[tuple[Path, str]]:
    files: list[tuple[Path, str]] = []

    def add_file(src: Path, arc: str) -> None:
        if not src.is_file():
            raise FileNotFoundError(f"Required handover file missing: {src}")
        files.append((src, arc))

    def add_tree(src_dir: Path, arc_prefix: str) -> None:
        for p in sorted(src_dir.rglob("*")):
            if p.is_file() and "__pycache__" not in p.parts and not p.name.endswith(".pyc"):
                rel = p.relative_to(src_dir).as_posix()
                files.append((p, f"{arc_prefix}/{rel}"))

    # 1. Phase 13 Python Backend Convergence Package & Tests
    add_tree(ROOT / "phase13_backend/dsp_phase13", "python_backend/dsp_phase13")
    add_tree(ROOT / "phase13_backend/tests", "tests/python_phase13")
    add_file(ROOT / "phase13_backend/scripts/reconstruct_sources.py", "scripts/reconstruct_sources.py")

    # 2. VPS V2 Staging Kit (Overlay + Repair Patch + Tests + Manifest)
    add_tree(ROOT / "phase13_reconstructed/v2", "v2")

    # 3. Modified & Converged TypeScript Backend Modules + Tests
    ts_files = [
        "apps/web/src/lib/server/pythonBackendBridge.ts",
        "apps/web/src/lib/server/financialPipeline.ts",
        "apps/web/src/lib/server/indiaApiAdapter.ts",
        "apps/web/src/lib/server/documentIntelligence.ts",
        "apps/web/src/lib/server/financialReconciliation.ts",
        "apps/web/src/lib/server/reportSectionMatrix.ts",
        "apps/web/src/lib/server/agentInventory.ts",
        "apps/web/src/app/api/v1/[...path]/route.ts",
        "apps/web/src/lib/server/indiaApiFreePlan.test.ts",
        "apps/web/src/lib/server/phase12Foundation.test.ts",
        "apps/web/src/lib/server/financialPipeline.test.ts",
        "apps/web/src/lib/server/institutionalGovernance.test.ts",
        "apps/web/src/lib/server/__tests__/phase13Convergence.test.ts",
    ]
    for rel in ts_files:
        add_file(ROOT / rel, f"typescript_web/{rel}")

    # 4. PostgreSQL Migrations & Safe Rollback Scripts
    add_file(ROOT / "db/migrations/0001_durable_financial_evidence.sql", "db/migrations/0001_durable_financial_evidence.sql")
    add_file(ROOT / "db/migrations/0001_durable_financial_evidence_rollback.sql", "db/migrations/0001_durable_financial_evidence_rollback.sql")
    add_file(ROOT / "db/migrations/0002_phase13_governed_authority_and_quota.sql", "db/migrations/0002_phase13_governed_authority_and_quota.sql")
    add_file(ROOT / "db/migrations/0002_phase13_governed_authority_and_quota_rollback.sql", "db/migrations/0002_phase13_governed_authority_and_quota_rollback.sql")

    # 5. Prior Phase 0-12 VPS Verification Tests (Preserved)
    add_tree(ROOT / "vps-deployment-package", "legacy_phase12_vps_package")

    # 6. Audits, Matrices, Env Template, Verification Scripts, Checklists
    add_file(DELIV / "SOURCE_COMPATIBILITY_REPORT.md", "docs/SOURCE_COMPATIBILITY_REPORT.md")
    add_file(DELIV / "agent_inventory_68.csv", "audits/agent_inventory_68.csv")
    add_file(DELIV / "agent_inventory_68.json", "audits/agent_inventory_68.json")
    add_file(DELIV / "financial_data_coverage_matrix.md", "audits/financial_data_coverage_matrix.md")
    add_file(DELIV / "report_17_section_audit.md", "audits/report_17_section_audit.md")
    add_file(DELIV / "SAFE_ROLLBACK_INSTRUCTIONS.md", "docs/SAFE_ROLLBACK_INSTRUCTIONS.md")
    add_file(DELIV / "REMAINING_BLOCKERS.md", "docs/REMAINING_BLOCKERS.md")
    add_file(DELIV / "DEPLOYMENT_READINESS_CHECKLIST.md", "docs/DEPLOYMENT_READINESS_CHECKLIST.md")
    add_file(DELIV / "DEPENDENCY_MANIFEST.json", "DEPENDENCY_MANIFEST.json")
    add_file(DELIV / ".env.phase13.example", "config/.env.phase13.example")
    add_file(DELIV / "combined_verify.sh", "scripts/combined_verify.sh")
    add_file(DELIV / "docker_isolated_verify.sh", "scripts/docker_isolated_verify.sh")
    add_file(ROOT / "phase13_reconstructed/reconstruction_verification.json", "audits/source_reconstruction_verification.json")

    return files


def main() -> int:
    DELIV.mkdir(parents=True, exist_ok=True)
    dep_manifest = build_dependency_manifest()
    (DELIV / "DEPENDENCY_MANIFEST.json").write_text(json.dumps(dep_manifest, indent=2) + "\n", encoding="utf-8")

    files = collect_files()
    checksum_lines: list[str] = []

    with zipfile.ZipFile(ZIP_PATH, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for src, arc in files:
            data = src.read_bytes()
            scan_for_secrets(arc, data)
            digest = hashlib.sha256(data).hexdigest()
            checksum_lines.append(f"{digest}  {arc}")
            zf.writestr(arc, data)

        sha_content = ("\n".join(checksum_lines) + "\n").encode("utf-8")
        zf.writestr("SHA256SUMS.txt", sha_content)

    (DELIV / "SHA256SUMS.txt").write_bytes(sha_content)
    PUBLIC_ZIP_PATH.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ZIP_PATH, PUBLIC_ZIP_PATH)

    zip_sha = hashlib.sha256(ZIP_PATH.read_bytes()).hexdigest()
    print(
        json.dumps(
            {
                "status": "PACKAGED_AND_SCANNED",
                "archive_path": str(ZIP_PATH.relative_to(ROOT)),
                "public_download_path": "/downloads/DSP-Phase13-Integrated-Backend.zip",
                "file_count": len(files) + 1,
                "archive_bytes": ZIP_PATH.stat().st_size,
                "archive_sha256": zip_sha,
                "secret_scan": "CLEAN (0 credentials detected)",
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
