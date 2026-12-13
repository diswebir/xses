#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"
mkdir -p release
# Source bundle includes docs, installer and source. Installable archive is source bundle with explicit cPanel instructions.
zip -qr release/ravansanj-complete.zip README.md AGENTS.md package.json package-lock.json src public docs scripts deploy .gitignore
cp release/ravansanj-complete.zip release/ravansanj-cpanel-install.zip
