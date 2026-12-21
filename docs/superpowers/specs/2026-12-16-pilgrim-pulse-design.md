# pilgrim-pulse — Design

**Date:** 2026-12-16
**Status:** Awaiting review

## 1. What this is

`pulse` records a Polar H10 chest strap while you meditate and turns each sit into two things:

- **Art.** Every sit leaves a picture behind: an image shaped by your heart and breath.
- **Understanding.** What your body did during the sit, and how your practice changes over weeks.

It ships as a terminal tool (`pulse`) and a free website (pulse.pilgrimapp.org). Both are open source, local-first, and have no accounts. Your data never leaves your machine unless you export it yourself.

### Who it is for

The author first, for their own practice. After that, anyone who meditates and owns a Polar H10. Other Bluetooth heart rate straps get a reduced, heartbeat-only experience.

### Principles

1. **Art reacts to the body and never grades it.** A racing heart and a slow heart are equally beautiful, only different. If calm looked prettier, the art would become a score.
2. **Art first, numbers on request.** No scores, no grades, no personal bests, no streaks.
3. **Nothing on screen interrupts a sit.** Problems before and after a sit are loud and specific. During a sit they are silent and recorded.
4. **Store raw data, recompute everything else.** Better analysis later improves old sits.
5. **Local-first.** No backend, no analytics, no uploads.

### Out of scope

- Live biofeedback training (for example, finding a resonance breathing rate).
- The pilgrim-landing logo heartbeat.
- `.pilgrim` files and pilgrim-viewer integration.
- Analyzing ECG. It is recorded in v1 and kept for later work.
- Any medical claim. pulse never labels a heartbeat as a condition.

## 2. Architecture

The workspace follows meditate-cli: a pure core crate, a WASM façade, a native CLI, and a Vite web app.

```
pilgrim-pulse/
├── Cargo.toml          workspace root, and the `pulse` CLI package (crates.io: pilgrim-pulse)
├── src/                CLI: btleplug transport, terminal display, session folder, `pulse open` server
├── crates/
│   ├── pulse-core/     pure: device decoding, session format, analysis, scenes
│   └── pulse-wasm/     wasm-bindgen façade over pulse-core
└── web/                Vite + TypeScript: Web Bluetooth, IndexedDB, dashboard
```

### pulse-core

No I/O, no clock, no Bluetooth. Every input, including time, is passed in, so the same input always gives the same output. Responsibilities:

- **Device protocol.** Decode Heart Rate Measurement notifications and Polar PMD frames into typed samples. Build the PMD control-point commands that start and stop streams.
- **Session format.** Read, write, and validate session files (section 3).
- **Analysis.** A streaming pipeline (section 4).
- **Scenes and the seal.** Five scenes and the sit's seal, each a pure function of its inputs that produces a shape model (`Drawing`). The core rasterizes drawings for the terminal; the web draws them as SVG or canvas (section 5; Stage 3a spec).

### Transports

The CLI and the web app each have a thin transport that only moves bytes:

- **CLI:** btleplug (CoreBluetooth on macOS, BlueZ on Linux, WinRT on Windows).
- **Web:** Web Bluetooth (Chrome and Edge on desktop and Android).

Both hand raw notification bytes to pulse-core and write the command bytes pulse-core builds. The H10 protocol is implemented once. In the CLI the transport sits behind a trait, so tests can replace it with a fake that replays captured bytes.

### Dashboard

The dashboard is TypeScript in `web/`. It draws SVG charts from analysis results computed by pulse-core through WASM. It reads sits through one `SessionStore` interface with two implementations:

- `BrowserStore`: IndexedDB, used on pulse.pilgrimapp.org.
- `FolderStore`: an HTTP API served by `pulse open` over the local session folder.

`pulse open` serves the same built web app from assets embedded in the binary. Because it exposes health data over HTTP, the server:

- binds to `127.0.0.1` only, on a random free port;
- requires a per-launch random token, passed in the URL it opens and sent with every API request;
- rejects requests whose `Host` header is not `127.0.0.1:<port>` or `localhost:<port>`, to block DNS rebinding;
- sends no CORS headers.

### Rejected alternatives

- **Drawing dashboard charts in Rust.** Interaction such as hover is awkward in Rust, and the dashboard only ever runs in a browser.
- **Analysis in TypeScript.** The CLI needs breath detection live during the sit to drive its scenes.
- **Web-only v1, CLI later.** Considered. The author chose to ship both in v1.

### H10 protocol reference

| What | Value |
|---|---|
| Heart Rate service / Measurement characteristic | `0x180D` / `0x2A37` (standard; HR plus RR intervals in 1/1024 s) |
| PMD service | `FB005C80-02E7-F387-1CAD-8ACD2D8DF0C8` |
| PMD control point | `FB005C81-02E7-F387-1CAD-8ACD2D8DF0C8` |
| PMD data | `FB005C82-02E7-F387-1CAD-8ACD2D8DF0C8` |
| Control point commands | 1 = get settings, 2 = start, 3 = stop |
| Measurement types | ECG = 0, ACC = 2 |
| H10 ECG | 130 Hz, µV, single lead |
| H10 ACC | 25/50/100/200 Hz, ±2/4/8 G, mG per axis |

Source: Polar BLE SDK documentation (`polarofficial/polar-ble-sdk`).

## 3. Data

### Session file

One sit is one plain JSON file, named `YYYY-MM-DD_HHMM_<practice>.pulse.json`. `<practice>` is slugged to lowercase `a-z`, `0-9`, and `-`. The `id` inside the file is its identity, not the filename. A 30-minute H10 sit is roughly 2–3 MB.

```json
{
  "format": "pulse-session",
  "version": 1,
  "id": "0f3c…",
  "startedAt": "2026-12-16T07:30:00-08:00",
  "endedAt": "2026-12-16T07:50:12-08:00",
  "practice": "metta",
  "note": "restless first ten minutes",
  "scene": "wet-paper",
  "recordedBy": "pulse 0.1.0 (cli)",
  "device": { "model": "Polar H10", "id": "A1B2C3D4", "firmware": "…" },
  "streams": {
    "heartRate": [ { "at": 0.98, "bpm": 64, "rrMs": [937.5], "contact": true } ],
    "ecg": { "rateHz": 130, "unit": "uV", "frames": [ { "deviceTime": 0, "at": 0.0, "samples": [] } ] },
    "accelerometer": { "rateHz": 50, "rangeG": 2, "unit": "mG", "frames": [ { "deviceTime": 0, "at": 0.0, "xyz": [] } ] }
  },
  "events": [
    { "at": 0, "type": "bell" },
    { "at": 812.4, "type": "disconnected" },
    { "at": 815.0, "type": "reconnected" }
  ]
}
```

Rules:

- `at` is seconds since the sit started, measured on the host clock. `deviceTime` is the H10's own frame timestamp, kept so ECG and ACC can be aligned on the device clock.
- The file holds only what the device sent plus sit metadata. Nothing computed goes in it.
- Heartbeat-only straps produce the same file with only `streams.heartRate`.
- `ecg` and `accelerometer` are each optional, so an H10 whose PMD streams fail can still record heartbeats only.
- Event types in v1: `bell`, `closing-bell`, `disconnected`, `reconnected`, `contact-lost`, `contact-restored`, `ended-early`.
- The accelerometer records at 50 Hz with a ±2 G range. Breathing is slow, so 50 Hz is plenty, and ±2 G is the most sensitive range.
- `version` increases on any breaking change. Readers refuse versions newer than they know, with the message "made by a newer pulse; update to open it."

### Summary index

Per-sit summaries (section 4, item 8) and seals are cached for fast listing: an IndexedDB object store on the web, `index.json` in the CLI folder. Each summary records the analysis version that produced it. The cache is rebuilt from the session files when it is missing or when the analysis version changes.

### Where sits live

- **CLI:** `$XDG_DATA_HOME/pulse/sits/`, else `~/.local/share/pulse/sits/` on macOS and Linux, else the native data directory on Windows. Config lives at `$XDG_CONFIG_HOME/pulse/config.toml`, else `~/.config/pulse/config.toml`. Both use the same path rules and guards as meditate-cli's `paths.rs`.
- **Web:** IndexedDB. The app calls `navigator.storage.persist()`. If the browser refuses, a one-time note recommends exporting regularly.

### Crash safety

While recording, raw data is flushed every few seconds: to a journal file in the CLI, to IndexedDB on the web. At the end it is assembled into the session file. On the next launch, any unfinished journal is offered for recovery.

### Export and import

- **Export:** a `.zip` of session files laid out exactly like the CLI `sits/` folder, or a single session file.
- **Import:** accepts a `.zip` or individual session files. Only `*.pulse.json` entries are read. Zip entry paths are never used to build destination paths; files are written under names derived from their contents. Each file is validated before anything is written. Sits whose `id` already exists are skipped. Invalid files are listed with their reason. A partially imported sit never appears.
- **CLI:** `pulse export` and `pulse import` do the same, so moving between web and CLI is one export and one import.

## 4. Analysis

All analysis is one streaming pipeline in pulse-core: samples go in, values and events come out. Live scenes use it during the sit, and the report runs the same code over the saved file. Feeding data in any chunk size must give identical output.

1. **Beats.** Use the H10's RR intervals, which are about 1 ms resolution and derived on-device from ECG. Beat times are rebuilt by accumulating RR intervals, anchored to notification receipt times.
2. **Beat correction.** An interval more than 20% away from the median of the surrounding 11 beats is replaced by interpolation. Stretches with lost skin contact are gaps. The number of corrected beats is reported. Any 60-second window in which more than 20% of beats were corrected is marked low signal and left out of HRV and coupling measures.
3. **Heart rate over time.** A smoothed series from corrected beats.
4. **HRV.** RMSSD in rolling 60-second windows, plus whole-sit RMSSD and SDNN. The Poincaré plot uses the same corrected beats.
5. **Breath, from the accelerometer.**
   - Band-pass each axis to breathing speeds, about 0.05–0.7 Hz (3–40 breaths/min).
   - Project the axes onto their dominant direction, which depends on posture, over a sliding window.
   - Detect inhale and exhale turning points.
   - Output: breath times, breath rate, and inhale/exhale phase.
   - Large sudden movements become movement events, with no judgment attached.
6. **Heart and breath together.** For each breath, measure the heart rate's peak-to-trough swing (respiratory sinus arrhythmia). A run of at least 4 consecutive breaths is marked **in step** when each breath period is within 15% of the previous one and each breath's swing is at least 3 bpm. These are starting thresholds, tuned against real sits.
7. **Settling time.** The plateau is the median heart rate over the second half of the sit. Settling time is the first moment after which the 60-second average stays within 3 bpm of the plateau for at least 2 minutes. If that never happens, the result is "no settling point," shown neutrally.
8. **Per-sit summary.** Duration, practice, mean and plateau heart rate, RMSSD and SDNN, median breath rate, median heart–breath swing, settling time, number of movement events, percentage of corrected beats.

Measures that need a longer window than the sit provides return "too short to say" instead of a value. The pipeline carries an analysis version number.

## 5. The sit

### CLI commands

```
pulse sit       record a sit
                  --practice <name>   breath | zazen | metta | body-scan | open-awareness | custom
                  --minutes <n>       optional timer; without it the sit is open-ended
                  --scene <name>      wet-paper | darkroom | lantern | night-sky
                  --bell <mode>       plain (default) | heart | off
                  --verbose           write a log file for bug reports
pulse devices   scan for straps and remember one
pulse open      serve the dashboard locally and open it in the browser
pulse export    write a .zip of all sits
pulse import    add sits from a .zip or session files
```

A hidden `--raw-log` flag on `pulse sit` saves raw notification bytes for building test fixtures. The last practice used becomes the next default. Defaults for scene, bell, and minutes come from `config.toml`.

### Flow (CLI and web)

1. **Connect.** Find the remembered strap. Show "listening for your heart…" until beats arrive with good skin contact. After about 15 seconds without contact, suggest wetting the electrodes. The sit cannot begin until the signal is good.
2. **Arrival.** Show the practice and duration. Enter or Begin rings the opening bell.
3. **Sitting.** The scene fills the screen. No clock, except a brief glance at elapsed time on `t`. The timer (if set) ends the sit with the closing bell. `q` ends early and still saves.
4. **Closing bell.** `plain` rings one strike. `heart` rings three strikes on predicted heartbeats: Bluetooth delivers beats about a second late, so the next beats are predicted from the last few intervals. `off` rings nothing.
5. **Reveal.** The scene plays its ending (below). Whatever the scene, the sit's cover is its seal.
6. **Note.** "A word about this sit?" Enter skips. The sit is saved, and the CLI mentions `pulse open`.

### Scenes

Each scene takes the analysis stream and time and produces a drawing. Every scene must also work without breath data, falling back to a gentle default motion.

**The seal.** Every sit has a seal: concentric rings in the spirit of the pilgrim-podcast episode seals, where every mark is a measurement. One ring per five minutes, outside in; one dash per breath; ring weight from heart rate; bold where heart and breath were in step; a line at the settling point; a dot per movement; rotated so the rings start where the hour hand was when the sit began; colored by practice. The full rules are in `docs/superpowers/specs/2026-12-17-pulse-stage-3a-seal-and-corona-design.md`.

| Scene | During the sit | Reveal and cover |
|---|---|---|
| **Corona** (default until Wet paper exists) | The opening bell's ripple draws the seal's boundary. Around the seal, 96 lines, one per recent heartbeat, carry the wave of the heart speeding and slowing with the breath; each beat pops the corona outward a little and the circle swells with each in-breath. Inside, the seal writes itself one breath at a time. Nothing in it changes to signal a "good" state. | The closing bell's ripples, then the seal is stamped: the settling line appears and the seal grows to full size. |
| **Wet paper** | Blank washi in the season's color. Each heartbeat drops a faint bead of ink. The breath moves the water so the ink drifts in slow tides. A movement event makes a ripple. | The paper dries: ink darkens to full contrast over about 15 s, and the sit's seal is stamped onto it. |
| **Darkroom** | Blank paper, optionally one faint dot beating with the heart. | The sit's seal develops out of the paper, like a print in a tray. |
| **Lantern** | One paper lantern in the dark. Its glow swells with each breath and flickers faintly with each heartbeat. | A long-exposure image of the lantern's glow across the whole sit, drawn as rings of light. |
| **Night sky** | Each heartbeat lights a faint star. The moon shows its real phase for the date. pulse does not collect location. | The stars settle into the sit's Poincaré cloud as a constellation. |

Build order: Darkroom, Corona, Wet paper, Lantern, Night sky. The reveals of Lantern and Night sky play before the seal appears as the cover.

### Rendering and sound

- **Terminal:** kitty, Ghostty, WezTerm, and iTerm2 get the full image through their graphics protocols. Other terminals get braille-dot rendering (2×4 dots per cell). Terminal capability detection follows meditate-cli.
- **Web:** drawings from WASM are drawn as SVG (the seal) or canvas (live scenes). During the sit the page goes fullscreen and holds a Screen Wake Lock.
- **Palette:** paper and ink colors follow season and time of day, in the spirit of meditate-cli's palette.
- **Sound:** the CLI uses cpal and symphonia behind an `audio` feature, as meditate-cli does. The web uses Web Audio. The bell sample must be CC0 or owned by the author.
- **Unsupported browsers:** a plain note says recording needs Chrome or Edge, and that viewing and importing work anywhere. Connecting on the web uses the browser's device picker, which requires a click.

## 6. Dashboard

The website and `pulse open` serve the same pages: a sit page, a history page, and a page per practice.

### Sit page

1. **Cover.** The sit's seal at full width, with the note set around its rim as a legend: it runs clockwise from the hour-hand gap, just outside the settling line, at one size, for up to one full turn. Below it: date, time of day, practice, duration, and the note in italics. Details in the Stage 3b-1 spec.
2. **Replay.** Play the scene at 60× from the recorded data, so a 20-minute sit plays in 20 seconds.
3. **Visuals,** each with one plain sentence saying what it shows:
   - **The seal, read closely:** hover a dash to see that breath ("in 3.4 s · out 4.7 s"); click a ring to choose the stretch the braid and the Poincaré cloud look at. Details in the Stage 3b-2 spec.
   - **Ink scroll:** heart rate as one brushstroke across the sit, breath as a faint wash beneath it, small marks at movement events, a small seal mark at the settling point.
   - **Braid:** the chosen stretch up close, as the ring unrolled: each inhale a dash, the heart woven over and under them, in-step breaths bold. Scrollable across the stretch.
   - **Poincaré cloud:** each beat interval plotted against the next, the chosen stretch's beats dark.
4. **Details (collapsed).** The section 4 summary, each value with a one-line plain explanation, including corrected-beat percentage and low-signal stretches.
5. **Actions.** Download the seal as PNG (with or without text), as plotter-ready SVG line art (weight kept as extra pen passes, guide rings on their own layer), or as a one-color vermilion hanko (red marks with a light grain). Download the session file. Delete the sit, which moves it to a trash folder with an undo; nothing is erased automatically.

### History page

1. **Practice seals.** A row of one seal per practice above the wall: a long exposure of that practice's sits, each drawn faintly over the others and turned to one start. Descriptive only, with no averages to beat. Each opens its practice's page.
2. **Seal wall.** One small seal per sit, grouped by month, newest first, with paper tinted by season (hemisphere guessed in the browser from its time zone, with a toggle). Hover shows practice and duration. Click opens the sit.

### Practice page

One page per practice, which is how the history is filtered by practice:

1. **Its practice seal,** large, with how many sits and how long they usually are.
2. **Practice portrait.** The typical heart-rate curve over the first 20 minutes, with your other practices faint behind it for comparison.
3. **Over the weeks.** Gentle lines for settling time, breath rate, and RMSSD, with numbers on hover. No best markers, no streaks.
4. **Its sits,** as a wall.

### Look and feel

- Pilgrim's visual language: Cormorant Garamond and Lato, as in pilgrim-viewer, self-hosted.
- Light and dark mode.
- Under `prefers-reduced-motion`, every animation becomes a still image.
- Responsive. Phones can view everything, and Android Chrome can also record.

### First visit

A few sample sits so visitors without an H10 can see what pulse does. They come from the author's own recorded sits, added once the author chooses which to share. Until then the first-visit screen explains pulse and offers import.

## 7. Error handling

**Before the sit:**

- **Bluetooth off or no adapter:** say so directly.
- **macOS permission missing:** name the terminal app (from `TERM_PROGRAM`) and give the path System Settings → Privacy & Security → Bluetooth → add the app.
- **Linux permission problems:** point to the common BlueZ permission fixes.
- **Strap not found:** "Is the strap on and damp? The H10 only wakes up on skin contact." Mention that another app holding the connection, such as Polar Beat or a watch, may need closing.
- **PMD streams fail to start:** say so at arrival and offer heartbeat-only recording.
- **Web Bluetooth unsupported:** the plain note from section 5. Cancelling the device picker returns to the start screen without an error.

**During the sit:**

- **Disconnect or lost contact:** the scene keeps moving gently on its own. Reconnect in the background. Record the events. The analysis treats the stretch as a gap.
- **Tab in the background (web):** recording and flushing continue. Only drawing pauses.

**After the sit:**

- **Save failure** (disk full, storage quota): keep the sit in memory and immediately offer it as a file download.
- **Crash:** recovery from the journal on the next launch.

**Import:** validate each file before writing. Invalid files are skipped and listed with their reason. Newer-version files get the update message from section 3.

**In code:** errors carry context and are never swallowed. During a sit they become logged events instead of messages on screen.

## 8. Testing

pulse-core is built test-first.

- **Decoding.** Real bytes captured from the author's H10 with `--raw-log`, committed as fixtures. Also hand-built cases: 8-bit and 16-bit heart rate, energy-expended flag, multiple RR intervals per notification, contact bits.
- **Analysis with known answers:**
  - RR series with injected missed and extra beats; correction restores them.
  - RR modulated at 6 breaths/min with a 10 bpm swing; measured swing ≈ 10 bpm.
  - A 0.1 Hz sinusoid on a random accelerometer axis plus noise; detected rate 6 breaths/min.
  - Exponential heart-rate decay to a plateau; settling time within tolerance.
- **Chunk invariance.** The pipeline gives identical output for any chunking of the same input.
- **Session format.** Write/read round trip. Newer versions refused. Version-1 fixture files kept permanently.
- **Scenes and the seal.** The same input renders identical pixels twice. Seals and scene frames for fixture sits match committed reference images within a small tolerance.
- **CLI.** A fake transport replays captured bytes, so `pulse sit` runs end to end in tests without hardware.
- **Web.** Vitest for storage, import/export, and dashboard data shaping, with a fake Bluetooth device replaying the same fixtures.
- **Cross-compatibility.** A CLI-recorded file opens in the web app, and the reverse.
- **Release checklist.** A manual pass with a real H10 on macOS, Linux, and Windows, plus desktop Chrome and Android Chrome.

## 9. Shipping

- **Repo:** `walktalkmeditate/pulse`, MIT license.
- **Names:** the binary is `pulse`. The crate is `pilgrim-pulse`, because `pulse` and `pulse-cli` are taken on crates.io.
- **Install:** `brew install walktalkmeditate/tap/pulse`, `cargo install pilgrim-pulse`, GitHub release binaries (aarch64-apple-darwin, x86_64-apple-darwin, x86_64-unknown-linux-gnu, x86_64-pc-windows-msvc), and install scripts, all mirroring meditate-cli's release workflow.
- **CI:** `cargo fmt --check`, `cargo clippy`, `cargo test`, the WASM build, and the web tests.
- **Website:** pulse.pilgrimapp.org on GitHub Pages. The custom domain is set in the repo's Pages settings, as cli.pilgrimapp.org does it. Pages provides the HTTPS that Web Bluetooth requires.
- **Analytics:** none, matching pilgrim-viewer and cli.pilgrimapp.org.
- **Search and link previews:** the page names itself ("pulse — a meditation recorder for the Polar H10") and says what it does, with a canonical address, a seal favicon and home-screen icon, browser-bar colors for each paper, Open Graph and Twitter cards around a 1200×630 picture of a seal, a WebApplication description for search engines, `robots.txt` and a sitemap, as the sibling sites do.
- **Disclaimer:** the README and the site state that pulse is not a medical device.

## 10. Delivery stages

Each stage leaves something usable. Recording comes first so the author's real sits exist early and become fixtures for everything after.

1. **Record.** pulse-core decoding and session format. `pulse devices` and `pulse sit` with the Darkroom scene, plain bells, crash-safe journal, and `--raw-log`. Sits are saved to the folder from day one.
2. **Analysis.** The streaming pipeline and summaries, verified on synthetic signals and the author's recorded sits.
3. **Seal, dashboard, export.** 3a: the seal, the Corona scene, the Darkroom reveal, live analysis in the sit, terminal images, `pulse wall`. 3b: pulse-wasm, the sit and history pages, `pulse open`. 3c: export and import.
4. **Web recording.** Web Bluetooth, IndexedDB storage and crash safety, unsupported-browser handling. pulse.pilgrimapp.org goes live.
5. **Scenes.** Wet paper, Lantern, and Night sky in terminal and web, the heart bell, and replay, including a music-box replay where each breath-dash plucks a soft note whose pitch follows heart rate.
6. **Release.** Homebrew, crates.io, release binaries, install scripts, sample sits.
