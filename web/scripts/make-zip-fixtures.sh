#!/usr/bin/env bash
# Remakes the zips the tests read, every sit in them simulated. Into
# web/src/fixtures/: one made by `pulse export`, one as Finder makes them
# (ditto, with a resource fork), and a zip64 one from Info-ZIP's zip. Into
# tests/fixtures/: one written by the page's own zip code, for `pulse import`
# to read. Needs macOS (ditto, xattr) and Node 23.6 or later.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WEB="$ROOT/web/src/fixtures"
CLI="$ROOT/tests/fixtures"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

cargo run --quiet --example zip_fixtures --manifest-path "$ROOT/Cargo.toml" -- "$WORK"
xattr -w com.apple.metadata:kMDItemComment simulated "$WORK"/sits/*_zazen.pulse.json
mkdir -p "$WEB" "$CLI"
rm -f "$WEB/cli-export.zip" "$WEB/finder.zip" "$WEB/zip64.zip" "$CLI/browser-export.zip"
cp "$WORK/cli-export.zip" "$WEB/cli-export.zip"
(cd "$WORK" && ditto -c -k --sequesterRsrc --keepParent sits "$WEB/finder.zip")
(cd "$WORK" && zip -q -fz -0 -r "$WEB/zip64.zip" sits)
node "$ROOT/web/scripts/browser-zip.ts" "$WORK/sits" "$CLI/browser-export.zip"
echo "zip fixtures written to $WEB and $CLI"
