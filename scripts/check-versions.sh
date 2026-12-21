#!/bin/sh
# Fails unless a release tag names the version every published part of pulse
# carries: both crates and the web app. A tag with a hyphen (v0.1.0-rc.1) is a
# rehearsal and names the part before it. Prints rehearsal=true or
# rehearsal=false, for the release workflow's output:
#   sh scripts/check-versions.sh v0.1.0
set -eu

if [ "$#" -ne 1 ]; then
    echo "usage: check-versions.sh <tag>" >&2
    exit 2
fi
tag="${1#v}"
version="${tag%%-*}"

metadata="$(cargo metadata --no-deps --format-version 1 --locked)"
crate() {
    printf '%s' "$metadata" | jq -r --arg p "$1" '.packages[] | select(.name == $p) | .version'
}
pulse="$(crate pilgrim-pulse)"
core="$(crate pilgrim-pulse-core)"
web="$(jq -r .version web/package.json)"

if [ "$pulse" != "$version" ] || [ "$core" != "$version" ] || [ "$web" != "$version" ]; then
    echo "check-versions: $1 names $version, but pilgrim-pulse is $pulse, pilgrim-pulse-core $core and web/package.json $web" >&2
    exit 1
fi

case "$tag" in
    *-*) echo "rehearsal=true" ;;
    *) echo "rehearsal=false" ;;
esac
