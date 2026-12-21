#!/bin/sh
# pulse installer (macOS / Linux). Downloads the latest release binary, checks
# it against the release's checksums, and installs it to ~/.local/bin.
# PULSE_VERSION=v0.1.0 (or 0.1.0) installs that release instead of the latest.
set -eu

REPO="walktalkmeditate/pulse"
BIN="pulse"

sha256() {
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$1" | awk '{print $1}'
    else
        shasum -a 256 "$1" | awk '{print $1}'
    fi
}

# Everything runs from main, called on the last line, so a download cut
# short runs nothing.
main() {
    os="$(uname -s)"
    arch="$(uname -m)"
    case "$os" in
        Darwin) os_id="apple-darwin" ;;
        Linux) os_id="unknown-linux-gnu" ;;
        *) echo "pulse: unsupported OS '$os'; on Windows use install.ps1" >&2; exit 1 ;;
    esac
    case "$arch" in
        x86_64 | amd64) arch_id="x86_64" ;;
        arm64 | aarch64) arch_id="aarch64" ;;
        *) echo "pulse: unsupported architecture '$arch'" >&2; exit 1 ;;
    esac
    target="${arch_id}-${os_id}"
    if [ "$target" = "aarch64-unknown-linux-gnu" ]; then
        echo "pulse: there's no prebuilt binary for Linux on ARM yet; install it with: cargo install --locked pilgrim-pulse" >&2
        exit 1
    fi

    if [ -n "${PULSE_VERSION:-}" ]; then
        tag="v${PULSE_VERSION#v}"
    else
        api="https://api.github.com/repos/${REPO}/releases/latest"
        # Quote the auth header as a single argument; an unquoted variable would
        # word-split "Bearer <token>" and leak the token into curl's arguments.
        if [ -n "${GITHUB_TOKEN:-}" ]; then
            tag="$(curl -fsSL -H "Authorization: Bearer ${GITHUB_TOKEN}" "$api" | grep '"tag_name"' | head -1 | cut -d '"' -f4)"
        else
            tag="$(curl -fsSL "$api" | grep '"tag_name"' | head -1 | cut -d '"' -f4)"
        fi
        if [ -z "$tag" ]; then
            echo "pulse: could not find the latest release (GitHub rate limit? set GITHUB_TOKEN)" >&2
            exit 1
        fi
    fi

    base="https://github.com/${REPO}/releases/download/${tag}"
    archive="${BIN}-${target}.tar.gz"
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    # dash skips the EXIT trap when a signal ends it, so a signal exits instead.
    trap 'exit 129' HUP
    trap 'exit 130' INT
    trap 'exit 143' TERM

    curl -fsSL "${base}/${archive}" -o "${tmp}/${archive}"
    curl -fsSL "${base}/checksums.txt" -o "${tmp}/checksums.txt"

    expected="$(grep " ${archive}\$" "${tmp}/checksums.txt" | awk '{print $1}')"
    actual="$(sha256 "${tmp}/${archive}")"
    if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
        echo "pulse: the download doesn't match its checksum; nothing was installed" >&2
        exit 1
    fi

    tar -xzf "${tmp}/${archive}" -C "$tmp"
    dest="${HOME}/.local/bin"
    mkdir -p "$dest"
    install -m 0755 "${tmp}/${BIN}-${target}/${BIN}" "${dest}/${BIN}"

    echo "Installed ${BIN} ${tag} to ${dest}/${BIN}"
    case ":$PATH:" in
        *":$dest:"*) ;;
        *) echo "Add ${dest} to your PATH to run '${BIN}'." ;;
    esac
}

main "$@"
