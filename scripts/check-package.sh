#!/bin/sh
# Packages both crates as `cargo publish` would, without publishing, and fails
# unless pilgrim-pulse's package carries the built dashboard and none of the
# web app's sources, so `cargo install pilgrim-pulse` gives a whole
# `pulse open`. Run it after `npm run build` in web/.
#
# The dashboard is built, not committed, so cargo counts it as uncommitted and
# needs --allow-dirty; the tree must otherwise be clean, so nothing else
# uncommitted can slip into a package.
set -eu

if [ -n "$(git status --porcelain)" ]; then
    echo "check-package: commit or stash your changes first; only the built dashboard may be uncommitted" >&2
    git status --short >&2
    exit 1
fi

list="$(cargo package -p pilgrim-pulse --list --locked --allow-dirty)"
if ! printf '%s\n' "$list" | grep -qx 'web/dist/index.html'; then
    echo "check-package: web/dist/index.html isn't in the package; build the dashboard first (npm run build in web/)" >&2
    exit 1
fi
if printf '%s\n' "$list" | grep -q '^web/src/'; then
    echo "check-package: the package carries the web app's sources:" >&2
    printf '%s\n' "$list" | grep '^web/src/' | head -5 >&2
    exit 1
fi

cargo package -p pilgrim-pulse-core -p pilgrim-pulse --locked --allow-dirty
echo "check-package: both crates package and build, and pilgrim-pulse carries the dashboard"
