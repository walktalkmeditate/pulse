# pulse — Implementation Plan

Spec: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`

The spec's six delivery stages are merged into five here: release work joins the scenes stage. Stage 3 is split into 3a, 3b, and 3c, and Stage 4 into 4a and 4b, each with its own spec and plan. Each stage gets its own detailed plan under `docs/superpowers/plans/` when it starts, written against what the earlier stages actually produced (real H10 packets, real sits).

## Stage 1: Record
**Goal**: `pulse devices` remembers a strap. `pulse sit` records a real H10 sit (heartbeats, ECG, accelerometer, events) to a `.pulse.json` file, using the Darkroom screen (a dot beating with your heart), plain bells, crash recovery, and `--raw-log` capture.
**Success Criteria**: A 20-minute sit with the real strap produces a valid session file with all three streams and both bells. Killing the terminal mid-sit and running `pulse sit` again offers recovery. CI is green on Linux, macOS, and the wasm build of the core.
**Tests**: Decoder tests (heart rate, PMD control, PMD frames). Session and journal round trips. Sit engine phase tests. End-to-end fake-strap test. Real-H10 fixture test.
**Status**: In Progress (Tasks 1–11 built on branch `stage-1-record`; real-strap checks and the Task 12 fixture are pending)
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
**Launch** (by the author, once 4b is done):
1. Create `walktalkmeditate/pilgrim-pulse` on GitHub and push `main`.
2. In the repository's Settings → Pages, set the source to GitHub Actions and the custom domain to `pulse.pilgrimapp.org`.
3. Add a DNS CNAME record from `pulse` to `walktalkmeditate.github.io`.
4. Once GitHub has issued the certificate, turn on "Enforce HTTPS".
5. Run `.github/workflows/pages.yml` once by hand (Actions → pages → Run workflow); its run on the first push fails while Pages is off. From then on it deploys on every push to `main`.

## Stage 5: Scenes and release
**Goal**: Wet paper, Lantern, and Night sky in terminal and web; the heart bell; replay at 60×, with the music-box replay (each breath-dash plucks a note pitched by heart rate); sample sits; release pipeline (Homebrew tap, crates.io, binaries, install scripts); README with the not-a-medical-device statement.
**Success Criteria**: All five scenes selectable in both front ends; `brew install walktalkmeditate/tap/pulse` installs a working `pulse`.
**Tests**: Scene determinism and reference images for each scene; scenes run without breath data; heart-bell beat prediction.
**Status**: Not Started
