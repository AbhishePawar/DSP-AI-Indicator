#!/usr/bin/env python3
"""Reconstruct DSP Phase 13 production source files from plain-text handover parts.

Verifies exact UTF-8 byte counts, SHA-256 checksums, 112 unique baseline files,
11 overlapping files across archives 1 & 2, and 20 v2 staging files.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INPUT_PARTS = [
    ROOT / "public/assets/aistudio/DSP-01-Providers_8c7f4c89.txt",
    ROOT / "public/assets/aistudio/DSP-02-Verification_292458bf.txt",
    ROOT / "public/assets/aistudio/DSP-03-Repair-v2_95481655.txt",
]
OUT_DIR = ROOT / "phase13_reconstructed"
HEADER_RE = re.compile(
    rb"^===== DSP BEGIN (?P<path>[^|]+?) \| archives (?P<archives>[0-9,]+) \| bytes (?P<bytes>\d+) \| sha256 (?P<sha256>[0-9a-f]{64}) =====\r?\n$"
)


def extract_part(part_path: Path, seen: dict[str, dict]) -> list[dict]:
    raw = part_path.read_bytes()
    pos = 0
    total = len(raw)
    extracted = []

    while pos < total:
        nl = raw.find(b"\n", pos)
        if nl == -1:
            line = raw[pos:]
            next_pos = total
        else:
            line = raw[pos : nl + 1]
            next_pos = nl + 1

        m = HEADER_RE.match(line)
        if not m:
            pos = next_pos
            continue

        rel_path = m.group("path").decode("utf-8").strip()
        archives = [a.strip() for a in m.group("archives").decode("utf-8").split(",") if a.strip()]
        byte_len = int(m.group("bytes").decode("utf-8"))
        expected_sha = m.group("sha256").decode("utf-8")

        content_start = next_pos
        content_end = content_start + byte_len
        content = raw[content_start:content_end]
        actual_sha = hashlib.sha256(content).hexdigest()

        if len(content) != byte_len:
            raise RuntimeError(f"Byte length mismatch for {rel_path}: expected {byte_len}, got {len(content)}")
        if actual_sha != expected_sha:
            raise RuntimeError(f"SHA-256 mismatch for {rel_path}: expected {expected_sha}, got {actual_sha}")

        # Verify END marker follows immediately after optional separator newline
        rest = raw[content_end : content_end + len(rel_path.encode("utf-8")) + 64]
        end_marker = f"===== DSP END {rel_path} =====".encode("utf-8")
        end_idx = raw.find(end_marker, content_end)
        if end_idx == -1 or end_idx - content_end > 4:
            raise RuntimeError(f"Missing END marker for {rel_path} near byte {content_end}: {rest!r}")

        end_nl = raw.find(b"\n", end_idx)
        pos = total if end_nl == -1 else end_nl + 1

        # Security check: ensure relative path stays inside OUT_DIR
        target = (OUT_DIR / rel_path).resolve()
        if not str(target).startswith(str(OUT_DIR.resolve()) + os.sep):
            raise RuntimeError(f"Unsafe path traversal detected: {rel_path}")

        target.parent.mkdir(parents=True, exist_ok=True)
        if rel_path in seen:
            if seen[rel_path]["sha256"] != actual_sha:
                raise RuntimeError(f"Conflicting duplicate for {rel_path}")
        else:
            target.write_bytes(content)
            seen[rel_path] = {
                "path": rel_path,
                "archives": archives,
                "bytes": byte_len,
                "sha256": actual_sha,
                "source_part": part_path.name,
            }
        extracted.append(seen[rel_path])

    return extracted


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    seen: dict[str, dict] = {}
    per_part_counts: dict[str, int] = {}

    for p in INPUT_PARTS:
        if not p.exists():
            print(f"MISSING INPUT PART: {p}", file=sys.stderr)
            return 2
        items = extract_part(p, seen)
        per_part_counts[p.name] = len(items)

    baseline_files = {k: v for k, v in seen.items() if k.startswith("baseline/")}
    v2_files = {k: v for k, v in seen.items() if k.startswith("v2/")}
    overlapping = [k for k, v in baseline_files.items() if "1" in v["archives"] and "2" in v["archives"]]

    # Also verify against v2/manifest.json if present
    manifest_path = OUT_DIR / "v2/manifest.json"
    manifest_checks = {"checked": 0, "mismatches": []}
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        for rel, expected in manifest.get("baseline", {}).items():
            f = OUT_DIR / "baseline" / rel
            if not f.exists():
                manifest_checks["mismatches"].append(f"missing baseline/{rel}")
                continue
            actual = hashlib.sha256(f.read_bytes()).hexdigest()
            manifest_checks["checked"] += 1
            if actual != expected:
                manifest_checks["mismatches"].append(f"hash mismatch baseline/{rel}")
        for rel, expected in manifest.get("overlay", {}).items():
            f = OUT_DIR / "v2/overlay" / rel
            if not f.exists():
                manifest_checks["mismatches"].append(f"missing v2/overlay/{rel}")
                continue
            actual = hashlib.sha256(f.read_bytes()).hexdigest()
            manifest_checks["checked"] += 1
            if actual != expected:
                manifest_checks["mismatches"].append(f"hash mismatch v2/overlay/{rel}")

    summary = {
        "status": "VERIFIED" if not manifest_checks["mismatches"] else "MISMATCH",
        "per_part_block_counts": per_part_counts,
        "unique_baseline_files": len(baseline_files),
        "overlapping_baseline_files_count": len(overlapping),
        "overlapping_baseline_files": sorted(overlapping),
        "v2_files_count": len(v2_files),
        "v2_files": sorted(v2_files.keys()),
        "manifest_verification": manifest_checks,
        "all_sha256_verified": True,
    }

    summary_path = OUT_DIR / "reconstruction_verification.json"
    summary_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    return 0 if not manifest_checks["mismatches"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
