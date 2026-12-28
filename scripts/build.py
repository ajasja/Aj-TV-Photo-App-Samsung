"""Builds build/AjTvPhotoApp.wgt from app/. A .wgt is a ZIP file; signing happens when it is installed.

Usage: python scripts/build.py
"""
import re, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP, OUT = ROOT / "app", ROOT / "build" / "AjTvPhotoApp.wgt"

version = re.search(r'<widget[^>]*?\sversion="([\d.]+)"', (APP / "config.xml").read_text("utf-8")).group(1)
OUT.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(p for p in APP.rglob("*") if p.is_file()):
        data = f.read_bytes()
        if f.suffix == ".js":
            data = data.replace(b"__APP_VERSION__", version.encode())
        z.writestr(f.relative_to(APP).as_posix(), data)
print(f"{OUT.relative_to(ROOT)}: version {version}, {OUT.stat().st_size // 1024} KB")
