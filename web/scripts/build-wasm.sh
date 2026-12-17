#!/usr/bin/env bash
# Build pulse-wasm and write the JS bindings the web app imports to
# web/src/wasm/ (git-ignored). The wasm-bindgen CLI must be exactly the version
# pinned in crates/pulse-wasm/Cargo.toml; it lives in target/tools so other
# projects' wasm-bindgen installs are left alone.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/web/src/wasm"
TOOLS="$ROOT/target/tools"
BINDGEN="$TOOLS/bin/wasm-bindgen"

PINNED="$(sed -nE 's/^wasm-bindgen = "=([0-9.]+)".*/\1/p' "$ROOT/crates/pulse-wasm/Cargo.toml")"
if [ -z "$PINNED" ]; then
  echo "couldn't read the pinned wasm-bindgen version from crates/pulse-wasm/Cargo.toml" >&2
  exit 1
fi

if [ ! -x "$BINDGEN" ] || [ "$("$BINDGEN" --version | awk '{print $2}')" != "$PINNED" ]; then
  echo "wasm-bindgen $PINNED isn't in target/tools. Install it with:" >&2
  echo "  cargo install wasm-bindgen-cli --version $PINNED --locked --root \"$TOOLS\"" >&2
  exit 1
fi

# The CLI's release profile strips symbols; wasm-bindgen needs the wasm's
# feature section, so this build keeps it.
CARGO_PROFILE_RELEASE_STRIP=false RUSTFLAGS="-C panic=abort" \
  cargo build --release --target wasm32-unknown-unknown \
  -p pulse-wasm --manifest-path "$ROOT/Cargo.toml"

"$BINDGEN" --target web --out-dir "$OUT" \
  "$ROOT/target/wasm32-unknown-unknown/release/pulse_wasm.wasm"

if command -v wasm-opt >/dev/null 2>&1; then
  wasm-opt -Oz "$OUT/pulse_wasm_bg.wasm" -o "$OUT/pulse_wasm_bg.wasm"
else
  echo "note: wasm-opt not found; skipping size optimization (install binaryen)" >&2
fi

echo "wasm bindings written to $OUT"
