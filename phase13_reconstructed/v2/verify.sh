#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
image=$(docker inspect --format '{{.Image}}' dsp-production-api-1)
echo "Testing isolated image $image"
docker run --rm -i --network none --read-only --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp:rw,nosuid,nodev,size=256m --entrypoint python "$image" -B -c '
import io,sys,zipfile,tempfile,runpy
from pathlib import Path
with tempfile.TemporaryDirectory() as d:
    with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
        z.extractall(d)
    runpy.run_path(str(Path(d)/"verify.py"),run_name="__main__")
' < <(python3 -c 'import sys,zipfile,pathlib
with zipfile.ZipFile(sys.stdout.buffer,"w") as z:
    for f in ["verify.py","manifest.json","test_bridge.py",*pathlib.Path("overlay").rglob("*.py")]:
        z.write(f)')
