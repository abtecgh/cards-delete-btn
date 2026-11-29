"""Build the .xpi package: python build.py

Uses forward slashes inside the archive (Windows' Compress-Archive does not,
which Thunderbird rejects).
"""

import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FILES = [
    "manifest.json",
    "background.js",
    "options.html",
    "options.css",
    "options.js",
    "icon.svg",
    "api/parent.js",
    "api/schema.json",
]


def main() -> None:
    version = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["version"]
    target = ROOT / f"cards-delete-btn-v{version}.xpi"
    files = FILES + sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / "_locales").rglob("*.json"))
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as xpi:
        for name in files:
            xpi.write(ROOT / name, name)
    print(f"Built {target.name} ({len(files)} files)")


if __name__ == "__main__":
    main()
