# pulse Stage 5a — Releases: Design

**Date:** 2026-12-21
**Status:** Approved in conversation, section by section
**Parent:** `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md` §9 (Shipping). Stage 5 of `IMPLEMENTATION_PLAN.md` is split: 5a is the releases, 5b the remaining scenes.

## 1. What this is

`pulse` installs the way `meditate` and `talk` do: `brew install walktalkmeditate/tap/pulse`, `cargo install --locked pilgrim-pulse`, a one-line installer for macOS and Linux and another for Windows, and binaries on GitHub releases for Apple silicon and Intel Macs, x86_64 Linux and x86_64 Windows. A version tag does all of it, from one workflow in the shape of meditate-cli's `release.yml`.

**When it ships.** Nothing has run against a real H10 yet, and a crates.io version can never be taken back. So the pipeline is built now and rehearsed with a pre-release tag (`v0.1.0-rc.1`) that publishes nothing outside GitHub; `v0.1.0` is tagged for real once the checks in `docs/real-strap-checks.md` pass.

**Success:**
- `v0.1.0-rc.1` leaves a pre-release holding four archives and `checksums.txt`. On this Mac, `install.sh` installs it from that tag into a scratch home folder; `pulse --version` says 0.1.0, and `pulse open --no-browser` serves the dashboard.
- On release day, `v0.1.0` puts both crates on crates.io, a release on GitHub with generated notes, and `Formula/pulse.rb` in the tap; the installers and `cargo install` give a working `pulse`.

**Out of scope:** the scenes of Stage 5b; an aarch64 Linux binary; signing or notarizing the macOS binaries; a changelog file.

## 2. The release workflow

`.github/workflows/release.yml` runs on a pushed `v*` tag, and by hand (`workflow_dispatch` with a `tag` input) to render the Homebrew formula again for an existing release, as meditate's does. A tag with a hyphen (`v0.1.0-rc.1`) is a **rehearsal**; any other is a **release**.

| Job | Rehearsal | Release |
|---|---|---|
| **versions**: the tag, `Cargo.toml`'s version and `web/package.json`'s agree, or the run fails before anything is built | runs | runs |
| **web**: builds the WebAssembly (wasm-bindgen 0.2.130, cached as in `pages.yml`) and the dashboard once (Node 24, `npm ci`, `npm run build`) and uploads `web/dist` | runs | runs |
| **build**: four targets, each downloading the dashboard into `web/dist` and running `cargo build --release --locked --target <target>` with Rust 1.99.1 | runs | runs |
| **release**: gathers the archives and `checksums.txt` into a GitHub release, with GitHub's generated notes | a **pre-release**, published so its files can be downloaded (GitHub serves a draft's files only to the repository's members), but never "latest" | a release |
| **crates**: in the `release` environment, through Trusted Publishing; downloads the dashboard, then publishes `pilgrim-pulse-core` and then `pilgrim-pulse`, skipping any version already on crates.io | skipped | runs |
| **homebrew**: renders `.github/pulse.rb.tpl` with the release's checksums | uploads the formula as a workflow artifact | pushes `Formula/pulse.rb` to `walktalkmeditate/homebrew-tap` |

**The four targets**, as meditate builds them but on `macos-latest`, since GitHub no longer runs meditate's `macos-14`: `aarch64-apple-darwin`; `x86_64-apple-darwin` cross-compiled on the same runner (GitHub's Intel macOS runners are scarce); `x86_64-unknown-linux-gnu` on `ubuntu-latest` inside an `ubuntu:22.04` container, with `libdbus-1-dev libasound2-dev pkg-config` and the build tools installed; `x86_64-pc-windows-msvc` on `windows-latest`.

**Archives:** `pulse-<target>.tar.gz` (`.zip` on Windows), each holding `pulse` (`pulse.exe`), `LICENSE` and `README.md`, with its SHA-256 beside it; `checksums.txt` gathers them.

## 3. What people install

- **crates.io.** `pilgrim-pulse-core` first, then `pilgrim-pulse`, whose command is `pulse`. `pulse-wasm` stays unpublished (`publish = false`). `pilgrim-pulse` carries the built dashboard, so `cargo install` gives a whole `pulse`, `pulse open` included: an explicit `include` list names its Rust sources, `build.rs`, `README.md`, `LICENSE` and `web/dist/**`, and leaves out the web sources, `node_modules`, the docs and the tests' fixtures. (Today, with no list, the package holds the web sources but not `web/dist`, which git ignores.) The core crate gets its own `include` list of its sources and the `LICENSE`. Whether `cargo publish` needs `--allow-dirty` for the built dashboard is settled while the plan is built, and written into the workflow and the release-day steps.
- **`install.sh`** (macOS and Linux) is meditate's script with pulse's names: it finds the latest release (GitHub's "latest" skips drafts and pre-releases), refuses an archive whose checksum doesn't match, installs to `~/.local/bin`, and says when that folder isn't on `PATH`. `PULSE_VERSION=<tag>` installs a chosen release instead.
- **`install.ps1`** (Windows) does the same into `%LOCALAPPDATA%\Programs\pulse`, with `$env:PULSE_VERSION` for a chosen release.
- **Homebrew.** `.github/pulse.rb.tpl` becomes `Formula/pulse.rb`: macOS on Apple silicon and Intel, and Linux on x86_64; `desc "Meditation recorder for the Polar H10: every sit leaves a seal"`; `homepage "https://pulse.pilgrimapp.org"`; `license "MIT"`; its test runs `pulse --version`.

## 4. One version

- The Rust crates share one version, `Cargo.toml`'s. The web app's is `web/package.json`'s, and the `recordedBy` it stamps into a sit (`pulse 0.1.0 (web)`) is built from that version at build time instead of being written out by hand.
- A Rust test fails when `web/package.json`'s version differs from the crates', and when `pilgrim-pulse`'s dependency on `pilgrim-pulse-core` names a different version than the core's own.
- The workflow's first job checks the tag against both.

## 5. CI

- **windows:** `cargo test --workspace --locked` on `windows-latest` with Rust 1.99.1, on every push. Whatever fails there is fixed in this stage.
- **package:** builds the dashboard, then packages both crates as `cargo publish` would, verifying each builds from its package, without publishing. The `pilgrim-pulse` package must list `web/dist/index.html` and nothing under `web/src/`.

## 6. The rehearsal

Tag and push `v0.1.0-rc.1`, then check, on this Mac:

1. The workflow passes; the pre-release holds the four archives and `checksums.txt`, and the crates.io job was skipped and the tap left alone.
2. `PULSE_VERSION=v0.1.0-rc.1 sh install.sh`, with `HOME` pointed at a scratch folder, installs `pulse` there after its checksum check.
3. The installed `pulse --version` says `pulse 0.1.0`, and `pulse open --no-browser`, with its data folders in the scratch folder, serves the dashboard's page.
4. The formula artifact reads as a working formula, with the rehearsal's checksums.

5. Run again, the workflow passes once more, replacing the pre-release's files rather than failing on them, as a release re-run after a failed job must.

Then the pre-release is deleted; the tag stays.

## 7. Release day

Once the real-strap checks pass:

1. One commit, not pushed yet: the README's install section takes the siblings' order (Homebrew, Cargo, the one-line installers, from source), says Linux needs libdbus and ALSA at run time (desktops have both) and that Windows is built and tested in CI but not yet tried with a strap. It comes first because crates.io keeps a version's README for good and the release archives copy it; the release is tagged on this commit.
2. **The author, once:**
   - Give `walktalkmeditate/pulse` access to the organization's `HOMEBREW_TAP_TOKEN` (organization Settings → Secrets and variables → Actions → the secret → Repository access), or add the same secret to the repository if it isn't the organization's.
   - Publish both crates the first time from a clean checkout of that commit, logged in to crates.io with a token from the author's account: with the dashboard built, `cargo publish -p pilgrim-pulse-core`, then `cargo publish -p pilgrim-pulse`, exactly as the plan writes them out. (If crates.io by then accepts a Trusted Publisher for a crate that doesn't exist yet, this step is dropped.)
   - Add a Trusted Publisher on crates.io for each crate: repository `walktalkmeditate/pulse`, workflow `release.yml`, environment `release`.
3. Push `main`, then tag `v0.1.0` and push it. The workflow builds, makes the release, skips the crates already on crates.io, and pushes the formula.
4. Check the release page and the formula in the tap; `install.sh` into a scratch home folder; `cargo install --locked pilgrim-pulse` into a scratch folder. The author runs `brew install walktalkmeditate/tap/pulse`, which changes their own machine, if they want it checked too. `IMPLEMENTATION_PLAN.md` then records the release.

Until release day the README keeps "From source for now", so it never shows an install that doesn't work yet; on release day the new section is pushed with the tag.

**Before the release, this stage also:** creates the repository's `release` environment (through the API), and splits Stage 5 in `IMPLEMENTATION_PLAN.md` into 5a and 5b, with these release-day steps as 5a's launch.

## 8. Risks

- **macOS runner capacity.** GitHub couldn't place this repository's macOS CI job twice on launch day. A release waits on two macOS builds; re-running the failed job is the remedy, and the workflow can be re-run without publishing twice (crates already live are skipped, a formula already current isn't committed).
- **glibc.** The Linux binary is built in Ubuntu 22.04 and needs glibc 2.35 at most; older distributions use `cargo install`. (Built on `ubuntu-latest`, as rc.2 was, it named glibc 2.39 as a weak need, and the loader warned on every run on Debian 12 and Ubuntu 22.04.)
- **Unsigned macOS binaries.** Homebrew and `install.sh` don't mark downloads as quarantined, so Gatekeeper doesn't stop them; an archive downloaded in a browser would be. The README points to the installers.
- **Windows** is built and tested in CI but has never met a strap.
