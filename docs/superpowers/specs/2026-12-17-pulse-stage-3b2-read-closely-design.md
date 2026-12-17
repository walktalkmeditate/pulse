# pulse Stage 3b-2: Read closely — design

Status: approved in conversation on 2026-12-17. Parent spec: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md` (section 6). Builds on `docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md`; the seal's rules are in `docs/superpowers/specs/2026-12-17-pulse-stage-3a-seal-and-corona-design.md`.

## 1. What this stage delivers

The "understanding" half of the dashboard: everything in the parent spec's section 6 that 3b-1 left, except replay.

- **The sit page, read closely.** The cover seal becomes the way in: point at a dash to read that breath, choose a ring to look closer. Below it, the ink scroll (the whole sit), the braid (the chosen stretch up close) and the Poincaré cloud (beat against beat, the chosen stretch dark).
- **Practices.** A row of practice seals above the wall, each a long exposure of that practice's sits, opening a page per practice with its portrait and its weeks.

One stage, one spec, one merge; the plan orders the sit page first.

**Success:** with `pulse open --simulated`, every sit page shows its readable cover, ink scroll, braid and cloud, choosing a ring by click, button or drag moves the braid and the cloud, and every practice has a seal on the home page and a page with its portrait, weeks and sits. Every visual carries its one plain sentence.

## 2. The approach

Approach A, decided in conversation: **the core draws the art; the page draws the charts and handles interaction.**

- The core draws, in the seal's hand-drawn style and the practice's ink: the ink scroll, the braid, the Poincaré cloud (SVG), and the long exposures (pixels). Each picture comes with its scale, so the page can turn a pointer position into a moment of the sit without knowing how the picture was drawn.
- The page draws the over-the-weeks charts and the portraits as plain SVG with labels and hover, from numbers the core computes.
- All text on pictures comes from the page, as with the cover's legend in 3b-1.

## 3. The core

### Reading (`reading.rs`)

`Reading::from_analysis(session, analysis, seal) -> Reading` holds what the sit page draws from, serializable (camelCase):

- `duration`, `ringSecs`
- `heart: Vec<(t, bpm)>`, the heart-rate series as the analysis gives it (once a second)
- `breath: Vec<(t, value)>`, the breath signal at its analysis rate
- `beats: Vec<Beat { at, rrMs, corrected }>`
- `breaths: Vec<Breath { start, inhale, exhale: Option, inStep }>`: each inhale-to-exhale pair the seal draws as a dash, the inhale's length, the exhale's length until the next inhale (`None` for the last breath or one cut by a gap), and whether its middle falls in an in-step run
- `movements`, `lowSignal`, `heartGaps`, `motionGaps`, `inStep` as `(start, end)` spans
- `settling: Option<f64>`
- `wobble`, the seal's, so the pictures waver as the seal does

`Seal::ring_spans() -> Vec<RingSpan { radius, reach, from, to }>` gives each ring's radius, how far from it a point still counts as on it (half the ring spacing), and its time span. With the seal's `startAngle` it lets the page map a point to a ring and a moment without the seal's geometry constants: the nearest ring within its reach, and the time from the angle clockwise from `startAngle`. A test checks that every mark's middle maps back to its own ring and time.

### Pictures (`closely.rs`)

Each returns `Picture { svg, scale: Scale { from, to, left, right } }`: the SVG, and which seconds of the sit run from `left` to `right` in viewBox units. All three use `practice_ink(practice, theme)`, no background and no text, and the `draw.rs` wobble where they draw strokes.

- **`ink_scroll(reading, practice, theme)`**, viewBox `0 0 1000 200`.
  - Heart rate as one brushstroke: the heart series smoothed with a Gaussian of 24 s (σ), height running from this sit's slowest to its fastest smoothed rate (at least 8 bpm of range), width tapering at both ends. Stretches in `lowSignal` are drawn at 40% opacity; `gaps` break the stroke.
  - Breath as a wash beneath: the breath signal's positive half mirrored about a center line, blurred, at low opacity. Denser where breathing is faster, taller where it is deeper. Absent when there is no breath data.
  - A small vermilion (`HANKO`) seal mark above the stroke at the settling point; none without one.
  - A short ink fleck below the stroke at each movement.
- **`braid(reading, practice, theme, from, to)`**, viewBox `0 0 W 200` with `W = (to − from) · 10` (10 units per second; the page shows 90 s per screen width).
  - Each breath in the stretch as a dash on one center line from its start through its inhale, bold (1.45× width) when in step, as on the seal.
  - The heart as one thread from the beats (instantaneous rate from each interval, averaged over 5 beats), less its own 10 s average and scaled to its largest swing in the stretch (at least 3 bpm), so the thread crosses the dashes as the heart rises and falls with the breath while its level stays in the ink scroll. Drawn as a smooth curve, woven: every other dash is drawn over the thread, the others under it, with a paper-colored edge where they cross.
  - With no breaths in the stretch, the thread alone.
- **`poincare(reading, practice, theme, from, to)`**, viewBox `0 0 1 1`, returning `Cloud { svg, range: Option<(min_ms, max_ms)> }`, no range when there are no beats to plot.
  - Each pair of consecutive uncorrected beats outside `lowSignal` as a dot at (interval, next interval); beats in the stretch dark, the rest faint.
  - The identity diagonal as a faint guide. Both axes share the range, padded 5%.

### Practice seal (`exposure.rs`)

`long_exposure(seals: &[Seal], size: usize, theme) -> Surface` (RGBA, `size × size`):

- Each seal is turned to the circular mean of the seals' start angles, so the hour-hand gap shows when this practice is usually sat.
- Each seal's ink map at `size × size` is laid over the others at weight `min(0.5, 2.2 / n)`: coverage accumulates as `1 − Π(1 − weight · coverage)`.
- Every pixel is the practice's ink with the accumulated coverage as its alpha, so the page's paper shows through. No seals give a fully transparent surface.
- The page passes at most the 100 most recent seals of a practice.

### History (`history.rs`)

- **`curve(analysis, duration) -> Vec<Option<f64>>`**: 40 steps of 30 s covering the first 20 minutes, each the mean heart rate in that step outside `lowSignal` and heart gaps; `None` where there is none or the sit has ended.
- **`weeks(points: &[(started_at, Measure)]) -> Weeks`** for one measure of one practice:
  - Each sit lands in the week (Monday to Sunday) of its own local date from `startedAt`.
  - `dots`: every measured sit as `(started_at, value)`.
  - `line`: weekly medians as runs of `(week_start, median, count)`, a new run starting when two weeks in a row have no measured sits. No line with fewer than two weeks of measured sits.
  - `missing`: sits without a value, with their kind (`noSettlingPoint`, `tooShort`, `noBreathData`).
- **`portrait(curves: &[Vec<Option<f64>>]) -> Vec<Option<Band { median, low, high }>>`**: per step, the median and the middle half (25th to 75th percentile, linear interpolation between closest ranks) of the sits that have a value there; `None` where fewer than 3 do.

### Inks (`palette.rs`)

`practice_ink` keeps zazen, breath, metta, body-scan and open-awareness. Any other practice takes one of six more inks by `fnv1a(name) % 6`:

| ink | light | dark |
|---|---|---|
| moss | `#5E6B3A` | `#B7C48A` |
| plum | `#6B3F5E` | `#C9A0BE` |
| slate | `#3F4F6B` | `#A9B8D6` |
| rust | `#8A4A2E` | `#E0A585` |
| pine | `#2F5A45` | `#93C7AE` |
| ochre | `#8C6D1F` | `#E3C778` |

This replaces the single olive ink other practices had, so their seals change color everywhere they are drawn (wall, cover, downloads, terminal).

## 4. The index and `pulse open`

- `Entry` gains `curve: Vec<Option<f64>>`, from `history::curve`. An index whose entries lack it fails to parse and is rebuilt once, with the usual "reading N sits…" line, as when seals were added.
- `/api/sits` entries become `{ file, summary, seal, curve }`.
- Nothing else in `pulse open` changes.

## 5. `pulse-wasm`

Each export wraps a plain function, as in 3b-1, so the facade tests drive the same code.

- `openSit(session)` adds `rings` (the ring spans) and `reading` to what it returns.
- `inkScrollSvg(reading, practice, theme)`, `braidSvg(reading, practice, theme, from, to)` → `Picture` JSON.
- `poincareSvg(reading, practice, theme, from, to)` → `Cloud` JSON.
- `practiceSeal(seals, size, theme)` → RGBA bytes, `size` from 1 to 2048 pixels.
- `practiceWeeks(points)` → `Weeks` JSON; `practicePortrait(curves)` → bands JSON.
- `practiceInk(practice, theme)` → CSS color, for the page's charts.

## 6. The web app

### Routes

- `#/` home, `#/sit/<file>` as now.
- `#/practice/<name>`, the name percent-encoded; an undecodable name falls back to home, as sit routes do.

### The sit page (`#/sit/<file>`)

Order: the cover; the stretch buttons; ink scroll; braid; Poincaré cloud; Details; Keep. Each visual has its sentence above it in the page's quiet text. The reading is kept while the page is open, so changing the stretch or the theme redraws without analyzing again.

**The cover.**
- Pointing near a dash (on the nearest ring within its reach, the breath whose dash is nearest in time) shows one quiet line under the seal: `6:41 · in 3.4 s · out 4.7 s · in step` (`out` left off when unknown, `in step` only when it is). Sits without breath data show `6:41 · 62 bpm`. Times are from the start of the sit, `m:ss`, or `h:mm:ss` past an hour.
- On touch, a tap does the same and the line stays until the next tap.
- Clicking or tapping a ring chooses its stretch; a pale band (5% ink) marks the chosen ring on the seal.
- The first ring is chosen when the page opens.

**The stretch buttons**, under the cover: one per ring, labeled by minutes (`0–5 · 5–10 · 10–15 · 15–20 min`; `0–10 · 10–20 …` for longer rings), the chosen one marked, reachable by keyboard. Their sentence: "Each ring is five minutes of the sit; choose one to look closer." (the ring's length in place of five).

**Ink scroll.** "Your heart rate across the whole sit, with your breath beneath it; the red mark is where you settled." (the last clause only when there is a settling point).
- Full width, the chosen stretch shaded (5% ink, edges at 35%), minute labels from the page beneath.
- Pointing shows `6:41 · 62 bpm`. Clicking chooses the ring at that moment.
- Dragging chooses any stretch: at least 30 s (a shorter drag widens to 30 s about its middle), never past the sit's ends. On touch, a sideways drag chooses and a vertical swipe scrolls the page (`touch-action: pan-y`).

**Braid.** "Each dash is an inhale and the gap after it the exhale; the thread is your heart, and bold dashes are in step." With no breath in the stretch: "No breath was recorded here, so only your heart is drawn."
- 90 s per screen width, scrolling sideways across the chosen stretch, back to its start whenever the stretch changes. Time labels from the page beneath.
- Pointing at a dash shows the same breath line as the cover, under the braid.

**Poincaré cloud.** "Each dot is one heartbeat's interval against the next; the wider the cloud, the more your heart's rhythm changed from beat to beat."
- Square, about 280 px: on wide screens with its sentence beside it, on phones with the sentence above it. Axis labels in ms from the returned range.

**Missing data.** No breath data: no wash, the braid's thread alone. Lost contact: the strokes break. Low signal: fainter on the ink scroll, left out of the cloud. No settling point: no red mark. Rings of 10 or 20 minutes for long sits.

### Home (`#/`)

The wall as in 3b-1, with the practice seals in a row above the first month:

- One per practice, grouped by the exact practice name, ordered by number of sits (most first, then by name).
- Each a long exposure of up to its 100 most recent sits, about 120 px across (drawn at twice that), labeled `zazen · 66`; pointing shows `66 sits · usually 20 min` (the median length, rounded to minutes). The row wraps on narrow screens.
- Clicking or tapping opens the practice's page.
- No sits, no row.

Practice seals are drawn once per theme and kept for the session.

### A practice page (`#/practice/<name>`)

"← all sits" at the top, then:

1. **Its seal, large** (about 320 px), with the name and `66 sits since January 2026 · usually 20 minutes`. Sentence: "Your last 66 zazen sits, drawn faintly over one another." (the count used, at most 100).
2. **Its first 20 minutes.** "Your heart rate over the first 20 minutes of a usual zazen sit, beside your other practices."
   - This practice's median line and middle-half band in its ink; every other practice's median line faint, each labeled at its right end (labels nudged apart so they never overlap).
   - Pointing shows `at 5 min · usually 63 bpm · middle half 61–65`.
   - With fewer than 3 sits reaching a step, that step is left out; a practice with fewer than 3 sits says "A portrait appears after 3 sits."
3. **Over the weeks.** "How your zazen sits settled, breathed and varied, week by week." Three small charts: settling (minutes), breath rate (per minute), variability (RMSSD, ms).
   - A faint dot per sit and a gentle line through the weekly medians, in this practice's ink; the line breaks when two weeks in a row have no sits; dots only with fewer than two weeks.
   - Sits missing the measure as hollow marks along the chart's top, with a key naming the kinds present.
   - Pointing at a dot shows its date and value, and clicking opens that sit; pointing at the line shows `week of 3 Nov · median 5.5 min · 3 sits`.
   - The x axis spans this practice's first to last sit, labeled by month. No best marks, no goal lines, no colors for good or bad.
4. **Its sits.** The wall's tiles, filtered to this practice, grouped by month. Coming back keeps the scroll position, as the home wall does.

### Look

Pilgrim's paper, fonts and inks as in 3b-1; light and dark; responsive. Nothing animates, so `prefers-reduced-motion` needs nothing. Practice names are text everywhere (titles, labels, hover lines, routes), never markup.

## 7. Errors

| Situation | What the page does |
|---|---|
| An index from 3b-1 | Rebuilt once on the next refresh ("reading N sits…" when more than five). |
| A practice route with no sits behind it | "There are no sits of this practice here anymore." and "← all sits". |
| A picture fails to draw | Its place says why in the page's notice style; the rest of the page works. A practice seal that fails leaves its name as the link. |
| A very long sit (hours) | Works, more slowly; nothing is cut. |
| A drag shorter than 30 s | Widened to 30 s about its middle. |
| Pointing outside the rings | No line. |

## 8. Testing

- **Core (Rust).**
  - Reading: each breath's inhale, exhale and in-step flag from a known simulated sit; the last breath's exhale is `None`; a gap cuts a breath's exhale.
  - Rings: every mark's middle maps back to its ring and time.
  - Ink scroll, braid, cloud: deterministic; the ink for each theme; only the stretch's beats dark in the cloud; lost contact breaks the strokes; no breath data, no wash and the braid's thread alone; the scale's ends match the stretch.
  - Long exposure: deterministic pixels; agreement gathers ink (a pixel every seal covers is darker than one only one covers); no seals, a fully transparent surface; seals are turned to the circular mean of their start angles (11:50 pm and 12:10 am mean midnight).
  - History: weeks cut at each sit's local date across time zones; the line breaks after two empty weeks; missing measures listed by kind; portrait steps need 3 sits; percentiles on known sets; curves of 40 steps with `None` where there is no heart data or the sit has ended.
  - Inks: the named five unchanged; other names map to a fixed ink that never changes between runs.
- **CLI.** Entries carry curves; a 3b-1 index is rebuilt; `/api/sits` returns curves.
- **WASM.** A facade test per new export.
- **Web (Vitest).** Pointer to moment from rings (nearest ring, within its reach, clockwise from the start angle); stretch choice by ring, button and drag (30 s minimum, clamped to the sit); breath and heart line wording; practice routes with `/`, `%`, spaces and markup; practice grouping and ordering; chart shaping (line runs, dots, missing marks, hover lines); a dot opens its sit; practice names never become markup.
- **By eye.** `pulse open --simulated` in headless Chrome at desktop and phone widths, light and dark.

**Review focus.** Hours-long sits; a practice with one sit; sits without breath data; a phone's sideways drag against its scroll; practice names with `/`, `%` or markup.

## 9. Not in 3b-2

- Replay at 60× (Stage 5), and with it replaying a ring's stretch.
- Keeping the chosen stretch in the address.
- An all-practices weeks view; practices are compared on each practice page's portrait.
- Any of these visuals in the terminal.
- `BrowserStore`, export and import, sample sits (later stages).

## 10. Decisions made in conversation

- One stage and one spec rather than a sit-page/history split.
- A ring chooses the stretch the braid shows up close; the ink scroll marks it and the cloud lights its beats; dragging on the ink scroll chooses any stretch.
- Practice seals are long exposures: every sit drawn faintly over one another, turned to one start.
- The ink scroll's heart is a ridge (height is heart rate).
- The braid is the ring unrolled: inhale dashes on a line, the heart woven over and under them.
- History is a page per practice, entered from a row of practice seals above the wall.
- Approach A: the core draws the art; the page draws the charts and handles interaction.
