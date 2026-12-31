#!/usr/bin/env python3
"""Copies config/ui/ui.js into every mod that imports "./ui.js". --check: only say which differ."""
import pathlib, sys
root = pathlib.Path(__file__).resolve().parent.parent / "config"
master = (root / "ui" / "ui.js").read_bytes()
stale = []
for mod in sorted((root / "mods").iterdir()):
    main = mod / "main.js"
    if not main.is_file() or b'"./ui.js"' not in main.read_bytes():
        continue
    copy = mod / "ui.js"
    if not copy.is_file() or copy.read_bytes() != master:
        stale.append(mod.name)
        if "--check" not in sys.argv:
            copy.write_bytes(master)
print(("differs: " if "--check" in sys.argv else "updated: ") + ", ".join(stale) if stale else "every copy is current")
sys.exit(1 if stale and "--check" in sys.argv else 0)
