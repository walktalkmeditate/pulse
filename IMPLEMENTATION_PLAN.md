# pulse — Implementation Plan

Spec: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`

The spec's six delivery stages are merged into five here: release work joins the scenes stage. Each stage gets its own detailed plan under `docs/superpowers/plans/` when it starts, written against what the earlier stages actually produced (real H10 packets, real sits).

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

## Stage 3: Dashboard
**Goal**: The pixel-surface scene engine with the Darkroom reveal (the sit's ensō), shown in the terminal at the closing bell (kitty, Ghostty, WezTerm, iTerm2 graphics, braille fallback). Plus pulse-wasm, the web dashboard (sit page and history page, PNG cover export), `pulse open` with token and Host checks, and export/import in CLI and web.
**Success Criteria**: `pulse open` shows every recorded sit with its cover, visuals, and details. Export from the CLI imports cleanly in the browser and back.
**Tests**: Scene determinism and reference images; `pulse open` rejects a missing token and foreign Host headers; zip import skips duplicates and invalid files and never uses entry paths; dashboard data shaping in Vitest.
**Status**: Not Started

## Stage 4: Web recording and launch
**Goal**: Recording in the browser: Web Bluetooth transport, the shared sit engine through WASM, IndexedDB storage and crash recovery, persistent-storage request, unsupported-browser note, fullscreen and wake lock, Darkroom on canvas, Web Audio bell. pulse.pilgrimapp.org goes live on GitHub Pages.
**Success Criteria**: A sit recorded in desktop Chrome and Android Chrome saves, survives a tab crash, and exports a file the CLI reads.
**Tests**: Fake Web Bluetooth device replaying the Stage 1 fixtures; storage and recovery in Vitest; cross-compatibility with CLI files.
**Status**: Not Started

## Stage 5: Scenes and release
**Goal**: Wet paper, Lantern, and Night sky in terminal and web; the heart bell; replay at 60×; sample sits; release pipeline (Homebrew tap, crates.io, binaries, install scripts); README with the not-a-medical-device statement.
**Success Criteria**: All four scenes selectable in both front ends; `brew install walktalkmeditate/tap/pulse` installs a working `pulse`.
**Tests**: Scene determinism and reference images for each scene; scenes run without breath data; heart-bell beat prediction.
**Status**: Not Started
