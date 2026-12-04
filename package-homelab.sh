#!/bin/sh
set -eu

if [ "$#" -gt 1 ]; then
  echo "Usage: sh package-homelab.sh [output.zip]" >&2
  exit 2
fi

root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
output=${1:-"$root/in-expectation-homelab.zip"}

python3 - "$root" "$output" <<'PY'
import os
from pathlib import Path
import sys
import tempfile
import zipfile

root = Path(sys.argv[1])
output = Path(sys.argv[2]).expanduser().absolute()
files = [
    ".dockerignore",
    ".gitattributes",
    ".gitignore",
    "README.md",
    "docker-compose.yml",
    "docker-compose.homelab.yml",
    "package-homelab.sh",
    "pyproject.toml",
    "poetry.lock",
    "backend/Dockerfile",
    "frontend/Dockerfile",
    "frontend/index.html",
    "frontend/nginx.conf",
    "frontend/package.json",
    "frontend/package-lock.json",
    "frontend/tsconfig.json",
    "frontend/tsconfig.app.json",
    "frontend/tsconfig.node.json",
    "frontend/vite.config.ts",
]
directories = ["backend", "frontend/src", "frontend/public", "docs/screenshots"]

paths = set()
for name in files:
    path = root / name
    if path.is_symlink() or not path.is_file():
        raise SystemExit(f"Required file missing or symbolic link: {path}")
    paths.add(path)

for name in directories:
    directory = root / name
    if directory.is_symlink() or not directory.is_dir():
        raise SystemExit(f"Required directory missing or symbolic link: {directory}")
    for path in directory.rglob("*"):
        if path.is_symlink():
            raise SystemExit(f"Symbolic links cannot be packaged: {path}")
        if path.is_file():
            relative = path.relative_to(root)
            if name == "backend" and (path.parent != directory or path.suffix != ".py"):
                continue
            if any(part.startswith(".") or part == "__pycache__" for part in relative.parts):
                continue
            paths.add(path)

if output.resolve() in {path.resolve() for path in paths}:
    raise SystemExit(f"Output must not overwrite an input file: {output}")

temporary = None
try:
    with tempfile.NamedTemporaryFile(
        mode="w+b", prefix=f".{output.name}.", suffix=".tmp", dir=output.parent, delete=False
    ) as target:
        temporary = Path(target.name)
        with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for path in sorted(paths):
                archive.write(path, path.relative_to(root).as_posix())
    os.replace(temporary, output)
finally:
    if temporary is not None and temporary.exists():
        temporary.unlink()

print(f"Created {output}")
print("Database and runtime data are not included.")
PY
