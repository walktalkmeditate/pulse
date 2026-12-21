#!/bin/sh
# Packages both crates as `cargo publish` would, without publishing, and fails
# unless each carries the LICENSE, which MIT asks every copy to keep, and
# pilgrim-pulse's package carries the built dashboard and none of the web
# app's sources, so `cargo install pilgrim-pulse` gives a whole `pulse open`.
# Run it after `npm run build` in web/.
#
# The dashboard is built, not committed, so cargo counts it as uncommitted and
# needs --allow-dirty; so every other packaged file must be committed, and the
# dashboard may hold no hidden files. Git doesn't list ignored files, and an
# include list packages them anyway (a .DS_Store, an editor's backup), so the
# check reads cargo's own list.
set -eu

# Prints each file `cargo package` would put in a crate that isn't committed,
# apart from the built dashboard and the files cargo writes itself.
uncommitted() {
    cargo package -p "$1" --list --locked --allow-dirty |
        grep -vx -e 'Cargo.toml.orig' -e '.cargo_vcs_info.json' -e 'Cargo.lock' |
        while IFS= read -r file; do
            case "$file" in
                web/dist/*/.* | web/dist/.*) echo "$file" ;;
                web/dist/*) ;;
                *) git -C "$2" ls-files --error-unmatch -- "$file" > /dev/null 2>&1 || echo "$file" ;;
            esac
        done
}

if [ -n "$(git status --porcelain)" ]; then
    echo "check-package: commit or stash your changes first; only the built dashboard may be uncommitted" >&2
    git status --short >&2
    exit 1
fi

stray="$(uncommitted pilgrim-pulse . && uncommitted pilgrim-pulse-core crates/pulse-core)"
if [ -n "$stray" ]; then
    echo "check-package: these would be packaged but aren't committed; remove them (ignored files count too):" >&2
    printf '%s\n' "$stray" >&2
    exit 1
fi

for crate in pilgrim-pulse pilgrim-pulse-core; do
    if ! cargo package -p "$crate" --list --locked --allow-dirty | grep -qx 'LICENSE'; then
        echo "check-package: $crate's package doesn't carry the LICENSE" >&2
        exit 1
    fi
done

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
