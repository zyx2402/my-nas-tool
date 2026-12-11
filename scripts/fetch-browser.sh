#!/usr/bin/env bash
set -euo pipefail

# Fetch the exact Chromium headless shell used by fn-browser 1.0.0.
# Playwright 1.52.0 / chromium_headless_shell-1169 / Chromium 136.0.7103.25.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/app/browser"

if [ -x "$DEST/headless_shell" ]; then
  echo "Chromium already present: $DEST/headless_shell"
  exit 0
fi

if ! command -v npx >/dev/null 2>&1; then
  echo "npx not found; install Node.js 18+ or copy the Playwright browser manually." >&2
  exit 1
fi

mkdir -p "$DEST"
CACHE="$(printenv PLAYWRIGHT_BROWSERS_PATH 2>/dev/null || true)"
[ -n "$CACHE" ] || CACHE="$HOME/.cache/ms-playwright"
npx --yes playwright@1.52.0 install chromium-headless-shell

SRC="$CACHE/chromium_headless_shell-1169/chrome-linux"
if [ ! -x "$SRC/headless_shell" ]; then
  echo "Playwright browser not found at $SRC" >&2
  echo "Set PLAYWRIGHT_BROWSERS_PATH or copy the files manually." >&2
  exit 1
fi

cp -a "$SRC/." "$DEST/"
chmod +x "$DEST/headless_shell"
echo "Chromium installed to $DEST"
