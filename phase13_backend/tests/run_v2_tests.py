#!/usr/bin/env python3
"""Run all 40 existing VPS V2 verification tests (`v2/test_bridge.py`) offline.

Builds a clean temporary directory containing the 112 verified baseline files
overlaid once with `v2/overlay/*` (never applying `v2/repair.patch` twice),
installs test-only shims for omitted Docker packages, and runs `v2/test_bridge.py`.
"""

from __future__ import annotations

import os
import runpy
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASELINE = ROOT / "phase13_reconstructed/baseline"
OVERLAY = ROOT / "phase13_reconstructed/v2/overlay"
TEST_BRIDGE = ROOT / "phase13_reconstructed/v2/test_bridge.py"

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _export_shims import install_export_shims  # noqa: E402


def main() -> int:
    if not BASELINE.exists() or not OVERLAY.exists() or not TEST_BRIDGE.exists():
        print("ERROR: Reconstructed baseline/v2 sources not found. Run reconstruct_sources.py first.", file=sys.stderr)
        return 2

    with tempfile.TemporaryDirectory(prefix="dsp_p13_v2_test_") as tmp:
        tmp_root = Path(tmp)
        for src in BASELINE.rglob("*.py"):
            dest = tmp_root / src.relative_to(BASELINE)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dest)
        for src in OVERLAY.rglob("*.py"):
            dest = tmp_root / src.relative_to(OVERLAY)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dest)
            compile(dest.read_bytes(), str(src.relative_to(OVERLAY)), "exec")

        install_export_shims(tmp_root)
        os.environ["DSP_PATCH_TREE"] = str(tmp_root)
        sys.argv = [str(TEST_BRIDGE), "-v"]
        try:
            runpy.run_path(str(TEST_BRIDGE), run_name="__main__")
        except SystemExit as exc:
            return int(exc.code) if isinstance(exc.code, int) else (0 if exc.code is None else 1)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
