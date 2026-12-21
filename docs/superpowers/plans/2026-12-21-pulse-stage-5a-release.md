# pulse Stage 5a — Releases Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A version tag releases pulse: four binaries with the dashboard built in, a GitHub release, both crates on crates.io and the Homebrew formula, with one-line installers; a tag with a hyphen rehearses all of it without publishing outside GitHub.

**Architecture:** One `release.yml` in meditate-cli's shape builds the dashboard once and hands it to four binary builds and the crates.io job. The parts that can be checked away from GitHub live in small shell scripts the workflows call (`scripts/check-package.sh`, `scripts/render-formula.sh`), and CI gains a Windows job and the package check. The workflow itself is proven by the last task, a rehearsal tag.

**Tech Stack:** GitHub Actions, cargo 1.99.1, Vite, POSIX `sh`, PowerShell, a Homebrew formula (Ruby).

**Spec:** `docs/superpowers/specs/2026-12-21-pulse-stage-5a-release-design.md` (parent: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md` §9). Everything here mirrors `../meditate-cli`'s `.github/workflows/release.yml`, `install.sh`, `install.ps1` and `.github/meditate.rb.tpl` where pulse doesn't differ.

## Global Constraints

- Rust 1.99.1 (`rust-toolchain.toml`); wasm-bindgen-cli 0.2.130, kept in `target/tools`; Node 24.
- Targets: `aarch64-apple-darwin` and `x86_64-apple-darwin` on `macos-14` (the second cross-compiled), `x86_64-unknown-linux-gnu` on `ubuntu-latest`, `x86_64-pc-windows-msvc` on `windows-latest`.
- Archives: `pulse-<target>.tar.gz` (`.zip` on Windows) holding `pulse` (`pulse.exe`), `LICENSE` and `README.md`; `checksums.txt` holds their SHA-256 sums.
- Crates: `pilgrim-pulse-core`, then `pilgrim-pulse` (command `pulse`); `pulse-wasm` stays `publish = false`.
- A tag with a hyphen (`v0.1.0-rc.1`) is a rehearsal: a published pre-release, never "latest"; no crates.io, no tap.
- Nothing outside this repository (crates.io, `walktalkmeditate/homebrew-tap`) is touched by this plan, and the README's install section doesn't change until release day.
- Never run `pulse` against the real `~/.local/share/pulse` or `~/.config/pulse`: point `HOME`, `XDG_DATA_HOME` and `XDG_CONFIG_HOME` at a scratch folder.
- American English; no comments that restate code; never `--no-verify`; every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A release re-run after a failed job** (GitHub not placing a macOS runner, as happened twice on launch day): the re-run must replace the release's files, skip crates already on crates.io, and leave a current formula alone. Task 8 re-runs the rehearsal to show the first.
2. **A rehearsal tag reaching crates.io or the tap** would publish something that can't be taken back. Task 8 checks the crates job was skipped and the tap's newest commit didn't change.
3. **Installing over an older pulse, or with `~/.local/bin` off `PATH`:** `install.sh` replaces the binary and says how to reach it. Task 3's check installs twice into the same scratch home.
4. **A Linux machine without libdbus or ALSA:** the binary won't start. Release day's README line says what it needs (nothing in this plan can test it).
5. **`cargo install pilgrim-pulse` without `--locked`** can resolve newer dependencies than CI tested. The README on release day says `--locked` (nothing in this plan can test it).

## File Structure

| File | Task | Responsibility |
|---|---|---|
| `web/src/version.ts` (new) | 1 | The web app's version, written in by Vite from `web/package.json` |
| `web/vite.config.ts` | 1 | Defines `__PULSE_VERSION__` from `package.json` |
| `web/src/sit-flow.ts` | 1 | `RECORDED_BY` built from the version |
| `web/src/version.test.ts` (new) | 1 | The version is `package.json`'s and names what recorded a sit |
| `tests/version.rs` (new) | 1 | The crates and the web app share one version |
| `Cargo.toml`, `crates/pulse-core/Cargo.toml` | 2 | `include` lists: the dashboard in, the web sources and tests out |
| `scripts/check-package.sh` (new) | 2 | Packages both crates as `cargo publish` would and checks the dashboard is in |
| `install.sh`, `install.ps1` (new) | 3 | The one-line installers, with `PULSE_VERSION` |
| `.github/pulse.rb.tpl`, `scripts/render-formula.sh` (new) | 4 | The Homebrew formula and its rendering from `checksums.txt` |
| `.github/workflows/ci.yml` | 5 | Every push; shellcheck; a Windows job; the package check |
| `tests/paths.rs`, `tests/export.rs` | 5 | Two tests made to hold on Windows |
| `.github/workflows/release.yml` (new) | 6 | The release |
| `IMPLEMENTATION_PLAN.md` | 7 | Stage 5 split into 5a and 5b, with release day |

---

### Task 1: One version

**Files:**
- Create: `web/src/version.ts`, `web/src/version.test.ts`, `tests/version.rs`
- Modify: `web/vite.config.ts`, `web/src/sit-flow.ts`

**Interfaces:**
- Consumes: `RECORDED_BY` from `web/src/sit-flow.ts` (today `'pulse 0.1.0 (web)'`).
- Produces: `PULSE_VERSION: string` from `web/src/version.ts`; the global `__PULSE_VERSION__` that Vite defines for the app and the tests.

- [ ] **Step 1: Write the failing web test**

`web/src/version.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import manifest from '../package.json?raw';
import { RECORDED_BY } from './sit-flow';
import { PULSE_VERSION } from './version';

describe('the web app’s version', () => {
  it('is package.json’s, and names what recorded a sit', () => {
    // #given
    const { version } = JSON.parse(manifest) as { version: string };
    // #then
    expect([PULSE_VERSION, RECORDED_BY]).toEqual([version, `pulse ${version} (web)`]);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd web && npx vitest run src/version.test.ts`
Expected: FAIL, "Cannot find module './version'".

- [ ] **Step 3: Give the web app its version from `package.json`**

`web/src/version.ts`:

```ts
declare const __PULSE_VERSION__: string;

/** The web app's version, as web/package.json gives it; Vite writes it in at build time. */
export const PULSE_VERSION: string = __PULSE_VERSION__;
```

`web/vite.config.ts`:

```diff
diff --git a/web/vite.config.ts b/web/vite.config.ts
index 7368f21..ba20631 100644
--- a/web/vite.config.ts
+++ b/web/vite.config.ts
@@ -1,12 +1,15 @@
 import { defineConfig } from 'vite';
+import { version } from './package.json';
 
 // Served at the root of 127.0.0.1:<port> by `pulse open`, and later at the
 // root of pulse.pilgrimapp.org. Pages live in the hash, so no path ever has to
 // exist on the server. Nothing is inlined as a data: URL, which the server's
 // font-src 'self' would block. Zips count as assets so the tests can read their
-// fixtures with `?inline`; the app itself imports none.
+// fixtures with `?inline`; the app itself imports none. The app's version comes
+// from package.json, so a release bumps it in one place.
 export default defineConfig({
   base: '/',
+  define: { __PULSE_VERSION__: JSON.stringify(version) },
   assetsInclude: ['**/*.zip'],
   build: {
     target: 'esnext',
```

`web/src/sit-flow.ts`:

```diff
diff --git a/web/src/sit-flow.ts b/web/src/sit-flow.ts
index 55740cd..5d850ce 100644
--- a/web/src/sit-flow.ts
+++ b/web/src/sit-flow.ts
@@ -13,9 +13,10 @@ import { Sit } from './sitting';
 import type { Strap } from './strap';
 import { PAPER } from './theme';
 import type { ReadSit, RevealFrame, Seal, SitSetup } from './types';
+import { PULSE_VERSION } from './version';
 import { liveSit } from './wasm';
 
-export const RECORDED_BY = 'pulse 0.1.0 (web)';
+export const RECORDED_BY = `pulse ${PULSE_VERSION} (web)`;
 
 /** Fullscreen and a screen wake lock, held from Begin until the reveal ends. */
 export interface ScreenControl {
```

- [ ] **Step 4: Run the web tests, the type check and the build**

Run: `cd web && npx vitest run src/version.test.ts && npx vitest run && npx tsc --noEmit -p . && npm run build && grep -c 'pulse 0.1.0 (web)' dist/assets/index-*.js`
Expected: the version test passes; the whole suite passes (341); tsc is silent; the build succeeds; the built script holds `pulse 0.1.0 (web)` (a count of 1).

- [ ] **Step 5: Write the Rust test that the versions agree**

`tests/version.rs`:

```rust
//! pulse has one version: the crates and the web app agree, so a release tag
//! can name them all.

#[test]
fn the_crates_and_the_web_app_share_one_version() {
    let web: serde_json::Value = serde_json::from_str(include_str!("../web/package.json")).unwrap();
    let core: toml::Table =
        toml::from_str(include_str!("../crates/pulse-core/Cargo.toml")).unwrap();
    let manifest: toml::Table = toml::from_str(include_str!("../Cargo.toml")).unwrap();
    let pulse = Some(env!("CARGO_PKG_VERSION"));
    let found = (
        web["version"].as_str(),
        core["package"]["version"].as_str(),
        manifest["dependencies"]["pilgrim-pulse-core"]["version"].as_str(),
    );
    assert_eq!(found, (pulse, pulse, pulse));
}
```

- [ ] **Step 6: Run it, then watch it fail on a bump**

Run: `cargo test --test version`
Expected: PASS. The versions agree today; this test guards the agreement.

Run: `sed -i '' 's/"version": "0.1.0"/"version": "0.1.1"/' web/package.json && cargo test --test version; git checkout web/package.json`
Expected: FAIL, `left: (Some("0.1.1"), Some("0.1.0"), Some("0.1.0"))`; then `web/package.json` is restored (`git status` shows it unchanged).

- [ ] **Step 7: Run the full suites and commit**

Run: `cargo fmt --all --check && cargo test --workspace --locked && (cd web && npx vitest run)`
Expected: all pass (542 Rust, 341 web).

```bash
git add web/src/version.ts web/src/version.test.ts web/vite.config.ts web/src/sit-flow.ts tests/version.rs
git commit -m "Give pulse one version, from Cargo.toml and package.json, checked to agree

The web app stamped sits with a hand-written 'pulse 0.1.0 (web)', which
a version bump would leave behind. It now reads package.json's version
at build time, and a test fails when package.json, the core and the
CLI's dependency on it name different versions, so a release tag can
name them all.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: The crates carry the dashboard

**Files:**
- Create: `scripts/check-package.sh`
- Modify: `Cargo.toml`, `crates/pulse-core/Cargo.toml`

**Interfaces:**
- Consumes: a built `web/dist` (`npm run build` in `web/`).
- Produces: `sh scripts/check-package.sh`, which Tasks 5 (CI) and 6 (the crates.io job) run, exiting 0 only when both crates package and build and `pilgrim-pulse`'s package holds `web/dist/index.html` and nothing under `web/src/`.

Two things this task learned while the plan was built. Cargo counts the built dashboard as uncommitted, because git ignores it, so packaging needs `--allow-dirty`; the script therefore insists the rest of the tree is committed, so nothing else uncommitted can slip into a package. And `include` patterns match at any depth unless anchored with a leading `/`: an unanchored `README.md` pulled 130 files out of `web/node_modules`.

- [ ] **Step 1: Build the dashboard**

Run: `cd web && npm run build`
Expected: the build succeeds; `web/dist/index.html` exists.

- [ ] **Step 2: Write the check**

`scripts/check-package.sh`:

```sh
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
```

Run: `chmod +x scripts/check-package.sh && shellcheck scripts/check-package.sh`
Expected: no output.

- [ ] **Step 3: Commit the check, which the script needs before it will run**

```bash
git add scripts/check-package.sh
git commit -m "Add a check that pilgrim-pulse's package carries the dashboard

It packages both crates as cargo publish would, without publishing, and
fails unless the package holds the built dashboard and none of the web
app's sources. It fails until the next commit gives the crates their
include lists; nothing runs it yet.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 4: Run it to see it fail**

Run: `sh scripts/check-package.sh`
Expected: exit 1, "check-package: web/dist/index.html isn't in the package; build the dashboard first (npm run build in web/)". (Without an `include` list the package holds the web sources and not `web/dist`, which git ignores.)

- [ ] **Step 5: Give both crates an `include` list**

`Cargo.toml`:

```diff
diff --git a/Cargo.toml b/Cargo.toml
index c946992..7d75531 100644
--- a/Cargo.toml
+++ b/Cargo.toml
@@ -11,6 +11,9 @@ description = "Record a Polar H10 while you meditate and turn each sit into art
 repository = "https://github.com/walktalkmeditate/pulse"
 keywords = ["meditation", "heart-rate", "hrv", "polar", "cli"]
 categories = ["command-line-utilities"]
+# The built dashboard (web/dist) ships in the package, so `cargo install` gives
+# a whole `pulse open`; the web app's sources and the tests stay out.
+include = ["/src/**", "/build.rs", "/README.md", "/LICENSE", "/web/dist/**"]
 
 [features]
 default = ["audio"]
```

`crates/pulse-core/Cargo.toml`:

```diff
diff --git a/crates/pulse-core/Cargo.toml b/crates/pulse-core/Cargo.toml
index d16e54f..afb17e6 100644
--- a/crates/pulse-core/Cargo.toml
+++ b/crates/pulse-core/Cargo.toml
@@ -6,6 +6,7 @@ rust-version = "1.99"
 license = "MIT"
 description = "Pure, I/O-free core of pulse: Polar H10 decoding, the session format, and the sit engine."
 repository = "https://github.com/walktalkmeditate/pulse"
+include = ["/src/**"]
 
 [lib]
 name = "pulse_core"
```

- [ ] **Step 6: Commit, then run the check**

```bash
git add Cargo.toml crates/pulse-core/Cargo.toml
git commit -m "Ship the built dashboard in pilgrim-pulse's crates.io package

cargo install builds pulse from the package, so without web/dist in it
pulse open would only say it was built without its dashboard. Explicit
include lists put the dashboard in and keep the web app's sources, the
tests and the docs out, anchored to each crate's root.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Run: `sh scripts/check-package.sh; echo "exit $?"; cargo package -p pilgrim-pulse --list --locked --allow-dirty | awk -F/ '{print $1}' | sort | uniq -c`
Expected: exit 0 and "check-package: both crates package and build, and pilgrim-pulse carries the dashboard" (after "ignoring test" warnings: the tests stay out of the package); the list holds `src`, `web` (37 files, all under `web/dist`), `build.rs`, `LICENSE`, `README.md`, `Cargo.toml`, `Cargo.toml.orig`, `Cargo.lock` and `.cargo_vcs_info.json`, and nothing from `web/node_modules`.

- [ ] **Step 7: Install pulse from its package, as `cargo install` from crates.io would**

The core isn't on crates.io yet, so point the install at its package.

Run:
```bash
S=$(mktemp -d)
cargo install --locked --path target/package/pilgrim-pulse-0.1.0 --root "$S/install" \
  --config "patch.crates-io.pilgrim-pulse-core.path=\"$PWD/target/package/pilgrim-pulse-core-0.1.0\""
"$S/install/bin/pulse" --version
mkdir -p "$S/data" "$S/config" "$S/home"
XDG_DATA_HOME="$S/data" XDG_CONFIG_HOME="$S/config" HOME="$S/home" "$S/install/bin/pulse" open --simulated --no-browser > "$S/open.log" 2>&1 &
sleep 3; url=$(grep -oE 'http://127.0.0.1:[0-9]+' "$S/open.log"); curl -s "$url/" | grep -o '<title>[^<]*'; kill %1
```
Expected: `pulse 0.1.0`, then `<title>pulse — a meditation recorder for the Polar H10`: the installed pulse serves the dashboard.

---

### Task 3: The installers

**Files:**
- Create: `install.sh`, `install.ps1`

**Interfaces:**
- Consumes: release assets named as in Global Constraints, and `checksums.txt` (Task 6 makes them).
- Produces: `sh install.sh` (macOS, Linux) and `install.ps1` (Windows), each honoring `PULSE_VERSION`; Task 5 lints them, Task 8 runs `install.sh`.

- [ ] **Step 1: Write `install.sh`**

`install.sh`:

```sh
#!/bin/sh
# pulse installer (macOS / Linux). Downloads the latest release binary, checks
# it against the release's checksums, and installs it to ~/.local/bin.
# PULSE_VERSION=v0.1.0 installs that release instead of the latest.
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
    tag="$PULSE_VERSION"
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
```

Run: `shellcheck install.sh`
Expected: no output.

- [ ] **Step 2: Prove its flow against a real release**

pulse has no release yet, so run a copy pointed at meditate's, into a scratch home. It installs a chosen release, then the latest over it (Review Focus 3), then refuses a tampered checksum.

Run:
```bash
S=$(mktemp -d); mkdir -p "$S/home"
sed -e 's#REPO="walktalkmeditate/pulse"#REPO="walktalkmeditate/meditate-cli"#' -e 's#^BIN="pulse"#BIN="meditate"#' install.sh > "$S/probe.sh"
HOME="$S/home" PULSE_VERSION=v0.4.0 sh "$S/probe.sh" && "$S/home/.local/bin/meditate" --version
HOME="$S/home" sh "$S/probe.sh" && "$S/home/.local/bin/meditate" --version
sed 's#expected="$(grep#expected="0$(grep#' "$S/probe.sh" > "$S/bad.sh"
HOME="$S/home" PULSE_VERSION=v0.4.0 sh "$S/bad.sh"; echo "exit $?"
```
Expected: "Installed meditate v0.4.0 to …/home/.local/bin/meditate" with the PATH hint and `meditate 0.4.0`; then the latest release installed over it, with its newer version; then "pulse: the download doesn't match its checksum; nothing was installed" and `exit 1`.

- [ ] **Step 3: Write `install.ps1`**

`install.ps1`:

```powershell
# pulse installer (Windows). Downloads the latest release, checks it against
# the release's checksums, and installs it to %LOCALAPPDATA%\Programs\pulse.
# $env:PULSE_VERSION = "v0.1.0" installs that release instead of the latest.
$ErrorActionPreference = "Stop"

$repo = "walktalkmeditate/pulse"
$bin = "pulse"

$arch = switch ($env:PROCESSOR_ARCHITECTURE) {
    "AMD64" { "x86_64" }
    default { throw "pulse: there's no prebuilt binary for '$($env:PROCESSOR_ARCHITECTURE)' Windows yet; install it with: cargo install --locked pilgrim-pulse" }
}
$target = "$arch-pc-windows-msvc"

if ($env:PULSE_VERSION) {
    $tag = $env:PULSE_VERSION
} else {
    $headers = @{}
    if ($env:GITHUB_TOKEN) { $headers["Authorization"] = "Bearer $($env:GITHUB_TOKEN)" }
    $release = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$repo/releases/latest"
    $tag = $release.tag_name
    if (-not $tag) { throw "pulse: could not find the latest release (GitHub rate limit? set GITHUB_TOKEN)" }
}

$base = "https://github.com/$repo/releases/download/$tag"
$archive = "$bin-$target.zip"
$tmp = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([System.Guid]::NewGuid()))

try {
    Invoke-WebRequest -Uri "$base/$archive" -OutFile (Join-Path $tmp $archive)
    Invoke-WebRequest -Uri "$base/checksums.txt" -OutFile (Join-Path $tmp "checksums.txt")

    $expected = (Get-Content (Join-Path $tmp "checksums.txt") |
        Where-Object { $_ -match [Regex]::Escape($archive) + '$' } |
        ForEach-Object { ($_ -split '\s+')[0] }) | Select-Object -First 1
    $actual = (Get-FileHash -Algorithm SHA256 (Join-Path $tmp $archive)).Hash.ToLower()
    if (-not $expected -or $expected.ToLower() -ne $actual) {
        throw "pulse: the download doesn't match its checksum; nothing was installed"
    }

    Expand-Archive -Path (Join-Path $tmp $archive) -DestinationPath $tmp -Force
    $dest = Join-Path $env:LOCALAPPDATA "Programs\pulse"
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item -Force (Join-Path $tmp "$bin-$target\$bin.exe") (Join-Path $dest "$bin.exe")

    Write-Host "Installed $bin $tag to $dest\$bin.exe"
    if ($env:PATH -notlike "*$dest*") {
        Write-Host "Add $dest to your PATH to run '$bin'."
    }
}
finally {
    Remove-Item -Recurse -Force $tmp
}
```

There's no PowerShell here: Task 5's Windows CI job parses it.

- [ ] **Step 4: Commit**

```bash
git add install.sh install.ps1
git commit -m "Add one-line installers for macOS, Linux and Windows

meditate's installers with pulse's names: each finds the latest
release, refuses an archive whose checksum doesn't match, installs to
~/.local/bin or %LOCALAPPDATA%\\Programs\\pulse, and says when that
isn't on PATH. PULSE_VERSION installs a chosen release, which the
rehearsal uses; Linux and Windows on ARM are told to use cargo install.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: The Homebrew formula

**Files:**
- Create: `.github/pulse.rb.tpl`, `scripts/render-formula.sh`

**Interfaces:**
- Consumes: a release tag and its `checksums.txt`.
- Produces: `sh scripts/render-formula.sh <tag> <checksums.txt>`, printing `Formula/pulse.rb`; Task 6's homebrew job runs it.

meditate renders its formula with `envsubst`; a small script with `sed` lets this be checked here, and spares the runner a package.

- [ ] **Step 1: Write the template and the script**

`.github/pulse.rb.tpl`:

```ruby
class Pulse < Formula
  desc "Meditation recorder for the Polar H10: every sit leaves a seal"
  homepage "https://pulse.pilgrimapp.org"
  version "${VERSION}"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/walktalkmeditate/pulse/releases/download/${TAG}/pulse-aarch64-apple-darwin.tar.gz"
      sha256 "${SHA256_MAC_ARM}"
    end
    on_intel do
      url "https://github.com/walktalkmeditate/pulse/releases/download/${TAG}/pulse-x86_64-apple-darwin.tar.gz"
      sha256 "${SHA256_MAC_X86}"
    end
  end

  on_linux do
    on_intel do
      url "https://github.com/walktalkmeditate/pulse/releases/download/${TAG}/pulse-x86_64-unknown-linux-gnu.tar.gz"
      sha256 "${SHA256_LINUX_X86}"
    end
  end

  def install
    bin.install "pulse"
  end

  test do
    assert_match "pulse #{version}", shell_output("#{bin}/pulse --version")
  end
end
```

`scripts/render-formula.sh`:

```sh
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
```

Run: `chmod +x scripts/render-formula.sh && shellcheck scripts/render-formula.sh`
Expected: no output.

- [ ] **Step 2: Render a formula and check it**

Run:
```bash
S=$(mktemp -d)
printf 'aaaa1111  pulse-aarch64-apple-darwin.tar.gz\nbbbb2222  pulse-x86_64-apple-darwin.tar.gz\ncccc3333  pulse-x86_64-unknown-linux-gnu.tar.gz\ndddd4444  pulse-x86_64-pc-windows-msvc.zip\n' > "$S/sums.txt"
sh scripts/render-formula.sh v0.1.0-rc.1 "$S/sums.txt" > "$S/pulse.rb" && ruby -c "$S/pulse.rb" && grep -cE 'sha256 "(aaaa1111|bbbb2222|cccc3333)"' "$S/pulse.rb" && grep -c '\${' "$S/pulse.rb"
grep -v linux "$S/sums.txt" > "$S/short.txt"; sh scripts/render-formula.sh v0.1.0 "$S/short.txt" > /dev/null; echo "exit $?"
sh scripts/render-formula.sh 'v0.1.0/x' "$S/sums.txt" > /dev/null; echo "exit $?"
```
Expected: `Syntax OK`, `3` (each checksum in place), `0` (no placeholder left); then "render-formula: pulse-x86_64-unknown-linux-gnu.tar.gz isn't in …" and `exit 1`; then "render-formula: 'v0.1.0/x' isn't a version tag like v0.1.0 or v0.1.0-rc.1" and `exit 1`.

- [ ] **Step 3: Commit**

```bash
git add .github/pulse.rb.tpl scripts/render-formula.sh
git commit -m "Add the Homebrew formula and the script that renders it

The formula installs pulse on Apple silicon and Intel Macs and on x86_64
Linux, from a release's archives; the script fills in a tag and its
checksums, refusing a missing archive or anything that isn't a version
tag, so the workflow and a local check render it the same way.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: CI on Windows, with the installers and the package check

**Files:**
- Modify: `.github/workflows/ci.yml`, `tests/paths.rs`, `tests/export.rs`

**Interfaces:**
- Consumes: `scripts/check-package.sh` (Task 2); `install.sh`, `install.ps1` (Task 3); `scripts/render-formula.sh` (Task 4).
- Produces: CI that runs on every push, on any branch, with a `windows` job.

The tests were run on Windows while the plan was built, from a temporary branch: all passed but two, and both were the tests' own assumptions. `/tmp/../etc` isn't absolute on Windows (no drive letter), so pulse rightly refuses it as "not absolute" before it looks for `..`. And the export test expected Unix's wording for its OS error, "Is a directory", where Windows says "Access is denied. (os error 5)". With the two changes below, the whole suite passed on Windows.

- [ ] **Step 1: Make the two tests hold on Windows**

`tests/paths.rs`:

```diff
diff --git a/tests/paths.rs b/tests/paths.rs
index 6ea0b96..3a758fe 100644
--- a/tests/paths.rs
+++ b/tests/paths.rs
@@ -24,8 +24,9 @@ fn rejects_a_relative_base_dir() {
 
 #[test]
 fn rejects_a_base_dir_that_climbs_out() {
+    let climbing = std::env::temp_dir().join("..").join("etc");
     assert!(matches!(
-        validate_base_dir(Path::new("/tmp/../etc")),
+        validate_base_dir(&climbing),
         Err(PathError::Traversal(_))
     ));
 }
```

`tests/export.rs`:

```diff
diff --git a/tests/export.rs b/tests/export.rs
index 051259e..bb0c440 100644
--- a/tests/export.rs
+++ b/tests/export.rs
@@ -178,6 +178,6 @@ fn a_failed_export_says_why_even_when_its_unfinished_file_will_not_go() {
     let err = export_all(sits.path(), &out.path().join("all.zip")).unwrap_err();
     let said = format!("{err:#}");
     assert!(said.contains("couldn't export to"), "{said}");
-    assert!(said.contains("Is a directory"), "{said}");
+    assert!(said.contains("(os error "), "{said}");
     assert!(said.contains("couldn't remove the unfinished"), "{said}");
 }
```

Run: `cargo test --test paths --test export`
Expected: both pass here (6 and 9 tests).

- [ ] **Step 2: Run CI on every push, on Windows too, with the installers and the package check**

`.github/workflows/ci.yml`:

```diff
diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml
index 9293f0e..5f24ba9 100644
--- a/.github/workflows/ci.yml
+++ b/.github/workflows/ci.yml
@@ -1,8 +1,9 @@
 name: ci
 
+# Every push runs it, on any branch, so a branch is checked (on Windows too)
+# before it merges.
 on:
   push:
-    branches: [main]
   pull_request:
 
 jobs:
@@ -19,6 +20,7 @@ jobs:
       - run: cargo fmt --all --check
       - run: cargo clippy --workspace --all-targets -- -D warnings
       - run: cargo test --workspace --locked
+      - run: shellcheck install.sh scripts/*.sh web/scripts/*.sh
 
   macos:
     runs-on: macos-latest
@@ -29,6 +31,21 @@ jobs:
           toolchain: 1.99.1
       - run: cargo test --workspace --locked
 
+  windows:
+    runs-on: windows-latest
+    steps:
+      - uses: actions/checkout@v6
+      - uses: dtolnay/rust-toolchain@master
+        with:
+          toolchain: 1.99.1
+      - name: install.ps1 parses
+        shell: pwsh
+        run: |
+          $errors = $null
+          [System.Management.Automation.Language.Parser]::ParseFile("$PWD\install.ps1", [ref]$null, [ref]$errors) | Out-Null
+          if ($errors) { $errors; exit 1 }
+      - run: cargo test --workspace --locked
+
   wasm:
     runs-on: ubuntu-latest
     steps:
@@ -64,3 +81,8 @@ jobs:
         working-directory: web
       - run: npm test
         working-directory: web
+      # With the dashboard built, both crates package as `cargo publish` would,
+      # and pilgrim-pulse's package carries the dashboard.
+      - name: Install Linux Bluetooth and audio headers
+        run: sudo apt-get update && sudo apt-get install -y libdbus-1-dev libasound2-dev pkg-config
+      - run: sh scripts/check-package.sh
```

Run: `actionlint .github/workflows/ci.yml && shellcheck install.sh scripts/*.sh web/scripts/*.sh`
Expected: no output.

- [ ] **Step 3: Commit and push the branch, and watch CI**

```bash
git add .github/workflows/ci.yml tests/paths.rs tests/export.rs
git commit -m "Run CI on every push, on Windows too, with the installers and packages

pulse ships a Windows binary, so its tests now run on Windows; two
assumed Unix (a path without a drive letter, Unix's wording for an OS
error) and now hold on both. CI also checks the shell scripts, parses
install.ps1, and packages both crates with the dashboard, and runs on
any branch so a branch is checked before it merges.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push -u origin stage-5a-release
gh run watch "$(gh run list --branch stage-5a-release --workflow ci.yml --limit 1 --json databaseId --jq '.[0].databaseId')" --exit-status
```
Expected: every job passes: `gate`, `macos`, `windows`, `wasm` and `web` (which ends with the package check). If GitHub reports a macOS job "was not acquired by Runner", run `gh run rerun <id> --failed`: that's GitHub's capacity, not the code.

---

### Task 6: The release workflow

**Files:**
- Create: `.github/workflows/release.yml`

**Interfaces:**
- Consumes: `scripts/check-package.sh` (Task 2), `scripts/render-formula.sh` (Task 4), the `release` environment (Task 7, needed on release day only), the secret `HOMEBREW_TAP_TOKEN` (release day only).
- Produces: on a `v*` tag, the jobs `versions`, `web`, `build` (four), `release`, `crates` and `homebrew`; the artifacts `dashboard`, one per target, `checksums`, and for a rehearsal `formula`.

A tag's version must agree with `Cargo.toml` and `web/package.json` (for `v0.1.0-rc.1`, the part before the hyphen). Nothing publishes unless all four builds pass: `release` and `crates` both wait for `build`. The `homebrew` job reads the checksums from this run's artifact, since a release's files can't be fetched by tag until it's published; run by hand with a tag, it fetches them from that published release.

- [ ] **Step 1: Write the workflow**

`.github/workflows/release.yml`:

```yaml
name: release

# A version tag releases pulse: four binaries with the dashboard built in, a
# GitHub release, both crates on crates.io, and the Homebrew formula. A tag
# with a hyphen (v0.1.0-rc.1) rehearses all of it without publishing outside
# GitHub: a pre-release, no crates, and the formula kept as an artifact.
# Run by hand with a tag to render the formula again for an existing release.
on:
  push:
    tags: ["v*"]
  workflow_dispatch:
    inputs:
      tag:
        description: "Existing release tag to render the Homebrew formula for again"
        required: true

permissions:
  contents: read

concurrency:
  group: release-${{ github.event.inputs.tag || github.ref_name }}
  cancel-in-progress: false

jobs:
  versions:
    if: github.event_name == 'push'
    runs-on: ubuntu-latest
    outputs:
      rehearsal: ${{ steps.check.outputs.rehearsal }}
    steps:
      - uses: actions/checkout@v6
      - uses: dtolnay/rust-toolchain@master
        with:
          toolchain: 1.99.1
      - id: check
        name: The tag, the crates and the web app name one version
        run: |
          set -euo pipefail
          tag="${GITHUB_REF_NAME#v}"
          crate="$(cargo metadata --no-deps --format-version 1 --locked \
            | jq -r '.packages[] | select(.name == "pilgrim-pulse") | .version')"
          web="$(jq -r .version web/package.json)"
          version="${tag%%-*}"
          if [ "$version" != "$crate" ] || [ "$version" != "$web" ]; then
            echo "tag $GITHUB_REF_NAME names $version; Cargo.toml says $crate and web/package.json $web" >&2
            exit 1
          fi
          case "$tag" in
            *-*) echo "rehearsal=true" >> "$GITHUB_OUTPUT" ;;
            *) echo "rehearsal=false" >> "$GITHUB_OUTPUT" ;;
          esac

  web:
    needs: versions
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: dtolnay/rust-toolchain@master
        with:
          toolchain: 1.99.1
          targets: wasm32-unknown-unknown
      # The wasm-bindgen CLI must match the library pinned in crates/pulse-wasm/Cargo.toml.
      - uses: actions/cache@v6
        with:
          path: target/tools
          key: wasm-bindgen-cli-0.2.130
      - run: test -x target/tools/bin/wasm-bindgen || cargo install wasm-bindgen-cli --version 0.2.130 --locked --root target/tools
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: npm
          cache-dependency-path: web/package-lock.json
      - run: npm ci
        working-directory: web
      - run: npm run build
        working-directory: web
      - uses: actions/upload-artifact@v7
        with:
          name: dashboard
          path: web/dist

  build:
    needs: web
    strategy:
      matrix:
        include:
          - os: macos-14
            target: aarch64-apple-darwin
            archive: tar.gz
          # Cross-compiled on the arm64 runner: GitHub's Intel macOS runners
          # are scarce and being retired.
          - os: macos-14
            target: x86_64-apple-darwin
            archive: tar.gz
          - os: ubuntu-latest
            target: x86_64-unknown-linux-gnu
            archive: tar.gz
          - os: windows-latest
            target: x86_64-pc-windows-msvc
            archive: zip
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v6
      - uses: dtolnay/rust-toolchain@master
        with:
          toolchain: 1.99.1
          targets: ${{ matrix.target }}
      - name: Install Linux Bluetooth and audio headers
        if: runner.os == 'Linux'
        run: sudo apt-get update && sudo apt-get install -y libdbus-1-dev libasound2-dev pkg-config
      - uses: actions/download-artifact@v8
        with:
          name: dashboard
          path: web/dist
      - run: cargo build --release --locked --target ${{ matrix.target }}

      - name: Package (unix)
        if: matrix.archive == 'tar.gz'
        run: |
          staging="pulse-${{ matrix.target }}"
          mkdir "$staging"
          cp "target/${{ matrix.target }}/release/pulse" "$staging/"
          cp LICENSE README.md "$staging/"
          tar -czf "$staging.tar.gz" "$staging"
          shasum -a 256 "$staging.tar.gz" > "$staging.sha256"

      - name: Package (windows)
        if: matrix.archive == 'zip'
        shell: pwsh
        run: |
          $staging = "pulse-${{ matrix.target }}"
          New-Item -ItemType Directory $staging | Out-Null
          Copy-Item "target/${{ matrix.target }}/release/pulse.exe" $staging
          Copy-Item LICENSE, README.md $staging
          Compress-Archive -Path $staging -DestinationPath "$staging.zip"
          $hash = (Get-FileHash -Algorithm SHA256 "$staging.zip").Hash.ToLower()
          "$hash  $staging.zip" | Out-File "$staging.sha256" -Encoding ascii

      - uses: actions/upload-artifact@v7
        with:
          name: ${{ matrix.target }}
          path: pulse-${{ matrix.target }}.*

  release:
    needs: [versions, build]
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - uses: actions/download-artifact@v8
        with:
          path: dist
          pattern: "*-*-*"
          merge-multiple: true
      - name: Gather checksums.txt
        run: find dist -name '*.sha256' -exec cat {} + | sort -k2 > dist/checksums.txt
      - uses: actions/upload-artifact@v7
        with:
          name: checksums
          path: dist/checksums.txt
      # A rehearsal is published, so install.sh can download it (GitHub serves
      # a draft's files only to the repository's members), but as a
      # pre-release, which is never the latest.
      - uses: softprops/action-gh-release@v3
        with:
          prerelease: ${{ needs.versions.outputs.rehearsal == 'true' }}
          make_latest: ${{ needs.versions.outputs.rehearsal == 'false' }}
          generate_release_notes: true
          files: |
            dist/*.tar.gz
            dist/*.zip
            dist/checksums.txt

  # crates.io through Trusted Publishing (OIDC), so no token is stored: each
  # crate has a Trusted Publisher for walktalkmeditate/pulse, workflow
  # release.yml, environment release. A version already on crates.io (such as
  # the first, published by hand) is skipped.
  crates:
    needs: [versions, build]
    if: needs.versions.outputs.rehearsal == 'false'
    runs-on: ubuntu-latest
    environment: release
    permissions:
      id-token: write
      contents: read
    steps:
      - uses: actions/checkout@v6
      - uses: dtolnay/rust-toolchain@master
        with:
          toolchain: 1.99.1
      - name: Install Linux Bluetooth and audio headers
        run: sudo apt-get update && sudo apt-get install -y libdbus-1-dev libasound2-dev pkg-config
      - uses: actions/download-artifact@v8
        with:
          name: dashboard
          path: web/dist
      - run: sh scripts/check-package.sh
      - uses: rust-lang/crates-io-auth-action@v1
        id: auth
      - name: Publish pilgrim-pulse-core, then pilgrim-pulse
        env:
          CARGO_REGISTRY_TOKEN: ${{ steps.auth.outputs.token }}
        run: |
          set -euo pipefail
          publish() {
            pkg="$1"
            ver="$(cargo metadata --no-deps --format-version 1 --locked \
              | jq -r --arg p "$pkg" '.packages[] | select(.name == $p) | .version')"
            if curl -sfI "https://static.crates.io/crates/$pkg/$pkg-$ver.crate" >/dev/null; then
              echo "$pkg $ver is already on crates.io; skipping"
            else
              cargo publish -p "$pkg" --locked --allow-dirty
            fi
          }
          publish pilgrim-pulse-core
          publish pilgrim-pulse

  # The Homebrew formula, rendered from the release's checksums. A rehearsal
  # keeps it as an artifact; a release pushes it to the tap. Run by hand with a
  # tag, it renders the formula again from that published release.
  homebrew:
    needs: release
    if: always() && (github.event_name == 'workflow_dispatch' || needs.release.result == 'success')
    runs-on: ubuntu-latest
    env:
      TAG: ${{ github.event.inputs.tag || github.ref_name }}
    steps:
      - uses: actions/checkout@v6
      - name: The release's checksums, from this run
        if: github.event_name == 'push'
        uses: actions/download-artifact@v8
        with:
          name: checksums
      - name: The release's checksums, from the published release
        if: github.event_name == 'workflow_dispatch'
        env:
          GH_TOKEN: ${{ github.token }}
        run: gh release download "$TAG" --repo "$GITHUB_REPOSITORY" --pattern checksums.txt --clobber
      - name: Render the formula
        run: sh scripts/render-formula.sh "$TAG" checksums.txt > pulse.rb
      - name: Keep a rehearsal's formula
        if: contains(env.TAG, '-')
        uses: actions/upload-artifact@v7
        with:
          name: formula
          path: pulse.rb
      - name: Check out the tap
        if: ${{ !contains(env.TAG, '-') }}
        uses: actions/checkout@v6
        with:
          repository: walktalkmeditate/homebrew-tap
          token: ${{ secrets.HOMEBREW_TAP_TOKEN }}
          path: tap
      - name: Push the formula to the tap
        if: ${{ !contains(env.TAG, '-') }}
        run: |
          set -euo pipefail
          cp pulse.rb tap/Formula/pulse.rb
          cd tap
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add Formula/pulse.rb
          git commit -m "pulse ${TAG#v}" || { echo "the formula is already current"; exit 0; }
          git push
```

- [ ] **Step 2: Lint it**

Run: `actionlint .github/workflows/release.yml && yamllint -d '{extends: relaxed, rules: {line-length: disable}}' .github/workflows/release.yml`
Expected: no output. (actionlint also runs shellcheck over each `run:` script.)

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/release.yml
git commit -m "Add the release workflow: a tag builds, releases and publishes pulse

In meditate's shape, with the dashboard built once for the four
binaries and the crates.io package. A tag with a hyphen rehearses:
a published pre-release, never the latest, with no crates and the
formula kept as an artifact. A tag must name the crates' and the web
app's version, and nothing publishes unless all four builds pass.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```
Expected: the push's CI passes, as in Task 5.

---

### Task 7: Stage 5a in the plan, and the release environment

**Files:**
- Modify: `IMPLEMENTATION_PLAN.md`

**Interfaces:**
- Produces: the repository's `release` environment, deployable only from `v*` tags, which the `crates` job runs in and crates.io's Trusted Publishers will name.

- [ ] **Step 1: Split Stage 5 into 5a and 5b, with release day**

`IMPLEMENTATION_PLAN.md`:

```diff
diff --git a/IMPLEMENTATION_PLAN.md b/IMPLEMENTATION_PLAN.md
index 7634b6d..8a31029 100644
--- a/IMPLEMENTATION_PLAN.md
+++ b/IMPLEMENTATION_PLAN.md
@@ -2,7 +2,7 @@
 
 Spec: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`
 
-The spec's six delivery stages are merged into five here: release work joins the scenes stage. Stage 3 is split into 3a, 3b, and 3c, and Stage 4 into 4a and 4b, each with its own spec and plan. Each stage gets its own detailed plan under `docs/superpowers/plans/` when it starts, written against what the earlier stages actually produced (real H10 packets, real sits).
+The spec's six delivery stages are merged into five here: release work joins the scenes stage. Stage 3 is split into 3a, 3b, and 3c, Stage 4 into 4a and 4b, and Stage 5 into 5a (releases) and 5b (scenes), each with its own spec and plan. Each stage gets its own detailed plan under `docs/superpowers/plans/` when it starts, written against what the earlier stages actually produced (real H10 packets, real sits).
 
 Everything so far was checked against a simulated strap; the checks that need the real H10, from every stage, are gathered in `docs/real-strap-checks.md`.
 
@@ -70,8 +70,23 @@ Everything so far was checked against a simulated strap; the checks that need th
 **Status**: Complete (checked in headless Chrome on simulated sits with both scenes, and with a stand-in Web Bluetooth strap sending heartbeats: a sit kept and read by `pulse import`, a reload mid-sit recovered, a strap that won't start; a real H10 in desktop and Android Chrome, and a closed tab, still to try)
 **Launch**: done 2026-12-21. `walktalkmeditate/pulse` is public, with a README (pictures from simulated sits) and the MIT license. Pages builds from GitHub Actions on every push to `main` and serves pulse.pilgrimapp.org through a DNS-only Cloudflare CNAME to `walktalkmeditate.github.io`, with HTTPS enforced.
 
-## Stage 5: Scenes and release
-**Goal**: Wet paper, Lantern, and Night sky in terminal and web; the heart bell; replay at 60×, with the music-box replay (each breath-dash plucks a note pitched by heart rate); sample sits; release pipeline (Homebrew tap, crates.io, binaries, install scripts), and the README's install section to match.
-**Success Criteria**: All five scenes selectable in both front ends; `brew install walktalkmeditate/tap/pulse` installs a working `pulse`.
+## Stage 5a: Releases
+**Goal**: `pulse` installs as `meditate` and `talk` do. A version tag builds binaries for Apple silicon and Intel Macs, x86_64 Linux and x86_64 Windows with the dashboard built in, makes a GitHub release, publishes `pilgrim-pulse-core` and `pilgrim-pulse` to crates.io, and pushes the Homebrew formula; `install.sh` and `install.ps1` install a release. A tag with a hyphen rehearses all of it without publishing outside GitHub.
+**Success Criteria**: The rehearsal tag `v0.1.0-rc.1` leaves a draft pre-release whose `install.sh` install runs `pulse --version` and `pulse open` with its dashboard on this Mac. On release day, `v0.1.0` reaches crates.io, GitHub releases and the tap, and each install gives a working `pulse`.
+**Tests**: One version across the crates and the web app (Rust and Vitest); `scripts/check-package.sh` in CI, packaging both crates and checking the dashboard is in; the tests on Windows in CI; the installers through shellcheck and PowerShell's parser; `scripts/render-formula.sh`; the rehearsal.
+**Spec**: `docs/superpowers/specs/2026-12-21-pulse-stage-5a-release-design.md`
+**Plan**: `docs/superpowers/plans/2026-12-21-pulse-stage-5a-release.md`
+**Status**: In Progress
+**Release day** (once `docs/real-strap-checks.md` passes):
+1. The author gives `walktalkmeditate/pulse` access to the organization's `HOMEBREW_TAP_TOKEN` (organization Settings → Secrets and variables → Actions → the secret → Repository access), or adds the same secret to the repository.
+2. The author publishes both crates the first time from a clean checkout of the release commit, logged in to crates.io with a token from their account: `(cd web && npm ci && npm run build)`, `sh scripts/check-package.sh`, then `cargo publish -p pilgrim-pulse-core --locked --allow-dirty` and `cargo publish -p pilgrim-pulse --locked --allow-dirty`. (If crates.io by then accepts a Trusted Publisher for a crate that doesn't exist yet, this step is dropped.)
+3. The author adds a Trusted Publisher on crates.io for each crate: repository `walktalkmeditate/pulse`, workflow `release.yml`, environment `release`.
+4. Tag `v0.1.0` and push it. The workflow builds, makes the release, skips the crates already on crates.io, and pushes the formula.
+5. Check the release page and the formula in the tap, `install.sh` into a scratch home folder, and `cargo install --locked pilgrim-pulse` into a scratch folder; the author runs `brew install walktalkmeditate/tap/pulse` to check it on their own machine.
+6. One commit: the README's install section takes the siblings' order (Homebrew, Cargo, the one-line installers, from source), says Linux needs libdbus and ALSA at run time and that Windows is built and tested in CI but not yet tried with a strap; this stage's status becomes Complete.
+
+## Stage 5b: Scenes
+**Goal**: Wet paper, Lantern, and Night sky in terminal and web; the heart bell; replay at 60×, with the music-box replay (each breath-dash plucks a note pitched by heart rate); sample sits.
+**Success Criteria**: All five scenes selectable in both front ends.
 **Tests**: Scene determinism and reference images for each scene; scenes run without breath data; heart-bell beat prediction.
 **Status**: Not Started
```

- [ ] **Step 2: Create the `release` environment, for `v*` tags only**

Run:
```bash
gh api -X PUT repos/walktalkmeditate/pulse/environments/release \
  -F 'deployment_branch_policy[protected_branches]=false' \
  -F 'deployment_branch_policy[custom_branch_policies]=true'
gh api -X POST repos/walktalkmeditate/pulse/environments/release/deployment-branch-policies -f name='v*' -f type=tag
gh api repos/walktalkmeditate/pulse/environments/release --jq '.deployment_branch_policy'
gh api repos/walktalkmeditate/pulse/environments/release/deployment-branch-policies --jq '.branch_policies[] | "\(.type) \(.name)"'
```
Expected: `{"custom_branch_policies":true,"protected_branches":false}` and `tag v*`.

- [ ] **Step 3: Commit**

```bash
git add IMPLEMENTATION_PLAN.md
git commit -m "Split Stage 5 into releases and scenes, with release day written out

Releases come first and don't wait on the scenes. Release day's steps,
the ones only the author can take and the checks after, are now in the
plan, to run once the real-strap checks pass.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Task 8: The rehearsal

**Files:**
- Modify: `IMPLEMENTATION_PLAN.md` (Stage 5a's status)

**Interfaces:**
- Consumes: everything above, pushed; `v0.1.0-rc.1` tags the branch's head, and the workflow runs from the tagged commit, so the branch needn't be merged first.

- [ ] **Step 1: Note the tap's newest commit**

Run: `gh api repos/walktalkmeditate/homebrew-tap/commits/main --jq .sha`
Expected: a commit hash; Step 4 checks it hasn't changed.

- [ ] **Step 2: Tag the rehearsal and push the tag**

Run: `git tag v0.1.0-rc.1 && git push origin v0.1.0-rc.1`
Expected: the tag is pushed and a `release` run starts (`gh run list --workflow release.yml --limit 1`).

- [ ] **Step 3: Watch the run**

Run: `id=$(gh run list --workflow release.yml --limit 1 --json databaseId --jq '.[0].databaseId'); gh run watch "$id" --exit-status; gh run view "$id" --json jobs --jq '.jobs[] | "\(.name) \(.conclusion)"'`
Expected: success; `versions`, `web`, the four `build` jobs, `release` and `homebrew` succeed, and `crates` is `skipped`. If a macOS build "was not acquired by Runner", `gh run rerun "$id" --failed` and watch again.

- [ ] **Step 4: Check the pre-release and that nothing left GitHub**

Run:
```bash
gh release view v0.1.0-rc.1 --json isDraft,isPrerelease,assets --jq '[.isDraft, .isPrerelease, ([.assets[].name] | sort)]'
gh api repos/walktalkmeditate/homebrew-tap/commits/main --jq .sha
curl -s -o /dev/null -w '%{http_code}\n' https://crates.io/api/v1/crates/pilgrim-pulse -A 'pulse-release-check'
```
Expected: `[false, true, ["checksums.txt", "pulse-aarch64-apple-darwin.tar.gz", "pulse-x86_64-apple-darwin.tar.gz", "pulse-x86_64-pc-windows-msvc.zip", "pulse-x86_64-unknown-linux-gnu.tar.gz"]]`; the tap's hash from Step 1, unchanged; `404` (Review Focus 2).

- [ ] **Step 5: Install the rehearsal with `install.sh` and run it**

Run:
```bash
S=$(mktemp -d); mkdir -p "$S/home" "$S/data" "$S/config"
HOME="$S/home" PULSE_VERSION=v0.1.0-rc.1 sh install.sh
"$S/home/.local/bin/pulse" --version
XDG_DATA_HOME="$S/data" XDG_CONFIG_HOME="$S/config" HOME="$S/home" "$S/home/.local/bin/pulse" open --simulated --no-browser > "$S/open.log" 2>&1 &
sleep 3; url=$(grep -oE 'http://127.0.0.1:[0-9]+' "$S/open.log"); curl -s "$url/" | grep -o '<title>[^<]*'; kill %1
```
Expected: "Installed pulse v0.1.0-rc.1 to …/home/.local/bin/pulse"; `pulse 0.1.0`; `<title>pulse — a meditation recorder for the Polar H10`.

- [ ] **Step 6: Read the rehearsal's formula**

Run:
```bash
id=$(gh run list --workflow release.yml --limit 1 --json databaseId --jq '.[0].databaseId')
S=$(mktemp -d); gh run download "$id" -n formula -D "$S" && gh release download v0.1.0-rc.1 -p checksums.txt -D "$S"
ruby -c "$S/pulse.rb"
for f in pulse-aarch64-apple-darwin.tar.gz pulse-x86_64-apple-darwin.tar.gz pulse-x86_64-unknown-linux-gnu.tar.gz; do grep -q "$(grep " $f\$" "$S/checksums.txt" | awk '{print $1}')" "$S/pulse.rb" && echo "$f ok"; done
```
Expected: `Syntax OK`, and an `ok` line for each of the three archives.

- [ ] **Step 7: Run the whole workflow again, as a re-run after a failure would**

Run: `id=$(gh run list --workflow release.yml --limit 1 --json databaseId --jq '.[0].databaseId'); gh run rerun "$id" && sleep 10 && gh run watch "$id" --exit-status`
Expected: success again; the `release` job replaces the pre-release's files rather than failing on them (Review Focus 1), and `gh release view v0.1.0-rc.1 --json assets --jq '.assets | length'` still says `5`.

- [ ] **Step 8: Delete the pre-release, keeping the tag**

Run: `gh release delete v0.1.0-rc.1 --yes && gh release view v0.1.0-rc.1; git ls-remote --tags origin v0.1.0-rc.1`
Expected: "release not found", and the tag still listed.

- [ ] **Step 9: Record the rehearsal**

In `IMPLEMENTATION_PLAN.md`, Stage 5a's status:

```diff
-**Status**: In Progress
+**Status**: Rehearsed (`v0.1.0-rc.1`: the workflow, its re-run, the installer and the formula; the pre-release deleted after); ships on release day
```

```bash
git add IMPLEMENTATION_PLAN.md
git commit -m "Record Stage 5a's rehearsal

v0.1.0-rc.1 built all four binaries, made a pre-release that
install.sh installed and ran with its dashboard, rendered a formula
that matches the release's checksums, and ran a second time without
trouble; nothing reached crates.io or the tap.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```
