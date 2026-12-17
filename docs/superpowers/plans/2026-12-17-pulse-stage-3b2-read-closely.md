# pulse Stage 3b-2 (Read closely) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The sit page read closely (a dash reads its breath, a ring or a drag chooses the stretch the braid and the Poincaré cloud look at, the ink scroll shows the whole sit) and the practices: a row of practice seals, long exposures of each practice's sits, above the wall, each opening a practice page with its portrait, its weeks and its sits.

**Architecture:** The pure core gains a `Reading` of each sit (breaths with their exhales, beats, the heart and breath series) and ring spans; draws the ink scroll, the braid and the Poincaré cloud as SVG with their scales; rasterizes practice seals as long exposures; and counts curves, weeks and portraits. The index keeps each sit's first-20-minute curve. `pulse-wasm` hands all of it to the page, which handles every pointer, chooses stretches, and draws the weeks and portrait charts itself.

**Tech Stack:** Rust 1.99.1 (edition 2024); wasm-bindgen 0.2.130; Vite 8, TypeScript 7, Vitest 5, jsdom. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-17-pulse-stage-3b2-read-closely-design.md` (parent: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`; builds on `docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md`)

## Global Constraints

- Edition 2024, toolchain 1.99.1.
- pulse-core stays pure: no I/O, no clock, no environment, no randomness. Its dependencies stay `serde` and `serde_json`. It must still build for `wasm32-unknown-unknown`.
- No new dependencies anywhere: not in the core, the CLI, `pulse-wasm`, or `web/`.
- `pulse-wasm` keeps `wasm-bindgen = "=0.2.130"`, whose CLI lives in `target/tools`.
- Text from sit files (practice names, notes, file names) is never inserted as HTML or SVG markup. Only SVG drawn by the core goes through `innerHTML`; the page's own charts are built element by element with `textContent`.
- Approach A: the core draws the art (ink scroll, braid, cloud, practice seals); the page draws the weeks and portrait charts and handles every pointer.
- Every visual carries its one plain sentence, worded exactly as the spec gives it.
- No scores, grades, personal bests, streaks, best marks, goal lines, or colors for good and bad.
- Practices are grouped by their exact recorded name. A practice seal uses at most its 100 most recent sits.
- American English. No comments that restate code.
- Rust: `cargo fmt --all` before every commit; `cargo clippy --workspace --all-targets -- -D warnings` must pass (check its exit status, not a piped tail). Web: `npx vitest run` and `npx tsc --noEmit` in `web/` must pass.
- Web tests use `// #given`, `// #when`, `// #then`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never run `pulse` against the real `~/.local/share/pulse` or `~/.config/pulse`; try it with `XDG_DATA_HOME`, `XDG_CONFIG_HOME` and `HOME` pointed at a scratch folder.

## Review Focus

1. **An hours-long sit** (two hours) draws with ten-minute rings, an ink scroll whose stroke stays bounded, and a braid ten minutes wide. Test: Task 4 `an_hours_long_sit_draws_with_ten_minute_rings`.
2. **A sit without breath data** (a heart-only strap): no wash, the braid's thread alone with its own sentence, and the cover reads heart rate under the pointer. Tests: Task 3 `without_breath_data_there_is_no_wash`; Task 4 `without_breath_the_braid_is_the_thread_alone`; Task 10 "reads the heart under the pointer when the sit has no breath" and "says so when there was no breath in the stretch".
3. **A phone's sideways drag against its vertical scroll**: the ink scroll lets vertical swipes scroll (`touch-action: pan-y`), and a drag the browser takes for scrolling puts the band back on the chosen stretch. Test: Task 10 "puts the band back when the browser takes a drag for scrolling".
4. **A practice with a single sit**: "Your one zazen sit, drawn faintly.", the portrait waits for three sits, the weeks show dots only. Tests: Task 11 "paints its large seal once it is on the page"; Task 12 "waits for three sits before drawing a portrait" and "shows only dots before there are two weeks".
5. **Practice names with `/`, `%`, quotes or markup** survive the route and stay text on the row, the page and the portrait. Tests: Task 11 `routes.test.ts` "links to a practice by its name, however it is written"; `practices.test.ts` "links each practice to its page, with its name as text" and "keeps an odd name as text".

## File Structure

```
crates/pulse-core/src/
├── seal.rs        RingSpan, Seal::ring_spans; breath_spans and within shared with reading
├── reading.rs     Reading, Breath, Beat: what the sit page reads a sit from
├── draw.rs        fnv1a moves here (shared by seal and palette)
├── palette.rs     six more inks for practices without their own
├── closely.rs     Scale, Picture, Cloud; ink_scroll, braid, poincare
├── exposure.rs    mean_start_angle, long_exposure
└── history.rs     curve, weeks, portrait
crates/pulse-wasm/src/lib.rs   openSit gains rings and reading; seven new exports
src/index.rs, src/open.rs      index entries and /api/sits carry curves
web/src/
├── types.ts       RingSpan, Reading, Breath, Beat, Scale, Picture, Cloud, Weeks, Band
├── moment.ts      locate, breathNear, heartAt, timeText, breathLine, heartLine
├── stretch.ts     ringStretch, dragStretch, stretchLabels, timeAt, ringOf
├── closely.ts     readClosely: the cover's reading, stretch buttons, ink scroll, braid, cloud
├── practices.ts   practices, practiceRow, practicePage
├── charts.ts      portraitChart, weeksChart
├── routes.ts      #/practice/<name>
├── sit.ts, main.ts, wasm.ts, wall.ts, style.css
```

---

### Task 1: Read a sit closely: each breath with its exhale, and where each ring lies

**Files:**
- Create: `crates/pulse-core/src/reading.rs`
- Modify: `crates/pulse-core/src/seal.rs` (`RingSpan`, `Seal::ring_spans`; `breath_spans` split out of `breath_marks`; `within` becomes `pub(crate)`)
- Modify: `crates/pulse-core/src/lib.rs` (adds `reading`)
- Test: `crates/pulse-core/tests/reading.rs`

**Interfaces:**
- Produces: `seal::RingSpan { radius, reach, from, to }` (Serialize/Deserialize, plain field names); `Seal::ring_spans(&self) -> Vec<RingSpan>`; `reading::Reading { duration, ring_secs, heart, breath, beats, breaths, movements, low_signal, heart_gaps, motion_gaps, in_step, settling, wobble }` (camelCase JSON); `reading::Breath { start, inhale, exhale: Option<f64>, in_step }`; `reading::Beat { at, rr_ms, corrected }`; `Reading::from_analysis(&Session, &Analysis, &Seal) -> Reading`; `pub(crate) seal::breath_spans(&SealInput, duration) -> Vec<(f64, f64)>`; `pub(crate) seal::within(&[(f64, f64)], f64) -> bool`.

- [ ] **Step 1: Write the failing tests**

The test's `locate` is the page's lookup (Task 9) written in Rust, so the ring spans are checked against exactly how the page will use them.

**File:** `crates/pulse-core/tests/reading.rs`
```rust
use std::f64::consts::TAU;

use pulse_core::analysis::{Analysis, GapKind, Output, analyze};
use pulse_core::draw::point_at;
use pulse_core::reading::Reading;
use pulse_core::seal::{RingSpan, Seal, SealInput};
use pulse_core::session::Session;
use pulse_core::sim::simulated_session;

const START: &str = "2026-12-17T06:40:00+09:00";

fn sit() -> (Session, Analysis) {
    let session = simulated_session(7, 1200.0, START, START, "zazen");
    let analysis = analyze(&session);
    (session, analysis)
}

fn read(session: &Session, analysis: &Analysis) -> (Reading, Seal) {
    let seal = Seal::build(&SealInput::from_analysis(session, analysis));
    (Reading::from_analysis(session, analysis, &seal), seal)
}

/// The page's lookup: the nearest ring within its reach, and the time from the
/// angle, clockwise from the seal's start.
fn locate(spans: &[RingSpan], start_angle: f64, point: (f64, f64)) -> Option<(usize, f64)> {
    let (dx, dy) = (point.0 - 0.5, point.1 - 0.5);
    let distance = dx.hypot(dy);
    let (ring, span) = spans.iter().enumerate().min_by(|a, b| {
        (distance - a.1.radius)
            .abs()
            .total_cmp(&(distance - b.1.radius).abs())
    })?;
    if (distance - span.radius).abs() > span.reach {
        return None;
    }
    let turned = (dy.atan2(dx) - start_angle).rem_euclid(TAU);
    Some((ring, span.from + turned / TAU * (span.to - span.from)))
}

#[test]
fn each_breath_runs_its_inhale_then_its_exhale_until_the_next_one() {
    let (session, analysis) = sit();
    let (reading, _) = read(&session, &analysis);
    assert!(reading.breaths.len() > 100);
    for pair in reading.breaths.windows(2) {
        let (this, next) = (&pair[0], &pair[1]);
        assert!(this.inhale > 0.0);
        let exhale = this.exhale.expect("an exhale before the next breath");
        assert!((this.start + this.inhale + exhale - next.start).abs() < 1e-9);
    }
}

#[test]
fn the_last_breath_has_no_exhale_yet() {
    let (session, analysis) = sit();
    let (reading, _) = read(&session, &analysis);
    assert_eq!(reading.breaths.last().unwrap().exhale, None);
}

#[test]
fn a_gap_after_an_inhale_leaves_its_exhale_unknown() {
    let (session, mut analysis) = sit();
    let (before, _) = read(&session, &analysis);
    let breath = &before.breaths[10];
    let next = before.breaths[11].start;
    let exhale_from = breath.start + breath.inhale;
    analysis.outputs.push(Output::Gap {
        start: exhale_from + 0.2,
        end: next - 0.2,
        kind: GapKind::Motion,
    });
    let (after, _) = read(&session, &analysis);
    let same = after
        .breaths
        .iter()
        .find(|b| b.start == breath.start)
        .expect("the breath itself stays");
    assert_eq!(same.exhale, None);
}

#[test]
fn a_breath_is_in_step_when_its_middle_is() {
    let (session, analysis) = sit();
    let (reading, _) = read(&session, &analysis);
    let middle_in_step = |start: f64, inhale: f64| {
        let middle = start + inhale / 2.0;
        reading
            .in_step
            .iter()
            .any(|&(a, b)| middle >= a && middle <= b)
    };
    assert!(reading.breaths.iter().any(|b| b.in_step));
    for breath in &reading.breaths {
        assert_eq!(breath.in_step, middle_in_step(breath.start, breath.inhale));
    }
}

#[test]
fn heart_beats_and_breath_are_the_analysis_own() {
    let (session, analysis) = sit();
    let (reading, seal) = read(&session, &analysis);
    let count = |pick: fn(&Output) -> bool| analysis.outputs.iter().filter(|o| pick(o)).count();
    assert_eq!(
        reading.heart.len(),
        count(|o| matches!(o, Output::HeartRate { .. }))
    );
    assert_eq!(
        reading.beats.len(),
        count(|o| matches!(o, Output::Beat { .. }))
    );
    assert_eq!(
        reading.breath.len(),
        count(|o| matches!(o, Output::Breath { .. }))
    );
    assert_eq!(reading.duration, 1200.0);
    assert_eq!(reading.ring_secs, seal.ring_secs);
    assert_eq!(reading.settling, seal.settling);
    assert_eq!(reading.wobble, seal.wobble);
}

#[test]
fn ring_spans_say_where_each_ring_lies_and_which_minutes_it_holds() {
    let (session, analysis) = sit();
    let (_, seal) = read(&session, &analysis);
    let spans = seal.ring_spans();
    assert_eq!(spans.len(), 4);
    for (ring, span) in spans.iter().enumerate() {
        assert_eq!(span.radius, seal.radius(ring));
        assert_eq!(span.from, ring as f64 * 300.0);
        assert_eq!(span.to, (ring + 1) as f64 * 300.0);
        assert!((span.reach - (seal.radius(0) - seal.radius(1)) / 2.0).abs() < 1e-12);
    }
}

#[test]
fn every_mark_maps_back_to_its_ring_and_time() {
    let (session, analysis) = sit();
    let (_, seal) = read(&session, &analysis);
    let spans = seal.ring_spans();
    for mark in &seal.marks {
        let t = (mark.start + mark.end) / 2.0;
        let point = point_at(seal.radius(mark.ring), seal.angle(mark.ring, t));
        let (ring, at) = locate(&spans, seal.start_angle, point).expect("on a ring");
        assert_eq!(ring, mark.ring);
        assert!((at - t).abs() < 1e-6, "{at} vs {t}");
    }
}

#[test]
fn a_point_inside_the_rings_is_on_none() {
    let (session, analysis) = sit();
    let (_, seal) = read(&session, &analysis);
    let spans = seal.ring_spans();
    let near_center = point_at(0.05, 0.3);
    assert_eq!(locate(&spans, seal.start_angle, near_center), None);
}

#[test]
fn a_reading_survives_a_trip_through_json() {
    let (session, analysis) = sit();
    let (reading, _) = read(&session, &analysis);
    let json = serde_json::to_string(&reading).unwrap();
    assert!(json.contains("\"ringSecs\""));
    assert!(json.contains("\"rrMs\""));
    let back: Reading = serde_json::from_str(&json).unwrap();
    assert_eq!(back, reading);
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test reading`
Expected: FAIL to compile: `unresolved import pulse_core::reading`, `unresolved import pulse_core::seal::RingSpan`, `no method named ring_spans found for struct Seal`.

- [ ] **Step 3: Implement**

`breath_marks` keeps its behavior; the pairing of inhale and exhale events moves into `breath_spans` so the reading uses the very same breaths the seal draws.

**File:** `crates/pulse-core/src/seal.rs`
```rust
//! The sit's seal: rings of five minutes, one dash per breath, ring weight from
//! heart rate, a line at the settling point, and a dot per movement. Every mark
//! is a measurement. The same input always gives the same seal.

use std::f64::consts::{FRAC_PI_2, TAU};

use serde::{Deserialize, Serialize};

use crate::analysis::{Analysis, BreathKind, GapKind, Output, session_duration};
use crate::draw::{Drawing, Shape, Wobble, point_at};
use crate::session::Session;

pub const BOUNDARY_RADIUS: f64 = 0.445;
pub const GUIDE_ALPHA: f64 = 0.13;
const FIRST_RING: f64 = 0.392;
const INNERMOST_RING: f64 = 0.215;
const MAX_SPACING: f64 = 0.046;
const MAX_RINGS: f64 = 12.0;
const BASE_RING_SECS: f64 = 300.0;
const RING_SPILL_SECS: f64 = 1.0;
const START_GAP: f64 = 0.07;
const MIN_HEART_SPAN: f64 = 8.0;
const NO_HEART_WEIGHT: f64 = 0.08;
const WOBBLE: f64 = 0.004;
const SETTLING_REACH: f64 = 0.485;
const LEGEND_RADIUS: f64 = 0.494;

#[derive(Debug, Clone, PartialEq, Default)]
pub struct SealInput {
    pub id: String,
    pub started_at: String,
    pub practice: String,
    pub duration: f64,
    pub note: Option<String>,
    pub heart_rate: Vec<(f64, f64)>,
    pub breaths: Vec<(f64, BreathKind)>,
    pub in_step: Vec<(f64, f64)>,
    pub low_signal: Vec<(f64, f64)>,
    pub gaps: Vec<(f64, f64)>,
    pub heart_gaps: Vec<(f64, f64)>,
    pub movements: Vec<(f64, f64)>,
    pub settling: Option<f64>,
    pub open_at: Option<f64>,
    pub planned: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Stroke {
    Breath,
    InStep,
    Heart,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Mark {
    pub ring: usize,
    pub start: f64,
    pub end: f64,
    pub stroke: Stroke,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Span {
    pub ring: usize,
    pub start: f64,
    pub end: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Caption {
    pub minutes: u32,
    pub practice: String,
    pub started_at: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Seal {
    pub practice: String,
    pub caption: Caption,
    pub ring_secs: f64,
    pub start_angle: f64,
    pub weights: Vec<f64>,
    pub guides: Vec<Span>,
    pub marks: Vec<Mark>,
    pub settling: Option<f64>,
    pub movements: Vec<f64>,
    pub wobble: Wobble,
}

/// Where a ring lies on the seal and which seconds of the sit it holds; a point
/// within `reach` of `radius` is on this ring.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct RingSpan {
    pub radius: f64,
    pub reach: f64,
    pub from: f64,
    pub to: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Legend {
    pub radius: f64,
    pub start: f64,
    pub sweep: f64,
}

impl SealInput {
    pub fn new(id: &str, started_at: &str, practice: &str) -> SealInput {
        SealInput {
            id: id.to_string(),
            started_at: started_at.to_string(),
            practice: practice.to_string(),
            ..SealInput::default()
        }
    }

    pub fn from_analysis(session: &Session, analysis: &Analysis) -> SealInput {
        let mut input = SealInput::new(&session.id, &session.started_at, &session.practice);
        input.note = session.note.clone();
        for output in &analysis.outputs {
            input.push(output);
        }
        input.duration = session_duration(session);
        input.settling = analysis.measures.settling_secs.value();
        input
    }

    pub fn push(&mut self, output: &Output) {
        match *output {
            Output::HeartRate { at, bpm } => self.heart_rate.push((at, bpm)),
            Output::BreathEvent { at, kind } => self.breaths.push((at, kind)),
            Output::InStep { start, end } => self.in_step.push((start, end)),
            Output::LowSignal { start, end } => self.low_signal.push((start, end)),
            Output::Gap {
                start,
                end,
                kind: GapKind::Motion,
            } => self.gaps.push((start, end)),
            Output::Gap {
                start,
                end,
                kind: GapKind::Heart,
            } => self.heart_gaps.push((start, end)),
            Output::Movement { start, end } => self.movements.push((start, end)),
            Output::Beat { .. }
            | Output::Rmssd { .. }
            | Output::Breath { .. }
            | Output::Swing { .. } => {}
        }
    }
}

impl Seal {
    pub fn build(input: &SealInput) -> Seal {
        let duration = input.duration.max(0.0);
        let laid_out = duration.max(input.planned.unwrap_or(0.0));
        let ring_secs = ring_secs(laid_out);
        let rings = ring_count(laid_out, ring_secs);
        let breath_mode = !input.breaths.is_empty();
        let data = subtract(&[(0.0, duration)], &input.gaps);
        let guide_spans = if breath_mode {
            data.clone()
        } else {
            subtract(&subtract(&data, &input.low_signal), &input.heart_gaps)
        };
        let guides = split_by_ring(&guide_spans, ring_secs, rings);
        let marks = if breath_mode {
            breath_marks(input, duration, ring_secs, rings)
        } else if input.heart_rate.is_empty() {
            Vec::new()
        } else {
            split_by_ring(&guide_spans, ring_secs, rings)
                .into_iter()
                .map(|span| Mark {
                    ring: span.ring,
                    start: span.start,
                    end: span.end,
                    stroke: Stroke::Heart,
                })
                .collect()
        };
        Seal {
            practice: input.practice.clone(),
            caption: Caption {
                minutes: (duration / 60.0).round() as u32,
                practice: input.practice.clone(),
                started_at: input.started_at.clone(),
                note: input.note.clone(),
            },
            ring_secs,
            start_angle: start_angle(&input.started_at),
            weights: weights(input, ring_secs, rings),
            guides,
            marks,
            settling: input.settling.filter(|&t| t >= 0.0 && t <= duration),
            movements: input
                .movements
                .iter()
                .map(|&(start, _)| start)
                .filter(|&t| t >= 0.0 && t <= duration)
                .collect(),
            wobble: Wobble {
                seed: fnv1a(input.id.as_bytes()),
                amount: WOBBLE,
            },
        }
    }

    pub fn legend(&self) -> Legend {
        Legend {
            radius: LEGEND_RADIUS,
            start: self.start_angle + START_GAP,
            sweep: TAU - 2.0 * START_GAP,
        }
    }

    pub fn rings(&self) -> usize {
        self.weights.len()
    }

    pub fn ring_spans(&self) -> Vec<RingSpan> {
        let reach = self.spacing() / 2.0;
        (0..self.rings())
            .map(|ring| RingSpan {
                radius: self.radius(ring),
                reach,
                from: ring as f64 * self.ring_secs,
                to: (ring + 1) as f64 * self.ring_secs,
            })
            .collect()
    }

    pub fn ring_of(&self, t: f64) -> usize {
        ((t / self.ring_secs).floor().max(0.0) as usize).min(self.rings() - 1)
    }

    pub fn angle(&self, ring: usize, t: f64) -> f64 {
        self.start_angle + (t - ring as f64 * self.ring_secs) / self.ring_secs * TAU
    }

    pub fn radius(&self, ring: usize) -> f64 {
        FIRST_RING - ring as f64 * self.spacing()
    }

    fn spacing(&self) -> f64 {
        if self.rings() > 1 {
            MAX_SPACING.min((FIRST_RING - INNERMOST_RING) / (self.rings() - 1) as f64)
        } else {
            MAX_SPACING
        }
    }

    pub fn mark_width(&self, mark: &Mark) -> f64 {
        let widest = (3.8 / 300.0_f64).min(0.62 * self.spacing());
        let width = (0.24 + 0.76 * self.weights[mark.ring]) * widest;
        match mark.stroke {
            Stroke::InStep => width * 1.45,
            Stroke::Breath | Stroke::Heart => width,
        }
    }

    pub fn drawing(&self) -> Drawing {
        self.drawing_partial(1.0)
    }

    pub fn drawing_partial(&self, settling_drawn: f64) -> Drawing {
        let mut shapes = vec![Shape::Arc {
            radius: BOUNDARY_RADIUS,
            start: self.start_angle + START_GAP,
            end: self.start_angle + TAU - START_GAP,
            width: 1.5 / 300.0,
            alpha: 0.8,
        }];
        for guide in &self.guides {
            shapes.push(Shape::Arc {
                radius: self.radius(guide.ring),
                start: self.angle(guide.ring, guide.start),
                end: self.angle(guide.ring, guide.end),
                width: 0.5 / 300.0,
                alpha: GUIDE_ALPHA,
            });
        }
        for mark in &self.marks {
            shapes.push(Shape::Arc {
                radius: self.radius(mark.ring),
                start: self.angle(mark.ring, mark.start),
                end: self.angle(mark.ring, mark.end),
                width: self.mark_width(mark),
                alpha: if mark.stroke == Stroke::InStep {
                    1.0
                } else {
                    0.72
                },
            });
        }
        if let Some(t) = self.settling.filter(|_| settling_drawn > 0.0) {
            let ring = self.ring_of(t);
            let angle = self.angle(ring, t);
            let inner = self.radius(ring) - 0.025;
            let outer = inner + (SETTLING_REACH - inner) * settling_drawn.min(1.0);
            shapes.push(Shape::Line {
                from: point_at(inner, angle),
                to: point_at(outer, angle),
                width: 1.0 / 300.0,
                alpha: 0.8,
            });
        }
        for &t in &self.movements {
            let ring = self.ring_of(t);
            shapes.push(Shape::Dot {
                at: point_at(self.radius(ring) + 0.02, self.angle(ring, t)),
                radius: 0.008,
                alpha: 0.85,
            });
        }
        Drawing {
            shapes,
            wobble: Some(self.wobble),
        }
    }
}

pub fn ring_secs(duration: f64) -> f64 {
    let mut length = BASE_RING_SECS;
    while ring_count(duration, length) as f64 > MAX_RINGS {
        length *= 2.0;
    }
    length
}

fn ring_count(duration: f64, ring_secs: f64) -> usize {
    ((duration - RING_SPILL_SECS) / ring_secs).ceil().max(1.0) as usize
}

pub fn start_angle(started_at: &str) -> f64 {
    let number = |range: std::ops::Range<usize>| {
        started_at
            .get(range)
            .filter(|digits| digits.bytes().all(|b| b.is_ascii_digit()))
            .and_then(|digits| digits.parse::<u32>().ok())
    };
    let clock = (started_at.as_bytes().get(10) == Some(&b'T'))
        .then(|| number(11..13).zip(number(14..16)))
        .flatten()
        .filter(|&(hour, minute)| hour < 24 && minute < 60);
    let hours = clock.map_or(0.0, |(hour, minute)| {
        f64::from(hour % 12) + f64::from(minute) / 60.0
    });
    -FRAC_PI_2 + hours / 12.0 * TAU
}

fn weights(input: &SealInput, ring_secs: f64, rings: usize) -> Vec<f64> {
    let means: Vec<Option<f64>> = (0..rings)
        .map(|ring| {
            let (from, to) = (ring as f64 * ring_secs, (ring + 1) as f64 * ring_secs);
            let values: Vec<f64> = input
                .heart_rate
                .iter()
                .filter(|&&(t, _)| {
                    t >= from
                        && t < to
                        && !within(&input.low_signal, t)
                        && !within(&input.heart_gaps, t)
                })
                .map(|&(_, bpm)| bpm)
                .collect();
            (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
        })
        .collect();
    let known: Vec<f64> = means.iter().flatten().copied().collect();
    let lowest = known.iter().copied().fold(f64::INFINITY, f64::min);
    let highest = known.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let span = (highest - lowest).max(MIN_HEART_SPAN);
    means
        .iter()
        .map(|mean| mean.map_or(NO_HEART_WEIGHT, |bpm| (bpm - lowest) / span))
        .collect()
}

fn breath_marks(input: &SealInput, duration: f64, ring_secs: f64, rings: usize) -> Vec<Mark> {
    split_by_ring(&breath_spans(input, duration), ring_secs, rings)
        .into_iter()
        .map(|span| Mark {
            ring: span.ring,
            start: span.start,
            end: span.end,
            stroke: if within(&input.in_step, (span.start + span.end) / 2.0) {
                Stroke::InStep
            } else {
                Stroke::Breath
            },
        })
        .collect()
}

/// Each breath as the span from its inhale to its exhale, the seal's dashes
/// before they are split by ring. Breaths that touch a motion gap are left out.
pub(crate) fn breath_spans(input: &SealInput, duration: f64) -> Vec<(f64, f64)> {
    let mut events = input.breaths.clone();
    events.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut breaths = Vec::new();
    let mut pending: Option<f64> = None;
    for (at, kind) in events {
        match kind {
            BreathKind::Inhale => pending = Some(at),
            BreathKind::Exhale => {
                if let Some(start) = pending.take() {
                    breaths.push((start, at));
                }
            }
        }
    }
    if let (Some(start), Some(now)) = (pending, input.open_at) {
        breaths.push((start, now));
    }
    breaths
        .into_iter()
        .map(|(start, end)| (start.max(0.0), end.min(duration)))
        .filter(|&(start, end)| {
            end > start && !input.gaps.iter().any(|&(a, b)| a < end && b > start)
        })
        .collect()
}

fn split_by_ring(spans: &[(f64, f64)], ring_secs: f64, rings: usize) -> Vec<Span> {
    let mut out = Vec::new();
    for &(start, end) in spans {
        let first = (start / ring_secs).floor().max(0.0) as usize;
        for ring in first..rings {
            let (from, to) = (ring as f64 * ring_secs, (ring + 1) as f64 * ring_secs);
            if from >= end {
                break;
            }
            let (a, b) = (start.max(from), end.min(to));
            if b > a {
                out.push(Span {
                    ring,
                    start: a,
                    end: b,
                });
            }
        }
    }
    out
}

fn subtract(spans: &[(f64, f64)], holes: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let mut pieces = spans.to_vec();
    for &(hole_start, hole_end) in holes {
        pieces = pieces
            .into_iter()
            .flat_map(|(start, end)| {
                let mut kept = Vec::new();
                if hole_start > start {
                    kept.push((start, hole_start.min(end)));
                }
                if hole_end < end {
                    kept.push((hole_end.max(start), end));
                }
                if hole_end <= start || hole_start >= end {
                    kept = vec![(start, end)];
                }
                kept
            })
            .filter(|&(start, end)| end > start)
            .collect();
    }
    pieces
}

pub(crate) fn within(spans: &[(f64, f64)], t: f64) -> bool {
    spans.iter().any(|&(start, end)| t >= start && t <= end)
}

fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, &byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01B3)
    })
}
```

**File:** `crates/pulse-core/src/reading.rs`
```rust
//! What the sit page reads a sit from: its heart, breath and beats as the
//! analysis gave them, and each breath as the seal draws it, with its exhale.

use serde::{Deserialize, Serialize};

use crate::analysis::{Analysis, Output};
use crate::draw::Wobble;
use crate::seal::{Seal, SealInput, breath_spans, within};
use crate::session::Session;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Beat {
    pub at: f64,
    pub rr_ms: f64,
    pub corrected: bool,
}

/// One breath: its inhale from `start`, then its exhale until the next inhale,
/// unknown for the last breath or when a gap falls before the next one.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Breath {
    pub start: f64,
    pub inhale: f64,
    pub exhale: Option<f64>,
    pub in_step: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    pub duration: f64,
    pub ring_secs: f64,
    pub heart: Vec<(f64, f64)>,
    pub breath: Vec<(f64, f64)>,
    pub beats: Vec<Beat>,
    pub breaths: Vec<Breath>,
    pub movements: Vec<(f64, f64)>,
    pub low_signal: Vec<(f64, f64)>,
    pub heart_gaps: Vec<(f64, f64)>,
    pub motion_gaps: Vec<(f64, f64)>,
    pub in_step: Vec<(f64, f64)>,
    pub settling: Option<f64>,
    pub wobble: Wobble,
}

impl Reading {
    pub fn from_analysis(session: &Session, analysis: &Analysis, seal: &Seal) -> Reading {
        let input = SealInput::from_analysis(session, analysis);
        let spans = breath_spans(&input, input.duration);
        let breaths = spans
            .iter()
            .enumerate()
            .map(|(i, &(start, end))| Breath {
                start,
                inhale: end - start,
                exhale: spans.get(i + 1).and_then(|&(next, _)| {
                    let clear = !input.gaps.iter().any(|&(a, b)| a < next && b > end);
                    clear.then_some(next - end)
                }),
                in_step: within(&input.in_step, (start + end) / 2.0),
            })
            .collect();
        let mut beats = Vec::new();
        let mut breath = Vec::new();
        for output in &analysis.outputs {
            match *output {
                Output::Beat {
                    at,
                    rr_ms,
                    corrected,
                } => beats.push(Beat {
                    at,
                    rr_ms,
                    corrected,
                }),
                Output::Breath { at, value } => breath.push((at, value)),
                _ => {}
            }
        }
        Reading {
            duration: input.duration,
            ring_secs: seal.ring_secs,
            heart: input.heart_rate.clone(),
            breath,
            beats,
            breaths,
            movements: input.movements.clone(),
            low_signal: input.low_signal.clone(),
            heart_gaps: input.heart_gaps.clone(),
            motion_gaps: input.gaps.clone(),
            in_step: input.in_step.clone(),
            settling: seal.settling,
            wobble: seal.wobble,
        }
    }
}
```

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod analysis;
pub mod draw;
pub mod error;
pub mod frame;
pub mod hr;
pub mod journal;
pub mod palette;
pub mod pmd;
pub mod raster;
pub mod reading;
pub mod scene;
pub mod seal;
pub mod session;
pub mod sim;
pub mod sit;
pub mod svg;
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test -p pilgrim-pulse-core --test reading && cargo test -p pilgrim-pulse-core --test seal --test references`
Expected: `9 passed` for reading; seal and references all pass (the seal is unchanged).

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: 423 tests pass, clippy exits 0, wasm builds.

```bash
git add crates/pulse-core/src/seal.rs crates/pulse-core/src/reading.rs crates/pulse-core/src/lib.rs crates/pulse-core/tests/reading.rs
git commit -m "Read a sit closely: each breath with its exhale, and where each ring lies

The sit page needs each breath's inhale and exhale, the beats, and the
heart and breath series, without analyzing the sit again for every
picture. Ring spans let the page turn a pointer on the seal into a ring
and a moment without copying the seal's geometry.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2: Give every practice an ink of its own

**Files:**
- Modify: `crates/pulse-core/src/draw.rs` (`pub(crate) fn fnv1a`, moved from `seal.rs`)
- Modify: `crates/pulse-core/src/seal.rs` (uses `draw::fnv1a`)
- Modify: `crates/pulse-core/src/palette.rs` (`OTHER_INKS`)
- Test: `crates/pulse-core/tests/seal.rs`

**Interfaces:**
- Produces: `practice_ink(practice, theme)` keeps zazen, breath, metta, body-scan and open-awareness; any other name takes one of six inks by `fnv1a(name) % 6`: moss, plum, slate, rust, pine, ochre. `pub(crate) draw::fnv1a(&[u8]) -> u64`.

- [ ] **Step 1: Write the failing tests**

`practices_take_pilgrim_inks_on_pilgrim_paper` drops its olive assertion; two new tests pin the named five and the six new inks.

**File:** `crates/pulse-core/tests/seal.rs`
```rust
use std::f64::consts::{FRAC_PI_2, TAU};

use pulse_core::analysis::{BreathKind, analyze};
use pulse_core::draw::{Rgb, Shape};
use pulse_core::palette::{Theme, paper, practice_ink};
use pulse_core::seal::{BOUNDARY_RADIUS, Seal, SealInput, Stroke, ring_secs, start_angle};
use pulse_core::sim::simulated_session;

fn input(duration: f64) -> SealInput {
    let mut input = SealInput::new("sit-1", "2026-12-17T06:40:00+09:00", "zazen");
    input.duration = duration;
    input
}

fn breathe(input: &mut SealInput, pairs: &[(f64, f64)]) {
    for &(inhale, exhale) in pairs {
        input.breaths.push((inhale, BreathKind::Inhale));
        input.breaths.push((exhale, BreathKind::Exhale));
    }
}

fn heart(input: &mut SealInput, from: f64, to: f64, bpm: f64) {
    let mut t = from;
    while t < to {
        input.heart_rate.push((t, bpm));
        t += 1.0;
    }
}

fn degrees(angle: f64) -> f64 {
    (angle + FRAC_PI_2).rem_euclid(TAU).to_degrees()
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-9
}

#[test]
fn one_dash_per_breath() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(10.0, 13.0), (18.0, 21.5), (26.0, 29.0)]);
    let seal = Seal::build(&sit);
    let dashes: Vec<(f64, f64)> = seal.marks.iter().map(|m| (m.start, m.end)).collect();
    assert_eq!(dashes, vec![(10.0, 13.0), (18.0, 21.5), (26.0, 29.0)]);
    assert!(
        seal.marks
            .iter()
            .all(|m| m.stroke == Stroke::Breath && m.ring == 0)
    );
}

#[test]
fn a_breath_that_crosses_into_the_next_five_minutes_continues_on_the_next_ring() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(298.0, 302.0)]);
    let seal = Seal::build(&sit);
    let marks: Vec<(usize, f64, f64)> = seal
        .marks
        .iter()
        .map(|m| (m.ring, m.start, m.end))
        .collect();
    assert_eq!(marks, vec![(0, 298.0, 300.0), (1, 300.0, 302.0)]);
    assert!(close(seal.angle(0, 300.0), seal.start_angle + TAU));
    assert!(close(seal.angle(1, 300.0), seal.start_angle));
}

#[test]
fn an_unfinished_in_breath_is_dropped_unless_live() {
    let mut sit = input(120.0);
    breathe(&mut sit, &[(10.0, 13.0)]);
    sit.breaths.push((20.0, BreathKind::Inhale));
    assert_eq!(Seal::build(&sit).marks.len(), 1);
    sit.open_at = Some(22.5);
    let live = Seal::build(&sit);
    assert_eq!(live.marks.len(), 2);
    assert_eq!((live.marks[1].start, live.marks[1].end), (20.0, 22.5));
}

#[test]
fn a_breath_across_a_gap_is_dropped_and_the_gap_is_blank() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(100.0, 104.0), (118.0, 125.0), (140.0, 144.0)]);
    sit.gaps.push((120.0, 135.0));
    let seal = Seal::build(&sit);
    let starts: Vec<f64> = seal.marks.iter().map(|m| m.start).collect();
    assert_eq!(starts, vec![100.0, 140.0]);
    assert!(
        seal.guides
            .iter()
            .all(|g| g.end <= 120.0 || g.start >= 135.0),
        "guides cross the gap: {:?}",
        seal.guides
    );
}

#[test]
fn a_heart_gap_keeps_breath_dashes_and_guide_rings() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(100.0, 104.0)]);
    sit.heart_gaps.push((90.0, 110.0));
    let seal = Seal::build(&sit);
    assert_eq!(seal.marks.len(), 1);
    assert!(
        seal.guides
            .iter()
            .any(|g| g.start <= 100.0 && g.end >= 110.0)
    );
}

#[test]
fn a_heart_gap_breaks_heart_only_arcs() {
    let mut sit = input(300.0);
    heart(&mut sit, 0.0, 300.0, 60.0);
    sit.heart_gaps.push((100.0, 150.0));
    let seal = Seal::build(&sit);
    let spans: Vec<(f64, f64)> = seal.marks.iter().map(|m| (m.start, m.end)).collect();
    assert_eq!(spans, vec![(0.0, 100.0), (150.0, 300.0)]);
}

#[test]
fn breaths_recorded_while_contact_was_lost_stay_on_the_seal() {
    let mut session = simulated_session(
        7,
        1200.0,
        "2026-12-17T06:40:00+09:00",
        "2026-12-17T07:00:00+09:00",
        "zazen",
    );
    session
        .streams
        .heart_rate
        .retain(|s| s.at < 600.0 || s.at > 660.0);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analyze(&session)));
    assert!(
        seal.marks.iter().any(|m| m.start > 605.0 && m.end < 655.0),
        "no dashes while contact was lost"
    );
    assert!(
        seal.guides
            .iter()
            .any(|g| g.start <= 605.0 && g.end >= 655.0)
    );
}

#[test]
fn low_signal_keeps_breath_dashes_and_guide_rings() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(100.0, 104.0)]);
    sit.low_signal.push((90.0, 110.0));
    let seal = Seal::build(&sit);
    assert_eq!(seal.marks.len(), 1);
    assert!(
        seal.guides
            .iter()
            .any(|g| g.start <= 100.0 && g.end >= 110.0)
    );
}

#[test]
fn rings_are_five_minutes_up_to_an_hour() {
    for (duration, secs, rings) in [
        (0.0, 300.0, 1),
        (90.0, 300.0, 1),
        (1200.0, 300.0, 4),
        (1260.0, 300.0, 5),
        (3600.0, 300.0, 12),
        (3660.0, 600.0, 7),
        (7200.0, 600.0, 12),
        (7300.0, 1200.0, 7),
        (14_400.0, 1200.0, 12),
    ] {
        assert_eq!(ring_secs(duration), secs, "{duration} s");
        assert_eq!(Seal::build(&input(duration)).rings(), rings, "{duration} s");
    }
}

#[test]
fn a_bell_that_rings_a_tick_late_adds_no_ring() {
    for (duration, secs, rings) in [
        (300.04, 300.0, 1),
        (1200.04, 300.0, 4),
        (3600.04, 300.0, 12),
        (7200.04, 600.0, 12),
    ] {
        assert_eq!(ring_secs(duration), secs, "{duration} s");
        assert_eq!(Seal::build(&input(duration)).rings(), rings, "{duration} s");
    }
}

fn planned(minutes: f64, now: f64) -> Seal {
    let mut sit = input(now);
    sit.planned = Some(minutes * 60.0);
    breathe(&mut sit, &[(now - 20.0, now - 16.0)]);
    Seal::build(&sit)
}

#[test]
fn a_timed_sit_keeps_its_rings_still_as_it_grows() {
    let early = planned(40.0, 21.0 * 60.0);
    let late = planned(40.0, 36.0 * 60.0);
    assert_eq!(early.rings(), 8);
    assert_eq!(late.rings(), 8);
    for ring in 0..8 {
        assert!(close(early.radius(ring), late.radius(ring)), "ring {ring}");
    }
    assert!(early.guides.iter().all(|guide| guide.end <= 21.0 * 60.0));
}

#[test]
fn a_timed_sit_over_an_hour_has_ten_minute_rings_from_the_start() {
    let seal = planned(90.0, 10.0 * 60.0);
    assert_eq!(seal.ring_secs, 600.0);
    assert_eq!(seal.rings(), 9);
}

#[test]
fn rings_shrink_inward_and_stay_clear_of_the_caption() {
    let seal = Seal::build(&input(3600.0));
    assert!(seal.radius(0) < BOUNDARY_RADIUS);
    for ring in 1..seal.rings() {
        assert!(seal.radius(ring) < seal.radius(ring - 1));
    }
    assert!(seal.radius(seal.rings() - 1) >= 0.215 - 1e-9);
}

#[test]
fn rings_start_where_the_hour_hand_was() {
    assert!((degrees(start_angle("2026-12-17T06:40:00+09:00")) - 200.0).abs() < 1e-9);
    assert!((degrees(start_angle("2026-12-17T21:10:00-08:00")) - 275.0).abs() < 1e-9);
    assert!(degrees(start_angle("2026-12-17T12:00:00Z")).abs() < 1e-9);
    assert!((degrees(start_angle("2026-12-17T06:40:59.750+09:00")) - 200.0).abs() < 1e-9);
    assert!(close(start_angle("not a time"), -FRAC_PI_2));
    assert!(close(start_angle("2026-12-17T25:00:00Z"), -FRAC_PI_2));
}

#[test]
fn the_boundary_opens_where_the_sit_began() {
    let seal = Seal::build(&input(600.0));
    let Shape::Arc {
        radius, start, end, ..
    } = seal.drawing().shapes[0]
    else {
        panic!("the boundary comes first");
    };
    assert!(close(radius, BOUNDARY_RADIUS));
    assert!(close(start, seal.start_angle + 0.07));
    assert!(close(end, seal.start_angle + TAU - 0.07));
}

#[test]
fn rings_are_heavier_where_the_heart_was_faster() {
    let mut sit = input(900.0);
    heart(&mut sit, 0.0, 300.0, 70.0);
    heart(&mut sit, 300.0, 600.0, 60.0);
    heart(&mut sit, 600.0, 900.0, 62.0);
    let seal = Seal::build(&sit);
    assert!(close(seal.weights[0], 1.0));
    assert!(close(seal.weights[1], 0.0));
    assert!(close(seal.weights[2], 0.2));
}

#[test]
fn a_steady_heart_keeps_the_rings_even() {
    let mut sit = input(900.0);
    heart(&mut sit, 0.0, 300.0, 60.0);
    heart(&mut sit, 300.0, 600.0, 61.0);
    heart(&mut sit, 600.0, 900.0, 60.0);
    let seal = Seal::build(&sit);
    assert!(close(seal.weights[1], 1.0 / 8.0));
    assert!(close(seal.weights[0], 0.0) && close(seal.weights[2], 0.0));
}

#[test]
fn low_signal_heart_rate_is_left_out_of_the_ring_weight() {
    let mut sit = input(600.0);
    heart(&mut sit, 0.0, 280.0, 60.0);
    heart(&mut sit, 280.0, 300.0, 120.0);
    heart(&mut sit, 300.0, 600.0, 68.0);
    sit.low_signal.push((280.0, 300.0));
    let seal = Seal::build(&sit);
    assert!(close(seal.weights[0], 0.0));
    assert!(close(seal.weights[1], 1.0));
}

#[test]
fn breaths_in_step_are_drawn_bold() {
    let mut sit = input(600.0);
    heart(&mut sit, 0.0, 600.0, 60.0);
    breathe(&mut sit, &[(10.0, 13.0), (50.0, 53.0)]);
    sit.in_step.push((40.0, 80.0));
    let seal = Seal::build(&sit);
    assert_eq!(seal.marks[0].stroke, Stroke::Breath);
    assert_eq!(seal.marks[1].stroke, Stroke::InStep);
    assert!(seal.mark_width(&seal.marks[1]) > seal.mark_width(&seal.marks[0]));
    let shapes = seal.drawing().shapes;
    let dash_alphas: Vec<f64> = shapes[shapes.len() - 2..]
        .iter()
        .map(|s| match *s {
            Shape::Arc { alpha, .. } => alpha,
            _ => panic!("dashes are arcs"),
        })
        .collect();
    assert_eq!(dash_alphas, vec![0.72, 1.0]);
}

#[test]
fn the_settling_line_crosses_out_from_its_ring() {
    let mut sit = input(1200.0);
    sit.settling = Some(352.0);
    let seal = Seal::build(&sit);
    let lines: Vec<Shape> = seal
        .drawing()
        .shapes
        .into_iter()
        .filter(|s| matches!(s, Shape::Line { .. }))
        .collect();
    assert_eq!(lines.len(), 1);
    let Shape::Line { from, to, .. } = lines[0] else {
        unreachable!()
    };
    let radius = |(x, y): (f64, f64)| ((x - 0.5).powi(2) + (y - 0.5).powi(2)).sqrt();
    assert!(close(radius(from), seal.radius(1) - 0.025));
    assert!(close(radius(to), 0.485));
    let half = seal.drawing_partial(0.5);
    let Some(Shape::Line { to: half_to, .. }) = half
        .shapes
        .iter()
        .copied()
        .find(|s| matches!(s, Shape::Line { .. }))
    else {
        panic!("half-drawn settling line")
    };
    assert!(radius(half_to) < radius(to) && radius(half_to) > radius(from));
    assert!(
        !seal
            .drawing_partial(0.0)
            .shapes
            .iter()
            .any(|s| matches!(s, Shape::Line { .. }))
    );
}

#[test]
fn each_movement_is_a_dot_beside_its_ring() {
    let mut sit = input(1200.0);
    sit.movements.push((420.0, 421.5));
    sit.movements.push((900.0, 901.0));
    let seal = Seal::build(&sit);
    assert_eq!(seal.movements, vec![420.0, 900.0]);
    let dots = seal
        .drawing()
        .shapes
        .iter()
        .filter(|s| matches!(s, Shape::Dot { .. }))
        .count();
    assert_eq!(dots, 2);
}

#[test]
fn a_sit_without_breath_data_gets_solid_heart_arcs() {
    let mut sit = input(600.0);
    heart(&mut sit, 0.0, 600.0, 60.0);
    sit.low_signal.push((100.0, 150.0));
    let seal = Seal::build(&sit);
    assert!(seal.marks.iter().all(|m| m.stroke == Stroke::Heart));
    let spans: Vec<(usize, f64, f64)> = seal
        .marks
        .iter()
        .map(|m| (m.ring, m.start, m.end))
        .collect();
    assert_eq!(
        spans,
        vec![(0, 0.0, 100.0), (0, 150.0, 300.0), (1, 300.0, 600.0)]
    );
    assert!(
        seal.guides
            .iter()
            .all(|g| g.end <= 100.0 || g.start >= 150.0)
    );
}

#[test]
fn a_sit_without_heart_data_shows_only_its_rings() {
    let seal = Seal::build(&input(600.0));
    assert!(seal.marks.is_empty());
    assert!(seal.settling.is_none());
    assert_eq!(seal.weights, vec![0.08, 0.08]);
    assert_eq!(seal.guides.len(), 2);
}

#[test]
fn the_caption_travels_with_the_seal() {
    let mut sit = input(1170.0);
    sit.note = Some("rain on the roof".into());
    let seal = Seal::build(&sit);
    assert_eq!(seal.caption.minutes, 20);
    assert_eq!(seal.caption.practice, "zazen");
    assert_eq!(seal.caption.started_at, "2026-12-17T06:40:00+09:00");
    assert_eq!(seal.caption.note.as_deref(), Some("rain on the roof"));
}

#[test]
fn a_simulated_sit_has_a_dash_for_every_detected_breath() {
    let session = simulated_session(
        7,
        1200.0,
        "2026-12-17T06:40:00+09:00",
        "2026-12-17T07:00:00+09:00",
        "zazen",
    );
    let analysis = analyze(&session);
    let input = SealInput::from_analysis(&session, &analysis);
    let seal = Seal::build(&input);
    let mut inhale = None;
    let mut expected = Vec::new();
    for &(at, kind) in &input.breaths {
        match kind {
            BreathKind::Inhale => inhale = Some(at),
            BreathKind::Exhale => {
                if let Some(start) = inhale.take() {
                    expected.push(start);
                }
            }
        }
    }
    assert!(expected.len() > 100);
    for start in expected {
        assert!(
            seal.marks.iter().any(|m| m.start == start),
            "no dash at {start}"
        );
    }
    assert_eq!(seal.rings(), 4);
    assert!(
        seal.weights[0] > seal.weights[3],
        "the first five minutes run faster"
    );
    assert!(seal.settling.is_some());
    assert_eq!(seal.movements.len(), 1);
}

#[test]
fn the_same_sit_always_gives_the_same_seal() {
    let session = simulated_session(
        3,
        600.0,
        "2026-12-17T06:40:00+09:00",
        "2026-12-17T06:50:00+09:00",
        "metta",
    );
    let analysis = analyze(&session);
    let a = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let b = Seal::build(&SealInput::from_analysis(&session, &analysis));
    assert_eq!(a, b);
    let mut other = session.clone();
    other.id = "another".into();
    let c = Seal::build(&SealInput::from_analysis(&other, &analysis));
    assert_ne!(a.wobble.seed, c.wobble.seed);
}

#[test]
fn practices_take_pilgrim_inks_on_pilgrim_paper() {
    assert_eq!(practice_ink("zazen", Theme::Dark), Rgb::hex(0xC8A87A));
    assert_eq!(practice_ink("breath", Theme::Light), Rgb::hex(0x3E7F78));
    assert_eq!(paper(Theme::Dark), Rgb::hex(0x12161D));
    assert_eq!(paper(Theme::Light), Rgb::hex(0xF3F1EB));
}

#[test]
fn the_named_practices_keep_their_own_inks() {
    for (name, light) in [
        ("zazen", 0x7A5C36),
        ("breath", 0x3E7F78),
        ("metta", 0x9A6420),
        ("body-scan", 0x1B3A4B),
        ("open-awareness", 0x56656E),
    ] {
        assert_eq!(practice_ink(name, Theme::Light), Rgb::hex(light));
    }
}

#[test]
fn other_practices_take_one_of_six_more_inks_by_name() {
    assert_eq!(
        practice_ink("my own thing", Theme::Light),
        Rgb::hex(0x8A4A2E)
    );
    assert_eq!(
        practice_ink("my own thing", Theme::Dark),
        Rgb::hex(0xE0A585)
    );
    assert_eq!(practice_ink("walking", Theme::Light), Rgb::hex(0x2F5A45));
    assert_eq!(practice_ink("yoga nidra", Theme::Light), Rgb::hex(0x6B3F5E));
    assert_eq!(practice_ink("tonglen", Theme::Dark), Rgb::hex(0xB7C48A));
}

fn simulated_seal() -> Seal {
    let start = "2026-12-17T06:40:00+09:00";
    let mut session = simulated_session(7, 1200.0, start, start, "zazen");
    session.note = Some("rain on the roof".to_string());
    Seal::build(&SealInput::from_analysis(&session, &analyze(&session)))
}

#[test]
fn the_legend_runs_from_just_after_the_gap_outside_the_settling_line() {
    let seal = simulated_seal();
    let legend = seal.legend();
    assert!(close(legend.start, seal.start_angle + 0.07));
    assert!(close(legend.sweep, TAU - 0.14));
    assert!(close(legend.radius, 0.494));
    let reach = seal
        .drawing()
        .shapes
        .iter()
        .filter_map(|s| match *s {
            Shape::Line { from, to, .. } => Some(
                (from.0 - 0.5)
                    .hypot(from.1 - 0.5)
                    .max((to.0 - 0.5).hypot(to.1 - 0.5)),
            ),
            _ => None,
        })
        .fold(0.0, f64::max);
    assert!(reach > 0.0, "the simulated sit has a settling line");
    assert!(legend.radius > reach);
}

#[test]
fn seals_round_trip_through_json() {
    let mut seal = simulated_seal();
    seal.wobble.seed = u64::MAX - 7;
    let json = serde_json::to_string(&seal).unwrap();
    assert!(
        json.contains(r#""seed":"18446744073709551608""#),
        "{}",
        &json[..200]
    );
    assert!(json.contains(r#""ringSecs":"#) && json.contains(r#""startAngle":"#));
    assert!(json.contains(r#""stroke":"inStep""#) || json.contains(r#""stroke":"breath""#));
    let back: Seal = serde_json::from_str(&json).unwrap();
    assert_eq!(back, seal);
}

#[test]
fn the_legend_is_json_too() {
    let json = serde_json::to_value(simulated_seal().legend()).unwrap();
    assert!(json["radius"].is_f64() && json["start"].is_f64() && json["sweep"].is_f64());
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test seal`
Expected: FAIL: `other_practices_take_one_of_six_more_inks_by_name` with `left: Rgb(110, 100, 64)` and `right: Rgb(138, 74, 46)`.

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/draw.rs`
```rust
//! Shape models: what a seal or a scene frame looks like, apart from how it is
//! shown. Coordinates are in a unit square with its center at (0.5, 0.5).
//! Angles are radians measured clockwise from the right, so the top is −π/2.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rgb(pub u8, pub u8, pub u8);

const NOISE_FREQUENCY: f64 = 12.0;

impl Rgb {
    pub const fn hex(value: u32) -> Rgb {
        Rgb((value >> 16) as u8, (value >> 8) as u8, value as u8)
    }

    pub fn css(&self) -> String {
        format!("#{:02x}{:02x}{:02x}", self.0, self.1, self.2)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Wobble {
    #[serde(with = "decimal")]
    pub seed: u64,
    pub amount: f64,
}

impl Wobble {
    /// The rasterizer gives the pixel at `point` the ink found at
    /// `point + displacement(point)`.
    pub fn displacement(&self, point: (f64, f64)) -> (f64, f64) {
        let x = point.0 * NOISE_FREQUENCY;
        let y = point.1 * NOISE_FREQUENCY;
        (
            self.amount * value_noise(self.seed, x, y),
            self.amount * value_noise(self.seed ^ 0x9E37_79B9_7F4A_7C15, x, y),
        )
    }

    /// Where a shape point appears once wobbled: the `u` with
    /// `u + displacement(u) = point`, found in two fixed-point steps.
    pub fn shown_at(&self, point: (f64, f64)) -> (f64, f64) {
        let d = self.displacement(point);
        let d = self.displacement((point.0 - d.0, point.1 - d.1));
        (point.0 - d.0, point.1 - d.1)
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Shape {
    Arc {
        radius: f64,
        start: f64,
        end: f64,
        width: f64,
        alpha: f64,
    },
    Line {
        from: (f64, f64),
        to: (f64, f64),
        width: f64,
        alpha: f64,
    },
    Dot {
        at: (f64, f64),
        radius: f64,
        alpha: f64,
    },
    Band {
        inner: f64,
        outer: f64,
        alpha: f64,
    },
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Drawing {
    pub shapes: Vec<Shape>,
    pub wobble: Option<Wobble>,
}

pub const CENTER: (f64, f64) = (0.5, 0.5);

pub fn point_at(radius: f64, angle: f64) -> (f64, f64) {
    (
        CENTER.0 + radius * angle.cos(),
        CENTER.1 + radius * angle.sin(),
    )
}

impl Drawing {
    pub fn scaled(&self, factor: f64) -> Drawing {
        let point = |(x, y): (f64, f64)| {
            (
                CENTER.0 + (x - CENTER.0) * factor,
                CENTER.1 + (y - CENTER.1) * factor,
            )
        };
        let shapes = self
            .shapes
            .iter()
            .map(|shape| match *shape {
                Shape::Arc {
                    radius,
                    start,
                    end,
                    width,
                    alpha,
                } => Shape::Arc {
                    radius: radius * factor,
                    start,
                    end,
                    width: width * factor,
                    alpha,
                },
                Shape::Line {
                    from,
                    to,
                    width,
                    alpha,
                } => Shape::Line {
                    from: point(from),
                    to: point(to),
                    width: width * factor,
                    alpha,
                },
                Shape::Dot { at, radius, alpha } => Shape::Dot {
                    at: point(at),
                    radius: radius * factor,
                    alpha,
                },
                Shape::Band {
                    inner,
                    outer,
                    alpha,
                } => Shape::Band {
                    inner: inner * factor,
                    outer: outer * factor,
                    alpha,
                },
            })
            .collect();
        Drawing {
            shapes,
            wobble: self.wobble.map(|w| Wobble {
                seed: w.seed,
                amount: w.amount * factor,
            }),
        }
    }

    pub fn faded(&self, factor: f64) -> Drawing {
        Drawing {
            shapes: self
                .shapes
                .iter()
                .map(|shape| shape.faded(factor))
                .collect(),
            wobble: self.wobble,
        }
    }
}

impl Shape {
    pub fn faded(self, factor: f64) -> Shape {
        let fade = |alpha: f64| alpha * factor.clamp(0.0, 1.0);
        match self {
            Shape::Arc {
                radius,
                start,
                end,
                width,
                alpha,
            } => Shape::Arc {
                radius,
                start,
                end,
                width,
                alpha: fade(alpha),
            },
            Shape::Line {
                from,
                to,
                width,
                alpha,
            } => Shape::Line {
                from,
                to,
                width,
                alpha: fade(alpha),
            },
            Shape::Dot { at, radius, alpha } => Shape::Dot {
                at,
                radius,
                alpha: fade(alpha),
            },
            Shape::Band {
                inner,
                outer,
                alpha,
            } => Shape::Band {
                inner,
                outer,
                alpha: fade(alpha),
            },
        }
    }
}

pub(crate) fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, &byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01B3)
    })
}

pub(crate) fn smoothstep(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

fn value_noise(seed: u64, x: f64, y: f64) -> f64 {
    let (xi, yi) = (x.floor(), y.floor());
    let (fx, fy) = (smoothstep(x - xi), smoothstep(y - yi));
    let corner = |dx: f64, dy: f64| lattice(seed, (xi + dx) as i64, (yi + dy) as i64);
    let top = corner(0.0, 0.0) + (corner(1.0, 0.0) - corner(0.0, 0.0)) * fx;
    let bottom = corner(0.0, 1.0) + (corner(1.0, 1.0) - corner(0.0, 1.0)) * fx;
    top + (bottom - top) * fy
}

fn lattice(seed: u64, x: i64, y: i64) -> f64 {
    let mut h = seed
        ^ (x as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ (y as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F);
    h ^= h >> 33;
    h = h.wrapping_mul(0xFF51_AFD7_ED55_8CCD);
    h ^= h >> 33;
    h = h.wrapping_mul(0xC4CE_B9FE_1A85_EC53);
    h ^= h >> 33;
    (h >> 11) as f64 / (1u64 << 53) as f64 * 2.0 - 1.0
}

mod decimal {
    use serde::de::Error;
    use serde::{Deserialize, Deserializer, Serializer};

    pub fn serialize<S: Serializer>(value: &u64, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(value)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u64, D::Error> {
        String::deserialize(deserializer)?
            .parse()
            .map_err(D::Error::custom)
    }
}
```

**File:** `crates/pulse-core/src/seal.rs`
```rust
//! The sit's seal: rings of five minutes, one dash per breath, ring weight from
//! heart rate, a line at the settling point, and a dot per movement. Every mark
//! is a measurement. The same input always gives the same seal.

use std::f64::consts::{FRAC_PI_2, TAU};

use serde::{Deserialize, Serialize};

use crate::analysis::{Analysis, BreathKind, GapKind, Output, session_duration};
use crate::draw::{Drawing, Shape, Wobble, fnv1a, point_at};
use crate::session::Session;

pub const BOUNDARY_RADIUS: f64 = 0.445;
pub const GUIDE_ALPHA: f64 = 0.13;
const FIRST_RING: f64 = 0.392;
const INNERMOST_RING: f64 = 0.215;
const MAX_SPACING: f64 = 0.046;
const MAX_RINGS: f64 = 12.0;
const BASE_RING_SECS: f64 = 300.0;
const RING_SPILL_SECS: f64 = 1.0;
const START_GAP: f64 = 0.07;
const MIN_HEART_SPAN: f64 = 8.0;
const NO_HEART_WEIGHT: f64 = 0.08;
const WOBBLE: f64 = 0.004;
const SETTLING_REACH: f64 = 0.485;
const LEGEND_RADIUS: f64 = 0.494;

#[derive(Debug, Clone, PartialEq, Default)]
pub struct SealInput {
    pub id: String,
    pub started_at: String,
    pub practice: String,
    pub duration: f64,
    pub note: Option<String>,
    pub heart_rate: Vec<(f64, f64)>,
    pub breaths: Vec<(f64, BreathKind)>,
    pub in_step: Vec<(f64, f64)>,
    pub low_signal: Vec<(f64, f64)>,
    pub gaps: Vec<(f64, f64)>,
    pub heart_gaps: Vec<(f64, f64)>,
    pub movements: Vec<(f64, f64)>,
    pub settling: Option<f64>,
    pub open_at: Option<f64>,
    pub planned: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Stroke {
    Breath,
    InStep,
    Heart,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Mark {
    pub ring: usize,
    pub start: f64,
    pub end: f64,
    pub stroke: Stroke,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Span {
    pub ring: usize,
    pub start: f64,
    pub end: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Caption {
    pub minutes: u32,
    pub practice: String,
    pub started_at: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Seal {
    pub practice: String,
    pub caption: Caption,
    pub ring_secs: f64,
    pub start_angle: f64,
    pub weights: Vec<f64>,
    pub guides: Vec<Span>,
    pub marks: Vec<Mark>,
    pub settling: Option<f64>,
    pub movements: Vec<f64>,
    pub wobble: Wobble,
}

/// Where a ring lies on the seal and which seconds of the sit it holds; a point
/// within `reach` of `radius` is on this ring.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct RingSpan {
    pub radius: f64,
    pub reach: f64,
    pub from: f64,
    pub to: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Legend {
    pub radius: f64,
    pub start: f64,
    pub sweep: f64,
}

impl SealInput {
    pub fn new(id: &str, started_at: &str, practice: &str) -> SealInput {
        SealInput {
            id: id.to_string(),
            started_at: started_at.to_string(),
            practice: practice.to_string(),
            ..SealInput::default()
        }
    }

    pub fn from_analysis(session: &Session, analysis: &Analysis) -> SealInput {
        let mut input = SealInput::new(&session.id, &session.started_at, &session.practice);
        input.note = session.note.clone();
        for output in &analysis.outputs {
            input.push(output);
        }
        input.duration = session_duration(session);
        input.settling = analysis.measures.settling_secs.value();
        input
    }

    pub fn push(&mut self, output: &Output) {
        match *output {
            Output::HeartRate { at, bpm } => self.heart_rate.push((at, bpm)),
            Output::BreathEvent { at, kind } => self.breaths.push((at, kind)),
            Output::InStep { start, end } => self.in_step.push((start, end)),
            Output::LowSignal { start, end } => self.low_signal.push((start, end)),
            Output::Gap {
                start,
                end,
                kind: GapKind::Motion,
            } => self.gaps.push((start, end)),
            Output::Gap {
                start,
                end,
                kind: GapKind::Heart,
            } => self.heart_gaps.push((start, end)),
            Output::Movement { start, end } => self.movements.push((start, end)),
            Output::Beat { .. }
            | Output::Rmssd { .. }
            | Output::Breath { .. }
            | Output::Swing { .. } => {}
        }
    }
}

impl Seal {
    pub fn build(input: &SealInput) -> Seal {
        let duration = input.duration.max(0.0);
        let laid_out = duration.max(input.planned.unwrap_or(0.0));
        let ring_secs = ring_secs(laid_out);
        let rings = ring_count(laid_out, ring_secs);
        let breath_mode = !input.breaths.is_empty();
        let data = subtract(&[(0.0, duration)], &input.gaps);
        let guide_spans = if breath_mode {
            data.clone()
        } else {
            subtract(&subtract(&data, &input.low_signal), &input.heart_gaps)
        };
        let guides = split_by_ring(&guide_spans, ring_secs, rings);
        let marks = if breath_mode {
            breath_marks(input, duration, ring_secs, rings)
        } else if input.heart_rate.is_empty() {
            Vec::new()
        } else {
            split_by_ring(&guide_spans, ring_secs, rings)
                .into_iter()
                .map(|span| Mark {
                    ring: span.ring,
                    start: span.start,
                    end: span.end,
                    stroke: Stroke::Heart,
                })
                .collect()
        };
        Seal {
            practice: input.practice.clone(),
            caption: Caption {
                minutes: (duration / 60.0).round() as u32,
                practice: input.practice.clone(),
                started_at: input.started_at.clone(),
                note: input.note.clone(),
            },
            ring_secs,
            start_angle: start_angle(&input.started_at),
            weights: weights(input, ring_secs, rings),
            guides,
            marks,
            settling: input.settling.filter(|&t| t >= 0.0 && t <= duration),
            movements: input
                .movements
                .iter()
                .map(|&(start, _)| start)
                .filter(|&t| t >= 0.0 && t <= duration)
                .collect(),
            wobble: Wobble {
                seed: fnv1a(input.id.as_bytes()),
                amount: WOBBLE,
            },
        }
    }

    pub fn legend(&self) -> Legend {
        Legend {
            radius: LEGEND_RADIUS,
            start: self.start_angle + START_GAP,
            sweep: TAU - 2.0 * START_GAP,
        }
    }

    pub fn rings(&self) -> usize {
        self.weights.len()
    }

    pub fn ring_spans(&self) -> Vec<RingSpan> {
        let reach = self.spacing() / 2.0;
        (0..self.rings())
            .map(|ring| RingSpan {
                radius: self.radius(ring),
                reach,
                from: ring as f64 * self.ring_secs,
                to: (ring + 1) as f64 * self.ring_secs,
            })
            .collect()
    }

    pub fn ring_of(&self, t: f64) -> usize {
        ((t / self.ring_secs).floor().max(0.0) as usize).min(self.rings() - 1)
    }

    pub fn angle(&self, ring: usize, t: f64) -> f64 {
        self.start_angle + (t - ring as f64 * self.ring_secs) / self.ring_secs * TAU
    }

    pub fn radius(&self, ring: usize) -> f64 {
        FIRST_RING - ring as f64 * self.spacing()
    }

    fn spacing(&self) -> f64 {
        if self.rings() > 1 {
            MAX_SPACING.min((FIRST_RING - INNERMOST_RING) / (self.rings() - 1) as f64)
        } else {
            MAX_SPACING
        }
    }

    pub fn mark_width(&self, mark: &Mark) -> f64 {
        let widest = (3.8 / 300.0_f64).min(0.62 * self.spacing());
        let width = (0.24 + 0.76 * self.weights[mark.ring]) * widest;
        match mark.stroke {
            Stroke::InStep => width * 1.45,
            Stroke::Breath | Stroke::Heart => width,
        }
    }

    pub fn drawing(&self) -> Drawing {
        self.drawing_partial(1.0)
    }

    pub fn drawing_partial(&self, settling_drawn: f64) -> Drawing {
        let mut shapes = vec![Shape::Arc {
            radius: BOUNDARY_RADIUS,
            start: self.start_angle + START_GAP,
            end: self.start_angle + TAU - START_GAP,
            width: 1.5 / 300.0,
            alpha: 0.8,
        }];
        for guide in &self.guides {
            shapes.push(Shape::Arc {
                radius: self.radius(guide.ring),
                start: self.angle(guide.ring, guide.start),
                end: self.angle(guide.ring, guide.end),
                width: 0.5 / 300.0,
                alpha: GUIDE_ALPHA,
            });
        }
        for mark in &self.marks {
            shapes.push(Shape::Arc {
                radius: self.radius(mark.ring),
                start: self.angle(mark.ring, mark.start),
                end: self.angle(mark.ring, mark.end),
                width: self.mark_width(mark),
                alpha: if mark.stroke == Stroke::InStep {
                    1.0
                } else {
                    0.72
                },
            });
        }
        if let Some(t) = self.settling.filter(|_| settling_drawn > 0.0) {
            let ring = self.ring_of(t);
            let angle = self.angle(ring, t);
            let inner = self.radius(ring) - 0.025;
            let outer = inner + (SETTLING_REACH - inner) * settling_drawn.min(1.0);
            shapes.push(Shape::Line {
                from: point_at(inner, angle),
                to: point_at(outer, angle),
                width: 1.0 / 300.0,
                alpha: 0.8,
            });
        }
        for &t in &self.movements {
            let ring = self.ring_of(t);
            shapes.push(Shape::Dot {
                at: point_at(self.radius(ring) + 0.02, self.angle(ring, t)),
                radius: 0.008,
                alpha: 0.85,
            });
        }
        Drawing {
            shapes,
            wobble: Some(self.wobble),
        }
    }
}

pub fn ring_secs(duration: f64) -> f64 {
    let mut length = BASE_RING_SECS;
    while ring_count(duration, length) as f64 > MAX_RINGS {
        length *= 2.0;
    }
    length
}

fn ring_count(duration: f64, ring_secs: f64) -> usize {
    ((duration - RING_SPILL_SECS) / ring_secs).ceil().max(1.0) as usize
}

pub fn start_angle(started_at: &str) -> f64 {
    let number = |range: std::ops::Range<usize>| {
        started_at
            .get(range)
            .filter(|digits| digits.bytes().all(|b| b.is_ascii_digit()))
            .and_then(|digits| digits.parse::<u32>().ok())
    };
    let clock = (started_at.as_bytes().get(10) == Some(&b'T'))
        .then(|| number(11..13).zip(number(14..16)))
        .flatten()
        .filter(|&(hour, minute)| hour < 24 && minute < 60);
    let hours = clock.map_or(0.0, |(hour, minute)| {
        f64::from(hour % 12) + f64::from(minute) / 60.0
    });
    -FRAC_PI_2 + hours / 12.0 * TAU
}

fn weights(input: &SealInput, ring_secs: f64, rings: usize) -> Vec<f64> {
    let means: Vec<Option<f64>> = (0..rings)
        .map(|ring| {
            let (from, to) = (ring as f64 * ring_secs, (ring + 1) as f64 * ring_secs);
            let values: Vec<f64> = input
                .heart_rate
                .iter()
                .filter(|&&(t, _)| {
                    t >= from
                        && t < to
                        && !within(&input.low_signal, t)
                        && !within(&input.heart_gaps, t)
                })
                .map(|&(_, bpm)| bpm)
                .collect();
            (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
        })
        .collect();
    let known: Vec<f64> = means.iter().flatten().copied().collect();
    let lowest = known.iter().copied().fold(f64::INFINITY, f64::min);
    let highest = known.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let span = (highest - lowest).max(MIN_HEART_SPAN);
    means
        .iter()
        .map(|mean| mean.map_or(NO_HEART_WEIGHT, |bpm| (bpm - lowest) / span))
        .collect()
}

fn breath_marks(input: &SealInput, duration: f64, ring_secs: f64, rings: usize) -> Vec<Mark> {
    split_by_ring(&breath_spans(input, duration), ring_secs, rings)
        .into_iter()
        .map(|span| Mark {
            ring: span.ring,
            start: span.start,
            end: span.end,
            stroke: if within(&input.in_step, (span.start + span.end) / 2.0) {
                Stroke::InStep
            } else {
                Stroke::Breath
            },
        })
        .collect()
}

/// Each breath as the span from its inhale to its exhale, the seal's dashes
/// before they are split by ring. Breaths that touch a motion gap are left out.
pub(crate) fn breath_spans(input: &SealInput, duration: f64) -> Vec<(f64, f64)> {
    let mut events = input.breaths.clone();
    events.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut breaths = Vec::new();
    let mut pending: Option<f64> = None;
    for (at, kind) in events {
        match kind {
            BreathKind::Inhale => pending = Some(at),
            BreathKind::Exhale => {
                if let Some(start) = pending.take() {
                    breaths.push((start, at));
                }
            }
        }
    }
    if let (Some(start), Some(now)) = (pending, input.open_at) {
        breaths.push((start, now));
    }
    breaths
        .into_iter()
        .map(|(start, end)| (start.max(0.0), end.min(duration)))
        .filter(|&(start, end)| {
            end > start && !input.gaps.iter().any(|&(a, b)| a < end && b > start)
        })
        .collect()
}

fn split_by_ring(spans: &[(f64, f64)], ring_secs: f64, rings: usize) -> Vec<Span> {
    let mut out = Vec::new();
    for &(start, end) in spans {
        let first = (start / ring_secs).floor().max(0.0) as usize;
        for ring in first..rings {
            let (from, to) = (ring as f64 * ring_secs, (ring + 1) as f64 * ring_secs);
            if from >= end {
                break;
            }
            let (a, b) = (start.max(from), end.min(to));
            if b > a {
                out.push(Span {
                    ring,
                    start: a,
                    end: b,
                });
            }
        }
    }
    out
}

fn subtract(spans: &[(f64, f64)], holes: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let mut pieces = spans.to_vec();
    for &(hole_start, hole_end) in holes {
        pieces = pieces
            .into_iter()
            .flat_map(|(start, end)| {
                let mut kept = Vec::new();
                if hole_start > start {
                    kept.push((start, hole_start.min(end)));
                }
                if hole_end < end {
                    kept.push((hole_end.max(start), end));
                }
                if hole_end <= start || hole_start >= end {
                    kept = vec![(start, end)];
                }
                kept
            })
            .filter(|&(start, end)| end > start)
            .collect();
    }
    pieces
}

pub(crate) fn within(spans: &[(f64, f64)], t: f64) -> bool {
    spans.iter().any(|&(start, end)| t >= start && t <= end)
}
```

**File:** `crates/pulse-core/src/palette.rs`
```rust
//! Pilgrim's paper and the practice inks, after the pilgrim-podcast guide colors.

use crate::draw::{Rgb, fnv1a};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Theme {
    Dark,
    Light,
}

pub const HANKO: Rgb = Rgb::hex(0xC8372D);

pub fn paper(theme: Theme) -> Rgb {
    match theme {
        Theme::Dark => Rgb::hex(0x12161D),
        Theme::Light => Rgb::hex(0xF3F1EB),
    }
}

/// Moss, plum, slate, rust, pine and ochre, as (dark, light), for practices
/// without an ink of their own; the name picks one, so it never changes.
const OTHER_INKS: [(u32, u32); 6] = [
    (0xB7C48A, 0x5E6B3A),
    (0xC9A0BE, 0x6B3F5E),
    (0xA9B8D6, 0x3F4F6B),
    (0xE0A585, 0x8A4A2E),
    (0x93C7AE, 0x2F5A45),
    (0xE3C778, 0x8C6D1F),
];

pub fn practice_ink(practice: &str, theme: Theme) -> Rgb {
    let (dark, light) = match practice {
        "zazen" => (0xC8A87A, 0x7A5C36),
        "breath" => (0xA8D8D0, 0x3E7F78),
        "metta" => (0xD9A35A, 0x9A6420),
        "body-scan" => (0x7FA6BA, 0x1B3A4B),
        "open-awareness" => (0xB4C2CA, 0x56656E),
        _ => OTHER_INKS[(fnv1a(practice.as_bytes()) % OTHER_INKS.len() as u64) as usize],
    };
    Rgb::hex(match theme {
        Theme::Dark => dark,
        Theme::Light => light,
    })
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test -p pilgrim-pulse-core --test seal --test references`
Expected: `32 passed` for seal; references pass (they use named practices only).

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: 425 tests pass, clippy exits 0, wasm builds.

```bash
git add crates/pulse-core/src/draw.rs crates/pulse-core/src/seal.rs crates/pulse-core/src/palette.rs crates/pulse-core/tests/seal.rs
git commit -m "Give every practice an ink of its own

Every practice without a named ink shared one olive, so practices could
not be told apart where they are compared. The name now picks one of six
Pilgrim inks, the same one every time.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3: Draw the ink scroll: the heart as one brushstroke across the sit

**Files:**
- Create: `crates/pulse-core/src/closely.rs` (`Scale`, `Picture`, `ink_scroll`, and helpers the braid shares: `runs`, `bounds`, `path`, `unit`)
- Modify: `crates/pulse-core/src/lib.rs` (adds `closely`)
- Test: `crates/pulse-core/tests/closely.rs`

**Interfaces:**
- Consumes: `Reading` (Task 1), `practice_ink` (Task 2), `HANKO`, `Wobble::shown_at`, `seal::within`.
- Produces: `closely::Scale { from, to, left, right }` with `Scale::x(t) -> f64`; `closely::Picture { svg, scale }`; `ink_scroll(&Reading, practice: &str, Theme) -> Picture`, viewBox `0 0 1000 200`, scale `0..duration` over `10..990`. Elements carry classes the page and tests read: `heart` (stroke pieces, `fill-opacity` 0.920 or 0.368 in low signal), `wash`, `settled`, `fleck`.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/closely.rs`
```rust
use pulse_core::analysis::analyze;
use pulse_core::closely::ink_scroll;
use pulse_core::palette::{HANKO, Theme, practice_ink};
use pulse_core::reading::Reading;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::sim::simulated_session;

const START: &str = "2026-12-17T06:40:00+09:00";

fn reading() -> Reading {
    let session = simulated_session(7, 1200.0, START, START, "zazen");
    let analysis = analyze(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    Reading::from_analysis(&session, &analysis, &seal)
}

fn count(svg: &str, class: &str) -> usize {
    svg.matches(&format!(r#"class="{class}""#)).count()
}

#[test]
fn the_ink_scroll_is_drawn_in_the_practice_ink_for_each_theme() {
    let reading = reading();
    for theme in [Theme::Light, Theme::Dark] {
        let svg = ink_scroll(&reading, "zazen", theme).svg;
        assert!(
            svg.starts_with(r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 200">"#)
        );
        assert!(svg.contains(&practice_ink("zazen", theme).css()));
    }
}

#[test]
fn the_ink_scroll_runs_the_whole_sit_across_its_width() {
    let scale = ink_scroll(&reading(), "zazen", Theme::Light).scale;
    assert_eq!((scale.from, scale.to), (0.0, 1200.0));
    assert_eq!((scale.left, scale.right), (10.0, 990.0));
    assert_eq!(scale.x(600.0), 500.0);
}

#[test]
fn the_settling_point_gets_a_small_red_seal_and_no_settling_none() {
    let mut reading = reading();
    reading.settling = Some(337.0);
    let settled = ink_scroll(&reading, "zazen", Theme::Light).svg;
    assert_eq!(count(&settled, "settled"), 1);
    assert!(settled.contains(&HANKO.css()));
    reading.settling = None;
    let unsettled = ink_scroll(&reading, "zazen", Theme::Light).svg;
    assert_eq!(count(&unsettled, "settled"), 0);
    assert!(!unsettled.contains(&HANKO.css()));
}

#[test]
fn each_movement_leaves_a_fleck() {
    let mut reading = reading();
    reading.movements = vec![(100.0, 101.5), (700.0, 703.0)];
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "fleck"),
        2
    );
}

#[test]
fn lost_contact_breaks_the_heart_stroke() {
    let mut reading = reading();
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "heart"),
        1
    );
    reading.heart_gaps = vec![(500.0, 530.0)];
    reading.heart.retain(|&(t, _)| !(500.0..530.0).contains(&t));
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "heart"),
        2
    );
}

#[test]
fn a_low_signal_stretch_is_drawn_fainter() {
    let mut reading = reading();
    reading.low_signal = vec![(400.0, 460.0)];
    let svg = ink_scroll(&reading, "zazen", Theme::Light).svg;
    assert_eq!(count(&svg, "heart"), 3);
    assert_eq!(svg.matches(r#"fill-opacity="0.368""#).count(), 1);
}

#[test]
fn without_breath_data_there_is_no_wash() {
    let mut reading = reading();
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "wash"),
        1
    );
    reading.breath.clear();
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "wash"),
        0
    );
}

#[test]
fn the_same_reading_draws_the_same_scroll() {
    let reading = reading();
    assert_eq!(
        ink_scroll(&reading, "zazen", Theme::Dark),
        ink_scroll(&reading, "zazen", Theme::Dark)
    );
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test closely`
Expected: FAIL to compile: `unresolved import pulse_core::closely`.

- [ ] **Step 3: Implement**

The heart is smoothed with a Gaussian (σ 24 s), drawn as a filled outline that tapers over 20 s at each end, and cut where contact was lost or into fainter pieces where the signal was low. The wash is the breath's positive half, mirrored and blurred, scaled to its 95th percentile so a movement's spike can't flatten it.

**File:** `crates/pulse-core/src/closely.rs`
```rust
//! The sit page's close readings as SVG in the practice's ink: the ink scroll
//! across the whole sit, the braid for a stretch, and the Poincaré cloud. Each
//! comes with its scale, so the page can tell which moment a pointer is on.

use serde::{Deserialize, Serialize};

use crate::draw::{Rgb, Wobble};
use crate::palette::{HANKO, Theme, practice_ink};
use crate::reading::Reading;
use crate::seal::within;

/// Seconds `from`..`to` of the sit run from `left` to `right` in viewBox units.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Scale {
    pub from: f64,
    pub to: f64,
    pub left: f64,
    pub right: f64,
}

impl Scale {
    pub fn x(&self, t: f64) -> f64 {
        self.left + (t - self.from) / (self.to - self.from) * (self.right - self.left)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Picture {
    pub svg: String,
    pub scale: Scale,
}

const SCROLL_WIDTH: f64 = 1000.0;
const SCROLL_HEIGHT: f64 = 200.0;
const SCROLL_PAD: f64 = 10.0;
const HEART_TOP: f64 = 20.0;
const HEART_BOTTOM: f64 = 118.0;
const MIN_HEART_SPAN: f64 = 8.0;
const SMOOTHING_SECS: f64 = 24.0;
const STROKE: f64 = 4.2;
const TAPER_SECS: f64 = 20.0;
const STROKE_OPACITY: f64 = 0.92;
const LOW_SIGNAL_FADE: f64 = 0.4;
const MAX_STROKE_POINTS: usize = 1500;
const WASH_CENTER: f64 = 150.0;
const WASH_HALF: f64 = 22.0;
const WASH_OPACITY: f64 = 0.18;
const FLECK_Y: f64 = 124.0;
const SEAL_MARK: f64 = 9.0;
const RUN_BREAK_SECS: f64 = 3.0;

/// Heart rate as one brushstroke across the whole sit, the breath as a wash
/// beneath it, a small red seal at the settling point, a fleck per movement.
pub fn ink_scroll(reading: &Reading, practice: &str, theme: Theme) -> Picture {
    let scale = Scale {
        from: 0.0,
        to: reading.duration.max(1.0),
        left: SCROLL_PAD,
        right: SCROLL_WIDTH - SCROLL_PAD,
    };
    let ink = practice_ink(practice, theme);
    let strokes: Vec<Vec<(f64, f64)>> = runs(&reading.heart, &reading.heart_gaps)
        .iter()
        .map(|run| smooth(run, SMOOTHING_SECS))
        .collect();
    let (low, high) = bounds(strokes.iter().flatten().map(|&(_, bpm)| bpm));
    let span = (high - low).max(MIN_HEART_SPAN);
    let y = |bpm: f64| HEART_BOTTOM - (bpm - low) / span * (HEART_BOTTOM - HEART_TOP);
    let mut body = wash(reading, &scale, ink);
    for stroke in &strokes {
        body.push_str(&heart_stroke(stroke, reading, &scale, &y, ink));
    }
    if let Some(at) = reading.settling {
        let near = strokes
            .iter()
            .flatten()
            .min_by(|a, b| (a.0 - at).abs().total_cmp(&(b.0 - at).abs()));
        let top = near.map_or(HEART_BOTTOM, |&(_, bpm)| y(bpm));
        body.push_str(&settling_mark(scale.x(at), top));
    }
    for &(start, _) in &reading.movements {
        let x = scale.x(start);
        body.push_str(&format!(
            r#"<path class="fleck" d="M{} {} L{} {}" stroke="{}" stroke-width="2" stroke-linecap="round" stroke-opacity="0.75" fill="none"/>"#,
            unit(x - 2.0),
            unit(FLECK_Y + 4.0),
            unit(x + 3.0),
            unit(FLECK_Y - 5.0),
            ink.css()
        ));
    }
    Picture {
        svg: format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SCROLL_WIDTH} {SCROLL_HEIGHT}">{body}</svg>"#
        ),
        scale,
    }
}

fn heart_stroke(
    stroke: &[(f64, f64)],
    reading: &Reading,
    scale: &Scale,
    y: &dyn Fn(f64) -> f64,
    ink: Rgb,
) -> String {
    let (Some(&(first, _)), Some(&(last, _))) = (stroke.first(), stroke.last()) else {
        return String::new();
    };
    let step = stroke.len().div_ceil(MAX_STROKE_POINTS).max(1);
    let mut points: Vec<(f64, f64)> = stroke.iter().step_by(step).copied().collect();
    if points.last() != stroke.last() {
        points.push(stroke[stroke.len() - 1]);
    }
    let mut out = String::new();
    for piece in pieces(&points, &reading.low_signal) {
        let faint = within(
            &reading.low_signal,
            (piece[0].0 + piece[piece.len() - 1].0) / 2.0,
        );
        let center: Vec<(f64, f64)> = piece
            .iter()
            .map(|&(t, bpm)| wobbled(reading.wobble, (scale.x(t), y(bpm))))
            .collect();
        let widths: Vec<f64> = piece
            .iter()
            .map(|&(t, _)| STROKE * ((t - first).min(last - t) / TAPER_SECS).clamp(0.15, 1.0))
            .collect();
        out.push_str(&format!(
            r#"<path class="heart" d="{}" fill="{}" fill-opacity="{:.3}"/>"#,
            outline(&center, &widths),
            ink.css(),
            if faint {
                STROKE_OPACITY * LOW_SIGNAL_FADE
            } else {
                STROKE_OPACITY
            }
        ));
    }
    out
}

/// The stroke cut where it enters or leaves low signal; neighbors share the
/// point where they meet, so the stroke stays whole.
fn pieces(points: &[(f64, f64)], low_signal: &[(f64, f64)]) -> Vec<Vec<(f64, f64)>> {
    let mut out: Vec<Vec<(f64, f64)>> = Vec::new();
    let mut state = None;
    for &point in points {
        let low = within(low_signal, point.0);
        match (state, out.last_mut()) {
            (Some(previous), Some(piece)) if previous == low => piece.push(point),
            (Some(_), Some(piece)) => {
                let joint = piece[piece.len() - 1];
                out.push(vec![joint, point]);
            }
            _ => out.push(vec![point]),
        }
        state = Some(low);
    }
    out.retain(|piece| piece.len() > 1);
    out
}

fn wash(reading: &Reading, scale: &Scale, ink: Rgb) -> String {
    let mut peaks: Vec<f64> = reading
        .breath
        .iter()
        .map(|&(_, v)| v)
        .filter(|&v| v > 0.0)
        .collect();
    if peaks.is_empty() {
        return String::new();
    }
    peaks.sort_by(f64::total_cmp);
    let full = peaks[(peaks.len() - 1) * 95 / 100].max(f64::EPSILON);
    let bins = (scale.right - scale.left).ceil() as usize;
    let mut tops: Vec<Option<f64>> = vec![None; bins];
    for &(t, v) in &reading.breath {
        if within(&reading.motion_gaps, t) {
            continue;
        }
        let bin = ((scale.x(t) - scale.left).floor().max(0.0) as usize).min(bins - 1);
        let height = (v.max(0.0) / full).min(1.0) * WASH_HALF;
        tops[bin] = Some(tops[bin].map_or(height, |h: f64| h.max(height)));
    }
    let mut d = String::new();
    let mut run: Vec<(f64, f64)> = Vec::new();
    for (bin, top) in tops.iter().enumerate() {
        match top {
            Some(h) => run.push((scale.left + bin as f64 + 0.5, *h)),
            None => close_wash(&mut d, &mut run),
        }
    }
    close_wash(&mut d, &mut run);
    format!(
        r#"<defs><filter id="ink-scroll-wash" x="-2%" y="-40%" width="104%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><path class="wash" d="{d}" fill="{}" fill-opacity="{WASH_OPACITY}" filter="url(#ink-scroll-wash)"/>"#,
        ink.css()
    )
}

fn close_wash(d: &mut String, run: &mut Vec<(f64, f64)>) {
    if run.len() > 1 {
        let upper = run.iter().map(|&(x, h)| (x, WASH_CENTER - h));
        let lower = run.iter().rev().map(|&(x, h)| (x, WASH_CENTER + h));
        let points: Vec<(f64, f64)> = upper.chain(lower).collect();
        d.push_str(&path(&points, true));
    }
    run.clear();
}

fn settling_mark(x: f64, stroke_top: f64) -> String {
    let half = SEAL_MARK / 2.0;
    format!(
        r#"<g class="settled" fill="{0}" stroke="{0}"><rect x="{1}" y="{2}" width="{SEAL_MARK}" height="{SEAL_MARK}" rx="1.2" stroke="none" fill-opacity="0.9"/><path d="M{3} {4} L{3} {5}" stroke-width="1" stroke-opacity="0.7"/></g>"#,
        HANKO.css(),
        unit(x - half),
        unit(stroke_top - half - 13.0),
        unit(x),
        unit(stroke_top - 8.5),
        unit(stroke_top - 3.0)
    )
}

/// The heart series cut where contact was lost or samples stop for a while.
pub(crate) fn runs(series: &[(f64, f64)], gaps: &[(f64, f64)]) -> Vec<Vec<(f64, f64)>> {
    let mut out: Vec<Vec<(f64, f64)>> = Vec::new();
    for &(t, v) in series {
        let joins = out
            .last()
            .and_then(|run| run.last())
            .is_some_and(|&(previous, _)| {
                t - previous <= RUN_BREAK_SECS && !gaps.iter().any(|&(a, b)| a < t && b > previous)
            });
        if joins {
            out.last_mut().unwrap().push((t, v));
        } else {
            out.push(vec![(t, v)]);
        }
    }
    out
}

fn smooth(run: &[(f64, f64)], sigma: f64) -> Vec<(f64, f64)> {
    let reach = 3.0 * sigma;
    let mut first = 0;
    run.iter()
        .map(|&(t, _)| {
            while run[first].0 < t - reach {
                first += 1;
            }
            let (mut sum, mut weight) = (0.0, 0.0);
            for &(u, v) in run[first..].iter().take_while(|&&(u, _)| u <= t + reach) {
                let w = (-(u - t).powi(2) / (2.0 * sigma * sigma)).exp();
                sum += w * v;
                weight += w;
            }
            (t, sum / weight)
        })
        .collect()
}

pub(crate) fn bounds(values: impl Iterator<Item = f64>) -> (f64, f64) {
    values.fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), v| {
        (lo.min(v), hi.max(v))
    })
}

/// A filled outline around `center`, `widths[i]` wide at each point.
fn outline(center: &[(f64, f64)], widths: &[f64]) -> String {
    let n = center.len();
    let mut left = Vec::with_capacity(n);
    let mut right = Vec::with_capacity(n);
    for i in 0..n {
        let (a, b) = (center[i.saturating_sub(1)], center[(i + 1).min(n - 1)]);
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let length = dx.hypot(dy).max(f64::EPSILON);
        let (nx, ny) = (
            -dy / length * widths[i] / 2.0,
            dx / length * widths[i] / 2.0,
        );
        left.push((center[i].0 + nx, center[i].1 + ny));
        right.push((center[i].0 - nx, center[i].1 - ny));
    }
    right.reverse();
    left.extend(right);
    path(&left, true)
}

fn wobbled(wobble: Wobble, (x, y): (f64, f64)) -> (f64, f64) {
    let (u, v) = wobble.shown_at((x / SCROLL_WIDTH, y / SCROLL_WIDTH));
    (u * SCROLL_WIDTH, v * SCROLL_WIDTH)
}

pub(crate) fn path(points: &[(f64, f64)], closed: bool) -> String {
    let mut d = String::new();
    for (i, &(x, y)) in points.iter().enumerate() {
        d.push(if i == 0 { 'M' } else { 'L' });
        d.push_str(&unit(x));
        d.push(' ');
        d.push_str(&unit(y));
    }
    if closed {
        d.push('Z');
    }
    d
}

pub(crate) fn unit(value: f64) -> String {
    format!("{value:.1}")
}
```

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod analysis;
pub mod closely;
pub mod draw;
pub mod error;
pub mod frame;
pub mod hr;
pub mod journal;
pub mod palette;
pub mod pmd;
pub mod raster;
pub mod reading;
pub mod scene;
pub mod seal;
pub mod session;
pub mod sim;
pub mod sit;
pub mod svg;
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test -p pilgrim-pulse-core --test closely`
Expected: `8 passed`.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: 433 tests pass, clippy exits 0, wasm builds.

```bash
git add crates/pulse-core/src/closely.rs crates/pulse-core/src/lib.rs crates/pulse-core/tests/closely.rs
git commit -m "Draw the ink scroll: the heart as one brushstroke across the sit

The whole sit at a glance: heart rate as a ridge, the breath as a wash
beneath it, a small red seal where the sit settled and a fleck at each
movement, with the scale the page needs to choose a stretch.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4: Draw the braid and the Poincaré cloud for a chosen stretch

**Files:**
- Modify: `crates/pulse-core/src/closely.rs` (`Cloud`, `braid`, `poincare`, `thread`, `curve`)
- Test: `crates/pulse-core/tests/closely.rs`

**Interfaces:**
- Consumes: `Scale`, `Picture`, `runs`, `bounds`, `path`, `unit`, `smooth` (Task 3).
- Produces: `closely::Cloud { svg, range: Option<(f64, f64)> }`; `braid(&Reading, practice, Theme, from, to) -> Picture`, viewBox `0 0 W 200` with `W = (to − from) · 10`, the stretch kept inside the sit; `poincare(&Reading, practice, Theme, from, to) -> Cloud`, viewBox `0 0 1 1`, `range` `None` without beats. Classes: `dash` (stroke-width 4.500, or 6.525 in step), `edge`, `thread`, `over`, `beat`, `beat-faint`, `diagonal`.

- [ ] **Step 1: Write the failing tests**

`the_thread_swings_across_the_dashes_even_while_the_heart_settles` adds a steep fall in heart rate to the stretch: a thread drawn at the heart's level would sit above the dashes the whole time; one drawn around its own slow average still weaves through them. `an_hours_long_sit_draws_with_ten_minute_rings` pins the first Review Focus line.

**File:** `crates/pulse-core/tests/closely.rs`
```rust
use pulse_core::analysis::analyze;
use pulse_core::closely::{braid, ink_scroll, poincare};
use pulse_core::palette::{HANKO, Theme, practice_ink};
use pulse_core::reading::Reading;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::sim::simulated_session;

const START: &str = "2026-12-17T06:40:00+09:00";

fn reading() -> Reading {
    let session = simulated_session(7, 1200.0, START, START, "zazen");
    let analysis = analyze(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    Reading::from_analysis(&session, &analysis, &seal)
}

fn count(svg: &str, class: &str) -> usize {
    svg.matches(&format!(r#"class="{class}""#)).count()
}

#[test]
fn the_ink_scroll_is_drawn_in_the_practice_ink_for_each_theme() {
    let reading = reading();
    for theme in [Theme::Light, Theme::Dark] {
        let svg = ink_scroll(&reading, "zazen", theme).svg;
        assert!(
            svg.starts_with(r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 200">"#)
        );
        assert!(svg.contains(&practice_ink("zazen", theme).css()));
    }
}

#[test]
fn the_ink_scroll_runs_the_whole_sit_across_its_width() {
    let scale = ink_scroll(&reading(), "zazen", Theme::Light).scale;
    assert_eq!((scale.from, scale.to), (0.0, 1200.0));
    assert_eq!((scale.left, scale.right), (10.0, 990.0));
    assert_eq!(scale.x(600.0), 500.0);
}

#[test]
fn the_settling_point_gets_a_small_red_seal_and_no_settling_none() {
    let mut reading = reading();
    reading.settling = Some(337.0);
    let settled = ink_scroll(&reading, "zazen", Theme::Light).svg;
    assert_eq!(count(&settled, "settled"), 1);
    assert!(settled.contains(&HANKO.css()));
    reading.settling = None;
    let unsettled = ink_scroll(&reading, "zazen", Theme::Light).svg;
    assert_eq!(count(&unsettled, "settled"), 0);
    assert!(!unsettled.contains(&HANKO.css()));
}

#[test]
fn each_movement_leaves_a_fleck() {
    let mut reading = reading();
    reading.movements = vec![(100.0, 101.5), (700.0, 703.0)];
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "fleck"),
        2
    );
}

#[test]
fn lost_contact_breaks_the_heart_stroke() {
    let mut reading = reading();
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "heart"),
        1
    );
    reading.heart_gaps = vec![(500.0, 530.0)];
    reading.heart.retain(|&(t, _)| !(500.0..530.0).contains(&t));
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "heart"),
        2
    );
}

#[test]
fn a_low_signal_stretch_is_drawn_fainter() {
    let mut reading = reading();
    reading.low_signal = vec![(400.0, 460.0)];
    let svg = ink_scroll(&reading, "zazen", Theme::Light).svg;
    assert_eq!(count(&svg, "heart"), 3);
    assert_eq!(svg.matches(r#"fill-opacity="0.368""#).count(), 1);
}

#[test]
fn without_breath_data_there_is_no_wash() {
    let mut reading = reading();
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "wash"),
        1
    );
    reading.breath.clear();
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "wash"),
        0
    );
}

#[test]
fn the_same_reading_draws_the_same_scroll() {
    let reading = reading();
    assert_eq!(
        ink_scroll(&reading, "zazen", Theme::Dark),
        ink_scroll(&reading, "zazen", Theme::Dark)
    );
}

fn breaths_within(reading: &Reading, from: f64, to: f64) -> Vec<bool> {
    reading
        .breaths
        .iter()
        .filter(|b| b.start < to && b.start + b.inhale > from)
        .map(|b| b.in_step)
        .collect()
}

#[test]
fn the_braid_runs_ten_units_a_second_across_its_stretch() {
    let picture = braid(&reading(), "zazen", Theme::Light, 300.0, 390.0);
    assert!(picture.svg.contains(r#"viewBox="0 0 900 200""#));
    let scale = picture.scale;
    assert_eq!(
        (scale.from, scale.to, scale.left, scale.right),
        (300.0, 390.0, 0.0, 900.0)
    );
}

#[test]
fn each_breath_in_the_stretch_is_a_dash_bold_when_in_step() {
    let reading = reading();
    let svg = braid(&reading, "zazen", Theme::Light, 300.0, 390.0).svg;
    let expected = breaths_within(&reading, 300.0, 390.0);
    assert_eq!(count(&svg, "dash"), expected.len());
    let bold = expected.iter().filter(|&&in_step| in_step).count();
    assert!(bold > 0);
    assert_eq!(
        svg.matches(r#"class="dash" stroke-width="6.525""#).count(),
        bold
    );
}

#[test]
fn the_heart_is_one_thread_woven_over_and_under_the_dashes() {
    let reading = reading();
    let svg = braid(&reading, "zazen", Theme::Light, 300.0, 390.0).svg;
    let dashes = breaths_within(&reading, 300.0, 390.0).len();
    assert_eq!(count(&svg, "thread"), 1);
    assert_eq!(count(&svg, "over"), dashes.div_ceil(2));
}

fn thread_heights(svg: &str) -> Vec<f64> {
    let start =
        svg.find(r#"class="thread" d=""#).expect("a thread") + r#"class="thread" d=""#.len();
    let d = &svg[start..start + svg[start..].find('"').unwrap()];
    let numbers: Vec<f64> = d
        .split([' ', 'M', 'C'])
        .filter_map(|n| n.parse().ok())
        .collect();
    numbers.chunks(2).map(|p| p[1]).collect()
}

#[test]
fn the_thread_swings_across_the_dashes_even_while_the_heart_settles() {
    let mut reading = reading();
    for beat in &mut reading.beats {
        let falling = 20.0 * (1.0 - (beat.at / 90.0).min(1.0));
        beat.rr_ms = 60_000.0 / (60_000.0 / beat.rr_ms + falling);
    }
    let svg = braid(&reading, "zazen", Theme::Light, 0.0, 90.0).svg;
    let heights = thread_heights(&svg);
    let crossings = heights
        .windows(2)
        .filter(|w| (w[0] - 100.0).signum() != (w[1] - 100.0).signum())
        .count();
    assert!(crossings >= 10, "{crossings}");
}

#[test]
fn lost_contact_breaks_the_thread() {
    let mut reading = reading();
    reading.heart_gaps = vec![(330.0, 350.0)];
    reading.beats.retain(|b| !(330.0..350.0).contains(&b.at));
    assert_eq!(
        count(
            &braid(&reading, "zazen", Theme::Light, 300.0, 390.0).svg,
            "thread"
        ),
        2
    );
}

#[test]
fn without_breath_the_braid_is_the_thread_alone() {
    let mut reading = reading();
    reading.breaths.clear();
    let svg = braid(&reading, "zazen", Theme::Light, 300.0, 390.0).svg;
    assert_eq!(count(&svg, "dash"), 0);
    assert_eq!(count(&svg, "thread"), 1);
}

#[test]
fn a_stretch_never_runs_past_the_sit() {
    let scale = braid(&reading(), "zazen", Theme::Light, -50.0, 2000.0).scale;
    assert_eq!((scale.from, scale.to), (0.0, 1200.0));
}

fn pairs(reading: &Reading) -> Vec<(f64, bool)> {
    reading
        .beats
        .windows(2)
        .filter(|w| !w[0].corrected && !w[1].corrected && w[1].at - w[0].at <= 3.0)
        .filter(|w| {
            !reading
                .low_signal
                .iter()
                .any(|&(a, b)| (w[0].at >= a && w[0].at <= b) || (w[1].at >= a && w[1].at <= b))
        })
        .map(|w| (w[0].at, (300.0..=390.0).contains(&w[0].at)))
        .collect()
}

#[test]
fn the_cloud_plots_each_beat_against_the_next_with_the_stretch_dark() {
    let reading = reading();
    let cloud = poincare(&reading, "zazen", Theme::Light, 300.0, 390.0);
    let expected = pairs(&reading);
    let dark = expected.iter().filter(|p| p.1).count();
    assert!(dark > 0);
    assert_eq!(count(&cloud.svg, "beat"), dark);
    assert_eq!(count(&cloud.svg, "beat-faint"), expected.len() - dark);
    assert_eq!(count(&cloud.svg, "diagonal"), 1);
}

#[test]
fn corrected_and_low_signal_beats_are_left_out_of_the_cloud() {
    let mut reading = reading();
    let all = pairs(&reading).len();
    reading.beats[40].corrected = true;
    reading.low_signal = vec![(600.0, 660.0)];
    let svg = poincare(&reading, "zazen", Theme::Light, 300.0, 390.0).svg;
    let left = count(&svg, "beat") + count(&svg, "beat-faint");
    assert_eq!(left, pairs(&reading).len());
    assert!(left < all - 2);
}

#[test]
fn both_axes_share_a_padded_range() {
    let reading = reading();
    let (low, high) = poincare(&reading, "zazen", Theme::Light, 0.0, 1200.0)
        .range
        .expect("a range");
    let intervals = reading.beats.iter().map(|b| b.rr_ms);
    let (shortest, longest) =
        intervals.fold((f64::MAX, f64::MIN), |(a, b), v| (a.min(v), b.max(v)));
    assert!(low < shortest && high > longest);
    assert!(low > shortest - 0.06 * (longest - shortest));
}

#[test]
fn without_beats_the_cloud_has_no_range() {
    let mut reading = reading();
    reading.beats.clear();
    let cloud = poincare(&reading, "zazen", Theme::Light, 0.0, 1200.0);
    assert_eq!(cloud.range, None);
    assert_eq!(count(&cloud.svg, "beat"), 0);
}

#[test]
fn an_hours_long_sit_draws_with_ten_minute_rings() {
    let session = simulated_session(5, 7200.0, START, START, "zazen");
    let analysis = analyze(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let reading = Reading::from_analysis(&session, &analysis, &seal);
    assert_eq!(reading.ring_secs, 600.0);
    let scroll = ink_scroll(&reading, "zazen", Theme::Light);
    assert_eq!(scroll.scale.to, 7200.0);
    let start = scroll.svg.find(r#"class="heart" d=""#).unwrap();
    let points = scroll.svg[start..]
        .split('"')
        .nth(3)
        .unwrap()
        .matches('L')
        .count();
    assert!(points <= 2 * 1501, "{points}");
    let stretch = braid(&reading, "zazen", Theme::Light, 600.0, 1200.0);
    assert!(stretch.svg.contains(r#"viewBox="0 0 6000 200""#));
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test closely`
Expected: FAIL to compile: `unresolved imports pulse_core::closely::braid, pulse_core::closely::poincare`.

- [ ] **Step 3: Implement**

The thread is each beat's rate averaged over 5 beats, less its own 10 s Gaussian average, scaled to its largest swing in the stretch (at least 3 bpm): it shows how the heart rises and falls with the breath, while the level lives in the ink scroll. Every other dash is drawn again over the thread, with a paper-colored edge under the thread, so the two weave.

**File:** `crates/pulse-core/src/closely.rs`
```rust
//! The sit page's close readings as SVG in the practice's ink: the ink scroll
//! across the whole sit, the braid for a stretch, and the Poincaré cloud. Each
//! comes with its scale, so the page can tell which moment a pointer is on.

use serde::{Deserialize, Serialize};

use crate::draw::{Rgb, Wobble};
use crate::palette::{HANKO, Theme, paper, practice_ink};
use crate::reading::Reading;
use crate::seal::within;

/// Seconds `from`..`to` of the sit run from `left` to `right` in viewBox units.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Scale {
    pub from: f64,
    pub to: f64,
    pub left: f64,
    pub right: f64,
}

impl Scale {
    pub fn x(&self, t: f64) -> f64 {
        self.left + (t - self.from) / (self.to - self.from) * (self.right - self.left)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Picture {
    pub svg: String,
    pub scale: Scale,
}

/// The Poincaré cloud and the interval range both its axes share, in ms;
/// no range when there are no beats to plot.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Cloud {
    pub svg: String,
    pub range: Option<(f64, f64)>,
}

const SCROLL_WIDTH: f64 = 1000.0;
const SCROLL_HEIGHT: f64 = 200.0;
const SCROLL_PAD: f64 = 10.0;
const HEART_TOP: f64 = 20.0;
const HEART_BOTTOM: f64 = 118.0;
const MIN_HEART_SPAN: f64 = 8.0;
const SMOOTHING_SECS: f64 = 24.0;
const STROKE: f64 = 4.2;
const TAPER_SECS: f64 = 20.0;
const STROKE_OPACITY: f64 = 0.92;
const LOW_SIGNAL_FADE: f64 = 0.4;
const MAX_STROKE_POINTS: usize = 1500;
const WASH_CENTER: f64 = 150.0;
const WASH_HALF: f64 = 22.0;
const WASH_OPACITY: f64 = 0.18;
const FLECK_Y: f64 = 124.0;
const SEAL_MARK: f64 = 9.0;
const RUN_BREAK_SECS: f64 = 3.0;
const BRAID_UNITS_PER_SEC: f64 = 10.0;
const BRAID_HEIGHT: f64 = 200.0;
const BRAID_LINE: f64 = 100.0;
const THREAD_TOP: f64 = 40.0;
const THREAD_BOTTOM: f64 = 160.0;
const DASH: f64 = 4.5;
const IN_STEP_DASH: f64 = DASH * 1.45;
const THREAD: f64 = 1.6;
const THREAD_EDGE: f64 = 5.0;
const THREAD_BEATS: usize = 5;
const THREAD_MARGIN_SECS: f64 = 5.0;
const THREAD_SLOW_SECS: f64 = 10.0;
const MIN_SWING_BPM: f64 = 3.0;
const CLOUD_PAD: f64 = 0.05;
const CLOUD_DOT: f64 = 0.006;

/// Heart rate as one brushstroke across the whole sit, the breath as a wash
/// beneath it, a small red seal at the settling point, a fleck per movement.
pub fn ink_scroll(reading: &Reading, practice: &str, theme: Theme) -> Picture {
    let scale = Scale {
        from: 0.0,
        to: reading.duration.max(1.0),
        left: SCROLL_PAD,
        right: SCROLL_WIDTH - SCROLL_PAD,
    };
    let ink = practice_ink(practice, theme);
    let strokes: Vec<Vec<(f64, f64)>> = runs(&reading.heart, &reading.heart_gaps)
        .iter()
        .map(|run| smooth(run, SMOOTHING_SECS))
        .collect();
    let (low, high) = bounds(strokes.iter().flatten().map(|&(_, bpm)| bpm));
    let span = (high - low).max(MIN_HEART_SPAN);
    let y = |bpm: f64| HEART_BOTTOM - (bpm - low) / span * (HEART_BOTTOM - HEART_TOP);
    let mut body = wash(reading, &scale, ink);
    for stroke in &strokes {
        body.push_str(&heart_stroke(stroke, reading, &scale, &y, ink));
    }
    if let Some(at) = reading.settling {
        let near = strokes
            .iter()
            .flatten()
            .min_by(|a, b| (a.0 - at).abs().total_cmp(&(b.0 - at).abs()));
        let top = near.map_or(HEART_BOTTOM, |&(_, bpm)| y(bpm));
        body.push_str(&settling_mark(scale.x(at), top));
    }
    for &(start, _) in &reading.movements {
        let x = scale.x(start);
        body.push_str(&format!(
            r#"<path class="fleck" d="M{} {} L{} {}" stroke="{}" stroke-width="2" stroke-linecap="round" stroke-opacity="0.75" fill="none"/>"#,
            unit(x - 2.0),
            unit(FLECK_Y + 4.0),
            unit(x + 3.0),
            unit(FLECK_Y - 5.0),
            ink.css()
        ));
    }
    Picture {
        svg: format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SCROLL_WIDTH} {SCROLL_HEIGHT}">{body}</svg>"#
        ),
        scale,
    }
}

fn heart_stroke(
    stroke: &[(f64, f64)],
    reading: &Reading,
    scale: &Scale,
    y: &dyn Fn(f64) -> f64,
    ink: Rgb,
) -> String {
    let (Some(&(first, _)), Some(&(last, _))) = (stroke.first(), stroke.last()) else {
        return String::new();
    };
    let step = stroke.len().div_ceil(MAX_STROKE_POINTS).max(1);
    let mut points: Vec<(f64, f64)> = stroke.iter().step_by(step).copied().collect();
    if points.last() != stroke.last() {
        points.push(stroke[stroke.len() - 1]);
    }
    let mut out = String::new();
    for piece in pieces(&points, &reading.low_signal) {
        let faint = within(
            &reading.low_signal,
            (piece[0].0 + piece[piece.len() - 1].0) / 2.0,
        );
        let center: Vec<(f64, f64)> = piece
            .iter()
            .map(|&(t, bpm)| wobbled(reading.wobble, (scale.x(t), y(bpm))))
            .collect();
        let widths: Vec<f64> = piece
            .iter()
            .map(|&(t, _)| STROKE * ((t - first).min(last - t) / TAPER_SECS).clamp(0.15, 1.0))
            .collect();
        out.push_str(&format!(
            r#"<path class="heart" d="{}" fill="{}" fill-opacity="{:.3}"/>"#,
            outline(&center, &widths),
            ink.css(),
            if faint {
                STROKE_OPACITY * LOW_SIGNAL_FADE
            } else {
                STROKE_OPACITY
            }
        ));
    }
    out
}

/// The stroke cut where it enters or leaves low signal; neighbors share the
/// point where they meet, so the stroke stays whole.
fn pieces(points: &[(f64, f64)], low_signal: &[(f64, f64)]) -> Vec<Vec<(f64, f64)>> {
    let mut out: Vec<Vec<(f64, f64)>> = Vec::new();
    let mut state = None;
    for &point in points {
        let low = within(low_signal, point.0);
        match (state, out.last_mut()) {
            (Some(previous), Some(piece)) if previous == low => piece.push(point),
            (Some(_), Some(piece)) => {
                let joint = piece[piece.len() - 1];
                out.push(vec![joint, point]);
            }
            _ => out.push(vec![point]),
        }
        state = Some(low);
    }
    out.retain(|piece| piece.len() > 1);
    out
}

fn wash(reading: &Reading, scale: &Scale, ink: Rgb) -> String {
    let mut peaks: Vec<f64> = reading
        .breath
        .iter()
        .map(|&(_, v)| v)
        .filter(|&v| v > 0.0)
        .collect();
    if peaks.is_empty() {
        return String::new();
    }
    peaks.sort_by(f64::total_cmp);
    let full = peaks[(peaks.len() - 1) * 95 / 100].max(f64::EPSILON);
    let bins = (scale.right - scale.left).ceil() as usize;
    let mut tops: Vec<Option<f64>> = vec![None; bins];
    for &(t, v) in &reading.breath {
        if within(&reading.motion_gaps, t) {
            continue;
        }
        let bin = ((scale.x(t) - scale.left).floor().max(0.0) as usize).min(bins - 1);
        let height = (v.max(0.0) / full).min(1.0) * WASH_HALF;
        tops[bin] = Some(tops[bin].map_or(height, |h: f64| h.max(height)));
    }
    let mut d = String::new();
    let mut run: Vec<(f64, f64)> = Vec::new();
    for (bin, top) in tops.iter().enumerate() {
        match top {
            Some(h) => run.push((scale.left + bin as f64 + 0.5, *h)),
            None => close_wash(&mut d, &mut run),
        }
    }
    close_wash(&mut d, &mut run);
    format!(
        r#"<defs><filter id="ink-scroll-wash" x="-2%" y="-40%" width="104%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><path class="wash" d="{d}" fill="{}" fill-opacity="{WASH_OPACITY}" filter="url(#ink-scroll-wash)"/>"#,
        ink.css()
    )
}

fn close_wash(d: &mut String, run: &mut Vec<(f64, f64)>) {
    if run.len() > 1 {
        let upper = run.iter().map(|&(x, h)| (x, WASH_CENTER - h));
        let lower = run.iter().rev().map(|&(x, h)| (x, WASH_CENTER + h));
        let points: Vec<(f64, f64)> = upper.chain(lower).collect();
        d.push_str(&path(&points, true));
    }
    run.clear();
}

fn settling_mark(x: f64, stroke_top: f64) -> String {
    let half = SEAL_MARK / 2.0;
    format!(
        r#"<g class="settled" fill="{0}" stroke="{0}"><rect x="{1}" y="{2}" width="{SEAL_MARK}" height="{SEAL_MARK}" rx="1.2" stroke="none" fill-opacity="0.9"/><path d="M{3} {4} L{3} {5}" stroke-width="1" stroke-opacity="0.7"/></g>"#,
        HANKO.css(),
        unit(x - half),
        unit(stroke_top - half - 13.0),
        unit(x),
        unit(stroke_top - 8.5),
        unit(stroke_top - 3.0)
    )
}

/// The heart series cut where contact was lost or samples stop for a while.
pub(crate) fn runs(series: &[(f64, f64)], gaps: &[(f64, f64)]) -> Vec<Vec<(f64, f64)>> {
    let mut out: Vec<Vec<(f64, f64)>> = Vec::new();
    for &(t, v) in series {
        let joins = out
            .last()
            .and_then(|run| run.last())
            .is_some_and(|&(previous, _)| {
                t - previous <= RUN_BREAK_SECS && !gaps.iter().any(|&(a, b)| a < t && b > previous)
            });
        if joins {
            out.last_mut().unwrap().push((t, v));
        } else {
            out.push(vec![(t, v)]);
        }
    }
    out
}

fn smooth(run: &[(f64, f64)], sigma: f64) -> Vec<(f64, f64)> {
    let reach = 3.0 * sigma;
    let mut first = 0;
    run.iter()
        .map(|&(t, _)| {
            while run[first].0 < t - reach {
                first += 1;
            }
            let (mut sum, mut weight) = (0.0, 0.0);
            for &(u, v) in run[first..].iter().take_while(|&&(u, _)| u <= t + reach) {
                let w = (-(u - t).powi(2) / (2.0 * sigma * sigma)).exp();
                sum += w * v;
                weight += w;
            }
            (t, sum / weight)
        })
        .collect()
}

pub(crate) fn bounds(values: impl Iterator<Item = f64>) -> (f64, f64) {
    values.fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), v| {
        (lo.min(v), hi.max(v))
    })
}

/// A filled outline around `center`, `widths[i]` wide at each point.
fn outline(center: &[(f64, f64)], widths: &[f64]) -> String {
    let n = center.len();
    let mut left = Vec::with_capacity(n);
    let mut right = Vec::with_capacity(n);
    for i in 0..n {
        let (a, b) = (center[i.saturating_sub(1)], center[(i + 1).min(n - 1)]);
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let length = dx.hypot(dy).max(f64::EPSILON);
        let (nx, ny) = (
            -dy / length * widths[i] / 2.0,
            dx / length * widths[i] / 2.0,
        );
        left.push((center[i].0 + nx, center[i].1 + ny));
        right.push((center[i].0 - nx, center[i].1 - ny));
    }
    right.reverse();
    left.extend(right);
    path(&left, true)
}

fn wobbled(wobble: Wobble, (x, y): (f64, f64)) -> (f64, f64) {
    let (u, v) = wobble.shown_at((x / SCROLL_WIDTH, y / SCROLL_WIDTH));
    (u * SCROLL_WIDTH, v * SCROLL_WIDTH)
}

pub(crate) fn path(points: &[(f64, f64)], closed: bool) -> String {
    let mut d = String::new();
    for (i, &(x, y)) in points.iter().enumerate() {
        d.push(if i == 0 { 'M' } else { 'L' });
        d.push_str(&unit(x));
        d.push(' ');
        d.push_str(&unit(y));
    }
    if closed {
        d.push('Z');
    }
    d
}

pub(crate) fn unit(value: f64) -> String {
    format!("{value:.1}")
}

/// The stretch `from`..`to` up close: each inhale a dash on one line, bold when
/// in step, and the heart as one thread woven over and under the dashes.
pub fn braid(reading: &Reading, practice: &str, theme: Theme, from: f64, to: f64) -> Picture {
    let from = from.clamp(0.0, reading.duration);
    let to = to.clamp(from, reading.duration).max(from + 1.0);
    let width = ((to - from) * BRAID_UNITS_PER_SEC * 10.0).round() / 10.0;
    let scale = Scale {
        from,
        to,
        left: 0.0,
        right: width,
    };
    let ink = practice_ink(practice, theme).css();
    let dashes: Vec<String> = reading
        .breaths
        .iter()
        .filter(|b| b.start < to && b.start + b.inhale > from)
        .map(|b| {
            let a = wobbled(reading.wobble, (scale.x(b.start.max(from)), BRAID_LINE));
            let z = wobbled(
                reading.wobble,
                (scale.x((b.start + b.inhale).min(to)), BRAID_LINE),
            );
            let width = if b.in_step { IN_STEP_DASH } else { DASH };
            format!(r#"stroke-width="{width:.3}" d="{}""#, path(&[a, z], false))
        })
        .collect();
    let mut body =
        format!(r#"<g fill="none" stroke="{ink}" stroke-linecap="round" stroke-linejoin="round">"#);
    for dash in &dashes {
        body.push_str(&format!(
            r#"<path class="dash" {dash} stroke-opacity="0.85"/>"#
        ));
    }
    let threads = thread(reading, &scale);
    for thread in &threads {
        body.push_str(&format!(
            r#"<path class="edge" d="{thread}" stroke="{}" stroke-width="{THREAD_EDGE}"/><path class="thread" d="{thread}" stroke-width="{THREAD}" stroke-opacity="0.9"/>"#,
            paper(theme).css()
        ));
    }
    for dash in dashes.iter().step_by(2) {
        body.push_str(&format!(r#"<path class="over" {dash}/>"#));
    }
    body.push_str("</g>");
    Picture {
        svg: format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {BRAID_HEIGHT}">{body}</svg>"#
        ),
        scale,
    }
}

/// The heart from beat to beat, each point the rate over five beats less its
/// own slow average, so the thread swings across the dashes as the heart rises
/// and falls with the breath; smooth curves cut where contact was lost.
fn thread(reading: &Reading, scale: &Scale) -> Vec<String> {
    let near: Vec<(f64, f64)> = reading
        .beats
        .iter()
        .filter(|b| {
            b.at >= scale.from - THREAD_MARGIN_SECS && b.at <= scale.to + THREAD_MARGIN_SECS
        })
        .map(|b| (b.at, 60_000.0 / b.rr_ms))
        .collect();
    let averaged: Vec<(f64, f64)> = (0..near.len())
        .map(|i| {
            let window = &near
                [i.saturating_sub(THREAD_BEATS / 2)..(i + THREAD_BEATS / 2 + 1).min(near.len())];
            (
                near[i].0,
                window.iter().map(|&(_, bpm)| bpm).sum::<f64>() / window.len() as f64,
            )
        })
        .collect();
    let swings: Vec<Vec<(f64, f64)>> = runs(&averaged, &reading.heart_gaps)
        .into_iter()
        .filter(|run| run.len() > 1)
        .map(|run| {
            let slow = smooth(&run, THREAD_SLOW_SECS);
            run.iter()
                .zip(&slow)
                .map(|(&(t, bpm), &(_, level))| (t, bpm - level))
                .collect()
        })
        .collect();
    let reach = swings
        .iter()
        .flatten()
        .filter(|&&(t, _)| t >= scale.from && t <= scale.to)
        .map(|&(_, swing)| swing.abs())
        .fold(MIN_SWING_BPM, f64::max);
    let half = (THREAD_BOTTOM - THREAD_TOP) / 2.0;
    swings
        .iter()
        .map(|run| {
            let points: Vec<(f64, f64)> = run
                .iter()
                .map(|&(t, swing)| {
                    wobbled(
                        reading.wobble,
                        (scale.x(t), BRAID_LINE - swing / reach * half),
                    )
                })
                .collect();
            curve(&points)
        })
        .collect()
}

/// A smooth curve through `points` (Catmull-Rom, as cubic Béziers).
fn curve(points: &[(f64, f64)]) -> String {
    let at = |i: isize| points[i.clamp(0, points.len() as isize - 1) as usize];
    let mut d = format!("M{} {}", unit(points[0].0), unit(points[0].1));
    for i in 0..points.len() as isize - 1 {
        let (p0, p1, p2, p3) = (at(i - 1), at(i), at(i + 1), at(i + 2));
        let c1 = (p1.0 + (p2.0 - p0.0) / 6.0, p1.1 + (p2.1 - p0.1) / 6.0);
        let c2 = (p2.0 - (p3.0 - p1.0) / 6.0, p2.1 - (p3.1 - p1.1) / 6.0);
        d.push_str(&format!(
            " C{} {} {} {} {} {}",
            unit(c1.0),
            unit(c1.1),
            unit(c2.0),
            unit(c2.1),
            unit(p2.0),
            unit(p2.1)
        ));
    }
    d
}

/// Each beat's interval against the next, for beats neither corrected nor in
/// low signal; beats of the stretch `from`..`to` dark, the rest faint.
pub fn poincare(reading: &Reading, practice: &str, theme: Theme, from: f64, to: f64) -> Cloud {
    let ink = practice_ink(practice, theme).css();
    let clean = |at: f64, corrected: bool| !corrected && !within(&reading.low_signal, at);
    let pairs: Vec<(f64, f64, f64)> = reading
        .beats
        .windows(2)
        .filter(|w| {
            clean(w[0].at, w[0].corrected)
                && clean(w[1].at, w[1].corrected)
                && w[1].at - w[0].at <= RUN_BREAK_SECS
        })
        .map(|w| (w[0].at, w[0].rr_ms, w[1].rr_ms))
        .collect();
    let diagonal = format!(
        r#"<path class="diagonal" d="M0 1 L1 0" fill="none" stroke="{ink}" stroke-width="0.003" stroke-opacity="0.15"/>"#
    );
    let (low, high) = bounds(pairs.iter().flat_map(|&(_, a, b)| [a, b]));
    if pairs.is_empty() {
        return Cloud {
            svg: format!(
                r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">{diagonal}</svg>"#
            ),
            range: None,
        };
    }
    let pad = ((high - low) * CLOUD_PAD).max(1.0);
    let (low, high) = (low - pad, high + pad);
    let place = |ms: f64| (ms - low) / (high - low);
    let dot = |class: &str, a: f64, b: f64, opacity: f64| {
        format!(
            r#"<circle class="{class}" cx="{:.4}" cy="{:.4}" r="{CLOUD_DOT}" fill="{ink}" fill-opacity="{opacity}"/>"#,
            place(a),
            1.0 - place(b)
        )
    };
    let in_stretch = |at: f64| at >= from && at <= to;
    let mut body = diagonal;
    for &(_, a, b) in pairs.iter().filter(|p| !in_stretch(p.0)) {
        body.push_str(&dot("beat-faint", a, b, 0.16));
    }
    for &(_, a, b) in pairs.iter().filter(|p| in_stretch(p.0)) {
        body.push_str(&dot("beat", a, b, 0.85));
    }
    Cloud {
        svg: format!(r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">{body}</svg>"#),
        range: Some((low, high)),
    }
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test -p pilgrim-pulse-core --test closely`
Expected: `20 passed`.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: 445 tests pass, clippy exits 0, wasm builds.

```bash
git add crates/pulse-core/src/closely.rs crates/pulse-core/tests/closely.rs
git commit -m "Draw the braid and the Poincaré cloud for a chosen stretch

The braid is the chosen ring unrolled: each inhale a dash, bold when in
step, and the heart woven over and under them around its own slow
average, so it crosses the dashes even while the heart settles. The
cloud plots each clean beat against the next, the stretch's beats dark.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5: Draw a practice's seal as a long exposure of its sits

**Files:**
- Create: `crates/pulse-core/src/exposure.rs`
- Modify: `crates/pulse-core/src/lib.rs` (adds `exposure`)
- Test: `crates/pulse-core/tests/exposure.rs`

**Interfaces:**
- Consumes: `Seal::drawing`, `raster::ink_map`, `practice_ink`.
- Produces: `exposure::mean_start_angle(&[Seal]) -> f64` (circular mean); `exposure::long_exposure(&[Seal], size, Theme) -> Surface`: every pixel the practice's ink with the gathered coverage as alpha; each seal laid over the others at `min(0.5, 2.2 / n)`; no seals give a fully transparent surface.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/exposure.rs`
```rust
use std::f64::consts::TAU;

use pulse_core::analysis::analyze;
use pulse_core::exposure::{long_exposure, mean_start_angle};
use pulse_core::palette::{Theme, practice_ink};
use pulse_core::raster::Surface;
use pulse_core::seal::{Seal, SealInput, start_angle};
use pulse_core::sim::simulated_session;

fn sat_at(started_at: &str) -> Seal {
    let mut input = SealInput::new(started_at, started_at, "zazen");
    input.duration = 600.0;
    Seal::build(&input)
}

fn simulated(seed: u64) -> Seal {
    let start = "2026-12-17T06:40:00+09:00";
    let session = simulated_session(seed, 1200.0, start, start, "zazen");
    Seal::build(&SealInput::from_analysis(&session, &analyze(&session)))
}

fn alphas(surface: &Surface) -> Vec<u8> {
    surface.rgba.chunks(4).map(|p| p[3]).collect()
}

#[test]
fn seals_turn_to_the_circular_mean_of_their_start_angles() {
    let seals = [
        sat_at("2026-12-16T23:50:00+09:00"),
        sat_at("2026-12-17T00:10:00+09:00"),
    ];
    let midnight = start_angle("2026-12-17T00:00:00+09:00");
    let apart = (mean_start_angle(&seals) - midnight).rem_euclid(TAU);
    assert!(apart < 1e-9 || TAU - apart < 1e-9, "{apart}");
}

#[test]
fn the_same_sit_twice_gathers_more_ink_than_once() {
    let seal = simulated(7);
    let once = alphas(&long_exposure(
        std::slice::from_ref(&seal),
        160,
        Theme::Light,
    ));
    let twice = alphas(&long_exposure(&[seal.clone(), seal], 160, Theme::Light));
    assert!(once.iter().zip(&twice).all(|(a, b)| b >= a));
    let total = |alphas: &[u8]| alphas.iter().map(|&a| u64::from(a)).sum::<u64>();
    assert!(total(&twice) > total(&once));
}

#[test]
fn the_ink_is_the_practice_ink_with_coverage_as_alpha() {
    let surface = long_exposure(&[simulated(7), simulated(11)], 160, Theme::Dark);
    assert_eq!((surface.width, surface.height), (160, 160));
    let ink = practice_ink("zazen", Theme::Dark);
    let inked: Vec<&[u8]> = surface.rgba.chunks(4).filter(|p| p[3] > 0).collect();
    assert!(!inked.is_empty());
    assert!(inked.iter().all(|p| p[..3] == [ink.0, ink.1, ink.2]));
}

#[test]
fn no_seals_leave_a_clear_surface() {
    let surface = long_exposure(&[], 32, Theme::Light);
    assert_eq!(surface.rgba.len(), 32 * 32 * 4);
    assert!(alphas(&surface).iter().all(|&a| a == 0));
}

#[test]
fn the_same_seals_give_the_same_pixels() {
    let seals = [simulated(7), simulated(11)];
    assert_eq!(
        long_exposure(&seals, 96, Theme::Light),
        long_exposure(&seals, 96, Theme::Light)
    );
}

#[test]
fn many_alike_sits_stay_just_short_of_solid_ink() {
    let seal = simulated(7);
    let many = vec![seal; 40];
    let darkest = *alphas(&long_exposure(&many, 64, Theme::Light))
        .iter()
        .max()
        .unwrap();
    assert!((200..=235).contains(&darkest), "{darkest}");
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test exposure`
Expected: FAIL to compile: `unresolved import pulse_core::exposure`.

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/exposure.rs`
```rust
//! A practice's seal: every sit of the practice drawn faintly over the others
//! and turned to one start, like a long exposure. Where the sits agree the ink
//! gathers; where they differ it spreads.

use crate::palette::{Theme, practice_ink};
use crate::raster::{Surface, ink_map};
use crate::seal::Seal;

const LAYER: f64 = 2.2;
const MAX_LAYER: f64 = 0.5;

/// Where the hour hand usually points: the circular mean of the start angles,
/// so sits on either side of midnight meet at midnight.
pub fn mean_start_angle(seals: &[Seal]) -> f64 {
    let (sin, cos) = seals.iter().fold((0.0, 0.0), |(sin, cos), seal| {
        (sin + seal.start_angle.sin(), cos + seal.start_angle.cos())
    });
    sin.atan2(cos)
}

/// The practice's ink, with each pixel's alpha the coverage gathered from all
/// the seals; no seals give a clear surface.
pub fn long_exposure(seals: &[Seal], size: usize, theme: Theme) -> Surface {
    let mut surface = Surface {
        width: size,
        height: size,
        rgba: vec![0; size * size * 4],
    };
    let Some(first) = seals.first() else {
        return surface;
    };
    let angle = mean_start_angle(seals);
    let layer = (LAYER / seals.len() as f64).min(MAX_LAYER);
    let mut untouched = vec![1.0_f64; size * size];
    for seal in seals {
        let mut turned = seal.clone();
        turned.start_angle = angle;
        let map = ink_map(&turned.drawing(), size, size);
        for y in 0..size {
            for x in 0..size {
                untouched[y * size + x] *= 1.0 - layer * f64::from(map.at(x, y));
            }
        }
    }
    let ink = practice_ink(&first.practice, theme);
    for (pixel, rest) in surface.rgba.chunks_mut(4).zip(&untouched) {
        pixel.copy_from_slice(&[ink.0, ink.1, ink.2, ((1.0 - rest) * 255.0).round() as u8]);
    }
    surface
}
```

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod analysis;
pub mod closely;
pub mod draw;
pub mod error;
pub mod exposure;
pub mod frame;
pub mod hr;
pub mod journal;
pub mod palette;
pub mod pmd;
pub mod raster;
pub mod reading;
pub mod scene;
pub mod seal;
pub mod session;
pub mod sim;
pub mod sit;
pub mod svg;
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test -p pilgrim-pulse-core --test exposure`
Expected: `6 passed`. (74 seals at 640 px take about a second in a release build; the page draws practice seals after the wall is showing.)

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: 451 tests pass, clippy exits 0, wasm builds.

```bash
git add crates/pulse-core/src/exposure.rs crates/pulse-core/src/lib.rs crates/pulse-core/tests/exposure.rs
git commit -m "Draw a practice's seal as a long exposure of its sits

Every sit of a practice drawn faintly over the others, turned to the
circular mean of their start times: ink gathers where the sits agree,
and every mark is a real breath from a real sit, so there is no
average sit to beat.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 6: Count a practice's weeks, curves and portrait in the core

**Files:**
- Create: `crates/pulse-core/src/history.rs`
- Modify: `crates/pulse-core/src/lib.rs` (adds `history`)
- Test: `crates/pulse-core/tests/history.rs`

**Interfaces:**
- Consumes: `Analysis` outputs, `Measure`, `seal::within`.
- Produces: `history::CURVE_STEPS = 40`, `CURVE_STEP_SECS = 30.0`; `history::curve(&Analysis, duration) -> Vec<Option<f64>>`; `history::Weeks { dots: Vec<Dot { started_at, value }>, line: Vec<Vec<WeekPoint { week, median, count }>>, missing: Vec<Missing { started_at, kind: Measure }> }` (camelCase JSON); `history::weeks(&[(String, Measure)]) -> Weeks`; `history::Band { median, low, high }`; `history::portrait(&[Vec<Option<f64>>]) -> Vec<Option<Band>>`.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/history.rs`
```rust
use pulse_core::analysis::summary::Measure;
use pulse_core::analysis::{GapKind, Output, analyze};
use pulse_core::history::{Band, curve, portrait, weeks};
use pulse_core::sim::simulated_session;

const START: &str = "2026-12-17T06:40:00+09:00";

fn measured(started_at: &str, value: f64) -> (String, Measure) {
    (started_at.to_string(), Measure::Measured(value))
}

#[test]
fn a_curve_is_forty_steps_of_thirty_seconds_of_heart_rate() {
    let session = simulated_session(7, 1200.0, START, START, "zazen");
    let analysis = analyze(&session);
    let steps = curve(&analysis, 1200.0);
    assert_eq!(steps.len(), 40);
    assert!(steps.iter().all(Option::is_some));
    let first: Vec<f64> = analysis
        .outputs
        .iter()
        .filter_map(|o| match *o {
            Output::HeartRate { at, bpm } if at < 30.0 => Some(bpm),
            _ => None,
        })
        .collect();
    let mean = first.iter().sum::<f64>() / first.len() as f64;
    assert!((steps[0].unwrap() - mean).abs() < 1e-9);
}

#[test]
fn a_short_sit_curve_ends_where_the_sit_does() {
    let session = simulated_session(7, 600.0, START, START, "zazen");
    let steps = curve(&analyze(&session), 600.0);
    assert!(steps[..20].iter().all(Option::is_some));
    assert!(steps[20..].iter().all(Option::is_none));
}

#[test]
fn lost_contact_and_low_signal_leave_their_steps_blank() {
    let session = simulated_session(7, 1200.0, START, START, "zazen");
    let mut analysis = analyze(&session);
    analysis.outputs.push(Output::LowSignal {
        start: 60.0,
        end: 90.0,
    });
    analysis.outputs.push(Output::Gap {
        start: 120.0,
        end: 150.0,
        kind: GapKind::Heart,
    });
    let steps = curve(&analysis, 1200.0);
    assert_eq!(steps[2], None);
    assert_eq!(steps[4], None);
    assert!(steps[3].is_some());
}

#[test]
fn each_sit_lands_in_the_week_of_its_own_local_date() {
    let found = weeks(&[
        measured("2026-12-13T23:30:00-08:00", 300.0),
        measured("2026-12-14T06:00:00+09:00", 400.0),
        measured("2026-12-22T06:00:00+09:00", 500.0),
    ]);
    let starts: Vec<&str> = found.line[0].iter().map(|w| w.week.as_str()).collect();
    assert_eq!(starts, ["2026-12-07", "2026-12-14", "2026-12-21"]);
}

#[test]
fn the_line_runs_through_weekly_medians() {
    let found = weeks(&[
        measured("2026-11-02T07:00:00+09:00", 1.0),
        measured("2026-11-04T07:00:00+09:00", 9.0),
        measured("2026-11-08T07:00:00+09:00", 2.0),
        measured("2026-11-10T07:00:00+09:00", 4.0),
    ]);
    let points: Vec<(f64, usize)> = found.line[0].iter().map(|w| (w.median, w.count)).collect();
    assert_eq!(points, [(2.0, 3), (4.0, 1)]);
    assert_eq!(found.dots.len(), 4);
}

#[test]
fn two_empty_weeks_in_a_row_break_the_line() {
    let found = weeks(&[
        measured("2026-11-02T07:00:00+09:00", 1.0),
        measured("2026-11-09T07:00:00+09:00", 1.0),
        measured("2026-11-23T07:00:00+09:00", 1.0),
        measured("2026-12-14T07:00:00+09:00", 1.0),
    ]);
    let runs: Vec<Vec<&str>> = found
        .line
        .iter()
        .map(|run| run.iter().map(|w| w.week.as_str()).collect())
        .collect();
    assert_eq!(
        runs,
        [
            vec!["2026-11-02", "2026-11-09", "2026-11-23"],
            vec!["2026-12-14"]
        ]
    );
}

#[test]
fn fewer_than_two_weeks_draw_no_line() {
    let found = weeks(&[
        measured("2026-11-02T07:00:00+09:00", 1.0),
        measured("2026-11-03T07:00:00+09:00", 2.0),
    ]);
    assert!(found.line.is_empty());
    assert_eq!(found.dots.len(), 2);
}

#[test]
fn sits_without_the_measure_are_listed_by_kind() {
    let found = weeks(&[
        measured("2026-11-02T07:00:00+09:00", 1.0),
        ("2026-11-03T07:00:00+09:00".into(), Measure::NoSettlingPoint),
        ("2026-11-04T07:00:00+09:00".into(), Measure::TooShort),
    ]);
    assert_eq!(found.dots.len(), 1);
    let kinds: Vec<Measure> = found.missing.iter().map(|m| m.kind).collect();
    assert_eq!(kinds, [Measure::NoSettlingPoint, Measure::TooShort]);
    let json = serde_json::to_string(&found).unwrap();
    assert!(json.contains(
        r#""missing":[{"startedAt":"2026-11-03T07:00:00+09:00","kind":"noSettlingPoint"}"#
    ));
    assert!(json.contains(r#""dots":[{"startedAt":"2026-11-02T07:00:00+09:00","value":1.0}]"#));
}

#[test]
fn a_portrait_step_needs_three_sits() {
    let two = vec![vec![Some(60.0)], vec![Some(62.0)]];
    assert_eq!(portrait(&two)[0], None);
    let three = vec![vec![Some(60.0)], vec![Some(62.0)], vec![Some(64.0)]];
    assert!(portrait(&three)[0].is_some());
    let blank = vec![
        vec![Some(60.0)],
        vec![None],
        vec![Some(64.0)],
        vec![Some(66.0)],
    ];
    assert_eq!(
        portrait(&blank)[0],
        Some(Band {
            median: 64.0,
            low: 62.0,
            high: 65.0
        })
    );
}

#[test]
fn the_band_is_the_median_and_the_middle_half() {
    let curves: Vec<Vec<Option<f64>>> = [60.0, 62.0, 64.0, 70.0]
        .iter()
        .map(|&v| vec![Some(v)])
        .collect();
    assert_eq!(
        portrait(&curves)[0],
        Some(Band {
            median: 63.0,
            low: 61.5,
            high: 65.5
        })
    );
}

#[test]
fn a_portrait_has_a_step_for_every_step_of_the_curves() {
    let curves = vec![vec![Some(60.0); 40]; 3];
    assert_eq!(portrait(&curves).len(), 40);
    assert!(portrait(&[]).is_empty());
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test history`
Expected: FAIL to compile: `unresolved import pulse_core::history`.

- [ ] **Step 3: Implement**

Weeks are counted from each sit's own local date with the civil-day arithmetic below, so the core needs no date library; a week starts on Monday. Percentiles interpolate linearly between closest ranks.

**File:** `crates/pulse-core/src/history.rs`
```rust
//! Numbers across sits for a practice's page: each sit's heart-rate curve over
//! its first 20 minutes, a measure week by week, and the practice's portrait.

use serde::{Deserialize, Serialize};

use crate::analysis::summary::Measure;
use crate::analysis::{Analysis, GapKind, Output};
use crate::seal::within;

pub const CURVE_STEP_SECS: f64 = 30.0;
pub const CURVE_STEPS: usize = 40;
const PORTRAIT_SITS: usize = 3;
const LINE_BREAK_DAYS: i64 = 14;

/// The mean heart rate in each 30 s of the first 20 minutes, outside low
/// signal and lost contact; blank where there is none or the sit has ended.
pub fn curve(analysis: &Analysis, duration: f64) -> Vec<Option<f64>> {
    let mut hidden = Vec::new();
    for output in &analysis.outputs {
        match *output {
            Output::LowSignal { start, end }
            | Output::Gap {
                start,
                end,
                kind: GapKind::Heart,
            } => hidden.push((start, end)),
            _ => {}
        }
    }
    let mut steps = vec![(0.0, 0usize); CURVE_STEPS];
    for output in &analysis.outputs {
        if let Output::HeartRate { at, bpm } = *output {
            let step = (at / CURVE_STEP_SECS).floor();
            if (0.0..CURVE_STEPS as f64).contains(&step) && at < duration && !within(&hidden, at) {
                let (sum, count) = &mut steps[step as usize];
                *sum += bpm;
                *count += 1;
            }
        }
    }
    steps
        .iter()
        .enumerate()
        .map(|(step, &(sum, count))| {
            (count > 0 && (step as f64) * CURVE_STEP_SECS < duration).then(|| sum / count as f64)
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Dot {
    pub started_at: String,
    pub value: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeekPoint {
    pub week: String,
    pub median: f64,
    pub count: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Missing {
    pub started_at: String,
    pub kind: Measure,
}

/// One measure of one practice over the weeks: a dot per measured sit, the
/// weekly medians as runs of a line, and the sits the measure is missing for.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Weeks {
    pub dots: Vec<Dot>,
    pub line: Vec<Vec<WeekPoint>>,
    pub missing: Vec<Missing>,
}

/// Each sit lands in the week, Monday to Sunday, of its own local date. A new
/// run of the line starts after two weeks in a row without a measured sit,
/// and there is no line until two weeks have one.
pub fn weeks(points: &[(String, Measure)]) -> Weeks {
    let mut dots = Vec::new();
    let mut missing = Vec::new();
    let mut by_week: Vec<(i64, f64)> = Vec::new();
    for (started_at, measure) in points {
        match measure.value() {
            Some(value) => {
                if let Some(day) = local_day(started_at) {
                    by_week.push((day - (day + 3).rem_euclid(7), value));
                }
                dots.push(Dot {
                    started_at: started_at.clone(),
                    value,
                });
            }
            None => missing.push(Missing {
                started_at: started_at.clone(),
                kind: *measure,
            }),
        }
    }
    by_week.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)));
    let mut medians: Vec<(i64, f64, usize)> = Vec::new();
    for chunk in by_week.chunk_by(|a, b| a.0 == b.0) {
        let values: Vec<f64> = chunk.iter().map(|&(_, v)| v).collect();
        medians.push((chunk[0].0, percentile(&values, 0.5), values.len()));
    }
    let mut line: Vec<Vec<WeekPoint>> = Vec::new();
    if medians.len() >= 2 {
        let mut previous: Option<i64> = None;
        for &(week, median, count) in &medians {
            let point = WeekPoint {
                week: civil(week),
                median,
                count,
            };
            match (previous, line.last_mut()) {
                (Some(before), Some(run)) if week - before <= LINE_BREAK_DAYS => run.push(point),
                _ => line.push(vec![point]),
            }
            previous = Some(week);
        }
    }
    Weeks {
        dots,
        line,
        missing,
    }
}

/// A moment of a practice's portrait: the median heart rate and the middle half
/// (25th to 75th percentile) of the sits there.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Band {
    pub median: f64,
    pub low: f64,
    pub high: f64,
}

/// Step by step across the curves, a band wherever at least three sits have a
/// value.
pub fn portrait(curves: &[Vec<Option<f64>>]) -> Vec<Option<Band>> {
    let steps = curves.iter().map(Vec::len).max().unwrap_or(0);
    (0..steps)
        .map(|step| {
            let mut values: Vec<f64> = curves
                .iter()
                .filter_map(|curve| curve.get(step).copied().flatten())
                .collect();
            (values.len() >= PORTRAIT_SITS).then(|| {
                values.sort_by(f64::total_cmp);
                Band {
                    median: percentile(&values, 0.5),
                    low: percentile(&values, 0.25),
                    high: percentile(&values, 0.75),
                }
            })
        })
        .collect()
}

/// Linear interpolation between closest ranks of sorted values.
fn percentile(sorted: &[f64], p: f64) -> f64 {
    let rank = (sorted.len() - 1) as f64 * p;
    let below = rank.floor() as usize;
    let above = (below + 1).min(sorted.len() - 1);
    sorted[below] + (rank - below as f64) * (sorted[above] - sorted[below])
}

/// Days since 1970-01-01 of the local date that starts `started_at`.
fn local_day(started_at: &str) -> Option<i64> {
    let number = |range: std::ops::Range<usize>| started_at.get(range)?.parse::<i64>().ok();
    let (year, month, day) = (number(0..4)?, number(5..7)?, number(8..10)?);
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let of_era = year - era * 400;
    let of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let of_era_days = of_era * 365 + of_era / 4 - of_era / 100 + of_year;
    Some(era * 146_097 + of_era_days - 719_468)
}

/// The date `days` after 1970-01-01, as YYYY-MM-DD.
fn civil(days: i64) -> String {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let of_era = z - era * 146_097;
    let year_of_era = (of_era - of_era / 1460 + of_era / 36_524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted = (5 * of_year + 2) / 153;
    let day = of_year - (153 * shifted + 2) / 5 + 1;
    let month = if shifted < 10 {
        shifted + 3
    } else {
        shifted - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}
```

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod analysis;
pub mod closely;
pub mod draw;
pub mod error;
pub mod exposure;
pub mod frame;
pub mod history;
pub mod hr;
pub mod journal;
pub mod palette;
pub mod pmd;
pub mod raster;
pub mod reading;
pub mod scene;
pub mod seal;
pub mod session;
pub mod sim;
pub mod sit;
pub mod svg;
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test -p pilgrim-pulse-core --test history`
Expected: `11 passed`.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: 462 tests pass, clippy exits 0, wasm builds.

```bash
git add crates/pulse-core/src/history.rs crates/pulse-core/src/lib.rs crates/pulse-core/tests/history.rs
git commit -m "Count a practice's weeks, curves and portrait in the core

The practice page draws its charts from numbers the core counts and
tests: each sit's first 20 minutes of heart rate, a measure's weekly
medians with the sits it is missing for, and the portrait's median and
middle half, step by step.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 7: Keep each sit's first 20 minutes in the index and list them

**Files:**
- Modify: `src/index.rs` (`Entry.curve`; `summarize_file` returns it)
- Modify: `src/open.rs` (`ListedSit.curve`)
- Test: `tests/index.rs`, `tests/open.rs`

**Interfaces:**
- Consumes: `history::curve` (Task 6).
- Produces: `index::Entry.curve: Vec<Option<f64>>`; `/api/sits` entries `{ file, summary, seal, curve }`. An index without curves fails to parse and is rebuilt, as when seals were added.

- [ ] **Step 1: Write the failing tests**

**File:** `tests/index.rs`
```rust
use std::fs;
use std::path::{Path, PathBuf};

use pulse::index::{INDEX_FILE, Index, find_sit, pending, refresh};
use pulse::store;
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::history::curve;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::Session;
use pulse_core::sim::simulated_session;
use tempfile::tempdir;

fn save_sit(dir: &Path, seed: u64, started_at: &str) -> PathBuf {
    store::save(
        dir,
        &simulated_session(seed, 120.0, started_at, started_at, "breath"),
    )
    .unwrap()
}

fn read_index(dir: &Path) -> Index {
    serde_json::from_slice(&fs::read(dir.join(INDEX_FILE)).unwrap()).unwrap()
}

fn write_index(dir: &Path, index: &Index) {
    fs::write(dir.join(INDEX_FILE), serde_json::to_vec(index).unwrap()).unwrap();
}

#[test]
fn a_missing_folder_lists_nothing_and_writes_nothing() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let listing = refresh(&sits).unwrap();
    assert!(listing.entries.is_empty());
    assert!(!sits.exists());
}

#[test]
fn new_sits_are_analyzed_and_listed_newest_first() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let files: Vec<&str> = listing.entries.iter().map(|e| e.file.as_str()).collect();
    assert_eq!(
        files,
        vec![
            "2026-12-16_0730_breath.pulse.json",
            "2026-12-15_0730_breath.pulse.json"
        ]
    );
    assert_eq!(read_index(dir.path()).sits.len(), 2);
}

#[test]
fn sits_are_listed_by_when_they_started_not_by_file_name() {
    let dir = tempdir().unwrap();
    let older = save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    fs::rename(&older, dir.path().join("kyoto-retreat.pulse.json")).unwrap();
    save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let files: Vec<&str> = listing.entries.iter().map(|e| e.file.as_str()).collect();
    assert_eq!(
        files,
        vec![
            "2026-12-16_0730_breath.pulse.json",
            "kyoto-retreat.pulse.json"
        ]
    );
}

#[test]
fn a_second_sit_in_the_same_minute_lists_first() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:05-08:00");
    save_sit(dir.path(), 2, "2026-12-16T07:30:40-08:00");
    let listing = refresh(dir.path()).unwrap();
    let files: Vec<&str> = listing.entries.iter().map(|e| e.file.as_str()).collect();
    assert_eq!(
        files,
        vec![
            "2026-12-16_0730_breath-2.pulse.json",
            "2026-12-16_0730_breath.pulse.json"
        ]
    );
}

#[test]
fn unchanged_sits_come_from_the_index() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut index = read_index(dir.path());
    index.sits[0].summary.practice = "from the cache".into();
    write_index(dir.path(), &index);
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].summary.practice, "from the cache");
}

#[test]
fn a_changed_file_is_analyzed_again() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut index = read_index(dir.path());
    index.sits[0].summary.practice = "stale".into();
    write_index(dir.path(), &index);
    let longer = simulated_session(1, 180.0, "2026-12-16T07:30:00-08:00", "x", "breath");
    fs::write(&path, longer.to_json().unwrap()).unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].summary.practice, "breath");
    assert_eq!(listing.entries[0].summary.duration_secs, 180.0);
}

#[test]
fn an_index_from_another_analysis_version_is_rebuilt() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut index = read_index(dir.path());
    index.analysis_version = 0;
    index.sits[0].summary.practice = "old analysis".into();
    write_index(dir.path(), &index);
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].summary.practice, "breath");
}

#[test]
fn deleted_sits_leave_the_index() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    fs::remove_file(path).unwrap();
    assert!(refresh(dir.path()).unwrap().entries.is_empty());
    assert!(read_index(dir.path()).sits.is_empty());
}

#[test]
fn an_unreadable_sit_is_reported_and_the_rest_still_list() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    fs::write(
        dir.path().join("2026-12-17_0730_broken.pulse.json"),
        "not json",
    )
    .unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries.len(), 1);
    assert_eq!(listing.problems.len(), 1);
    assert!(listing.problems[0].starts_with("2026-12-17_0730_broken.pulse.json: "));
}

#[test]
fn sits_can_be_found_by_last_name_or_path() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    let newest = save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(find_sit("last", dir.path(), &listing).unwrap(), newest);
    assert_eq!(
        find_sit("2026-12-16_0730_breath", dir.path(), &listing).unwrap(),
        newest
    );
    assert_eq!(
        find_sit(newest.to_str().unwrap(), dir.path(), &listing).unwrap(),
        newest
    );
    assert!(find_sit("nope", dir.path(), &listing).is_err());
}

#[test]
fn last_with_no_sits_says_so() {
    let dir = tempdir().unwrap();
    let listing = refresh(dir.path()).unwrap();
    let err = find_sit("last", dir.path(), &listing).unwrap_err();
    assert!(err.to_string().contains("no sits yet"));
}

#[test]
fn every_entry_carries_the_seal_its_session_draws() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 3, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let session = Session::from_json(&fs::read(path).unwrap()).unwrap();
    let drawn = Seal::build(&SealInput::from_analysis(&session, &analyze(&session)));
    assert_eq!(listing.entries[0].seal, drawn);
    assert_eq!(read_index(dir.path()).sits[0].seal, drawn);
}

#[test]
fn an_index_from_before_seals_is_rebuilt_with_them() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut old: serde_json::Value =
        serde_json::from_slice(&fs::read(dir.path().join(INDEX_FILE)).unwrap()).unwrap();
    old["analysisVersion"] = 1.into();
    for sit in old["sits"].as_array_mut().unwrap() {
        sit.as_object_mut().unwrap().remove("seal");
    }
    fs::write(dir.path().join(INDEX_FILE), old.to_string()).unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert!(!listing.entries[0].seal.marks.is_empty());
    assert_eq!(read_index(dir.path()).analysis_version, 2);
}

#[test]
fn every_entry_carries_its_first_twenty_minutes() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 3, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let session = Session::from_json(&fs::read(path).unwrap()).unwrap();
    let expected = curve(&analyze(&session), session_duration(&session));
    assert_eq!(expected.len(), 40);
    assert_eq!(listing.entries[0].curve, expected);
    assert_eq!(read_index(dir.path()).sits[0].curve, expected);
}

#[test]
fn an_index_from_before_curves_is_rebuilt_with_them() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut old: serde_json::Value =
        serde_json::from_slice(&fs::read(dir.path().join(INDEX_FILE)).unwrap()).unwrap();
    for sit in old["sits"].as_array_mut().unwrap() {
        sit.as_object_mut().unwrap().remove("curve");
    }
    fs::write(dir.path().join(INDEX_FILE), old.to_string()).unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].curve.len(), 40);
    assert_eq!(read_index(dir.path()).sits[0].curve.len(), 40);
}

#[test]
fn pending_counts_the_sits_a_refresh_will_read() {
    let dir = tempdir().unwrap();
    assert_eq!(pending(&dir.path().join("missing")).unwrap(), 0);
    let path = save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    assert_eq!(pending(dir.path()).unwrap(), 2);
    refresh(dir.path()).unwrap();
    assert_eq!(pending(dir.path()).unwrap(), 0);
    let longer = simulated_session(1, 180.0, "2026-12-15T07:30:00-08:00", "x", "breath");
    fs::write(&path, longer.to_json().unwrap()).unwrap();
    assert_eq!(pending(dir.path()).unwrap(), 1);
}

#[test]
fn refreshes_running_at_once_all_succeed() {
    let dir = tempdir().unwrap();
    for (seed, day) in [(1, 14), (2, 15), (3, 16)] {
        save_sit(dir.path(), seed, &format!("2026-12-{day}T07:30:00-08:00"));
    }
    for _ in 0..10 {
        let _ = fs::remove_file(dir.path().join(INDEX_FILE));
        let failures: Vec<String> = std::thread::scope(|scope| {
            let runs: Vec<_> = (0..8)
                .map(|_| scope.spawn(|| refresh(dir.path())))
                .collect();
            runs.into_iter()
                .filter_map(|run| run.join().unwrap().err().map(|err| format!("{err:#}")))
                .collect()
        });
        assert!(failures.is_empty(), "{failures:?}");
    }
    assert_eq!(read_index(dir.path()).sits.len(), 3);
}

#[test]
fn an_unchanged_folder_is_not_rewritten() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let index = dir.path().join(INDEX_FILE);
    let before = fs::metadata(&index).unwrap().modified().unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    refresh(dir.path()).unwrap();
    assert_eq!(fs::metadata(&index).unwrap().modified().unwrap(), before);
}
```

**File:** `tests/open.rs`
```rust
use std::borrow::Cow;
use std::fs;
use std::path::Path;
use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, Response, StatusCode};
use http_body_util::BodyExt;
use pulse::open::{Asset, Assets, CSP, Dashboard, new_token, router};
use pulse::store::save;
use pulse_core::sim::simulated_session;
use serde_json::Value;
use tempfile::{TempDir, tempdir};
use tower::ServiceExt;

const TOKEN: &str = "launch-token";
const HOST: &str = "127.0.0.1:4321";
const NAME: &str = "2026-12-16_0730_breath.pulse.json";

struct Files;

impl Assets for Files {
    fn get(&self, path: &str) -> Option<Asset> {
        let (bytes, mime): (&'static [u8], &str) = match path {
            "index.html" => (b"<!doctype html><title>pulse</title>", "text/html"),
            "pulse_wasm_bg.wasm" => (b"\0asm", "application/wasm"),
            _ => return None,
        };
        Some(Asset {
            bytes: Cow::Borrowed(bytes),
            mime: mime.to_string(),
        })
    }

    fn is_empty(&self) -> bool {
        false
    }
}

fn dashboard(dir: &Path) -> Arc<Dashboard> {
    Arc::new(Dashboard {
        sits: dir.join("sits"),
        trash: dir.join("trash"),
        token: TOKEN.to_string(),
        port: 4321,
        assets: Box::new(Files),
    })
}

fn with_sit() -> (TempDir, Arc<Dashboard>) {
    let dir = tempdir().unwrap();
    let start = "2026-12-16T07:30:00-08:00";
    save(
        &dir.path().join("sits"),
        &simulated_session(1, 120.0, start, start, "breath"),
    )
    .unwrap();
    let served = dashboard(dir.path());
    (dir, served)
}

async fn send(
    served: &Arc<Dashboard>,
    method: &str,
    uri: &str,
    host: Option<&str>,
    token: Option<&str>,
) -> Response<Body> {
    let mut request = Request::builder().method(method).uri(uri);
    if let Some(host) = host {
        request = request.header("host", host);
    }
    if let Some(token) = token {
        request = request.header("x-pulse-token", token);
    }
    router(served.clone())
        .oneshot(request.body(Body::empty()).unwrap())
        .await
        .unwrap()
}

async fn api(served: &Arc<Dashboard>, method: &str, uri: &str) -> Response<Body> {
    send(served, method, uri, Some(HOST), Some(TOKEN)).await
}

async fn json(response: Response<Body>) -> Value {
    serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes()).unwrap()
}

#[tokio::test]
async fn the_api_needs_the_launch_token() {
    let (_dir, served) = with_sit();
    let missing = send(&served, "GET", "/api/sits", Some(HOST), None).await;
    assert_eq!(missing.status(), StatusCode::UNAUTHORIZED);
    let wrong = send(
        &served,
        "GET",
        "/api/sits",
        Some(HOST),
        Some("launch-tokeN"),
    )
    .await;
    assert_eq!(wrong.status(), StatusCode::UNAUTHORIZED);
    let longer = send(
        &served,
        "GET",
        "/api/sits",
        Some(HOST),
        Some("launch-token!"),
    )
    .await;
    assert_eq!(longer.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        api(&served, "GET", "/api/sits").await.status(),
        StatusCode::OK
    );
}

#[tokio::test]
async fn requests_for_any_other_host_are_refused() {
    let (_dir, served) = with_sit();
    for host in [
        Some("evil.example:4321"),
        Some("127.0.0.1:9999"),
        Some("localhost.evil.example:4321"),
        Some("127.0.0.1"),
        None,
    ] {
        for uri in ["/", "/api/sits"] {
            let response = send(&served, "GET", uri, host, Some(TOKEN)).await;
            assert_eq!(response.status(), StatusCode::FORBIDDEN, "{host:?} {uri}");
        }
    }
    for host in ["127.0.0.1:4321", "localhost:4321"] {
        let response = send(&served, "GET", "/api/sits", Some(host), Some(TOKEN)).await;
        assert_eq!(response.status(), StatusCode::OK, "{host}");
    }
}

#[tokio::test]
async fn the_list_carries_each_sits_summary_seal_and_curve() {
    let (_dir, served) = with_sit();
    let listed = json(api(&served, "GET", "/api/sits").await).await;
    assert_eq!(listed["sits"][0]["file"], NAME);
    assert_eq!(listed["sits"][0]["summary"]["practice"], "breath");
    assert!(listed["sits"][0]["seal"]["guides"].is_array());
    assert_eq!(listed["sits"][0]["curve"].as_array().unwrap().len(), 40);
    assert_eq!(listed["problems"], serde_json::json!([]));
}

#[tokio::test]
async fn a_sit_is_served_only_by_a_name_in_the_list() {
    let (dir, served) = with_sit();
    fs::write(dir.path().join("outside.pulse.json"), b"{}").unwrap();
    let response = api(&served, "GET", &format!("/api/sits/{NAME}")).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["content-type"], "application/json");
    let body = response.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(
        body.as_ref(),
        fs::read(dir.path().join("sits").join(NAME)).unwrap()
    );
    for uri in [
        "/api/sits/..%2Foutside.pulse.json",
        "/api/sits/%2e%2e",
        "/api/sits/missing.pulse.json",
        "/api/sits/a%5Cb.pulse.json",
        "/api/sits/index.json",
    ] {
        assert_eq!(
            api(&served, "GET", uri).await.status(),
            StatusCode::NOT_FOUND,
            "{uri}"
        );
    }
}

#[tokio::test]
async fn a_sit_moves_to_the_trash_and_back() {
    let (dir, served) = with_sit();
    let trashed = api(&served, "POST", &format!("/api/sits/{NAME}/trash")).await;
    assert_eq!(trashed.status(), StatusCode::OK);
    assert_eq!(json(trashed).await["trashed"], NAME);
    assert!(dir.path().join("trash").join(NAME).is_file());
    let listed = json(api(&served, "GET", "/api/sits").await).await;
    assert_eq!(listed["sits"], serde_json::json!([]));
    let restored = api(&served, "POST", &format!("/api/trash/{NAME}/restore")).await;
    assert_eq!(restored.status(), StatusCode::OK);
    assert_eq!(json(restored).await["restored"], NAME);
    assert!(dir.path().join("sits").join(NAME).is_file());
}

#[tokio::test]
async fn only_listed_names_can_be_trashed_or_restored() {
    let (dir, served) = with_sit();
    fs::write(dir.path().join("outside.pulse.json"), b"{}").unwrap();
    for uri in [
        "/api/sits/missing.pulse.json/trash",
        "/api/sits/..%2Foutside.pulse.json/trash",
        "/api/trash/..%2Foutside.pulse.json/restore",
        &format!("/api/trash/{NAME}/restore"),
    ] {
        assert_eq!(
            api(&served, "POST", uri).await.status(),
            StatusCode::NOT_FOUND,
            "{uri}"
        );
    }
    assert!(dir.path().join("outside.pulse.json").is_file());
    assert!(dir.path().join("sits").join(NAME).is_file());
}

#[tokio::test]
async fn every_response_is_locked_down_and_grants_no_cross_site_access() {
    let (_dir, served) = with_sit();
    for (uri, token) in [("/", None), ("/api/sits", Some(TOKEN)), ("/api/sits", None)] {
        let response = send(&served, "GET", uri, Some(HOST), token).await;
        let headers = response.headers();
        assert_eq!(headers["content-security-policy"], CSP, "{uri}");
        assert_eq!(headers["x-content-type-options"], "nosniff");
        assert_eq!(headers["referrer-policy"], "no-referrer");
        assert!(
            headers
                .keys()
                .all(|name| !name.as_str().starts_with("access-control-")),
            "{uri}"
        );
    }
    let listed = api(&served, "GET", "/api/sits").await;
    assert_eq!(listed.headers()["cache-control"], "no-store");
    let preflight = send(&served, "OPTIONS", "/api/sits", Some(HOST), None).await;
    assert!(!preflight.status().is_success());
}

#[tokio::test]
async fn the_app_is_served_from_its_built_files() {
    let (_dir, served) = with_sit();
    let page = send(&served, "GET", "/", Some(HOST), None).await;
    assert_eq!(page.status(), StatusCode::OK);
    assert_eq!(page.headers()["content-type"], "text/html");
    let wasm = send(&served, "GET", "/pulse_wasm_bg.wasm", Some(HOST), None).await;
    assert_eq!(wasm.headers()["content-type"], "application/wasm");
    let missing = send(&served, "GET", "/missing.js", Some(HOST), None).await;
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    let posted = send(&served, "POST", "/", Some(HOST), None).await;
    assert_eq!(posted.status(), StatusCode::NOT_FOUND);
}

#[test]
fn each_launch_gets_a_fresh_256_bit_token() {
    let (a, b) = (new_token().unwrap(), new_token().unwrap());
    assert_eq!(a.len(), 64);
    assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
    assert_ne!(a, b);
}

#[tokio::test]
async fn a_file_copied_in_by_hand_opens_and_moves_like_any_other() {
    let (dir, served) = with_sit();
    let copy = "2026-12-16_0730_breath copy #2.pulse.json";
    fs::copy(
        dir.path().join("sits").join(NAME),
        dir.path().join("sits").join(copy),
    )
    .unwrap();
    let escaped = "2026-12-16_0730_breath%20copy%20%232.pulse.json";
    let opened = api(&served, "GET", &format!("/api/sits/{escaped}")).await;
    assert_eq!(opened.status(), StatusCode::OK);
    let trashed = api(&served, "POST", &format!("/api/sits/{escaped}/trash")).await;
    assert_eq!(json(trashed).await["trashed"], copy);
    let restored = api(&served, "POST", &format!("/api/trash/{escaped}/restore")).await;
    assert_eq!(json(restored).await["restored"], copy);
}

#[tokio::test]
async fn a_sits_folder_that_cannot_be_read_is_explained() {
    let dir = tempdir().unwrap();
    fs::write(dir.path().join("sits"), b"not a folder").unwrap();
    let served = dashboard(dir.path());
    let response = api(&served, "GET", "/api/sits").await;
    assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let said = json(response).await;
    assert!(
        said["error"].as_str().unwrap().contains("couldn't list"),
        "{said}"
    );
}

#[tokio::test]
async fn deleting_twice_moves_the_sit_once() {
    let (dir, served) = with_sit();
    let first = api(&served, "POST", &format!("/api/sits/{NAME}/trash")).await;
    assert_eq!(first.status(), StatusCode::OK);
    let second = api(&served, "POST", &format!("/api/sits/{NAME}/trash")).await;
    assert_eq!(second.status(), StatusCode::NOT_FOUND);
    assert_eq!(fs::read_dir(dir.path().join("trash")).unwrap().count(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn requests_arriving_together_all_succeed() {
    let (dir, served) = with_sit();
    let start = "2026-12-15T07:30:00-08:00";
    save(
        &dir.path().join("sits"),
        &simulated_session(2, 120.0, start, start, "metta"),
    )
    .unwrap();
    for _ in 0..5 {
        let _ = fs::remove_file(dir.path().join("sits").join("index.json"));
        let calls: Vec<_> = (0..12)
            .map(|i| {
                let served = served.clone();
                tokio::spawn(async move {
                    let uri = if i % 2 == 0 {
                        "/api/sits".to_string()
                    } else {
                        format!("/api/sits/{NAME}")
                    };
                    api(&served, "GET", &uri).await.status()
                })
            })
            .collect();
        for call in calls {
            assert_eq!(call.await.unwrap(), StatusCode::OK);
        }
    }
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test index --test open`
Expected: FAIL to compile: `no field curve on type pulse::index::Entry`.

- [ ] **Step 3: Implement**

**File:** `src/index.rs`
```rust
//! The summary cache in the sits folder: each sit's summary, seal and first
//! 20 minutes of heart rate, so lists, the seal wall and the practice pages
//! never reopen session files. It's rebuilt from the session
//! files whenever it's missing, stale, or from an older analysis version.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

use anyhow::{Context, Result, bail};
use pulse_core::analysis::summary::{ANALYSIS_VERSION, Summary};
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::history::curve;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::Session;
use serde::{Deserialize, Serialize};

pub const INDEX_FILE: &str = "index.json";
pub const SESSION_SUFFIX: &str = ".pulse.json";

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Index {
    pub analysis_version: u32,
    pub sits: Vec<Entry>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub file: String,
    pub size: u64,
    pub modified_secs: u64,
    pub summary: Summary,
    pub seal: Seal,
    pub curve: Vec<Option<f64>>,
}

#[derive(Debug, Default)]
pub struct Listing {
    pub entries: Vec<Entry>,
    pub problems: Vec<String>,
}

pub fn refresh(sits_dir: &Path) -> Result<Listing> {
    let Some(files) = session_files(sits_dir)? else {
        return Ok(Listing::default());
    };
    let index_path = sits_dir.join(INDEX_FILE);
    let previous = read_index(&index_path);
    let mut listing = Listing::default();
    let mut analyzed = 0;
    for (file, size, modified_secs) in files {
        if let Some(entry) = cached(&previous, &file, size, modified_secs) {
            listing.entries.push(entry.clone());
            continue;
        }
        match summarize_file(&sits_dir.join(&file)) {
            Ok((summary, seal, curve)) => {
                analyzed += 1;
                listing.entries.push(Entry {
                    file,
                    size,
                    modified_secs,
                    summary,
                    seal,
                    curve,
                });
            }
            Err(err) => listing.problems.push(format!("{file}: {err:#}")),
        }
    }
    listing.entries.sort_by(|a, b| {
        b.summary
            .started_at
            .cmp(&a.summary.started_at)
            .then_with(|| b.file.cmp(&a.file))
    });
    let unchanged = analyzed == 0
        && previous.analysis_version == ANALYSIS_VERSION
        && previous.sits.len() == listing.entries.len();
    if unchanged {
        return Ok(listing);
    }
    write_index(
        &index_path,
        &Index {
            analysis_version: ANALYSIS_VERSION,
            sits: listing.entries.clone(),
        },
    )?;
    Ok(listing)
}

/// How many sits the next refresh will have to read and analyze.
pub fn pending(sits_dir: &Path) -> Result<usize> {
    let Some(files) = session_files(sits_dir)? else {
        return Ok(0);
    };
    let previous = read_index(&sits_dir.join(INDEX_FILE));
    Ok(files
        .iter()
        .filter(|(file, size, modified_secs)| {
            cached(&previous, file, *size, *modified_secs).is_none()
        })
        .count())
}

fn cached<'a>(index: &'a Index, file: &str, size: u64, modified_secs: u64) -> Option<&'a Entry> {
    index
        .sits
        .iter()
        .find(|e| e.file == file && e.size == size && e.modified_secs == modified_secs)
}

pub fn find_sit(which: &str, sits_dir: &Path, listing: &Listing) -> Result<PathBuf> {
    if which == "last" {
        return listing
            .entries
            .first()
            .map(|entry| sits_dir.join(&entry.file))
            .context("no sits yet. record one with `pulse sit`.");
    }
    let candidates = [
        PathBuf::from(which),
        sits_dir.join(which),
        sits_dir.join(format!("{which}{SESSION_SUFFIX}")),
    ];
    match candidates.into_iter().find(|path| path.is_file()) {
        Some(path) => Ok(path),
        None => bail!(
            "couldn't find a sit called {which:?} in {}",
            sits_dir.display()
        ),
    }
}

fn summarize_file(path: &Path) -> Result<(Summary, Seal, Vec<Option<f64>>)> {
    let bytes = fs::read(path).with_context(|| format!("couldn't read {}", path.display()))?;
    let session = Session::from_json(&bytes)?;
    let analysis = analyze(&session);
    let duration = session_duration(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let curve = curve(&analysis, duration);
    let summary = Summary::new(&session, analysis.measures, duration);
    Ok((summary, seal, curve))
}

fn session_files(dir: &Path) -> Result<Option<Vec<(String, u64, u64)>>> {
    let listing = match fs::read_dir(dir) {
        Ok(listing) => listing,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(err).with_context(|| format!("couldn't list {}", dir.display())),
    };
    let mut files = Vec::new();
    for entry in listing {
        let entry = entry.with_context(|| format!("couldn't list {}", dir.display()))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || !name.ends_with(SESSION_SUFFIX) {
            continue;
        }
        let meta = entry
            .metadata()
            .with_context(|| format!("couldn't inspect {name}"))?;
        let modified_secs = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_secs());
        files.push((name, meta.len(), modified_secs));
    }
    files.sort();
    Ok(Some(files))
}

fn read_index(path: &Path) -> Index {
    fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Index>(&bytes).ok())
        .filter(|index| index.analysis_version == ANALYSIS_VERSION)
        .unwrap_or_default()
}

/// Each write goes through its own temporary file, so refreshes running at
/// once (two tabs, or `pulse summary` beside `pulse open`) never collide.
fn write_index(path: &Path, index: &Index) -> Result<()> {
    static WRITES: AtomicU64 = AtomicU64::new(0);
    let temp = path.with_file_name(format!(
        ".{INDEX_FILE}.{}.{}.tmp",
        std::process::id(),
        WRITES.fetch_add(1, Ordering::Relaxed)
    ));
    let bytes = serde_json::to_vec(index).context("couldn't serialize the summary index")?;
    fs::write(&temp, bytes).with_context(|| format!("couldn't write {}", temp.display()))?;
    fs::rename(&temp, path).with_context(|| format!("couldn't replace {}", path.display()))
}
```

**File:** `src/open.rs`
```rust
//! The dashboard behind `pulse open`: the web app built into the binary and a
//! small API over the sits folder, for 127.0.0.1 only. Every request must name
//! this server's own host and port, and every API call must carry the token
//! printed at launch.

use std::borrow::Cow;
use std::future::Future;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::{Context, Result, bail};
use axum::Router;
use axum::body::Body;
use axum::extract::{Path as UrlPath, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use pulse_core::analysis::summary::Summary;
use pulse_core::seal::Seal;
use serde::Serialize;
use serde_json::json;
use tokio::net::TcpListener;

use crate::index;
use crate::store;

pub const CSP: &str = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; \
style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; \
connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
pub const TOKEN_HEADER: &str = "x-pulse-token";
const ANNOUNCE_OVER: usize = 5;
const NO_DASHBOARD: &str = "this pulse was built without its dashboard. \
Build it with `npm run build` in web/, then rebuild pulse.";

pub struct Asset {
    pub bytes: Cow<'static, [u8]>,
    pub mime: String,
}

pub trait Assets: Send + Sync {
    fn get(&self, path: &str) -> Option<Asset>;
    fn is_empty(&self) -> bool;
}

#[derive(rust_embed::Embed)]
#[folder = "web/dist/"]
#[allow_missing = true]
struct Dist;

/// The web app as built into this binary from `web/dist`.
pub struct Built;

impl Assets for Built {
    fn get(&self, path: &str) -> Option<Asset> {
        Dist::get(path).map(|file| Asset {
            mime: file.metadata.mimetype().to_string(),
            bytes: file.data,
        })
    }

    fn is_empty(&self) -> bool {
        Dist::iter().next().is_none()
    }
}

pub struct Dashboard {
    pub sits: PathBuf,
    pub trash: PathBuf,
    pub token: String,
    pub port: u16,
    pub assets: Box<dyn Assets>,
}

impl Dashboard {
    fn serves(&self, host: &str) -> bool {
        host == format!("127.0.0.1:{}", self.port) || host == format!("localhost:{}", self.port)
    }

    fn admits(&self, headers: &HeaderMap) -> bool {
        headers
            .get(TOKEN_HEADER)
            .is_some_and(|token| same(token.as_bytes(), self.token.as_bytes()))
    }
}

/// Opens an address in a browser; `pulse open` uses the system's default.
pub type Browser<'a> = &'a dyn Fn(&str) -> io::Result<()>;

pub struct Started {
    pub url: String,
    pub port: u16,
    listener: TcpListener,
    dashboard: Arc<Dashboard>,
}

/// Brings the index up to date, binds a free port on 127.0.0.1, prints the
/// address with its token, and opens the browser there when asked.
pub async fn start(
    sits: &Path,
    trash: &Path,
    assets: Box<dyn Assets>,
    out: &mut dyn Write,
    browser: Option<Browser<'_>>,
) -> Result<Started> {
    if assets.is_empty() {
        bail!(NO_DASHBOARD);
    }
    let waiting = index::pending(sits)?;
    if waiting > ANNOUNCE_OVER {
        writeln!(out, "reading {waiting} sits…")?;
    }
    index::refresh(sits)?;
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .context("couldn't start the dashboard")?;
    let port = listener.local_addr()?.port();
    let token = new_token()?;
    let url = format!("http://127.0.0.1:{port}/#token={token}");
    writeln!(out, "pulse is open at {url} · ctrl-c to close")?;
    if let Some(open) = browser
        && open(&url).is_err()
    {
        writeln!(out, "couldn't open a browser; open the address above")?;
    }
    Ok(Started {
        url,
        port,
        listener,
        dashboard: Arc::new(Dashboard {
            sits: sits.to_path_buf(),
            trash: trash.to_path_buf(),
            token,
            port,
            assets,
        }),
    })
}

pub async fn serve(
    started: Started,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> Result<()> {
    axum::serve(started.listener, router(started.dashboard))
        .with_graceful_shutdown(shutdown)
        .await
        .context("the dashboard stopped")
}

pub fn new_token() -> Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|err| anyhow::anyhow!("couldn't make a token: {err}"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn router(dashboard: Arc<Dashboard>) -> Router {
    Router::new()
        .route("/api/sits", get(list))
        .route("/api/sits/{file}", get(sit))
        .route("/api/sits/{file}/trash", post(trash))
        .route("/api/trash/{name}/restore", post(restore))
        .fallback(asset)
        .layer(middleware::from_fn_with_state(dashboard.clone(), guard))
        .with_state(dashboard)
}

async fn guard(State(dashboard): State<Arc<Dashboard>>, request: Request, next: Next) -> Response {
    let api = request.uri().path().starts_with("/api/");
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|host| host.to_str().ok());
    let response = if !host.is_some_and(|host| dashboard.serves(host)) {
        problem(StatusCode::FORBIDDEN, "this address isn't served here")
    } else if api && !dashboard.admits(request.headers()) {
        problem(
            StatusCode::UNAUTHORIZED,
            "this page's key no longer works. Run `pulse open` again.",
        )
    } else {
        next.run(request).await
    };
    locked_down(response, api)
}

fn locked_down(mut response: Response, api: bool) -> Response {
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(CSP),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    if api {
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    response
}

#[derive(Serialize)]
struct Listed<'a> {
    sits: Vec<ListedSit<'a>>,
    problems: &'a [String],
}

#[derive(Serialize)]
struct ListedSit<'a> {
    file: &'a str,
    summary: &'a Summary,
    seal: &'a Seal,
    curve: &'a [Option<f64>],
}

async fn list(State(dashboard): State<Arc<Dashboard>>) -> Response {
    match index::refresh(&dashboard.sits) {
        Ok(listing) => axum::Json(Listed {
            sits: listing
                .entries
                .iter()
                .map(|entry| ListedSit {
                    file: &entry.file,
                    summary: &entry.summary,
                    seal: &entry.seal,
                    curve: &entry.curve,
                })
                .collect(),
            problems: &listing.problems,
        })
        .into_response(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn sit(State(dashboard): State<Arc<Dashboard>>, UrlPath(file): UrlPath<String>) -> Response {
    match listed(&dashboard, &file) {
        Ok(true) => match std::fs::read(dashboard.sits.join(&file))
            .with_context(|| format!("couldn't read {file}"))
        {
            Ok(bytes) => ([(header::CONTENT_TYPE, "application/json")], bytes).into_response(),
            Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        },
        Ok(false) => not_found(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn trash(
    State(dashboard): State<Arc<Dashboard>>,
    UrlPath(file): UrlPath<String>,
) -> Response {
    match listed(&dashboard, &file) {
        Ok(true) => match store::trash(&dashboard.sits, &dashboard.trash, &file) {
            Ok(name) => axum::Json(json!({ "trashed": name })).into_response(),
            Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        },
        Ok(false) => not_found(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn restore(
    State(dashboard): State<Arc<Dashboard>>,
    UrlPath(name): UrlPath<String>,
) -> Response {
    let in_trash = match store::trashed(&dashboard.trash) {
        Ok(names) => names.contains(&name),
        Err(err) => return problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    };
    if !in_trash {
        return not_found();
    }
    match store::restore(&dashboard.trash, &dashboard.sits, &name) {
        Ok(file) => axum::Json(json!({ "restored": file })).into_response(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn asset(State(dashboard): State<Arc<Dashboard>>, method: Method, uri: Uri) -> Response {
    if method != Method::GET {
        return not_found();
    }
    let path = match uri.path().trim_start_matches('/') {
        "" => "index.html",
        path => path,
    };
    match dashboard.assets.get(path) {
        Some(asset) => (
            [(header::CONTENT_TYPE, asset.mime)],
            Body::from(asset.bytes.into_owned()),
        )
            .into_response(),
        None => not_found(),
    }
}

fn listed(dashboard: &Dashboard, file: &str) -> Result<bool> {
    let listing = index::refresh(&dashboard.sits)?;
    Ok(listing.entries.iter().any(|entry| entry.file == file))
}

fn not_found() -> Response {
    problem(StatusCode::NOT_FOUND, "not here")
}

fn problem(status: StatusCode, message: &str) -> Response {
    (status, axum::Json(json!({ "error": message }))).into_response()
}

fn same(given: &[u8], expected: &[u8]) -> bool {
    given.len() == expected.len()
        && given
            .iter()
            .zip(expected)
            .fold(0u8, |differs, (a, b)| differs | (a ^ b))
            == 0
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test --test index --test open --test open_launch`
Expected: `18 passed` for index, `13 passed` for open, open_launch passes.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: 464 tests pass, clippy exits 0.

```bash
git add src/index.rs src/open.rs tests/index.rs tests/open.rs
git commit -m "Keep each sit's first 20 minutes in the index and list them

The practice portraits compare every sit's opening heart rate, and a
sit file is megabytes, so the index keeps 40 numbers per sit. Indexes
from before are rebuilt once.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 8: Give the browser the close readings, practice seals and history

**Files:**
- Modify: `crates/pulse-wasm/src/lib.rs`
- Test: `crates/pulse-wasm/tests/facade.rs`

**Interfaces:**
- Consumes: Tasks 1–6.
- Produces (plain functions, each wrapped by an export): `open` adds `rings` and `reading`; `ink_scroll_picture(reading_json, practice, theme)` → `inkScrollSvg`; `braid_picture(reading_json, practice, theme, from, to)` → `braidSvg`; `poincare_picture(…)` → `poincareSvg`; `practice_seal(seals_json, size, theme) -> Vec<u8>` → `practiceSeal` (`Uint8Array`; size 1 to 2048); `practice_weeks(points_json)` → `practiceWeeks`, points `[[startedAt, measure], …]`; `practice_portrait(curves_json)` → `practicePortrait`; `practice_ink(practice, theme)` → `practiceInk` (CSS color). Errors: `couldn't read the reading: …`, `couldn't read the seals: …`, `couldn't read the weeks: …`, `couldn't read the curves: …`, `unknown theme "…"; use light or dark`, `a practice seal is 1 to 2048 pixels across`.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-wasm/tests/facade.rs`
```rust
use pulse_core::analysis::analyze;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::sim::simulated_session;
use pulse_wasm::{
    braid_picture, hanko, ink_scroll_picture, open, plotter, poincare_picture, practice_ink,
    practice_portrait, practice_seal, practice_weeks, seal_picture,
};
use serde_json::Value;

const START: &str = "2026-12-17T06:40:00+09:00";

fn session_json() -> String {
    let mut session = simulated_session(7, 600.0, START, START, "zazen");
    session.note = Some("rain on the roof".to_string());
    String::from_utf8(session.to_json().unwrap()).unwrap()
}

fn seal_json() -> String {
    let session = simulated_session(7, 600.0, START, START, "zazen");
    let seal = Seal::build(&SealInput::from_analysis(&session, &analyze(&session)));
    serde_json::to_string(&seal).unwrap()
}

#[test]
fn opening_a_sit_gives_its_summary_rows_seal_and_legend() {
    let opened: Value = serde_json::from_str(&open(&session_json()).unwrap()).unwrap();
    assert_eq!(opened["summary"]["practice"], "zazen");
    assert_eq!(opened["summary"]["startedAt"], START);
    assert_eq!(opened["rows"][1]["label"], "settling time");
    assert_eq!(opened["seal"]["caption"]["note"], "rain on the roof");
    assert!(!opened["seal"]["marks"].as_array().unwrap().is_empty());
    assert_eq!(opened["legend"]["radius"], 0.494);
}

#[test]
fn a_file_that_is_not_a_sit_says_why() {
    assert!(open("{").unwrap_err().contains("couldn't read the session"));
    let newer = session_json().replacen("\"version\":1", "\"version\":99", 1);
    assert_eq!(
        open(&newer).unwrap_err(),
        "made by a newer pulse; update to open it"
    );
}

#[test]
fn a_seal_from_the_index_draws_for_each_theme() {
    let dark = seal_picture(&seal_json(), "dark").unwrap();
    let light = seal_picture(&seal_json(), "light").unwrap();
    assert!(dark.starts_with("<svg") && light.starts_with("<svg"));
    assert_ne!(dark, light);
    assert_eq!(
        seal_picture(&seal_json(), "sepia").unwrap_err(),
        "unknown theme \"sepia\"; use light or dark"
    );
    assert!(
        seal_picture("[]", "dark")
            .unwrap_err()
            .contains("couldn't read the seal")
    );
}

#[test]
fn a_seal_draws_for_the_plotter_and_as_a_hanko() {
    assert!(plotter(&seal_json()).unwrap().contains(r#"width="150mm""#));
    assert!(hanko(&seal_json()).unwrap().contains("#c8372d"));
}

fn reading_json() -> String {
    let opened: Value = serde_json::from_str(&open(&session_json()).unwrap()).unwrap();
    opened["reading"].to_string()
}

#[test]
fn opening_a_sit_also_gives_its_rings_and_its_reading() {
    let opened: Value = serde_json::from_str(&open(&session_json()).unwrap()).unwrap();
    let rings = opened["rings"].as_array().unwrap();
    assert_eq!(rings.len(), 2);
    assert_eq!(rings[1]["from"], 300.0);
    assert_eq!(rings[1]["to"], 600.0);
    assert!(rings[0]["reach"].as_f64().unwrap() > 0.0);
    assert_eq!(opened["reading"]["ringSecs"], 300.0);
    assert!(!opened["reading"]["breaths"].as_array().unwrap().is_empty());
}

#[test]
fn the_close_readings_draw_from_a_reading() {
    let reading = reading_json();
    let scroll: Value =
        serde_json::from_str(&ink_scroll_picture(&reading, "zazen", "light").unwrap()).unwrap();
    assert!(scroll["svg"].as_str().unwrap().starts_with("<svg"));
    assert_eq!(scroll["scale"]["to"], 600.0);
    let braid: Value =
        serde_json::from_str(&braid_picture(&reading, "zazen", "dark", 0.0, 90.0).unwrap())
            .unwrap();
    assert_eq!(braid["scale"]["right"], 900.0);
    let cloud: Value =
        serde_json::from_str(&poincare_picture(&reading, "zazen", "dark", 0.0, 90.0).unwrap())
            .unwrap();
    assert!(cloud["range"].is_array());
    assert_eq!(
        ink_scroll_picture(&reading, "zazen", "sepia").unwrap_err(),
        "unknown theme \"sepia\"; use light or dark"
    );
    assert!(
        braid_picture("{}", "zazen", "dark", 0.0, 90.0)
            .unwrap_err()
            .contains("couldn't read the reading")
    );
}

#[test]
fn a_practice_seal_comes_back_as_its_pixels() {
    let seals = format!("[{0},{0}]", seal_json());
    assert_eq!(
        practice_seal(&seals, 32, "dark").unwrap().len(),
        32 * 32 * 4
    );
    assert_eq!(
        practice_seal(&seals, 0, "dark").unwrap_err(),
        "a practice seal is 1 to 2048 pixels across"
    );
    assert!(
        practice_seal("{", 32, "dark")
            .unwrap_err()
            .contains("couldn't read the seals")
    );
}

#[test]
fn a_practice_weeks_and_portrait_come_back_as_json() {
    let points = r#"[["2026-11-02T07:00:00+09:00",{"measured":300.0}],["2026-11-03T07:00:00+09:00","noSettlingPoint"]]"#;
    let weeks: Value = serde_json::from_str(&practice_weeks(points).unwrap()).unwrap();
    assert_eq!(weeks["dots"][0]["value"], 300.0);
    assert_eq!(weeks["missing"][0]["kind"], "noSettlingPoint");
    let curves = serde_json::to_string(&vec![vec![Some(60.0); 40]; 3]).unwrap();
    let portrait: Value = serde_json::from_str(&practice_portrait(&curves).unwrap()).unwrap();
    assert_eq!(portrait.as_array().unwrap().len(), 40);
    assert_eq!(portrait[0]["median"], 60.0);
    assert!(
        practice_weeks("[1]")
            .unwrap_err()
            .contains("couldn't read the weeks")
    );
}

#[test]
fn each_practice_ink_comes_back_as_a_css_color() {
    assert_eq!(practice_ink("zazen", "light").unwrap(), "#7a5c36");
    assert_eq!(practice_ink("walking", "light").unwrap(), "#2f5a45");
    assert!(practice_ink("zazen", "sepia").is_err());
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pulse-wasm --test facade`
Expected: FAIL to compile: `unresolved imports pulse_wasm::braid_picture, pulse_wasm::ink_scroll_picture, pulse_wasm::poincare_picture, pulse_wasm::practice_ink, pulse_wasm::practice_portrait, pulse_wasm::practice_seal, pulse_wasm::practice_weeks`.

- [ ] **Step 3: Implement**

The reading is built before the summary takes the analysis's measures.

**File:** `crates/pulse-wasm/src/lib.rs`
```rust
//! The dashboard's way into pulse's core: JSON strings in, JSON or SVG strings
//! out. Each export wraps a plain function, so native tests can drive the
//! same code the browser runs.

use pulse_core::analysis::summary::{Measure, Row, Summary, rows};
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::closely::{braid, ink_scroll, poincare};
use pulse_core::exposure::long_exposure;
use pulse_core::history::{portrait, weeks};
use pulse_core::palette::{Theme, practice_ink as ink};
use pulse_core::reading::Reading;
use pulse_core::seal::{Legend, RingSpan, Seal, SealInput};
use pulse_core::session::Session;
use pulse_core::svg;
use serde::Serialize;
use wasm_bindgen::prelude::*;

const MAX_PRACTICE_SEAL: usize = 2048;

#[derive(Serialize)]
struct Opened {
    summary: Summary,
    rows: Vec<Row>,
    seal: Seal,
    legend: Legend,
    rings: Vec<RingSpan>,
    reading: Reading,
}

#[wasm_bindgen(js_name = openSit)]
pub fn open_sit(session_json: &str) -> Result<String, JsError> {
    open(session_json).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = sealSvg)]
pub fn seal_svg(seal_json: &str, theme: &str) -> Result<String, JsError> {
    seal_picture(seal_json, theme).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = plotterSvg)]
pub fn plotter_svg(seal_json: &str) -> Result<String, JsError> {
    plotter(seal_json).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = hankoSvg)]
pub fn hanko_svg(seal_json: &str) -> Result<String, JsError> {
    hanko(seal_json).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = inkScrollSvg)]
pub fn ink_scroll_svg(reading_json: &str, practice: &str, theme: &str) -> Result<String, JsError> {
    ink_scroll_picture(reading_json, practice, theme).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = braidSvg)]
pub fn braid_svg(
    reading_json: &str,
    practice: &str,
    theme: &str,
    from: f64,
    to: f64,
) -> Result<String, JsError> {
    braid_picture(reading_json, practice, theme, from, to).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = poincareSvg)]
pub fn poincare_svg(
    reading_json: &str,
    practice: &str,
    theme: &str,
    from: f64,
    to: f64,
) -> Result<String, JsError> {
    poincare_picture(reading_json, practice, theme, from, to).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = practiceSeal)]
pub fn practice_seal_pixels(
    seals_json: &str,
    size: usize,
    theme: &str,
) -> Result<Vec<u8>, JsError> {
    practice_seal(seals_json, size, theme).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = practiceWeeks)]
pub fn practice_weeks_json(points_json: &str) -> Result<String, JsError> {
    practice_weeks(points_json).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = practicePortrait)]
pub fn practice_portrait_json(curves_json: &str) -> Result<String, JsError> {
    practice_portrait(curves_json).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = practiceInk)]
pub fn practice_ink_css(practice: &str, theme: &str) -> Result<String, JsError> {
    practice_ink(practice, theme).map_err(|err| JsError::new(&err))
}

pub fn open(session_json: &str) -> Result<String, String> {
    let session = Session::from_json(session_json.as_bytes()).map_err(|err| err.to_string())?;
    let analysis = analyze(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let reading = Reading::from_analysis(&session, &analysis, &seal);
    let summary = Summary::new(&session, analysis.measures, session_duration(&session));
    let opened = Opened {
        rows: rows(&summary),
        legend: seal.legend(),
        rings: seal.ring_spans(),
        reading,
        summary,
        seal,
    };
    to_json(&opened)
}

pub fn seal_picture(seal_json: &str, theme: &str) -> Result<String, String> {
    Ok(svg::seal(&read_seal(seal_json)?, read_theme(theme)?))
}

pub fn plotter(seal_json: &str) -> Result<String, String> {
    Ok(svg::plotter(&read_seal(seal_json)?))
}

pub fn hanko(seal_json: &str) -> Result<String, String> {
    Ok(svg::hanko(&read_seal(seal_json)?))
}

pub fn ink_scroll_picture(
    reading_json: &str,
    practice: &str,
    theme: &str,
) -> Result<String, String> {
    let theme = read_theme(theme)?;
    to_json(&ink_scroll(&read_reading(reading_json)?, practice, theme))
}

pub fn braid_picture(
    reading_json: &str,
    practice: &str,
    theme: &str,
    from: f64,
    to: f64,
) -> Result<String, String> {
    let theme = read_theme(theme)?;
    to_json(&braid(
        &read_reading(reading_json)?,
        practice,
        theme,
        from,
        to,
    ))
}

pub fn poincare_picture(
    reading_json: &str,
    practice: &str,
    theme: &str,
    from: f64,
    to: f64,
) -> Result<String, String> {
    let theme = read_theme(theme)?;
    to_json(&poincare(
        &read_reading(reading_json)?,
        practice,
        theme,
        from,
        to,
    ))
}

/// RGBA pixels, `size × size`, of the long exposure of `seals_json`.
pub fn practice_seal(seals_json: &str, size: usize, theme: &str) -> Result<Vec<u8>, String> {
    if !(1..=MAX_PRACTICE_SEAL).contains(&size) {
        return Err(format!(
            "a practice seal is 1 to {MAX_PRACTICE_SEAL} pixels across"
        ));
    }
    let theme = read_theme(theme)?;
    let seals: Vec<Seal> = serde_json::from_str(seals_json)
        .map_err(|err| format!("couldn't read the seals: {err}"))?;
    Ok(long_exposure(&seals, size, theme).rgba)
}

pub fn practice_weeks(points_json: &str) -> Result<String, String> {
    let points: Vec<(String, Measure)> = serde_json::from_str(points_json)
        .map_err(|err| format!("couldn't read the weeks: {err}"))?;
    to_json(&weeks(&points))
}

pub fn practice_portrait(curves_json: &str) -> Result<String, String> {
    let curves: Vec<Vec<Option<f64>>> = serde_json::from_str(curves_json)
        .map_err(|err| format!("couldn't read the curves: {err}"))?;
    to_json(&portrait(&curves))
}

pub fn practice_ink(practice: &str, theme: &str) -> Result<String, String> {
    Ok(ink(practice, read_theme(theme)?).css())
}

fn read_seal(seal_json: &str) -> Result<Seal, String> {
    serde_json::from_str(seal_json).map_err(|err| format!("couldn't read the seal: {err}"))
}

fn read_reading(reading_json: &str) -> Result<Reading, String> {
    serde_json::from_str(reading_json).map_err(|err| format!("couldn't read the reading: {err}"))
}

fn read_theme(theme: &str) -> Result<Theme, String> {
    match theme {
        "light" => Ok(Theme::Light),
        "dark" => Ok(Theme::Dark),
        other => Err(format!("unknown theme {other:?}; use light or dark")),
    }
}

fn to_json(value: &impl Serialize) -> Result<String, String> {
    serde_json::to_string(value).map_err(|err| err.to_string())
}
```

- [ ] **Step 4: Run them and watch them pass, and build the bindings**

Run: `cargo test -p pulse-wasm --test facade && bash web/scripts/build-wasm.sh && grep -c "export function" web/src/wasm/pulse_wasm.js`
Expected: `9 passed`; the script ends `wasm bindings written to …/web/src/wasm`; the count is 11. The bindings are git-ignored; the web tasks' type check needs them.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: 469 tests pass, clippy exits 0.

```bash
git add crates/pulse-wasm/src/lib.rs crates/pulse-wasm/tests/facade.rs
git commit -m "Give the browser the close readings, practice seals and history

Opening a sit now returns its ring spans and reading as well, and the
page can draw the ink scroll, braid and cloud for any stretch, rasterize
a practice seal, and count a practice's weeks and portrait.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 9: Turn a point on the seal into a moment, and a drag into a stretch

**Files:**
- Create: `web/src/moment.ts`, `web/src/stretch.ts`
- Modify: `web/src/types.ts` (`RingSpan`, `Breath`, `Beat`, `Span`, `Reading`, `Scale`, `Picture`, `Cloud`, `MissingKind`, `Weeks`, `Band`; `Summary.rmssdMs`; `Listed.curve`; `Opened.rings`, `Opened.reading`)
- Test: `web/src/moment.test.ts`, `web/src/stretch.test.ts`

**Interfaces:**
- Consumes: the JSON shapes of Tasks 1, 3, 4, 6 and 8.
- Produces: `locate(point, rings, startAngle) -> Moment | null` (`Moment { ring, at }`); `breathNear(breaths, ring, at) -> Breath | null`; `heartAt(heart, at) -> number | null` (within 2 s); `timeText(secs)` ("6:41", "1:06:41"); `breathLine(breath)` ("6:41 · in 3.4 s · out 4.7 s · in step"); `heartLine(at, bpm)` ("6:41 · 62 bpm"); `Stretch { from, to }`; `MIN_STRETCH_SECS = 30`; `ringStretch(ring, duration)`; `dragStretch(a, b, duration)`; `stretchLabels(rings, duration)`; `timeAt(scale, x)`; `ringOf(rings, at)`.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/moment.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { breathLine, breathNear, heartAt, heartLine, locate, timeText } from './moment';
import type { Breath, RingSpan } from './types';

const TOP = -Math.PI / 2;
const RINGS: RingSpan[] = [
  { radius: 0.392, reach: 0.0215, from: 0, to: 300 },
  { radius: 0.349, reach: 0.0215, from: 300, to: 600 },
];

function on(radius: number, angle: number): { x: number; y: number } {
  return { x: 0.5 + radius * Math.cos(angle), y: 0.5 + radius * Math.sin(angle) };
}

function breath(start: number, inhale: number, exhale: number | null = 4, inStep = false): Breath {
  return { start, inhale, exhale, inStep };
}

describe('a point on the seal', () => {
  it('names the ring it is on and the moment, clockwise from the start', () => {
    // #given
    const quarterPast = on(0.349, 0);
    // #when
    const moment = locate(quarterPast, RINGS, TOP);
    // #then
    expect(moment?.ring).toBe(1);
    expect(moment?.at).toBeCloseTo(375, 6);
  });

  it('counts as on a ring anywhere within its reach', () => {
    // #given
    const between = on(0.37, TOP + 0.1);
    // #when
    const moment = locate(between, RINGS, TOP);
    // #then
    expect(moment?.ring).toBe(1);
  });

  it('is on no ring inside the rings', () => {
    // #given
    const inside = on(0.2, 1);
    // #when
    const moment = locate(inside, RINGS, TOP);
    // #then
    expect(moment).toBeNull();
  });
});

describe('the breath under the pointer', () => {
  it('is the one whose dash is nearest in time', () => {
    // #given
    const breaths = [breath(10, 3), breath(18, 3), breath(320, 3)];
    // #when
    const near = breathNear(breaths, RINGS[0]!, 15);
    const inside = breathNear(breaths, RINGS[0]!, 19);
    // #then
    expect(near?.start).toBe(10);
    expect(inside?.start).toBe(18);
  });

  it('is none on a ring without breaths', () => {
    // #given
    const breaths = [breath(10, 3)];
    // #when
    const near = breathNear(breaths, RINGS[1]!, 350);
    // #then
    expect(near).toBeNull();
  });
});

describe('the quiet line under a picture', () => {
  it('reads a breath as when it began, its inhale, its exhale and whether it was in step', () => {
    // #given
    const inStep = breath(401.7, 3.42, 4.66, true);
    // #when
    const line = breathLine(inStep);
    // #then
    expect(line).toBe('6:41 · in 3.4 s · out 4.7 s · in step');
  });

  it('leaves off what is not known or not so', () => {
    // #given
    const last = breath(401.7, 3.42, null, false);
    // #when
    const line = breathLine(last);
    // #then
    expect(line).toBe('6:41 · in 3.4 s');
  });

  it('reads the heart as the moment and its rate', () => {
    // #given
    const at = 401.7;
    // #when
    const line = heartLine(at, 62.4);
    // #then
    expect(line).toBe('6:41 · 62 bpm');
  });

  it('writes times from the start of the sit, with hours past an hour', () => {
    // #given
    const times = [0, 59.9, 401.7, 3999];
    // #when
    const written = times.map(timeText);
    // #then
    expect(written).toEqual(['0:00', '0:59', '6:41', '1:06:39']);
  });

  it('finds the heart rate within two seconds of a moment, or none', () => {
    // #given
    const heart: [number, number][] = [
      [100, 60],
      [101, 61],
      [110, 70],
    ];
    // #when
    const near = heartAt(heart, 101.4);
    const far = heartAt(heart, 105.5);
    // #then
    expect(near).toBe(61);
    expect(far).toBeNull();
  });
});
```

**File:** `web/src/stretch.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { dragStretch, ringOf, ringStretch, stretchLabels, timeAt } from './stretch';
import type { RingSpan, Scale } from './types';

const RINGS: RingSpan[] = [0, 1, 2, 3].map((i) => ({ radius: 0.39 - i * 0.04, reach: 0.02, from: i * 300, to: (i + 1) * 300 }));

describe('choosing a stretch', () => {
  it('by ring takes that ring, never past the end of the sit', () => {
    // #given
    const lastRing = RINGS[3]!;
    // #when
    const stretch = ringStretch(lastRing, 1080);
    // #then
    expect(stretch).toEqual({ from: 900, to: 1080 });
  });

  it('by drag takes the dragged span in either direction', () => {
    // #given
    const forward: [number, number] = [100, 400];
    const backward: [number, number] = [400, 100];
    // #when
    const stretches = [dragStretch(...forward, 1200), dragStretch(...backward, 1200)];
    // #then
    expect(stretches).toEqual([
      { from: 100, to: 400 },
      { from: 100, to: 400 },
    ]);
  });

  it('widens a drag shorter than 30 seconds about its middle, inside the sit', () => {
    // #given
    const short: [number, number][] = [
      [100, 110],
      [2, 10],
      [1195, 1199],
    ];
    // #when
    const stretches = short.map(([a, b]) => dragStretch(a, b, 1200));
    // #then
    expect(stretches).toEqual([
      { from: 90, to: 120 },
      { from: 0, to: 30 },
      { from: 1170, to: 1200 },
    ]);
  });

  it('never runs past either end of the sit', () => {
    // #given
    const wide: [number, number] = [-50, 2000];
    // #when
    const stretch = dragStretch(...wide, 1200);
    // #then
    expect(stretch).toEqual({ from: 0, to: 1200 });
  });

  it('is the whole sit when the sit is shorter than 30 seconds', () => {
    // #given
    const tiny = 20;
    // #when
    const stretch = dragStretch(5, 6, tiny);
    // #then
    expect(stretch).toEqual({ from: 0, to: 20 });
  });
});

describe('the stretch buttons', () => {
  it('are labeled by the minutes each ring holds, the last ending with the sit', () => {
    // #given
    const duration = 1080;
    // #when
    const labels = stretchLabels(RINGS, duration);
    // #then
    expect(labels).toEqual(['0–5', '5–10', '10–15', '15–18']);
  });
});

describe('a moment on a picture', () => {
  it('comes from the picture scale', () => {
    // #given
    const scale: Scale = { from: 0, to: 1200, left: 10, right: 990 };
    // #when
    const moments = [timeAt(scale, 10), timeAt(scale, 500), timeAt(scale, 2000)];
    // #then
    expect(moments).toEqual([0, 600, 1200]);
  });

  it('falls in the ring that holds it', () => {
    // #given
    const moments = [0, 299.9, 300, 1199, 5000];
    // #when
    const rings = moments.map((at) => ringOf(RINGS, at));
    // #then
    expect(rings).toEqual([0, 0, 1, 3, 3]);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/moment.test.ts src/stretch.test.ts`
Expected: FAIL: `Cannot find module './moment'` and `Cannot find module './stretch'`.

- [ ] **Step 3: Implement**

**File:** `web/src/types.ts`
```typescript
// The shapes pulse's core sends as JSON: index entries from `pulse open`, and
// what pulse-wasm returns when a sit is opened or drawn.

export type Measure = { measured: number } | 'tooShort' | 'noBreathData' | 'noSettlingPoint';

export interface Summary {
  analysisVersion: number;
  startedAt: string;
  practice: string;
  durationSecs: number;
  meanHeartRate: Measure;
  settlingSecs: Measure;
  breathRate: Measure;
  rmssdMs: Measure;
}

export interface Caption {
  minutes: number;
  practice: string;
  startedAt: string;
  note: string | null;
}

export interface Seal {
  practice: string;
  caption: Caption;
  startAngle: number;
}

export interface Row {
  label: string;
  value: string;
  explanation: string;
}

export interface Legend {
  radius: number;
  start: number;
  sweep: number;
}

export interface Listed {
  file: string;
  summary: Summary;
  seal: Seal;
  /** Heart rate in each 30 s of the first 20 minutes; null where there is none. */
  curve: (number | null)[];
}

export interface Listing {
  sits: Listed[];
  problems: string[];
}

export interface Opened {
  summary: Summary;
  rows: Row[];
  seal: Seal;
  legend: Legend;
  rings: RingSpan[];
  reading: Reading;
}

/** Where a ring lies on the seal (unit square) and which seconds it holds. */
export interface RingSpan {
  radius: number;
  reach: number;
  from: number;
  to: number;
}

export interface Breath {
  start: number;
  inhale: number;
  exhale: number | null;
  inStep: boolean;
}

export interface Beat {
  at: number;
  rrMs: number;
  corrected: boolean;
}

export type Span = [number, number];

export interface Reading {
  duration: number;
  ringSecs: number;
  heart: Span[];
  breath: Span[];
  beats: Beat[];
  breaths: Breath[];
  movements: Span[];
  lowSignal: Span[];
  heartGaps: Span[];
  motionGaps: Span[];
  inStep: Span[];
  settling: number | null;
  wobble: unknown;
}

/** Seconds `from`..`to` of the sit run from `left` to `right` in the picture's viewBox. */
export interface Scale {
  from: number;
  to: number;
  left: number;
  right: number;
}

export interface Picture {
  svg: string;
  scale: Scale;
}

export interface Cloud {
  svg: string;
  range: [number, number] | null;
}

export type MissingKind = 'tooShort' | 'noBreathData' | 'noSettlingPoint';

export interface Weeks {
  dots: { startedAt: string; value: number }[];
  line: { week: string; median: number; count: number }[][];
  missing: { startedAt: string; kind: MissingKind }[];
}

export interface Band {
  median: number;
  low: number;
  high: number;
}
```

**File:** `web/src/moment.ts`
```typescript
import type { Breath, RingSpan, Span } from './types';

const HEART_REACH_SECS = 2;

export interface Moment {
  ring: number;
  at: number;
}

/**
 * The ring under a point of the seal (in its unit square) and the moment
 * there: the nearest ring within its reach, the time clockwise from the start.
 */
export function locate(point: { x: number; y: number }, rings: RingSpan[], startAngle: number): Moment | null {
  const dx = point.x - 0.5;
  const dy = point.y - 0.5;
  const distance = Math.hypot(dx, dy);
  let ring = -1;
  for (let i = 0; i < rings.length; i++) {
    if (ring < 0 || Math.abs(distance - rings[i]!.radius) < Math.abs(distance - rings[ring]!.radius)) ring = i;
  }
  const span = rings[ring];
  if (!span || Math.abs(distance - span.radius) > span.reach) return null;
  const turned = (((Math.atan2(dy, dx) - startAngle) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return { ring, at: span.from + (turned / (2 * Math.PI)) * (span.to - span.from) };
}

/** Of the breaths drawn on `ring`, the one whose dash is nearest in time to `at`. */
export function breathNear(breaths: Breath[], ring: RingSpan, at: number): Breath | null {
  let best: Breath | null = null;
  let bestDistance = Infinity;
  for (const breath of breaths) {
    const end = breath.start + breath.inhale;
    if (breath.start >= ring.to || end <= ring.from) continue;
    const distance = at < breath.start ? breath.start - at : at > end ? at - end : 0;
    if (distance < bestDistance) {
      best = breath;
      bestDistance = distance;
    }
  }
  return best;
}

/** The heart rate recorded within two seconds of `at`, if any. */
export function heartAt(heart: Span[], at: number): number | null {
  let best: Span | null = null;
  for (const sample of heart) {
    if (!best || Math.abs(sample[0] - at) < Math.abs(best[0] - at)) best = sample;
  }
  return best && Math.abs(best[0] - at) <= HEART_REACH_SECS ? best[1] : null;
}

/** "6:41", or "1:06:41" past an hour, from the start of the sit. */
export function timeText(secs: number): string {
  const whole = Math.max(0, Math.floor(secs));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const seconds = String(whole % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/** "6:41 · in 3.4 s · out 4.7 s · in step", leaving off what isn't known or so. */
export function breathLine(breath: Breath): string {
  const parts = [timeText(breath.start), `in ${breath.inhale.toFixed(1)} s`];
  if (breath.exhale !== null) parts.push(`out ${breath.exhale.toFixed(1)} s`);
  if (breath.inStep) parts.push('in step');
  return parts.join(' · ');
}

/** "6:41 · 62 bpm". */
export function heartLine(at: number, bpm: number): string {
  return `${timeText(at)} · ${Math.round(bpm)} bpm`;
}
```

**File:** `web/src/stretch.ts`
```typescript
import type { RingSpan, Scale } from './types';

export const MIN_STRETCH_SECS = 30;

/** The seconds of the sit the braid and the cloud look at. */
export interface Stretch {
  from: number;
  to: number;
}

export function ringStretch(ring: RingSpan, duration: number): Stretch {
  return { from: ring.from, to: Math.min(ring.to, duration) };
}

/**
 * The span dragged from `a` to `b`, inside the sit; a drag shorter than 30
 * seconds widens to 30 about its middle.
 */
export function dragStretch(a: number, b: number, duration: number): Stretch {
  if (duration <= MIN_STRETCH_SECS) return { from: 0, to: duration };
  let from = Math.max(0, Math.min(a, b));
  let to = Math.min(duration, Math.max(a, b));
  if (to - from < MIN_STRETCH_SECS) {
    const middle = (from + to) / 2;
    from = middle - MIN_STRETCH_SECS / 2;
    to = middle + MIN_STRETCH_SECS / 2;
    if (from < 0) {
      to -= from;
      from = 0;
    }
    if (to > duration) {
      from -= to - duration;
      to = duration;
    }
  }
  return { from, to };
}

/** "0–5", "5–10" … for each ring, the last ending where the sit does. */
export function stretchLabels(rings: RingSpan[], duration: number): string[] {
  return rings.map((ring) => `${Math.round(ring.from / 60)}–${Math.round(Math.min(ring.to, duration) / 60)}`);
}

/** The moment at `x` in a picture's viewBox, kept inside the picture's seconds. */
export function timeAt(scale: Scale, x: number): number {
  const t = scale.from + ((x - scale.left) / (scale.right - scale.left)) * (scale.to - scale.from);
  return Math.min(scale.to, Math.max(scale.from, t));
}

/** The ring that holds `at`, the last ring for moments past the end. */
export function ringOf(rings: RingSpan[], at: number): number {
  let ring = 0;
  for (let i = 0; i < rings.length; i++) if (rings[i]!.from <= at) ring = i;
  return ring;
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run && npx tsc --noEmit`
Expected: `66 passed`; the type check is clean.

- [ ] **Step 5: Commit**

```bash
git add web/src/types.ts web/src/moment.ts web/src/moment.test.ts web/src/stretch.ts web/src/stretch.test.ts
git commit -m "Turn a point on the seal into a moment, and a drag into a stretch

The page's side of reading closely, kept apart from the DOM so it can be
tested directly: which ring and moment a pointer is on, which breath is
nearest, how a breath or a heartbeat reads, and how a ring, a button or
a drag becomes a stretch of at least 30 seconds inside the sit.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 10: Read a sit closely: choose a ring, see its braid and cloud

**Files:**
- Create: `web/src/closely.ts`
- Modify: `web/src/sit.ts` (`SitLook.closely`; the cover line and the closely section), `web/src/main.ts` (keeps the opened sit and its stretch; the closely drawers), `web/src/wasm.ts` (`inkScrollPicture`, `braidPicture`, `cloudPicture`), `web/src/style.css`
- Test: `web/src/closely.test.ts`, `web/src/pages.test.ts` (its fixtures gain rings, a reading and closely drawers)

**Interfaces:**
- Consumes: Task 9; `picture`, `el`.
- Produces: `CloselyDraw { inkScroll(): Picture; braid(stretch): Picture; cloud(stretch): Cloud }`; `Closely { draw; stretch: Stretch | null; chose(stretch) }`; `readClosely(opened, cover, closely) -> { coverLine, section }`; `SENTENCES` (the spec's sentences, exactly). `SitLook` gains `closely: Closely`. `main.ts` keeps `OpenedSit { file, session, opened, reading, stretch }`, so a theme switch or a new stretch never analyzes the sit again.

- [ ] **Step 1: Write the failing tests**

"puts the band back when the browser takes a drag for scrolling" pins the third Review Focus line.

**File:** `web/src/closely.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { type Closely, readClosely, SENTENCES } from './closely';
import { picture } from './dom';
import type { Stretch } from './stretch';
import type { Breath, Opened, Reading } from './types';

const COVER = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.06 -0.06 1.12 1.12"><g stroke="#123456"></g></svg>';

function breaths(): Breath[] {
  const out: Breath[] = [];
  for (let t = 2; t < 600; t += 8) out.push({ start: t, inhale: 3.4, exhale: 4.6, inStep: t > 100 });
  return out;
}

function opened(reading: Partial<Reading> = {}): Opened {
  return {
    summary: { startedAt: '2026-12-17T06:40:00+09:00', practice: 'zazen', durationSecs: 600 },
    seal: { practice: 'zazen', startAngle: -Math.PI / 2, caption: { note: null } },
    rings: [
      { radius: 0.392, reach: 0.0215, from: 0, to: 300 },
      { radius: 0.349, reach: 0.0215, from: 300, to: 600 },
    ],
    reading: {
      duration: 600,
      ringSecs: 300,
      heart: Array.from({ length: 600 }, (_, t) => [t, 60 + (t % 7)]),
      breaths: breaths(),
      settling: 337,
      ...reading,
    },
  } as unknown as Opened;
}

interface Drawn {
  braids: Stretch[];
  clouds: Stretch[];
  chosen: Stretch[];
}

function closely(drawn: Drawn, stretch: Stretch | null = null, failBraid = false): Closely {
  return {
    draw: {
      inkScroll: () => ({
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 200"><g class="settled" stroke="#c8372d"></g><path class="heart" fill="#3e7f78"/></svg>',
        scale: { from: 0, to: 600, left: 10, right: 990 },
      }),
      braid: (s) => {
        drawn.braids.push(s);
        if (failBraid) throw new Error('the braid could not be drawn');
        const width = (s.to - s.from) * 10;
        return {
          svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 200"></svg>`,
          scale: { from: s.from, to: s.to, left: 0, right: width },
        };
      },
      cloud: (s) => {
        drawn.clouds.push(s);
        return { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>', range: [780.4, 1180.6] };
      },
    },
    stretch,
    chose: (s) => void drawn.chosen.push(s),
  };
}

function build(open: Opened, c: Closely) {
  const cover = picture(COVER, 'cover');
  const page = readClosely(open, cover, c);
  document.body.replaceChildren(cover, page.coverLine, page.section);
  return { cover, ...page };
}

function sized(svg: SVGSVGElement, width: number, height: number): SVGSVGElement {
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0 }) as DOMRect;
  return svg;
}

function pointer(type: string, clientX: number, clientY = 10): Event {
  return new PointerEvent(type, { clientX, clientY, bubbles: true, pointerType: 'mouse' });
}

/** Where a point of the seal's unit square lands on a 112 px cover. */
function onCover(radius: number, angle: number): [number, number] {
  const x = 0.5 + radius * Math.cos(angle);
  const y = 0.5 + radius * Math.sin(angle);
  return [((x + 0.06) / 1.12) * 112, ((y + 0.06) / 1.12) * 112];
}

const fresh = (): Drawn => ({ braids: [], clouds: [], chosen: [] });

describe('reading a sit closely', () => {
  it('opens on the first ring', () => {
    // #given
    const drawn = fresh();
    // #when
    const { section } = build(opened(), closely(drawn));
    // #then
    expect(drawn.braids).toEqual([{ from: 0, to: 300 }]);
    expect(drawn.clouds).toEqual([{ from: 0, to: 300 }]);
    const pressed = [...section.querySelectorAll('button.stretch')].map((b) => b.getAttribute('aria-pressed'));
    expect(pressed).toEqual(['true', 'false']);
  });

  it('looks closer at the ring a stretch button names', () => {
    // #given
    const drawn = fresh();
    const { section } = build(opened(), closely(drawn));
    // #when
    section.querySelectorAll<HTMLButtonElement>('button.stretch')[1]!.click();
    // #then
    expect(drawn.braids.at(-1)).toEqual({ from: 300, to: 600 });
    expect(drawn.clouds.at(-1)).toEqual({ from: 300, to: 600 });
    expect(drawn.chosen).toEqual([{ from: 300, to: 600 }]);
    expect(section.querySelectorAll('button.stretch')[1]!.getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the stretch chosen before the page was drawn again', () => {
    // #given
    const drawn = fresh();
    // #when
    const { section } = build(opened(), closely(drawn, { from: 120, to: 240 }));
    // #then
    expect(drawn.braids).toEqual([{ from: 120, to: 240 }]);
    expect(section.querySelector('button.stretch[aria-pressed="true"]')).toBeNull();
  });

  it('chooses a ring clicked on the cover, marks it, and reads the breath there', () => {
    // #given
    const drawn = fresh();
    const { cover, coverLine } = build(opened(), closely(drawn));
    const svg = sized(cover.querySelector('svg')!, 112, 112);
    const [x, y] = onCover(0.349, 0);
    // #when
    svg.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true }));
    // #then
    expect(drawn.braids.at(-1)).toEqual({ from: 300, to: 600 });
    expect(svg.querySelector('.chosen-ring')?.getAttribute('r')).toBe('0.349');
    expect(coverLine.textContent).toBe('6:10 · in 3.4 s · out 4.6 s · in step');
  });

  it('reads the heart under the pointer when the sit has no breath', () => {
    // #given
    const { cover, coverLine } = build(opened({ breaths: [] }), closely(fresh()));
    const svg = sized(cover.querySelector('svg')!, 112, 112);
    const [x, y] = onCover(0.392, 0);
    // #when
    svg.dispatchEvent(pointer('pointermove', x, y));
    // #then
    expect(coverLine.textContent).toBe('1:15 · 65 bpm');
  });

  it('chooses the stretch dragged across the ink scroll', () => {
    // #given
    const drawn = fresh();
    const { section } = build(opened(), closely(drawn));
    const svg = sized(section.querySelector<SVGSVGElement>('.ink-scroll svg')!, 1000, 200);
    // #when
    svg.dispatchEvent(pointer('pointerdown', 108));
    svg.dispatchEvent(pointer('pointermove', 304));
    svg.dispatchEvent(pointer('pointerup', 304));
    // #then
    const last = drawn.braids.at(-1)!;
    expect(last.from).toBeCloseTo(60, 6);
    expect(last.to).toBeCloseTo(180, 6);
    expect(section.querySelector('.ink-scroll .chosen rect')?.getAttribute('width')).toBe('196.0');
  });

  it('shades the chosen stretch on the ink scroll in the heart\'s ink', () => {
    // #given
    const { section } = build(opened(), closely(fresh()));
    // #when
    const band = section.querySelector('.ink-scroll .chosen rect');
    // #then
    expect(band?.getAttribute('fill')).toBe('#3e7f78');
  });

  it('puts the band back when the browser takes a drag for scrolling', () => {
    // #given
    const drawn = fresh();
    const { section } = build(opened(), closely(drawn));
    const svg = sized(section.querySelector<SVGSVGElement>('.ink-scroll svg')!, 1000, 200);
    // #when
    svg.dispatchEvent(pointer('pointerdown', 108));
    svg.dispatchEvent(pointer('pointermove', 304));
    svg.dispatchEvent(pointer('pointercancel', 304));
    svg.dispatchEvent(pointer('pointerup', 304));
    // #then
    expect(drawn.braids).toEqual([{ from: 0, to: 300 }]);
    expect(section.querySelector('.ink-scroll .chosen rect')?.getAttribute('width')).toBe('490.0');
  });

  it('chooses the ring under a click on the ink scroll', () => {
    // #given
    const drawn = fresh();
    const { section } = build(opened(), closely(drawn));
    const svg = sized(section.querySelector<SVGSVGElement>('.ink-scroll svg')!, 1000, 200);
    // #when
    svg.dispatchEvent(pointer('pointerdown', 700));
    svg.dispatchEvent(pointer('pointerup', 701));
    // #then
    expect(drawn.braids.at(-1)).toEqual({ from: 300, to: 600 });
  });

  it('says so when there was no breath in the stretch', () => {
    // #given
    const { section } = build(opened({ breaths: [] }), closely(fresh()));
    // #when
    const sentence = section.querySelector('.braid-sentence')?.textContent;
    // #then
    expect(sentence).toBe(SENTENCES.noBreath);
  });

  it('gives every picture its sentence, and the settling clause only when there is one', () => {
    // #given
    const settled = build(opened(), closely(fresh())).section.textContent ?? '';
    // #when
    const unsettled = build(opened({ settling: null }), closely(fresh())).section.textContent ?? '';
    // #then
    expect(settled).toContain(SENTENCES.inkScroll(true));
    expect(settled).toContain(SENTENCES.braid);
    expect(settled).toContain(SENTENCES.cloud);
    expect(settled).toContain(SENTENCES.stretches(300));
    expect(unsettled).toContain(SENTENCES.inkScroll(false));
    expect(SENTENCES.stretches(600)).toBe('Each ring is ten minutes of the sit; choose one to look closer.');
  });

  it('labels the cloud with its range of intervals', () => {
    // #given
    const { section } = build(opened(), closely(fresh()));
    // #when
    const range = section.querySelector('.cloud-range')?.textContent;
    // #then
    expect(range).toBe('780–1181 ms on both axes');
  });

  it('says why a picture could not be drawn, and draws the rest', () => {
    // #given
    const drawn = fresh();
    // #when
    const { section } = build(opened(), closely(drawn, null, true));
    // #then
    expect(section.querySelector('.braid')?.textContent).toContain('the braid could not be drawn');
    expect(drawn.clouds).toEqual([{ from: 0, to: 300 }]);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/closely.test.ts`
Expected: FAIL: `Failed to resolve import "./closely" from "src/closely.test.ts"`.

- [ ] **Step 3: Implement**

Pointer capture is taken only for real (trusted) pointers: a pressed real pointer is always active, and a synthetic one in a test has nothing to capture. Each picture's ink is read from the element that carries it (the cover's `g[stroke]`, the ink scroll's `.heart` fill), never from the first colored element, which on the ink scroll is the red settling mark.

**File:** `web/src/closely.ts`
```typescript
import { el, picture } from './dom';
import { breathLine, breathNear, heartAt, heartLine, locate, type Moment, timeText } from './moment';
import { dragStretch, ringOf, ringStretch, type Stretch, stretchLabels, timeAt } from './stretch';
import type { Cloud, Opened, Picture, Reading, RingSpan, Scale } from './types';

const SVG = 'http://www.w3.org/2000/svg';
const BRAID_SECS_PER_SCREEN = 90;
const BRAID_TICK_SECS = 15;
const SCROLL_TICK_SECS = 300;
const DRAG_PX = 4;
const MINUTE_WORDS: Record<number, string> = { 5: 'five', 10: 'ten', 20: 'twenty', 40: 'forty' };

export const SENTENCES = {
  stretches: (ringSecs: number) =>
    `Each ring is ${MINUTE_WORDS[ringSecs / 60] ?? String(ringSecs / 60)} minutes of the sit; choose one to look closer.`,
  inkScroll: (settled: boolean) =>
    settled
      ? 'Your heart rate across the whole sit, with your breath beneath it; the red mark is where you settled.'
      : 'Your heart rate across the whole sit, with your breath beneath it.',
  braid: 'Each dash is an inhale and the gap after it the exhale; the thread is your heart, and bold dashes are in step.',
  noBreath: 'No breath was recorded here, so only your heart is drawn.',
  cloud:
    "Each dot is one heartbeat's interval against the next; the wider the cloud, the more your heart's rhythm changed from beat to beat.",
};

/** The pictures pulse's core draws for one sit, in the page's current theme. */
export interface CloselyDraw {
  inkScroll(): Picture;
  braid(stretch: Stretch): Picture;
  cloud(stretch: Stretch): Cloud;
}

export interface Closely {
  draw: CloselyDraw;
  /** The stretch chosen before the page was last drawn, if any. */
  stretch: Stretch | null;
  chose(stretch: Stretch): void;
}

/**
 * Makes the cover the way in and builds what lies below it: a ring or a drag
 * chooses the stretch the braid and the cloud look at.
 */
export function readClosely(
  opened: Opened,
  cover: HTMLElement,
  closely: Closely,
): { coverLine: HTMLElement; section: HTMLElement } {
  const { reading, rings } = opened;
  const duration = reading.duration;
  let stretch = closely.stretch ?? ringStretch(rings[0]!, duration);
  const coverLine = el('p', { class: 'picture-line cover-line' });
  const updates: ((s: Stretch) => void)[] = [];
  const choose = (next: Stretch) => {
    stretch = next;
    closely.chose(next);
    for (const update of updates) update(next);
  };

  const coverSvg = cover.querySelector('svg');
  if (coverSvg) updates.push(markRing(coverSvg, rings, duration));
  if (coverSvg) {
    const lineAt = (moment: Moment) => momentLine(reading, rings[moment.ring]!, moment.at);
    const momentOf = (event: MouseEvent) => {
      const point = pointIn(coverSvg, event);
      return point && locate(point, rings, opened.seal.startAngle);
    };
    coverSvg.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch') return;
      const moment = momentOf(event);
      coverLine.textContent = moment ? lineAt(moment) : '';
    });
    coverSvg.addEventListener('pointerleave', (event) => {
      if (event.pointerType !== 'touch') coverLine.textContent = '';
    });
    coverSvg.addEventListener('click', (event) => {
      const moment = momentOf(event);
      if (!moment) return;
      coverLine.textContent = lineAt(moment);
      choose(ringStretch(rings[moment.ring]!, duration));
    });
  }

  const section = el(
    'section',
    { class: 'closely' },
    stretchButtons(rings, reading, choose, updates),
    inkScroll(closely.draw, reading, rings, choose, updates),
    braid(closely.draw, reading, updates),
    cloud(closely.draw, updates),
  );
  for (const update of updates) update(stretch);
  return { coverLine, section };
}

function momentLine(reading: Reading, ring: RingSpan, at: number): string {
  if (reading.breaths.length > 0) {
    const breath = breathNear(reading.breaths, ring, at);
    return breath ? breathLine(breath) : '';
  }
  const bpm = heartAt(reading.heart, at);
  return bpm === null ? timeText(at) : heartLine(at, bpm);
}

/** A pale band on the cover under the chosen ring, when the stretch is a ring. */
function markRing(svg: SVGSVGElement, rings: RingSpan[], duration: number): (s: Stretch) => void {
  const band = document.createElementNS(SVG, 'circle');
  band.setAttribute('class', 'chosen-ring');
  band.setAttribute('cx', '0.5');
  band.setAttribute('cy', '0.5');
  band.setAttribute('fill', 'none');
  band.setAttribute('stroke', inkOf(svg, 'g[stroke]', 'stroke'));
  band.setAttribute('stroke-opacity', '0.05');
  svg.prepend(band);
  return (stretch) => {
    const ring = rings.find((r) => sameStretch(ringStretch(r, duration), stretch));
    band.style.display = ring ? '' : 'none';
    if (ring) {
      band.setAttribute('r', String(ring.radius));
      band.setAttribute('stroke-width', String(2 * ring.reach));
    }
  };
}

function stretchButtons(
  rings: RingSpan[],
  reading: Reading,
  choose: (s: Stretch) => void,
  updates: ((s: Stretch) => void)[],
): HTMLElement {
  const labels = stretchLabels(rings, reading.duration);
  const buttons = rings.map((ring, i) => {
    const button = el('button', { class: 'link stretch', type: 'button', 'aria-pressed': 'false' }, labels[i]!);
    button.addEventListener('click', () => choose(ringStretch(ring, reading.duration)));
    return button;
  });
  updates.push((stretch) =>
    buttons.forEach((button, i) =>
      button.setAttribute('aria-pressed', String(sameStretch(ringStretch(rings[i]!, reading.duration), stretch))),
    ),
  );
  return el(
    'div',
    { class: 'stretches' },
    el('p', { class: 'sentence' }, SENTENCES.stretches(reading.ringSecs)),
    el('p', { class: 'stretch-buttons' }, ...buttons, el('span', { class: 'unit' }, 'min')),
  );
}

function inkScroll(
  draw: CloselyDraw,
  reading: Reading,
  rings: RingSpan[],
  choose: (s: Stretch) => void,
  updates: ((s: Stretch) => void)[],
): HTMLElement {
  const sentence = el('p', { class: 'sentence' }, SENTENCES.inkScroll(reading.settling !== null));
  const line = el('p', { class: 'picture-line' });
  const holder = el('div', { class: 'ink-scroll' });
  const drawn = attempt(() => draw.inkScroll(), holder);
  if (!drawn) return el('div', { class: 'closely-part' }, sentence, holder);
  holder.append(picture(drawn.svg, 'ink-scroll-picture'));
  const svg = holder.querySelector('svg');
  if (!svg) return el('div', { class: 'closely-part' }, sentence, holder);
  const { scale } = drawn;
  const width = viewBox(svg)[2];
  const showBand = chosenBand(svg, scale);
  updates.push(showBand);
  holder.append(ticks(scale, width, SCROLL_TICK_SECS, (t) => `${Math.round(t / 60)} min`));
  const atPointer = (event: MouseEvent) => {
    const point = pointIn(svg, event);
    return point && timeAt(scale, point.x);
  };
  let pressed: { clientX: number; at: number } | null = null;
  let current: Stretch | null = null;
  updates.push((s) => (current = s));
  svg.addEventListener('pointerdown', (event) => {
    const at = atPointer(event);
    if (at === null) return;
    pressed = { clientX: event.clientX, at };
    if (event.isTrusted) svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener('pointermove', (event) => {
    const at = atPointer(event);
    if (at === null) return;
    const bpm = heartAt(reading.heart, at);
    line.textContent = bpm === null ? timeText(at) : heartLine(at, bpm);
    if (pressed && Math.abs(event.clientX - pressed.clientX) > DRAG_PX) {
      showBand(dragStretch(pressed.at, at, reading.duration));
    }
  });
  svg.addEventListener('pointerup', (event) => {
    const at = atPointer(event);
    const start = pressed;
    pressed = null;
    if (!start || at === null) return;
    const dragged = Math.abs(event.clientX - start.clientX) > DRAG_PX;
    choose(
      dragged
        ? dragStretch(start.at, at, reading.duration)
        : ringStretch(rings[ringOf(rings, at)]!, reading.duration),
    );
  });
  svg.addEventListener('pointercancel', () => {
    pressed = null;
    if (current) showBand(current);
  });
  svg.addEventListener('pointerleave', () => (line.textContent = ''));
  return el('div', { class: 'closely-part' }, sentence, holder, line);
}

/** The shaded stretch on the ink scroll: 5% ink, its edges at 35%. */
function chosenBand(svg: SVGSVGElement, scale: Scale): (s: Stretch) => void {
  const ink = inkOf(svg, '.heart', 'fill');
  const height = viewBox(svg)[3];
  const group = document.createElementNS(SVG, 'g');
  group.setAttribute('class', 'chosen');
  const rect = document.createElementNS(SVG, 'rect');
  rect.setAttribute('y', '4');
  rect.setAttribute('height', String(height - 8));
  rect.setAttribute('fill', ink);
  rect.setAttribute('fill-opacity', '0.05');
  const edges = [0, 1].map(() => {
    const edge = document.createElementNS(SVG, 'line');
    edge.setAttribute('y1', '4');
    edge.setAttribute('y2', String(height - 4));
    edge.setAttribute('stroke', ink);
    edge.setAttribute('stroke-opacity', '0.35');
    edge.setAttribute('stroke-width', '1');
    return edge;
  });
  group.append(rect, ...edges);
  svg.prepend(group);
  return (stretch) => {
    const left = scaleX(scale, stretch.from);
    const right = scaleX(scale, stretch.to);
    rect.setAttribute('x', left.toFixed(1));
    rect.setAttribute('width', (right - left).toFixed(1));
    edges.forEach((edge, i) => {
      const x = (i === 0 ? left : right).toFixed(1);
      edge.setAttribute('x1', x);
      edge.setAttribute('x2', x);
    });
  };
}

function braid(draw: CloselyDraw, reading: Reading, updates: ((s: Stretch) => void)[]): HTMLElement {
  const sentence = el('p', { class: 'sentence braid-sentence' });
  const line = el('p', { class: 'picture-line' });
  const inner = el('div', { class: 'braid-inner' });
  const holder = el('div', { class: 'braid' }, inner);
  updates.push((stretch) => {
    const breathed = reading.breaths.some((b) => b.start < stretch.to && b.start + b.inhale > stretch.from);
    sentence.textContent = breathed ? SENTENCES.braid : SENTENCES.noBreath;
    line.textContent = '';
    inner.replaceChildren();
    inner.style.width = `${Math.max(100, ((stretch.to - stretch.from) / BRAID_SECS_PER_SCREEN) * 100)}%`;
    holder.scrollLeft = 0;
    const drawn = attempt(() => draw.braid(stretch), inner);
    if (!drawn) return;
    inner.append(picture(drawn.svg, 'braid-picture'));
    const svg = inner.querySelector('svg');
    if (!svg) return;
    inner.append(ticks(drawn.scale, viewBox(svg)[2], BRAID_TICK_SECS, timeText));
    const span: RingSpan = { radius: 0, reach: 0, from: stretch.from, to: stretch.to };
    svg.addEventListener('pointermove', (event) => {
      const point = pointIn(svg, event);
      const breath = point && breathNear(reading.breaths, span, timeAt(drawn.scale, point.x));
      line.textContent = breath ? breathLine(breath) : '';
    });
    svg.addEventListener('pointerleave', () => (line.textContent = ''));
  });
  return el('div', { class: 'closely-part' }, sentence, holder, line);
}

function cloud(draw: CloselyDraw, updates: ((s: Stretch) => void)[]): HTMLElement {
  const holder = el('div', { class: 'cloud' });
  const range = el('p', { class: 'cloud-range' });
  updates.push((stretch) => {
    holder.replaceChildren();
    range.textContent = '';
    const drawn = attempt(() => draw.cloud(stretch), holder);
    if (!drawn) return;
    holder.append(picture(drawn.svg, 'cloud-picture'));
    if (drawn.range) {
      range.textContent = `${Math.round(drawn.range[0])}–${Math.round(drawn.range[1])} ms on both axes`;
    }
  });
  return el(
    'div',
    { class: 'closely-part cloud-part' },
    el('div', { class: 'cloud-square' }, holder, range),
    el('p', { class: 'sentence' }, SENTENCES.cloud),
  );
}

/** Time labels under a picture, every `every` seconds of its scale. */
function ticks(scale: Scale, width: number, every: number, label: (t: number) => string): HTMLElement {
  const row = el('div', { class: 'ticks' });
  for (let t = Math.ceil(scale.from / every) * every; t <= scale.to; t += every) {
    const at = (scaleX(scale, t) / width) * 100;
    const tick = el('span', { class: at < 1 ? 'first' : at > 99 ? 'last' : '' }, label(t));
    tick.style.left = `${at}%`;
    row.append(tick);
  }
  return row;
}

/** Runs `make`; if it throws, says why in `place` instead. */
function attempt<T>(make: () => T, place: HTMLElement): T | null {
  try {
    return make();
  } catch (err) {
    place.append(el('p', { class: 'notice small' }, err instanceof Error ? err.message : String(err)));
    return null;
  }
}

function scaleX(scale: Scale, t: number): number {
  return scale.left + ((t - scale.from) / (scale.to - scale.from)) * (scale.right - scale.left);
}

function sameStretch(a: Stretch, b: Stretch): boolean {
  return Math.abs(a.from - b.from) < 1e-6 && Math.abs(a.to - b.to) < 1e-6;
}

function viewBox(svg: SVGSVGElement): [number, number, number, number] {
  const values = (svg.getAttribute('viewBox') ?? '0 0 1 1').trim().split(/[\s,]+/).map(Number);
  return [values[0] ?? 0, values[1] ?? 0, values[2] ?? 1, values[3] ?? 1];
}

/** Where a pointer is in the picture's own viewBox units. */
function pointIn(svg: SVGSVGElement, event: MouseEvent): { x: number; y: number } | null {
  const rect = svg.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const [x, y, width, height] = viewBox(svg);
  return {
    x: x + ((event.clientX - rect.left) / rect.width) * width,
    y: y + ((event.clientY - rect.top) / rect.height) * height,
  };
}

/** The ink a picture is drawn in, read from the element that carries it. */
function inkOf(svg: SVGSVGElement, selector: string, attribute: string): string {
  return svg.querySelector(selector)?.getAttribute(attribute) ?? 'currentColor';
}
```

**File:** `web/src/sit.ts`
```typescript
import { type Closely, readClosely } from './closely';
import { el, picture } from './dom';
import type { Kind } from './downloads';
import { fitLegend, LEGEND_FONT, LEGEND_FONT_SIZE, legendPath } from './legend';
import type { Theme } from './theme';
import type { Legend, Opened, Row } from './types';
import { clockTime, lengthText } from './wall';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SVG = 'http://www.w3.org/2000/svg';

/** "Thursday 17 December 2026 · 6:40 am · zazen · 20 min", in the sit's own local time. */
export function metaLine(startedAt: string, practice: string, durationSecs: number): string {
  const [year, month, day] = startedAt.slice(0, 10).split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  const date = `${weekday} ${day} ${MONTHS[month - 1]} ${year}`;
  return `${date} · ${clockTime(startedAt)} · ${practice} · ${lengthText(durationSecs)}`;
}

export interface SitLook {
  theme: Theme;
  draw: (opened: Opened, theme: Theme) => string;
  measure: (text: string) => number;
  closely: Closely;
}

export interface SitActions {
  download(kind: Kind): void;
  downloadSession(): void;
  /** Settles once the sit is in the trash or the page has said why it isn't. */
  remove(): Promise<void>;
}

/** The note as it runs around this sit's cover. */
export function legendText(opened: Opened, measure: (text: string) => number): string {
  const note = opened.seal.caption.note ?? '';
  return fitLegend(note, opened.legend.sweep * opened.legend.radius, measure);
}

export function sitPage(opened: Opened, look: SitLook, actions: SitActions): HTMLElement {
  const { summary, seal } = opened;
  const cover = picture(look.draw(opened, look.theme), 'cover');
  addLegend(cover, opened.legend, legendText(opened, look.measure));
  const { coverLine, section } = readClosely(opened, cover, look.closely);
  return el(
    'article',
    { class: 'sit-page' },
    cover,
    coverLine,
    el('p', { class: 'meta' }, metaLine(summary.startedAt, summary.practice, summary.durationSecs)),
    seal.caption.note ? el('p', { class: 'note' }, seal.caption.note) : null,
    section,
    details(opened.rows),
    keep(actions),
  );
}

function addLegend(cover: HTMLElement, legend: Legend, text: string): void {
  const svg = cover.querySelector('svg');
  if (!svg || !text) return;
  const ink = svg.querySelector('g')?.getAttribute('stroke') ?? 'currentColor';
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('id', 'legend');
  path.setAttribute('d', legendPath(legend));
  path.setAttribute('fill', 'none');
  const defs = document.createElementNS(SVG, 'defs');
  defs.append(path);
  const along = document.createElementNS(SVG, 'textPath');
  along.setAttribute('href', '#legend');
  along.textContent = text;
  const label = document.createElementNS(SVG, 'text');
  label.setAttribute('font-family', LEGEND_FONT);
  label.setAttribute('font-style', 'italic');
  label.setAttribute('font-size', String(LEGEND_FONT_SIZE));
  label.setAttribute('fill', ink);
  label.setAttribute('fill-opacity', '0.85');
  label.append(along);
  svg.append(defs, label);
}

function details(rows: Row[]): HTMLElement {
  const table = el('table', { class: 'rows' });
  for (const row of rows) {
    table.append(
      el(
        'tr',
        {},
        el('td', { class: 'label' }, row.label),
        el('td', {}, row.value, row.explanation ? el('span', { class: 'why' }, row.explanation) : null),
      ),
    );
  }
  return el('details', { class: 'details' }, el('summary', {}, 'Details'), table);
}

function keep(actions: SitActions): HTMLElement {
  const button = (label: string, run: () => void, className = 'link') => {
    const node = el('button', { class: className, type: 'button' }, label);
    node.addEventListener('click', run);
    return node;
  };
  const remove = button(
    'delete this sit…',
    async () => {
      remove.disabled = true;
      try {
        await actions.remove();
      } finally {
        remove.disabled = false;
      }
    },
    'link quiet',
  );
  return el(
    'section',
    { class: 'keep' },
    el('h3', {}, 'Keep'),
    el(
      'p',
      {},
      button('seal as PNG', () => actions.download('seal')),
      button('with its words', () => actions.download('words')),
      button('plotter SVG', () => actions.download('plotter')),
      button('hanko', () => actions.download('hanko')),
      button('session file', () => actions.downloadSession()),
    ),
    el('p', {}, remove),
  );
}
```

**File:** `web/src/wasm.ts`
```typescript
import init, { braidSvg, hankoSvg, inkScrollSvg, openSit, plotterSvg, poincareSvg, sealSvg } from './wasm/pulse_wasm.js';
import type { Stretch } from './stretch';
import type { Theme } from './theme';
import type { Cloud, Opened, Picture, Seal } from './types';

export function loadCore(): Promise<unknown> {
  return init();
}

export function open(sessionJson: string): Opened {
  return JSON.parse(openSit(sessionJson));
}

export function sealPicture(seal: Seal, theme: Theme): string {
  return sealSvg(JSON.stringify(seal), theme);
}

export function plotterPicture(seal: Seal): string {
  return plotterSvg(JSON.stringify(seal));
}

export function hankoPicture(seal: Seal): string {
  return hankoSvg(JSON.stringify(seal));
}

/** `reading` is the opened sit's reading as JSON, kept so it isn't serialized for every picture. */
export function inkScrollPicture(reading: string, practice: string, theme: Theme): Picture {
  return JSON.parse(inkScrollSvg(reading, practice, theme));
}

export function braidPicture(reading: string, practice: string, theme: Theme, stretch: Stretch): Picture {
  return JSON.parse(braidSvg(reading, practice, theme, stretch.from, stretch.to));
}

export function cloudPicture(reading: string, practice: string, theme: Theme, stretch: Stretch): Cloud {
  return JSON.parse(poincareSvg(reading, practice, theme, stretch.from, stretch.to));
}
```

**File:** `web/src/main.ts`
```typescript
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import './style.css';

import { el, prose } from './dom';
import { downloadName, type Kind, saveFile, sealPng } from './downloads';
import { LEGEND_FONT, LEGEND_FONT_SIZE } from './legend';
import { prefCookie, readPref } from './prefs';
import { parseRoute } from './routes';
import { guessHemisphere, type Hemisphere, HEMISPHERE_KEY } from './season';
import { legendText, metaLine, sitPage } from './sit';
import { cantStart } from './start';
import type { Stretch } from './stretch';
import { FolderStore, type SessionStore } from './store';
import { chosenTheme, otherTheme, PAPER, TEXT, type Theme, THEME_KEY } from './theme';
import { captureToken } from './token';
import { type Feedback, trashWithUndo } from './trash';
import type { Opened } from './types';
import { KeptWall, wallPage } from './wall';
import {
  braidPicture,
  cloudPicture,
  hankoPicture,
  inkScrollPicture,
  loadCore,
  open,
  plotterPicture,
  sealPicture,
} from './wasm';
import { wordsPng } from './words';

const TOAST_MS = 8000;

interface Page {
  store: SessionStore;
  theme: Theme;
  hemisphere: Hemisphere;
  kept: KeptWall;
  showing: { element: HTMLElement; look: string } | null;
  sit: OpenedSit | null;
}

/** The sit on the page, kept so a new theme or stretch never analyzes it again. */
interface OpenedSit {
  file: string;
  session: string;
  opened: Opened;
  reading: string;
  stretch: Stretch | null;
}

async function boot(): Promise<void> {
  const { token, route } = captureToken(location.hash, localStorage);
  if (location.hash !== route) history.replaceState(null, '', route);
  const system = matchMedia('(prefers-color-scheme: dark)');
  const saved = readPref(document.cookie, HEMISPHERE_KEY);
  const page: Page = {
    store: new FolderStore(token),
    theme: chosenTheme(readPref(document.cookie, THEME_KEY), system.matches),
    hemisphere:
      saved === 'north' || saved === 'south'
        ? saved
        : guessHemisphere(Intl.DateTimeFormat().resolvedOptions().timeZone),
    kept: new KeptWall(),
    showing: null,
    sit: null,
  };
  document.documentElement.dataset.theme = page.theme;
  await loadCore();
  addEventListener('hashchange', () => void render(page));
  system.addEventListener('change', () => {
    const theme = chosenTheme(readPref(document.cookie, THEME_KEY), system.matches);
    if (theme !== page.theme) {
      page.theme = theme;
      void render(page);
    }
  });
  await render(page);
}

async function render(page: Page): Promise<void> {
  if (page.showing) {
    page.kept.keep(page.showing.element, page.showing.look, scrollY);
    page.showing = null;
  }
  document.documentElement.dataset.theme = page.theme;
  const app = document.getElementById('app')!;
  const main = el('main', {});
  app.replaceChildren(header(page), main, footer(page));
  const route = parseRoute(location.hash);
  try {
    if (route.page === 'wall') {
      page.sit = null;
      const look = `${page.theme}|${page.hemisphere}`;
      const kept = page.kept.take(look);
      const wall =
        kept?.element ??
        wallPage(await page.store.list(), {
          theme: page.theme,
          hemisphere: page.hemisphere,
          draw: (sit, theme) => sealPicture(sit.seal, theme),
        });
      main.append(wall);
      page.showing = { element: wall, look };
      scrollTo(0, kept?.scrollY ?? 0);
    } else {
      if (page.sit?.file !== route.file) scrollTo(0, 0);
      const sit = await openedSit(page, route.file);
      const { opened, session } = sit;
      const practice = opened.summary.practice;
      const theme = page.theme;
      await document.fonts.load(`italic 100px ${LEGEND_FONT}`);
      const measure = measurer();
      main.append(
        el('a', { class: 'back', href: '#/' }, '← all sits'),
        sitPage(
          opened,
          {
            theme,
            draw: (o, t) => sealPicture(o.seal, t),
            measure,
            closely: {
              draw: {
                inkScroll: () => inkScrollPicture(sit.reading, practice, theme),
                braid: (stretch) => braidPicture(sit.reading, practice, theme, stretch),
                cloud: (stretch) => cloudPicture(sit.reading, practice, theme, stretch),
              },
              stretch: sit.stretch,
              chose: (stretch) => (sit.stretch = stretch),
            },
          },
          {
            download: (kind) => void download(kind, opened, theme, measure).catch(failed),
            downloadSession: () => saveFile(new Blob([session], { type: 'application/json' }), route.file),
            remove: () => trashWithUndo(page.store, route.file, feedback(page)),
          },
        ),
      );
    }
  } catch (err) {
    main.append(el('p', { class: 'notice' }, ...prose(message(err))));
    if (route.page === 'sit') main.append(el('a', { class: 'back', href: '#/' }, '← all sits'));
  }
}

async function openedSit(page: Page, file: string): Promise<OpenedSit> {
  if (page.sit?.file === file) return page.sit;
  const session = await page.store.get(file);
  const opened = open(session);
  page.sit = { file, session, opened, reading: JSON.stringify(opened.reading), stretch: null };
  return page.sit;
}

function measurer(): (text: string) => number {
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = `italic 100px ${LEGEND_FONT}`;
  return (text) => (context.measureText(text).width / 100) * LEGEND_FONT_SIZE;
}

async function download(kind: Kind, opened: Opened, theme: Theme, measure: (text: string) => number): Promise<void> {
  const { summary, seal } = opened;
  const name = (extension: string) => downloadName(summary.startedAt, summary.practice, kind, extension);
  if (kind === 'seal') {
    saveFile(await sealPng(sealPicture(seal, theme), 2048, PAPER[theme]), name('png'));
  } else if (kind === 'hanko') {
    saveFile(await sealPng(hankoPicture(seal), 1024, null), name('png'));
  } else if (kind === 'plotter') {
    saveFile(new Blob([plotterPicture(seal)], { type: 'image/svg+xml' }), name('svg'));
  } else {
    await document.fonts.load('700 30px Lato');
    const svg = sealPicture(seal, theme);
    const words = await wordsPng({
      seal: svg,
      legend: opened.legend,
      legendText: legendText(opened, measure),
      meta: metaLine(summary.startedAt, summary.practice, summary.durationSecs),
      note: seal.caption.note ?? '',
      paper: PAPER[theme],
      ink: svg.match(/stroke="(#[0-9a-f]{6})"/)?.[1] ?? TEXT[theme],
      text: TEXT[theme],
    });
    saveFile(words, name('png'));
  }
}

function feedback(page: Page): Feedback {
  return {
    show: toast,
    goTo: (hash) => {
      page.kept.forget();
      page.showing = null;
      if (location.hash === hash) void render(page);
      else location.hash = hash;
    },
  };
}

function toast(text: string, undo?: () => Promise<void>): void {
  document.querySelector('.toast')?.remove();
  const note = el('div', { class: 'toast', role: 'status' }, ...prose(text));
  if (undo) {
    const button = el('button', { class: 'link', type: 'button' }, 'undo');
    button.addEventListener('click', () => {
      note.remove();
      void undo();
    });
    note.append(' · ', button);
  }
  document.body.append(note);
  setTimeout(() => note.remove(), TOAST_MS);
}

function failed(err: unknown): void {
  toast(message(err));
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function header(page: Page): HTMLElement {
  const toggle = el('button', { class: 'theme', type: 'button', 'aria-label': 'Switch light and dark' }, '◐');
  toggle.addEventListener('click', () => {
    page.theme = otherTheme(page.theme);
    document.cookie = prefCookie(THEME_KEY, page.theme);
    void render(page);
  });
  return el('header', {}, el('a', { class: 'word', href: '#/' }, 'pulse'), toggle);
}

function footer(page: Page): HTMLElement {
  const other: Hemisphere = page.hemisphere === 'north' ? 'south' : 'north';
  const flip = el('button', { class: 'link', type: 'button' }, `use the ${other}ern seasons`);
  flip.addEventListener('click', () => {
    page.hemisphere = other;
    document.cookie = prefCookie(HEMISPHERE_KEY, other);
    void render(page);
  });
  return el('footer', {}, `Seasons follow the ${page.hemisphere}ern hemisphere · `, flip);
}

boot().catch((err) => cantStart(document.getElementById('app')!, err));
```

**File:** `web/src/style.css`
```css
/* Until the page has chosen a theme, the colors follow the system's. */
:root {
  --paper: light-dark(#f3f1eb, #12161d);
  --ink: light-dark(#2c241e, #e8e1d5);
  --quiet: light-dark(rgba(44, 36, 30, 0.62), rgba(232, 225, 213, 0.62));
  --line: rgba(128, 120, 110, 0.22);
  --display: 'Cormorant Garamond', Georgia, serif;
  --ui: 'Lato', 'Helvetica Neue', sans-serif;
  color-scheme: light dark;
}

[data-theme='light'] {
  color-scheme: light;
}

[data-theme='dark'] {
  color-scheme: dark;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--ui);
}

a {
  color: inherit;
}

#app {
  max-width: 960px;
  margin: 0 auto;
  padding: 16px 24px 32px;
}

header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.word {
  font-family: var(--display);
  font-size: 28px;
  text-decoration: none;
}

button.theme,
button.link {
  background: none;
  border: none;
  color: var(--quiet);
  cursor: pointer;
  font: inherit;
  padding: 4px;
}

button.theme {
  font-size: 18px;
}

button.link {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.month {
  font-family: var(--display);
  font-weight: 400;
  font-size: 24px;
  margin: 24px 0 10px;
}

.wall {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 12px;
}

.tile {
  position: relative;
  display: block;
  border-radius: 6px;
  padding: 8px 8px 6px;
  text-decoration: none;
  text-align: center;
}

.tile-seal svg {
  display: block;
  width: 100%;
  height: auto;
}

.tile-date {
  font-size: 11px;
  color: var(--quiet);
}

.tile-about {
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translateX(-50%);
  background: var(--ink);
  color: var(--paper);
  font-size: 11px;
  padding: 4px 8px;
  border-radius: 4px;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.15s;
}

.tile:hover .tile-about,
.tile:focus-visible .tile-about {
  opacity: 1;
}

.empty,
.notice {
  font-family: var(--display);
  font-size: 21px;
  margin: 48px 0 16px;
}

code {
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 0.85em;
}

.problems-title,
.problems {
  color: var(--quiet);
  font-size: 12px;
}

footer {
  margin-top: 40px;
  color: var(--quiet);
  font-size: 12px;
}

.back {
  display: inline-block;
  margin: 12px 0;
  font-size: 13px;
  color: var(--quiet);
}

.sit-page {
  max-width: 640px;
  margin: 0 auto;
  text-align: center;
}

.cover svg {
  display: block;
  width: 100%;
  height: auto;
}

.meta {
  font-size: 11px;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  color: var(--quiet);
  margin: 6px 0 4px;
}

.note {
  font-family: var(--display);
  font-style: italic;
  font-size: 22px;
  margin: 4px 0 20px;
}

.details {
  text-align: left;
  margin: 8px 0 16px;
}

.details summary {
  font-family: var(--display);
  font-size: 19px;
  cursor: pointer;
}

table.rows {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  margin-top: 6px;
}

table.rows td {
  padding: 5px 4px;
  vertical-align: top;
  border-top: 1px solid var(--line);
}

table.rows td.label {
  width: 130px;
  color: var(--quiet);
}

table.rows .why {
  display: block;
  color: var(--quiet);
  font-size: 12px;
}

.keep {
  text-align: left;
  font-size: 13px;
}

.keep h3 {
  font-family: var(--display);
  font-weight: 400;
  font-size: 19px;
  margin: 14px 0 4px;
}

.keep button.link {
  color: var(--ink);
  margin-right: 10px;
}

.keep button.quiet {
  color: var(--quiet);
}

.cover svg {
  cursor: pointer;
}

.picture-line {
  min-height: 1.5em;
  margin: 2px 0 4px;
  font-size: 12px;
  color: var(--quiet);
  font-variant-numeric: tabular-nums;
}

.closely {
  text-align: left;
  margin: 12px 0 8px;
}

.closely-part {
  margin: 26px 0 4px;
}

.sentence {
  font-family: var(--display);
  font-size: 17px;
  line-height: 1.35;
  margin: 0 0 10px;
}

.stretch-buttons {
  font-size: 13px;
  margin: 0;
}

button.stretch {
  text-decoration: none;
  padding: 3px 7px;
  border-radius: 4px;
}

button.stretch[aria-pressed='true'] {
  color: var(--ink);
  background: var(--line);
}

.stretch-buttons .unit {
  color: var(--quiet);
  font-size: 12px;
  margin-left: 2px;
}

.ink-scroll {
  touch-action: pan-y;
  cursor: crosshair;
}

.ink-scroll-picture svg,
.braid-picture svg,
.cloud-picture svg {
  display: block;
  width: 100%;
  height: auto;
}

.ticks {
  position: relative;
  height: 16px;
  font-size: 10px;
  color: var(--quiet);
}

.ticks span {
  position: absolute;
  top: 2px;
  transform: translateX(-50%);
  white-space: nowrap;
}

.ticks span.first {
  transform: none;
}

.ticks span.last {
  transform: translateX(-100%);
}

.braid {
  overflow-x: auto;
  overscroll-behavior-x: contain;
}

.braid-inner {
  position: relative;
}

.cloud-part {
  display: grid;
  grid-template-columns: minmax(0, 280px) 1fr;
  gap: 20px;
  align-items: start;
}

.cloud {
  aspect-ratio: 1;
  border-left: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}

.cloud-range {
  font-size: 11px;
  color: var(--quiet);
  margin: 4px 0 0;
}

.notice.small {
  font-size: 15px;
  margin: 8px 0;
}

@media (max-width: 560px) {
  .cloud-part {
    grid-template-columns: 1fr;
  }

  .cloud-part .sentence {
    order: -1;
  }

  .cloud-square {
    max-width: 320px;
  }
}

.toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  background: var(--ink);
  color: var(--paper);
  font-size: 13px;
  padding: 8px 14px;
  border-radius: 6px;
}

.toast button.link {
  color: var(--paper);
  padding: 0;
}

@media (prefers-reduced-motion: reduce) {
  * {
    transition: none !important;
    animation: none !important;
  }
}
```

**File:** `web/src/pages.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sitPage } from './sit';
import type { Listed, Opened } from './types';
import { wallPage } from './wall';

const MARKUP = '<img src=x onerror="alert(1)"> & <b>';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g stroke="#123456"></g></svg>';

function listed(practice: string): Listed {
  return {
    file: '2026-12-17_0640_zazen.pulse.json',
    summary: { startedAt: '2026-12-17T06:40:00+09:00', practice, durationSecs: 1200 },
    seal: {},
  } as unknown as Listed;
}

const PICTURE = { svg: SVG, scale: { from: 0, to: 600, left: 0, right: 1 } };
const LOOK = {
  theme: 'dark' as const,
  draw: () => SVG,
  measure: (text: string) => text.length * 0.01,
  closely: {
    draw: { inkScroll: () => PICTURE, braid: () => PICTURE, cloud: () => ({ svg: SVG, range: null }) },
    stretch: null,
    chose: () => {},
  },
};
const ACTIONS = { download: () => {}, downloadSession: () => {}, remove: async () => {} };

function opened(note: string | null): Opened {
  return {
    summary: { startedAt: '2026-12-17T06:40:00+09:00', practice: MARKUP, durationSecs: 1200 },
    rows: [{ label: 'movement', value: '<i>1 moment</i>', explanation: '' }],
    seal: { practice: 'zazen', startAngle: 0, caption: { minutes: 20, practice: 'zazen', startedAt: '', note } },
    legend: { radius: 0.494, start: 0, sweep: 6 },
    rings: [{ radius: 0.392, reach: 0.02, from: 0, to: 600 }],
    reading: { duration: 600, ringSecs: 600, heart: [], breaths: [], settling: null },
  } as unknown as Opened;
}

describe('text from sit files', () => {
  it('shows on the wall as text, never as markup', () => {
    const page = wallPage(
      { sits: [listed(MARKUP)], problems: [`<b>odd</b>.pulse.json: not a pulse session file`] },
      { theme: 'light', hemisphere: 'north', draw: () => SVG },
    );
    expect(page.querySelector('img, b')).toBeNull();
    expect(page.querySelector('.tile-about')?.textContent).toBe(`${MARKUP} · 20 min`);
    expect(page.querySelector('.problems li')?.textContent).toContain('<b>odd</b>');
  });

  it('shows on the sit page, its legend, and its details as text, never as markup', () => {
    const note = '<script>alert(1)</script> & rain';
    const page = sitPage(opened(note), LOOK, ACTIONS);
    expect(page.querySelector('script, img, b, i')).toBeNull();
    expect(page.querySelector('.note')?.textContent).toBe(note);
    expect(page.querySelector('.meta')?.textContent).toContain(MARKUP);
    expect(page.querySelector('.cover textPath')?.textContent).toBe(note);
    expect(page.querySelector('.cover text')?.getAttribute('fill')).toBe('#123456');
    expect(page.querySelector('table.rows')?.textContent).toContain('<i>1 moment</i>');
  });
});

describe('a sit without a note', () => {
  it('has no legend and no note line', () => {
    const page = sitPage(opened(null), LOOK, ACTIONS);
    expect(page.querySelector('.cover text')).toBeNull();
    expect(page.querySelector('.note')).toBeNull();
    expect(page.querySelector('.meta')).not.toBeNull();
  });
});

describe('deleting from the sit page', () => {
  const deleteButton = (page: HTMLElement) =>
    [...page.querySelectorAll('button')].find((node) => node.textContent === 'delete this sit…')!;

  it('sends one delete however fast the button is clicked', () => {
    // #given
    let removals = 0;
    const remove = () => {
      removals += 1;
      return new Promise<void>(() => {});
    };
    const button = deleteButton(sitPage(opened(null), LOOK, { ...ACTIONS, remove }));
    // #when
    button.click();
    button.click();
    // #then
    expect(removals).toBe(1);
  });

  it('can be clicked again once a delete has finished without leaving the page', async () => {
    // #given
    let removals = 0;
    const remove = async () => {
      removals += 1;
    };
    const button = deleteButton(sitPage(opened(null), LOOK, { ...ACTIONS, remove }));
    // #when
    button.click();
    await new Promise((settled) => setTimeout(settled, 0));
    button.click();
    // #then
    expect(removals).toBe(2);
  });
});
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run && npx tsc --noEmit`
Expected: `79 passed`; the type check is clean.

- [ ] **Step 5: Commit**

```bash
git add web/src/closely.ts web/src/closely.test.ts web/src/sit.ts web/src/wasm.ts web/src/main.ts web/src/style.css web/src/pages.test.ts
git commit -m "Read a sit closely: choose a ring, see its braid and cloud

The cover becomes the way in: pointing at a dash reads that breath, a
ring or a stretch button chooses the stretch, and so does a drag across
the ink scroll. The braid and the cloud follow the stretch, and the
opened sit is kept so nothing is analyzed twice.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 11: Show a row of practice seals, each opening its practice's page

**Files:**
- Create: `web/src/practices.ts`
- Modify: `web/src/routes.ts` (`#/practice/<name>`, `practiceHref`), `web/src/wall.ts` (`MONTHS` exported; `KeptWall` keeps either page), `web/src/main.ts` (home with the row; the practice route; practice seals cached by theme and size), `web/src/wasm.ts` (`practiceSealPixels`), `web/src/style.css`
- Test: `web/src/practices.test.ts`, `web/src/routes.test.ts`

**Interfaces:**
- Consumes: `practiceSeal` (Task 8), `wallPage`, `lengthText`.
- Produces: `Route` gains `{ page: 'practice'; name }`; `practiceHref(name)`; `Practice { name, sits }`; `practices(listing)`; `usualLength(sits)`; `practiceHover(practice)`; `exposureSeals(practice)` (at most `MOST_RECENT = 100`); `practiceRow(list, draw) -> { element, paint }`; `PracticeLook { theme, hemisphere, draw, seal }`; `practicePage(list, name, look) -> { element, paint }`; `NO_SITS`.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/routes.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { parseRoute, practiceHref, sitHref } from './routes';

describe('routes', () => {
  it('opens on the wall', () => {
    expect(parseRoute('')).toEqual({ page: 'wall' });
    expect(parseRoute('#/')).toEqual({ page: 'wall' });
    expect(parseRoute('#/elsewhere')).toEqual({ page: 'wall' });
  });

  it('links to a sit by its file name', () => {
    const file = '2026-12-17_0640_open awareness.pulse.json';
    expect(parseRoute(sitHref(file))).toEqual({ page: 'sit', file });
  });

  it('treats a broken sit link as the wall', () => {
    expect(parseRoute('#/sit/%E0%A4%A')).toEqual({ page: 'wall' });
    expect(parseRoute('#/sit/')).toEqual({ page: 'wall' });
  });

  it('links to a practice by its name, however it is written', () => {
    // #given
    const names = ['zazen', 'open awareness', 'metta & <b>kindness</b>', 'walking/slow 100%', 'walking "slow"'];
    // #when
    const routes = names.map((name) => parseRoute(practiceHref(name)));
    // #then
    expect(routes).toEqual(names.map((name) => ({ page: 'practice', name })));
  });

  it('treats a broken practice link as the wall', () => {
    // #given
    const broken = ['#/practice/%E0%A4%A', '#/practice/'];
    // #when
    const routes = broken.map(parseRoute);
    // #then
    expect(routes).toEqual([{ page: 'wall' }, { page: 'wall' }]);
  });
});
```

**File:** `web/src/practices.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { exposureSeals, NO_SITS, practiceHover, practicePage, practiceRow, practices, usualLength } from './practices';
import type { Listed, Listing } from './types';

function sit(practice: string, day: number, durationSecs = 1200): Listed {
  const date = `2026-11-${String(day).padStart(2, '0')}`;
  return {
    file: `${date}_0640_${practice}.pulse.json`,
    summary: { startedAt: `${date}T06:40:00+09:00`, practice, durationSecs },
    seal: { practice, day },
    curve: [],
  } as unknown as Listed;
}

function listing(sits: Listed[]): Listing {
  return { sits, problems: [] };
}

describe('practices', () => {
  it('are grouped by the exact name recorded, most sits first', () => {
    // #given
    const sits = [sit('zazen', 9), sit('Zazen', 8), sit('breath', 7), sit('zazen', 6), sit('breath', 5), sit('zazen', 4)];
    // #when
    const found = practices(listing(sits)).map((p) => [p.name, p.sits.length]);
    // #then
    expect(found).toEqual([
      ['zazen', 3],
      ['breath', 2],
      ['Zazen', 1],
    ]);
  });

  it('break a tie in number of sits by name', () => {
    // #given
    const sits = [sit('walking', 3), sit('breath', 2)];
    // #when
    const names = practices(listing(sits)).map((p) => p.name);
    // #then
    expect(names).toEqual(['breath', 'walking']);
  });

  it('say how many sits and how long they usually are', () => {
    // #given
    const [three] = practices(listing([sit('zazen', 3, 1200), sit('zazen', 2, 2400), sit('zazen', 1, 1800)]));
    const [one] = practices(listing([sit('metta', 1, 1200)]));
    // #when
    const hovers = [practiceHover(three!), practiceHover(one!)];
    // #then
    expect(usualLength(three!.sits)).toBe(1800);
    expect(hovers).toEqual(['3 sits · usually 30 min', '1 sit · usually 20 min']);
  });

  it('draw their long exposure from at most the 100 most recent sits', () => {
    // #given
    const sits = Array.from({ length: 120 }, (_, i) => sit('zazen', 1 + (i % 28)));
    const [zazen] = practices(listing(sits));
    // #when
    const seals = exposureSeals(zazen!);
    // #then
    expect(seals).toHaveLength(100);
    expect(seals[0]).toBe(sits[0]!.seal);
  });
});

describe('the practice row', () => {
  it('links each practice to its page, with its name as text', () => {
    // #given
    const name = 'metta & <b>kindness</b>';
    // #when
    const { element } = practiceRow(practices(listing([sit(name, 1), sit(name, 2)])), () => document.createElement('canvas'));
    // #then
    const link = element.querySelector('a.practice')!;
    expect(link.getAttribute('href')).toBe('#/practice/metta%20%26%20%3Cb%3Ekindness%3C%2Fb%3E');
    expect(link.querySelector('b')).toBeNull();
    expect(link.querySelector('.practice-name')?.textContent).toBe(`${name} · 2`);
    expect(link.querySelector('.practice-about')?.textContent).toBe('2 sits · usually 20 min');
  });

  it('paints each practice seal once the row is on the page', () => {
    // #given
    const painted: string[] = [];
    const row = practiceRow(practices(listing([sit('zazen', 1), sit('breath', 2)])), (practice) => {
      painted.push(practice.name);
      return document.createElement('canvas');
    });
    // #when
    const before = [...painted];
    row.paint();
    // #then
    expect(before).toEqual([]);
    expect(painted).toEqual(['breath', 'zazen']);
    expect(row.element.querySelectorAll('.practice-seal canvas')).toHaveLength(2);
  });

  it('keeps the name as the link when a seal cannot be drawn, and says why', () => {
    // #given
    const row = practiceRow(practices(listing([sit('zazen', 1)])), () => {
      throw new Error('out of memory');
    });
    // #when
    row.paint();
    // #then
    const link = row.element.querySelector('a.practice')!;
    expect(link.querySelector('canvas')).toBeNull();
    expect(link.querySelector('.practice-name')?.textContent).toBe('zazen · 1');
    expect(link.querySelector('.practice-seal')?.getAttribute('title')).toBe('out of memory');
  });

  it('is empty when there are no sits', () => {
    // #given
    const none = practices(listing([]));
    // #when
    const { element } = practiceRow(none, () => document.createElement('canvas'));
    // #then
    expect(element.children).toHaveLength(0);
  });
});

const LOOK = {
  theme: 'light' as const,
  hemisphere: 'north' as const,
  draw: () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>',
  seal: () => document.createElement('canvas'),
};

describe('a practice page', () => {
  it('heads with its seal, its name, and how many sits since when', () => {
    // #given
    const list = practices(listing([sit('zazen', 9, 1200), sit('zazen', 5, 2400), sit('zazen', 2, 1800)]));
    // #when
    const { element } = practicePage(list, 'zazen', LOOK);
    // #then
    expect(element.querySelector('.practice-title')?.textContent).toBe('zazen');
    expect(element.querySelector('.practice-meta')?.textContent).toBe('3 sits since November 2026 · usually 30 minutes');
    expect(element.querySelector('.practice-head .sentence')?.textContent).toBe(
      'Your last 3 zazen sits, drawn faintly over one another.',
    );
  });

  it('paints its large seal once it is on the page', () => {
    // #given
    const list = practices(listing([sit('zazen', 9)]));
    // #when
    const page = practicePage(list, 'zazen', LOOK);
    const before = page.element.querySelectorAll('.practice-head canvas').length;
    page.paint();
    // #then
    expect(before).toBe(0);
    expect(page.element.querySelectorAll('.practice-head canvas')).toHaveLength(1);
    expect(page.element.querySelector('.practice-head .sentence')?.textContent).toBe(
      'Your one zazen sit, drawn faintly.',
    );
  });

  it('shows its sits as a wall', () => {
    // #given
    const list = practices(listing([sit('zazen', 9), sit('zazen', 5), sit('breath', 4)]));
    // #when
    const { element } = practicePage(list, 'zazen', LOOK);
    // #then
    expect(element.querySelectorAll('.wall .tile')).toHaveLength(2);
  });

  it('keeps an odd name as text', () => {
    // #given
    const name = '<img src=x onerror=alert(1)>';
    const list = practices(listing([sit(name, 9)]));
    // #when
    const { element } = practicePage(list, name, LOOK);
    // #then
    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('.practice-title')?.textContent).toBe(name);
  });

  it('says so when no sits of the practice are left', () => {
    // #given
    const list = practices(listing([sit('zazen', 9)]));
    // #when
    const { element } = practicePage(list, 'kinhin', LOOK);
    // #then
    expect(element.textContent).toBe(NO_SITS);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/routes.test.ts src/practices.test.ts`
Expected: FAIL: `practiceHref is not a function` in routes, and `Failed to resolve import "./practices"`.

- [ ] **Step 3: Implement**

The row and the large seal are painted after the page is showing (`setTimeout(paint, 0)` in `main.ts`), so the wall never waits for a long exposure; a drawn practice seal is kept for its theme and size until that practice's sits change.

**File:** `web/src/routes.ts`
```typescript
export type Route = { page: 'wall' } | { page: 'sit'; file: string } | { page: 'practice'; name: string };

const SIT = '#/sit/';
const PRACTICE = '#/practice/';

export function parseRoute(hash: string): Route {
  const sit = named(hash, SIT);
  if (sit) return { page: 'sit', file: sit };
  const practice = named(hash, PRACTICE);
  if (practice) return { page: 'practice', name: practice };
  return { page: 'wall' };
}

export function sitHref(file: string): string {
  return SIT + encodeURIComponent(file);
}

export function practiceHref(name: string): string {
  return PRACTICE + encodeURIComponent(name);
}

function named(hash: string, prefix: string): string | null {
  if (!hash.startsWith(prefix)) return null;
  try {
    return decodeURIComponent(hash.slice(prefix.length)) || null;
  } catch {
    return null;
  }
}
```

**File:** `web/src/practices.ts`
```typescript
import { el } from './dom';
import { practiceHref } from './routes';
import type { Hemisphere } from './season';
import type { Theme } from './theme';
import type { Listed, Listing, Seal } from './types';
import { lengthText, MONTHS, wallPage } from './wall';

export const MOST_RECENT = 100;
export const NO_SITS = 'There are no sits of this practice here anymore.';

/** A practice and its sits, newest first, as the listing has them. */
export interface Practice {
  name: string;
  sits: Listed[];
}

/** Sits grouped by the exact practice name recorded, most sits first, then by name. */
export function practices(listing: Listing): Practice[] {
  const groups = new Map<string, Listed[]>();
  for (const sit of listing.sits) {
    const name = sit.summary.practice;
    groups.set(name, [...(groups.get(name) ?? []), sit]);
  }
  return [...groups]
    .map(([name, sits]) => ({ name, sits }))
    .sort((a, b) => b.sits.length - a.sits.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The median length of the sits, in seconds. */
export function usualLength(sits: Listed[]): number {
  const lengths = sits.map((s) => s.summary.durationSecs).sort((a, b) => a - b);
  const middle = Math.floor(lengths.length / 2);
  return lengths.length % 2 ? lengths[middle]! : (lengths[middle - 1]! + lengths[middle]!) / 2;
}

/** "66 sits · usually 20 min". */
export function practiceHover(practice: Practice): string {
  const count = practice.sits.length;
  return `${count} ${count === 1 ? 'sit' : 'sits'} · usually ${lengthText(usualLength(practice.sits))}`;
}

/** The seals a practice's long exposure is drawn from: its most recent sits. */
export function exposureSeals(practice: Practice): Seal[] {
  return practice.sits.slice(0, MOST_RECENT).map((sit) => sit.seal);
}

/**
 * The row of practice seals above the wall. The seals are painted by `paint`,
 * once the row is on the page, so the wall never waits for them.
 */
export function practiceRow(
  list: Practice[],
  draw: (practice: Practice) => HTMLElement,
): { element: HTMLElement; paint: () => void } {
  const element = el('nav', { class: 'practices', 'aria-label': 'Practices' });
  const holders: [Practice, HTMLElement][] = [];
  for (const practice of list) {
    const holder = el('div', { class: 'practice-seal' });
    holders.push([practice, holder]);
    element.append(
      el(
        'a',
        { class: 'practice', href: practiceHref(practice.name), 'aria-label': `${practice.name}, ${practiceHover(practice)}` },
        holder,
        el('span', { class: 'practice-name' }, `${practice.name} · ${practice.sits.length}`),
        el('span', { class: 'practice-about', 'aria-hidden': 'true' }, practiceHover(practice)),
      ),
    );
  }
  const paint = () => {
    for (const [practice, holder] of holders) {
      try {
        holder.replaceChildren(draw(practice));
      } catch (err) {
        holder.setAttribute('title', err instanceof Error ? err.message : String(err));
      }
    }
  };
  return { element, paint };
}

export interface PracticeLook {
  theme: Theme;
  hemisphere: Hemisphere;
  draw: (sit: Listed, theme: Theme) => string;
  seal: (practice: Practice) => HTMLElement;
}

/**
 * The page of the practice called `name`, one of `list`: its long exposure,
 * large, and its sits as a wall. The seal is painted by `paint`, once the page
 * is showing.
 */
export function practicePage(
  list: Practice[],
  name: string,
  look: PracticeLook,
): { element: HTMLElement; paint: () => void } {
  const practice = list.find((p) => p.name === name);
  if (!practice) return { element: el('p', { class: 'notice' }, NO_SITS), paint: () => {} };
  const holder = el('div', { class: 'practice-seal large' });
  const count = practice.sits.length;
  const used = Math.min(count, MOST_RECENT);
  const [year, month] = practice.sits[count - 1]!.summary.startedAt.split('-');
  const since = `${MONTHS[Number(month) - 1]} ${year}`;
  const meta = `${count} ${count === 1 ? 'sit' : 'sits'} since ${since} · usually ${minutes(usualLength(practice.sits))}`;
  const sentence =
    used === 1
      ? `Your one ${name} sit, drawn faintly.`
      : `Your last ${used} ${name} sits, drawn faintly over one another.`;
  const head = el(
    'div',
    { class: 'practice-head' },
    holder,
    el(
      'div',
      { class: 'practice-words' },
      el('h1', { class: 'practice-title' }, name),
      el('p', { class: 'practice-meta' }, meta),
      el('p', { class: 'sentence' }, sentence),
    ),
  );
  const element = el('article', { class: 'practice-page' }, head, wallPage({ sits: practice.sits, problems: [] }, look));
  const paint = () => {
    try {
      holder.replaceChildren(look.seal(practice));
    } catch (err) {
      holder.replaceChildren(el('p', { class: 'notice small' }, err instanceof Error ? err.message : String(err)));
    }
  };
  return { element, paint };
}

function minutes(secs: number): string {
  const count = Math.max(1, Math.round(secs / 60));
  return `${count} ${count === 1 ? 'minute' : 'minutes'}`;
}
```

**File:** `web/src/wall.ts`
```typescript
import { el, picture } from './dom';
import { sitHref } from './routes';
import { type Hemisphere, seasonTint } from './season';
import type { Theme } from './theme';
import type { Listed, Listing } from './types';

export interface MonthGroup {
  label: string;
  sits: Listed[];
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Sits grouped by the month of their own local date, keeping the listing's newest-first order. */
export function byMonth(sits: Listed[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  for (const sit of sits) {
    const [year, month] = sit.summary.startedAt.split('-');
    const label = `${MONTHS[Number(month) - 1]} ${year}`;
    const last = groups[groups.length - 1];
    if (last?.label === label) last.sits.push(sit);
    else groups.push({ label, sits: [sit] });
  }
  return groups;
}

/** "Thu 17 · 6:40 am", in the sit's own local time. */
export function tileDate(startedAt: string): string {
  const [year, month, day] = startedAt.slice(0, 10).split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday} ${day} · ${clockTime(startedAt)}`;
}

export function clockTime(startedAt: string): string {
  const hour = Number(startedAt.slice(11, 13));
  const minute = startedAt.slice(14, 16);
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? 'am' : 'pm'}`;
}

export function lengthText(secs: number): string {
  return secs < 60 ? '<1 min' : `${Math.round(secs / 60)} min`;
}

export interface WallLook {
  theme: Theme;
  hemisphere: Hemisphere;
  draw: (sit: Listed, theme: Theme) => string;
}

export function wallPage(listing: Listing, look: WallLook): HTMLElement {
  const page = el('section', { class: 'wall-page' });
  if (listing.sits.length === 0) {
    page.append(el('p', { class: 'empty' }, 'No sits yet. Record one with ', el('code', {}, 'pulse sit'), '.'));
  }
  for (const group of byMonth(listing.sits)) {
    page.append(el('h2', { class: 'month' }, group.label));
    const grid = el('div', { class: 'wall' });
    for (const sit of group.sits) grid.append(tile(sit, look));
    page.append(grid);
  }
  if (listing.problems.length > 0) {
    const list = el('ul', { class: 'problems' });
    for (const problem of listing.problems) list.append(el('li', {}, problem));
    page.append(el('p', { class: 'problems-title' }, 'Couldn’t read:'), list);
  }
  return page;
}

function tile(sit: Listed, look: WallLook): HTMLElement {
  const about = `${sit.summary.practice} · ${lengthText(sit.summary.durationSecs)}`;
  const link = el(
    'a',
    { class: 'tile', href: sitHref(sit.file), 'aria-label': `${tileDate(sit.summary.startedAt)}, ${about}` },
    picture(look.draw(sit, look.theme), 'tile-seal'),
    el('span', { class: 'tile-date' }, tileDate(sit.summary.startedAt)),
    el('span', { class: 'tile-about', 'aria-hidden': 'true' }, about),
  );
  link.style.background = seasonTint(sit.summary.startedAt.slice(0, 10), look.hemisphere, look.theme);
  return link;
}

/**
 * The home or practice page as built, kept while a sit is open: coming back is
 * instant and lands where you left it. A page built for another look, or
 * before the sits changed, is never handed back.
 */
export class KeptWall {
  private kept: { element: HTMLElement; look: string; scrollY: number } | null = null;

  keep(element: HTMLElement, look: string, scrollY: number): void {
    this.kept = { element, look, scrollY };
  }

  take(look: string): { element: HTMLElement; scrollY: number } | null {
    const kept = this.kept;
    this.kept = null;
    return kept && kept.look === look ? { element: kept.element, scrollY: kept.scrollY } : null;
  }

  forget(): void {
    this.kept = null;
  }
}
```

**File:** `web/src/wasm.ts`
```typescript
import init, {
  braidSvg,
  hankoSvg,
  inkScrollSvg,
  openSit,
  plotterSvg,
  poincareSvg,
  practiceSeal,
  sealSvg,
} from './wasm/pulse_wasm.js';
import type { Stretch } from './stretch';
import type { Theme } from './theme';
import type { Cloud, Opened, Picture, Seal } from './types';

export function loadCore(): Promise<unknown> {
  return init();
}

export function open(sessionJson: string): Opened {
  return JSON.parse(openSit(sessionJson));
}

export function sealPicture(seal: Seal, theme: Theme): string {
  return sealSvg(JSON.stringify(seal), theme);
}

export function plotterPicture(seal: Seal): string {
  return plotterSvg(JSON.stringify(seal));
}

export function hankoPicture(seal: Seal): string {
  return hankoSvg(JSON.stringify(seal));
}

/** `reading` is the opened sit's reading as JSON, kept so it isn't serialized for every picture. */
export function inkScrollPicture(reading: string, practice: string, theme: Theme): Picture {
  return JSON.parse(inkScrollSvg(reading, practice, theme));
}

export function braidPicture(reading: string, practice: string, theme: Theme, stretch: Stretch): Picture {
  return JSON.parse(braidSvg(reading, practice, theme, stretch.from, stretch.to));
}

export function cloudPicture(reading: string, practice: string, theme: Theme, stretch: Stretch): Cloud {
  return JSON.parse(poincareSvg(reading, practice, theme, stretch.from, stretch.to));
}

/** RGBA pixels, `size` square, of the long exposure of `seals`. */
export function practiceSealPixels(seals: Seal[], size: number, theme: Theme): Uint8Array {
  return practiceSeal(JSON.stringify(seals), size, theme);
}
```

**File:** `web/src/main.ts`
```typescript
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import './style.css';

import { el, prose } from './dom';
import { downloadName, type Kind, saveFile, sealPng } from './downloads';
import { LEGEND_FONT, LEGEND_FONT_SIZE } from './legend';
import { prefCookie, readPref } from './prefs';
import { exposureSeals, type Practice, practicePage, practiceRow, practices } from './practices';
import { parseRoute } from './routes';
import { guessHemisphere, type Hemisphere, HEMISPHERE_KEY } from './season';
import { legendText, metaLine, sitPage } from './sit';
import { cantStart } from './start';
import type { Stretch } from './stretch';
import { FolderStore, type SessionStore } from './store';
import { chosenTheme, otherTheme, PAPER, TEXT, type Theme, THEME_KEY } from './theme';
import { captureToken } from './token';
import { type Feedback, trashWithUndo } from './trash';
import type { Listing, Opened } from './types';
import { KeptWall, wallPage } from './wall';
import {
  braidPicture,
  cloudPicture,
  hankoPicture,
  inkScrollPicture,
  loadCore,
  open,
  plotterPicture,
  practiceSealPixels,
  sealPicture,
} from './wasm';
import { wordsPng } from './words';

const TOAST_MS = 8000;
const ROW_SEAL_PX = 120;
const LARGE_SEAL_PX = 320;

interface Page {
  store: SessionStore;
  theme: Theme;
  hemisphere: Hemisphere;
  kept: KeptWall;
  showing: { element: HTMLElement; look: string } | null;
  sit: OpenedSit | null;
  practiceSeals: Map<string, HTMLCanvasElement>;
}

/** The sit on the page, kept so a new theme or stretch never analyzes it again. */
interface OpenedSit {
  file: string;
  session: string;
  opened: Opened;
  reading: string;
  stretch: Stretch | null;
}

async function boot(): Promise<void> {
  const { token, route } = captureToken(location.hash, localStorage);
  if (location.hash !== route) history.replaceState(null, '', route);
  const system = matchMedia('(prefers-color-scheme: dark)');
  const saved = readPref(document.cookie, HEMISPHERE_KEY);
  const page: Page = {
    store: new FolderStore(token),
    theme: chosenTheme(readPref(document.cookie, THEME_KEY), system.matches),
    hemisphere:
      saved === 'north' || saved === 'south'
        ? saved
        : guessHemisphere(Intl.DateTimeFormat().resolvedOptions().timeZone),
    kept: new KeptWall(),
    showing: null,
    sit: null,
    practiceSeals: new Map(),
  };
  document.documentElement.dataset.theme = page.theme;
  await loadCore();
  addEventListener('hashchange', () => void render(page));
  system.addEventListener('change', () => {
    const theme = chosenTheme(readPref(document.cookie, THEME_KEY), system.matches);
    if (theme !== page.theme) {
      page.theme = theme;
      void render(page);
    }
  });
  await render(page);
}

async function render(page: Page): Promise<void> {
  if (page.showing) {
    page.kept.keep(page.showing.element, page.showing.look, scrollY);
    page.showing = null;
  }
  document.documentElement.dataset.theme = page.theme;
  const app = document.getElementById('app')!;
  const main = el('main', {});
  app.replaceChildren(header(page), main, footer(page));
  const route = parseRoute(location.hash);
  try {
    if (route.page !== 'sit') {
      page.sit = null;
      const look = `${page.theme}|${page.hemisphere}|${route.page === 'wall' ? '' : route.name}`;
      const kept = page.kept.take(look);
      const built = kept
        ? null
        : route.page === 'wall'
          ? home(page, await page.store.list())
          : practiceView(page, await page.store.list(), route.name);
      const shown = kept?.element ?? built!.element;
      main.append(shown);
      page.showing = { element: shown, look };
      scrollTo(0, kept?.scrollY ?? 0);
      if (built) setTimeout(built.paint, 0);
    } else {
      if (page.sit?.file !== route.file) scrollTo(0, 0);
      const sit = await openedSit(page, route.file);
      const { opened, session } = sit;
      const practice = opened.summary.practice;
      const theme = page.theme;
      await document.fonts.load(`italic 100px ${LEGEND_FONT}`);
      const measure = measurer();
      main.append(
        el('a', { class: 'back', href: '#/' }, '← all sits'),
        sitPage(
          opened,
          {
            theme,
            draw: (o, t) => sealPicture(o.seal, t),
            measure,
            closely: {
              draw: {
                inkScroll: () => inkScrollPicture(sit.reading, practice, theme),
                braid: (stretch) => braidPicture(sit.reading, practice, theme, stretch),
                cloud: (stretch) => cloudPicture(sit.reading, practice, theme, stretch),
              },
              stretch: sit.stretch,
              chose: (stretch) => (sit.stretch = stretch),
            },
          },
          {
            download: (kind) => void download(kind, opened, theme, measure).catch(failed),
            downloadSession: () => saveFile(new Blob([session], { type: 'application/json' }), route.file),
            remove: () => trashWithUndo(page.store, route.file, feedback(page)),
          },
        ),
      );
    }
  } catch (err) {
    main.append(el('p', { class: 'notice' }, ...prose(message(err))));
    if (route.page === 'sit') main.append(el('a', { class: 'back', href: '#/' }, '← all sits'));
  }
}

function home(page: Page, listing: Listing): { element: HTMLElement; paint: () => void } {
  const row = practiceRow(practices(listing), (practice) => practiceCanvas(page, practice, ROW_SEAL_PX));
  const wall = wallPage(listing, {
    theme: page.theme,
    hemisphere: page.hemisphere,
    draw: (sit, theme) => sealPicture(sit.seal, theme),
  });
  return { element: el('div', { class: 'home' }, row.element, wall), paint: row.paint };
}

function practiceView(page: Page, listing: Listing, name: string): { element: HTMLElement; paint: () => void } {
  const view = practicePage(
    practices(listing),
    name,
    {
      theme: page.theme,
      hemisphere: page.hemisphere,
      draw: (sit, theme) => sealPicture(sit.seal, theme),
      seal: (practice) => practiceCanvas(page, practice, LARGE_SEAL_PX),
    },
  );
  return { element: el('div', {}, el('a', { class: 'back', href: '#/' }, '← all sits'), view.element), paint: view.paint };
}

/** A practice's long exposure, drawn at twice its size and kept for this theme until its sits change. */
function practiceCanvas(page: Page, practice: Practice, cssSize: number): HTMLCanvasElement {
  const key = [page.theme, cssSize, practice.name, practice.sits.length, practice.sits[0]?.file].join('|');
  const kept = page.practiceSeals.get(key);
  if (kept) return kept;
  const size = cssSize * 2;
  const pixels = practiceSealPixels(exposureSeals(practice), size, page.theme);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), size, size), 0, 0);
  page.practiceSeals.set(key, canvas);
  return canvas;
}

async function openedSit(page: Page, file: string): Promise<OpenedSit> {
  if (page.sit?.file === file) return page.sit;
  const session = await page.store.get(file);
  const opened = open(session);
  page.sit = { file, session, opened, reading: JSON.stringify(opened.reading), stretch: null };
  return page.sit;
}

function measurer(): (text: string) => number {
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = `italic 100px ${LEGEND_FONT}`;
  return (text) => (context.measureText(text).width / 100) * LEGEND_FONT_SIZE;
}

async function download(kind: Kind, opened: Opened, theme: Theme, measure: (text: string) => number): Promise<void> {
  const { summary, seal } = opened;
  const name = (extension: string) => downloadName(summary.startedAt, summary.practice, kind, extension);
  if (kind === 'seal') {
    saveFile(await sealPng(sealPicture(seal, theme), 2048, PAPER[theme]), name('png'));
  } else if (kind === 'hanko') {
    saveFile(await sealPng(hankoPicture(seal), 1024, null), name('png'));
  } else if (kind === 'plotter') {
    saveFile(new Blob([plotterPicture(seal)], { type: 'image/svg+xml' }), name('svg'));
  } else {
    await document.fonts.load('700 30px Lato');
    const svg = sealPicture(seal, theme);
    const words = await wordsPng({
      seal: svg,
      legend: opened.legend,
      legendText: legendText(opened, measure),
      meta: metaLine(summary.startedAt, summary.practice, summary.durationSecs),
      note: seal.caption.note ?? '',
      paper: PAPER[theme],
      ink: svg.match(/stroke="(#[0-9a-f]{6})"/)?.[1] ?? TEXT[theme],
      text: TEXT[theme],
    });
    saveFile(words, name('png'));
  }
}

function feedback(page: Page): Feedback {
  return {
    show: toast,
    goTo: (hash) => {
      page.kept.forget();
      page.showing = null;
      if (location.hash === hash) void render(page);
      else location.hash = hash;
    },
  };
}

function toast(text: string, undo?: () => Promise<void>): void {
  document.querySelector('.toast')?.remove();
  const note = el('div', { class: 'toast', role: 'status' }, ...prose(text));
  if (undo) {
    const button = el('button', { class: 'link', type: 'button' }, 'undo');
    button.addEventListener('click', () => {
      note.remove();
      void undo();
    });
    note.append(' · ', button);
  }
  document.body.append(note);
  setTimeout(() => note.remove(), TOAST_MS);
}

function failed(err: unknown): void {
  toast(message(err));
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function header(page: Page): HTMLElement {
  const toggle = el('button', { class: 'theme', type: 'button', 'aria-label': 'Switch light and dark' }, '◐');
  toggle.addEventListener('click', () => {
    page.theme = otherTheme(page.theme);
    document.cookie = prefCookie(THEME_KEY, page.theme);
    void render(page);
  });
  return el('header', {}, el('a', { class: 'word', href: '#/' }, 'pulse'), toggle);
}

function footer(page: Page): HTMLElement {
  const other: Hemisphere = page.hemisphere === 'north' ? 'south' : 'north';
  const flip = el('button', { class: 'link', type: 'button' }, `use the ${other}ern seasons`);
  flip.addEventListener('click', () => {
    page.hemisphere = other;
    document.cookie = prefCookie(HEMISPHERE_KEY, other);
    void render(page);
  });
  return el('footer', {}, `Seasons follow the ${page.hemisphere}ern hemisphere · `, flip);
}

boot().catch((err) => cantStart(document.getElementById('app')!, err));
```

**File:** `web/src/style.css`
```css
/* Until the page has chosen a theme, the colors follow the system's. */
:root {
  --paper: light-dark(#f3f1eb, #12161d);
  --ink: light-dark(#2c241e, #e8e1d5);
  --quiet: light-dark(rgba(44, 36, 30, 0.62), rgba(232, 225, 213, 0.62));
  --line: rgba(128, 120, 110, 0.22);
  --display: 'Cormorant Garamond', Georgia, serif;
  --ui: 'Lato', 'Helvetica Neue', sans-serif;
  color-scheme: light dark;
}

[data-theme='light'] {
  color-scheme: light;
}

[data-theme='dark'] {
  color-scheme: dark;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--ui);
}

a {
  color: inherit;
}

#app {
  max-width: 960px;
  margin: 0 auto;
  padding: 16px 24px 32px;
}

header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.word {
  font-family: var(--display);
  font-size: 28px;
  text-decoration: none;
}

button.theme,
button.link {
  background: none;
  border: none;
  color: var(--quiet);
  cursor: pointer;
  font: inherit;
  padding: 4px;
}

button.theme {
  font-size: 18px;
}

button.link {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.month {
  font-family: var(--display);
  font-weight: 400;
  font-size: 24px;
  margin: 24px 0 10px;
}

.wall {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 12px;
}

.tile {
  position: relative;
  display: block;
  border-radius: 6px;
  padding: 8px 8px 6px;
  text-decoration: none;
  text-align: center;
}

.tile-seal svg {
  display: block;
  width: 100%;
  height: auto;
}

.tile-date {
  font-size: 11px;
  color: var(--quiet);
}

.tile-about,
.practice-about {
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translateX(-50%);
  background: var(--ink);
  color: var(--paper);
  font-size: 11px;
  padding: 4px 8px;
  border-radius: 4px;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.15s;
}

.tile:hover .tile-about,
.tile:focus-visible .tile-about,
.practice:hover .practice-about,
.practice:focus-visible .practice-about {
  opacity: 1;
}

.practices {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  margin: 20px 0 4px;
}

.practice {
  position: relative;
  display: block;
  width: 120px;
  text-align: center;
  text-decoration: none;
}

.practice-seal {
  aspect-ratio: 1;
}

.practice-seal canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.practice-name {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--quiet);
  overflow-wrap: anywhere;
}

.practice-head {
  display: grid;
  grid-template-columns: minmax(0, 320px) 1fr;
  gap: 28px;
  align-items: center;
  margin: 8px 0 12px;
}

.practice-title {
  font-family: var(--display);
  font-weight: 400;
  font-size: 34px;
  margin: 0 0 4px;
  overflow-wrap: anywhere;
}

.practice-meta {
  font-size: 12px;
  color: var(--quiet);
  margin: 0 0 12px;
}

@media (max-width: 560px) {
  .practice-head {
    grid-template-columns: 1fr;
  }

  .practice-seal.large {
    width: 100%;
    max-width: 320px;
    margin: 0 auto;
  }
}

.empty,
.notice {
  font-family: var(--display);
  font-size: 21px;
  margin: 48px 0 16px;
}

code {
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 0.85em;
}

.problems-title,
.problems {
  color: var(--quiet);
  font-size: 12px;
}

footer {
  margin-top: 40px;
  color: var(--quiet);
  font-size: 12px;
}

.back {
  display: inline-block;
  margin: 12px 0;
  font-size: 13px;
  color: var(--quiet);
}

.sit-page {
  max-width: 640px;
  margin: 0 auto;
  text-align: center;
}

.cover svg {
  display: block;
  width: 100%;
  height: auto;
}

.meta {
  font-size: 11px;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  color: var(--quiet);
  margin: 6px 0 4px;
}

.note {
  font-family: var(--display);
  font-style: italic;
  font-size: 22px;
  margin: 4px 0 20px;
}

.details {
  text-align: left;
  margin: 8px 0 16px;
}

.details summary {
  font-family: var(--display);
  font-size: 19px;
  cursor: pointer;
}

table.rows {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  margin-top: 6px;
}

table.rows td {
  padding: 5px 4px;
  vertical-align: top;
  border-top: 1px solid var(--line);
}

table.rows td.label {
  width: 130px;
  color: var(--quiet);
}

table.rows .why {
  display: block;
  color: var(--quiet);
  font-size: 12px;
}

.keep {
  text-align: left;
  font-size: 13px;
}

.keep h3 {
  font-family: var(--display);
  font-weight: 400;
  font-size: 19px;
  margin: 14px 0 4px;
}

.keep button.link {
  color: var(--ink);
  margin-right: 10px;
}

.keep button.quiet {
  color: var(--quiet);
}

.cover svg {
  cursor: pointer;
}

.picture-line {
  min-height: 1.5em;
  margin: 2px 0 4px;
  font-size: 12px;
  color: var(--quiet);
  font-variant-numeric: tabular-nums;
}

.closely {
  text-align: left;
  margin: 12px 0 8px;
}

.closely-part {
  margin: 26px 0 4px;
}

.sentence {
  font-family: var(--display);
  font-size: 17px;
  line-height: 1.35;
  margin: 0 0 10px;
}

.stretch-buttons {
  font-size: 13px;
  margin: 0;
}

button.stretch {
  text-decoration: none;
  padding: 3px 7px;
  border-radius: 4px;
}

button.stretch[aria-pressed='true'] {
  color: var(--ink);
  background: var(--line);
}

.stretch-buttons .unit {
  color: var(--quiet);
  font-size: 12px;
  margin-left: 2px;
}

.ink-scroll {
  touch-action: pan-y;
  cursor: crosshair;
}

.ink-scroll-picture svg,
.braid-picture svg,
.cloud-picture svg {
  display: block;
  width: 100%;
  height: auto;
}

.ticks {
  position: relative;
  height: 16px;
  font-size: 10px;
  color: var(--quiet);
}

.ticks span {
  position: absolute;
  top: 2px;
  transform: translateX(-50%);
  white-space: nowrap;
}

.ticks span.first {
  transform: none;
}

.ticks span.last {
  transform: translateX(-100%);
}

.braid {
  overflow-x: auto;
  overscroll-behavior-x: contain;
}

.braid-inner {
  position: relative;
}

.cloud-part {
  display: grid;
  grid-template-columns: minmax(0, 280px) 1fr;
  gap: 20px;
  align-items: start;
}

.cloud {
  aspect-ratio: 1;
  border-left: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}

.cloud-range {
  font-size: 11px;
  color: var(--quiet);
  margin: 4px 0 0;
}

.notice.small {
  font-size: 15px;
  margin: 8px 0;
}

@media (max-width: 560px) {
  .cloud-part {
    grid-template-columns: 1fr;
  }

  .cloud-part .sentence {
    order: -1;
  }

  .cloud-square {
    max-width: 320px;
  }
}

.toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  background: var(--ink);
  color: var(--paper);
  font-size: 13px;
  padding: 8px 14px;
  border-radius: 6px;
}

.toast button.link {
  color: var(--paper);
  padding: 0;
}

@media (prefers-reduced-motion: reduce) {
  * {
    transition: none !important;
    animation: none !important;
  }
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run && npx tsc --noEmit`
Expected: `94 passed`; the type check is clean.

- [ ] **Step 5: Commit**

```bash
git add web/src/practices.ts web/src/practices.test.ts web/src/routes.ts web/src/routes.test.ts web/src/wall.ts web/src/wasm.ts web/src/main.ts web/src/style.css
git commit -m "Show a row of practice seals, each opening its practice's page

Above the wall, one long exposure per practice, most sits first; each
opens a page with that practice's seal, how many sits since when and how
long they usually are, and its sits. Seals are painted after the page
shows and kept per theme.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 12: Chart a practice's first 20 minutes and its weeks on its page

**Files:**
- Create: `web/src/charts.ts`
- Modify: `web/src/practices.ts` (`PracticeNumbers`; `PracticeLook.numbers`; the portrait and weeks parts), `web/src/main.ts` (the numbers from WASM), `web/src/wasm.ts` (`weeksOf`, `portraitOf`, `inkOf`), `web/src/style.css`
- Test: `web/src/charts.test.ts`, `web/src/practices.test.ts`

**Interfaces:**
- Consumes: `practiceWeeks`, `practicePortrait`, `practiceInk` (Task 8); `practicePage` (Task 11).
- Produces: `PortraitLine { name, ink, bands }`; `portraitChart(focus, others) -> HTMLElement`; `PORTRAIT_LATER`; `WeekMeasure { key, label, unit, convert, text }`; `WEEK_MEASURES` (settling, breath rate, variability); `WeeksLook { ink, from, to, fileOf }`; `weeksChart(weeks, measure, look) -> HTMLElement`; `PracticeNumbers { weeks(points), portrait(curves), ink(practice) }`.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/charts.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PORTRAIT_LATER, portraitChart, WEEK_MEASURES, weeksChart } from './charts';
import type { Band, Weeks } from './types';

function bands(median: (step: number) => number | null): (Band | null)[] {
  return Array.from({ length: 40 }, (_, step) => {
    const m = median(step);
    return m === null ? null : { median: m, low: m - 2, high: m + 2 };
  });
}

function sized(svg: SVGSVGElement): SVGSVGElement {
  const [, , width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0 }) as DOMRect;
  return svg;
}

function point(svg: SVGSVGElement, x: number, y: number): void {
  svg.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true }));
}

const ZAZEN = { name: 'zazen', ink: '#7a5c36', bands: bands((step) => 73 - step / 4) };
const BREATH = { name: 'breath', ink: '#3e7f78', bands: bands((step) => 75 - step / 3) };

describe('a practice portrait', () => {
  it('draws this practice bold with its middle half, and the others faint', () => {
    // #given
    const others = [BREATH];
    // #when
    const chart = portraitChart(ZAZEN, others);
    // #then
    expect(chart.querySelectorAll('path.focus-line')).toHaveLength(1);
    expect(chart.querySelectorAll('path.band')).toHaveLength(1);
    expect(chart.querySelectorAll('path.other-line')).toHaveLength(1);
    expect([...chart.querySelectorAll('text.name')].map((t) => t.textContent)).toEqual(['zazen', 'breath']);
  });

  it('leaves out the moments fewer than three sits reach', () => {
    // #given
    const gappy = { ...ZAZEN, bands: bands((step) => (step >= 10 && step < 14 ? null : 70)) };
    // #when
    const chart = portraitChart(gappy, []);
    // #then
    expect(chart.querySelectorAll('path.focus-line')).toHaveLength(2);
  });

  it('reads the moment under the pointer', () => {
    // #given
    const chart = portraitChart(ZAZEN, [BREATH]);
    document.body.replaceChildren(chart);
    const svg = sized(chart.querySelector('svg')!);
    // #when
    point(svg, 56 + (8.25 / 40) * 720, 100);
    // #then
    expect(chart.querySelector('.picture-line')?.textContent).toBe('at 4 min · usually 71 bpm · middle half 69–73');
  });

  it('keeps the practice names apart where their lines end close together', () => {
    // #given
    const close = { name: 'metta', ink: '#9a6420', bands: bands((step) => 73.2 - step / 4) };
    // #when
    const chart = portraitChart(ZAZEN, [close]);
    // #then
    const heights = [...chart.querySelectorAll('text.name')].map((t) => Number(t.getAttribute('y')));
    expect(Math.abs(heights[0]! - heights[1]!)).toBeGreaterThanOrEqual(13);
  });

  it('waits for three sits', () => {
    // #given
    const young = { ...ZAZEN, bands: bands(() => null) };
    // #when
    const chart = portraitChart(young, [BREATH]);
    // #then
    expect(chart.textContent).toBe(PORTRAIT_LATER);
    expect(chart.querySelector('svg')).toBeNull();
  });
});

const SETTLING = WEEK_MEASURES[0]!;
const WEEKS: Weeks = {
  dots: [
    { startedAt: '2026-11-02T07:00:00+09:00', value: 330 },
    { startedAt: '2026-11-04T07:00:00+09:00', value: 300 },
    { startedAt: '2026-11-25T07:00:00+09:00', value: 360 },
  ],
  line: [
    [
      { week: '2026-11-02', median: 315, count: 2 },
      { week: '2026-11-09', median: 315, count: 0 },
    ],
    [{ week: '2026-11-23', median: 360, count: 1 }],
  ],
  missing: [
    { startedAt: '2026-11-05T07:00:00+09:00', kind: 'noSettlingPoint' },
    { startedAt: '2026-11-06T07:00:00+09:00', kind: 'tooShort' },
  ],
};
const LOOK = {
  ink: '#7a5c36',
  from: '2026-11-02',
  to: '2026-11-25',
  fileOf: (startedAt: string) => `${startedAt.slice(0, 10)}_0700_zazen.pulse.json`,
};

describe('a practice over the weeks', () => {
  it('has a dot for every sit, each opening that sit', () => {
    // #given
    const weeks = WEEKS;
    // #when
    const chart = weeksChart(weeks, SETTLING, LOOK);
    // #then
    const links = [...chart.querySelectorAll('a.dot')].map((a) => a.getAttribute('href'));
    expect(links).toEqual([
      '#/sit/2026-11-02_0700_zazen.pulse.json',
      '#/sit/2026-11-04_0700_zazen.pulse.json',
      '#/sit/2026-11-25_0700_zazen.pulse.json',
    ]);
  });

  it('runs a line through the weekly medians, broken where sits stopped', () => {
    // #given
    const weeks = WEEKS;
    // #when
    const chart = weeksChart(weeks, SETTLING, LOOK);
    // #then
    expect(chart.querySelectorAll('path.week-line')).toHaveLength(1);
    expect(chart.querySelectorAll('circle:not(.missing):not(.dot-mark):not(.dot-reach)')).toHaveLength(0);
  });

  it('marks its scale at least twice however little the measure moved', () => {
    // #given
    const still: Weeks = {
      dots: [
        { startedAt: '2026-11-02T07:00:00+09:00', value: 330 },
        { startedAt: '2026-11-09T07:00:00+09:00', value: 345 },
      ],
      line: [],
      missing: [],
    };
    // #when
    const chart = weeksChart(still, SETTLING, LOOK);
    // #then
    expect(chart.querySelectorAll('text.tick:not(.month)').length).toBeGreaterThanOrEqual(2);
  });

  it('marks sits without the measure along the top, with a key', () => {
    // #given
    const weeks = WEEKS;
    // #when
    const chart = weeksChart(weeks, SETTLING, LOOK);
    // #then
    expect(chart.querySelectorAll('circle.missing')).toHaveLength(2);
    expect(chart.querySelector('text.key')?.textContent).toBe('○ no settling point · too short to say');
  });

  it('shows only dots before there are two weeks', () => {
    // #given
    const early: Weeks = { dots: WEEKS.dots.slice(0, 2), line: [], missing: [] };
    // #when
    const chart = weeksChart(early, SETTLING, LOOK);
    // #then
    expect(chart.querySelectorAll('path.week-line')).toHaveLength(0);
    expect(chart.querySelectorAll('a.dot')).toHaveLength(2);
    expect(chart.querySelector('text.key')).toBeNull();
  });

  it('reads the sit or the week under the pointer', () => {
    // #given
    const chart = weeksChart(WEEKS, SETTLING, LOOK);
    document.body.replaceChildren(chart);
    const svg = sized(chart.querySelector('svg')!);
    const dot = chart.querySelector('a.dot circle')!;
    const week = 44 + (3.5 / 23) * 806;
    // #when
    point(svg, Number(dot.getAttribute('cx')), Number(dot.getAttribute('cy')));
    const onDot = chart.querySelector('.picture-line')?.textContent;
    point(svg, week, 2);
    const onWeek = chart.querySelector('.picture-line')?.textContent;
    // #then
    expect(onDot).toBe('2 Nov · 5.5 min');
    expect(onWeek).toBe('week of 2 Nov · median 5.3 min · 2 sits');
  });

  it('is labeled with its measure and the months it spans', () => {
    // #given
    const weeks = WEEKS;
    // #when
    const chart = weeksChart(weeks, SETTLING, LOOK);
    // #then
    expect(chart.querySelector('.chart-head')?.textContent).toBe('settling minutes');
    expect(chart.querySelector('svg text.label')).toBeNull();
    expect([...chart.querySelectorAll('text.month')].map((t) => t.textContent)).toEqual(['Nov']);
  });
});
```

**File:** `web/src/practices.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PORTRAIT_LATER } from './charts';
import {
  exposureSeals,
  NO_SITS,
  type PracticeNumbers,
  practiceHover,
  practicePage,
  practiceRow,
  practices,
  usualLength,
} from './practices';
import type { Band, Listed, Listing, Measure, Weeks } from './types';

function sit(practice: string, day: number, durationSecs = 1200): Listed {
  const date = `2026-11-${String(day).padStart(2, '0')}`;
  return {
    file: `${date}_0640_${practice}.pulse.json`,
    summary: {
      startedAt: `${date}T06:40:00+09:00`,
      practice,
      durationSecs,
      settlingSecs: { measured: 300 + day },
      breathRate: { measured: 6 },
      rmssdMs: 'tooShort',
    },
    seal: { practice, day },
    curve: [day],
  } as unknown as Listed;
}

interface Asked {
  weeks: [string, Measure][][];
  portraits: (number | null)[][][];
}

function numbers(asked: Asked, failWeeks = false): PracticeNumbers {
  return {
    weeks: (points): Weeks => {
      asked.weeks.push(points);
      if (failWeeks) throw new Error('the weeks could not be counted');
      return { dots: [{ startedAt: points[0]![0], value: 300 }], line: [], missing: [] };
    },
    portrait: (curves): (Band | null)[] => {
      asked.portraits.push(curves);
      return curves.length >= 3 ? [{ median: 63, low: 61, high: 65 }] : [null];
    },
    ink: (name) => (name === 'zazen' ? '#7a5c36' : '#3e7f78'),
  };
}

function listing(sits: Listed[]): Listing {
  return { sits, problems: [] };
}

describe('practices', () => {
  it('are grouped by the exact name recorded, most sits first', () => {
    // #given
    const sits = [sit('zazen', 9), sit('Zazen', 8), sit('breath', 7), sit('zazen', 6), sit('breath', 5), sit('zazen', 4)];
    // #when
    const found = practices(listing(sits)).map((p) => [p.name, p.sits.length]);
    // #then
    expect(found).toEqual([
      ['zazen', 3],
      ['breath', 2],
      ['Zazen', 1],
    ]);
  });

  it('break a tie in number of sits by name', () => {
    // #given
    const sits = [sit('walking', 3), sit('breath', 2)];
    // #when
    const names = practices(listing(sits)).map((p) => p.name);
    // #then
    expect(names).toEqual(['breath', 'walking']);
  });

  it('say how many sits and how long they usually are', () => {
    // #given
    const [three] = practices(listing([sit('zazen', 3, 1200), sit('zazen', 2, 2400), sit('zazen', 1, 1800)]));
    const [one] = practices(listing([sit('metta', 1, 1200)]));
    // #when
    const hovers = [practiceHover(three!), practiceHover(one!)];
    // #then
    expect(usualLength(three!.sits)).toBe(1800);
    expect(hovers).toEqual(['3 sits · usually 30 min', '1 sit · usually 20 min']);
  });

  it('draw their long exposure from at most the 100 most recent sits', () => {
    // #given
    const sits = Array.from({ length: 120 }, (_, i) => sit('zazen', 1 + (i % 28)));
    const [zazen] = practices(listing(sits));
    // #when
    const seals = exposureSeals(zazen!);
    // #then
    expect(seals).toHaveLength(100);
    expect(seals[0]).toBe(sits[0]!.seal);
  });
});

describe('the practice row', () => {
  it('links each practice to its page, with its name as text', () => {
    // #given
    const name = 'metta & <b>kindness</b>';
    // #when
    const { element } = practiceRow(practices(listing([sit(name, 1), sit(name, 2)])), () => document.createElement('canvas'));
    // #then
    const link = element.querySelector('a.practice')!;
    expect(link.getAttribute('href')).toBe('#/practice/metta%20%26%20%3Cb%3Ekindness%3C%2Fb%3E');
    expect(link.querySelector('b')).toBeNull();
    expect(link.querySelector('.practice-name')?.textContent).toBe(`${name} · 2`);
    expect(link.querySelector('.practice-about')?.textContent).toBe('2 sits · usually 20 min');
  });

  it('paints each practice seal once the row is on the page', () => {
    // #given
    const painted: string[] = [];
    const row = practiceRow(practices(listing([sit('zazen', 1), sit('breath', 2)])), (practice) => {
      painted.push(practice.name);
      return document.createElement('canvas');
    });
    // #when
    const before = [...painted];
    row.paint();
    // #then
    expect(before).toEqual([]);
    expect(painted).toEqual(['breath', 'zazen']);
    expect(row.element.querySelectorAll('.practice-seal canvas')).toHaveLength(2);
  });

  it('keeps the name as the link when a seal cannot be drawn, and says why', () => {
    // #given
    const row = practiceRow(practices(listing([sit('zazen', 1)])), () => {
      throw new Error('out of memory');
    });
    // #when
    row.paint();
    // #then
    const link = row.element.querySelector('a.practice')!;
    expect(link.querySelector('canvas')).toBeNull();
    expect(link.querySelector('.practice-name')?.textContent).toBe('zazen · 1');
    expect(link.querySelector('.practice-seal')?.getAttribute('title')).toBe('out of memory');
  });

  it('is empty when there are no sits', () => {
    // #given
    const none = practices(listing([]));
    // #when
    const { element } = practiceRow(none, () => document.createElement('canvas'));
    // #then
    expect(element.children).toHaveLength(0);
  });
});

const LOOK = {
  theme: 'light' as const,
  hemisphere: 'north' as const,
  draw: () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>',
  seal: () => document.createElement('canvas'),
  numbers: numbers({ weeks: [], portraits: [] }),
};

describe('a practice page', () => {
  it('heads with its seal, its name, and how many sits since when', () => {
    // #given
    const list = practices(listing([sit('zazen', 9, 1200), sit('zazen', 5, 2400), sit('zazen', 2, 1800)]));
    // #when
    const { element } = practicePage(list, 'zazen', LOOK);
    // #then
    expect(element.querySelector('.practice-title')?.textContent).toBe('zazen');
    expect(element.querySelector('.practice-meta')?.textContent).toBe('3 sits since November 2026 · usually 30 minutes');
    expect(element.querySelector('.practice-head .sentence')?.textContent).toBe(
      'Your last 3 zazen sits, drawn faintly over one another.',
    );
  });

  it('paints its large seal once it is on the page', () => {
    // #given
    const list = practices(listing([sit('zazen', 9)]));
    // #when
    const page = practicePage(list, 'zazen', LOOK);
    const before = page.element.querySelectorAll('.practice-head canvas').length;
    page.paint();
    // #then
    expect(before).toBe(0);
    expect(page.element.querySelectorAll('.practice-head canvas')).toHaveLength(1);
    expect(page.element.querySelector('.practice-head .sentence')?.textContent).toBe(
      'Your one zazen sit, drawn faintly.',
    );
  });

  it('shows its sits as a wall', () => {
    // #given
    const list = practices(listing([sit('zazen', 9), sit('zazen', 5), sit('breath', 4)]));
    // #when
    const { element } = practicePage(list, 'zazen', LOOK);
    // #then
    expect(element.querySelectorAll('.wall .tile')).toHaveLength(2);
  });

  it('keeps an odd name as text', () => {
    // #given
    const name = '<img src=x onerror=alert(1)>';
    const list = practices(listing([sit(name, 9)]));
    // #when
    const { element } = practicePage(list, name, LOOK);
    // #then
    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('.practice-title')?.textContent).toBe(name);
  });

  it('says so when no sits of the practice are left', () => {
    // #given
    const list = practices(listing([sit('zazen', 9)]));
    // #when
    const { element } = practicePage(list, 'kinhin', LOOK);
    // #then
    expect(element.textContent).toBe(NO_SITS);
  });

  it('shows its first 20 minutes beside every other practice', () => {
    // #given
    const asked: Asked = { weeks: [], portraits: [] };
    const list = practices(listing([sit('zazen', 9), sit('zazen', 5), sit('zazen', 2), sit('breath', 4), sit('breath', 3), sit('breath', 1)]));
    // #when
    const { element } = practicePage(list, 'zazen', { ...LOOK, numbers: numbers(asked) });
    // #then
    expect(asked.portraits).toEqual([[[9], [5], [2]], [[4], [3], [1]]]);
    expect(element.querySelector('.portrait-part .sentence')?.textContent).toBe(
      'Your heart rate over the first 20 minutes of a usual zazen sit, beside your other practices.',
    );
    expect(element.querySelectorAll('.portrait path.focus-line')).toHaveLength(1);
    expect(element.querySelectorAll('.portrait path.other-line')).toHaveLength(1);
  });

  it('waits for three sits before drawing a portrait', () => {
    // #given
    const list = practices(listing([sit('zazen', 9), sit('zazen', 5)]));
    // #when
    const { element } = practicePage(list, 'zazen', LOOK);
    // #then
    expect(element.querySelector('.portrait')?.textContent).toBe(PORTRAIT_LATER);
  });

  it('charts how its sits settled, breathed and varied, week by week', () => {
    // #given
    const asked: Asked = { weeks: [], portraits: [] };
    const list = practices(listing([sit('zazen', 9), sit('zazen', 5)]));
    // #when
    const { element } = practicePage(list, 'zazen', { ...LOOK, numbers: numbers(asked) });
    // #then
    expect(asked.weeks).toEqual([
      [
        ['2026-11-09T06:40:00+09:00', { measured: 309 }],
        ['2026-11-05T06:40:00+09:00', { measured: 305 }],
      ],
      [
        ['2026-11-09T06:40:00+09:00', { measured: 6 }],
        ['2026-11-05T06:40:00+09:00', { measured: 6 }],
      ],
      [
        ['2026-11-09T06:40:00+09:00', 'tooShort'],
        ['2026-11-05T06:40:00+09:00', 'tooShort'],
      ],
    ]);
    expect(element.querySelector('.weeks-part .sentence')?.textContent).toBe(
      'How your zazen sits settled, breathed and varied, week by week.',
    );
    expect(element.querySelectorAll('.weeks-chart')).toHaveLength(3);
    expect(element.querySelector('.weeks-chart a.dot')?.getAttribute('href')).toBe('#/sit/2026-11-09_0640_zazen.pulse.json');
  });

  it('says why a chart could not be drawn, and draws the rest', () => {
    // #given
    const list = practices(listing([sit('zazen', 9), sit('zazen', 5), sit('zazen', 2)]));
    // #when
    const { element } = practicePage(list, 'zazen', { ...LOOK, numbers: numbers({ weeks: [], portraits: [] }, true) });
    // #then
    expect(element.querySelector('.weeks-part')?.textContent).toContain('the weeks could not be counted');
    expect(element.querySelectorAll('.portrait path.focus-line')).toHaveLength(1);
    expect(element.querySelectorAll('.wall .tile')).toHaveLength(3);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/charts.test.ts src/practices.test.ts`
Expected: FAIL: `Failed to resolve import "./charts"`.

- [ ] **Step 3: Implement**

A week whose neighbors are more than two weeks away is a run of one point: it has no line, and its sits' dots already show it. Each chart's name and unit sit on a line above it, so the axis numbers never collide with them.

**File:** `web/src/charts.ts`
```typescript
import { el } from './dom';
import { sitHref } from './routes';
import type { Band, MissingKind, Weeks } from './types';

const SVG = 'http://www.w3.org/2000/svg';
const STEPS = 40;
const STEP_SECS = 30;
const PORTRAIT = { width: 860, height: 250, left: 56, right: 140, top: 10, bottom: 26 };
const WEEKS_BOX = { width: 860, height: 110, left: 44, right: 10, bottom: 22 };
const LABEL_GAP = 13;
const DOT_REACH = 8;
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MISSING_WORDS: Record<MissingKind, string> = {
  noSettlingPoint: 'no settling point',
  tooShort: 'too short to say',
  noBreathData: 'no breath data',
};

export const PORTRAIT_LATER = 'A portrait appears after 3 sits.';

/** One practice's portrait: its median heart rate and middle half, step by step. */
export interface PortraitLine {
  name: string;
  ink: string;
  bands: (Band | null)[];
}

/** One of the measures charted week by week, in the units the page shows. */
export interface WeekMeasure {
  key: 'settlingSecs' | 'breathRate' | 'rmssdMs';
  label: string;
  unit: string;
  convert(value: number): number;
  text(converted: number): string;
}

export const WEEK_MEASURES: WeekMeasure[] = [
  {
    key: 'settlingSecs',
    label: 'settling',
    unit: 'minutes',
    convert: (v) => v / 60,
    text: (v) => `${v.toFixed(1)} min`,
  },
  {
    key: 'breathRate',
    label: 'breath rate',
    unit: 'per minute',
    convert: (v) => v,
    text: (v) => `${v.toFixed(1)} per minute`,
  },
  { key: 'rmssdMs', label: 'variability', unit: 'RMSSD, ms', convert: (v) => v, text: (v) => `${Math.round(v)} ms` },
];

/**
 * The first 20 minutes of a usual sit of `focus`, bold with its middle half,
 * over every other practice's median, faint, each named where it ends.
 */
export function portraitChart(focus: PortraitLine, others: PortraitLine[]): HTMLElement {
  if (focus.bands.every((band) => band === null)) return el('div', { class: 'portrait' }, el('p', { class: 'later' }, PORTRAIT_LATER));
  const { width, height, left, right, top, bottom } = PORTRAIT;
  const all = [focus, ...others];
  const values = all.flatMap((line) => line.bands.flatMap((band) => (band ? [band.low, band.high] : [])));
  const low = Math.floor(Math.min(...values) - 2);
  const high = Math.ceil(Math.max(...values) + 2);
  const x = (step: number) => left + ((step + 0.5) / STEPS) * (width - left - right);
  const y = (bpm: number) => top + ((high - bpm) / (high - low)) * (height - top - bottom);
  const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, class: 'portrait-picture' });
  for (let bpm = Math.ceil(low / 5) * 5; bpm <= high; bpm += 5) {
    svg.append(
      svgEl('line', { x1: left - 4, x2: width - right, y1: y(bpm), y2: y(bpm), class: 'grid' }),
      svgText(String(bpm), { x: left - 8, y: y(bpm) + 3.5, class: 'tick', 'text-anchor': 'end' }),
    );
  }
  for (let minute = 0; minute <= 20; minute += 5) {
    svg.append(
      svgText(`${minute} min`, {
        x: left + (minute / 20) * (width - left - right),
        y: height - 6,
        class: 'tick',
        'text-anchor': 'middle',
      }),
    );
  }
  for (const line of others) {
    for (const run of runs(line.bands)) {
      svg.append(
        svgEl('path', {
          class: 'other-line',
          d: smoothPath(run.map(([step, band]) => [x(step), y(band.median)])),
          stroke: line.ink,
        }),
      );
    }
  }
  for (const run of runs(focus.bands)) {
    const upper = run.map(([step, band]): [number, number] => [x(step), y(band.high)]);
    const lower = run.map(([step, band]): [number, number] => [x(step), y(band.low)]).reverse();
    svg.append(
      svgEl('path', { class: 'band', d: `${straightPath([...upper, ...lower])}Z`, fill: focus.ink }),
      svgEl('path', {
        class: 'focus-line',
        d: smoothPath(run.map(([step, band]) => [x(step), y(band.median)])),
        stroke: focus.ink,
      }),
    );
  }
  const ends = all.flatMap((line, i) => {
    const last = lastStep(line.bands);
    return last === null ? [] : [{ i, line, y: y(line.bands[last]!.median) + 4 }];
  });
  const placed = [...ends].sort((a, b) => a.y - b.y);
  for (let k = 1; k < placed.length; k++) placed[k]!.y = Math.max(placed[k]!.y, placed[k - 1]!.y + LABEL_GAP);
  for (const end of ends) {
    svg.append(
      svgText(short(end.line.name), {
        x: x(STEPS - 1) + 8,
        y: end.y,
        class: end.i === 0 ? 'name focus' : 'name',
        fill: end.line.ink,
      }),
    );
  }
  const line = el('p', { class: 'picture-line' });
  svg.addEventListener('pointermove', (event) => {
    const at = pointIn(svg, event);
    if (!at) return;
    const step = Math.min(STEPS - 1, Math.max(0, Math.floor(((at.x - left) / (width - left - right)) * STEPS)));
    const band = focus.bands[step];
    line.textContent = band
      ? `at ${(step * STEP_SECS) / 60} min · usually ${Math.round(band.median)} bpm · middle half ${Math.round(band.low)}–${Math.round(band.high)}`
      : '';
  });
  svg.addEventListener('pointerleave', () => (line.textContent = ''));
  return el('div', { class: 'portrait' }, svg, line);
}

export interface WeeksLook {
  ink: string;
  /** The practice's first and last local dates, YYYY-MM-DD. */
  from: string;
  to: string;
  fileOf(startedAt: string): string | undefined;
}

/**
 * One measure over the weeks: a faint dot per sit that opens it, a gentle line
 * through the weekly medians, and hollow marks along the top for sits the
 * measure is missing for. No best marks, no goal lines.
 */
export function weeksChart(weeks: Weeks, measure: WeekMeasure, look: WeeksLook): HTMLElement {
  const { width, left, right, bottom } = WEEKS_BOX;
  const top = weeks.missing.length > 0 ? 22 : 10;
  const height = WEEKS_BOX.height;
  const first = dayOf(look.from);
  const span = Math.max(7, dayOf(look.to) - first);
  const x = (day: number) => left + ((day - first) / span) * (width - left - right);
  const values = [
    ...weeks.dots.map((d) => measure.convert(d.value)),
    ...weeks.line.flat().map((w) => measure.convert(w.median)),
  ];
  const [low, high] = padded(values);
  const y = (v: number) => top + ((high - v) / (high - low)) * (height - top - bottom);
  const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, class: 'weeks-picture' });
  for (const tick of niceTicks(low, high)) {
    svg.append(
      svgEl('line', { x1: left - 2, x2: width, y1: y(tick), y2: y(tick), class: 'grid' }),
      svgText(String(tick), { x: left - 8, y: y(tick) + 3.5, class: 'tick', 'text-anchor': 'end' }),
    );
  }
  for (const [label, from, to] of monthSpans(first, first + span)) {
    svg.append(svgText(label, { x: (x(from) + x(to)) / 2, y: height - 4, class: 'tick month', 'text-anchor': 'middle' }));
  }
  const dots = weeks.dots.map((dot) => ({
    dot,
    cx: x(dayOf(dot.startedAt)),
    cy: y(measure.convert(dot.value)),
  }));
  for (const { dot, cx, cy } of dots) {
    const shape = svgEl('circle', { cx, cy, r: 2.2, class: 'dot-mark', fill: look.ink });
    const file = look.fileOf(dot.startedAt);
    if (file) {
      const link = svgEl('a', { href: sitHref(file), class: 'dot' });
      link.append(shape, svgEl('circle', { cx, cy, r: DOT_REACH, class: 'dot-reach' }));
      svg.append(link);
    } else {
      svg.append(shape);
    }
  }
  const points = weeks.line.map((run) =>
    run.map((week) => ({ week, x: x(dayOf(week.week) + 3.5), y: y(measure.convert(week.median)) })),
  );
  for (const run of points.filter((r) => r.length > 1)) {
    svg.append(svgEl('path', { class: 'week-line', d: smoothPath(run.map((p) => [p.x, p.y])), stroke: look.ink }));
  }
  for (const missing of weeks.missing) {
    svg.append(svgEl('circle', { class: 'missing', cx: x(dayOf(missing.startedAt)), cy: 8, r: 2.6, stroke: look.ink }));
  }
  const kinds = (Object.keys(MISSING_WORDS) as MissingKind[]).filter((kind) => weeks.missing.some((m) => m.kind === kind));
  if (kinds.length > 0) {
    svg.append(
      svgText(`○ ${kinds.map((kind) => MISSING_WORDS[kind]).join(' · ')}`, {
        x: width - 4,
        y: 11,
        class: 'key',
        'text-anchor': 'end',
      }),
    );
  }
  const line = el('p', { class: 'picture-line' });
  svg.addEventListener('pointermove', (event) => {
    const at = pointIn(svg, event);
    if (!at) return;
    const near = dots.find((d) => Math.hypot(d.cx - at.x, d.cy - at.y) <= DOT_REACH);
    if (near) {
      line.textContent = `${dateText(near.dot.startedAt)} · ${measure.text(measure.convert(near.dot.value))}`;
      return;
    }
    const nearest = points.flat().reduce<(typeof points)[number][number] | null>(
      (best, p) => (!best || Math.abs(p.x - at.x) < Math.abs(best.x - at.x) ? p : best),
      null,
    );
    line.textContent = nearest
      ? `week of ${dateText(nearest.week.week)} · median ${measure.text(measure.convert(nearest.week.median))} · ${nearest.week.count} ${nearest.week.count === 1 ? 'sit' : 'sits'}`
      : '';
  });
  svg.addEventListener('pointerleave', () => (line.textContent = ''));
  return el(
    'div',
    { class: 'weeks-chart' },
    el('p', { class: 'chart-head' }, el('span', { class: 'chart-label' }, measure.label), ' ', el('span', { class: 'chart-unit' }, measure.unit)),
    svg,
    line,
  );
}

/** Days since 1970-01-01 of a date's own local day, from its first ten characters. */
function dayOf(date: string): number {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

/** "2 Nov". */
function dateText(date: string): string {
  const [, month, day] = date.slice(0, 10).split('-').map(Number) as [number, number, number];
  return `${day} ${MONTHS_SHORT[month - 1]}`;
}

/** Each month the days `from`..`to` touch, with the part of it they cover. */
function monthSpans(from: number, to: number): [string, number, number][] {
  const spans: [string, number, number][] = [];
  const start = new Date(from * 86_400_000);
  let year = start.getUTCFullYear();
  let month = start.getUTCMonth();
  for (;;) {
    const first = Date.UTC(year, month, 1) / 86_400_000;
    if (first > to) break;
    const next = Date.UTC(year, month + 1, 1) / 86_400_000;
    spans.push([MONTHS_SHORT[month]!, Math.max(first, from), Math.min(next - 1, to)]);
    month += 1;
    if (month === 12) {
      month = 0;
      year += 1;
    }
  }
  return spans;
}

function runs(bands: (Band | null)[]): [number, Band][][] {
  const out: [number, Band][][] = [];
  let run: [number, Band][] = [];
  bands.forEach((band, step) => {
    if (band) run.push([step, band]);
    else if (run.length) {
      out.push(run);
      run = [];
    }
  });
  if (run.length) out.push(run);
  return out;
}

function lastStep(bands: (Band | null)[]): number | null {
  for (let step = bands.length - 1; step >= 0; step--) if (bands[step]) return step;
  return null;
}

function padded(values: number[]): [number, number] {
  if (values.length === 0) return [0, 1];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = high > low ? (high - low) * 0.08 : 1;
  return [low - pad, high + pad];
}

/** Round values inside low..high, about three of them and never fewer than two. */
function niceTicks(low: number, high: number): number[] {
  const steps = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100];
  const fitting = steps.filter((s) => Math.floor(high / s) - Math.ceil(low / s) + 1 >= 2);
  const step = fitting.reduce(
    (best, s) => (Math.abs((high - low) / s - 3) < Math.abs((high - low) / best - 3) ? s : best),
    fitting[0] ?? steps[0]!,
  );
  const ticks: number[] = [];
  for (let v = Math.ceil(low / step) * step; v <= high; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

function short(name: string): string {
  const chars = Array.from(name);
  return chars.length > 18 ? `${chars.slice(0, 17).join('')}…` : name;
}

function straightPath(points: [number, number][]): string {
  return points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
}

/** A gentle curve through `points` (Catmull-Rom, as cubic Béziers). */
function smoothPath(points: [number, number][]): string {
  const at = (i: number) => points[Math.min(points.length - 1, Math.max(0, i))]!;
  let d = `M${points[0]![0].toFixed(1)} ${points[0]![1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]!.toFixed(1)} ${c1[1]!.toFixed(1)} ${c2[0]!.toFixed(1)} ${c2[1]!.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

function svgEl(tag: string, attributes: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG, tag) as SVGElement;
  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, typeof value === 'number' ? String(Math.round(value * 10) / 10) : value);
  }
  return node;
}

/** SVG text, always as text, never markup. */
function svgText(text: string, attributes: Record<string, string | number>): SVGElement {
  const node = svgEl('text', attributes);
  node.textContent = text;
  return node;
}

function pointIn(svg: SVGElement, event: MouseEvent): { x: number; y: number } | null {
  const rect = svg.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const [, , width, height] = (svg.getAttribute('viewBox') ?? '0 0 1 1').split(' ').map(Number) as [number, number, number, number];
  return { x: ((event.clientX - rect.left) / rect.width) * width, y: ((event.clientY - rect.top) / rect.height) * height };
}
```

**File:** `web/src/practices.ts`
```typescript
import { type PortraitLine, portraitChart, WEEK_MEASURES, weeksChart } from './charts';
import { el } from './dom';
import { practiceHref } from './routes';
import type { Hemisphere } from './season';
import type { Theme } from './theme';
import type { Band, Listed, Listing, Measure, Seal, Weeks } from './types';
import { lengthText, MONTHS, wallPage } from './wall';

export const MOST_RECENT = 100;
export const NO_SITS = 'There are no sits of this practice here anymore.';

/** A practice and its sits, newest first, as the listing has them. */
export interface Practice {
  name: string;
  sits: Listed[];
}

/** Sits grouped by the exact practice name recorded, most sits first, then by name. */
export function practices(listing: Listing): Practice[] {
  const groups = new Map<string, Listed[]>();
  for (const sit of listing.sits) {
    const name = sit.summary.practice;
    groups.set(name, [...(groups.get(name) ?? []), sit]);
  }
  return [...groups]
    .map(([name, sits]) => ({ name, sits }))
    .sort((a, b) => b.sits.length - a.sits.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The median length of the sits, in seconds. */
export function usualLength(sits: Listed[]): number {
  const lengths = sits.map((s) => s.summary.durationSecs).sort((a, b) => a - b);
  const middle = Math.floor(lengths.length / 2);
  return lengths.length % 2 ? lengths[middle]! : (lengths[middle - 1]! + lengths[middle]!) / 2;
}

/** "66 sits · usually 20 min". */
export function practiceHover(practice: Practice): string {
  const count = practice.sits.length;
  return `${count} ${count === 1 ? 'sit' : 'sits'} · usually ${lengthText(usualLength(practice.sits))}`;
}

/** The seals a practice's long exposure is drawn from: its most recent sits. */
export function exposureSeals(practice: Practice): Seal[] {
  return practice.sits.slice(0, MOST_RECENT).map((sit) => sit.seal);
}

/**
 * The row of practice seals above the wall. The seals are painted by `paint`,
 * once the row is on the page, so the wall never waits for them.
 */
export function practiceRow(
  list: Practice[],
  draw: (practice: Practice) => HTMLElement,
): { element: HTMLElement; paint: () => void } {
  const element = el('nav', { class: 'practices', 'aria-label': 'Practices' });
  const holders: [Practice, HTMLElement][] = [];
  for (const practice of list) {
    const holder = el('div', { class: 'practice-seal' });
    holders.push([practice, holder]);
    element.append(
      el(
        'a',
        { class: 'practice', href: practiceHref(practice.name), 'aria-label': `${practice.name}, ${practiceHover(practice)}` },
        holder,
        el('span', { class: 'practice-name' }, `${practice.name} · ${practice.sits.length}`),
        el('span', { class: 'practice-about', 'aria-hidden': 'true' }, practiceHover(practice)),
      ),
    );
  }
  const paint = () => {
    for (const [practice, holder] of holders) {
      try {
        holder.replaceChildren(draw(practice));
      } catch (err) {
        holder.setAttribute('title', err instanceof Error ? err.message : String(err));
      }
    }
  };
  return { element, paint };
}

/** The numbers pulse's core counts across a practice's sits, and its inks. */
export interface PracticeNumbers {
  weeks(points: [string, Measure][]): Weeks;
  portrait(curves: (number | null)[][]): (Band | null)[];
  ink(practice: string): string;
}

export interface PracticeLook {
  theme: Theme;
  hemisphere: Hemisphere;
  draw: (sit: Listed, theme: Theme) => string;
  seal: (practice: Practice) => HTMLElement;
  numbers: PracticeNumbers;
}

/**
 * The page of the practice called `name`, one of `list`: its long exposure,
 * large; its first 20 minutes beside the other practices; its weeks; and its
 * sits as a wall. The seal is painted by `paint`, once the page is showing.
 */
export function practicePage(
  list: Practice[],
  name: string,
  look: PracticeLook,
): { element: HTMLElement; paint: () => void } {
  const practice = list.find((p) => p.name === name);
  if (!practice) return { element: el('p', { class: 'notice' }, NO_SITS), paint: () => {} };
  const holder = el('div', { class: 'practice-seal large' });
  const count = practice.sits.length;
  const used = Math.min(count, MOST_RECENT);
  const [year, month] = practice.sits[count - 1]!.summary.startedAt.split('-');
  const since = `${MONTHS[Number(month) - 1]} ${year}`;
  const meta = `${count} ${count === 1 ? 'sit' : 'sits'} since ${since} · usually ${minutes(usualLength(practice.sits))}`;
  const sentence =
    used === 1
      ? `Your one ${name} sit, drawn faintly.`
      : `Your last ${used} ${name} sits, drawn faintly over one another.`;
  const head = el(
    'div',
    { class: 'practice-head' },
    holder,
    el(
      'div',
      { class: 'practice-words' },
      el('h1', { class: 'practice-title' }, name),
      el('p', { class: 'practice-meta' }, meta),
      el('p', { class: 'sentence' }, sentence),
    ),
  );
  const element = el(
    'article',
    { class: 'practice-page' },
    head,
    part(
      'portrait-part',
      `Your heart rate over the first 20 minutes of a usual ${name} sit, beside your other practices.`,
      () => {
        const line = (p: Practice): PortraitLine => ({
          name: p.name,
          ink: look.numbers.ink(p.name),
          bands: look.numbers.portrait(p.sits.map((sit) => sit.curve)),
        });
        return portraitChart(
          line(practice),
          list.filter((p) => p !== practice).map(line),
        );
      },
    ),
    part('weeks-part', `How your ${name} sits settled, breathed and varied, week by week.`, () => {
      const weeksLook = {
        ink: look.numbers.ink(name),
        from: practice.sits[count - 1]!.summary.startedAt.slice(0, 10),
        to: practice.sits[0]!.summary.startedAt.slice(0, 10),
        fileOf: (startedAt: string) => practice.sits.find((sit) => sit.summary.startedAt === startedAt)?.file,
      };
      return el(
        'div',
        {},
        ...WEEK_MEASURES.map((measure) =>
          weeksChart(
            look.numbers.weeks(practice.sits.map((sit): [string, Measure] => [sit.summary.startedAt, sit.summary[measure.key]])),
            measure,
            weeksLook,
          ),
        ),
      );
    }),
    wallPage({ sits: practice.sits, problems: [] }, look),
  );
  const paint = () => {
    try {
      holder.replaceChildren(look.seal(practice));
    } catch (err) {
      holder.replaceChildren(el('p', { class: 'notice small' }, err instanceof Error ? err.message : String(err)));
    }
  };
  return { element, paint };
}

/** A part of the page with its sentence; if it can't be drawn, it says why. */
function part(className: string, sentence: string, build: () => HTMLElement): HTMLElement {
  let body: HTMLElement;
  try {
    body = build();
  } catch (err) {
    body = el('p', { class: 'notice small' }, err instanceof Error ? err.message : String(err));
  }
  return el('section', { class: `practice-part ${className}` }, el('p', { class: 'sentence' }, sentence), body);
}

function minutes(secs: number): string {
  const count = Math.max(1, Math.round(secs / 60));
  return `${count} ${count === 1 ? 'minute' : 'minutes'}`;
}
```

**File:** `web/src/wasm.ts`
```typescript
import init, {
  braidSvg,
  hankoSvg,
  inkScrollSvg,
  openSit,
  plotterSvg,
  poincareSvg,
  practiceInk,
  practicePortrait,
  practiceSeal,
  practiceWeeks,
  sealSvg,
} from './wasm/pulse_wasm.js';
import type { Stretch } from './stretch';
import type { Theme } from './theme';
import type { Band, Cloud, Measure, Opened, Picture, Seal, Weeks } from './types';

export function loadCore(): Promise<unknown> {
  return init();
}

export function open(sessionJson: string): Opened {
  return JSON.parse(openSit(sessionJson));
}

export function sealPicture(seal: Seal, theme: Theme): string {
  return sealSvg(JSON.stringify(seal), theme);
}

export function plotterPicture(seal: Seal): string {
  return plotterSvg(JSON.stringify(seal));
}

export function hankoPicture(seal: Seal): string {
  return hankoSvg(JSON.stringify(seal));
}

/** `reading` is the opened sit's reading as JSON, kept so it isn't serialized for every picture. */
export function inkScrollPicture(reading: string, practice: string, theme: Theme): Picture {
  return JSON.parse(inkScrollSvg(reading, practice, theme));
}

export function braidPicture(reading: string, practice: string, theme: Theme, stretch: Stretch): Picture {
  return JSON.parse(braidSvg(reading, practice, theme, stretch.from, stretch.to));
}

export function cloudPicture(reading: string, practice: string, theme: Theme, stretch: Stretch): Cloud {
  return JSON.parse(poincareSvg(reading, practice, theme, stretch.from, stretch.to));
}

/** RGBA pixels, `size` square, of the long exposure of `seals`. */
export function practiceSealPixels(seals: Seal[], size: number, theme: Theme): Uint8Array {
  return practiceSeal(JSON.stringify(seals), size, theme);
}

export function weeksOf(points: [string, Measure][]): Weeks {
  return JSON.parse(practiceWeeks(JSON.stringify(points)));
}

export function portraitOf(curves: (number | null)[][]): (Band | null)[] {
  return JSON.parse(practicePortrait(JSON.stringify(curves)));
}

export function inkOf(practice: string, theme: Theme): string {
  return practiceInk(practice, theme);
}
```

**File:** `web/src/main.ts`
```typescript
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import './style.css';

import { el, prose } from './dom';
import { downloadName, type Kind, saveFile, sealPng } from './downloads';
import { LEGEND_FONT, LEGEND_FONT_SIZE } from './legend';
import { prefCookie, readPref } from './prefs';
import { exposureSeals, type Practice, practicePage, practiceRow, practices } from './practices';
import { parseRoute } from './routes';
import { guessHemisphere, type Hemisphere, HEMISPHERE_KEY } from './season';
import { legendText, metaLine, sitPage } from './sit';
import { cantStart } from './start';
import type { Stretch } from './stretch';
import { FolderStore, type SessionStore } from './store';
import { chosenTheme, otherTheme, PAPER, TEXT, type Theme, THEME_KEY } from './theme';
import { captureToken } from './token';
import { type Feedback, trashWithUndo } from './trash';
import type { Listing, Opened } from './types';
import { KeptWall, wallPage } from './wall';
import {
  braidPicture,
  cloudPicture,
  hankoPicture,
  inkOf,
  inkScrollPicture,
  loadCore,
  open,
  plotterPicture,
  portraitOf,
  practiceSealPixels,
  sealPicture,
  weeksOf,
} from './wasm';
import { wordsPng } from './words';

const TOAST_MS = 8000;
const ROW_SEAL_PX = 120;
const LARGE_SEAL_PX = 320;

interface Page {
  store: SessionStore;
  theme: Theme;
  hemisphere: Hemisphere;
  kept: KeptWall;
  showing: { element: HTMLElement; look: string } | null;
  sit: OpenedSit | null;
  practiceSeals: Map<string, HTMLCanvasElement>;
}

/** The sit on the page, kept so a new theme or stretch never analyzes it again. */
interface OpenedSit {
  file: string;
  session: string;
  opened: Opened;
  reading: string;
  stretch: Stretch | null;
}

async function boot(): Promise<void> {
  const { token, route } = captureToken(location.hash, localStorage);
  if (location.hash !== route) history.replaceState(null, '', route);
  const system = matchMedia('(prefers-color-scheme: dark)');
  const saved = readPref(document.cookie, HEMISPHERE_KEY);
  const page: Page = {
    store: new FolderStore(token),
    theme: chosenTheme(readPref(document.cookie, THEME_KEY), system.matches),
    hemisphere:
      saved === 'north' || saved === 'south'
        ? saved
        : guessHemisphere(Intl.DateTimeFormat().resolvedOptions().timeZone),
    kept: new KeptWall(),
    showing: null,
    sit: null,
    practiceSeals: new Map(),
  };
  document.documentElement.dataset.theme = page.theme;
  await loadCore();
  addEventListener('hashchange', () => void render(page));
  system.addEventListener('change', () => {
    const theme = chosenTheme(readPref(document.cookie, THEME_KEY), system.matches);
    if (theme !== page.theme) {
      page.theme = theme;
      void render(page);
    }
  });
  await render(page);
}

async function render(page: Page): Promise<void> {
  if (page.showing) {
    page.kept.keep(page.showing.element, page.showing.look, scrollY);
    page.showing = null;
  }
  document.documentElement.dataset.theme = page.theme;
  const app = document.getElementById('app')!;
  const main = el('main', {});
  app.replaceChildren(header(page), main, footer(page));
  const route = parseRoute(location.hash);
  try {
    if (route.page !== 'sit') {
      page.sit = null;
      const look = `${page.theme}|${page.hemisphere}|${route.page === 'wall' ? '' : route.name}`;
      const kept = page.kept.take(look);
      const built = kept
        ? null
        : route.page === 'wall'
          ? home(page, await page.store.list())
          : practiceView(page, await page.store.list(), route.name);
      const shown = kept?.element ?? built!.element;
      main.append(shown);
      page.showing = { element: shown, look };
      scrollTo(0, kept?.scrollY ?? 0);
      if (built) setTimeout(built.paint, 0);
    } else {
      if (page.sit?.file !== route.file) scrollTo(0, 0);
      const sit = await openedSit(page, route.file);
      const { opened, session } = sit;
      const practice = opened.summary.practice;
      const theme = page.theme;
      await document.fonts.load(`italic 100px ${LEGEND_FONT}`);
      const measure = measurer();
      main.append(
        el('a', { class: 'back', href: '#/' }, '← all sits'),
        sitPage(
          opened,
          {
            theme,
            draw: (o, t) => sealPicture(o.seal, t),
            measure,
            closely: {
              draw: {
                inkScroll: () => inkScrollPicture(sit.reading, practice, theme),
                braid: (stretch) => braidPicture(sit.reading, practice, theme, stretch),
                cloud: (stretch) => cloudPicture(sit.reading, practice, theme, stretch),
              },
              stretch: sit.stretch,
              chose: (stretch) => (sit.stretch = stretch),
            },
          },
          {
            download: (kind) => void download(kind, opened, theme, measure).catch(failed),
            downloadSession: () => saveFile(new Blob([session], { type: 'application/json' }), route.file),
            remove: () => trashWithUndo(page.store, route.file, feedback(page)),
          },
        ),
      );
    }
  } catch (err) {
    main.append(el('p', { class: 'notice' }, ...prose(message(err))));
    if (route.page === 'sit') main.append(el('a', { class: 'back', href: '#/' }, '← all sits'));
  }
}

function home(page: Page, listing: Listing): { element: HTMLElement; paint: () => void } {
  const row = practiceRow(practices(listing), (practice) => practiceCanvas(page, practice, ROW_SEAL_PX));
  const wall = wallPage(listing, {
    theme: page.theme,
    hemisphere: page.hemisphere,
    draw: (sit, theme) => sealPicture(sit.seal, theme),
  });
  return { element: el('div', { class: 'home' }, row.element, wall), paint: row.paint };
}

function practiceView(page: Page, listing: Listing, name: string): { element: HTMLElement; paint: () => void } {
  const view = practicePage(
    practices(listing),
    name,
    {
      theme: page.theme,
      hemisphere: page.hemisphere,
      draw: (sit, theme) => sealPicture(sit.seal, theme),
      seal: (practice) => practiceCanvas(page, practice, LARGE_SEAL_PX),
      numbers: { weeks: weeksOf, portrait: portraitOf, ink: (practice) => inkOf(practice, page.theme) },
    },
  );
  return { element: el('div', {}, el('a', { class: 'back', href: '#/' }, '← all sits'), view.element), paint: view.paint };
}

/** A practice's long exposure, drawn at twice its size and kept for this theme until its sits change. */
function practiceCanvas(page: Page, practice: Practice, cssSize: number): HTMLCanvasElement {
  const key = [page.theme, cssSize, practice.name, practice.sits.length, practice.sits[0]?.file].join('|');
  const kept = page.practiceSeals.get(key);
  if (kept) return kept;
  const size = cssSize * 2;
  const pixels = practiceSealPixels(exposureSeals(practice), size, page.theme);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), size, size), 0, 0);
  page.practiceSeals.set(key, canvas);
  return canvas;
}

async function openedSit(page: Page, file: string): Promise<OpenedSit> {
  if (page.sit?.file === file) return page.sit;
  const session = await page.store.get(file);
  const opened = open(session);
  page.sit = { file, session, opened, reading: JSON.stringify(opened.reading), stretch: null };
  return page.sit;
}

function measurer(): (text: string) => number {
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = `italic 100px ${LEGEND_FONT}`;
  return (text) => (context.measureText(text).width / 100) * LEGEND_FONT_SIZE;
}

async function download(kind: Kind, opened: Opened, theme: Theme, measure: (text: string) => number): Promise<void> {
  const { summary, seal } = opened;
  const name = (extension: string) => downloadName(summary.startedAt, summary.practice, kind, extension);
  if (kind === 'seal') {
    saveFile(await sealPng(sealPicture(seal, theme), 2048, PAPER[theme]), name('png'));
  } else if (kind === 'hanko') {
    saveFile(await sealPng(hankoPicture(seal), 1024, null), name('png'));
  } else if (kind === 'plotter') {
    saveFile(new Blob([plotterPicture(seal)], { type: 'image/svg+xml' }), name('svg'));
  } else {
    await document.fonts.load('700 30px Lato');
    const svg = sealPicture(seal, theme);
    const words = await wordsPng({
      seal: svg,
      legend: opened.legend,
      legendText: legendText(opened, measure),
      meta: metaLine(summary.startedAt, summary.practice, summary.durationSecs),
      note: seal.caption.note ?? '',
      paper: PAPER[theme],
      ink: svg.match(/stroke="(#[0-9a-f]{6})"/)?.[1] ?? TEXT[theme],
      text: TEXT[theme],
    });
    saveFile(words, name('png'));
  }
}

function feedback(page: Page): Feedback {
  return {
    show: toast,
    goTo: (hash) => {
      page.kept.forget();
      page.showing = null;
      if (location.hash === hash) void render(page);
      else location.hash = hash;
    },
  };
}

function toast(text: string, undo?: () => Promise<void>): void {
  document.querySelector('.toast')?.remove();
  const note = el('div', { class: 'toast', role: 'status' }, ...prose(text));
  if (undo) {
    const button = el('button', { class: 'link', type: 'button' }, 'undo');
    button.addEventListener('click', () => {
      note.remove();
      void undo();
    });
    note.append(' · ', button);
  }
  document.body.append(note);
  setTimeout(() => note.remove(), TOAST_MS);
}

function failed(err: unknown): void {
  toast(message(err));
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function header(page: Page): HTMLElement {
  const toggle = el('button', { class: 'theme', type: 'button', 'aria-label': 'Switch light and dark' }, '◐');
  toggle.addEventListener('click', () => {
    page.theme = otherTheme(page.theme);
    document.cookie = prefCookie(THEME_KEY, page.theme);
    void render(page);
  });
  return el('header', {}, el('a', { class: 'word', href: '#/' }, 'pulse'), toggle);
}

function footer(page: Page): HTMLElement {
  const other: Hemisphere = page.hemisphere === 'north' ? 'south' : 'north';
  const flip = el('button', { class: 'link', type: 'button' }, `use the ${other}ern seasons`);
  flip.addEventListener('click', () => {
    page.hemisphere = other;
    document.cookie = prefCookie(HEMISPHERE_KEY, other);
    void render(page);
  });
  return el('footer', {}, `Seasons follow the ${page.hemisphere}ern hemisphere · `, flip);
}

boot().catch((err) => cantStart(document.getElementById('app')!, err));
```

**File:** `web/src/style.css`
```css
/* Until the page has chosen a theme, the colors follow the system's. */
:root {
  --paper: light-dark(#f3f1eb, #12161d);
  --ink: light-dark(#2c241e, #e8e1d5);
  --quiet: light-dark(rgba(44, 36, 30, 0.62), rgba(232, 225, 213, 0.62));
  --line: rgba(128, 120, 110, 0.22);
  --display: 'Cormorant Garamond', Georgia, serif;
  --ui: 'Lato', 'Helvetica Neue', sans-serif;
  color-scheme: light dark;
}

[data-theme='light'] {
  color-scheme: light;
}

[data-theme='dark'] {
  color-scheme: dark;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--ui);
}

a {
  color: inherit;
}

#app {
  max-width: 960px;
  margin: 0 auto;
  padding: 16px 24px 32px;
}

header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.word {
  font-family: var(--display);
  font-size: 28px;
  text-decoration: none;
}

button.theme,
button.link {
  background: none;
  border: none;
  color: var(--quiet);
  cursor: pointer;
  font: inherit;
  padding: 4px;
}

button.theme {
  font-size: 18px;
}

button.link {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.month {
  font-family: var(--display);
  font-weight: 400;
  font-size: 24px;
  margin: 24px 0 10px;
}

.wall {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 12px;
}

.tile {
  position: relative;
  display: block;
  border-radius: 6px;
  padding: 8px 8px 6px;
  text-decoration: none;
  text-align: center;
}

.tile-seal svg {
  display: block;
  width: 100%;
  height: auto;
}

.tile-date {
  font-size: 11px;
  color: var(--quiet);
}

.tile-about,
.practice-about {
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translateX(-50%);
  background: var(--ink);
  color: var(--paper);
  font-size: 11px;
  padding: 4px 8px;
  border-radius: 4px;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.15s;
}

.tile:hover .tile-about,
.tile:focus-visible .tile-about,
.practice:hover .practice-about,
.practice:focus-visible .practice-about {
  opacity: 1;
}

.practices {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  margin: 20px 0 4px;
}

.practice {
  position: relative;
  display: block;
  width: 120px;
  text-align: center;
  text-decoration: none;
}

.practice-seal {
  aspect-ratio: 1;
}

.practice-seal canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.practice-name {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--quiet);
  overflow-wrap: anywhere;
}

.practice-head {
  display: grid;
  grid-template-columns: minmax(0, 320px) 1fr;
  gap: 28px;
  align-items: center;
  margin: 8px 0 12px;
}

.practice-title {
  font-family: var(--display);
  font-weight: 400;
  font-size: 34px;
  margin: 0 0 4px;
  overflow-wrap: anywhere;
}

.practice-meta {
  font-size: 12px;
  color: var(--quiet);
  margin: 0 0 12px;
}

.practice-part {
  margin: 26px 0 8px;
}

.portrait-picture,
.weeks-picture {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}

.portrait-picture .grid,
.weeks-picture .grid {
  stroke: var(--ink);
  stroke-opacity: 0.07;
  stroke-width: 0.5;
}

.portrait-picture text,
.weeks-picture text {
  font-family: var(--ui);
  font-size: 10px;
  fill: var(--quiet);
}

.portrait-picture text.name {
  font-size: 12px;
  fill-opacity: 0.55;
}

.portrait-picture text.name.focus {
  fill-opacity: 1;
}

.portrait-picture .band {
  fill-opacity: 0.12;
}

.portrait-picture .focus-line,
.portrait-picture .other-line,
.weeks-picture .week-line {
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.portrait-picture .focus-line {
  stroke-width: 2.4;
}

.portrait-picture .other-line {
  stroke-width: 1.3;
  stroke-opacity: 0.35;
}

.chart-head {
  margin: 10px 0 0;
  font-size: 12px;
}

.chart-unit {
  color: var(--quiet);
  font-size: 11px;
}

.weeks-picture .week-line {
  stroke-width: 2.2;
  stroke-opacity: 0.9;
}

.weeks-picture .dot-mark {
  fill-opacity: 0.4;
}

.weeks-picture .dot-reach {
  fill: transparent;
}

.weeks-picture a.dot:hover .dot-mark {
  fill-opacity: 0.8;
}

.weeks-picture .missing {
  fill: none;
  stroke-width: 1.1;
  stroke-opacity: 0.6;
}

.weeks-chart + .weeks-chart {
  margin-top: 6px;
}

.later {
  color: var(--quiet);
  font-size: 13px;
}

@media (max-width: 560px) {
  .practice-head {
    grid-template-columns: 1fr;
  }

  .practice-seal.large {
    width: 100%;
    max-width: 320px;
    margin: 0 auto;
  }
}

.empty,
.notice {
  font-family: var(--display);
  font-size: 21px;
  margin: 48px 0 16px;
}

code {
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 0.85em;
}

.problems-title,
.problems {
  color: var(--quiet);
  font-size: 12px;
}

footer {
  margin-top: 40px;
  color: var(--quiet);
  font-size: 12px;
}

.back {
  display: inline-block;
  margin: 12px 0;
  font-size: 13px;
  color: var(--quiet);
}

.sit-page {
  max-width: 640px;
  margin: 0 auto;
  text-align: center;
}

.cover svg {
  display: block;
  width: 100%;
  height: auto;
}

.meta {
  font-size: 11px;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  color: var(--quiet);
  margin: 6px 0 4px;
}

.note {
  font-family: var(--display);
  font-style: italic;
  font-size: 22px;
  margin: 4px 0 20px;
}

.details {
  text-align: left;
  margin: 8px 0 16px;
}

.details summary {
  font-family: var(--display);
  font-size: 19px;
  cursor: pointer;
}

table.rows {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  margin-top: 6px;
}

table.rows td {
  padding: 5px 4px;
  vertical-align: top;
  border-top: 1px solid var(--line);
}

table.rows td.label {
  width: 130px;
  color: var(--quiet);
}

table.rows .why {
  display: block;
  color: var(--quiet);
  font-size: 12px;
}

.keep {
  text-align: left;
  font-size: 13px;
}

.keep h3 {
  font-family: var(--display);
  font-weight: 400;
  font-size: 19px;
  margin: 14px 0 4px;
}

.keep button.link {
  color: var(--ink);
  margin-right: 10px;
}

.keep button.quiet {
  color: var(--quiet);
}

.cover svg {
  cursor: pointer;
}

.picture-line {
  min-height: 1.5em;
  margin: 2px 0 4px;
  font-size: 12px;
  color: var(--quiet);
  font-variant-numeric: tabular-nums;
}

.closely {
  text-align: left;
  margin: 12px 0 8px;
}

.closely-part {
  margin: 26px 0 4px;
}

.sentence {
  font-family: var(--display);
  font-size: 17px;
  line-height: 1.35;
  margin: 0 0 10px;
}

.stretch-buttons {
  font-size: 13px;
  margin: 0;
}

button.stretch {
  text-decoration: none;
  padding: 3px 7px;
  border-radius: 4px;
}

button.stretch[aria-pressed='true'] {
  color: var(--ink);
  background: var(--line);
}

.stretch-buttons .unit {
  color: var(--quiet);
  font-size: 12px;
  margin-left: 2px;
}

.ink-scroll {
  touch-action: pan-y;
  cursor: crosshair;
}

.ink-scroll-picture svg,
.braid-picture svg,
.cloud-picture svg {
  display: block;
  width: 100%;
  height: auto;
}

.ticks {
  position: relative;
  height: 16px;
  font-size: 10px;
  color: var(--quiet);
}

.ticks span {
  position: absolute;
  top: 2px;
  transform: translateX(-50%);
  white-space: nowrap;
}

.ticks span.first {
  transform: none;
}

.ticks span.last {
  transform: translateX(-100%);
}

.braid {
  overflow-x: auto;
  overscroll-behavior-x: contain;
}

.braid-inner {
  position: relative;
}

.cloud-part {
  display: grid;
  grid-template-columns: minmax(0, 280px) 1fr;
  gap: 20px;
  align-items: start;
}

.cloud {
  aspect-ratio: 1;
  border-left: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}

.cloud-range {
  font-size: 11px;
  color: var(--quiet);
  margin: 4px 0 0;
}

.notice.small {
  font-size: 15px;
  margin: 8px 0;
}

@media (max-width: 560px) {
  .cloud-part {
    grid-template-columns: 1fr;
  }

  .cloud-part .sentence {
    order: -1;
  }

  .cloud-square {
    max-width: 320px;
  }
}

.toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  background: var(--ink);
  color: var(--paper);
  font-size: 13px;
  padding: 8px 14px;
  border-radius: 6px;
}

.toast button.link {
  color: var(--paper);
  padding: 0;
}

@media (prefers-reduced-motion: reduce) {
  * {
    transition: none !important;
    animation: none !important;
  }
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run && npx tsc --noEmit`
Expected: `110 passed`; the type check is clean.

- [ ] **Step 5: Commit**

```bash
git add web/src/charts.ts web/src/charts.test.ts web/src/practices.ts web/src/practices.test.ts web/src/wasm.ts web/src/main.ts web/src/style.css
git commit -m "Chart a practice's first 20 minutes and its weeks on its page

The portrait sets this practice's usual first 20 minutes, with its
middle half, over every other practice's; the weeks show how its sits
settled, breathed and varied, a dot per sit that opens it and a gentle
line through the weekly medians. No best marks, no goal lines.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 13: Look at the whole stage, and mark it done

**Files:**
- Modify: `IMPLEMENTATION_PLAN.md` (Stage 3b-2 status)

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Build the dashboard and pulse**

Run: `cd web && npm run build && cd .. && cargo build`
Expected: the WASM, the type check and the Vite build succeed; `web/dist` exists; pulse builds.

- [ ] **Step 2: Make a year of simulated sits to look at**

In a scratch folder outside the repository (never committed), make a crate `simsits` whose `Cargo.toml` is:

```toml
[package]
name = "simsits"
version = "0.0.0"
edition = "2024"
publish = false

[dependencies]
pilgrim-pulse-core = { path = "<repository>/crates/pulse-core" }

[workspace]
```

and whose `src/main.rs` is:

```rust
use pulse_core::session::file_name;
use pulse_core::sim::simulated_session;

fn main() {
    let dir = std::path::PathBuf::from(std::env::args().nth(1).expect("a folder"));
    std::fs::create_dir_all(&dir).unwrap();
    let practices = ["zazen", "breath", "metta", "walking \"slow\""];
    for i in 0..60u64 {
        let (month, day) = (1 + (i * 5 / 28) % 11, 1 + (i * 5) % 28);
        let start = format!("2026-{month:02}-{day:02}T06:{:02}:00+09:00", (i * 7) % 60);
        let practice = practices[(i % 4) as usize];
        let minutes = [20.0, 30.0, 45.0, 60.0][(i % 4) as usize];
        let session = simulated_session(i, minutes * 60.0, &start, &start, practice);
        let name = file_name(&start, practice).unwrap();
        std::fs::write(dir.join(name), session.to_json().unwrap()).unwrap();
    }
}
```

Run: `cargo run --release -- "$SCRATCH/xdg/data/pulse/simulated/sits"` in that crate, with `$SCRATCH` your scratch folder.
Expected: 60 `.pulse.json` files in that folder.

- [ ] **Step 3: Look at it**

Run: `XDG_DATA_HOME=$SCRATCH/xdg/data XDG_CONFIG_HOME=$SCRATCH/xdg/config HOME=$SCRATCH/xdg/home ./target/debug/pulse open --simulated`
Expected: `reading 60 sits…`, then the address. In the browser (and at a 390 px wide window, and in both themes):

- Home: four practice seals above the wall, each in its own ink, painted just after the wall; pointing at one shows `15 sits · usually 20 min`.
- A sit page: pointing at a dash shows `m:ss · in … s · out … s`; clicking the second ring marks it on the cover, presses `5–10`, shades 5–10 on the ink scroll, and redraws the braid and the cloud; a drag across the ink scroll chooses that stretch; the braid scrolls sideways and its thread weaves through the dashes from the first breath; switching the theme keeps the stretch.
- A practice page: its large seal, `15 sits since … · usually …`, the portrait with the other practices faint and labeled apart, three weekly charts whose dots open their sits, and its sits. `#/practice/nothing` says "There are no sits of this practice here anymore."

- [ ] **Step 4: Mark the stage**

In `IMPLEMENTATION_PLAN.md`, under `## Stage 3b-2: Read closely`, replace:

```markdown
**Status**: Not Started
```

with:

```markdown
**Status**: Complete (checked on simulated sits in headless Chrome at desktop and phone widths, light and dark; a real browser and real sits still to look at)
```

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && (cd web && npx vitest run && npx tsc --noEmit)`
Expected: 469 Rust tests and 110 web tests pass; clippy exits 0.

```bash
git add IMPLEMENTATION_PLAN.md
git commit -m "Mark Stage 3b-2 done

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

