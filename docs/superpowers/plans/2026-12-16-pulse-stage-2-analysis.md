# pulse Stage 2 (Analysis) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn a recorded sit into corrected beats, heart rate, HRV, breath, movement, heart–breath swing, settling time, and a per-sit summary, then show them with `pulse summary`.

**Architecture:** A streaming pipeline in the pure core (`crates/pulse-core/src/analysis/`), one stage per file. An `Analyzer` wires them together: heartbeat samples, accelerometer frames, and events go in, and outputs come out as soon as they are final. `finish` adds the whole-sit measures. `analyze(&Session)` replays a saved file through the same pipeline. The CLI adds a rebuildable `index.json` and a plain-text `pulse summary`.

**Tech Stack:** Rust 1.99.1 (edition 2024), serde/serde_json in the core; chrono, anyhow, clap in the CLI (all already dependencies).

**Spec:** `docs/superpowers/specs/2026-12-16-pulse-stage-2-analysis-design.md` (parent: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`)

## Global Constraints

- Edition 2024, toolchain 1.99.1. No new dependencies.
- pulse-core stays pure: no I/O, no clock, no environment access, no randomness. Its only dependencies stay `serde` and `serde_json`. It must still build for `wasm32-unknown-unknown`.
- The analysis is deterministic. The same session gives the same `Analysis`, and splitting accelerometer frames into single samples gives the same measures and the same outputs once ordered by kind and time.
- All times are seconds since the opening bell, matching the session file.
- Missing measures are explicit (`TooShort`, `NoBreathData`, `NoSettlingPoint`), never zero. In JSON: `{"measured": 48.2}`, `"tooShort"`, `"noBreathData"`, `"noSettlingPoint"`.
- No scores, grades, personal bests, or streaks. Explanations in `pulse summary` describe; they never judge.
- `ANALYSIS_VERSION = 1`.
- American English. No comments that restate code.
- Run `cargo fmt --all` before every commit. `cargo clippy --workspace --all-targets -- -D warnings` must pass; check its exit status, not filtered output.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A disconnect mid-sit.** No breath cycle, swing, in-step run, or RMSSD window may reach across the missing minute, and the sit's measures must still come out. Test: Task 7 `a_disconnect_gap_is_never_bridged`.
2. **Duplicate or out-of-order Bluetooth frames.** They are skipped and counted, never fatal, and they don't change the measures. Test: Task 7 `duplicate_frames_are_skipped_not_fatal`.
3. **A sit that ends before any data arrives.** Every measure is an explicit missing value, with no NaN and no panic. Test: Task 7 `a_sit_that_ends_before_any_data_reports_nothing_measured`.
4. **A still chest** (strap loose, or breathing too shallow to see). No phantom breaths. Test: Task 4 `a_still_chest_produces_no_breaths`.
5. **Genuine strong breathing swing.** During slow, deep breathing the longest beats of each breath must not be "corrected" as artifacts, while a real missed beat still is. Tests: Task 1 `a_strong_breathing_swing_is_not_mistaken_for_artifacts`, `a_missed_beat_is_still_caught_during_a_strong_swing`.

## File Structure

```
crates/pulse-core/src/
├── lib.rs                     adds `pub mod analysis;`
├── sim.rs                     adds DEVICE_NAME and simulated_session()
└── analysis/
    ├── mod.rs                 Output, Analysis, Analyzer, analyze, summarize, session_duration
    ├── beats.rs               BeatStage: beat times, runs, correction
    ├── hrv.rs                 HrvStage: heart rate points, RMSSD, low signal, whole-sit HRV
    ├── movement.rs            MovementStage: movement spans
    ├── breath.rs              BreathStage: breath axis, live signal, events, orientation
    ├── coupling.rs            CouplingStage: cycles, swing, in-step
    └── summary.rs             Measure, Measures, Summary, median, settling_time
crates/pulse-core/tests/
    analysis_beats.rs, analysis_hrv.rs, analysis_movement.rs, analysis_breath.rs,
    analysis_coupling.rs, analysis_summary.rs, analysis_truth.rs
src/
├── report.rs                  list line and details text for `pulse summary`
├── index.rs                   index.json refresh and find_sit
├── cli.rs                     adds `pulse summary`
├── commands.rs                adds summary(); `pulse sit` refreshes the index after saving
└── lib.rs                     adds the modules and the Summary command
tests/
    report.rs, index.rs
```

---

### Task 1: Beat stage

**Files:**
- Create: `crates/pulse-core/src/analysis/mod.rs`, `crates/pulse-core/src/analysis/beats.rs`
- Modify: `crates/pulse-core/src/lib.rs`
- Test: `crates/pulse-core/tests/analysis_beats.rs`

**Interfaces:**
- Consumes: `pulse_core::session::HeartRateSample { at, bpm, rr_ms: Vec<f64>, contact: Option<bool> }`.
- Produces (`pulse_core::analysis::beats`):
  - `Beat { at: f64, rr_ms: f64, corrected: bool, run: u32 }`
  - `BeatEvent { Beat(Beat), RunEnded { start: f64, end: f64, beats: usize } }`
  - `BeatStage::new()`, `push(&mut self, &HeartRateSample) -> Vec<BeatEvent>`, `end(&mut self) -> Vec<BeatEvent>`
  - `median_of(&mut [f64]) -> f64`
  - Consts `WINDOW_SIDE = 5`, `MIN_WINDOW = 5`, `MAX_DEVIATION = 0.2`, `SPREAD_MULTIPLE = 3.0`, `MIN_RR_MS = 300.0`, `MAX_RR_MS = 2000.0`, `REANCHOR_SECS = 2.0`.

Rules (spec section 3):
- **Beat times.** The last beat of the first packet sits at that packet's arrival; later beats add their RR. A drift over 2 s from arrival, a `contact: false` packet, or `end()` closes the run. `RunEnded` comes after the run's last beat.
- **Correction.** A beat is final once 5 later beats exist in its run, or the run ends. It is corrected when it is outside 300–2000 ms, or further from the median of its 11-beat window than `max(20% of median, 3 × quartile deviation)`. A corrected beat's RR becomes the mean of the nearest accepted neighbor on each side, else the window median.
- **Short runs.** Runs under 5 beats are emitted uncorrected.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/analysis_beats.rs`
```rust
use pulse_core::analysis::beats::{Beat, BeatEvent, BeatStage};
use pulse_core::session::HeartRateSample;

fn sample(at: f64, rr_ms: &[f64]) -> HeartRateSample {
    HeartRateSample {
        at,
        bpm: 60,
        rr_ms: rr_ms.to_vec(),
        contact: Some(true),
    }
}

fn feed(stage: &mut BeatStage, rrs: &[f64]) -> Vec<BeatEvent> {
    let mut at = 0.0;
    let mut events = Vec::new();
    for &rr in rrs {
        at += rr / 1000.0;
        events.extend(stage.push(&sample(at, &[rr])));
    }
    events.extend(stage.end());
    events
}

fn beats(events: &[BeatEvent]) -> Vec<Beat> {
    events
        .iter()
        .filter_map(|e| match e {
            BeatEvent::Beat(b) => Some(*b),
            BeatEvent::RunEnded { .. } => None,
        })
        .collect()
}

#[test]
fn the_last_beat_of_the_first_packet_lands_on_its_arrival() {
    let mut stage = BeatStage::new();
    let mut events = stage.push(&sample(10.0, &[1000.0, 1000.0]));
    events.extend(stage.end());
    let times: Vec<f64> = beats(&events).iter().map(|b| b.at).collect();
    assert_eq!(times, vec![9.0, 10.0]);
}

#[test]
fn later_beats_follow_by_adding_intervals() {
    let mut stage = BeatStage::new();
    let mut events = stage.push(&sample(1.0, &[1000.0]));
    events.extend(stage.push(&sample(2.3, &[800.0, 900.0])));
    events.extend(stage.end());
    let times: Vec<f64> = beats(&events).iter().map(|b| b.at).collect();
    assert_eq!(times, vec![1.0, 1.8, 2.7]);
}

#[test]
fn beats_wait_for_five_later_beats_before_they_are_final() {
    let mut stage = BeatStage::new();
    let mut emitted = 0;
    for i in 1..=6 {
        emitted += beats(&stage.push(&sample(f64::from(i), &[1000.0]))).len();
    }
    assert_eq!(emitted, 1);
}

#[test]
fn a_missed_beat_is_corrected_without_changing_the_count() {
    let mut rrs = vec![1000.0; 20];
    rrs[10] = 2000.0;
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert_eq!(out.len(), 20);
    assert!(out[10].corrected);
    assert_eq!(out[10].rr_ms, 1000.0);
    assert_eq!(out.iter().filter(|b| b.corrected).count(), 1);
}

#[test]
fn an_extra_beat_is_corrected() {
    let mut rrs = vec![1000.0; 20];
    rrs[10] = 500.0;
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert!(out[10].corrected);
    assert_eq!(out[10].rr_ms, 1000.0);
}

#[test]
fn impossible_intervals_are_always_corrected() {
    let mut rrs = vec![250.0; 20];
    rrs[10] = 250.0;
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert!(out.iter().all(|b| b.corrected));
}

#[test]
fn ordinary_variation_is_left_alone() {
    let rrs: Vec<f64> = (0..30)
        .map(|i| 1000.0 + 80.0 * (f64::from(i) * 0.7).sin())
        .collect();
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert!(out.iter().all(|b| !b.corrected));
}

#[test]
fn a_packet_without_contact_ends_the_run() {
    let mut stage = BeatStage::new();
    let mut events = Vec::new();
    for i in 1..=8 {
        events.extend(stage.push(&sample(f64::from(i), &[1000.0])));
    }
    events.extend(stage.push(&HeartRateSample {
        at: 9.0,
        bpm: 60,
        rr_ms: vec![1000.0],
        contact: Some(false),
    }));
    for i in 10..=17 {
        events.extend(stage.push(&sample(f64::from(i), &[1000.0])));
    }
    events.extend(stage.end());
    let ended: Vec<(f64, f64, usize)> = events
        .iter()
        .filter_map(|e| match e {
            BeatEvent::RunEnded { start, end, beats } => Some((*start, *end, *beats)),
            BeatEvent::Beat(_) => None,
        })
        .collect();
    assert_eq!(ended, vec![(1.0, 8.0, 8), (10.0, 17.0, 8)]);
    let out = beats(&events);
    assert!(out[..8].iter().all(|b| b.run == 0));
    assert!(out[8..].iter().all(|b| b.run == 1));
}

#[test]
fn a_long_silence_reanchors_into_a_new_run() {
    let mut stage = BeatStage::new();
    let mut events = Vec::new();
    for i in 1..=8 {
        events.extend(stage.push(&sample(f64::from(i), &[1000.0])));
    }
    events.extend(stage.push(&sample(20.0, &[1000.0])));
    events.extend(stage.end());
    let out = beats(&events);
    assert_eq!(out.last().unwrap().at, 20.0);
    assert_eq!(out.last().unwrap().run, 1);
}

#[test]
fn a_short_run_is_kept_uncorrected() {
    let out = beats(&feed(&mut BeatStage::new(), &[1000.0, 3000.0, 1000.0]));
    assert_eq!(out.len(), 3);
    assert!(out.iter().all(|b| !b.corrected));
}

#[test]
fn a_strong_breathing_swing_is_not_mistaken_for_artifacts() {
    let rrs: Vec<f64> = (0..60)
        .map(|i| 60_000.0 / (60.0 + 9.0 * (std::f64::consts::TAU * f64::from(i) / 10.0).sin()))
        .collect();
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert!(out.iter().all(|b| !b.corrected));
}

#[test]
fn a_missed_beat_is_still_caught_during_a_strong_swing() {
    let mut rrs: Vec<f64> = (0..60)
        .map(|i| 60_000.0 / (60.0 + 9.0 * (std::f64::consts::TAU * f64::from(i) / 10.0).sin()))
        .collect();
    rrs[30] *= 2.0;
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert!(out[30].corrected);
    assert_eq!(out.iter().filter(|b| b.corrected).count(), 1);
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test analysis_beats`
Expected: FAIL to compile with "unresolved import `pulse_core::analysis`".

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod analysis;
pub mod error;
pub mod frame;
pub mod hr;
pub mod journal;
pub mod pmd;
pub mod session;
pub mod sim;
pub mod sit;
```

**File:** `crates/pulse-core/src/analysis/mod.rs`
```rust
pub mod beats;
```

**File:** `crates/pulse-core/src/analysis/beats.rs`
```rust
//! Beat times rebuilt from RR intervals, split into gap-free runs, with
//! outliers corrected against their neighbors.

use crate::session::HeartRateSample;

pub const WINDOW_SIDE: usize = 5;
pub const MIN_WINDOW: usize = 5;
pub const MAX_DEVIATION: f64 = 0.2;
pub const SPREAD_MULTIPLE: f64 = 3.0;
pub const MIN_RR_MS: f64 = 300.0;
pub const MAX_RR_MS: f64 = 2000.0;
pub const REANCHOR_SECS: f64 = 2.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Beat {
    pub at: f64,
    pub rr_ms: f64,
    pub corrected: bool,
    pub run: u32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum BeatEvent {
    Beat(Beat),
    RunEnded { start: f64, end: f64, beats: usize },
}

#[derive(Debug, Clone, Copy)]
struct RawBeat {
    at: f64,
    rr_ms: f64,
}

#[derive(Debug, Default)]
pub struct BeatStage {
    run: u32,
    raw: Vec<RawBeat>,
    accepted: Vec<bool>,
    last_beat: Option<f64>,
}

impl BeatStage {
    pub fn new() -> BeatStage {
        BeatStage::default()
    }

    pub fn push(&mut self, sample: &HeartRateSample) -> Vec<BeatEvent> {
        let mut events = Vec::new();
        if sample.contact == Some(false) {
            self.end_run(&mut events);
            return events;
        }
        if sample.rr_ms.is_empty() {
            return events;
        }
        let total_secs: f64 = sample.rr_ms.iter().sum::<f64>() / 1000.0;
        let continues = self
            .last_beat
            .is_some_and(|last| (last + total_secs - sample.at).abs() <= REANCHOR_SECS);
        if !continues {
            self.end_run(&mut events);
        }
        let mut at = match self.last_beat {
            Some(last) if continues => last,
            _ => sample.at - total_secs,
        };
        for &rr_ms in &sample.rr_ms {
            at += rr_ms / 1000.0;
            self.raw.push(RawBeat { at, rr_ms });
        }
        self.last_beat = Some(at);
        self.decide(false, &mut events);
        events
    }

    pub fn end(&mut self) -> Vec<BeatEvent> {
        let mut events = Vec::new();
        self.end_run(&mut events);
        events
    }

    fn end_run(&mut self, events: &mut Vec<BeatEvent>) {
        self.last_beat = None;
        if self.raw.is_empty() {
            return;
        }
        self.decide(true, events);
        events.push(BeatEvent::RunEnded {
            start: self.raw[0].at,
            end: self.raw[self.raw.len() - 1].at,
            beats: self.raw.len(),
        });
        self.raw.clear();
        self.accepted.clear();
        self.run += 1;
    }

    fn decide(&mut self, flush: bool, events: &mut Vec<BeatEvent>) {
        let len = self.raw.len();
        while self.accepted.len() < len {
            let k = self.accepted.len();
            if !flush && k + WINDOW_SIDE >= len {
                break;
            }
            let beat = if len < MIN_WINDOW {
                Beat {
                    at: self.raw[k].at,
                    rr_ms: self.raw[k].rr_ms,
                    corrected: false,
                    run: self.run,
                }
            } else {
                self.correct(k)
            };
            self.accepted.push(!beat.corrected);
            events.push(BeatEvent::Beat(beat));
        }
    }

    fn correct(&self, k: usize) -> Beat {
        let lo = k.saturating_sub(WINDOW_SIDE);
        let hi = (k + WINDOW_SIDE).min(self.raw.len() - 1);
        let mut window: Vec<f64> = self.raw[lo..=hi].iter().map(|b| b.rr_ms).collect();
        let median = median_of(&mut window);
        let spread = (quantile(&window, 0.75) - quantile(&window, 0.25)) / 2.0;
        let allowed = (MAX_DEVIATION * median).max(SPREAD_MULTIPLE * spread);
        let suspect =
            |rr: f64| !(MIN_RR_MS..=MAX_RR_MS).contains(&rr) || (rr - median).abs() > allowed;
        let raw = self.raw[k];
        if !suspect(raw.rr_ms) {
            return Beat {
                at: raw.at,
                rr_ms: raw.rr_ms,
                corrected: false,
                run: self.run,
            };
        }
        let before = (lo..k)
            .rev()
            .find(|&i| self.accepted[i])
            .map(|i| self.raw[i].rr_ms);
        let after = (k + 1..=hi)
            .find(|&i| !suspect(self.raw[i].rr_ms))
            .map(|i| self.raw[i].rr_ms);
        let rr_ms = match (before, after) {
            (Some(a), Some(b)) => (a + b) / 2.0,
            _ => median,
        };
        Beat {
            at: raw.at,
            rr_ms,
            corrected: true,
            run: self.run,
        }
    }
}

fn quantile(sorted: &[f64], p: f64) -> f64 {
    let position = p * (sorted.len() - 1) as f64;
    let below = position.floor() as usize;
    let above = position.ceil() as usize;
    sorted[below] + (sorted[above] - sorted[below]) * (position - below as f64)
}

pub fn median_of(values: &mut [f64]) -> f64 {
    values.sort_by(f64::total_cmp);
    let mid = values.len() / 2;
    if values.len().is_multiple_of(2) {
        (values[mid - 1] + values[mid]) / 2.0
    } else {
        values[mid]
    }
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core --test analysis_beats`
Expected: PASS, 12 tests.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core
git commit -m "Rebuild and correct beats for analysis

Beat times come from summed intervals anchored to packet arrival and
split into gap-free runs. Outliers are corrected against an allowance
that widens with genuine breathing swing, so slow deep breathing isn't
flattened while missed and extra beats are still caught.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Heart rate and HRV stage

**Files:**
- Create: `crates/pulse-core/src/analysis/hrv.rs`
- Modify: `crates/pulse-core/src/analysis/mod.rs`
- Test: `crates/pulse-core/tests/analysis_hrv.rs`

**Interfaces:**
- Consumes: `Beat`, `MIN_WINDOW` (Task 1).
- Produces (`pulse_core::analysis::hrv`):
  - `HrvEvent { HeartRate { at, bpm }, Rmssd { at, ms: Option<f64> }, LowSignal { start, end } }`
  - `WholeSit { rmssd_ms, sdnn_ms }`
  - `HrvStage::new()`, `push_beat(&Beat) -> Vec<HrvEvent>`, `end_run(start, end, beats) -> Vec<HrvEvent>`, `finish(duration) -> Vec<HrvEvent>`
  - `final_until() -> f64`: low-signal status is final before this time.
  - Accessors `beats()`, `points()`, `stretches()`, `whole_sit() -> Option<WholeSit>`.
  - Free functions `root_mean_square(&[f64])`, `standard_deviation(&[f64])`.

Rules:
- **Heart-rate points.** Once a second, `60000 × beats / Σ rr_ms` over the trailing 5 s, weighted by time. A point is emitted once a later beat makes its window final.
- **RMSSD.** At every 10 s mark, over the trailing 60 s. The value is `None` unless the window's beats are one run spanning the whole window (within 2 s at each end). A window with more than 20% corrected beats is low signal.
- **Low-signal stretches.** Overlapping or touching low-signal windows, and runs under 5 beats, merge into stretches. A stretch is emitted once no future window can touch it.
- **Whole-sit HRV.** Uses beats outside stretches; differences are taken only within a run. With less than 60 s of such beats, it's `None`.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/analysis_hrv.rs`
```rust
use pulse_core::analysis::beats::Beat;
use pulse_core::analysis::hrv::{HrvEvent, HrvStage, root_mean_square, standard_deviation};

fn beat_train(rrs: &[f64], corrected: impl Fn(usize) -> bool) -> Vec<Beat> {
    let mut at = 0.0;
    rrs.iter()
        .enumerate()
        .map(|(i, &rr_ms)| {
            at += rr_ms / 1000.0;
            Beat {
                at,
                rr_ms,
                corrected: corrected(i),
                run: 0,
            }
        })
        .collect()
}

fn run(stage: &mut HrvStage, beats: &[Beat], duration: f64) -> Vec<HrvEvent> {
    let mut events: Vec<HrvEvent> = beats.iter().flat_map(|b| stage.push_beat(b)).collect();
    events.extend(stage.finish(duration));
    events
}

fn rmssd_points(events: &[HrvEvent]) -> Vec<(f64, Option<f64>)> {
    events
        .iter()
        .filter_map(|e| match e {
            HrvEvent::Rmssd { at, ms } => Some((*at, *ms)),
            _ => None,
        })
        .collect()
}

fn low_signal(events: &[HrvEvent]) -> Vec<(f64, f64)> {
    events
        .iter()
        .filter_map(|e| match e {
            HrvEvent::LowSignal { start, end } => Some((*start, *end)),
            _ => None,
        })
        .collect()
}

#[test]
fn rms_and_standard_deviation_are_exact() {
    assert_eq!(root_mean_square(&[3.0, -4.0]), (12.5_f64).sqrt());
    assert_eq!(
        standard_deviation(&[2.0, 4.0, 4.0, 4.0, 5.0, 5.0, 7.0, 9.0]),
        2.0
    );
}

#[test]
fn heart_rate_points_come_once_a_second_from_the_last_five_seconds() {
    let beats = beat_train(&[1000.0; 12], |_| false);
    let mut stage = HrvStage::new();
    let events = run(&mut stage, &beats, 12.0);
    let points: Vec<(f64, f64)> = events
        .iter()
        .filter_map(|e| match e {
            HrvEvent::HeartRate { at, bpm } => Some((*at, *bpm)),
            _ => None,
        })
        .collect();
    assert_eq!(points.first(), Some(&(1.0, 60.0)));
    assert_eq!(points.len(), 12);
    assert!(points.iter().all(|&(_, bpm)| bpm == 60.0));
}

#[test]
fn rmssd_needs_a_full_minute_of_one_run() {
    let rrs: Vec<f64> = (0..90)
        .map(|i| if i % 2 == 0 { 1000.0 } else { 1020.0 })
        .collect();
    let beats = beat_train(&rrs, |_| false);
    let points = rmssd_points(&run(&mut HrvStage::new(), &beats, 90.0));
    assert!(
        points
            .iter()
            .take_while(|(at, _)| *at < 60.0)
            .all(|(_, ms)| ms.is_none())
    );
    let full: Vec<f64> = points.iter().filter_map(|(_, ms)| *ms).collect();
    assert!(!full.is_empty());
    assert!(full.iter().all(|ms| (ms - 20.0).abs() < 1e-9));
}

#[test]
fn a_window_with_too_many_corrected_beats_is_low_signal() {
    let beats = beat_train(&[1000.0; 200], |i| (100..130).contains(&i));
    let events = run(&mut HrvStage::new(), &beats, 200.0);
    let stretches = low_signal(&events);
    assert_eq!(stretches.len(), 1);
    let (start, end) = stretches[0];
    assert!(start <= 101.0 && end >= 130.0, "stretch {start}..{end}");
    assert!(
        rmssd_points(&events)
            .iter()
            .any(|&(at, ms)| at == 130.0 && ms.is_none())
    );
}

#[test]
fn whole_sit_measures_skip_low_signal_and_need_a_clean_minute() {
    let mut stage = HrvStage::new();
    run(&mut stage, &beat_train(&[1000.0; 30], |_| false), 30.0);
    assert_eq!(stage.whole_sit(), None);

    let rrs: Vec<f64> = (0..120)
        .map(|i| if i % 2 == 0 { 1000.0 } else { 1010.0 })
        .collect();
    let mut stage = HrvStage::new();
    run(&mut stage, &beat_train(&rrs, |_| false), 125.0);
    let whole = stage.whole_sit().unwrap();
    assert!((whole.rmssd_ms - 10.0).abs() < 1e-9);
    assert!((whole.sdnn_ms - 5.0).abs() < 1e-9);
}

#[test]
fn measures_never_reach_across_a_gap() {
    let mut beats = beat_train(&[1000.0; 50], |_| false);
    let later: Vec<Beat> = beat_train(&[1000.0; 50], |_| false)
        .into_iter()
        .map(|b| Beat {
            at: b.at + 100.0,
            run: 1,
            ..b
        })
        .collect();
    beats.extend(later);
    let points = rmssd_points(&run(&mut HrvStage::new(), &beats, 150.0));
    assert!(points.iter().all(|(_, ms)| ms.is_none()));
}

#[test]
fn a_tiny_run_counts_as_low_signal() {
    let mut stage = HrvStage::new();
    let events = stage.end_run(5.0, 7.0, 3);
    let mut all = events;
    all.extend(stage.finish(10.0));
    assert_eq!(low_signal(&all), vec![(5.0, 7.0)]);
}

#[test]
fn heart_rate_points_weigh_time_not_beats() {
    let beats = beat_train(
        &[500.0, 1500.0, 500.0, 1500.0, 500.0, 1500.0, 500.0, 1500.0],
        |_| false,
    );
    let mut stage = HrvStage::new();
    run(&mut stage, &beats, 8.0);
    let (_, bpm) = stage
        .points()
        .iter()
        .copied()
        .find(|&(at, _)| at == 4.0)
        .unwrap();
    assert!((bpm - 60.0).abs() < 1e-9, "{bpm} bpm");
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test analysis_hrv`
Expected: FAIL to compile with "unresolved import `pulse_core::analysis::hrv`".

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/analysis/mod.rs`
```rust
pub mod beats;
pub mod hrv;
```

**File:** `crates/pulse-core/src/analysis/hrv.rs`
```rust
//! Smoothed heart rate, rolling RMSSD, low-signal stretches, and whole-sit
//! RMSSD and SDNN, all from corrected beats.

use super::beats::{Beat, MIN_WINDOW};

pub const HEART_RATE_WINDOW_SECS: f64 = 5.0;
pub const RMSSD_WINDOW_SECS: f64 = 60.0;
pub const RMSSD_EVERY_SECS: f64 = 10.0;
pub const LOW_SIGNAL_FRACTION: f64 = 0.2;
pub const RUN_COVER_SLACK_SECS: f64 = 2.0;
pub const MIN_CLEAN_SECS: f64 = 60.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum HrvEvent {
    HeartRate { at: f64, bpm: f64 },
    Rmssd { at: f64, ms: Option<f64> },
    LowSignal { start: f64, end: f64 },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WholeSit {
    pub rmssd_ms: f64,
    pub sdnn_ms: f64,
}

#[derive(Debug)]
pub struct HrvStage {
    beats: Vec<Beat>,
    next_second: Option<f64>,
    next_mark: f64,
    last_mark: f64,
    open: Vec<(f64, f64)>,
    stretches: Vec<(f64, f64)>,
    points: Vec<(f64, f64)>,
}

impl Default for HrvStage {
    fn default() -> HrvStage {
        HrvStage::new()
    }
}

impl HrvStage {
    pub fn new() -> HrvStage {
        HrvStage {
            beats: Vec::new(),
            next_second: None,
            next_mark: RMSSD_EVERY_SECS,
            last_mark: 0.0,
            open: Vec::new(),
            stretches: Vec::new(),
            points: Vec::new(),
        }
    }

    pub fn push_beat(&mut self, beat: &Beat) -> Vec<HrvEvent> {
        let mut events = Vec::new();
        self.beats.push(*beat);
        let first_second = *self.next_second.get_or_insert(beat.at.ceil());
        let mut second = first_second;
        while second < beat.at {
            self.heart_rate_point(second, &mut events);
            second += 1.0;
        }
        self.next_second = Some(second);
        while self.next_mark < beat.at {
            self.evaluate(self.next_mark, &mut events);
            self.next_mark += RMSSD_EVERY_SECS;
        }
        self.close_stretches(self.final_until(), &mut events);
        events
    }

    pub fn end_run(&mut self, start: f64, end: f64, beats: usize) -> Vec<HrvEvent> {
        let mut events = Vec::new();
        if beats < MIN_WINDOW {
            self.mark_low_signal(start, end);
            self.close_stretches(self.final_until(), &mut events);
        }
        events
    }

    pub fn finish(&mut self, duration: f64) -> Vec<HrvEvent> {
        let mut events = Vec::new();
        if let (Some(mut second), Some(last)) = (self.next_second, self.beats.last().map(|b| b.at))
        {
            while second <= last.min(duration) {
                self.heart_rate_point(second, &mut events);
                second += 1.0;
            }
            self.next_second = Some(second);
        }
        while self.next_mark <= duration {
            self.evaluate(self.next_mark, &mut events);
            self.next_mark += RMSSD_EVERY_SECS;
        }
        self.close_stretches(f64::INFINITY, &mut events);
        events
    }

    pub fn final_until(&self) -> f64 {
        let latest = self.beats.last().map_or(f64::NEG_INFINITY, |b| b.at);
        latest.min(self.last_mark + RMSSD_EVERY_SECS - RMSSD_WINDOW_SECS)
    }

    pub fn beats(&self) -> &[Beat] {
        &self.beats
    }

    pub fn points(&self) -> &[(f64, f64)] {
        &self.points
    }

    pub fn stretches(&self) -> &[(f64, f64)] {
        &self.stretches
    }

    pub fn whole_sit(&self) -> Option<WholeSit> {
        let clean = |b: &Beat| !self.stretches.iter().any(|&(s, e)| b.at >= s && b.at <= e);
        let clean_beats: Vec<&Beat> = self.beats.iter().filter(|b| clean(b)).collect();
        let clean_secs: f64 = clean_beats.iter().map(|b| b.rr_ms).sum::<f64>() / 1000.0;
        if clean_secs < MIN_CLEAN_SECS {
            return None;
        }
        let diffs: Vec<f64> = self
            .beats
            .windows(2)
            .filter(|w| w[0].run == w[1].run && clean(&w[0]) && clean(&w[1]))
            .map(|w| w[1].rr_ms - w[0].rr_ms)
            .collect();
        let rr: Vec<f64> = clean_beats.iter().map(|b| b.rr_ms).collect();
        Some(WholeSit {
            rmssd_ms: root_mean_square(&diffs),
            sdnn_ms: standard_deviation(&rr),
        })
    }

    fn heart_rate_point(&mut self, second: f64, events: &mut Vec<HrvEvent>) {
        let window: Vec<f64> = self
            .beats
            .iter()
            .rev()
            .skip_while(|b| b.at > second)
            .take_while(|b| b.at > second - HEART_RATE_WINDOW_SECS)
            .map(|b| b.rr_ms)
            .collect();
        if window.is_empty() {
            return;
        }
        let bpm = 60_000.0 * window.len() as f64 / window.iter().sum::<f64>();
        self.points.push((second, bpm));
        events.push(HrvEvent::HeartRate { at: second, bpm });
    }

    fn evaluate(&mut self, mark: f64, events: &mut Vec<HrvEvent>) {
        self.last_mark = mark;
        let start = mark - RMSSD_WINDOW_SECS;
        let window: Vec<Beat> = self
            .beats
            .iter()
            .filter(|b| b.at > start && b.at <= mark)
            .copied()
            .collect();
        let corrected = window.iter().filter(|b| b.corrected).count();
        let low_signal =
            !window.is_empty() && corrected as f64 > LOW_SIGNAL_FRACTION * window.len() as f64;
        if low_signal {
            self.mark_low_signal(start.max(0.0), mark);
        }
        let covers = match (window.first(), window.last()) {
            (Some(first), Some(last)) => {
                first.at <= start + RUN_COVER_SLACK_SECS
                    && last.at >= mark - RUN_COVER_SLACK_SECS
                    && window.iter().all(|b| b.run == first.run)
            }
            _ => false,
        };
        let ms = (!low_signal && covers && window.len() >= 2).then(|| {
            let diffs: Vec<f64> = window.windows(2).map(|w| w[1].rr_ms - w[0].rr_ms).collect();
            root_mean_square(&diffs)
        });
        events.push(HrvEvent::Rmssd { at: mark, ms });
    }

    fn mark_low_signal(&mut self, start: f64, end: f64) {
        self.open.push((start, end));
        self.open.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut merged: Vec<(f64, f64)> = Vec::new();
        for &(s, e) in &self.open {
            match merged.last_mut() {
                Some(last) if s <= last.1 => last.1 = last.1.max(e),
                _ => merged.push((s, e)),
            }
        }
        self.open = merged;
    }

    fn close_stretches(&mut self, until: f64, events: &mut Vec<HrvEvent>) {
        while let Some(&(start, end)) = self.open.first() {
            if end >= until {
                break;
            }
            self.open.remove(0);
            self.stretches.push((start, end));
            events.push(HrvEvent::LowSignal { start, end });
        }
    }
}

pub fn root_mean_square(values: &[f64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    (values.iter().map(|v| v * v).sum::<f64>() / values.len() as f64).sqrt()
}

pub fn standard_deviation(values: &[f64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mean = values.iter().sum::<f64>() / values.len() as f64;
    root_mean_square(&values.iter().map(|v| v - mean).collect::<Vec<_>>())
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core --test analysis_hrv`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core
git commit -m "Add time-weighted heart rate, rolling RMSSD, and low signal

Heart rate points count beats per minute over time rather than
averaging per-beat rates, which would lean high whenever the heart
swings. RMSSD windows never reach across a gap, and heavily corrected
windows become low-signal stretches.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Movement stage

**Files:**
- Create: `crates/pulse-core/src/analysis/movement.rs`
- Modify: `crates/pulse-core/src/analysis/mod.rs`
- Test: `crates/pulse-core/tests/analysis_movement.rs`

**Interfaces:**
- Produces (`pulse_core::analysis::movement`):
  - `MovementStage::new()`, `push(at, xyz: [f64; 3]) -> Vec<(f64, f64)>` (finished spans), `is_moving()`, `final_until() -> f64`, `finish() -> Vec<(f64, f64)>`
  - Consts `BASELINE_SECS = 20`, `START_MG = 60`, `END_MG = 30`, `QUIET_SECS = 1`, `MIN_SECS = 0.2`, `MERGE_SECS = 2`.

Rules:
- **Deviation.** The distance from the trailing 20 s mean vector.
- **Start and end.** A span starts above 60 mG and ends after 1 s below 30 mG.
- **Short spans and merging.** Spans under 0.2 s are dropped. Spans less than 2 s apart merge. A span is emitted once no later movement can merge with it.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/analysis_movement.rs`
```rust
use std::f64::consts::TAU;

use pulse_core::analysis::movement::MovementStage;

const HZ: f64 = 50.0;

fn run(seconds: f64, bursts: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let mut stage = MovementStage::new();
    let mut spans = Vec::new();
    let samples = (seconds * HZ) as usize;
    for n in 0..samples {
        let at = n as f64 / HZ;
        let breath = 15.0 * (TAU * 0.1 * at).sin();
        let burst = if bursts.iter().any(|&(s, e)| at >= s && at < e) {
            150.0 * (TAU * 3.0 * at).sin()
        } else {
            0.0
        };
        spans.extend(stage.push(at, [20.0, -990.0 + burst, 130.0 + breath]));
    }
    spans.extend(stage.finish());
    spans
}

#[test]
fn breathing_alone_is_not_movement() {
    assert!(run(120.0, &[]).is_empty());
}

#[test]
fn a_fidget_becomes_one_span() {
    let spans = run(120.0, &[(60.0, 61.5)]);
    assert_eq!(spans.len(), 1);
    let (start, end) = spans[0];
    assert!((60.0..60.2).contains(&start), "start {start}");
    assert!((61.2..=61.5).contains(&end), "end {end}");
}

#[test]
fn a_twitch_shorter_than_a_fifth_of_a_second_is_ignored() {
    assert!(run(120.0, &[(60.0, 60.1)]).is_empty());
}

#[test]
fn movements_less_than_two_seconds_apart_merge() {
    let spans = run(120.0, &[(60.0, 61.0), (62.5, 63.5)]);
    assert_eq!(spans.len(), 1);
    assert!(spans[0].1 > 63.0);
}

#[test]
fn movements_further_apart_stay_separate() {
    assert_eq!(run(120.0, &[(60.0, 61.0), (70.0, 71.0)]).len(), 2);
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test analysis_movement`
Expected: FAIL to compile with "unresolved import `pulse_core::analysis::movement`".

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/analysis/mod.rs`
```rust
pub mod beats;
pub mod hrv;
pub mod movement;
```

**File:** `crates/pulse-core/src/analysis/movement.rs`
```rust
//! Movement spans: moments the chest moved far from where it has been
//! resting, such as shifting posture.

use std::collections::VecDeque;

pub const BASELINE_SECS: f64 = 20.0;
pub const START_MG: f64 = 60.0;
pub const END_MG: f64 = 30.0;
pub const QUIET_SECS: f64 = 1.0;
pub const MIN_SECS: f64 = 0.2;
pub const MERGE_SECS: f64 = 2.0;

#[derive(Debug, Clone, Copy)]
struct Active {
    start: f64,
    last_loud: f64,
}

#[derive(Debug, Default)]
pub struct MovementStage {
    window: VecDeque<(f64, [f64; 3])>,
    sums: [f64; 3],
    active: Option<Active>,
    pending: Option<(f64, f64)>,
    last_at: Option<f64>,
}

impl MovementStage {
    pub fn new() -> MovementStage {
        MovementStage::default()
    }

    pub fn push(&mut self, at: f64, xyz: [f64; 3]) -> Vec<(f64, f64)> {
        let mut done = Vec::new();
        let deviation = match self.window.len() {
            0 => 0.0,
            n => {
                let mean = self.sums.map(|s| s / n as f64);
                distance(xyz, mean)
            }
        };
        self.add(at, xyz);
        self.last_at = Some(at);
        match self.active {
            None if deviation > START_MG => {
                self.active = Some(Active {
                    start: at,
                    last_loud: at,
                });
            }
            None => {}
            Some(ref mut active) if deviation >= END_MG => active.last_loud = at,
            Some(active) if at - active.last_loud >= QUIET_SECS => {
                self.active = None;
                self.settle(active.start, active.last_loud, &mut done);
            }
            Some(_) => {}
        }
        if self.active.is_none()
            && let Some((start, end)) = self.pending
            && at - end >= MERGE_SECS
        {
            self.pending = None;
            done.push((start, end));
        }
        done
    }

    pub fn is_moving(&self) -> bool {
        self.active.is_some()
    }

    pub fn final_until(&self) -> f64 {
        let open = self
            .pending
            .map(|(start, _)| start)
            .or(self.active.map(|a| a.start));
        let settled = self
            .last_at
            .map_or(f64::NEG_INFINITY, |at| at - QUIET_SECS - MERGE_SECS);
        open.map_or(settled, |start| start.min(settled))
    }

    pub fn finish(&mut self) -> Vec<(f64, f64)> {
        let mut done = Vec::new();
        if let Some(active) = self.active.take() {
            self.settle(active.start, active.last_loud, &mut done);
        }
        if let Some(span) = self.pending.take() {
            done.push(span);
        }
        self.window.clear();
        self.sums = [0.0; 3];
        self.last_at = None;
        done
    }

    fn add(&mut self, at: f64, xyz: [f64; 3]) {
        self.window.push_back((at, xyz));
        for (sum, v) in self.sums.iter_mut().zip(xyz) {
            *sum += v;
        }
        while let Some(&(old_at, old)) = self.window.front() {
            if old_at > at - BASELINE_SECS {
                break;
            }
            self.window.pop_front();
            for (sum, v) in self.sums.iter_mut().zip(old) {
                *sum -= v;
            }
        }
    }

    fn settle(&mut self, start: f64, end: f64, done: &mut Vec<(f64, f64)>) {
        if end - start < MIN_SECS {
            return;
        }
        match self.pending {
            Some((pending_start, pending_end)) if start - pending_end < MERGE_SECS => {
                self.pending = Some((pending_start, end));
            }
            Some(previous) => {
                done.push(previous);
                self.pending = Some((start, end));
            }
            None => self.pending = Some((start, end)),
        }
    }
}

fn distance(a: [f64; 3], b: [f64; 3]) -> f64 {
    a.iter()
        .zip(b)
        .map(|(x, y)| (x - y).powi(2))
        .sum::<f64>()
        .sqrt()
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core --test analysis_movement`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core
git commit -m "Detect movement spans from the chest accelerometer

A shift in posture shows up as the chest moving far from its recent
resting position; breathing alone never crosses the threshold.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Breath stage

**Files:**
- Create: `crates/pulse-core/src/analysis/breath.rs`
- Modify: `crates/pulse-core/src/analysis/mod.rs`
- Test: `crates/pulse-core/tests/analysis_breath.rs`

**Interfaces:**
- Consumes: `Beat` (Task 1).
- Produces (`pulse_core::analysis::breath`):
  - `BreathKind { Inhale, Exhale }` (Serialize, camelCase)
  - `BreathOutput { Live { at, value }, Event { at, kind } }`
  - `BreathStage::new()`, `push_sample(at, xyz, moving: bool) -> Vec<BreathOutput>`, `push_beat(&Beat)`, `reset()`

Rules (spec section 4):
- **Detrending.** Each axis loses its trailing 20 s mean.
- **Axis.** Every second, the principal axis of the last 30 s (power iteration on the covariance) becomes the breath direction. Each new direction keeps the previous sign. The first direction has its largest component positive. Nothing comes out until 10 s of samples exist.
- **Live signal.** A 50-sample moving average (0.5 s behind), emitted every fifth sample, divided by 1.5× the 30 s RMS and clamped to −1…1.
- **Events.** A hysteresis detector with `h = max(3 mG, 0.5 × RMS)`. A low point is an inhale and a high point an exhale, each stamped 0.5 s before the extreme was seen.
- **Orientation.** Each beat votes once the accelerometer is 15 s past it. The vote pairs the breath at the beat's interval midpoint (plus the 0.5 s delay) with that beat's rate minus its trailing 30 s mean. Every 10 s, with at least 20 pairs from the last 60 s, a correlation below −0.2 flips the sign.
- **Movement.** While moving, samples stay out of the axis and RMS buffers and no events are detected.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/analysis_breath.rs`
```rust
use std::f64::consts::TAU;

use pulse_core::analysis::beats::Beat;
use pulse_core::analysis::breath::{BreathKind, BreathOutput, BreathStage};

const HZ: f64 = 50.0;
const BREATH_HZ: f64 = 0.1;
const HEART_LAG_SECS: f64 = 5.0;

struct Chest {
    axis: [f64; 3],
    amplitude_mg: f64,
}

fn chest_sample(chest: &Chest, at: f64) -> [f64; 3] {
    let displacement = chest.amplitude_mg * (TAU * BREATH_HZ * at).sin();
    let gravity = [20.0, -990.0, 130.0];
    std::array::from_fn(|i| gravity[i] + chest.axis[i] * displacement)
}

fn heart_beats(seconds: f64, swing_bpm: f64) -> Vec<Beat> {
    let mut beats = Vec::new();
    let mut at = 0.0;
    while at < seconds {
        let bpm = 60.0 + swing_bpm * (TAU * BREATH_HZ * at).sin();
        let rr_ms = 60_000.0 / bpm;
        at += rr_ms / 1000.0;
        beats.push(Beat {
            at,
            rr_ms,
            corrected: false,
            run: 0,
        });
    }
    beats
}

fn run(
    chest: &Chest,
    seconds: f64,
    swing_bpm: f64,
    moving: impl Fn(f64) -> bool,
) -> Vec<BreathOutput> {
    let mut stage = BreathStage::new();
    let beats = heart_beats(seconds, swing_bpm);
    let mut next_beat = 0;
    let mut out = Vec::new();
    for n in 0..(seconds * HZ) as usize {
        let at = n as f64 / HZ;
        out.extend(stage.push_sample(at, chest_sample(chest, at), moving(at)));
        while next_beat < beats.len() && beats[next_beat].at <= at - HEART_LAG_SECS {
            stage.push_beat(&beats[next_beat]);
            next_beat += 1;
        }
    }
    out
}

fn events(out: &[BreathOutput], kind: BreathKind, after: f64) -> Vec<f64> {
    out.iter()
        .filter_map(|o| match o {
            BreathOutput::Event { at, kind: k } if *k == kind && *at > after => Some(*at),
            _ => None,
        })
        .collect()
}

fn assert_on_true_inhales(inhales: &[f64]) {
    assert!(!inhales.is_empty());
    for &at in inhales {
        let cycles = at * BREATH_HZ - 0.75;
        let off_secs = (cycles - cycles.round()).abs() / BREATH_HZ;
        assert!(
            off_secs < 1.0,
            "inhale at {at} is {off_secs} s from a true low point"
        );
    }
}

const UPRIGHT: Chest = Chest {
    axis: [0.0, 0.0, 1.0],
    amplitude_mg: 15.0,
};

#[test]
fn inhales_land_on_the_low_points_of_the_chest() {
    let out = run(&UPRIGHT, 120.0, 5.0, |_| false);
    let inhales = events(&out, BreathKind::Inhale, 20.0);
    assert_on_true_inhales(&inhales);
    assert!(
        (9..=11).contains(&inhales.len()),
        "{} inhales in 100 s",
        inhales.len()
    );
}

#[test]
fn inhales_and_exhales_alternate() {
    let out = run(&UPRIGHT, 120.0, 5.0, |_| false);
    let kinds: Vec<BreathKind> = out
        .iter()
        .filter_map(|o| match o {
            BreathOutput::Event { kind, .. } => Some(*kind),
            BreathOutput::Live { .. } => None,
        })
        .collect();
    assert!(kinds.windows(2).all(|w| w[0] != w[1]));
}

#[test]
fn the_live_signal_follows_the_chest_ten_times_a_second() {
    let out = run(&UPRIGHT, 120.0, 5.0, |_| false);
    let live: Vec<(f64, f64)> = out
        .iter()
        .filter_map(|o| match o {
            BreathOutput::Live { at, value } => Some((*at, *value)),
            BreathOutput::Event { .. } => None,
        })
        .filter(|(at, _)| *at > 40.0)
        .collect();
    assert!(
        (790..=810).contains(&live.len()),
        "{} live values in 80 s",
        live.len()
    );
    assert!(live.iter().all(|(_, v)| (-1.0..=1.0).contains(v)));
    let agreement: f64 = live
        .iter()
        .map(|&(at, v)| v * (TAU * BREATH_HZ * (at - 0.5)).sin())
        .sum::<f64>()
        / live.len() as f64;
    assert!(agreement > 0.3, "agreement {agreement}");
}

#[test]
fn a_rotated_strap_finds_the_same_breaths() {
    let s = std::f64::consts::FRAC_1_SQRT_2;
    let rotated = Chest {
        axis: [s, s, 0.0],
        amplitude_mg: 15.0,
    };
    assert_on_true_inhales(&events(
        &run(&rotated, 120.0, 5.0, |_| false),
        BreathKind::Inhale,
        20.0,
    ));
}

#[test]
fn an_upside_down_strap_is_set_right_by_the_heart() {
    let inverted = Chest {
        axis: [0.0, 0.0, -1.0],
        amplitude_mg: 15.0,
    };
    let out = run(&inverted, 240.0, 5.0, |_| false);
    assert_on_true_inhales(&events(&out, BreathKind::Inhale, 90.0));
}

#[test]
fn nothing_is_detected_while_moving() {
    let out = run(&UPRIGHT, 120.0, 5.0, |at| (60.0..80.0).contains(&at));
    assert!(
        events(&out, BreathKind::Inhale, 0.0)
            .iter()
            .chain(&events(&out, BreathKind::Exhale, 0.0))
            .all(|&at| !(60.5..80.0).contains(&at))
    );
}

#[test]
fn nothing_comes_out_during_the_first_ten_seconds() {
    let out = run(&UPRIGHT, 9.5, 5.0, |_| false);
    assert!(out.is_empty());
}

#[test]
fn without_a_heart_swing_an_upside_down_strap_stays_upside_down() {
    let inverted = Chest {
        axis: [0.0, 0.0, -1.0],
        amplitude_mg: 15.0,
    };
    let inhales = events(
        &run(&inverted, 240.0, 0.0, |_| false),
        BreathKind::Inhale,
        90.0,
    );
    assert!(!inhales.is_empty());
    for at in inhales {
        let cycles = at * BREATH_HZ - 0.25;
        let off_secs = (cycles - cycles.round()).abs() / BREATH_HZ;
        assert!(off_secs < 1.0, "inhale at {at} should sit on a high point");
    }
}

#[test]
fn a_still_chest_produces_no_breaths() {
    let still = Chest {
        axis: [0.0, 0.0, 1.0],
        amplitude_mg: 0.0,
    };
    let out = run(&still, 120.0, 5.0, |_| false);
    assert!(out.iter().all(|o| matches!(o, BreathOutput::Live { .. })));
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test analysis_breath`
Expected: FAIL to compile with "unresolved import `pulse_core::analysis::breath`".

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/analysis/mod.rs`
```rust
pub mod beats;
pub mod breath;
pub mod hrv;
pub mod movement;
```

**File:** `crates/pulse-core/src/analysis/breath.rs`
```rust
//! Breathing from the chest accelerometer: a live signal for scenes and
//! confirmed inhale/exhale events for analysis. The heart decides which way
//! is in, since it speeds up on the inhale.

use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

use super::beats::Beat;

pub const DETREND_SECS: f64 = 20.0;
pub const AXIS_SECS: f64 = 30.0;
pub const AXIS_EVERY_SECS: f64 = 1.0;
pub const WARMUP_SECS: f64 = 10.0;
pub const SMOOTH_SAMPLES: usize = 50;
pub const SMOOTH_DELAY_SECS: f64 = 0.5;
pub const LIVE_EVERY: usize = 5;
pub const LIVE_SCALE: f64 = 1.5;
pub const RMS_SECS: f64 = 30.0;
pub const HYSTERESIS_FRACTION: f64 = 0.5;
pub const MIN_HYSTERESIS_MG: f64 = 3.0;
pub const SIGN_EVERY_SECS: f64 = 10.0;
pub const SIGN_WINDOW_SECS: f64 = 60.0;
pub const SIGN_FLIP_BELOW: f64 = -0.2;
pub const SIGN_MIN_PAIRS: usize = 20;
pub const HEART_BASELINE_SECS: f64 = 30.0;
pub const HISTORY_SECS: f64 = 120.0;
pub const SIGN_LAG_SECS: f64 = 15.0;
const POWER_ITERATIONS: usize = 30;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BreathKind {
    Inhale,
    Exhale,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum BreathOutput {
    Live { at: f64, value: f64 },
    Event { at: f64, kind: BreathKind },
}

#[derive(Debug, Clone, Copy)]
enum Tracking {
    Start {
        min: f64,
        min_at: f64,
        max: f64,
        max_at: f64,
    },
    Rising {
        max: f64,
        at: f64,
    },
    Falling {
        min: f64,
        at: f64,
    },
}

#[derive(Debug, Default)]
struct Covariance {
    samples: VecDeque<(f64, [f64; 3])>,
    sum: [f64; 3],
    products: [[f64; 3]; 3],
}

impl Covariance {
    fn add(&mut self, at: f64, v: [f64; 3]) {
        self.samples.push_back((at, v));
        self.apply(v, 1.0);
    }

    fn drop_before(&mut self, cutoff: f64) {
        while let Some(&(at, v)) = self.samples.front() {
            if at > cutoff {
                break;
            }
            self.samples.pop_front();
            self.apply(v, -1.0);
        }
    }

    fn apply(&mut self, v: [f64; 3], sign: f64) {
        for i in 0..3 {
            self.sum[i] += sign * v[i];
            for j in 0..3 {
                self.products[i][j] += sign * v[i] * v[j];
            }
        }
    }

    fn span(&self) -> f64 {
        match (self.samples.front(), self.samples.back()) {
            (Some(first), Some(last)) => last.0 - first.0,
            _ => 0.0,
        }
    }

    fn matrix(&self) -> [[f64; 3]; 3] {
        let n = self.samples.len().max(1) as f64;
        let mut m = [[0.0; 3]; 3];
        for (i, row) in m.iter_mut().enumerate() {
            for (j, cell) in row.iter_mut().enumerate() {
                *cell = self.products[i][j] / n - (self.sum[i] / n) * (self.sum[j] / n);
            }
        }
        m
    }
}

#[derive(Debug)]
pub struct BreathStage {
    detrend: VecDeque<(f64, [f64; 3])>,
    detrend_sum: [f64; 3],
    axis: Covariance,
    direction: Option<[f64; 3]>,
    next_axis_at: f64,
    sign: f64,
    smooth: VecDeque<f64>,
    smooth_sum: f64,
    squares: VecDeque<(f64, f64)>,
    squares_sum: f64,
    tracking: Option<Tracking>,
    counter: usize,
    history: VecDeque<(f64, f64)>,
    heart: VecDeque<(f64, f64)>,
    pairs: VecDeque<(f64, f64, f64)>,
    next_sign_at: Option<f64>,
    waiting: VecDeque<Beat>,
    last_sample_at: f64,
}

impl Default for BreathStage {
    fn default() -> BreathStage {
        BreathStage::new()
    }
}

impl BreathStage {
    pub fn new() -> BreathStage {
        BreathStage {
            detrend: VecDeque::new(),
            detrend_sum: [0.0; 3],
            axis: Covariance::default(),
            direction: None,
            next_axis_at: f64::NEG_INFINITY,
            sign: 1.0,
            smooth: VecDeque::new(),
            smooth_sum: 0.0,
            squares: VecDeque::new(),
            squares_sum: 0.0,
            tracking: None,
            counter: 0,
            history: VecDeque::new(),
            heart: VecDeque::new(),
            pairs: VecDeque::new(),
            next_sign_at: None,
            waiting: VecDeque::new(),
            last_sample_at: f64::NEG_INFINITY,
        }
    }

    pub fn push_sample(&mut self, at: f64, xyz: [f64; 3], moving: bool) -> Vec<BreathOutput> {
        let mut out = Vec::new();
        self.last_sample_at = at;
        self.vote_ready(at);
        let detrended = self.detrend(at, xyz);
        if !moving {
            self.axis.add(at, detrended);
        }
        self.axis.drop_before(at - AXIS_SECS);
        if at >= self.next_axis_at && self.axis.span() >= WARMUP_SECS {
            self.update_direction();
            self.next_axis_at = at + AXIS_EVERY_SECS;
        }
        let warmed = self.detrend_span() >= WARMUP_SECS;
        let Some(direction) = self.direction.filter(|_| warmed) else {
            return out;
        };
        let projected = self.sign * dot(detrended, direction);
        let smoothed = self.smooth(projected);
        if !moving {
            self.squares.push_back((at, smoothed * smoothed));
            self.squares_sum += smoothed * smoothed;
        }
        while let Some(&(old_at, square)) = self.squares.front() {
            if old_at > at - RMS_SECS {
                break;
            }
            self.squares.pop_front();
            self.squares_sum -= square;
        }
        let rms = (self.squares_sum.max(0.0) / self.squares.len().max(1) as f64).sqrt();
        self.counter += 1;
        if self.counter.is_multiple_of(LIVE_EVERY) {
            self.history.push_back((at, smoothed));
            while self
                .history
                .front()
                .is_some_and(|&(t, _)| t < at - HISTORY_SECS)
            {
                self.history.pop_front();
            }
            let value = if rms > 0.0 {
                (smoothed / (LIVE_SCALE * rms)).clamp(-1.0, 1.0)
            } else {
                0.0
            };
            out.push(BreathOutput::Live { at, value });
        }
        if !moving {
            let threshold = (HYSTERESIS_FRACTION * rms).max(MIN_HYSTERESIS_MG);
            if let Some(event) = self.track(at, smoothed, threshold) {
                out.push(event);
            }
        }
        out
    }

    pub fn push_beat(&mut self, beat: &Beat) {
        self.waiting.push_back(*beat);
        self.vote_ready(self.last_sample_at);
    }

    fn vote_ready(&mut self, now: f64) {
        while let Some(beat) = self.waiting.front().copied() {
            if beat.at + SIGN_LAG_SECS > now {
                break;
            }
            self.waiting.pop_front();
            self.vote(&beat);
        }
    }

    fn vote(&mut self, beat: &Beat) {
        let middle = beat.at - beat.rr_ms / 2000.0;
        let bpm = 60_000.0 / beat.rr_ms;
        self.heart.push_back((middle, bpm));
        while self
            .heart
            .front()
            .is_some_and(|&(t, _)| t < middle - HEART_BASELINE_SECS)
        {
            self.heart.pop_front();
        }
        let baseline = self.heart.iter().map(|&(_, v)| v).sum::<f64>() / self.heart.len() as f64;
        let Some(breath) = self.breath_at(middle + SMOOTH_DELAY_SECS) else {
            return;
        };
        self.pairs.push_back((middle, breath, bpm - baseline));
        while self
            .pairs
            .front()
            .is_some_and(|&(t, _, _)| t < middle - SIGN_WINDOW_SECS)
        {
            self.pairs.pop_front();
        }
        let next = *self.next_sign_at.get_or_insert(middle + SIGN_EVERY_SECS);
        if middle >= next {
            self.next_sign_at = Some(middle + SIGN_EVERY_SECS);
            if self.pairs.len() >= SIGN_MIN_PAIRS && correlation(&self.pairs) < SIGN_FLIP_BELOW {
                self.flip();
            }
        }
    }

    pub fn reset(&mut self) {
        let (direction, sign) = (self.direction, self.sign);
        *self = BreathStage::new();
        self.direction = direction;
        self.sign = sign;
    }

    fn detrend(&mut self, at: f64, xyz: [f64; 3]) -> [f64; 3] {
        self.detrend.push_back((at, xyz));
        for (sum, v) in self.detrend_sum.iter_mut().zip(xyz) {
            *sum += v;
        }
        while let Some(&(old_at, old)) = self.detrend.front() {
            if old_at > at - DETREND_SECS {
                break;
            }
            self.detrend.pop_front();
            for (sum, v) in self.detrend_sum.iter_mut().zip(old) {
                *sum -= v;
            }
        }
        let n = self.detrend.len() as f64;
        std::array::from_fn(|i| xyz[i] - self.detrend_sum[i] / n)
    }

    fn detrend_span(&self) -> f64 {
        match (self.detrend.front(), self.detrend.back()) {
            (Some(first), Some(last)) => last.0 - first.0,
            _ => 0.0,
        }
    }

    fn update_direction(&mut self) {
        let m = self.axis.matrix();
        let mut v = self.direction.unwrap_or_else(|| {
            let k = (0..3)
                .max_by(|&a, &b| m[a][a].total_cmp(&m[b][b]))
                .unwrap_or(2);
            std::array::from_fn(|i| if i == k { 1.0 } else { 0.0 })
        });
        for _ in 0..POWER_ITERATIONS {
            let next: [f64; 3] = std::array::from_fn(|i| (0..3).map(|j| m[i][j] * v[j]).sum());
            let norm = dot(next, next).sqrt();
            if norm <= f64::EPSILON {
                return;
            }
            v = next.map(|x| x / norm);
        }
        match self.direction {
            Some(previous) if dot(v, previous) < 0.0 => v = v.map(|x| -x),
            Some(_) => {}
            None => {
                let k = (0..3)
                    .max_by(|&a, &b| v[a].abs().total_cmp(&v[b].abs()))
                    .unwrap_or(2);
                if v[k] < 0.0 {
                    v = v.map(|x| -x);
                }
            }
        }
        self.direction = Some(v);
    }

    fn smooth(&mut self, value: f64) -> f64 {
        self.smooth.push_back(value);
        self.smooth_sum += value;
        if self.smooth.len() > SMOOTH_SAMPLES
            && let Some(old) = self.smooth.pop_front()
        {
            self.smooth_sum -= old;
        }
        self.smooth_sum / self.smooth.len() as f64
    }

    fn track(&mut self, at: f64, value: f64, threshold: f64) -> Option<BreathOutput> {
        let event_at = |t: f64| t - SMOOTH_DELAY_SECS;
        let (next, event) = match self.tracking {
            None => (
                Tracking::Start {
                    min: value,
                    min_at: at,
                    max: value,
                    max_at: at,
                },
                None,
            ),
            Some(Tracking::Start {
                min,
                min_at,
                max,
                max_at,
            }) => {
                if value >= min + threshold {
                    (
                        Tracking::Rising { max: value, at },
                        Some((event_at(min_at), BreathKind::Inhale)),
                    )
                } else if value <= max - threshold {
                    (
                        Tracking::Falling { min: value, at },
                        Some((event_at(max_at), BreathKind::Exhale)),
                    )
                } else {
                    let (min, min_at) = if value < min {
                        (value, at)
                    } else {
                        (min, min_at)
                    };
                    let (max, max_at) = if value > max {
                        (value, at)
                    } else {
                        (max, max_at)
                    };
                    (
                        Tracking::Start {
                            min,
                            min_at,
                            max,
                            max_at,
                        },
                        None,
                    )
                }
            }
            Some(Tracking::Rising { max, at: max_at }) => {
                if value > max {
                    (Tracking::Rising { max: value, at }, None)
                } else if value <= max - threshold {
                    (
                        Tracking::Falling { min: value, at },
                        Some((event_at(max_at), BreathKind::Exhale)),
                    )
                } else {
                    (Tracking::Rising { max, at: max_at }, None)
                }
            }
            Some(Tracking::Falling { min, at: min_at }) => {
                if value < min {
                    (Tracking::Falling { min: value, at }, None)
                } else if value >= min + threshold {
                    (
                        Tracking::Rising { max: value, at },
                        Some((event_at(min_at), BreathKind::Inhale)),
                    )
                } else {
                    (Tracking::Falling { min, at: min_at }, None)
                }
            }
        };
        self.tracking = Some(next);
        event.map(|(at, kind)| BreathOutput::Event { at, kind })
    }

    fn breath_at(&self, at: f64) -> Option<f64> {
        let (first, last) = (self.history.front()?, self.history.back()?);
        if at < first.0 || at > last.0 {
            return None;
        }
        self.history
            .iter()
            .min_by(|a, b| (a.0 - at).abs().total_cmp(&(b.0 - at).abs()))
            .map(|&(_, v)| v)
    }

    fn flip(&mut self) {
        self.sign = -self.sign;
        for (_, v) in self.history.iter_mut() {
            *v = -*v;
        }
        for (_, breath, _) in self.pairs.iter_mut() {
            *breath = -*breath;
        }
        for v in self.smooth.iter_mut() {
            *v = -*v;
        }
        self.smooth_sum = -self.smooth_sum;
        self.tracking = self.tracking.map(|t| match t {
            Tracking::Start {
                min,
                min_at,
                max,
                max_at,
            } => Tracking::Start {
                min: -max,
                min_at: max_at,
                max: -min,
                max_at: min_at,
            },
            Tracking::Rising { max, at } => Tracking::Falling { min: -max, at },
            Tracking::Falling { min, at } => Tracking::Rising { max: -min, at },
        });
    }
}

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

fn correlation(pairs: &VecDeque<(f64, f64, f64)>) -> f64 {
    let n = pairs.len() as f64;
    let mx = pairs.iter().map(|p| p.1).sum::<f64>() / n;
    let my = pairs.iter().map(|p| p.2).sum::<f64>() / n;
    let (mut cov, mut vx, mut vy) = (0.0, 0.0, 0.0);
    for &(_, x, y) in pairs {
        cov += (x - mx) * (y - my);
        vx += (x - mx).powi(2);
        vy += (y - my).powi(2);
    }
    if vx <= 0.0 || vy <= 0.0 {
        return 0.0;
    }
    cov / (vx.sqrt() * vy.sqrt())
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core --test analysis_breath`
Expected: PASS, 9 tests. `an_upside_down_strap_is_set_right_by_the_heart` and `without_a_heart_swing_an_upside_down_strap_stays_upside_down` together show that the heart is what sets the orientation.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core
git commit -m "Find breathing in the chest accelerometer

The breath axis follows posture, a live signal half a second behind
real time is ready for scenes, and inhales and exhales are confirmed
by hysteresis. The heart decides which way is in, so an upside-down
strap still reads correctly.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Coupling stage

**Files:**
- Create: `crates/pulse-core/src/analysis/coupling.rs`
- Modify: `crates/pulse-core/src/analysis/mod.rs`
- Test: `crates/pulse-core/tests/analysis_coupling.rs`

**Interfaces:**
- Consumes: `Beat` (Task 1), `BreathKind` (Task 4).
- Produces (`pulse_core::analysis::coupling`):
  - `CouplingOutput { Swing { start, end, bpm }, InStep { start, end } }`
  - `Context<'a> { movements: &[(f64, f64)], gaps: &[(f64, f64)], low_signal: &[(f64, f64)] }` (Default)
  - `CouplingStage::new()`, `push_event(at, kind)`, `push_beat(&Beat)`, `break_breath()`, `advance(watermark, Context) -> Vec<CouplingOutput>`, `finish(Context) -> Vec<CouplingOutput>`
  - Accessors `rates()`, `swings()`, `in_steps()`.

Rules (spec section 5):
- **Cycles.** A cycle runs inhale to inhale and is processed once the watermark passes its end. It is rejected if it is shorter than 1.5 s or longer than 20 s, or overlaps a movement or gap. A rejected cycle breaks any in-step run.
- **Breath rate.** An accepted cycle adds `60 / period` to the breath rates.
- **Swing.** A cycle overlapping low signal has no swing. Otherwise its swing is `max − min` of `60000 / rr` over at least 3 beats inside it.
- **In step.** At least 4 adjacent swing-bearing cycles, each swing ≥ 3 bpm and each period within 15% of the one before.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/analysis_coupling.rs`
```rust
use std::f64::consts::TAU;

use pulse_core::analysis::beats::Beat;
use pulse_core::analysis::breath::BreathKind;
use pulse_core::analysis::coupling::{Context, CouplingOutput, CouplingStage};

fn beats(seconds: f64, swing_bpm: f64, period: f64) -> Vec<Beat> {
    let mut out = Vec::new();
    let mut at = 0.0;
    while at < seconds {
        let bpm = 60.0 + swing_bpm * (TAU * at / period).sin();
        let rr_ms = 60_000.0 / bpm;
        at += rr_ms / 1000.0;
        out.push(Beat {
            at,
            rr_ms,
            corrected: false,
            run: 0,
        });
    }
    out
}

fn run(
    inhales: &[f64],
    swing_bpm: f64,
    period: f64,
    context: Context<'_>,
) -> (CouplingStage, Vec<CouplingOutput>) {
    let mut stage = CouplingStage::new();
    for beat in beats(
        inhales.last().copied().unwrap_or(0.0) + 5.0,
        swing_bpm,
        period,
    ) {
        stage.push_beat(&beat);
    }
    for &at in inhales {
        stage.push_event(at, BreathKind::Inhale);
        stage.push_event(at + period / 2.0, BreathKind::Exhale);
    }
    let out = stage.finish(context);
    (stage, out)
}

fn swings(out: &[CouplingOutput]) -> Vec<f64> {
    out.iter()
        .filter_map(|o| match o {
            CouplingOutput::Swing { bpm, .. } => Some(*bpm),
            CouplingOutput::InStep { .. } => None,
        })
        .collect()
}

fn in_steps(out: &[CouplingOutput]) -> Vec<(f64, f64)> {
    out.iter()
        .filter_map(|o| match o {
            CouplingOutput::InStep { start, end } => Some((*start, *end)),
            CouplingOutput::Swing { .. } => None,
        })
        .collect()
}

fn every(period: f64, count: usize, offset: f64) -> Vec<f64> {
    (0..count).map(|i| offset + period * i as f64).collect()
}

#[test]
fn each_cycle_gets_the_swing_of_its_heart_rate() {
    let (stage, out) = run(&every(10.0, 7, 7.5), 5.0, 10.0, Context::default());
    let swings = swings(&out);
    assert_eq!(swings.len(), 6);
    assert!(
        swings.iter().all(|s| (8.0..=10.5).contains(s)),
        "{swings:?}"
    );
    assert_eq!(stage.rates(), &[6.0; 6]);
}

#[test]
fn steady_breaths_with_a_clear_swing_are_in_step() {
    let (_, out) = run(&every(10.0, 7, 7.5), 5.0, 10.0, Context::default());
    assert_eq!(in_steps(&out), vec![(7.5, 67.5)]);
}

#[test]
fn a_flat_heart_is_never_in_step() {
    let (_, out) = run(&every(10.0, 7, 7.5), 0.0, 10.0, Context::default());
    assert!(in_steps(&out).is_empty());
}

#[test]
fn three_steady_breaths_are_not_enough() {
    let (_, out) = run(&every(10.0, 4, 7.5), 5.0, 10.0, Context::default());
    assert!(in_steps(&out).is_empty());
}

#[test]
fn an_uneven_breath_breaks_the_run() {
    let inhales = [7.5, 17.5, 27.5, 37.5, 47.5, 62.5, 72.5, 82.5, 92.5, 102.5];
    let (_, out) = run(&inhales, 5.0, 10.0, Context::default());
    assert_eq!(in_steps(&out), vec![(7.5, 47.5), (62.5, 102.5)]);
}

#[test]
fn cycles_across_movement_or_gaps_are_left_out() {
    let movements = [(30.0, 31.0)];
    let gaps = [(50.0, 52.0)];
    let context = Context {
        movements: &movements,
        gaps: &gaps,
        low_signal: &[],
    };
    let (stage, _) = run(&every(10.0, 7, 7.5), 5.0, 10.0, context);
    assert_eq!(stage.rates().len(), 4);
}

#[test]
fn low_signal_keeps_the_breath_but_not_the_swing() {
    let low = [(30.0, 31.0)];
    let context = Context {
        movements: &[],
        gaps: &[],
        low_signal: &low,
    };
    let (stage, out) = run(&every(10.0, 7, 7.5), 5.0, 10.0, context);
    assert_eq!(stage.rates().len(), 6);
    assert_eq!(swings(&out).len(), 5);
}

#[test]
fn impossible_cycles_are_rejected() {
    let (stage, _) = run(&[5.0, 5.5, 40.0, 50.0], 5.0, 10.0, Context::default());
    assert_eq!(stage.rates(), &[6.0]);
}

#[test]
fn cycles_wait_for_the_watermark() {
    let mut stage = CouplingStage::new();
    for beat in beats(40.0, 5.0, 10.0) {
        stage.push_beat(&beat);
    }
    stage.push_event(7.5, BreathKind::Inhale);
    stage.push_event(17.5, BreathKind::Inhale);
    assert!(stage.advance(17.0, Context::default()).is_empty());
    assert_eq!(swings(&stage.advance(18.0, Context::default())).len(), 1);
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test analysis_coupling`
Expected: FAIL to compile with "unresolved import `pulse_core::analysis::coupling`".

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/analysis/mod.rs`
```rust
pub mod beats;
pub mod breath;
pub mod coupling;
pub mod hrv;
pub mod movement;
```

**File:** `crates/pulse-core/src/analysis/coupling.rs`
```rust
//! Heart and breath together: breath cycles, the heart-rate swing within
//! each one, and runs of steady breaths where the heart followed the breath.

use std::collections::VecDeque;

use super::beats::Beat;
use super::breath::BreathKind;

pub const MIN_CYCLE_SECS: f64 = 1.5;
pub const MAX_CYCLE_SECS: f64 = 20.0;
pub const MIN_SWING_BEATS: usize = 3;
pub const IN_STEP_MIN_CYCLES: usize = 4;
pub const IN_STEP_PERIOD_TOLERANCE: f64 = 0.15;
pub const IN_STEP_MIN_SWING_BPM: f64 = 3.0;
const BEAT_MEMORY_SECS: f64 = 30.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum CouplingOutput {
    Swing { start: f64, end: f64, bpm: f64 },
    InStep { start: f64, end: f64 },
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Context<'a> {
    pub movements: &'a [(f64, f64)],
    pub gaps: &'a [(f64, f64)],
    pub low_signal: &'a [(f64, f64)],
}

#[derive(Debug, Clone, Copy)]
struct Cycle {
    start: f64,
    end: f64,
}

#[derive(Debug, Default)]
pub struct CouplingStage {
    last_inhale: Option<f64>,
    cycles: VecDeque<Cycle>,
    beats: VecDeque<Beat>,
    rates: Vec<f64>,
    swings: Vec<f64>,
    run: Vec<Cycle>,
    in_steps: Vec<(f64, f64)>,
}

impl CouplingStage {
    pub fn new() -> CouplingStage {
        CouplingStage::default()
    }

    pub fn push_event(&mut self, at: f64, kind: BreathKind) {
        if kind != BreathKind::Inhale {
            return;
        }
        if let Some(start) = self.last_inhale {
            self.cycles.push_back(Cycle { start, end: at });
        }
        self.last_inhale = Some(at);
    }

    pub fn push_beat(&mut self, beat: &Beat) {
        self.beats.push_back(*beat);
    }

    pub fn break_breath(&mut self) {
        self.last_inhale = None;
    }

    pub fn advance(&mut self, watermark: f64, context: Context<'_>) -> Vec<CouplingOutput> {
        let mut out = Vec::new();
        while let Some(&cycle) = self.cycles.front() {
            if cycle.end > watermark {
                break;
            }
            self.cycles.pop_front();
            self.process(cycle, context, &mut out);
        }
        let keep_from = self
            .cycles
            .front()
            .map_or(watermark - BEAT_MEMORY_SECS, |c| c.start);
        while self.beats.front().is_some_and(|b| b.at < keep_from) {
            self.beats.pop_front();
        }
        out
    }

    pub fn finish(&mut self, context: Context<'_>) -> Vec<CouplingOutput> {
        let mut out = self.advance(f64::INFINITY, context);
        self.close_run(&mut out);
        out
    }

    pub fn rates(&self) -> &[f64] {
        &self.rates
    }

    pub fn swings(&self) -> &[f64] {
        &self.swings
    }

    pub fn in_steps(&self) -> &[(f64, f64)] {
        &self.in_steps
    }

    fn process(&mut self, cycle: Cycle, context: Context<'_>, out: &mut Vec<CouplingOutput>) {
        let period = cycle.end - cycle.start;
        let overlaps =
            |spans: &[(f64, f64)]| spans.iter().any(|&(s, e)| s < cycle.end && e > cycle.start);
        if !(MIN_CYCLE_SECS..=MAX_CYCLE_SECS).contains(&period)
            || overlaps(context.movements)
            || overlaps(context.gaps)
        {
            self.close_run(out);
            return;
        }
        self.rates.push(60.0 / period);
        if overlaps(context.low_signal) {
            self.close_run(out);
            return;
        }
        let rates: Vec<f64> = self
            .beats
            .iter()
            .filter(|b| b.at >= cycle.start && b.at < cycle.end)
            .map(|b| 60_000.0 / b.rr_ms)
            .collect();
        if rates.len() < MIN_SWING_BEATS {
            self.close_run(out);
            return;
        }
        let high = rates.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let low = rates.iter().copied().fold(f64::INFINITY, f64::min);
        let bpm = high - low;
        self.swings.push(bpm);
        out.push(CouplingOutput::Swing {
            start: cycle.start,
            end: cycle.end,
            bpm,
        });
        if bpm < IN_STEP_MIN_SWING_BPM {
            self.close_run(out);
            return;
        }
        let continues = self.run.last().is_some_and(|last| {
            let last_period = last.end - last.start;
            last.end == cycle.start
                && (period - last_period).abs() <= IN_STEP_PERIOD_TOLERANCE * last_period
        });
        if !continues {
            self.close_run(out);
        }
        self.run.push(cycle);
    }

    fn close_run(&mut self, out: &mut Vec<CouplingOutput>) {
        if self.run.len() >= IN_STEP_MIN_CYCLES {
            let start = self.run[0].start;
            let end = self.run[self.run.len() - 1].end;
            self.in_steps.push((start, end));
            out.push(CouplingOutput::InStep { start, end });
        }
        self.run.clear();
    }
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core --test analysis_coupling`
Expected: PASS, 9 tests.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core
git commit -m "Measure the heart's swing within each breath

Breath cycles become breath rates, the heart-rate swing inside each
cycle is measured once its beats and low-signal status are final, and
runs of steady breaths the heart followed are marked in step.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Settling and the summary types

**Files:**
- Create: `crates/pulse-core/src/analysis/summary.rs`
- Modify: `crates/pulse-core/src/analysis/mod.rs`
- Test: `crates/pulse-core/tests/analysis_summary.rs`

**Interfaces:**
- Consumes: `pulse_core::session::Session`.
- Produces (`pulse_core::analysis::summary`):
  - `Measure { Measured(f64), TooShort, NoBreathData, NoSettlingPoint }` with `value() -> Option<f64>`
  - `Measures { mean_heart_rate, plateau_heart_rate, rmssd_ms, sdnn_ms, breath_rate, swing_bpm, settling_secs: Measure, movement_count: usize, corrected_percent: f64, low_signal_secs: f64, in_step_count: usize, in_step_secs: f64 }`
  - `Summary { analysis_version, started_at, practice, duration_secs, #[serde(flatten)] measures }` with `Summary::new(&Session, Measures, duration_secs)`
  - `median(&[f64]) -> Option<f64>`, `settling_time(points: &[(f64, f64)], duration) -> Measure`
  - Consts `ANALYSIS_VERSION = 1`, `SETTLING_MIN_SIT_SECS = 300`, `SETTLING_AVERAGE_SECS = 60`, `SETTLING_HOLD_SECS = 120`, `SETTLING_BAND_BPM = 3`.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/analysis_summary.rs`
```rust
use pulse_core::analysis::summary::{Measure, median, settling_time};

fn points(duration: usize, bpm: impl Fn(f64) -> f64) -> Vec<(f64, f64)> {
    (1..=duration).map(|t| (t as f64, bpm(t as f64))).collect()
}

#[test]
fn medians_handle_odd_even_and_empty() {
    assert_eq!(median(&[3.0, 1.0, 2.0]), Some(2.0));
    assert_eq!(median(&[4.0, 1.0, 3.0, 2.0]), Some(2.5));
    assert_eq!(median(&[]), None);
}

#[test]
fn a_heart_that_eases_down_settles_when_its_average_reaches_the_band() {
    let pts = points(1200, |t| if t < 300.0 { 80.0 } else { 60.0 });
    assert_eq!(settling_time(&pts, 1200.0), Measure::Measured(350.0));
}

#[test]
fn a_heart_that_keeps_wandering_never_settles() {
    let pts = points(1200, |t| {
        60.0 + 10.0 * (std::f64::consts::TAU * t / 300.0).sin()
    });
    assert_eq!(settling_time(&pts, 1200.0), Measure::NoSettlingPoint);
}

#[test]
fn a_sit_under_five_minutes_is_too_short() {
    let pts = points(240, |_| 60.0);
    assert_eq!(settling_time(&pts, 240.0), Measure::TooShort);
}

#[test]
fn the_two_minute_hold_must_fit_inside_the_sit() {
    let pts = points(600, |t| if t < 450.0 { 80.0 } else { 60.0 });
    assert_eq!(settling_time(&pts, 600.0), Measure::NoSettlingPoint);
}

#[test]
fn measures_serialize_as_explicit_words() {
    assert_eq!(
        serde_json::to_value(Measure::Measured(48.5)).unwrap(),
        serde_json::json!({"measured": 48.5})
    );
    assert_eq!(
        serde_json::to_value(Measure::TooShort).unwrap(),
        serde_json::json!("tooShort")
    );
    assert_eq!(
        serde_json::to_value(Measure::NoBreathData).unwrap(),
        serde_json::json!("noBreathData")
    );
    assert_eq!(
        serde_json::to_value(Measure::NoSettlingPoint).unwrap(),
        serde_json::json!("noSettlingPoint")
    );
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test analysis_summary`
Expected: FAIL to compile with "unresolved import `pulse_core::analysis::summary`".

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/analysis/mod.rs`
```rust
pub mod beats;
pub mod breath;
pub mod coupling;
pub mod hrv;
pub mod movement;
pub mod summary;
```

**File:** `crates/pulse-core/src/analysis/summary.rs`
```rust
//! Whole-sit results: settling time, the per-sit measures, and the Summary
//! that `index.json` and the dashboard read.

use serde::{Deserialize, Serialize};

use crate::session::Session;

pub const ANALYSIS_VERSION: u32 = 1;
pub const SETTLING_MIN_SIT_SECS: f64 = 300.0;
pub const SETTLING_AVERAGE_SECS: f64 = 60.0;
pub const SETTLING_HOLD_SECS: f64 = 120.0;
pub const SETTLING_BAND_BPM: f64 = 3.0;
const MIN_AVERAGE_POINTS: usize = 30;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Measure {
    Measured(f64),
    TooShort,
    NoBreathData,
    NoSettlingPoint,
}

impl Measure {
    pub fn value(self) -> Option<f64> {
        match self {
            Measure::Measured(v) => Some(v),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Measures {
    pub mean_heart_rate: Measure,
    pub plateau_heart_rate: Measure,
    pub rmssd_ms: Measure,
    pub sdnn_ms: Measure,
    pub breath_rate: Measure,
    pub swing_bpm: Measure,
    pub settling_secs: Measure,
    pub movement_count: usize,
    pub corrected_percent: f64,
    pub low_signal_secs: f64,
    pub in_step_count: usize,
    pub in_step_secs: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub analysis_version: u32,
    pub started_at: String,
    pub practice: String,
    pub duration_secs: f64,
    #[serde(flatten)]
    pub measures: Measures,
}

impl Summary {
    pub fn new(session: &Session, measures: Measures, duration_secs: f64) -> Summary {
        Summary {
            analysis_version: ANALYSIS_VERSION,
            started_at: session.started_at.clone(),
            practice: session.practice.clone(),
            duration_secs,
            measures,
        }
    }
}

pub fn median(values: &[f64]) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    let mid = sorted.len() / 2;
    Some(if sorted.len().is_multiple_of(2) {
        (sorted[mid - 1] + sorted[mid]) / 2.0
    } else {
        sorted[mid]
    })
}

pub fn settling_time(points: &[(f64, f64)], duration: f64) -> Measure {
    if duration < SETTLING_MIN_SIT_SECS {
        return Measure::TooShort;
    }
    let second_half: Vec<f64> = points
        .iter()
        .filter(|(at, _)| *at >= duration / 2.0)
        .map(|&(_, bpm)| bpm)
        .collect();
    let (Some(plateau), Some(&(first, _))) = (median(&second_half), points.first()) else {
        return Measure::TooShort;
    };
    let mut averages: Vec<(f64, f64)> = Vec::new();
    let (mut lo, mut sum) = (0, 0.0);
    for (hi, &(at, bpm)) in points.iter().enumerate() {
        sum += bpm;
        while points[lo].0 <= at - SETTLING_AVERAGE_SECS {
            sum -= points[lo].1;
            lo += 1;
        }
        let count = hi - lo + 1;
        if at - first >= SETTLING_AVERAGE_SECS && count >= MIN_AVERAGE_POINTS {
            averages.push((at, sum / count as f64));
        }
    }
    let n = averages.len();
    let mut next_outside = vec![n; n + 1];
    for i in (0..n).rev() {
        let within = (averages[i].1 - plateau).abs() <= SETTLING_BAND_BPM;
        next_outside[i] = if within { next_outside[i + 1] } else { i };
    }
    let mut end = 0;
    for (i, &(at, _)) in averages.iter().enumerate() {
        if at + SETTLING_HOLD_SECS > duration {
            break;
        }
        while end < n && averages[end].0 <= at + SETTLING_HOLD_SECS {
            end += 1;
        }
        if next_outside[i] >= end {
            return Measure::Measured(at);
        }
    }
    Measure::NoSettlingPoint
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core --test analysis_summary`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core
git commit -m "Add settling time and the per-sit summary types

Settling is the first moment the minute-long average comes within
3 bpm of the second-half plateau and holds for two minutes inside the
sit. Missing measures are their own values, never zeros.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: The Analyzer pipeline and ground truth

**Files:**
- Modify: `crates/pulse-core/src/analysis/mod.rs`, `crates/pulse-core/src/sim.rs`
- Test: `crates/pulse-core/tests/analysis_truth.rs`

**Interfaces:**
- Consumes: every stage above; `pulse_core::sim::{Simulator, SimPacket, body}`.
- Produces:
  - `pulse_core::analysis::{Output, Analysis { outputs, measures, skipped }, Analyzer, analyze, summarize, session_duration, BreathKind}`
  - `Analyzer::new()`, `push_heart_rate(&HeartRateSample)`, `push_acc(&AccFrame)`, `push_event(&Event)` (each `-> Vec<Output>`), `finish(self, duration) -> Analysis`
  - `analyze(&Session) -> Analysis`, `summarize(&Session) -> Summary`, `session_duration(&Session) -> f64`
  - `pulse_core::sim::DEVICE_NAME = "Simulated H10"`
  - `pulse_core::sim::simulated_session(seed, duration_secs, started_at, ended_at, practice) -> Session`

How the Analyzer wires the stages:
- **Accelerometer timing.** Sample times come from the device clock in integer nanoseconds, offset once by the first sample's arrival, so splitting frames can't change them by a rounding error.
- **Accelerometer gaps.** A sample at or before the previous one is skipped and counted. A jump over 1 s closes movement, resets the breath stage, breaks the current breath cycle, and records a gap.
- **Heartbeat gaps.** Beat runs open a gap at their end and close it at the next run's first beat.
- **Watermark.** The coupling watermark is the earlier of the HRV and movement final times.
- **Replaying a file.** `analyze` sorts events, heartbeat samples, and accelerometer frames by time, and in that order on ties. The duration is the closing-bell or ended-early time, else the latest time in the session.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/analysis_truth.rs`
```rust
//! The analysis checked against the simulator's ground truth.

use std::f64::consts::TAU;
use std::sync::OnceLock;

use pulse_core::analysis::summary::{Measure, Measures, Summary, median, settling_time};
use pulse_core::analysis::{Analysis, BreathKind, Output, analyze};
use pulse_core::session::{AccFrame, Session};
use pulse_core::sim::body::{
    MOVEMENT_AT, MOVEMENT_SECS, breath_phase, breath_rate, heart_rate, rsa_amplitude,
};
use pulse_core::sim::simulated_session;

const DURATION: f64 = 1200.0;

fn twenty_minutes() -> &'static (Session, Analysis) {
    static SIT: OnceLock<(Session, Analysis)> = OnceLock::new();
    SIT.get_or_init(|| {
        let session = simulated_session(
            42,
            DURATION,
            "2026-12-16T07:30:00-08:00",
            "2026-12-16T07:50:00-08:00",
            "breath",
        );
        let analysis = analyze(&session);
        (session, analysis)
    })
}

fn measures() -> &'static Measures {
    &twenty_minutes().1.measures
}

fn outputs() -> &'static [Output] {
    &twenty_minutes().1.outputs
}

fn true_inhales(until: f64) -> Vec<f64> {
    let target = 1.5 * std::f64::consts::PI;
    let mut found = Vec::new();
    let mut previous = (breath_phase(0.0) - target).rem_euclid(TAU);
    let mut at = 0.0;
    while at < until {
        at += 0.001;
        let current = (breath_phase(at) - target).rem_euclid(TAU);
        if current < previous {
            found.push(at);
        }
        previous = current;
    }
    found
}

fn detected_inhales() -> Vec<f64> {
    outputs()
        .iter()
        .filter_map(|o| match o {
            Output::BreathEvent {
                at,
                kind: BreathKind::Inhale,
            } => Some(*at),
            _ => None,
        })
        .collect()
}

fn nearest(values: &[f64], at: f64) -> f64 {
    values
        .iter()
        .map(|v| (v - at).abs())
        .fold(f64::INFINITY, f64::min)
}

#[test]
fn settling_time_matches_the_simulated_body() {
    let truth: Vec<(f64, f64)> = (1..=DURATION as usize)
        .map(|t| (t as f64, heart_rate(t as f64)))
        .collect();
    let expected = settling_time(&truth, DURATION).value().unwrap();
    let measured = measures().settling_secs.value().unwrap();
    assert!(
        (measured - expected).abs() <= 30.0,
        "settled at {measured}, the body settles at {expected}"
    );
}

#[test]
fn breath_rate_matches_the_simulated_body() {
    let inhales = true_inhales(DURATION);
    let truth = median(
        &inhales
            .windows(2)
            .map(|w| breath_rate((w[0] + w[1]) / 2.0))
            .collect::<Vec<_>>(),
    )
    .unwrap();
    let measured = measures().breath_rate.value().unwrap();
    assert!(
        (measured - truth).abs() <= 0.5,
        "{measured} breaths/min, truth {truth}"
    );
}

#[test]
fn inhales_land_on_the_true_low_points() {
    let truth: Vec<f64> = true_inhales(DURATION)
        .into_iter()
        .filter(|&t| t > 60.0)
        .collect();
    let detected: Vec<f64> = detected_inhales()
        .into_iter()
        .filter(|&t| t > 60.0)
        .collect();
    for &at in &detected {
        assert!(
            nearest(&truth, at) <= 1.0,
            "inhale at {at} matches no true inhale"
        );
    }
    let found = truth
        .iter()
        .filter(|&&t| nearest(&detected, t) <= 1.0)
        .count();
    assert!(
        found as f64 >= 0.9 * truth.len() as f64,
        "found {found} of {} true inhales",
        truth.len()
    );
}

#[test]
fn swing_matches_the_simulated_body() {
    let inhales = true_inhales(DURATION);
    let truth = median(
        &inhales
            .windows(2)
            .map(|w| 2.0 * rsa_amplitude((w[0] + w[1]) / 2.0))
            .collect::<Vec<_>>(),
    )
    .unwrap();
    let measured = measures().swing_bpm.value().unwrap();
    assert!(
        (measured - truth).abs() <= 0.3 * truth,
        "swing {measured}, truth {truth}"
    );
}

#[test]
fn the_settled_half_is_mostly_in_step() {
    let in_step_second_half: f64 = outputs()
        .iter()
        .filter_map(|o| match o {
            Output::InStep { start, end } => Some((start.max(DURATION / 2.0), end.min(DURATION))),
            _ => None,
        })
        .map(|(s, e)| (e - s).max(0.0))
        .sum();
    assert!(
        in_step_second_half >= 0.5 * DURATION / 2.0,
        "{in_step_second_half} s in step"
    );
}

#[test]
fn the_fidget_is_the_only_movement() {
    let spans: Vec<(f64, f64)> = outputs()
        .iter()
        .filter_map(|o| match o {
            Output::Movement { start, end } => Some((*start, *end)),
            _ => None,
        })
        .collect();
    assert_eq!(spans.len(), 1, "{spans:?}");
    let (start, end) = spans[0];
    assert!(start <= MOVEMENT_AT + 0.2 && end >= MOVEMENT_AT);
    assert!((end - (MOVEMENT_AT + MOVEMENT_SECS)).abs() <= 2.0);
}

#[test]
fn a_clean_simulated_sit_has_no_low_signal_and_plausible_hrv() {
    let m = measures();
    assert_eq!(m.low_signal_secs, 0.0);
    assert!(
        m.corrected_percent < 1.0,
        "{}% corrected",
        m.corrected_percent
    );
    assert!(matches!(m.rmssd_ms, Measure::Measured(v) if v > 5.0 && v < 200.0));
    assert!(matches!(m.sdnn_ms, Measure::Measured(v) if v > 5.0 && v < 300.0));
    assert!(matches!(m.mean_heart_rate, Measure::Measured(v) if (60.0..70.0).contains(&v)));
    assert!(matches!(m.plateau_heart_rate, Measure::Measured(v) if (59.0..63.0).contains(&v)));
    assert_eq!(twenty_minutes().1.skipped, 0);
}

#[test]
fn a_heartbeat_only_sit_has_no_breath_data() {
    let mut session = twenty_minutes().0.clone();
    session.streams.accelerometer = None;
    let m = analyze(&session).measures;
    assert_eq!(m.breath_rate, Measure::NoBreathData);
    assert_eq!(m.swing_bpm, Measure::NoBreathData);
    assert_eq!(m.movement_count, 0);
    assert!(matches!(m.settling_secs, Measure::Measured(_)));
}

#[test]
fn a_two_minute_sit_is_too_short_to_settle() {
    let session = simulated_session(
        7,
        120.0,
        "2026-12-16T07:30:00-08:00",
        "2026-12-16T07:32:00-08:00",
        "breath",
    );
    let m = analyze(&session).measures;
    assert_eq!(m.settling_secs, Measure::TooShort);
    assert!(matches!(m.rmssd_ms, Measure::Measured(_)));
}

fn split_into_single_samples(frames: &[AccFrame]) -> Vec<AccFrame> {
    frames
        .iter()
        .flat_map(|frame| {
            let (samples, _) = frame.xyz.as_chunks::<3>();
            let count = samples.len();
            samples.iter().enumerate().map(move |(i, xyz)| {
                let back = (count - 1 - i) as u64;
                AccFrame {
                    device_time: frame.device_time - back * 20_000_000,
                    at: frame.at - back as f64 / 50.0,
                    xyz: xyz.to_vec(),
                }
            })
        })
        .collect()
}

fn rank(output: &Output) -> (u8, f64) {
    match output {
        Output::Beat { at, .. } => (0, *at),
        Output::HeartRate { at, .. } => (1, *at),
        Output::Rmssd { at, .. } => (2, *at),
        Output::LowSignal { start, .. } => (3, *start),
        Output::Breath { at, .. } => (4, *at),
        Output::BreathEvent { at, .. } => (5, *at),
        Output::Movement { start, .. } => (6, *start),
        Output::Swing { start, .. } => (7, *start),
        Output::InStep { start, .. } => (8, *start),
    }
}

fn by_kind_and_time(outputs: &[Output]) -> Vec<Output> {
    let mut sorted = outputs.to_vec();
    sorted.sort_by(|a, b| {
        let (ra, ta) = rank(a);
        let (rb, tb) = rank(b);
        ra.cmp(&rb).then(ta.total_cmp(&tb))
    });
    sorted
}

#[test]
fn splitting_accelerometer_frames_changes_nothing() {
    let (session, whole) = twenty_minutes();
    let mut split = session.clone();
    if let Some(acc) = split.streams.accelerometer.as_mut() {
        acc.frames = split_into_single_samples(&acc.frames);
    }
    let pieces = analyze(&split);
    assert_eq!(pieces.measures, whole.measures);
    assert_eq!(
        by_kind_and_time(&pieces.outputs),
        by_kind_and_time(&whole.outputs)
    );
}

#[test]
fn analyzing_twice_gives_the_same_answer() {
    let (session, first) = twenty_minutes();
    assert_eq!(&analyze(session), first);
}

#[test]
fn the_summary_carries_the_version_and_the_sit() {
    let (session, analysis) = twenty_minutes();
    let summary = Summary::new(session, analysis.measures.clone(), DURATION);
    let json = serde_json::to_value(&summary).unwrap();
    assert_eq!(json["analysisVersion"], 1);
    assert_eq!(json["practice"], "breath");
    assert_eq!(json["durationSecs"], 1200.0);
    assert!(json["settlingSecs"]["measured"].is_number());
    let back: Summary = serde_json::from_value(json).unwrap();
    assert_eq!(back, summary);
}

#[test]
fn a_disconnect_gap_is_never_bridged() {
    use pulse_core::session::{Event, EventKind};
    let (gap_start, gap_end) = (500.0, 560.0);
    let mut session = twenty_minutes().0.clone();
    let outside = |at: f64| at < gap_start || at > gap_end;
    session.streams.heart_rate.retain(|s| outside(s.at));
    if let Some(acc) = session.streams.accelerometer.as_mut() {
        acc.frames.retain(|f| outside(f.at));
    }
    session.events.push(Event {
        at: gap_start,
        kind: EventKind::Disconnected,
    });
    session.events.push(Event {
        at: gap_end,
        kind: EventKind::Reconnected,
    });
    let analysis = analyze(&session);
    for output in &analysis.outputs {
        match *output {
            Output::Swing { start, end, .. } | Output::InStep { start, end } => {
                assert!(
                    end <= gap_start || start >= gap_end,
                    "{output:?} bridges the gap"
                );
            }
            Output::Rmssd { at, ms: Some(_) } => {
                assert!(
                    at <= gap_start || at - 60.0 >= gap_end - 2.0,
                    "RMSSD at {at} spans the gap"
                );
            }
            _ => {}
        }
    }
    assert!(matches!(
        analysis.measures.settling_secs,
        Measure::Measured(_)
    ));
    assert!(matches!(
        analysis.measures.breath_rate,
        Measure::Measured(_)
    ));
}

#[test]
fn duplicate_frames_are_skipped_not_fatal() {
    let (session, original) = twenty_minutes();
    let mut doubled = session.clone();
    if let Some(acc) = doubled.streams.accelerometer.as_mut() {
        let copy = acc.frames[100].clone();
        acc.frames.insert(101, copy);
    }
    let analysis = analyze(&doubled);
    assert_eq!(analysis.skipped, 36);
    assert_eq!(analysis.measures, original.measures);
}

#[test]
fn a_sit_that_ends_before_any_data_reports_nothing_measured() {
    use pulse_core::session::{Event, EventKind};
    let mut session = twenty_minutes().0.clone();
    session.streams.heart_rate.clear();
    if let Some(acc) = session.streams.accelerometer.as_mut() {
        acc.frames.clear();
    }
    session.events = vec![
        Event {
            at: 0.0,
            kind: EventKind::Bell,
        },
        Event {
            at: 0.5,
            kind: EventKind::EndedEarly,
        },
    ];
    let m = analyze(&session).measures;
    assert_eq!(m.mean_heart_rate, Measure::TooShort);
    assert_eq!(m.rmssd_ms, Measure::TooShort);
    assert_eq!(m.settling_secs, Measure::TooShort);
    assert_eq!(m.breath_rate, Measure::NoBreathData);
    assert_eq!(m.corrected_percent, 0.0);
    assert_eq!(m.movement_count, 0);
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test analysis_truth`
Expected: FAIL to compile with unresolved imports for `pulse_core::analysis::{Analysis, BreathKind, Output, analyze}` and `pulse_core::sim::simulated_session`.

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/analysis/mod.rs`
```rust
//! The analysis pipeline. Samples go in as they arrive and results come out
//! as soon as they are final; `finish` adds the whole-sit measures. The same
//! code serves live scenes and the after-sit report, so they always agree.

pub mod beats;
pub mod breath;
pub mod coupling;
pub mod hrv;
pub mod movement;
pub mod summary;

use std::cmp::Ordering;

use crate::pmd::ACC_RATE_HZ;
use crate::session::{AccFrame, Event, EventKind, HeartRateSample, Session};
use beats::{BeatEvent, BeatStage};
use breath::{BreathOutput, BreathStage};
use coupling::{Context, CouplingOutput, CouplingStage};
use hrv::{HrvEvent, HrvStage};
use movement::MovementStage;
use summary::{Measure, Measures, Summary, median, settling_time};

pub use breath::BreathKind;

pub const ACC_GAP_SECS: f64 = 1.0;
pub const MIN_BEAT_SECS: f64 = 60.0;
pub const MIN_BREATH_CYCLES: usize = 3;
pub const MIN_SWINGS: usize = 3;

#[derive(Debug, Clone, PartialEq)]
pub enum Output {
    Beat {
        at: f64,
        rr_ms: f64,
        corrected: bool,
    },
    HeartRate {
        at: f64,
        bpm: f64,
    },
    Rmssd {
        at: f64,
        ms: Option<f64>,
    },
    LowSignal {
        start: f64,
        end: f64,
    },
    Breath {
        at: f64,
        value: f64,
    },
    BreathEvent {
        at: f64,
        kind: BreathKind,
    },
    Movement {
        start: f64,
        end: f64,
    },
    Swing {
        start: f64,
        end: f64,
        bpm: f64,
    },
    InStep {
        start: f64,
        end: f64,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub struct Analysis {
    pub outputs: Vec<Output>,
    pub measures: Measures,
    pub skipped: usize,
}

pub struct Analyzer {
    beats: BeatStage,
    hrv: HrvStage,
    breath: BreathStage,
    movement: MovementStage,
    coupling: CouplingStage,
    acc_base: Option<(i128, f64)>,
    last_acc_at: Option<f64>,
    saw_acc: bool,
    gaps: Vec<(f64, f64)>,
    gap_open_at: Option<f64>,
    movements: Vec<(f64, f64)>,
    outputs: Vec<Output>,
    skipped: usize,
}

impl Default for Analyzer {
    fn default() -> Analyzer {
        Analyzer::new()
    }
}

impl Analyzer {
    pub fn new() -> Analyzer {
        Analyzer {
            beats: BeatStage::new(),
            hrv: HrvStage::new(),
            breath: BreathStage::new(),
            movement: MovementStage::new(),
            coupling: CouplingStage::new(),
            acc_base: None,
            last_acc_at: None,
            saw_acc: false,
            gaps: Vec::new(),
            gap_open_at: None,
            movements: Vec::new(),
            outputs: Vec::new(),
            skipped: 0,
        }
    }

    pub fn push_heart_rate(&mut self, sample: &HeartRateSample) -> Vec<Output> {
        let mut out = Vec::new();
        let valid =
            sample.at.is_finite() && sample.rr_ms.iter().all(|rr| rr.is_finite() && *rr > 0.0);
        if !valid {
            self.skipped += 1;
            return out;
        }
        let events = self.beats.push(sample);
        self.handle_beats(events, &mut out);
        self.advance_coupling(&mut out);
        self.record(out)
    }

    pub fn push_event(&mut self, event: &Event) -> Vec<Output> {
        let mut out = Vec::new();
        if event.kind == EventKind::Disconnected {
            let events = self.beats.end();
            self.handle_beats(events, &mut out);
            self.advance_coupling(&mut out);
        }
        self.record(out)
    }

    pub fn push_acc(&mut self, frame: &AccFrame) -> Vec<Output> {
        let mut out = Vec::new();
        if !frame.at.is_finite() || frame.xyz.is_empty() || !frame.xyz.len().is_multiple_of(3) {
            self.skipped += 1;
            return out;
        }
        self.saw_acc = true;
        let rate = f64::from(ACC_RATE_HZ);
        let step_ns = 1_000_000_000 / i128::from(ACC_RATE_HZ);
        let (samples, _) = frame.xyz.as_chunks::<3>();
        let count = samples.len();
        let first_ns = i128::from(frame.device_time) - (count as i128 - 1) * step_ns;
        let (base_ns, base_at) = *self
            .acc_base
            .get_or_insert((first_ns, frame.at - (count - 1) as f64 / rate));
        for (i, xyz) in samples.iter().enumerate() {
            let sample_ns = first_ns + i as i128 * step_ns;
            let at = base_at + (sample_ns - base_ns) as f64 / 1e9;
            self.push_acc_sample(at, xyz.map(f64::from), &mut out);
        }
        self.advance_coupling(&mut out);
        self.record(out)
    }

    pub fn finish(mut self, duration: f64) -> Analysis {
        let mut out = Vec::new();
        let events = self.beats.end();
        self.handle_beats(events, &mut out);
        for event in self.hrv.finish(duration) {
            out.push(hrv_output(event));
        }
        for span in self.movement.finish() {
            self.add_movement(span, &mut out);
        }
        let context = Context {
            movements: &self.movements,
            gaps: &self.gaps,
            low_signal: self.hrv.stretches(),
        };
        for output in self.coupling.finish(context) {
            out.push(coupling_output(output));
        }
        self.outputs.extend(out);
        let measures = self.measures(duration);
        Analysis {
            outputs: self.outputs,
            measures,
            skipped: self.skipped,
        }
    }

    fn push_acc_sample(&mut self, at: f64, xyz: [f64; 3], out: &mut Vec<Output>) {
        if let Some(last) = self.last_acc_at {
            if at <= last {
                self.skipped += 1;
                return;
            }
            if at - last > ACC_GAP_SECS {
                for span in self.movement.finish() {
                    self.add_movement(span, out);
                }
                self.breath.reset();
                self.coupling.break_breath();
                self.gaps.push((last, at));
            }
        }
        self.last_acc_at = Some(at);
        for span in self.movement.push(at, xyz) {
            self.add_movement(span, out);
        }
        let moving = self.movement.is_moving();
        for output in self.breath.push_sample(at, xyz, moving) {
            match output {
                BreathOutput::Live { at, value } => out.push(Output::Breath { at, value }),
                BreathOutput::Event { at, kind } => {
                    self.coupling.push_event(at, kind);
                    out.push(Output::BreathEvent { at, kind });
                }
            }
        }
    }

    fn handle_beats(&mut self, events: Vec<BeatEvent>, out: &mut Vec<Output>) {
        for event in events {
            match event {
                BeatEvent::Beat(beat) => {
                    if let Some(start) = self.gap_open_at.take() {
                        self.gaps.push((start, beat.at));
                    }
                    out.push(Output::Beat {
                        at: beat.at,
                        rr_ms: beat.rr_ms,
                        corrected: beat.corrected,
                    });
                    for hrv_event in self.hrv.push_beat(&beat) {
                        out.push(hrv_output(hrv_event));
                    }
                    self.breath.push_beat(&beat);
                    self.coupling.push_beat(&beat);
                }
                BeatEvent::RunEnded { start, end, beats } => {
                    self.gap_open_at = Some(end);
                    for hrv_event in self.hrv.end_run(start, end, beats) {
                        out.push(hrv_output(hrv_event));
                    }
                }
            }
        }
    }

    fn advance_coupling(&mut self, out: &mut Vec<Output>) {
        let watermark = self.hrv.final_until().min(self.movement.final_until());
        let context = Context {
            movements: &self.movements,
            gaps: &self.gaps,
            low_signal: self.hrv.stretches(),
        };
        for output in self.coupling.advance(watermark, context) {
            out.push(coupling_output(output));
        }
    }

    fn add_movement(&mut self, (start, end): (f64, f64), out: &mut Vec<Output>) {
        self.movements.push((start, end));
        out.push(Output::Movement { start, end });
    }

    fn record(&mut self, out: Vec<Output>) -> Vec<Output> {
        self.outputs.extend(out.iter().cloned());
        out
    }

    fn measures(&self, duration: f64) -> Measures {
        let beats = self.hrv.beats();
        let points = self.hrv.points();
        let beat_secs: f64 = beats.iter().map(|b| b.rr_ms).sum::<f64>() / 1000.0;
        let enough_beats = beat_secs >= MIN_BEAT_SECS && !points.is_empty();
        let bpm: Vec<f64> = points.iter().map(|&(_, bpm)| bpm).collect();
        let second_half: Vec<f64> = points
            .iter()
            .filter(|(at, _)| *at >= duration / 2.0)
            .map(|&(_, bpm)| bpm)
            .collect();
        let whole = self.hrv.whole_sit();
        let breath_measure = |values: &[f64], minimum: usize| {
            if !self.saw_acc {
                Measure::NoBreathData
            } else if values.len() < minimum {
                Measure::TooShort
            } else {
                median(values).map_or(Measure::TooShort, Measure::Measured)
            }
        };
        let corrected = beats.iter().filter(|b| b.corrected).count();
        Measures {
            mean_heart_rate: if enough_beats {
                Measure::Measured(bpm.iter().sum::<f64>() / bpm.len() as f64)
            } else {
                Measure::TooShort
            },
            plateau_heart_rate: if enough_beats {
                median(&second_half).map_or(Measure::TooShort, Measure::Measured)
            } else {
                Measure::TooShort
            },
            rmssd_ms: whole.map_or(Measure::TooShort, |w| Measure::Measured(w.rmssd_ms)),
            sdnn_ms: whole.map_or(Measure::TooShort, |w| Measure::Measured(w.sdnn_ms)),
            breath_rate: breath_measure(self.coupling.rates(), MIN_BREATH_CYCLES),
            swing_bpm: breath_measure(self.coupling.swings(), MIN_SWINGS),
            settling_secs: settling_time(points, duration),
            movement_count: self.movements.len(),
            corrected_percent: if beats.is_empty() {
                0.0
            } else {
                100.0 * corrected as f64 / beats.len() as f64
            },
            low_signal_secs: self.hrv.stretches().iter().map(|(s, e)| e - s).sum(),
            in_step_count: self.coupling.in_steps().len(),
            in_step_secs: self.coupling.in_steps().iter().map(|(s, e)| e - s).sum(),
        }
    }
}

pub fn session_duration(session: &Session) -> f64 {
    let closing = session
        .events
        .iter()
        .find(|e| matches!(e.kind, EventKind::ClosingBell | EventKind::EndedEarly))
        .map(|e| e.at);
    closing.unwrap_or_else(|| {
        let heart = session.streams.heart_rate.iter().map(|s| s.at);
        let acc = session
            .streams
            .accelerometer
            .iter()
            .flat_map(|a| a.frames.iter().map(|f| f.at));
        let events = session.events.iter().map(|e| e.at);
        heart.chain(acc).chain(events).fold(0.0, f64::max)
    })
}

pub fn analyze(session: &Session) -> Analysis {
    enum Item<'a> {
        Event(&'a Event),
        Heart(&'a HeartRateSample),
        Acc(&'a AccFrame),
    }
    let mut items: Vec<(f64, u8, Item<'_>)> = Vec::new();
    items.extend(session.events.iter().map(|e| (e.at, 0, Item::Event(e))));
    items.extend(
        session
            .streams
            .heart_rate
            .iter()
            .map(|s| (s.at, 1, Item::Heart(s))),
    );
    if let Some(acc) = &session.streams.accelerometer {
        items.extend(acc.frames.iter().map(|f| (f.at, 2, Item::Acc(f))));
    }
    items.sort_by(|a, b| match a.0.total_cmp(&b.0) {
        Ordering::Equal => a.1.cmp(&b.1),
        other => other,
    });
    let mut analyzer = Analyzer::new();
    for (_, _, item) in &items {
        match item {
            Item::Event(e) => analyzer.push_event(e),
            Item::Heart(s) => analyzer.push_heart_rate(s),
            Item::Acc(f) => analyzer.push_acc(f),
        };
    }
    analyzer.finish(session_duration(session))
}

pub fn summarize(session: &Session) -> Summary {
    Summary::new(
        session,
        analyze(session).measures,
        session_duration(session),
    )
}

fn hrv_output(event: HrvEvent) -> Output {
    match event {
        HrvEvent::HeartRate { at, bpm } => Output::HeartRate { at, bpm },
        HrvEvent::Rmssd { at, ms } => Output::Rmssd { at, ms },
        HrvEvent::LowSignal { start, end } => Output::LowSignal { start, end },
    }
}

fn coupling_output(output: CouplingOutput) -> Output {
    match output {
        CouplingOutput::Swing { start, end, bpm } => Output::Swing { start, end, bpm },
        CouplingOutput::InStep { start, end } => Output::InStep { start, end },
    }
}
```

**File:** `crates/pulse-core/src/sim.rs`
```rust
//! A simulated Polar H10 worn by someone settling into meditation. It speaks
//! the same bytes as the real strap, so the CLI, the web app, and the analysis
//! tests can run without hardware. `body` is the ground truth it follows.

use std::collections::VecDeque;
use std::f64::consts::TAU;

use crate::frame::{self, DataFrame};
use crate::hr;
use crate::pmd::{
    ACC_RANGE_G, ACC_RATE_HZ, ECG_RATE_HZ, MEASUREMENT_ACC, MEASUREMENT_ECG, start_acc_command,
    start_ecg_command,
};
use crate::session::{
    ACC_UNIT, AccFrame, AccStream, Device, ECG_UNIT, EcgFrame, EcgStream, Event, EventKind, FORMAT,
    HeartRateSample, Session, Streams, VERSION,
};

pub mod body {
    use std::f64::consts::TAU;

    pub const MOVEMENT_AT: f64 = 420.0;
    pub const MOVEMENT_SECS: f64 = 1.5;

    pub fn breath_rate(t: f64) -> f64 {
        6.0 + 6.0 * (-t / 300.0).exp()
    }

    pub fn breath_phase(t: f64) -> f64 {
        TAU / 60.0 * (6.0 * t + 1800.0 * (1.0 - (-t / 300.0).exp()))
    }

    pub fn resting_heart_rate(t: f64) -> f64 {
        60.0 + 12.0 * (-t / 240.0).exp()
    }

    pub fn rsa_amplitude(t: f64) -> f64 {
        3.0 + 5.0 * (1.0 - (-t / 300.0).exp())
    }

    pub fn heart_rate(t: f64) -> f64 {
        resting_heart_rate(t) + rsa_amplitude(t) * breath_phase(t).sin()
    }

    pub fn moving(t: f64) -> bool {
        (MOVEMENT_AT..MOVEMENT_AT + MOVEMENT_SECS).contains(&t)
    }
}

pub const DEVICE_NAME: &str = "Simulated H10";
pub const ECG_SAMPLES_PER_FRAME: usize = 73;
pub const ACC_SAMPLES_PER_FRAME: usize = 36;
pub const DEVICE_EPOCH_NS: u64 = 788_918_400_000_000_000;

const HEART_RATE_EVERY_SECS: f64 = 1.0;
const BEAT_HORIZON_SECS: f64 = 1.0;
const RR_NOISE_SECS: f64 = 0.012;
const ECG_NOISE_UV: f64 = 12.0;
const ECG_WANDER_UV: f64 = 40.0;
const ECG_REACH_BEFORE_SECS: f64 = 0.7;
const ECG_REACH_AFTER_SECS: f64 = 0.4;
const ECG_WAVES: [(f64, f64, f64); 5] = [
    (-0.20, 120.0, 0.025),
    (-0.035, -140.0, 0.010),
    (0.0, 1100.0, 0.012),
    (0.035, -280.0, 0.010),
    (0.26, 280.0, 0.045),
];
const ACC_NOISE_MG: f64 = 3.0;
const GRAVITY_MG: [f64; 3] = [20.0, -990.0, 130.0];
const BREATH_MG: [f64; 3] = [2.0, 4.0, 15.0];
const FIDGET_MG: [f64; 3] = [75.0, 150.0, 105.0];
const FIDGET_HZ: f64 = 3.0;

const RESPONSE: u8 = 0xF0;
const OP_START: u8 = 0x02;
const OP_STOP: u8 = 0x03;
const STATUS_SUCCESS: u8 = 0x00;
const STATUS_INVALID_OP_CODE: u8 = 0x01;
const STATUS_INVALID_MEASUREMENT: u8 = 0x02;
const STATUS_ALREADY_IN_STATE: u8 = 0x06;
const FLAGS_CONTACT: u8 = 0x06;
const FLAG_RR_PRESENT: u8 = 0x10;
const ECG_FRAME_TYPE: u8 = 0x00;
const ACC_FRAME_TYPE: u8 = 0x01;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SimPacket {
    HeartRate(Vec<u8>),
    PmdData(Vec<u8>),
}

pub struct Simulator {
    clock: f64,
    beat_rng: Rng,
    ecg_rng: Rng,
    acc_rng: Rng,
    last_beat: f64,
    unreported: VecDeque<(f64, f64)>,
    recent: VecDeque<f64>,
    next_heart_rate_at: f64,
    ecg_next: Option<u64>,
    acc_next: Option<u64>,
}

impl Simulator {
    pub fn new(seed: u64) -> Simulator {
        Simulator {
            clock: 0.0,
            beat_rng: Rng::new(seed, 1),
            ecg_rng: Rng::new(seed, 2),
            acc_rng: Rng::new(seed, 3),
            last_beat: 0.0,
            unreported: VecDeque::new(),
            recent: VecDeque::from([0.0]),
            next_heart_rate_at: HEART_RATE_EVERY_SECS,
            ecg_next: None,
            acc_next: None,
        }
    }

    pub fn advance(&mut self, until: f64) -> Vec<(f64, SimPacket)> {
        if until <= self.clock {
            return Vec::new();
        }
        self.beat_until(until + BEAT_HORIZON_SECS);
        let mut packets = self.heart_rate_packets(until);
        match self.ecg_next {
            Some(next) => {
                let (frames, next) = self.ecg_frames(next, until);
                packets.extend(frames);
                self.ecg_next = Some(next);
            }
            None => self.forget_beats_before(until - ECG_REACH_BEFORE_SECS),
        }
        if let Some(next) = self.acc_next {
            let (frames, next) = self.acc_frames(next, until);
            packets.extend(frames);
            self.acc_next = Some(next);
        }
        packets.sort_by(|a, b| a.0.total_cmp(&b.0));
        self.clock = until;
        packets
    }

    pub fn answer(&mut self, command: &[u8]) -> Vec<u8> {
        match command {
            [OP_START, measurement, ..] => {
                let status = self.start(*measurement);
                vec![RESPONSE, OP_START, *measurement, status, 0]
            }
            [OP_STOP, measurement, ..] => {
                let status = self.stop(*measurement);
                vec![RESPONSE, OP_STOP, *measurement, status, 0]
            }
            [op, rest @ ..] => vec![
                RESPONSE,
                *op,
                rest.first().copied().unwrap_or(0),
                STATUS_INVALID_OP_CODE,
                0,
            ],
            [] => vec![RESPONSE, 0, 0, STATUS_INVALID_OP_CODE, 0],
        }
    }

    fn start(&mut self, measurement: u8) -> u8 {
        let clock = self.clock;
        let (slot, rate) = match measurement {
            MEASUREMENT_ECG => (&mut self.ecg_next, ECG_RATE_HZ),
            MEASUREMENT_ACC => (&mut self.acc_next, ACC_RATE_HZ),
            _ => return STATUS_INVALID_MEASUREMENT,
        };
        if slot.is_some() {
            return STATUS_ALREADY_IN_STATE;
        }
        *slot = Some((clock * f64::from(rate)).ceil() as u64);
        STATUS_SUCCESS
    }

    fn stop(&mut self, measurement: u8) -> u8 {
        match measurement {
            MEASUREMENT_ECG => self.ecg_next = None,
            MEASUREMENT_ACC => self.acc_next = None,
            _ => return STATUS_INVALID_MEASUREMENT,
        }
        STATUS_SUCCESS
    }

    fn beat_until(&mut self, horizon: f64) {
        while self.last_beat < horizon {
            let rr = 60.0 / body::heart_rate(self.last_beat) + self.beat_rng.noise(RR_NOISE_SECS);
            self.last_beat += rr;
            self.unreported.push_back((self.last_beat, rr));
            self.recent.push_back(self.last_beat);
        }
    }

    fn heart_rate_packets(&mut self, until: f64) -> Vec<(f64, SimPacket)> {
        let mut packets = Vec::new();
        while self.next_heart_rate_at <= until {
            let at = self.next_heart_rate_at;
            let mut rr_1024 = Vec::new();
            while let Some(&(beat, rr)) = self.unreported.front() {
                if beat > at {
                    break;
                }
                rr_1024.push((rr * 1024.0).round() as u16);
                self.unreported.pop_front();
            }
            let bpm = body::heart_rate(at).round() as u8;
            packets.push((at, SimPacket::HeartRate(encode_heart_rate(bpm, &rr_1024))));
            self.next_heart_rate_at += HEART_RATE_EVERY_SECS;
        }
        packets
    }

    fn ecg_frames(&mut self, mut next: u64, until: f64) -> (Vec<(f64, SimPacket)>, u64) {
        let rate = f64::from(ECG_RATE_HZ);
        let mut frames = Vec::new();
        loop {
            let last = next + ECG_SAMPLES_PER_FRAME as u64 - 1;
            let last_time = last as f64 / rate;
            if last_time > until {
                break;
            }
            let mut content = Vec::with_capacity(ECG_SAMPLES_PER_FRAME * 3);
            for n in next..=last {
                let microvolts = self.ecg_sample(n as f64 / rate);
                content.extend_from_slice(&microvolts.to_le_bytes()[..3]);
            }
            let frame = encode_frame(MEASUREMENT_ECG, last_time, ECG_FRAME_TYPE, &content);
            frames.push((last_time, SimPacket::PmdData(frame)));
            next = last + 1;
        }
        (frames, next)
    }

    fn ecg_sample(&mut self, at: f64) -> i32 {
        self.forget_beats_before(at - ECG_REACH_BEFORE_SECS);
        let waves: f64 = self
            .recent
            .iter()
            .take_while(|&&beat| beat < at + ECG_REACH_AFTER_SECS)
            .map(|&beat| wave_at(at - beat))
            .sum();
        let wander = ECG_WANDER_UV * body::breath_phase(at).sin();
        (waves + wander + self.ecg_rng.noise(ECG_NOISE_UV)).round() as i32
    }

    fn forget_beats_before(&mut self, cutoff: f64) {
        while self.recent.front().is_some_and(|&beat| beat < cutoff) {
            self.recent.pop_front();
        }
    }

    fn acc_frames(&mut self, mut next: u64, until: f64) -> (Vec<(f64, SimPacket)>, u64) {
        let rate = f64::from(ACC_RATE_HZ);
        let mut frames = Vec::new();
        loop {
            let last = next + ACC_SAMPLES_PER_FRAME as u64 - 1;
            let last_time = last as f64 / rate;
            if last_time > until {
                break;
            }
            let mut content = Vec::with_capacity(ACC_SAMPLES_PER_FRAME * 6);
            for n in next..=last {
                for value in self.acc_sample(n as f64 / rate) {
                    content.extend_from_slice(&(value as i16).to_le_bytes());
                }
            }
            let frame = encode_frame(MEASUREMENT_ACC, last_time, ACC_FRAME_TYPE, &content);
            frames.push((last_time, SimPacket::PmdData(frame)));
            next = last + 1;
        }
        (frames, next)
    }

    fn acc_sample(&mut self, at: f64) -> [i32; 3] {
        let breath = body::breath_phase(at).sin();
        let fidget = if body::moving(at) {
            (TAU * FIDGET_HZ * at).sin()
        } else {
            0.0
        };
        std::array::from_fn(|axis| {
            let value = GRAVITY_MG[axis]
                + BREATH_MG[axis] * breath
                + FIDGET_MG[axis] * fidget
                + self.acc_rng.noise(ACC_NOISE_MG);
            value.round() as i32
        })
    }
}

pub fn simulated_session(
    seed: u64,
    duration_secs: f64,
    started_at: &str,
    ended_at: &str,
    practice: &str,
) -> Session {
    let mut sim = Simulator::new(seed);
    sim.answer(&start_ecg_command());
    sim.answer(&start_acc_command());
    let mut heart_rate = Vec::new();
    let mut ecg = Vec::new();
    let mut acc = Vec::new();
    for (at, packet) in sim.advance(duration_secs) {
        match packet {
            SimPacket::HeartRate(bytes) => {
                let m = hr::decode(&bytes).expect("the simulator encodes valid heart rate packets");
                heart_rate.push(HeartRateSample {
                    at,
                    bpm: m.bpm,
                    rr_ms: m.rr_ms(),
                    contact: Some(true),
                });
            }
            SimPacket::PmdData(bytes) => {
                match frame::decode_data(&bytes).expect("the simulator encodes valid PMD frames") {
                    DataFrame::Ecg {
                        device_time,
                        samples,
                    } => ecg.push(EcgFrame {
                        device_time,
                        at,
                        samples,
                    }),
                    DataFrame::Acc { device_time, xyz } => acc.push(AccFrame {
                        device_time,
                        at,
                        xyz,
                    }),
                    DataFrame::Other { .. } => {}
                }
            }
        }
    }
    Session {
        format: FORMAT.to_string(),
        version: VERSION,
        id: format!("simulated-{seed}"),
        started_at: started_at.to_string(),
        ended_at: ended_at.to_string(),
        practice: practice.to_string(),
        note: None,
        scene: "darkroom".to_string(),
        recorded_by: "pulse simulator".to_string(),
        device: Device {
            model: DEVICE_NAME.to_string(),
            id: String::new(),
            firmware: Some("simulated".to_string()),
        },
        streams: Streams {
            heart_rate,
            ecg: Some(EcgStream {
                rate_hz: u32::from(ECG_RATE_HZ),
                unit: ECG_UNIT.to_string(),
                frames: ecg,
            }),
            accelerometer: Some(AccStream {
                rate_hz: u32::from(ACC_RATE_HZ),
                range_g: u32::from(ACC_RANGE_G),
                unit: ACC_UNIT.to_string(),
                frames: acc,
            }),
        },
        events: vec![
            Event {
                at: 0.0,
                kind: EventKind::Bell,
            },
            Event {
                at: duration_secs,
                kind: EventKind::ClosingBell,
            },
        ],
    }
}

fn wave_at(since_beat: f64) -> f64 {
    ECG_WAVES
        .iter()
        .map(|&(offset, amplitude, width)| {
            let x = (since_beat - offset) / width;
            amplitude * (-0.5 * x * x).exp()
        })
        .sum()
}

fn encode_heart_rate(bpm: u8, rr_1024: &[u16]) -> Vec<u8> {
    let flags = if rr_1024.is_empty() {
        FLAGS_CONTACT
    } else {
        FLAGS_CONTACT | FLAG_RR_PRESENT
    };
    let mut bytes = vec![flags, bpm];
    for rr in rr_1024 {
        bytes.extend_from_slice(&rr.to_le_bytes());
    }
    bytes
}

fn encode_frame(measurement: u8, last_sample_time: f64, frame_type: u8, content: &[u8]) -> Vec<u8> {
    let device_time = DEVICE_EPOCH_NS + (last_sample_time * 1e9).round() as u64;
    let mut bytes = vec![measurement];
    bytes.extend_from_slice(&device_time.to_le_bytes());
    bytes.push(frame_type);
    bytes.extend_from_slice(content);
    bytes
}

struct Rng(u64);

impl Rng {
    fn new(seed: u64, stream: u64) -> Rng {
        Rng(seed ^ stream.wrapping_mul(0x9E37_79B9_7F4A_7C15))
    }

    fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    fn unit(&mut self) -> f64 {
        (self.next_u64() >> 11) as f64 / (1u64 << 53) as f64
    }

    fn noise(&mut self, scale: f64) -> f64 {
        let sum: f64 = (0..4).map(|_| self.unit()).sum();
        (sum - 2.0) * scale
    }
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: PASS, every core test (15 in `analysis_truth`); the wasm build succeeds.

- [ ] **Step 5: Check the speed by hand**

Add this file, run it, read the time, then delete it before committing.

```rust
#[test]
fn time_an_hour() {
    let session = pulse_core::sim::simulated_session(3, 3600.0, "2026-12-16T07:00:00-08:00", "x", "breath");
    let start = std::time::Instant::now();
    pulse_core::analysis::analyze(&session);
    println!("analyzed 60 minutes in {:?}", start.elapsed());
}
```

Run: `cargo test --release -p pilgrim-pulse-core --test zz_timing -- --nocapture` (save the block above as `crates/pulse-core/tests/zz_timing.rs`)
Expected: well under a second (about 30 ms on an Apple Silicon Mac). Then `rm crates/pulse-core/tests/zz_timing.rs`.

- [ ] **Step 6: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core
git commit -m "Wire the analysis pipeline and check it against the simulator

The Analyzer feeds each stage in order and replays saved sessions
through the same code. On a simulated 20-minute sit it recovers the
body's settling time, breath rate, inhale timing, swing, in-step
stretches, and fidget, identically however the frames are chunked.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Summary text

**Files:**
- Create: `src/report.rs`
- Modify: `src/lib.rs`
- Test: `tests/report.rs`

**Interfaces:**
- Consumes: `Summary`, `Measure`, `Measures` (Task 6); `Session`; `simulated_session` (Task 7, in tests).
- Produces (`pulse::report`): `clock(secs) -> String` (`m:ss`, or `h:mm:ss` from an hour), `list_line(&Summary) -> String`, `details(&Session, &Summary) -> Vec<String>`.

- [ ] **Step 1: Write the failing tests**

**File:** `tests/report.rs`
```rust
use pulse::report::{clock, details, list_line};
use pulse_core::analysis::summary::{ANALYSIS_VERSION, Measure, Measures, Summary};
use pulse_core::sim::simulated_session;

fn measures() -> Measures {
    Measures {
        mean_heart_rate: Measure::Measured(64.2),
        plateau_heart_rate: Measure::Measured(60.4),
        rmssd_ms: Measure::Measured(48.3),
        sdnn_ms: Measure::Measured(61.7),
        breath_rate: Measure::Measured(6.84),
        swing_bpm: Measure::Measured(9.2),
        settling_secs: Measure::Measured(330.0),
        movement_count: 2,
        corrected_percent: 1.23,
        low_signal_secs: 0.0,
        in_step_count: 3,
        in_step_secs: 250.0,
    }
}

fn summary(measures: Measures) -> Summary {
    Summary {
        analysis_version: ANALYSIS_VERSION,
        started_at: "2026-12-16T07:30:00-08:00".into(),
        practice: "metta".into(),
        duration_secs: 1200.0,
        measures,
    }
}

#[test]
fn clocks_read_as_minutes_or_hours() {
    assert_eq!(clock(330.0), "5:30");
    assert_eq!(clock(59.6), "1:00");
    assert_eq!(clock(3725.0), "1:02:05");
}

#[test]
fn a_list_line_shows_when_what_and_the_key_measures() {
    assert_eq!(
        list_line(&summary(measures())),
        "2026-12-16 07:30  metta         20 min  settled 5:30  6.8 breaths/min  swing 9 bpm"
    );
}

#[test]
fn missing_measures_say_so_in_plain_words() {
    let mut m = measures();
    m.settling_secs = Measure::NoSettlingPoint;
    m.breath_rate = Measure::NoBreathData;
    m.swing_bpm = Measure::NoBreathData;
    assert_eq!(
        list_line(&summary(m)),
        "2026-12-16 07:30  metta         20 min  no settling point  no breath data"
    );
}

#[test]
fn details_explain_each_measure() {
    let mut session = simulated_session(1, 60.0, "2026-12-16T07:30:00-08:00", "x", "metta");
    session.note = Some("restless first ten minutes".into());
    let lines = details(&session, &summary(measures()));
    assert_eq!(
        lines[0],
        "metta · Wednesday 16 December 2026, 7:30 am · 20 min"
    );
    assert_eq!(lines[1], "\"restless first ten minutes\"");
    assert_eq!(lines[2], "");
    assert_eq!(
        lines[3],
        "heart rate        64 bpm on average, settling to 60"
    );
    assert_eq!(
        lines[4],
        "settling time     5:30   when your heart rate came within 3 bpm of where it settled"
    );
    assert_eq!(
        lines[7],
        "in step           3 stretches, 4:10 in total   breaths where heart and breath moved together"
    );
    assert_eq!(lines[10], "movement          2 moments");
    assert_eq!(
        lines[11],
        "signal            1.2% of beats corrected; no low-signal stretches"
    );
}

#[test]
fn details_never_print_a_missing_measure_as_a_number() {
    let session = simulated_session(1, 60.0, "2026-12-16T07:30:00-08:00", "x", "metta");
    let mut m = measures();
    m.breath_rate = Measure::NoBreathData;
    m.swing_bpm = Measure::NoBreathData;
    m.rmssd_ms = Measure::TooShort;
    m.settling_secs = Measure::TooShort;
    let lines = details(&session, &summary(m)).join("\n");
    assert!(
        lines.contains("settling time     too short to say   needs a sit of at least 5 minutes")
    );
    assert!(lines.contains("breathing         no breath data"));
    assert!(lines.contains("HRV (RMSSD)       too short to say"));
    assert!(lines.contains("movement          no movement data"));
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test --test report`
Expected: FAIL to compile with "unresolved import `pulse::report`".

- [ ] **Step 3: Implement**

**File:** `src/lib.rs`
```rust
#[cfg(feature = "audio")]
pub mod audio;
pub mod beat;
pub mod bell;
pub mod ble;
pub mod cli;
pub mod commands;
pub mod config;
pub mod darkroom;
pub mod device;
pub mod diagnostics;
pub mod help;
pub mod journal;
pub mod keys;
pub mod note;
pub mod paths;
pub mod report;
pub mod simulated;
pub mod sit;
pub mod store;

pub async fn run(cli: cli::Cli) -> anyhow::Result<()> {
    match cli.command {
        cli::Command::Sit(args) => commands::sit(args).await,
        cli::Command::Devices => commands::devices().await,
    }
}
```

**File:** `src/report.rs`
```rust
//! Plain-text views of a sit's summary for `pulse summary`. Numbers come
//! with a plain explanation and no judgment.

use chrono::DateTime;
use pulse_core::analysis::summary::{Measure, Summary};
use pulse_core::session::Session;

const LABEL_WIDTH: usize = 18;
const PRACTICE_WIDTH: usize = 12;
const NO_BREATH: &str = "no breath data   this sit has no chest movement recording";
const SHORT_BREATH: &str = "too short to say   needs at least 3 full breaths";

pub fn clock(secs: f64) -> String {
    let total = secs.max(0.0).round() as u64;
    let (hours, minutes, seconds) = (total / 3600, (total % 3600) / 60, total % 60);
    if hours > 0 {
        format!("{hours}:{minutes:02}:{seconds:02}")
    } else {
        format!("{minutes}:{seconds:02}")
    }
}

pub fn list_line(summary: &Summary) -> String {
    let m = &summary.measures;
    let when = summary
        .started_at
        .get(..16)
        .map_or_else(|| summary.started_at.clone(), |s| s.replacen('T', " ", 1));
    let mut parts = vec![format!(
        "{when}  {:<PRACTICE_WIDTH$}  {}",
        summary.practice,
        minutes(summary.duration_secs)
    )];
    parts.push(match m.settling_secs {
        Measure::Measured(t) => format!("settled {}", clock(t)),
        Measure::NoSettlingPoint => "no settling point".to_string(),
        _ => "settling too short to say".to_string(),
    });
    parts.push(match m.breath_rate {
        Measure::Measured(rate) => format!("{rate:.1} breaths/min"),
        Measure::NoBreathData => "no breath data".to_string(),
        _ => "breathing too short to say".to_string(),
    });
    match m.swing_bpm {
        Measure::Measured(swing) => parts.push(format!("swing {swing:.0} bpm")),
        Measure::NoBreathData => {}
        _ => parts.push("swing too short to say".to_string()),
    }
    parts.join("  ")
}

pub fn details(session: &Session, summary: &Summary) -> Vec<String> {
    let m = &summary.measures;
    let no_breath = m.breath_rate == Measure::NoBreathData;
    let mut lines = vec![format!(
        "{} · {} · {}",
        summary.practice,
        long_date(&summary.started_at),
        minutes(summary.duration_secs)
    )];
    if let Some(note) = &session.note {
        lines.push(format!("\"{note}\""));
    }
    lines.push(String::new());
    lines.push(row(
        "heart rate",
        &heart_rate_text(m.mean_heart_rate, m.plateau_heart_rate),
    ));
    lines.push(row(
        "settling time",
        &match m.settling_secs {
            Measure::Measured(t) => format!(
                "{}   when your heart rate came within 3 bpm of where it settled",
                clock(t)
            ),
            Measure::NoSettlingPoint => {
                "no settling point   your heart rate never held within 3 bpm of where it ended up"
                    .to_string()
            }
            _ => "too short to say   needs a sit of at least 5 minutes".to_string(),
        },
    ));
    lines.push(row(
        "breathing",
        &match m.breath_rate {
            Measure::Measured(rate) => {
                format!("{rate:.1} breaths a minute   the middle value across the sit")
            }
            Measure::NoBreathData => NO_BREATH.to_string(),
            _ => SHORT_BREATH.to_string(),
        },
    ));
    lines.push(row(
        "heart and breath",
        &match m.swing_bpm {
            Measure::Measured(swing) => {
                format!("{swing:.0} bpm   how far your heart rate rose and fell within each breath")
            }
            Measure::NoBreathData => NO_BREATH.to_string(),
            _ => SHORT_BREATH.to_string(),
        },
    ));
    lines.push(row(
        "in step",
        &if no_breath {
            NO_BREATH.to_string()
        } else if m.in_step_count == 0 {
            "none".to_string()
        } else {
            format!(
                "{} {}, {} in total   breaths where heart and breath moved together",
                m.in_step_count,
                if m.in_step_count == 1 {
                    "stretch"
                } else {
                    "stretches"
                },
                clock(m.in_step_secs)
            )
        },
    ));
    lines.push(row(
        "HRV (RMSSD)",
        &ms_text(
            m.rmssd_ms,
            "how much the gap between beats changes from one beat to the next",
        ),
    ));
    lines.push(row(
        "HRV (SDNN)",
        &ms_text(m.sdnn_ms, "the overall spread of the gaps between beats"),
    ));
    lines.push(row(
        "movement",
        &if no_breath {
            "no movement data".to_string()
        } else {
            match m.movement_count {
                0 => "none".to_string(),
                1 => "1 moment".to_string(),
                n => format!("{n} moments"),
            }
        },
    ));
    let low_signal = if m.low_signal_secs > 0.0 {
        format!("{} of low signal", clock(m.low_signal_secs))
    } else {
        "no low-signal stretches".to_string()
    };
    lines.push(row(
        "signal",
        &format!(
            "{:.1}% of beats corrected; {low_signal}",
            m.corrected_percent
        ),
    ));
    lines
}

fn minutes(secs: f64) -> String {
    if secs < 60.0 {
        "<1 min".to_string()
    } else {
        format!("{} min", (secs / 60.0).round())
    }
}

fn row(label: &str, text: &str) -> String {
    format!("{label:<LABEL_WIDTH$}{text}")
}

fn heart_rate_text(mean: Measure, plateau: Measure) -> String {
    match (mean, plateau) {
        (Measure::Measured(mean), Measure::Measured(plateau)) => {
            format!("{mean:.0} bpm on average, settling to {plateau:.0}")
        }
        (Measure::Measured(mean), _) => format!("{mean:.0} bpm on average"),
        _ => "too short to say   needs a minute of heartbeats".to_string(),
    }
}

fn ms_text(measure: Measure, explanation: &str) -> String {
    match measure {
        Measure::Measured(ms) => format!("{ms:.0} ms   {explanation}"),
        _ => "too short to say   needs a minute of clean heartbeats".to_string(),
    }
}

fn long_date(started_at: &str) -> String {
    DateTime::parse_from_rfc3339(started_at).map_or_else(
        |_| started_at.to_string(),
        |t| t.format("%A %-d %B %Y, %-I:%M %P").to_string(),
    )
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test --test report`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add src/lib.rs src/report.rs tests/report.rs
git commit -m "Describe a sit's measures in plain words

A one-line list view and a detail view where every number comes with
a short explanation and missing measures say why, never as a number.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: index.json and `pulse summary`

**Files:**
- Create: `src/index.rs`
- Modify: `src/cli.rs`, `src/commands.rs`, `src/lib.rs`, `IMPLEMENTATION_PLAN.md`
- Test: `tests/index.rs`

**Interfaces:**
- Consumes: `summarize` (Task 7), `ANALYSIS_VERSION`, `Summary` (Task 6), `report` (Task 8), `store::save`, `Layout`.
- Produces:
  - `pulse::index::{Index { analysis_version, sits }, Entry { file, size, modified_secs, summary }, Listing { entries, problems }, refresh(&Path) -> Result<Listing>, find_sit(which, sits_dir, &Listing) -> Result<PathBuf>, INDEX_FILE, SESSION_SUFFIX}`
  - `pulse::cli::{Command::Summary(SummaryArgs), SummaryArgs { sit: Option<String>, simulated: bool }}`
  - `pulse::commands::summary(SummaryArgs) -> Result<()>`

Rules (spec section 6):
- **Refresh.** `refresh` reuses an entry whose file name, size, and modified time match and whose index carries the current analysis version. Anything else is re-analyzed. Deleted files drop out. Unreadable files go into `problems` as `"<file>: <reason>"`. Entries are sorted newest first by file name, and the index is written atomically. A missing sits folder gives an empty listing and writes nothing.
- **Finding a sit.** `find_sit` accepts `last`, a path, a file name, or a file name without `.pulse.json`.
- **After `pulse sit`.** It refreshes the index after saving. A failure there is a warning; the sit stays saved.

- [ ] **Step 1: Write the failing tests**

**File:** `tests/index.rs`
```rust
use std::fs;
use std::path::{Path, PathBuf};

use pulse::index::{INDEX_FILE, Index, find_sit, refresh};
use pulse::store;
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
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test --test index`
Expected: FAIL to compile with "unresolved import `pulse::index`".

- [ ] **Step 3: Implement**

**File:** `src/index.rs`
```rust
//! The summary cache in the sits folder. It's rebuilt from the session files
//! whenever it's missing, stale, or from an older analysis version.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use anyhow::{Context, Result, bail};
use pulse_core::analysis::summarize;
use pulse_core::analysis::summary::{ANALYSIS_VERSION, Summary};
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
    for (file, size, modified_secs) in files {
        let cached = previous
            .sits
            .iter()
            .find(|e| e.file == file && e.size == size && e.modified_secs == modified_secs);
        if let Some(entry) = cached {
            listing.entries.push(entry.clone());
            continue;
        }
        match summarize_file(&sits_dir.join(&file)) {
            Ok(summary) => listing.entries.push(Entry {
                file,
                size,
                modified_secs,
                summary,
            }),
            Err(err) => listing.problems.push(format!("{file}: {err:#}")),
        }
    }
    listing.entries.sort_by(|a, b| b.file.cmp(&a.file));
    write_index(
        &index_path,
        &Index {
            analysis_version: ANALYSIS_VERSION,
            sits: listing.entries.clone(),
        },
    )?;
    Ok(listing)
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

fn summarize_file(path: &Path) -> Result<Summary> {
    let bytes = fs::read(path).with_context(|| format!("couldn't read {}", path.display()))?;
    let session = Session::from_json(&bytes)?;
    Ok(summarize(&session))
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

fn write_index(path: &Path, index: &Index) -> Result<()> {
    let temp = path.with_file_name(format!(".{INDEX_FILE}.tmp"));
    let bytes = serde_json::to_vec(index).context("couldn't serialize the summary index")?;
    fs::write(&temp, bytes).with_context(|| format!("couldn't write {}", temp.display()))?;
    fs::rename(&temp, path).with_context(|| format!("couldn't replace {}", path.display()))
}
```

**File:** `src/cli.rs`
```rust
use clap::{Args, Parser, Subcommand, ValueEnum};
use serde::Deserialize;

#[derive(Debug, Parser)]
#[command(
    name = "pulse",
    version,
    about = "Record a Polar H10 while you meditate."
)]
pub struct Cli {
    #[command(subcommand)]
    pub command: Command,
}

#[derive(Debug, Subcommand)]
pub enum Command {
    /// Record a sit.
    Sit(SitArgs),
    /// Find your heart rate strap and remember it.
    Devices,
    /// Show what your sits found: a list, or one sit in detail.
    Summary(SummaryArgs),
}

#[derive(Debug, Default, Args)]
pub struct SummaryArgs {
    /// `last`, a file name, or a path. Leave it out to list every sit.
    pub sit: Option<String>,
    /// Read simulated sits instead of real ones.
    #[arg(long)]
    pub simulated: bool,
}

#[derive(Debug, Default, Args)]
pub struct SitArgs {
    /// What you're practicing: breath, zazen, metta, body-scan, open-awareness, or your own word.
    #[arg(long)]
    pub practice: Option<String>,
    /// Ring the closing bell after this many minutes. Without it, the sit lasts until you press q.
    #[arg(long, value_parser = clap::value_parser!(u32).range(1..=600))]
    pub minutes: Option<u32>,
    /// What the screen shows while you sit.
    #[arg(long, value_enum)]
    pub scene: Option<Scene>,
    /// The opening and closing bell.
    #[arg(long, value_enum)]
    pub bell: Option<BellMode>,
    /// Write a log file for bug reports.
    #[arg(long)]
    pub verbose: bool,
    /// Save raw Bluetooth bytes for building test fixtures.
    #[arg(long, hide = true)]
    pub raw_log: bool,
    /// Sit with a simulated strap instead of Bluetooth. Simulated sits are saved apart from real ones.
    #[arg(long)]
    pub simulate: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Scene {
    Darkroom,
}

impl Scene {
    pub fn as_str(self) -> &'static str {
        match self {
            Scene::Darkroom => "darkroom",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BellMode {
    Plain,
    Off,
}
```

**File:** `src/commands.rs`
```rust
use std::fs;
use std::io::{self, Write};
use std::time::{SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, bail};
use chrono::SecondsFormat;
use pulse_core::analysis::summary::Summary;
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::session::Session;
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::bell::{Bell, SilentBell};
use crate::ble;
use crate::cli::{BellMode, SitArgs, SummaryArgs};
use crate::config::{load_config, load_state, resolve_sit, save_state};
use crate::darkroom::{DarkroomView, TerminalGuard};
use crate::diagnostics::Diagnostics;
use crate::help;
use crate::index;
use crate::journal;
use crate::keys;
use crate::paths::Layout;
use crate::report;
use crate::simulated;
use crate::sit::{SitOutcome, SitSetup, run_sit};
use crate::store;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Recovery {
    Recover,
    Discard,
    Later,
}

pub fn parse_recovery(answer: &str) -> Recovery {
    match answer.trim().to_lowercase().as_str() {
        "" | "y" | "yes" => Recovery::Recover,
        "d" | "discard" => Recovery::Discard,
        _ => Recovery::Later,
    }
}

pub fn parse_choice(answer: &str, count: usize) -> Option<usize> {
    let n: usize = answer.trim().parse().ok()?;
    if (1..=count).contains(&n) {
        Some(n - 1)
    } else {
        None
    }
}

pub fn parse_yes(answer: &str) -> bool {
    matches!(answer.trim().to_lowercase().as_str(), "" | "y" | "yes")
}

pub async fn sit(args: SitArgs) -> Result<()> {
    let layout = if args.simulate {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let config = load_config(&layout.config_file)?;
    let mut state = load_state(&layout.state_file)?;
    let settings = resolve_sit(&args, &config, &state)?;
    recover_unfinished(&layout)?;

    let id = Uuid::new_v4().to_string();
    let mut diag = Diagnostics::open(&layout, &id, args.verbose, args.raw_log)?;
    let link = if args.simulate {
        println!("starting a simulated strap…");
        simulated::connect(seed())
    } else {
        println!(
            "looking for {}…",
            state.device.as_deref().unwrap_or("your heart rate strap")
        );
        let link = ble::connect(state.device.as_deref()).await?;
        if state.device.as_deref() != Some(link.info.name.as_str()) {
            state.device = Some(link.info.name.clone());
            save_state(&layout.state_file, &state)?;
        }
        link
    };
    let bell = make_bell(settings.bell);
    let setup = SitSetup {
        id,
        settings,
        journal_dir: layout.journal.clone(),
        clock: now_rfc3339,
    };

    let (outcome, key_task) = {
        let _terminal = TerminalGuard::enter().context("couldn't take over the terminal")?;
        let (keys, key_task) = keys::spawn();
        let mut view = DarkroomView::new();
        let outcome = run_sit(&setup, link, keys, &mut view, bell.as_ref(), &mut diag).await;
        (outcome, key_task)
    };
    report_key_task(key_task).await;
    report_problems(&mut diag);

    match outcome? {
        SitOutcome::Quit => println!("no sit recorded."),
        SitOutcome::Saved {
            journal,
            ended_at,
            note,
        } => {
            let saved = store::finalize(&journal, &layout.sits, Some(ended_at), note)?;
            if !args.simulate {
                state.last_practice = Some(setup.settings.practice.clone());
                save_state(&layout.state_file, &state)?;
            }
            println!("saved {}", saved.display());
            if let Err(err) = index::refresh(&layout.sits) {
                eprintln!("pulse: saved the sit but couldn't update the summary index: {err:#}");
            }
        }
    }
    Ok(())
}

pub fn summary(args: SummaryArgs) -> Result<()> {
    let layout = if args.simulated {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let listing = index::refresh(&layout.sits)?;
    for problem in &listing.problems {
        eprintln!("pulse: couldn't read {problem}");
    }
    let Some(which) = args.sit.as_deref() else {
        if listing.entries.is_empty() {
            println!("no sits yet. record one with `pulse sit`.");
        }
        for entry in &listing.entries {
            println!("{}", report::list_line(&entry.summary));
        }
        return Ok(());
    };
    let path = index::find_sit(which, &layout.sits, &listing)?;
    let bytes = fs::read(&path).with_context(|| format!("couldn't read {}", path.display()))?;
    let session =
        Session::from_json(&bytes).with_context(|| format!("couldn't read {}", path.display()))?;
    let analysis = analyze(&session);
    let summary = Summary::new(&session, analysis.measures, session_duration(&session));
    for line in report::details(&session, &summary) {
        println!("{line}");
    }
    if analysis.skipped > 0 {
        println!("{} malformed records were skipped.", analysis.skipped);
    }
    Ok(())
}

pub async fn devices() -> Result<()> {
    let layout = Layout::system()?;
    let mut state = load_state(&layout.state_file)?;
    println!(
        "scanning for heart rate straps for {} seconds. make sure yours is on and damp…",
        ble::SCAN_TIMEOUT.as_secs()
    );
    let names = ble::scan(ble::SCAN_TIMEOUT).await?;
    if names.is_empty() {
        bail!("{}", help::not_found(None));
    }
    let chosen = if names.len() == 1 {
        if !parse_yes(&ask(&format!("found {}. remember it? [Y/n]: ", names[0]))?) {
            println!("nothing changed.");
            return Ok(());
        }
        0
    } else {
        for (i, name) in names.iter().enumerate() {
            println!("  {}. {name}", i + 1);
        }
        let answer = ask(&format!("which one? [1-{}]: ", names.len()))?;
        parse_choice(&answer, names.len())
            .with_context(|| format!("{:?} isn't one of the listed straps", answer.trim()))?
    };
    state.device = Some(names[chosen].clone());
    save_state(&layout.state_file, &state)?;
    println!("pulse will use {} from now on.", names[chosen]);
    Ok(())
}

fn recover_unfinished(layout: &Layout) -> Result<()> {
    for path in journal::unfinished(&layout.journal)? {
        let header = match journal::read(&path) {
            Ok((header, _)) => header,
            Err(err) => {
                eprintln!("pulse: skipping an unreadable unfinished sit: {err:#}");
                continue;
            }
        };
        let prompt = format!(
            "found an unfinished {} sit from {}. recover it? [Y]es / [d]iscard / [l]ater: ",
            header.practice, header.started_at
        );
        match parse_recovery(&ask(&prompt)?) {
            Recovery::Recover => {
                let saved = store::finalize(&path, &layout.sits, None, None)?;
                println!("recovered {}", saved.display());
            }
            Recovery::Discard => fs::remove_file(&path)
                .with_context(|| format!("couldn't remove {}", path.display()))?,
            Recovery::Later => {}
        }
    }
    Ok(())
}

fn ask(prompt: &str) -> io::Result<String> {
    print!("{prompt}");
    io::stdout().flush()?;
    let mut answer = String::new();
    io::stdin().read_line(&mut answer)?;
    Ok(answer)
}

fn make_bell(mode: BellMode) -> Box<dyn Bell> {
    match mode {
        BellMode::Off => Box::new(SilentBell),
        BellMode::Plain => open_audio_bell().unwrap_or_else(|| {
            eprintln!("pulse: no audio output found, so the bells will be silent.");
            Box::new(SilentBell)
        }),
    }
}

#[cfg(feature = "audio")]
fn open_audio_bell() -> Option<Box<dyn Bell>> {
    crate::audio::CpalBell::try_open().map(|bell| Box::new(bell) as Box<dyn Bell>)
}

#[cfg(not(feature = "audio"))]
fn open_audio_bell() -> Option<Box<dyn Bell>> {
    None
}

async fn report_key_task(task: JoinHandle<io::Result<()>>) {
    if !task.is_finished() {
        task.abort();
        return;
    }
    match task.await {
        Ok(Ok(())) => {}
        Ok(Err(err)) => eprintln!("pulse: keyboard input failed: {err}"),
        Err(err) => eprintln!("pulse: the keyboard reader stopped: {err}"),
    }
}

fn report_problems(diag: &mut Diagnostics) {
    let summary = diag.summary();
    for line in &summary {
        eprintln!("pulse: during the sit: {line}");
    }
    if !summary.is_empty() && !diag.is_logging() {
        eprintln!("pulse: run with --verbose to log every occurrence.");
    }
    for failure in diag.finish() {
        eprintln!("pulse: {failure}");
    }
}

fn seed() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_nanos() as u64)
}

fn now_rfc3339() -> String {
    chrono::Local::now().to_rfc3339_opts(SecondsFormat::Secs, false)
}
```

**File:** `src/lib.rs`
```rust
#[cfg(feature = "audio")]
pub mod audio;
pub mod beat;
pub mod bell;
pub mod ble;
pub mod cli;
pub mod commands;
pub mod config;
pub mod darkroom;
pub mod device;
pub mod diagnostics;
pub mod help;
pub mod index;
pub mod journal;
pub mod keys;
pub mod note;
pub mod paths;
pub mod report;
pub mod simulated;
pub mod sit;
pub mod store;

pub async fn run(cli: cli::Cli) -> anyhow::Result<()> {
    match cli.command {
        cli::Command::Sit(args) => commands::sit(args).await,
        cli::Command::Devices => commands::devices().await,
        cli::Command::Summary(args) => commands::summary(args),
    }
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test --workspace`
Expected: PASS, every test in the workspace (9 in `index`).

- [ ] **Step 5: Try it on simulated sits**

```bash
cargo run -- sit --simulate --minutes 1 --bell off
cargo run -- summary --simulated
cargo run -- summary --simulated last
cargo run -- summary
```

Expected:
- The list shows the simulated sit with "settling too short to say".
- `last` shows the detail view with a "too short to say" explanation for settling.
- Plain `pulse summary` either lists real sits or prints "no sits yet. record one with `pulse sit`."
- `~/.local/share/pulse/simulated/sits/index.json` exists with `"analysisVersion":1`.

- [ ] **Step 6: Mark Stage 2 complete and commit**

In `IMPLEMENTATION_PLAN.md`, under `## Stage 2: Analysis`, change `**Status**: Not Started` to `**Status**: Complete` and add the line `**Plan**: \`docs/superpowers/plans/2026-12-16-pulse-stage-2-analysis.md\`` below it.

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add src tests/index.rs IMPLEMENTATION_PLAN.md
git commit -m "Add pulse summary backed by a rebuildable index

pulse summary lists sits with their key measures and shows any one in
detail; index.json caches summaries and re-analyzes only new, changed,
or outdated files. pulse sit updates it after saving.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
