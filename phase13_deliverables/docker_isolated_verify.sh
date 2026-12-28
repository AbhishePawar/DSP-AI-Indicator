#!/usr/bin/env bash
# DSP AI Indicator — Phase 13 Isolated Docker Image Verification Script
# Run on VPS against the existing `dsp-production-api-1` image ID ONLY.
# Network is disabled (`--network none`), zero live volumes mounted, zero credentials supplied.
set -euo pipefail

CONTAINER_NAME="${1:-dsp-production-api-1}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker CLI not found on this host." >&2
  exit 2
fi

IMAGE_ID="$(docker inspect --format='{{.Image}}' "$CONTAINER_NAME")"
if [ -z "$IMAGE_ID" ]; then
  echo "ERROR: Could not inspect image ID for container $CONTAINER_NAME" >&2
  exit 2
fi

echo "Running isolated Phase 13 + V2 verification inside image $IMAGE_ID (network=none, no live volumes)..."

docker run --rm --network none \
  -e PYTHONDONTWRITEBYTECODE=1 \
  -v "$SCRIPT_DIR/v2:/kit/v2:ro" \
  -v "$SCRIPT_DIR/python_backend:/kit/phase13_backend:ro" \
  "$IMAGE_ID" \
  python3 - <<'PY'
import hashlib, json, os, runpy, shutil, sys, sysconfig, tempfile
from pathlib import Path

kit = Path("/kit/v2")
p13 = Path("/kit/phase13_backend")
manifest = json.loads((kit / "manifest.json").read_text())
base = Path(sysconfig.get_paths()["purelib"])

def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()

for name, expected in manifest["baseline"].items():
    if not (base / name).is_file() or digest(base / name) != expected:
        sys.exit(f"STOP image differs from export at {name}")
for name, expected in manifest["overlay"].items():
    if digest(kit / "overlay" / name) != expected:
        sys.exit(f"STOP overlay mismatch {name}")

print("Verified production image hashes against 112 baseline + 11 V2 overlay files.", flush=True)

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    for pkg in ("data_engine", "dsp_platform", "api_platform"):
        for src in (base / pkg).rglob("*.py"):
            dest = root / src.relative_to(base)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dest)
    for name in manifest["overlay"]:
        dest = root / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(kit / "overlay" / name, dest)
        compile(dest.read_bytes(), name, "exec")

    sys.path.insert(0, str(p13))
    sys.path.insert(0, str(root))
    os.environ["DSP_PATCH_TREE"] = str(root)

    # 1. Run all 40 existing VPS V2 tests using REAL Docker-installed packages (no export shims)
    sys.argv = [str(kit / "test_bridge.py")]
    try:
        runpy.run_path(str(kit / "test_bridge.py"), run_name="__main__")
    except SystemExit as exc:
        if exc.code not in (0, None):
            raise

    # 2. Verify Phase 13 package compiles and imports cleanly against real production packages
    import dsp_phase13.authority
    import dsp_phase13.repositories
    import dsp_phase13.issuer_discovery
    print("OK: Phase 13 modules imported cleanly inside isolated production Docker image.", flush=True)
PY
