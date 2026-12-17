# pulse Stage 3a (The seal and the corona) — Design

**Date:** 2026-12-17
**Status:** Approved in conversation (sections 1–2 reviewed one by one; the author approved the rest and asked to proceed to the plan)
**Parent spec:** `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`. This stage replaces the parent spec's ensō with the seal. Section 9 lists the parent-spec edits.

## 1. Goal and scope

Give every sit a seal: a ringed mark, in the spirit of the pilgrim-podcast episode seals, in which every mark is a measurement. Give the sit a scene that is alive with the heart: the corona. Both are drawn by the pure core, so the terminal now and the website in Stage 3b show the same thing.

**In scope**
- The seal model, computed from a session and its analysis.
- A shape model (`Drawing`) and a pure rasterizer in `pulse-core`.
- The Corona scene, new and the default, and the Darkroom reveal (the seal develops).
- Live analysis during the sit, feeding the scene.
- A reveal step between the closing bell and the note.
- Terminal images: kitty protocol (kitty, Ghostty, WezTerm), iTerm2 inline images, and braille for everything else.
- `pulse wall`, and the seal at the top of `pulse summary`.
- One new analysis output, `Output::Gap`.

**Out of scope**
- **Stage 3b (dashboard):** the website, `pulse-wasm`, SVG output, the note as the seal's inscription, hover and click on the seal, practice seals, and SVG, PNG and hanko downloads.
- **Stage 3c:** export and import.
- **Stage 5:** Wet paper, Lantern and Night sky; the heart bell; replay, including the music-box sound.

## 2. The seal

`pulse_core::seal` turns a sit into a `Seal`: the geometry in unit space (a square of side 1, center (0.5, 0.5)), plus the text that travels with it. The same input always gives the same seal.

### Input

```rust
pub struct SealInput {
    pub id: String,
    pub started_at: String,   // RFC 3339 with offset, as in the session file
    pub practice: String,
    pub duration: f64,        // seconds covered so far (live) or the whole sit
    pub note: Option<String>,
    pub heart_rate: Vec<(f64, f64)>,       // Output::HeartRate points
    pub breaths: Vec<(f64, BreathKind)>,   // Output::BreathEvent
    pub in_step: Vec<(f64, f64)>,
    pub low_signal: Vec<(f64, f64)>,
    pub gaps: Vec<(f64, f64)>,
    pub movements: Vec<(f64, f64)>,
    pub settling: Option<f64>,             // None while live
    pub open_at: Option<f64>,              // live only: draw an unfinished in-breath up to here
}
```

`SealInput::from_analysis(&Session, &Analysis)` builds the finished input. The live scene builds one incrementally (section 4).

### Rings

- **Ring length.** One ring per ring length, outside in. The ring length is the smallest of 5, 10, 20, 40, … minutes for which the sit needs at most 12 rings, so sits up to 60 minutes get five-minute rings. A sit that ends partway through a ring leaves that ring partial. A ring is added only once more than one second spills into it, because the closing bell rings on the first tick after the planned time: a 20-minute sit is four rings, not four and a sliver.
- **Planned length.** `SealInput.planned` carries a timed sit's planned length. The rings are laid out for the longer of it and the duration, so the live seal of a timed sit keeps its rings still from the first breath; guides and marks still stop at the duration. Untimed sits and finished seals have no planned length.
- **Radii.** The outer boundary circle has radius 0.445. Ring *i* sits at `0.392 − i·s`, where `s = min(0.046, (0.392 − 0.215) / (rings − 1))`. The space inside 0.215 is kept clear for the caption.
- **Start angle.** Every ring begins at the hour-hand angle of the local start time: `−π/2 + ((hour mod 12) + minute/60) / 12 · 2π`, with angles measured clockwise from the top. The hour and minute come straight from the `started_at` text, which carries the local offset. If the text can't be parsed, the start is at the top.
- **Time on a ring.** A time *t* on ring *i* sits at `start + ((t − i·L) / L) · 2π`, where *L* is the ring length.

### Marks

| Mark | Rule |
|---|---|
| Boundary | The outer circle, width 1.5/300, alpha 0.8, open by ±0.07 rad around the start angle (the gap). |
| Guide rings | A faint circle per ring (width 0.5/300, alpha 0.13), drawn only where the sit has data: broken at gaps, and in heart-only seals at low-signal stretches. |
| Dashes | One per breath: from an `Inhale` event to the next `Exhale`. A breath that crosses a ring boundary continues on the next ring. An `Inhale` with no `Exhale` before the end, or before a gap, is dropped. When live, an unfinished in-breath is drawn up to `open_at`. |
| Ring weight | The ring's mean heart rate (time-weighted, low-signal excluded), normalized across the sit's rings: `(hr − min) / max(8 bpm, max − min)`. Dash width = `(0.24 + 0.76·weight) · wmax`, with `wmax = min(3.8/300, 0.62·s)`. A ring with no heart data takes weight 0.08. |
| In step | Dashes whose midpoint falls in an in-step stretch: width ×1.45, alpha 1.0. Other dashes: alpha 0.72. |
| Heart only | If the sit has no breath events at all, each ring is drawn as solid arcs at its ring weight, broken at gaps and low-signal stretches. |
| No heart data | Guide rings and the boundary only. |
| Settling | One line at the settling time's angle, from 0.025 inside its ring out to 0.485, width 1/300, alpha 0.8. Only when `settling` is `Some`. |
| Movement | A dot, radius 0.008, alpha 0.85, at 0.02 outside its ring, at the movement's start. |
| Breath during low signal | Dashes still draw during heart low-signal stretches and heart gaps (lost contact, a stalled beat run), because the breath comes from chest motion. Heart gaps count as low signal for ring weight and heart-only arcs. Only motion gaps, where the accelerometer sent nothing, blank everything. |

### Wobble and color

- **Wobble.** The seal carries `wobble: Wobble { seed, amount: 0.004 }`. The seed is a 64-bit FNV-1a hash of the sit id. The rasterizer displaces every shape by smooth, seeded value noise, which plays the role of the podcast's `feTurbulence` filter.
- **Color.** The seal stores the practice. Colors resolve per theme from `pulse_core::palette`:

| Practice | Dark | Light |
|---|---|---|
| zazen | `#C8A87A` | `#7A5C36` |
| breath | `#A8D8D0` | `#3E7F78` |
| metta | `#D9A35A` | `#9A6420` |
| body-scan | `#7FA6BA` | `#1B3A4B` |
| open-awareness | `#B4C2CA` | `#56656E` |
| anything else | `#C8B888` | `#6E6440` |

- **Paper.** Pilgrim's paper: dark `#12161D`, light `#F3F1EB`. The terminal always uses dark.

### Text

`Seal.caption` holds `minutes` (rounded), `practice`, `started_at` and `note`, as data. The core never rasterizes text:
- The terminal prints a caption line under the image.
- Stage 3b sets the text in Lato, with the note around the rim.

## 3. Drawing and rasterizing

### `pulse_core::draw`

```rust
pub struct Drawing { pub shapes: Vec<Shape>, pub wobble: Option<Wobble> }
pub enum Shape {
    Arc { radius: f64, start: f64, end: f64, width: f64, alpha: f64 },  // centered on (0.5, 0.5)
    Line { from: (f64, f64), to: (f64, f64), width: f64, alpha: f64 },
    Dot { at: (f64, f64), radius: f64, alpha: f64 },
    Band { inner: f64, outer: f64, alpha: f64 },  // soft radial glow, peak at the middle
}
```

Every drawing uses one ink on one paper, which is all the seal and the corona need.

### `pulse_core::raster`

- **`ink_map`.** `ink_map(&Drawing, width, height) -> InkMap` gives one coverage value in 0..1 per pixel. Shapes are composited "over" in order: `a ← a + s·(1 − a)`.
  - **Coverage.** Each shape is rasterized only inside its bounding box, padded by the wobble. Coverage comes from a signed distance with a one-pixel ramp, so edges are anti-aliased.
  - **Wobble.** Applied as an inverse warp: the pixel at *p* samples the shape at `p + amount · noise(p)`.
- **`paint`.** `InkMap::paint(ink: Rgb, paper: Rgb) -> Surface` gives RGBA pixels. `Surface` is `{ width, height, rgba: Vec<u8> }`.
- **`develop`.** `InkMap::develop(t) -> InkMap` drives the Darkroom reveal. Each pixel's coverage becomes `a · clamp((1.6t − (1 − a)) / 0.6, 0, 1)`, so dense ink appears first and faint ink last. At `t = 1` the map is unchanged.
- **Purity.** Everything is pure and builds for wasm32. Noise and trigonometry use only `f64` operations from `core`/`std`, with no platform randomness.

## 4. The scenes

### Live analysis in the sit

- **Feeding the analysis.** `run_sit` creates an `Analyzer` at `Action::Begin`. Every `Action::Record(entry)` also goes to it: heart rate, accelerometer and events. ECG is skipped.
- **Routing outputs.** The scene receives the analysis outputs. For the pops it also gets each predicted beat time from the beat pulse that drives the Darkroom dot: a packet's beats are spread out at their RR spacing, so the corona pops once per heartbeat, not once per Bluetooth packet.
- **Bells.** `Action::OpeningBell` and `Action::ClosingBell` reach the scene as bell strikes with their times.

### `pulse_core::scene`

```rust
pub enum SceneKind { Corona, Darkroom }
pub struct SceneState { /* live SealInput, beats window, breath value, ripples */ }
impl SceneState {
    pub fn new(kind: SceneKind, meta: SealMeta) -> SceneState;   // id, started_at, practice
    pub fn push(&mut self, at: f64, outputs: &[Output]);
    pub fn raw_beat(&mut self, at: f64);
    pub fn bell(&mut self, at: f64, kind: BellStrike);          // Opening | Closing
    pub fn signal(&mut self, at: f64, live: bool);              // disconnect / reconnect
    pub fn frame(&self, now: f64, motion: Motion) -> Drawing;   // Motion::Full | Reduced
    pub fn reveal(&self, seal: &Seal, t: f64, motion: Motion) -> Reveal;  // t: seconds since the reveal began
}
pub enum Reveal { Drawing(Drawing), Develop { seal: Drawing, t: f64 } }
```

All times are seconds since the sit began, on the same clock as the session.

### Corona

- **Layout.** The seal-so-far is drawn at scale 0.64 around the center. Its settling line and caption are withheld until the reveal.
- **Lines.**
  - **What they show.** 96 lines, one per recent corrected beat from `Output::Beat`.
  - **Order.** The newest beat is at the top, and older beats run clockwise, so the wave flows clockwise as beats arrive.
  - **Length.** `0.012 + 0.055 · (0.5 + 0.5·d)`, where `d = (rr − mean) / max(25 ms, max |rr − mean|)` over the window.
  - **Alpha and width.** Alpha is `0.22 + 0.55·(1 − i/96)`, and width 1.5/400.
- **Base radius.** `0.64·0.445 + 0.03 + 0.022·b`, where `b = (breath value + 1) / 2` from `Output::Breath`. When there's no breath data, `b = 0.5`.
- **Pop.** After each raw beat, lines lengthen by `0.025 · e^(−(now − beat)/0.16) · (1 − i/96)`.
- **Glow.** A `Band` around the base radius with alpha `0.05 + 0.09·b + 0.08·pop`.
- **Ripples.** A ripple is a circle growing outward with fading alpha:
  - **Opening bell:** a ripple grows from the center to the seal's boundary over 2.5 s. The boundary circle appears as the ripple reaches it.
  - **Movement:** a ripple from the base radius out by 0.22 over 1.6 s.
  - **Closing bell:** one ripple per strike.
- **Lost signal.** When there has been no raw beat for 3 s, or the strap is disconnected, line lengths ease to the minimum over 2 s. The corona then drifts clockwise at 0.6°/s until beats return.
- **Before the opening bell:** only the faint, still boundary circle.
- **Never evaluative.** No constant or color depends on in-step, swing, or any other analysis result. The seal-so-far still shows bold in-step dashes, about a minute late, as a record.
- **Reveal** (about 3 s from the closing bell):
  - The closing ripples finish and the corona lines fade out over 1.5 s.
  - The settling line draws outward over 0.6 s.
  - The seal eases from scale 0.64 to 1.0 over 1 s. The last frame, the finished seal at full scale, is the cover.

### Darkroom

- **During the sit:** unchanged. The text-cell view stays: blank paper, the optional beating dot, and the captions.
- **Reveal** (8 s): `Reveal::Develop`. The finished seal's ink map develops over 8 s, then the caption appears.

### Reduced motion

`Motion::Reduced` applies when `REDUCE_MOTION` is set and not `0`, as in meditate-cli:
- No pops, swell or ripples, and the corona drift stops.
- The view redraws at most once a second.
- Reveals jump straight to the finished seal.

## 5. The sit flow

**Reveal**
- **When it runs:** after `Phase::Done` with a saved sit, meaning there was a journal and an end time.
- **Building the seal:** `run_sit` flushes the journal, reads it back, and builds the session with `journal::assemble` (no note). It then runs `analyze` and builds the `Seal` from that.
- **Why read it back:** the finished seal then comes from the same data as the saved file, and so matches the dashboard exactly. The live analysis drives only the live frames.
- **Skipping:** any key skips to the end of the reveal.

**Note prompt**
- Drawn under the finished seal and its caption.
- **If the journal can't be read back:** the reveal is skipped and a diagnostics line is written. The note prompt and the save carry on as before, and the sit is never lost over a seal.
- **If the sit ends before it began:** no reveal, as today.

**Views**
- `SitView` gains `render_scene(&SceneFrame<'_>)`, which takes the scene's drawing (or develop state), the caption lines and the phase. It also gains `render_seal_note(&Seal, text)`.
- `DarkroomView` keeps its text rendering for the sitting phase and uses the image path for the reveal.
- `CoronaView` uses the image path throughout.
- `NullView` ignores them all.

**Frame pacing**
- kitty: every tick (50 ms, 20 fps).
- iTerm2 and braille: every 100 ms.
- Reduced motion: once a second.
- A frame identical to the last is not resent.
- Frames are drawn on a painter thread, never on the loop that timestamps and records the strap's data. If the terminal falls behind, a frame still waiting is replaced by the newest one; a write error reaches the view on its next frame.

## 6. Terminal images (`src/term/`)

**`caps`**
- **Graphics.** Braille inside tmux, screen, or zellij (`TMUX`, `STY`, `ZELLIJ`, or a `tmux`/`screen` `TERM`), which drop kitty graphics. Otherwise `TERM_PROGRAM` decides when set: `ghostty`, `WezTerm`, or `kitty` get kitty graphics, `iTerm.app` gets iTerm2 images, anything else braille, whatever kitty or Ghostty variables it inherited. With no `TERM_PROGRAM`: kitty graphics for `TERM=xterm-kitty`, `TERM=xterm-ghostty`, `KITTY_WINDOW_ID`, or `GHOSTTY_RESOURCES_DIR`; otherwise braille.
- **Color depth.** Truecolor, 256 colors, 16 colors, or none (`NO_COLOR`, or `TERM=dumb`).
- **Other.** Reduced motion, and whether stdout is a TTY.
- **Testability.** Detection runs against an injected `Env`, ported from meditate-cli.

**Encoders**
- **`kitty`:**
  - **Frame escape:** `a=T,f=32,s=W,v=H,i=1,p=1,c=COLS,r=ROWS,C=1,q=2`.
  - **Payload:** base64 in chunks of at most 4096 bytes, with `m=1` on every chunk but the last.
  - **Frames:** each frame replaces the image in place, and teardown sends `a=d,d=a`.
- **`iterm`:** `ESC ] 1337 ; File=inline=1;width=COLS;height=ROWS;preserveAspectRatio=1 : base64(BMP) BEL`, with a 24-bit bottom-up BMP, as in meditate-cli.
- **`braille`:** works on the `InkMap`.
  - **Dots:** each cell covers 2×4 pixels. A dot is lit when its pixel's coverage is at least 0.35, with dot bits in Unicode braille order (base U+2800).
  - **Color:** the cell's foreground is the ink scaled by the mean coverage of its lit dots, and its background is the paper. Both are reduced to the detected color depth; at 256 colors that means the nearest xterm cube color (levels 0, 95, 135, 175, 215, 255) or gray. The screen is painted with the paper at every color depth. With no color, dots only.

**Layout and size**
- A square image takes the largest square region that leaves room for four caption lines and a gap row, assuming cells twice as tall as wide: `cols = min(width, 2·rows)`. Four lines is the most any sit screen shows (the note), so the picture keeps one place from the listening screen through the note, and captions come and go without moving it. Only a resize, or a switch between a picture and plain text, clears the screen.
- A picture that is already on screen is not drawn again: typing a note rewrites only the caption rows.
- Live frames render at most 320 pixels on a side, and stills at most 512.
- For braille, the pixel size is exactly `2·cols × 4·rows`.

## 7. Commands

**`pulse sit --scene corona|darkroom`**
- Corona is the default. `config.toml`'s `scene` overrides it.
- The session file records the scene, as it does today.

**`pulse summary [sit]`**
- When stdout is a TTY, prints the sit's seal above the details: a still image, or braille, up to 24 rows tall, with its caption.
- Piped output stays text only.

**`pulse wall [--count N] [--simulated]`**
- Prints the seals of the N most recent sits (default 24), newest first, in rows that fit the terminal width.
- Each tile is an 18-column image with a date line under it, for example `Wed 17 Dec · 6:40 am`.
- Sits are listed from the index and analyzed on the fly.
- Damaged files are skipped and reported as `pulse summary` does.
- When stdout isn't a TTY, it prints one text line per sit instead.

**Analysis change:** `Output::Gap { start, end, kind }` is emitted whenever the analyzer records a gap. `GapKind::Heart` marks a beat run that ended (lost contact, a stall, a disconnect); `GapKind::Motion` marks a stretch with no accelerometer data. A disconnect that never recovers gives both, running to the end of the sit; a heart that returns before the end gives no gap to the end. It joins the chunk-invariance and determinism tests, and `ANALYSIS_VERSION` stays 1 because summaries don't change.

## 8. Testing

All core work is test-first. Fixtures come from the seeded simulator (`sim::simulated_session`); no recorded heart data is used.

**Seal model**
- One dash per inhale–exhale pair.
- Ring count and the ring-length rule: a 60-minute sit gets 12 five-minute rings, and a 61-minute sit gets 7 ten-minute rings.
- Start angle from `started_at` (06:40 → 200°, 21:10 → 275°, unparsable → top), and the boundary gap at the start.
- Ring weights ordered by ring heart rate, and equal when the heart rate is flat.
- In-step bolding, the settling line on its ring, and movement dots.
- Gaps blank everything, while low-signal stretches blank only guide rings and heart-only arcs.
- The heart-only fallback, the no-heart seal, the live open dash, determinism, and the wobble seed from the id.

**Rasterizer**
- Determinism, and coverage on and off an arc, line and dot.
- The develop function is monotone (dense pixels appear first), zero at `t = 0` and the identity at `t = 1`.
- **Reference images:** finished seals for three simulated sits, plus one corona frame, as committed PPM files under `crates/pulse-core/tests/references/`. Each must match within a channel difference of 2 on at least 99.5% of pixels. `PULSE_UPDATE_REFERENCES=1` rewrites them.

**Scene**
- Frame determinism, line count and order, the pop's decay, and the base radius following the breath value.
- Reduced motion removes the pop, swell and ripples.
- Lost signal relaxes the lines.
- The corona's lines and glow are identical with and without in-step outputs.
- The reveal's timeline.

**Terminal**
- Caps detection tables.
- kitty chunking and keys.
- iTerm2 BMP header and escape.
- Braille bit order and color reduction.
- Image layout for given terminal sizes.

**CLI**
- A simulated sit feeds the scene: after the bell, its seal-so-far has breaths and the corona has beats.
- The reveal runs before the note prompt, and a key skips it.
- An unreadable journal still saves the sit.
- `pulse wall` tiling, and text output when not on a TTY.
- `pulse summary` prints the seal only on a TTY.

**Analysis:** `Output::Gap` appears for a disconnect (both kinds) and for lost contact (heart only), is chunk-invariant, and gives no gap to the end when the heart returns before the end.

## 9. Changes to the parent spec

- **§2 pulse-core:** scenes and the seal are shape models (`Drawing`). The core rasterizes them for the terminal, and the web draws them as SVG or canvas.
- **§5 Flow, step 5:** the scene plays its ending, and the sit's seal is its cover whatever the scene.
- **§5 Scenes:**
  - **Corona** is added.
  - **Darkroom's** reveal develops the seal.
  - **Wet paper's** reveal stamps the seal as the paper dries.
  - **Lantern and Night sky** keep their reveals.
  - **The cover** is always the seal.
  - **The default scene** is Corona until Wet paper exists; revisit then.
- **§5 Rendering:**
  - **The image:** terminal images come from `InkMap`, and braille works on coverage.
  - **The web:** draws the `Drawing`, not raw pixels.
- **§6 Sit page:**
  - **The cover** is the seal, with the note as its inscription.
  - **Visuals:** the ensō visual becomes the seal, where hovering a dash shows that breath and clicking a ring replays that stretch.
  - **Actions:** add SVG (plotter-ready) and hanko (one-color vermilion) downloads.
- **§6 History page:**
  - **Seal wall:** the ensō wall becomes the seal wall.
  - **Practice seals:** a composite seal per practice of your typical sit, descriptive only, sits beside the practice portraits.
- **§8:** scene reference images cover the seal and the corona.
- **§10:**
  - **Stage 3** splits into 3a (seal and corona), 3b (dashboard) and 3c (export and import).
  - **Stage 5** adds the music-box replay: each breath-dash plucks a soft note whose pitch follows heart rate.
