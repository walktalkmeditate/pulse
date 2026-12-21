#!/bin/sh
# Renders the Homebrew formula for a release from .github/pulse.rb.tpl and the
# release's checksums.txt:
#   sh scripts/render-formula.sh v0.1.0 checksums.txt > pulse.rb
set -eu

if [ "$#" -ne 2 ]; then
    echo "usage: render-formula.sh <tag> <checksums.txt>" >&2
    exit 2
fi
tag="$1"
sums="$2"
if ! printf '%s' "$tag" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$'; then
    echo "render-formula: '$tag' isn't a version tag like v0.1.0 or v0.1.0-rc.1" >&2
    exit 1
fi
template="$(dirname "$0")/../.github/pulse.rb.tpl"

sha() {
    found="$(grep " $1\$" "$sums" | awk '{print $1}')"
    if [ -z "$found" ]; then
        echo "render-formula: $1 isn't in $sums" >&2
        exit 1
    fi
    printf '%s' "$found"
}

mac_arm="$(sha pulse-aarch64-apple-darwin.tar.gz)"
mac_x86="$(sha pulse-x86_64-apple-darwin.tar.gz)"
linux_x86="$(sha pulse-x86_64-unknown-linux-gnu.tar.gz)"

sed -e "s/\${VERSION}/${tag#v}/g" \
    -e "s/\${TAG}/${tag}/g" \
    -e "s/\${SHA256_MAC_ARM}/${mac_arm}/g" \
    -e "s/\${SHA256_MAC_X86}/${mac_x86}/g" \
    -e "s/\${SHA256_LINUX_X86}/${linux_x86}/g" \
    "$template"
