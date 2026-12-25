# pulse

A meditation recorder for the Polar H10. Wear the strap while you sit, and pulse
records your heart and your breath, then leaves the sit behind as a seal: rings drawn
from what your body did, one dash for every breath. It runs in your browser or your
terminal. There's no account and no score, and nothing leaves your device.

[![Release](https://img.shields.io/github/v/release/walktalkmeditate/pulse?color=9A6420&label=release)](https://github.com/walktalkmeditate/pulse/releases)
[![CI](https://github.com/walktalkmeditate/pulse/actions/workflows/ci.yml/badge.svg)](https://github.com/walktalkmeditate/pulse/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-9A6420.svg)](LICENSE)
[![Sit in your browser](https://img.shields.io/badge/%E2%96%B6%20sit%20in%20your%20browser-pulse.pilgrimapp.org-9A6420)](https://pulse.pilgrimapp.org)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/seal-dark.png">
    <img src="docs/images/seal-light.png" width="440" alt="A seal: nine rings of dashes, one ring for every five minutes of a 45-minute sit, the outer rings heavier, with the note “rain on the roof, then nothing” written around the rim">
  </picture>
</p>

<p align="center"><sub>A 45-minute metta sit, with its note written around the rim.</sub></p>

**[▶ Open pulse.pilgrimapp.org](https://pulse.pilgrimapp.org)** to record a sit
straight from the page in Chrome or Edge, on a computer or on Android. No strap? Try
a simulated one. There's nothing to install, and your sits stay in your browser.

Or sit in your terminal: `brew install walktalkmeditate/tap/pulse`, or see
[Install](#install) for Cargo, the one-line installers and Windows.

Sibling to [`meditate`](https://github.com/walktalkmeditate/meditate-cli) (breathe)
and [`talk`](https://github.com/walktalkmeditate/talk-cli) (reflect). `meditate` paces
your breath; `pulse` listens to it.

## What it is (and isn't)

- **Is:** a recorder for sitting practice. The H10 sends every heartbeat, an ECG, and
  the motion of your chest, which carries your breath. pulse keeps all of it, raw, and
  turns each sit into a seal and a page showing what your heart and breath did.
- **Isn't:** a score. No grades, no streaks, no personal bests. A racing heart and a
  slow one make equally good seals; if calm looked prettier, the art would become a
  scoreboard.
- **Isn't:** a medical device. pulse never names a heartbeat as a condition, and
  nothing it shows is medical advice.

## How to read a seal

- A ring for every five minutes, from the outside in.
- A dash for every in-breath; the gap after it is the out-breath.
- Heavier rings where your heart beat faster.
- Bold where your heart and breath moved together.
- A line where your heart settled.
- A dot where you moved.
- Turned so the rings begin where the hour hand stood when you sat down, and inked in
  your practice's color.

The same sit always draws the same seal. pulse keeps the raw data and draws from it,
so when its analysis improves, every old sit is redrawn with it.

## During a sit

<p align="center">
  <img src="docs/images/corona.png" width="640" alt="The Corona scene on a dark screen: a pale circle ringed by short lines, one for each recent heartbeat, their lengths rising and falling with the breath">
</p>

A sit is one of two scenes, with nothing to read. In the terminal it has the screen to
itself; on the website it is drawn on the lake, around whoever sits there. **Corona**
(the website calls it *moonlight*) begins with the opening bell's ripple drawing a
circle. Around it, 96 lines, one for each recent heartbeat, carry the wave of your heart
speeding and slowing with each breath, while the seal writes itself inside, one breath at
a time. **Darkroom** (*the dark*) is blank paper with one faint dot beating with your
heart; at the end, the seal develops out of the paper like a print in a tray.

Nothing interrupts. If the strap drops out or loses contact, pulse records it and
reconnects quietly in the background. In the browser, a key or a tap shows the time and
a way to end the sit, which takes a second step; a strap still gone after 30 seconds
gets one quiet line offering to reconnect it. A timed sit closes with a bell; then
the scene gives way to the seal, and pulse asks, "A word about this sit?"

## Reading a sit

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/reading-dark.png">
    <img src="docs/images/reading-light.png" width="640" alt="A sit's page: heart rate across 45 minutes as one brushstroke with the breath as a wash beneath it, a braid of breaths and heartbeat, and a cloud of beat-to-beat intervals">
  </picture>
</p>

Every sit has its own page, and every picture on it comes with one plain sentence
saying what it shows:

- **The seal, read closely.** Hover a dash to see that breath, or choose a ring to look
  at those five minutes.
- **Ink scroll.** Your heart rate across the whole sit as one brushstroke, with your
  breath beneath it and a mark where you settled.
- **Braid.** The chosen five minutes unrolled: each in-breath a dash, your heartbeat
  woven through them.
- **Poincaré cloud.** Each heartbeat's interval against the next.
- **Details,** folded away: heart rate, heart rate variability (RMSSD and SDNN), breath
  rate, settling time, and how many beats were corrected.

Keep the seal as a PNG, with or without its words, as plotter-ready SVG line art, or
as a vermilion hanko stamp. Or keep the session file itself.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/wall-dark.jpg">
    <img src="docs/images/wall-light.jpg" width="720" alt="A wall of small seals grouped by month on paper tinted by season, under a row of four practice seals: breath, metta, walking and zazen">
  </picture>
</p>

All your sits make a wall of seals, month by month, on paper tinted by the season. Above
it, each practice has its own seal, a long exposure of every sit you've given it, and
its own page showing how those sits have gone over the weeks. There are no averages to
beat.

## In your browser

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/lake-dark.jpg">
    <img src="docs/images/lake-light.jpg" width="720" alt="The website: a lake below low hills and a full moon, an empty stone with a lit lantern, and fourteen seals floating on the water around it, beside the words “The stone is yours.”">
  </picture>
</p>

[pulse.pilgrimapp.org](https://pulse.pilgrimapp.org) is a lake with a stone to sit on.
It records, keeps and reads sits entirely in the browser. A sit happens on the water,
with a ring for each heartbeat; when it ends, its seal floats off to join your others.
The newest fourteen stay around the stone, each a way into its sit, and the wall of them
all is below.

- **Look into a sit:** touch its seal and the view comes down to it. The rings uncoil
  into one line of time, with your heart above and each breath beneath; point at any
  moment, or use the arrow keys, to read it.
- **Hear it:** the same sit, thirty times faster. Each in-breath is a note, lower the
  longer it lasted; the tone under them is your heart, and a wooden knock is you moving.
- **No strap yet?** Breathe for a minute: hold anywhere on each in-breath and let go on
  the out-breath, and each breath leaves a dash on a ring. It keeps nothing.
- **Record** in Chrome or Edge, on a computer or on Android, over Web Bluetooth. On a
  phone, keep the page open; the screen stays on. Brave can too, once
  `brave://flags/#brave-web-bluetooth-api` is set to Enabled.
- **Keep:** sits live in your browser's storage, on your device. pulse asks the browser
  to hold on to them, but export a zip now and then all the same.
- **Recover:** if the tab closes mid-sit, the sit so far is offered back on your next
  visit.
- **Reconnect:** if the strap is still gone after 30 seconds, `r` (or "reconnect")
  opens the picker to choose it again. After your computer's Bluetooth restarts, Chrome
  can't reach the strap again until the page reloads, so the line says so and offers to
  end the sit, keeping what was recorded.
- **Keys:** `Enter` begins. Any key or tap shows the time and "end the sit"; a second
  `q` or `Enter` ends it, and `q` before you begin stops. `Esc` only leaves fullscreen.
- **Anywhere else** (Safari, Firefox) you can read and import sits, and try a
  simulated one.

## In your terminal

### Install

**Homebrew (macOS / Linux)**

```sh
brew install walktalkmeditate/tap/pulse
```

**Cargo (crates.io)**: the crate is `pilgrim-pulse`; the command it installs is
`pulse`, with the `pulse open` dashboard built in. It needs Rust 1.99 or newer.

```sh
cargo install --locked pilgrim-pulse
```

On Linux, the build needs the Bluetooth and sound headers (`libdbus-1-dev
libasound2-dev pkg-config` on Debian/Ubuntu); macOS needs nothing extra.

**One-line installers**

```sh
# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/walktalkmeditate/pulse/main/install.sh | sh
```

```powershell
# Windows
irm https://raw.githubusercontent.com/walktalkmeditate/pulse/main/install.ps1 | iex
```

They download the latest release's binary for Apple silicon or Intel Macs, x86_64
Linux or x86_64 Windows, check it against the release's checksums, and install it to
`~/.local/bin` (on Windows, `%LOCALAPPDATA%\Programs\pulse`). `PULSE_VERSION=0.1.0`
installs a chosen release instead.

**From source** ([Rust](https://rustup.rs), which picks up the pinned toolchain on its
own, and Node 24 or newer for the dashboard)

```sh
git clone https://github.com/walktalkmeditate/pulse
cd pulse
cargo install wasm-bindgen-cli --version 0.2.130 --locked --root target/tools
(cd web && npm ci && npm run build)
cargo install --locked --path .
```

The middle two steps build the dashboard; skip them and pulse still records, and
`pulse open` tells you how to add it later.

**Where it runs.** pulse has been tried with a real strap on macOS. Linux and Windows
are built and tested in CI but haven't met a strap yet. The Linux binary needs glibc
2.34 or newer (Ubuntu 22.04 and Debian 12 or later) and libdbus and ALSA at run time,
which desktops have; on an older system, or Linux on ARM, use `cargo install`.

### Use

```sh
pulse devices                             # find your strap and remember it
pulse sit                                 # sit until you press q
pulse sit --practice zazen --minutes 20   # a timed sit, closed by a bell
pulse sit --scene darkroom                # Corona is the default
pulse sit --simulate                      # no strap? a simulated one, kept apart
pulse sit --teach                         # teach pulse which way you breathe in, once
pulse summary last                        # what your last sit found
pulse wall                                # your recent seals, in the terminal
pulse open                                # read your sits in the browser
pulse export                              # every sit, as one zip
pulse import sits.zip                     # add sits from zips or session files
```

A practice is `breath`, `zazen`, `metta`, `body-scan`, `open-awareness`, or a word of
your own.

**While you sit:** `Enter` begins · `t` shows the time · `q` or `Esc` ends the sit.
Afterward, `Enter` keeps a word about it and `Esc` skips.

**Teach it your breath, once.** pulse finds each breath in the motion of your chest, but
which way the chest moves as you breathe in depends on you and on how the strap sits.
Sit once with `pulse sit --teach` and press `Space` as each in-breath begins, at least
eight times. pulse learns the direction, keeps it with your strap, and reads every sit
from that strap with it, earlier ones included; choosing another strap with
`pulse devices` forgets it. Without it, pulse guesses the direction in each sit, as it
always does for sits recorded in the browser.

Seals are drawn as real images in kitty, Ghostty, WezTerm and iTerm2, and in braille
everywhere else, including inside tmux.

## Your data

- **Terminal:** one `.pulse.json` file per sit in `~/.local/share/pulse/sits/` (or
  `$XDG_DATA_HOME/pulse/sits/`). It's plain JSON holding every heartbeat, ECG and
  accelerometer sample as the strap sent it. Settings live in `~/.config/pulse/`.
  Deleting a sit from the dashboard moves it to a trash folder, with an undo; nothing is
  erased on its own.
- **Teaching** (`pulse sit --teach`) adds one field, which way you breathe in, to your
  earlier sits from the same strap that don't have it yet. Nothing else in them changes.
- **Browser:** in the browser's own storage (IndexedDB), on your device.
- **Between them:** `pulse export` writes a zip the website imports, and the website
  exports a zip `pulse import` reads. The same sits come through, byte for byte.
- **Privacy:** no account, no analytics, no uploads. The website is static files on
  GitHub Pages. `pulse open` serves only your own machine, behind a token made fresh
  each time.

## Straps

The **Polar H10** gives pulse everything: beat-to-beat intervals, an ECG, and the
accelerometer that carries your breath. pulse has been checked with a real H10 on
firmware 5.0.0. **Other Bluetooth heart-rate straps** work with
heartbeats only, so their seals have no breath dashes; each ring is a solid line,
heavier where your heart beat faster. The ECG is recorded and kept for later; pulse
doesn't read it yet.

## Status

pulse is young. Its analysis was tuned on simulated sits, then retuned on real ones: three
sits where the author pressed a key at each in-breath. Taught which way the author
breathes in, pulse found 98% of those breaths in a still sit, 87% in a slow one and 77% in
one with shifts in posture; guessing, it finds 60 to 66%. Since every sit keeps its raw
data, old sits are redrawn whenever the analysis improves. Next up: following the breath
through changes in posture, three more scenes (Wet paper, Lantern and Night sky) and a
replay of the whole sit.

## Development

```sh
cargo test --workspace        # the core, the CLI and the WebAssembly façade
(cd web && npm test)          # the web app
(cd web && npm run dev)       # the site, live, once the install steps have built it
```

- `crates/pulse-core`: the core, with no I/O: H10 decoding, the session format, the sit
  engine, the analysis and the seal. The terminal and the browser share all of it. Its
  tests replay 20 seconds of real H10 packets.
- `crates/pulse-wasm`: the core for the browser, through wasm-bindgen.
- `src/`: the `pulse` command.
- `web/`: the website and the `pulse open` dashboard (Vite and TypeScript, no framework).
- `docs/superpowers/specs/`: the design, stage by stage.

## License

MIT. A gift to anyone who sits, and a quiet door to the [Pilgrim](https://pilgrimapp.org)
app if you'd like to keep walking with it.

<sub>Every picture above comes from a simulated sit: pulse's simulator breathes and
beats like a resting body, so the pictures can be shown without sharing anyone's
heart.</sub>

---

*Part of [momentmaker](https://github.com/momentmaker) · the
[walktalkmeditate](https://github.com/walktalkmeditate) pilgrimage.*
