# pulse — Implementation Plan

Spec: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`

The spec's six delivery stages are merged into five here: release work joins the scenes stage. Stage 3 is split into 3a, 3b, and 3c, Stage 4 into 4a and 4b, and Stage 5 into 5a (releases) and 5b (scenes), each with its own spec and plan. Each stage gets its own detailed plan under `docs/superpowers/plans/` when it starts, written against what the earlier stages actually produced (real H10 packets, real sits).

Everything so far was checked against a simulated strap; the checks that need the real H10, from every stage, are gathered in `docs/real-strap-checks.md`. They were run on 2026-12-23, most of them driven from the terminal, headless Chrome and Safari's WebDriver with the author wearing the strap. They found and fixed a CLI that never reconnected after the computer's Bluetooth restarted, Safari showing only "Unable to open cursor" on the wall, and a web sit hung for good on that same restart (Chrome can't reach the strap again until the page reloads, so the sit now says so after 30 seconds and offers to end). The Android checks (8–9) were skipped by the author's choice. Still open: breath detection, which counted the author's slow breathing (about 5–6 a minute, by the motion data and their own count) as 11.7 a minute; it was tuned only on simulated sits, and gets retuned against tapped inhales before a real sit becomes the website's example seal.

## Stage 1: Record
**Goal**: `pulse devices` remembers a strap. `pulse sit` records a real H10 sit (heartbeats, ECG, accelerometer, events) to a `.pulse.json` file, using the Darkroom screen (a dot beating with your heart), plain bells, crash recovery, and `--raw-log` capture.
**Success Criteria**: A 20-minute sit with the real strap produces a valid session file with all three streams and both bells. Killing the terminal mid-sit and running `pulse sit` again offers recovery. CI is green on Linux, macOS, and the wasm build of the core.
**Tests**: Decoder tests (heart rate, PMD control, PMD frames). Session and journal round trips. Sit engine phase tests. End-to-end fake-strap test. Real-H10 fixture test.
**Status**: Complete (real-strap checks run 2026-12-23 on a Polar H10, firmware 5.0.0, which sends motion as plain frames; the Task 12 fixture, `crates/pulse-core/tests/fixtures/h10-raw.jsonl`, is 20 seconds of its packets, published with the author's consent)
**Plan**: `docs/superpowers/plans/2026-12-16-pulse-stage-1-record.md`
**Also built**: a simulated strap (`pulse sit --simulate`, and `pulse_core::sim` with its `body` ground truth) so everything can run without hardware; simulated sits save under `simulated/`, apart from real ones.

## Stage 2: Analysis
**Goal**: The streaming pipeline in pulse-core: beat correction, heart rate series, rolling RMSSD and SDNN, breath from the accelerometer, movement events, heart–breath swing and in-step stretches, settling time, per-sit summaries with an analysis version, and the CLI's rebuildable `index.json`.
**Success Criteria**: Synthetic signals give their known answers. Feeding data in any chunk size gives identical output. Summaries of the author's recorded sits look plausible next to the raw data.
**Tests**: Injected missed/extra beats; 6 breaths/min RSA with a 10 bpm swing; 0.1 Hz accelerometer sine on a random axis with noise; exponential settling curve; chunk invariance; index rebuild on version change.
**Status**: Complete
**Plan**: `docs/superpowers/plans/2026-12-16-pulse-stage-2-analysis.md`

## Stage 3a: The seal and the corona
**Goal**: Every sit gets a seal (rings, one dash per breath, heart-rate weight, settling line, movement dots, rotated to the time of day, colored by practice), drawn by a pure shape model and rasterizer in pulse-core. The Corona scene (new default) runs on live analysis during the sit; Darkroom's reveal develops the seal. Terminal images via kitty, iTerm2, or braille. `pulse wall`, and the seal atop `pulse summary`.
**Success Criteria**: A simulated sit with `--scene corona` shows the corona alive with heart and breath, then the seal at the closing bell before the note. `pulse wall` shows recent sits' seals. The same session always gives the same seal.
**Tests**: Seal model rules; rasterizer determinism and reference images (PPM); corona frame properties (never evaluative, reduced motion, lost signal); terminal encoders and capability detection; sit flow with the reveal; `Output::Gap`.
**Status**: Complete (tuned on simulated sits; kitty and iTerm2 images await a look on a real screen)
**Spec**: `docs/superpowers/specs/2026-12-17-pulse-stage-3a-seal-and-corona-design.md`
**Plan**: `docs/superpowers/plans/2026-12-17-pulse-stage-3a-seal-and-corona.md`

## Stage 3b-1: Open
**Goal**: pulse-wasm, the web app's foundation, `pulse open` with token and Host checks, the sit page's cover with the note as a legend, details, downloads (PNG, PNG with words, plotter SVG, hanko, session file), delete to trash with undo, and the season-tinted seal wall.
**Success Criteria**: `pulse open` shows every recorded sit with its seal and details; downloads work; a sit moves to the trash and back.
**Tests**: `pulse open` rejects a missing or wrong token and foreign Host headers; seal SVG matches the core drawing; index entries carry seals; dashboard data shaping in Vitest.
**Spec**: `docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md`
**Plan**: `docs/superpowers/plans/2026-12-17-pulse-stage-3b1-open.md`
**Status**: Complete (checked on simulated sits in headless Chrome at desktop and phone widths, light and dark; a real browser and real sits still to look at)

## Stage 3b-2: Read closely
**Goal**: The sit page read closely (hover a dash, click a ring to choose the stretch, ink scroll, braid, Poincaré cloud) and the practices: a row of practice seals (long exposures) above the wall, each opening a practice page with its portrait, its weeks and its sits.
**Success Criteria**: Every visual in the main spec's section 6 appears for a recorded sit and every practice, each with its one plain sentence.
**Tests**: Reading, pictures, long exposure and history numbers in Rust; pointer-to-moment, stretch choice and chart shaping in Vitest; practice seals are descriptive composites with no averages to beat.
**Spec**: `docs/superpowers/specs/2026-12-17-pulse-stage-3b2-read-closely-design.md`
**Plan**: `docs/superpowers/plans/2026-12-17-pulse-stage-3b2-read-closely.md`
**Status**: Complete (checked on simulated sits in headless Chrome at desktop and phone widths, light and dark; a real browser and real sits still to look at)

## Stage 3c: Export and import
**Goal**: `pulse export` and `pulse import` in the CLI, export and import in the web app (through `pulse open` until Stage 4's browser storage).
**Success Criteria**: Export from the CLI imports cleanly through the dashboard and back.
**Tests**: Zip import skips duplicates and invalid files and never uses entry paths; round trips CLI → `pulse open` → CLI.
**Spec**: `docs/superpowers/specs/2026-12-17-pulse-stage-3c-export-import-design.md`
**Plan**: `docs/superpowers/plans/2026-12-17-pulse-stage-3c-export-import.md`
**Status**: Complete (checked on simulated sits through the CLI and in headless Chrome; a real browser's download and drop, and real sits, still to try)

## Stage 4a: Keep
**Goal**: The web app keeps sits in the browser: `BrowserStore` over IndexedDB (listing, trash with undo, export and import of zips on the browser's own Deflate), the persistent-storage request and its one-time note, the website's first visit, a "How to read a seal" key on the first visit and every sit page, and the hosted site made ready (content policy, a Pages workflow started by hand, a web CI job, the launch steps).
**Success Criteria**: `pulse export` → the built site → its export → `pulse import` leaves the same sits, byte for byte. The first visit and the seal key read correctly in light and dark.
**Tests**: `BrowserStore` over fake-indexeddb; the zip reader and writer against zips from `pulse export`, Finder (`ditto`) and a zip64 tool; `pulse import` of a browser-written zip; the seal key's lines per kind of sit; the round trip in headless Chrome.
**Spec**: `docs/superpowers/specs/2026-12-20-pulse-stage-4a-keep-design.md`
**Plan**: `docs/superpowers/plans/2026-12-20-pulse-stage-4a-keep.md`
**Status**: Complete (checked on simulated sits: CLI → built site → CLI byte for byte, and the first visit, key, trash and note in headless Chrome; a real browser's storage prompt, Safari, and real sits still to try)

## Stage 4b: Record
**Goal**: Recording in the browser: Web Bluetooth transport, the shared sit engine through WASM, journals in IndexedDB and crash recovery, unsupported-browser note, fullscreen and wake lock, scenes on canvas, Web Audio bell, "Begin a sit" on the first visit. pulse.pilgrimapp.org goes live on GitHub Pages.
**Success Criteria**: A sit recorded in desktop Chrome and Android Chrome saves, survives a tab crash, and exports a file the CLI reads.
**Tests**: Fake Web Bluetooth device replaying captured or simulated packets; journals and recovery in Vitest; cross-compatibility with CLI files.
**Spec**: `docs/superpowers/specs/2026-12-20-pulse-stage-4b-record-design.md`
**Plan**: `docs/superpowers/plans/2026-12-20-pulse-stage-4b-record.md`
**Status**: Complete (checked in headless Chrome on simulated sits with both scenes, and with a stand-in Web Bluetooth strap sending heartbeats: a sit kept and read by `pulse import`, a reload mid-sit recovered, a strap that won't start; a real H10 in desktop and Android Chrome, and a closed tab, still to try)
**Launch**: done 2026-12-21. `walktalkmeditate/pulse` is public, with a README (pictures from simulated sits) and the MIT license. Pages builds from GitHub Actions on every push to `main` and serves pulse.pilgrimapp.org through a DNS-only Cloudflare CNAME to `walktalkmeditate.github.io`, with HTTPS enforced.

## Stage 5a: Releases
**Goal**: `pulse` installs as `meditate` and `talk` do. A version tag builds binaries for Apple silicon and Intel Macs, x86_64 Linux and x86_64 Windows with the dashboard built in, makes a GitHub release, publishes `pilgrim-pulse-core` and `pilgrim-pulse` to crates.io, and pushes the Homebrew formula; `install.sh` and `install.ps1` install a release. A tag with a hyphen rehearses all of it without publishing outside GitHub.
**Success Criteria**: A rehearsal tag (`v0.1.0-rc.N`) leaves a published pre-release, never the latest, whose `install.sh` install runs `pulse --version` and `pulse open` with its dashboard on this Mac. On release day, `v0.1.0` reaches crates.io, GitHub releases and the tap, and each install gives a working `pulse`.
**Tests**: One version across the crates and the web app (Rust and Vitest); `scripts/check-package.sh` in CI, packaging both crates and checking the dashboard is in; the tests on Windows in CI; the installers through shellcheck and PowerShell's parser; `scripts/render-formula.sh`; the rehearsal.
**Spec**: `docs/superpowers/specs/2026-12-21-pulse-stage-5a-release-design.md`
**Plan**: `docs/superpowers/plans/2026-12-21-pulse-stage-5a-release.md`
**Status**: Complete. `v0.1.0` released 2026-12-23: both crates published by hand from the release commit, then the tag built four binaries (the Intel Mac build needed one re-run of its failed job, as GitHub didn't place it), made the release, skipped the crates already published after getting a token through Trusted Publishing, and pushed `Formula/pulse.rb` to the tap. Checked from the live release: `install.sh` into a scratch home folder (and its `pulse open` dashboard), `cargo install --locked pilgrim-pulse`, the Intel binary under Rosetta, the Linux binary on Ubuntu 22.04 and Debian 12, and `brew install walktalkmeditate/tap/pulse` (with `brew test`) on the author's Mac. The repository's social preview is set. Rehearsals `v0.1.0-rc.1` to `rc.3` came before; their tags are gone.
**Release day** (once `docs/real-strap-checks.md` passes):
1. The author gives `walktalkmeditate/pulse` access to the organization's `HOMEBREW_TAP_TOKEN` (organization Settings → Secrets and variables → Actions → the secret → Repository access), or adds the same secret to the repository. (Done: the organization's secret already reaches every public repository, and pulse lists it.)
2. One commit, made before anything publishes and not pushed yet, since crates.io's page for 0.1.0 and the release archives carry the README as it stands at the tag: the README's install section takes the siblings' order (Homebrew, Cargo, the one-line installers, from source); says Linux needs libdbus and ALSA at run time, and `libdbus-1-dev libasound2-dev pkg-config` to `cargo install`; names the oldest glibc the Linux binary runs on (the newest `GLIBC_` version that `objdump -p` lists with flags `0x00` for the release build; one flagged `0x02` is weak and not required); and says Windows is built and tested in CI but not yet tried with a strap. (Done 2026-12-23, with the crates' homepage and descriptions.)
3. The author publishes both crates the first time from a clean checkout of that commit, logged in to crates.io with a token from their account: `cargo install wasm-bindgen-cli --version 0.2.130 --locked --root target/tools`, `(cd web && npm ci && npm run build)`, `sh scripts/check-package.sh`, then `cargo publish -p pilgrim-pulse-core --locked --allow-dirty` and `cargo publish -p pilgrim-pulse --locked --allow-dirty`. (If crates.io by then accepts a Trusted Publisher for a crate that doesn't exist yet, this step is dropped.)
4. The author adds a Trusted Publisher on crates.io for each crate: repository `walktalkmeditate/pulse`, workflow `release.yml`, environment `release`.
5. Push `main`, then tag `v0.1.0` with a message (the author's tags are signed: `git tag -m "pulse 0.1.0" v0.1.0`) and push it. The workflow builds, makes the release, skips the crates already on crates.io, and pushes the formula. If GitHub doesn't place a macOS build ("not acquired by Runner"), re-run the failed jobs; nothing publishes until all four builds pass. Once the release exists, re-run only failed jobs, never all jobs: a rebuild gives every archive a new checksum (tar records the time), replacing files people may already have downloaded and leaving the formula behind them until the tap is pushed again.
6. Check the release page and the formula in the tap, `install.sh` into a scratch home folder, and `cargo install --locked pilgrim-pulse` into a scratch folder; run the Intel macOS binary under Rosetta and the Linux binary in a container of the oldest distro the README names; the author runs `brew install walktalkmeditate/tap/pulse` to check it on their own machine.
7. This stage's status becomes Complete.

## Breath retune (0.1.1)
**Goal**: Breath detection agrees with breaths the sitter marked, including slow meditative breathing, and old sits redraw with it.
**Success Criteria**: For each breath fixture: pulse's breath rate within 0.5 a minute of the marked rate; after the first minute, at least 90% of marks matched by an inhale from 3 seconds before to 1 second after and at most 10% of inhales unmatched; the simulator's truth tests still pass. Revised 2026-12-24: each fixture is read with the direction another fixture's marks taught (`pulse sit --teach`); `natural` meets the bar, `slow` holds at least 85% matched and `shifting` at least 75%, each with at most 15% extra. Breath cycles count from 1.5 to 40 seconds (the author's slow breathing runs about 2 a minute).
**Tests**: `crates/pulse-core/tests/agreement.rs` (the score and learning), `crates/pulse-core/tests/breath_fixtures.rs` (the bar and the floors), `tests/teach.rs` (teaching).
**Spec**: `docs/superpowers/specs/2026-12-23-pulse-breath-retune-design.md`
**Plan**: `docs/superpowers/plans/2026-12-23-pulse-breath-retune-part-1.md` (marking and fixtures), `docs/superpowers/plans/2026-12-24-pulse-breath-retune-part-2.md` (teaching and the retune).
**Status**: Complete on branch `breath-retune-2`, pending release. Marking, the score and three fixtures (part 1), then teaching (`pulse sit --teach`) and a retune (part 2). From `breath_score`:

    fixture    reading             marks  matched  extra   marked    pulse
    natural    guessed                40      65%    33%  4.5/min  4.4/min
    natural    taught by shifting     40      98%     0%  4.5/min  4.4/min
    shifting   guessed                53      66%    19%  5.8/min  5.7/min
    shifting   taught by slow         53      77%    11%  5.8/min  5.7/min
    slow       guessed                15      60%    31%  2.1/min  2.2/min
    slow       taught by natural      15      87%    13%  2.1/min  2.1/min

Later: following the breath through changes in posture (most of what `shifting` misses), tuned against more marked sits; teaching in the browser.

Also for 0.1.1: the live scene no longer flickers in kitty terminals (branch `terminal-flicker`, checked by the author in Ghostty).

## Still Water (0.2.0)
**Goal**: The website belongs to the same world as pilgrimapp.org and the podcast, and is the place you sit: a lake with a stone, where a first visit is told by scrolling through a sit, a sit is one unbroken shot from the first word to the kept seal, and your sits float around you when you come back.
**Success Criteria**: The spec's (`Success`): a seal is learned by scrolling, a minute works without a strap, nothing cuts to another screen between Begin and the new seal joining the others, and nothing a sitter relies on is lost. What the first visit says about its sit is checked against that sit's data.
**Tests**: `web/src/story.test.ts` (the story is true), `telling`, `minute`, `begin`, `home` and `sit-flow` tests, and `web/src/lake/*.test.ts`; `web/scripts/shoot.ts` photographs every state of the built site in headless Chrome.
**Spec**: `docs/superpowers/specs/2026-12-24-still-water-design.md` (release 1)
**Plan**: `docs/superpowers/plans/2026-12-24-still-water-release-1.md`
**Status**: Live at pulse.pilgrimapp.org since 2026-12-24; not yet tagged. Checked in headless Chrome at five sizes in both themes (every state, a sit kept from a stand-in strap, `pulse open`, no WebGL, reduced motion), and toured in headless Firefox and WebKit with a simulated sit; text measures at least 4.5:1. Still to do, by the author: Safari and Firefox themselves, a phone, and a real sit of twenty minutes or more.

## Still Water: small surprises (0.3.0)
**Goal**: Hear a sit, look into a floating seal, be followed in by the pilgrim from the sibling sites, and once in a while meet a heron.
**Success Criteria**: The spec's "Release 2: small surprises". A gap in the heart is a gap in the picture and in the song, and nothing is scored.
**Tests**: `web/src/score`, `song`, `heart-curve`, `look` and `came-from` tests, and `web/src/lake/uncoiled`, `walk` and `heron` tests.
**Spec**: `docs/superpowers/specs/2026-12-24-still-water-design.md` (release 2)
**Plan**: `docs/superpowers/plans/2026-12-24-still-water-release-2.md`
**Status**: Built on branch `still-water-surprises`, 2026-12-24; not merged. The sibling sites don't link here yet, so nobody walks in until they do.

## Stage 5b: Scenes
**Goal**: Wet paper, Lantern, and Night sky in terminal and web; the heart bell; replay at 60×, with the music-box replay (each breath-dash plucks a note pitched by heart rate); sample sits.
**Success Criteria**: All five scenes selectable in both front ends.
**Tests**: Scene determinism and reference images for each scene; scenes run without breath data; heart-bell beat prediction.
**Status**: Not Started
