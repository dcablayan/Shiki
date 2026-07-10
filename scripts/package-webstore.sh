#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
STAGE_DIR="$DIST_DIR/chrome-webstore"

VERSION="$(cd "$ROOT_DIR" && node -e 'const fs = require("fs"); console.log(JSON.parse(fs.readFileSync("manifest.json", "utf8")).version);')"
ZIP_PATH="$DIST_DIR/shiki-chrome-webstore-v${VERSION}.zip"

rm -rf "$STAGE_DIR"
mkdir -p "$STAGE_DIR/icons" "$DIST_DIR"

if [[ ! -x "$ROOT_DIR/node_modules/.bin/esbuild" ]]; then
  echo "Missing build dependency. Run: npm install"
  exit 1
fi

cp "$ROOT_DIR/icons/"*.png "$STAGE_DIR/icons/"
mkdir -p "$STAGE_DIR/_locales"

node "$ROOT_DIR/scripts/optimize-webstore.mjs" "$ROOT_DIR" "$STAGE_DIR"

find "$STAGE_DIR" -name ".DS_Store" -delete
# Fixed mtimes plus sorted entries make identical source produce an identical ZIP.
find "$STAGE_DIR" -type f -exec touch -t 198001010000 {} +

cd "$STAGE_DIR"
node -e 'const fs = require("fs"); JSON.parse(fs.readFileSync("manifest.json", "utf8"));'
while IFS= read -r file; do node --check "$file"; done < <(find . -maxdepth 1 -name "*.js" -print)
rm -f "$ZIP_PATH"
find . -type f -print | sed 's#^\./##' | LC_ALL=C sort | COPYFILE_DISABLE=1 zip -X -9 -D -q "$ZIP_PATH" -@

cd "$ROOT_DIR"
echo "Created $ZIP_PATH"
du -h "$ZIP_PATH"
shasum -a 256 "$ZIP_PATH"
