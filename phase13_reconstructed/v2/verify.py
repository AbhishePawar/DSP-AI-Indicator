"""Run inside a disposable image only. No installation or persistent writes."""
import hashlib, json, os, runpy, shutil, sys, sysconfig, tempfile
from pathlib import Path
kit = Path(__file__).resolve().parent
manifest = json.loads((kit/"manifest.json").read_text())
base = Path(sysconfig.get_paths()["purelib"])
def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
for name, expected in manifest["baseline"].items():
    if not (base/name).is_file() or digest(base/name) != expected:
        sys.exit("STOP image differs from export at "+name)
for name, expected in manifest["overlay"].items():
    if name not in manifest["baseline"] and (base/name).exists():
        sys.exit("STOP unexpected existing file "+name)
    if digest(kit/"overlay"/name) != expected:
        sys.exit("STOP overlay mismatch "+name)
print("Verified source and overlay hashes", flush=True)
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    for pkg in ["data_engine","dsp_platform","api_platform"]:
        for src in (base/pkg).rglob("*.py"):
            dest=root/src.relative_to(base)
            dest.parent.mkdir(exist_ok=True,parents=True)
            shutil.copyfile(src,dest)
    for name in manifest["overlay"]:
        shutil.copyfile(kit/"overlay"/name,root/name)
        compile((root/name).read_bytes(),name,"exec")
    sys.path.insert(0,tmp)
    os.environ["DSP_PATCH_TREE"]=tmp
    sys.argv=[str(kit/"test_bridge.py")]
    runpy.run_path(sys.argv[0],run_name="__main__")
