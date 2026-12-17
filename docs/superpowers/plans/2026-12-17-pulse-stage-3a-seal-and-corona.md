# pulse Stage 3a (The seal and the corona) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every sit a seal in which every mark is a measurement, add the Corona scene that moves with the heart around a seal writing itself, develop the seal at Darkroom's closing bell, and show seals in the terminal with `pulse wall` and at the top of `pulse summary`.

**Architecture:** The pure core gains a shape model (`draw`), a rasterizer that turns shapes into ink coverage (`raster`), the seal (`seal`, `palette`), and the scenes (`scene`). The CLI feeds a live `Analyzer` during the sit, draws frames through `term` (kitty graphics, iTerm2 inline images, or braille), reveals the seal between the closing bell and the note, and adds `pulse wall`. The finished seal always comes from the saved journal, so it matches what any later view shows.

**Tech Stack:** Rust 1.99.1 (edition 2024). No new dependencies: the core keeps `serde`/`serde_json` only; the CLI reuses crossterm, chrono, clap, tokio.

**Spec:** `docs/superpowers/specs/2026-12-17-pulse-stage-3a-seal-and-corona-design.md` (parent: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`)

## Global Constraints

- Edition 2024, toolchain 1.99.1. No new dependencies in either crate.
- pulse-core stays pure: no I/O, no clock, no environment access, no randomness. Its dependencies stay `serde` and `serde_json`. It must still build for `wasm32-unknown-unknown`.
- The same input always gives the same seal and the same frame. Rasterizing is deterministic.
- The corona never signals a "good" state: no constant or color depends on in-step, swing, or any other analysis result.
- Terminal images: kitty protocol for kitty, Ghostty, and WezTerm; iTerm2 inline images for iTerm2; braille for everything else. `REDUCE_MOTION` (set and not `0`) turns off pops, swells, ripples, and drift, redraws at most once a second, and skips reveal animations.
- Reference images come only from the seeded simulator. No recorded heart data is committed.
- No scores, grades, personal bests, or streaks.
- American English. No comments that restate code.
- Run `cargo fmt --all` before every commit. `cargo clippy --workspace --all-targets -- -D warnings` must pass; check its exit status, not filtered output.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A sit ended seconds after the opening bell.** It is saved, and the note is still asked under a seal (one ring, zero minutes). Test: Task 7 `a_sit_ended_right_after_the_bell_still_gets_a_seal`.
2. **Output piped to a file or pager.** `pulse wall` and `pulse summary` print plain text with no escape codes when stdout is not a terminal. Test: Task 9 `piped_output_is_plain_text`.
3. **A tiny or resized terminal.** The screen composes without panicking, clears once when the layout changes, and leaves out caption lines that don't fit. Tests: Task 8 `a_tiny_terminal_does_not_break_the_screen`, `the_screen_is_cleared_only_when_the_layout_changes`.
4. **Hairlines at small sizes.** Thin rings stay visible in thumbnails and braille, and a faint glow does not smear into a solid band in braille. Tests: Task 2 `a_hairline_still_covers_a_whole_pixel`; Task 6 `a_faint_glow_under_bright_ink_stays_dark`.
5. **Unusual start times and very long sits.** Fractional seconds in `started_at` still place the start; a four-hour sit still has at most 12 rings. Tests: Task 3 `rings_start_where_the_hour_hand_was`, `rings_are_five_minutes_up_to_an_hour`.

## File Structure

```
crates/pulse-core/src/
├── lib.rs                     adds draw, palette, raster, scene, seal
├── analysis/mod.rs            emits Output::Gap
├── draw.rs                    Rgb, Shape, Drawing, Wobble, point_at, scaled, faded
├── raster.rs                  InkMap (coverage), Surface (RGBA), ink_map, develop, paint, blit
├── palette.rs                 Pilgrim paper and the practice inks
├── seal.rs                    SealInput, Seal, Mark, Span, Caption, ring rules, drawing
└── scene.rs                   SceneState (Corona and Darkroom), frames, reveals, Motion
crates/pulse-core/tests/
    analysis_truth.rs (gaps), raster.rs, seal.rs, scene.rs, references.rs, references/*.ppm
src/
├── term/                      caps (detection), kitty, iterm, braille, layout and picture
├── sit.rs                     live analysis, scene state, reveal, note under the seal
├── canvas.rs                  composes pictures and captions for the sit screen
├── corona.rs                  CoronaView
├── darkroom.rs                DarkroomView gains the image reveal and note
├── wall.rs                    pulse wall tiles and the summary seal
├── cli.rs, config.rs          Scene::Corona (the default), `pulse wall`
├── commands.rs                view by scene, wall(), seal atop summary
└── report.rs                  seal_caption
tests/
    term.rs, sit_scene.rs, canvas.rs, wall.rs; updates to sit_flow.rs, simulated.rs, darkroom.rs, config.rs
```

---

### Task 1: Report gaps from the analysis

**Files:**
- Modify: `crates/pulse-core/src/analysis/mod.rs` (the `Output` enum, `push_acc_sample`, `handle_beats`, `finish`)
- Test: `crates/pulse-core/tests/analysis_truth.rs`

**Interfaces:**
- Produces: `Output::Gap { start: f64, end: f64 }`, emitted when the accelerometer pauses longer than `ACC_GAP_SECS`, when beats resume after a run ended, and at `finish` for a disconnect that never recovered (ending at the sit's duration). A clean sit reports none.

- [ ] **Step 1: Write the failing tests**

The ranking helper gains the new variant, and four tests pin gaps: none in a clean sit, one around a disconnect, one to the end when the strap never comes back, and the same gaps however the accelerometer frames are split.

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
        Output::Gap { start, .. } => (9, *start),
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

fn gaps(outputs: &[Output]) -> Vec<(f64, f64)> {
    outputs
        .iter()
        .filter_map(|o| match *o {
            Output::Gap { start, end } => Some((start, end)),
            _ => None,
        })
        .collect()
}

fn with_disconnect(gap_start: f64, gap_end: Option<f64>) -> Session {
    use pulse_core::session::{Event, EventKind};
    let mut session = twenty_minutes().0.clone();
    let outside = |at: f64| at < gap_start || gap_end.is_some_and(|end| at > end);
    session.streams.heart_rate.retain(|s| outside(s.at));
    if let Some(acc) = session.streams.accelerometer.as_mut() {
        acc.frames.retain(|f| outside(f.at));
    }
    session.events.push(Event {
        at: gap_start,
        kind: EventKind::Disconnected,
    });
    if let Some(end) = gap_end {
        session.events.push(Event {
            at: end,
            kind: EventKind::Reconnected,
        });
    }
    session.events.sort_by(|a, b| a.at.total_cmp(&b.at));
    session
}

#[test]
fn a_clean_sit_reports_no_gaps() {
    assert_eq!(gaps(outputs()), vec![]);
}

#[test]
fn a_disconnect_is_reported_as_a_gap() {
    let analysis = analyze(&with_disconnect(500.0, Some(560.0)));
    let found = gaps(&analysis.outputs);
    assert!(!found.is_empty(), "no gap reported");
    for (start, end) in &found {
        assert!((490.0..=500.0).contains(start), "gap starts at {start}");
        assert!((555.0..=565.0).contains(end), "gap ends at {end}");
    }
}

#[test]
fn a_disconnect_that_never_recovers_is_a_gap_to_the_end() {
    let session = with_disconnect(1100.0, None);
    let analysis = analyze(&session);
    let found = gaps(&analysis.outputs);
    assert!(
        found
            .iter()
            .any(|&(start, end)| (1090.0..=1100.0).contains(&start) && end == DURATION),
        "gaps: {found:?}"
    );
}

#[test]
fn gaps_are_the_same_however_the_frames_are_split() {
    let session = with_disconnect(500.0, Some(560.0));
    let mut split = session.clone();
    if let Some(acc) = split.streams.accelerometer.as_mut() {
        acc.frames = split_into_single_samples(&acc.frames);
    }
    assert_eq!(
        gaps(&by_kind_and_time(&analyze(&split).outputs)),
        gaps(&by_kind_and_time(&analyze(&session).outputs))
    );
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

#[test]
fn swing_and_in_step_never_overlap_low_signal() {
    let mut session = twenty_minutes().0.clone();
    for sample in session
        .streams
        .heart_rate
        .iter_mut()
        .filter(|s| (600.0..720.0).contains(&s.at))
    {
        sample.rr_ms = vec![250.0; 4];
    }
    let analysis = analyze(&session);
    let stretches: Vec<(f64, f64)> = analysis
        .outputs
        .iter()
        .filter_map(|o| match o {
            Output::LowSignal { start, end } => Some((*start, *end)),
            _ => None,
        })
        .collect();
    assert!(!stretches.is_empty());
    for output in &analysis.outputs {
        if let Output::Swing { start, end, .. } | Output::InStep { start, end } = *output {
            for &(s, e) in &stretches {
                assert!(
                    end <= s || start >= e,
                    "{output:?} overlaps low signal {s}..{e}"
                );
            }
        }
    }
}

#[test]
fn duplicate_heart_rate_packets_are_skipped_not_counted_twice() {
    let (session, original) = twenty_minutes();
    let mut doubled = session.clone();
    let copy = doubled.streams.heart_rate[300].clone();
    doubled.streams.heart_rate.insert(301, copy);
    let analysis = analyze(&doubled);
    assert_eq!(analysis.skipped, 1);
    assert_eq!(analysis.measures, original.measures);
}

#[test]
fn an_absurd_timestamp_is_skipped_instead_of_stalling() {
    let (session, original) = twenty_minutes();
    let mut corrupt = session.clone();
    let mut wild = corrupt.streams.heart_rate[10].clone();
    wild.at = 1e12;
    corrupt.streams.heart_rate.push(wild);
    let started = std::time::Instant::now();
    let analysis = analyze(&corrupt);
    assert!(started.elapsed().as_secs() < 30);
    assert_eq!(analysis.skipped, 1);
    assert_eq!(analysis.measures, original.measures);
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test analysis_truth`
Expected: FAIL to compile, because `Output::Gap` doesn't exist yet.

- [ ] **Step 3: Emit the gaps**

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
pub const MAX_SIT_SECS: f64 = 86_400.0;
pub const TIME_SLACK_SECS: f64 = 60.0;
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
    Gap {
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
    last_heart_at: Option<f64>,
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
            last_heart_at: None,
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
        let in_order = self.last_heart_at.is_none_or(|last| sample.at > last);
        if !valid || !in_order {
            self.skipped += 1;
            return out;
        }
        self.last_heart_at = Some(sample.at);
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
        let unrecovered = self.gap_open_at;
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
        if let Some(start) = unrecovered.filter(|&start| duration > start) {
            out.push(Output::Gap {
                start,
                end: duration,
            });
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
                out.push(Output::Gap {
                    start: last,
                    end: at,
                });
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
                        out.push(Output::Gap {
                            start,
                            end: beat.at,
                        });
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
    closing
        .unwrap_or_else(|| {
            let heart = session.streams.heart_rate.iter().map(|s| s.at);
            let acc = session
                .streams
                .accelerometer
                .iter()
                .flat_map(|a| a.frames.iter().map(|f| f.at));
            let events = session.events.iter().map(|e| e.at);
            heart
                .chain(acc)
                .chain(events)
                .filter(|&at| plausible(at))
                .fold(0.0, f64::max)
        })
        .clamp(0.0, MAX_SIT_SECS)
}

fn plausible(at: f64) -> bool {
    (-TIME_SLACK_SECS..=MAX_SIT_SECS + TIME_SLACK_SECS).contains(&at)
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
    let dropped = items.iter().filter(|(at, _, _)| !plausible(*at)).count();
    items.retain(|(at, _, _)| plausible(*at));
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
    let mut analysis = analyzer.finish(session_duration(session));
    analysis.skipped += dropped;
    analysis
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

- [ ] **Step 4: Run the tests**

Run: `cargo test -p pilgrim-pulse-core --test analysis_truth`
Expected: PASS (22 tests).

- [ ] **Step 5: Format, lint, commit**

```bash
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core/src/analysis/mod.rs crates/pulse-core/tests/analysis_truth.rs
git commit -m "Report disconnect gaps from the analysis

The seal leaves a blank where no data arrived, so the pipeline now says
where those stretches were, including a disconnect that never recovered.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2: Shapes and the rasterizer

**Files:**
- Create: `crates/pulse-core/src/draw.rs`, `crates/pulse-core/src/raster.rs`
- Modify: `crates/pulse-core/src/lib.rs`
- Test: `crates/pulse-core/tests/raster.rs`

**Interfaces:**
- Produces (`pulse_core::draw`): `Rgb(u8, u8, u8)` with `Rgb::hex(u32)`; `Wobble { seed: u64, amount: f64 }`; `Shape::{Arc { radius, start, end, width, alpha }, Line { from, to, width, alpha }, Dot { at, radius, alpha }, Band { inner, outer, alpha }}`; `Drawing { shapes: Vec<Shape>, wobble: Option<Wobble> }` with `scaled(f64)` and `faded(f64)`; `CENTER`; `point_at(radius, angle) -> (f64, f64)`. Unit square, center (0.5, 0.5), angles clockwise from the right.
- Produces (`pulse_core::raster`): `ink_map(&Drawing, width, height) -> InkMap`; `InkMap::{blank, width, height, at(x, y) -> f32, develop(t) -> InkMap, paint(ink: Rgb, paper: Rgb) -> Surface}`; `Surface { width, height, rgba: Vec<u8> }` with `filled(w, h, Rgb)`, `pixel(x, y) -> [u8; 4]`, `blit(&Surface, left, top)`.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/raster.rs`
```rust
use std::f64::consts::{FRAC_PI_2, PI, TAU};

use pulse_core::draw::{Drawing, Rgb, Shape, Wobble, point_at};
use pulse_core::raster::{InkMap, Surface, ink_map};

fn drawing(shapes: Vec<Shape>) -> Drawing {
    Drawing {
        shapes,
        wobble: None,
    }
}

fn ring(radius: f64, start: f64, end: f64) -> Shape {
    Shape::Arc {
        radius,
        start,
        end,
        width: 0.02,
        alpha: 1.0,
    }
}

fn inked(map: &InkMap) -> Vec<(usize, usize)> {
    let mut points = Vec::new();
    for y in 0..map.height() {
        for x in 0..map.width() {
            if map.at(x, y) > 0.0 {
                points.push((x, y));
            }
        }
    }
    points
}

#[test]
fn angles_run_clockwise_from_the_right() {
    let (x, y) = point_at(0.25, -FRAC_PI_2);
    assert!((x - 0.5).abs() < 1e-12 && (y - 0.25).abs() < 1e-12);
    let (x, y) = point_at(0.25, 0.0);
    assert!((x - 0.75).abs() < 1e-12 && (y - 0.5).abs() < 1e-12);
    let (x, y) = point_at(0.25, FRAC_PI_2);
    assert!((x - 0.5).abs() < 1e-12 && (y - 0.75).abs() < 1e-12);
}

#[test]
fn a_full_ring_is_inked_on_the_ring_and_not_at_the_center() {
    let map = ink_map(&drawing(vec![ring(0.3, 0.0, TAU)]), 100, 100);
    assert!(map.at(80, 50) > 0.9);
    assert!(map.at(50, 20) > 0.9);
    assert_eq!(map.at(50, 50), 0.0);
    assert_eq!(map.at(65, 50), 0.0);
}

#[test]
fn an_arc_covers_only_its_span() {
    let map = ink_map(&drawing(vec![ring(0.3, -FRAC_PI_2, 0.0)]), 100, 100);
    assert!(map.at(50, 20) > 0.9, "top");
    assert!(map.at(71, 29) > 0.9, "between top and right");
    assert!(map.at(79, 50) > 0.5, "right end cap");
    assert_eq!(map.at(50, 80), 0.0, "bottom");
    assert_eq!(map.at(20, 50), 0.0, "left");
}

#[test]
fn an_arc_can_wrap_past_the_right() {
    let map = ink_map(&drawing(vec![ring(0.3, -0.4, 0.4)]), 100, 100);
    assert!(map.at(80, 50) > 0.9);
    assert_eq!(map.at(20, 50), 0.0);
}

#[test]
fn lines_and_dots_are_inked_where_drawn() {
    let map = ink_map(
        &drawing(vec![
            Shape::Line {
                from: (0.1, 0.1),
                to: (0.4, 0.1),
                width: 0.02,
                alpha: 1.0,
            },
            Shape::Dot {
                at: (0.7, 0.7),
                radius: 0.03,
                alpha: 1.0,
            },
        ]),
        100,
        100,
    );
    assert!(map.at(25, 10) > 0.9);
    assert!(map.at(70, 70) > 0.9);
    assert_eq!(map.at(25, 30), 0.0);
    assert_eq!(map.at(60, 60), 0.0);
}

#[test]
fn a_hairline_still_covers_a_whole_pixel() {
    let map = ink_map(
        &drawing(vec![Shape::Arc {
            radius: 0.3,
            start: 0.0,
            end: TAU,
            width: 0.001,
            alpha: 1.0,
        }]),
        100,
        100,
    );
    let ink: f32 = (70..90).map(|x| map.at(x, 50)).sum();
    assert!(ink > 0.95, "the hairline carries only {ink} of a pixel");
}

#[test]
fn edges_are_antialiased() {
    let map = ink_map(&drawing(vec![ring(0.3, 0.0, TAU)]), 100, 100);
    let partial = (0..100)
        .flat_map(|y| (0..100).map(move |x| (x, y)))
        .filter(|&(x, y)| {
            let a = map.at(x, y);
            a > 0.05 && a < 0.95
        })
        .count();
    assert!(partial > 50, "only {partial} partly covered pixels");
}

#[test]
fn overlapping_ink_composites_over() {
    let dot = Shape::Dot {
        at: (0.5, 0.5),
        radius: 0.1,
        alpha: 0.5,
    };
    let map = ink_map(&drawing(vec![dot, dot]), 40, 40);
    assert!((map.at(20, 20) - 0.75).abs() < 1e-6);
}

#[test]
fn a_band_glows_most_in_its_middle() {
    let map = ink_map(
        &drawing(vec![Shape::Band {
            inner: 0.2,
            outer: 0.4,
            alpha: 0.5,
        }]),
        100,
        100,
    );
    let middle = map.at(80, 50);
    assert!((middle - 0.5).abs() < 0.02);
    assert!(map.at(75, 50) < middle);
    assert_eq!(map.at(50, 50), 0.0);
    assert_eq!(map.at(95, 50), 0.0);
}

#[test]
fn the_same_drawing_rasterizes_identically() {
    let mut picture = drawing(vec![ring(0.3, 0.2, 4.0), ring(0.2, 1.0, 2.0)]);
    picture.wobble = Some(Wobble {
        seed: 99,
        amount: 0.01,
    });
    assert_eq!(ink_map(&picture, 120, 120), ink_map(&picture, 120, 120));
}

#[test]
fn wobble_moves_ink_but_keeps_it_near_the_shape() {
    let plain = drawing(vec![ring(0.3, 0.0, TAU)]);
    let mut wobbly = plain.clone();
    wobbly.wobble = Some(Wobble {
        seed: 7,
        amount: 0.01,
    });
    let a = ink_map(&plain, 200, 200);
    let b = ink_map(&wobbly, 200, 200);
    assert_ne!(a, b);
    for (x, y) in inked(&b) {
        let r =
            ((x as f64 + 0.5 - 100.0).powi(2) + (y as f64 + 0.5 - 100.0).powi(2)).sqrt() / 200.0;
        assert!(
            (r - 0.3).abs() < 0.01 + 0.01 + 2.0 / 200.0,
            "ink at radius {r}"
        );
    }
}

#[test]
fn a_different_seed_wobbles_differently() {
    let mut a = drawing(vec![ring(0.3, 0.0, TAU)]);
    let mut b = a.clone();
    a.wobble = Some(Wobble {
        seed: 1,
        amount: 0.01,
    });
    b.wobble = Some(Wobble {
        seed: 2,
        amount: 0.01,
    });
    assert_ne!(ink_map(&a, 100, 100), ink_map(&b, 100, 100));
}

#[test]
fn a_wide_surface_keeps_the_square_centered() {
    let map = ink_map(&drawing(vec![ring(0.3, 0.0, TAU)]), 200, 100);
    assert!(map.at(130, 50) > 0.9);
    assert!(map.at(70, 50) > 0.9);
    assert_eq!(map.at(10, 50), 0.0);
}

#[test]
fn developing_starts_blank_ends_whole_and_shows_dense_ink_first() {
    let picture = drawing(vec![
        Shape::Dot {
            at: (0.25, 0.5),
            radius: 0.1,
            alpha: 1.0,
        },
        Shape::Dot {
            at: (0.75, 0.5),
            radius: 0.1,
            alpha: 0.3,
        },
    ]);
    let map = ink_map(&picture, 100, 100);
    assert!(inked(&map.develop(0.0)).is_empty());
    assert_eq!(map.develop(1.0), map);
    let early = map.develop(0.3);
    assert!(early.at(25, 50) > 0.0, "dense ink has started to show");
    assert_eq!(early.at(75, 50), 0.0, "faint ink is still hidden");
    let mut last = 0.0;
    for step in 0..=10 {
        let value = map.develop(f64::from(step) / 10.0).at(75, 50);
        assert!(value >= last);
        last = value;
    }
}

#[test]
fn paint_mixes_ink_and_paper_by_coverage() {
    let map = ink_map(
        &drawing(vec![Shape::Dot {
            at: (0.5, 0.5),
            radius: 0.2,
            alpha: 0.5,
        }]),
        20,
        20,
    );
    let surface = map.paint(Rgb(200, 100, 0), Rgb(0, 0, 100));
    assert_eq!(surface.pixel(0, 0), [0, 0, 100, 255]);
    assert_eq!(surface.pixel(10, 10), [100, 50, 50, 255]);
}

#[test]
fn hex_colors_split_into_channels() {
    assert_eq!(Rgb::hex(0x12161D), Rgb(0x12, 0x16, 0x1D));
}

#[test]
fn blit_copies_and_clips() {
    let mut big = Surface::filled(4, 4, Rgb(0, 0, 0));
    let small = Surface::filled(3, 3, Rgb(9, 9, 9));
    big.blit(&small, 2, 2);
    assert_eq!(big.pixel(1, 1), [0, 0, 0, 255]);
    assert_eq!(big.pixel(2, 2), [9, 9, 9, 255]);
    assert_eq!(big.pixel(3, 3), [9, 9, 9, 255]);
}

#[test]
fn a_drawing_scales_and_fades_around_the_center() {
    let picture = drawing(vec![
        ring(0.4, 0.0, PI),
        Shape::Dot {
            at: (0.9, 0.5),
            radius: 0.02,
            alpha: 0.8,
        },
    ]);
    let half = picture.scaled(0.5);
    assert_eq!(
        half.shapes[0],
        Shape::Arc {
            radius: 0.2,
            start: 0.0,
            end: PI,
            width: 0.01,
            alpha: 1.0
        }
    );
    assert_eq!(
        half.shapes[1],
        Shape::Dot {
            at: (0.7, 0.5),
            radius: 0.01,
            alpha: 0.8
        }
    );
    let faded = picture.faded(0.5);
    assert!(matches!(faded.shapes[1], Shape::Dot { alpha, .. } if (alpha - 0.4).abs() < 1e-12));
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test raster`
Expected: FAIL to compile, because `pulse_core::draw` and `pulse_core::raster` don't exist yet.

- [ ] **Step 3: Write the shapes, the rasterizer, and register them**

Lines and dots are drawn at least one pixel wide, so hairlines never vanish in thumbnails or braille.

**File:** `crates/pulse-core/src/draw.rs`
```rust
//! Shape models: what a seal or a scene frame looks like, apart from how it is
//! shown. Coordinates are in a unit square with its center at (0.5, 0.5).
//! Angles are radians measured clockwise from the right, so the top is −π/2.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rgb(pub u8, pub u8, pub u8);

impl Rgb {
    pub const fn hex(value: u32) -> Rgb {
        Rgb((value >> 16) as u8, (value >> 8) as u8, value as u8)
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Wobble {
    pub seed: u64,
    pub amount: f64,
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
        let fade = |alpha: f64| alpha * factor.clamp(0.0, 1.0);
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
            })
            .collect();
        Drawing {
            shapes,
            wobble: self.wobble,
        }
    }
}
```

**File:** `crates/pulse-core/src/raster.rs`
```rust
//! Turns a `Drawing` into pixels. Every drawing is one ink on one paper, so the
//! rasterizer produces an ink map (coverage per pixel) and colors come last.

use std::f64::consts::{FRAC_PI_2, TAU};

use crate::draw::{CENTER, Drawing, Rgb, Shape, Wobble, point_at};

const NOISE_FREQUENCY: f64 = 12.0;

#[derive(Debug, Clone, PartialEq)]
pub struct InkMap {
    width: usize,
    height: usize,
    cover: Vec<f32>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Surface {
    pub width: usize,
    pub height: usize,
    pub rgba: Vec<u8>,
}

impl InkMap {
    pub fn blank(width: usize, height: usize) -> InkMap {
        InkMap {
            width,
            height,
            cover: vec![0.0; width * height],
        }
    }

    pub fn width(&self) -> usize {
        self.width
    }

    pub fn height(&self) -> usize {
        self.height
    }

    pub fn at(&self, x: usize, y: usize) -> f32 {
        self.cover[y * self.width + x]
    }

    pub fn develop(&self, t: f64) -> InkMap {
        let t = t.clamp(0.0, 1.0) as f32;
        let cover = self
            .cover
            .iter()
            .map(|&a| a * ((1.6 * t - (1.0 - a)) / 0.6).clamp(0.0, 1.0))
            .collect();
        InkMap {
            width: self.width,
            height: self.height,
            cover,
        }
    }

    pub fn paint(&self, ink: Rgb, paper: Rgb) -> Surface {
        let mix =
            |p: u8, i: u8, a: f32| (f32::from(p) + (f32::from(i) - f32::from(p)) * a).round() as u8;
        let mut rgba = Vec::with_capacity(self.cover.len() * 4);
        for &a in &self.cover {
            rgba.extend_from_slice(&[
                mix(paper.0, ink.0, a),
                mix(paper.1, ink.1, a),
                mix(paper.2, ink.2, a),
                255,
            ]);
        }
        Surface {
            width: self.width,
            height: self.height,
            rgba,
        }
    }
}

impl Surface {
    pub fn filled(width: usize, height: usize, color: Rgb) -> Surface {
        Surface {
            width,
            height,
            rgba: [color.0, color.1, color.2, 255].repeat(width * height),
        }
    }

    pub fn pixel(&self, x: usize, y: usize) -> [u8; 4] {
        let i = (y * self.width + x) * 4;
        [
            self.rgba[i],
            self.rgba[i + 1],
            self.rgba[i + 2],
            self.rgba[i + 3],
        ]
    }

    pub fn blit(&mut self, other: &Surface, left: usize, top: usize) {
        for y in 0..other.height {
            let ty = top + y;
            if ty >= self.height {
                break;
            }
            for x in 0..other.width {
                let tx = left + x;
                if tx >= self.width {
                    break;
                }
                let from = (y * other.width + x) * 4;
                let to = (ty * self.width + tx) * 4;
                self.rgba[to..to + 4].copy_from_slice(&other.rgba[from..from + 4]);
            }
        }
    }
}

pub fn ink_map(drawing: &Drawing, width: usize, height: usize) -> InkMap {
    let mut map = InkMap::blank(width, height);
    if width == 0 || height == 0 {
        return map;
    }
    let scale = width.min(height) as f64;
    let origin = ((width as f64 - scale) / 2.0, (height as f64 - scale) / 2.0);
    let pixel = 1.0 / scale;
    let pad = drawing.wobble.map_or(0.0, |w| w.amount) + 2.0 * pixel;
    for shape in &drawing.shapes {
        let ((x0, y0), (x1, y1)) = bounds(shape);
        let to_px =
            |u: f64, o: f64, limit: usize| ((u * scale + o).floor().max(0.0) as usize).min(limit);
        let left = to_px(x0 - pad, origin.0, width);
        let right = to_px(x1 + pad, origin.0, width.saturating_sub(1)) + 1;
        let top = to_px(y0 - pad, origin.1, height);
        let bottom = to_px(y1 + pad, origin.1, height.saturating_sub(1)) + 1;
        for py in top..bottom.min(height) {
            for px in left..right.min(width) {
                let mut u = (
                    (px as f64 + 0.5 - origin.0) / scale,
                    (py as f64 + 0.5 - origin.1) / scale,
                );
                if let Some(wobble) = drawing.wobble {
                    let (dx, dy) = displacement(wobble, u);
                    u = (u.0 + dx, u.1 + dy);
                }
                let s = coverage(shape, u, pixel) as f32;
                if s > 0.0 {
                    let a = &mut map.cover[py * width + px];
                    *a += s * (1.0 - *a);
                }
            }
        }
    }
    map
}

fn coverage(shape: &Shape, u: (f64, f64), pixel: f64) -> f64 {
    let edge = |half_width: f64, distance: f64| {
        ((half_width.max(pixel / 2.0) - distance) / pixel + 0.5).clamp(0.0, 1.0)
    };
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            alpha,
        } => alpha * edge(width / 2.0, arc_distance(u, radius, start, end)),
        Shape::Line {
            from,
            to,
            width,
            alpha,
        } => alpha * edge(width / 2.0, segment_distance(u, from, to)),
        Shape::Dot { at, radius, alpha } => alpha * edge(radius, distance(u, at)),
        Shape::Band {
            inner,
            outer,
            alpha,
        } => {
            let middle = (inner + outer) / 2.0;
            let half = (outer - inner) / 2.0;
            if half <= 0.0 {
                return 0.0;
            }
            let k = 1.0 - (distance(u, CENTER) - middle).abs() / half;
            alpha * smoothstep(k)
        }
    }
}

fn arc_distance(u: (f64, f64), radius: f64, start: f64, end: f64) -> f64 {
    let span = end - start;
    let r = distance(u, CENTER);
    if span >= TAU {
        return (r - radius).abs();
    }
    let angle = (u.1 - CENTER.1).atan2(u.0 - CENTER.0);
    if (angle - start).rem_euclid(TAU) <= span {
        (r - radius).abs()
    } else {
        distance(u, point_at(radius, start)).min(distance(u, point_at(radius, end)))
    }
}

fn segment_distance(u: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let length_squared = dx * dx + dy * dy;
    if length_squared == 0.0 {
        return distance(u, a);
    }
    let t = (((u.0 - a.0) * dx + (u.1 - a.1) * dy) / length_squared).clamp(0.0, 1.0);
    distance(u, (a.0 + t * dx, a.1 + t * dy))
}

fn distance(a: (f64, f64), b: (f64, f64)) -> f64 {
    ((a.0 - b.0).powi(2) + (a.1 - b.1).powi(2)).sqrt()
}

fn bounds(shape: &Shape) -> ((f64, f64), (f64, f64)) {
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            ..
        } => {
            let mut points = vec![point_at(radius, start), point_at(radius, end)];
            for k in 0..4 {
                let angle = f64::from(k) * FRAC_PI_2;
                if end - start >= TAU || (angle - start).rem_euclid(TAU) <= end - start {
                    points.push(point_at(radius, angle));
                }
            }
            grow(enclose(&points), width / 2.0)
        }
        Shape::Line {
            from, to, width, ..
        } => grow(enclose(&[from, to]), width / 2.0),
        Shape::Dot { at, radius, .. } => grow((at, at), radius),
        Shape::Band { outer, .. } => grow((CENTER, CENTER), outer),
    }
}

fn enclose(points: &[(f64, f64)]) -> ((f64, f64), (f64, f64)) {
    points.iter().fold(
        (
            (f64::INFINITY, f64::INFINITY),
            (f64::NEG_INFINITY, f64::NEG_INFINITY),
        ),
        |((x0, y0), (x1, y1)), &(x, y)| ((x0.min(x), y0.min(y)), (x1.max(x), y1.max(y))),
    )
}

fn grow(((x0, y0), (x1, y1)): ((f64, f64), (f64, f64)), by: f64) -> ((f64, f64), (f64, f64)) {
    ((x0 - by, y0 - by), (x1 + by, y1 + by))
}

fn smoothstep(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

fn displacement(wobble: Wobble, u: (f64, f64)) -> (f64, f64) {
    let x = u.0 * NOISE_FREQUENCY;
    let y = u.1 * NOISE_FREQUENCY;
    (
        wobble.amount * value_noise(wobble.seed, x, y),
        wobble.amount * value_noise(wobble.seed ^ 0x9E37_79B9_7F4A_7C15, x, y),
    )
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
pub mod pmd;
pub mod raster;
pub mod session;
pub mod sim;
pub mod sit;
```

- [ ] **Step 4: Run the tests**

Run: `cargo test -p pilgrim-pulse-core --test raster`
Expected: PASS (18 tests).

- [ ] **Step 5: Check the wasm build, format, lint, commit**

```bash
cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core/src/draw.rs crates/pulse-core/src/raster.rs crates/pulse-core/src/lib.rs crates/pulse-core/tests/raster.rs
git commit -m "Draw shape models into ink maps

Seals and scene frames are shape lists, so the terminal and later the
website can each draw them their own way. The core rasterizes them into
coverage, then paints one ink on one paper.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3: The seal

**Files:**
- Create: `crates/pulse-core/src/palette.rs`, `crates/pulse-core/src/seal.rs`
- Modify: `crates/pulse-core/src/lib.rs`
- Test: `crates/pulse-core/tests/seal.rs`

**Interfaces:**
- Consumes: `Output` (with `Gap`), `Analysis`, `BreathKind`, `session_duration` from Task 1; `Drawing`, `Shape`, `Wobble`, `point_at`, `Rgb` from Task 2.
- Produces (`pulse_core::palette`): `Theme::{Dark, Light}`, `paper(Theme) -> Rgb`, `practice_ink(&str, Theme) -> Rgb`.
- Produces (`pulse_core::seal`): `BOUNDARY_RADIUS`; `SealInput` (fields per the spec) with `new(id, started_at, practice)`, `from_analysis(&Session, &Analysis)`, `push(&Output)`; `Seal { practice, caption, ring_secs, start_angle, weights, guides, marks, settling, movements, wobble }` with `build(&SealInput)`, `rings()`, `ring_of(t)`, `angle(ring, t)`, `radius(ring)`, `mark_width(&Mark)`, `drawing()`, `drawing_partial(settling_drawn)`; `Mark { ring, start, end, stroke }`, `Stroke::{Breath, InStep, Heart}`, `Span { ring, start, end }`, `Caption { minutes, practice, started_at, note }`; `ring_secs(duration)`, `start_angle(&str)`.

- [ ] **Step 1: Write the failing tests**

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
    assert_eq!(
        practice_ink("my own thing", Theme::Dark),
        Rgb::hex(0xC8B888)
    );
    assert_eq!(paper(Theme::Dark), Rgb::hex(0x12161D));
    assert_eq!(paper(Theme::Light), Rgb::hex(0xF3F1EB));
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test seal`
Expected: FAIL to compile, because `pulse_core::palette` and `pulse_core::seal` don't exist yet.

- [ ] **Step 3: Write the palette and the seal, and register them**

**File:** `crates/pulse-core/src/palette.rs`
```rust
//! Pilgrim's paper and the practice inks, after the pilgrim-podcast guide colors.

use crate::draw::Rgb;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Theme {
    Dark,
    Light,
}

pub fn paper(theme: Theme) -> Rgb {
    match theme {
        Theme::Dark => Rgb::hex(0x12161D),
        Theme::Light => Rgb::hex(0xF3F1EB),
    }
}

pub fn practice_ink(practice: &str, theme: Theme) -> Rgb {
    let (dark, light) = match practice {
        "zazen" => (0xC8A87A, 0x7A5C36),
        "breath" => (0xA8D8D0, 0x3E7F78),
        "metta" => (0xD9A35A, 0x9A6420),
        "body-scan" => (0x7FA6BA, 0x1B3A4B),
        "open-awareness" => (0xB4C2CA, 0x56656E),
        _ => (0xC8B888, 0x6E6440),
    };
    Rgb::hex(match theme {
        Theme::Dark => dark,
        Theme::Light => light,
    })
}
```

**File:** `crates/pulse-core/src/seal.rs`
```rust
//! The sit's seal: rings of five minutes, one dash per breath, ring weight from
//! heart rate, a line at the settling point, and a dot per movement. Every mark
//! is a measurement. The same input always gives the same seal.

use std::f64::consts::{FRAC_PI_2, TAU};

use crate::analysis::{Analysis, BreathKind, Output, session_duration};
use crate::draw::{Drawing, Shape, Wobble, point_at};
use crate::session::Session;

pub const BOUNDARY_RADIUS: f64 = 0.445;
const FIRST_RING: f64 = 0.392;
const INNERMOST_RING: f64 = 0.215;
const MAX_SPACING: f64 = 0.046;
const MAX_RINGS: f64 = 12.0;
const BASE_RING_SECS: f64 = 300.0;
const START_GAP: f64 = 0.07;
const MIN_HEART_SPAN: f64 = 8.0;
const NO_HEART_WEIGHT: f64 = 0.08;
const WOBBLE: f64 = 0.004;
const SETTLING_REACH: f64 = 0.485;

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
    pub movements: Vec<(f64, f64)>,
    pub settling: Option<f64>,
    pub open_at: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stroke {
    Breath,
    InStep,
    Heart,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Mark {
    pub ring: usize,
    pub start: f64,
    pub end: f64,
    pub stroke: Stroke,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Span {
    pub ring: usize,
    pub start: f64,
    pub end: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Caption {
    pub minutes: u32,
    pub practice: String,
    pub started_at: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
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
            Output::Gap { start, end } => self.gaps.push((start, end)),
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
        let ring_secs = ring_secs(duration);
        let rings = ring_count(duration, ring_secs);
        let breath_mode = !input.breaths.is_empty();
        let data = subtract(&[(0.0, duration)], &input.gaps);
        let guide_spans = if breath_mode {
            data.clone()
        } else {
            subtract(&data, &input.low_signal)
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

    pub fn rings(&self) -> usize {
        self.weights.len()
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
                alpha: 0.13,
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
    while (duration / length).ceil() > MAX_RINGS {
        length *= 2.0;
    }
    length
}

fn ring_count(duration: f64, ring_secs: f64) -> usize {
    ((duration / ring_secs).ceil() as usize).max(1)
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
                .filter(|&&(t, _)| t >= from && t < to && !within(&input.low_signal, t))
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
    let breaths: Vec<(f64, f64)> = breaths
        .into_iter()
        .map(|(start, end)| (start.max(0.0), end.min(duration)))
        .filter(|&(start, end)| {
            end > start && !input.gaps.iter().any(|&(a, b)| a < end && b > start)
        })
        .collect();
    split_by_ring(&breaths, ring_secs, rings)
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

fn within(spans: &[(f64, f64)], t: f64) -> bool {
    spans.iter().any(|&(start, end)| t >= start && t <= end)
}

fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, &byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01B3)
    })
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
pub mod seal;
pub mod session;
pub mod sim;
pub mod sit;
```

- [ ] **Step 4: Run the tests**

Run: `cargo test -p pilgrim-pulse-core --test seal`
Expected: PASS (21 tests).

- [ ] **Step 5: Format, lint, commit**

```bash
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core/src/palette.rs crates/pulse-core/src/seal.rs crates/pulse-core/src/lib.rs crates/pulse-core/tests/seal.rs
git commit -m "Build each sit's seal from its analysis

One ring per five minutes, one dash per breath, ring weight from heart
rate, a line at the settling point, a dot per movement, turned to the
hour the sit began and colored by practice. Every mark is a measurement.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4: The scenes

**Files:**
- Create: `crates/pulse-core/src/scene.rs`
- Modify: `crates/pulse-core/src/lib.rs`
- Test: `crates/pulse-core/tests/scene.rs`

**Interfaces:**
- Consumes: `Output`, `BreathKind` (Task 1); `Drawing`, `Shape`, `point_at` (Task 2); `Seal`, `SealInput`, `BOUNDARY_RADIUS` (Task 3).
- Produces (`pulse_core::scene`): `SEAL_SCALE`; `SceneKind::{Corona, Darkroom}`; `Motion::{Full, Reduced}`; `BellStrike::{Opening, Closing}`; `Reveal::{Drawing(Drawing), Develop { seal: Drawing, t: f64 }}`; `SceneState::new(SceneKind, SealInput)` with `kind()`, `push(at, &[Output])`, `raw_beat(at)`, `bell(at, BellStrike)`, `signal(at, live)`, `seal_so_far(now) -> Seal`, `frame(now, Motion) -> Drawing`, `reveal_secs(Motion) -> f64`, `reveal(&Seal, t, Motion) -> Reveal`. Times are seconds since the opening bell; `reveal`'s `t` is seconds since the reveal began.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/scene.rs`
```rust
use std::f64::consts::{FRAC_PI_2, TAU};

use pulse_core::analysis::{BreathKind, Output};
use pulse_core::draw::{Drawing, Shape};
use pulse_core::scene::{BellStrike, Motion, Reveal, SEAL_SCALE, SceneKind, SceneState};
use pulse_core::seal::{BOUNDARY_RADIUS, Seal, SealInput};

const LINE_WIDTH: f64 = 1.5 / 400.0;

type Line = ((f64, f64), (f64, f64), f64);

fn meta() -> SealInput {
    SealInput::new("sit-1", "2026-12-17T06:40:00+09:00", "zazen")
}

fn corona() -> SceneState {
    let mut scene = SceneState::new(SceneKind::Corona, meta());
    scene.bell(0.0, BellStrike::Opening);
    scene
}

fn beats(scene: &mut SceneState, from: f64, rrs: &[f64]) -> f64 {
    let mut at = from;
    for &rr in rrs {
        at += rr / 1000.0;
        scene.push(
            at,
            &[Output::Beat {
                at,
                rr_ms: rr,
                corrected: false,
            }],
        );
        scene.raw_beat(at);
    }
    at
}

fn lines(drawing: &Drawing) -> Vec<Line> {
    drawing
        .shapes
        .iter()
        .filter_map(|s| match *s {
            Shape::Line {
                from,
                to,
                width,
                alpha,
            } if (width - LINE_WIDTH).abs() < 1e-12 => Some((from, to, alpha)),
            _ => None,
        })
        .collect()
}

fn radius((x, y): (f64, f64)) -> f64 {
    ((x - 0.5).powi(2) + (y - 0.5).powi(2)).sqrt()
}

fn length(line: &Line) -> f64 {
    radius(line.1) - radius(line.0)
}

fn bands(drawing: &Drawing) -> Vec<Shape> {
    drawing
        .shapes
        .iter()
        .copied()
        .filter(|s| matches!(s, Shape::Band { .. }))
        .collect()
}

fn full_rings(drawing: &Drawing) -> Vec<f64> {
    drawing
        .shapes
        .iter()
        .filter_map(|s| match *s {
            Shape::Arc {
                radius, start, end, ..
            } if end - start >= TAU => Some(radius),
            _ => None,
        })
        .collect()
}

#[test]
fn before_the_opening_bell_there_is_only_a_faint_still_circle() {
    let scene = SceneState::new(SceneKind::Corona, meta());
    let frame = scene.frame(5.0, Motion::Full);
    assert_eq!(frame, scene.frame(9.0, Motion::Full));
    assert_eq!(full_rings(&frame), vec![SEAL_SCALE * BOUNDARY_RADIUS]);
}

#[test]
fn the_opening_bell_ripples_out_to_become_the_boundary() {
    let scene = corona();
    let early = full_rings(&scene.frame(1.0, Motion::Full));
    assert_eq!(early.len(), 1);
    assert!((early[0] - SEAL_SCALE * BOUNDARY_RADIUS * 0.4).abs() < 1e-9);
    let after = scene.frame(3.0, Motion::Full);
    let seal = scene.seal_so_far(3.0);
    let Shape::Arc { radius, start, .. } = after.shapes[0] else {
        panic!("the seal's boundary comes first");
    };
    assert!((radius - SEAL_SCALE * BOUNDARY_RADIUS).abs() < 1e-9);
    assert!((start - (seal.start_angle + 0.07)).abs() < 1e-9);
}

#[test]
fn there_is_one_line_per_recent_beat_up_to_96() {
    let mut scene = corona();
    beats(&mut scene, 3.0, &[1000.0; 50]);
    assert_eq!(lines(&scene.frame(53.5, Motion::Full)).len(), 50);
    beats(&mut scene, 53.0, &[1000.0; 150]);
    assert_eq!(lines(&scene.frame(203.5, Motion::Full)).len(), 96);
}

#[test]
fn the_newest_beat_is_at_the_top_and_older_beats_run_clockwise() {
    let mut scene = corona();
    beats(&mut scene, 3.0, &[1000.0; 10]);
    let drawn = lines(&scene.frame(13.5, Motion::Full));
    let angle = |line: &Line| (line.0.1 - 0.5).atan2(line.0.0 - 0.5);
    assert!((angle(&drawn[0]) + FRAC_PI_2).abs() < 1e-9);
    assert!((angle(&drawn[1]) - (-FRAC_PI_2 + TAU / 96.0)).abs() < 1e-9);
    assert!(drawn[0].2 > drawn[9].2, "older lines are fainter");
}

#[test]
fn a_longer_beat_draws_a_longer_line() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[900.0, 1100.0, 900.0, 1100.0]);
    let drawn = lines(&scene.frame(end + 1.0, Motion::Full));
    assert!(length(&drawn[0]) > length(&drawn[1]));
    assert!(length(&drawn[2]) > length(&drawn[3]));
}

#[test]
fn each_beat_pops_the_corona_and_the_pop_fades() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[1000.0; 20]);
    let at_beat = lines(&scene.frame(end, Motion::Full));
    let later = lines(&scene.frame(end + 0.9, Motion::Full));
    assert!(length(&at_beat[0]) > length(&later[0]) + 0.02);
    let much_later = lines(&scene.frame(end + 1.0, Motion::Full));
    assert!((length(&later[0]) - length(&much_later[0])).abs() < 0.001);
}

#[test]
fn the_circle_swells_with_the_in_breath() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[1000.0; 20]);
    scene.push(
        end,
        &[Output::Breath {
            at: end,
            value: 1.0,
        }],
    );
    let inhaled = radius(lines(&scene.frame(end + 0.9, Motion::Full))[0].0);
    scene.push(
        end,
        &[Output::Breath {
            at: end,
            value: -1.0,
        }],
    );
    let exhaled = radius(lines(&scene.frame(end + 0.9, Motion::Full))[0].0);
    assert!(inhaled > exhaled + 0.02);
}

#[test]
fn reduced_motion_has_no_pop_swell_or_ripples() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[1000.0; 20]);
    scene.push(
        end,
        &[Output::Breath {
            at: end,
            value: 1.0,
        }],
    );
    scene.push(
        end,
        &[Output::Movement {
            start: end - 2.0,
            end: end - 1.0,
        }],
    );
    let now = lines(&scene.frame(end, Motion::Reduced));
    let later = lines(&scene.frame(end + 0.9, Motion::Reduced));
    assert_eq!(now, later);
    let seal_rings = full_rings(&scene.frame(end + 0.5, Motion::Reduced));
    assert!(
        seal_rings.iter().all(|&r| r < SEAL_SCALE * 0.5),
        "no ripple rings: {seal_rings:?}"
    );
}

#[test]
fn a_movement_sends_a_ripple_outward() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[1000.0; 20]);
    scene.push(
        end,
        &[Output::Movement {
            start: end - 2.0,
            end: end - 1.0,
        }],
    );
    let outside = |frame: &Drawing| {
        full_rings(frame)
            .into_iter()
            .filter(|&r| r > SEAL_SCALE * BOUNDARY_RADIUS + 0.01)
            .count()
    };
    assert_eq!(outside(&scene.frame(end + 0.5, Motion::Full)), 1);
    assert_eq!(outside(&scene.frame(end + 2.0, Motion::Full)), 0);
}

#[test]
fn when_the_signal_is_lost_the_lines_relax_and_drift() {
    let mut scene = corona();
    let end = beats(
        &mut scene,
        3.0,
        &[900.0, 1100.0, 900.0, 1100.0, 900.0, 1100.0],
    );
    let quiet = lines(&scene.frame(end + 3.0 + 2.5, Motion::Full));
    assert!(quiet.iter().all(|line| (length(line) - 0.012).abs() < 1e-9));
    let later = lines(&scene.frame(end + 3.0 + 12.5, Motion::Full));
    assert_ne!(quiet[0].0, later[0].0, "the corona drifts on its own");
    let mut disconnected = corona();
    let end = beats(&mut disconnected, 3.0, &[900.0, 1100.0, 900.0, 1100.0]);
    disconnected.signal(end + 0.1, false);
    let relaxed = lines(&disconnected.frame(end + 2.2, Motion::Full));
    assert!(
        relaxed
            .iter()
            .all(|line| (length(line) - 0.012).abs() < 1e-9)
    );
}

#[test]
fn the_corona_never_responds_to_being_in_step() {
    let mut plain = corona();
    let end = beats(
        &mut plain,
        3.0,
        &[950.0, 1050.0, 980.0, 1020.0, 1000.0, 990.0],
    );
    let mut in_step = plain.clone();
    in_step.push(end, &[Output::InStep { start: 3.0, end }]);
    in_step.push(
        end,
        &[Output::Swing {
            start: 3.0,
            end,
            bpm: 12.0,
        }],
    );
    for now in [end, end + 0.1, end + 0.5] {
        let a = plain.frame(now, Motion::Full);
        let b = in_step.frame(now, Motion::Full);
        assert_eq!(lines(&a), lines(&b));
        assert_eq!(bands(&a), bands(&b));
    }
}

#[test]
fn the_seal_writes_itself_one_breath_at_a_time() {
    let mut scene = corona();
    beats(&mut scene, 3.0, &[1000.0; 20]);
    scene.push(
        30.0,
        &[Output::BreathEvent {
            at: 30.0,
            kind: BreathKind::Inhale,
        }],
    );
    let open = scene.seal_so_far(32.0);
    assert_eq!((open.marks[0].start, open.marks[0].end), (30.0, 32.0));
    let longer = scene.seal_so_far(33.0);
    assert_eq!(longer.marks[0].end, 33.0);
    scene.push(
        34.0,
        &[Output::BreathEvent {
            at: 33.5,
            kind: BreathKind::Exhale,
        }],
    );
    assert_eq!(scene.seal_so_far(36.0).marks[0].end, 33.5);
    assert!(scene.seal_so_far(36.0).settling.is_none());
}

#[test]
fn frames_are_deterministic() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[950.0, 1050.0, 980.0]);
    assert_eq!(
        scene.frame(end + 0.05, Motion::Full),
        scene.frame(end + 0.05, Motion::Full)
    );
}

fn finished() -> (SceneState, Seal) {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[1000.0; 30]);
    scene.bell(end, BellStrike::Closing);
    let mut input = meta();
    input.duration = end;
    input.heart_rate = vec![(10.0, 60.0), (20.0, 61.0)];
    input.settling = Some(20.0);
    (scene, Seal::build(&input))
}

fn settling_lines(drawing: &Drawing) -> usize {
    drawing
        .shapes
        .iter()
        .filter(|s| matches!(s, Shape::Line { width, .. } if (width - 1.0 / 300.0 * SEAL_SCALE).abs() < 1e-6 || (width - 1.0 / 300.0).abs() < 1e-6))
        .count()
}

#[test]
fn the_corona_reveal_fades_the_lines_then_stamps_the_settling_line() {
    let (scene, seal) = finished();
    let Reveal::Drawing(start) = scene.reveal(&seal, 0.1, Motion::Full) else {
        panic!("the corona reveal is a drawing")
    };
    assert!(!lines(&start).is_empty());
    assert_eq!(settling_lines(&start), 0);
    let Reveal::Drawing(stamping) = scene.reveal(&seal, 1.9, Motion::Full) else {
        panic!("the corona reveal is a drawing")
    };
    assert!(lines(&stamping).is_empty());
    assert_eq!(settling_lines(&stamping), 1);
}

#[test]
fn the_corona_reveal_ends_on_the_finished_seal_at_full_size() {
    let (scene, seal) = finished();
    let total = scene.reveal_secs(Motion::Full);
    assert!((total - 3.1).abs() < 1e-9);
    assert_eq!(
        scene.reveal(&seal, total, Motion::Full),
        Reveal::Drawing(seal.drawing())
    );
}

#[test]
fn the_darkroom_reveal_develops_the_seal_over_eight_seconds() {
    let mut scene = SceneState::new(SceneKind::Darkroom, meta());
    scene.bell(0.0, BellStrike::Opening);
    let (_, seal) = finished();
    assert_eq!(scene.reveal_secs(Motion::Full), 8.0);
    assert_eq!(
        scene.reveal(&seal, 4.0, Motion::Full),
        Reveal::Develop {
            seal: seal.drawing(),
            t: 0.5
        }
    );
    assert_eq!(scene.frame(30.0, Motion::Full), Drawing::default());
}

#[test]
fn reduced_motion_reveals_the_seal_at_once() {
    let (scene, seal) = finished();
    assert_eq!(scene.reveal_secs(Motion::Reduced), 0.0);
    assert_eq!(
        scene.reveal(&seal, 0.0, Motion::Reduced),
        Reveal::Drawing(seal.drawing())
    );
    let darkroom = SceneState::new(SceneKind::Darkroom, meta());
    assert_eq!(
        darkroom.reveal(&seal, 0.0, Motion::Reduced),
        Reveal::Develop {
            seal: seal.drawing(),
            t: 1.0
        }
    );
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test scene`
Expected: FAIL to compile, because `pulse_core::scene` doesn't exist yet.

- [ ] **Step 3: Write the scenes and register them**

**File:** `crates/pulse-core/src/scene.rs`
```rust
//! What the screen shows during a sit and at its closing bell. The Corona scene
//! moves with the heart around a seal that writes itself; the Darkroom scene's
//! reveal develops the finished seal. Nothing here signals a "good" state.

use std::collections::VecDeque;
use std::f64::consts::{FRAC_PI_2, TAU};

use crate::analysis::Output;
use crate::draw::{Drawing, Shape, point_at};
use crate::seal::{BOUNDARY_RADIUS, Seal, SealInput};

pub const SEAL_SCALE: f64 = 0.64;
const LINES: usize = 96;
const LINE_WIDTH: f64 = 1.5 / 400.0;
const MIN_LINE: f64 = 0.012;
const LINE_REACH: f64 = 0.055;
const MIN_SPREAD_MS: f64 = 25.0;
const POP: f64 = 0.025;
const POP_SECS: f64 = 0.16;
const SWELL: f64 = 0.022;
const OPENING_SECS: f64 = 2.5;
const MOVEMENT_RIPPLE_SECS: f64 = 1.6;
const CLOSING_RIPPLE_SECS: f64 = 2.0;
const QUIET_AFTER_SECS: f64 = 3.0;
const RELAX_SECS: f64 = 2.0;
const DRIFT_PER_SEC: f64 = 0.6 * TAU / 360.0;
const FADE_SECS: f64 = 1.5;
const SETTLE_SECS: f64 = 0.6;
const GROW_SECS: f64 = 1.0;
const DEVELOP_SECS: f64 = 8.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SceneKind {
    Corona,
    Darkroom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Motion {
    Full,
    Reduced,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BellStrike {
    Opening,
    Closing,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Reveal {
    Drawing(Drawing),
    Develop { seal: Drawing, t: f64 },
}

#[derive(Debug, Clone)]
pub struct SceneState {
    kind: SceneKind,
    input: SealInput,
    beats: VecDeque<f64>,
    last_raw_beat: Option<f64>,
    breath: Option<f64>,
    movement_ripples: Vec<f64>,
    opened_at: Option<f64>,
    closed_at: Option<f64>,
    disconnected_at: Option<f64>,
}

impl SceneState {
    pub fn new(kind: SceneKind, meta: SealInput) -> SceneState {
        SceneState {
            kind,
            input: meta,
            beats: VecDeque::new(),
            last_raw_beat: None,
            breath: None,
            movement_ripples: Vec::new(),
            opened_at: None,
            closed_at: None,
            disconnected_at: None,
        }
    }

    pub fn kind(&self) -> SceneKind {
        self.kind
    }

    pub fn push(&mut self, at: f64, outputs: &[Output]) {
        self.input.duration = self.input.duration.max(at);
        for output in outputs {
            self.input.push(output);
            match *output {
                Output::Beat { rr_ms, .. } => {
                    self.beats.push_back(rr_ms);
                    if self.beats.len() > LINES {
                        self.beats.pop_front();
                    }
                }
                Output::Breath { value, .. } => self.breath = Some(value),
                Output::Movement { .. } => self.movement_ripples.push(at),
                _ => {}
            }
        }
    }

    pub fn raw_beat(&mut self, at: f64) {
        self.last_raw_beat = Some(at);
    }

    pub fn bell(&mut self, at: f64, strike: BellStrike) {
        match strike {
            BellStrike::Opening => self.opened_at = Some(at),
            BellStrike::Closing => self.closed_at = Some(at),
        }
    }

    pub fn signal(&mut self, at: f64, live: bool) {
        self.disconnected_at = if live { None } else { Some(at) };
    }

    pub fn seal_so_far(&self, now: f64) -> Seal {
        let mut input = self.input.clone();
        input.duration = input.duration.max(now);
        input.open_at = Some(now);
        input.settling = None;
        Seal::build(&input)
    }

    pub fn frame(&self, now: f64, motion: Motion) -> Drawing {
        if self.kind == SceneKind::Darkroom {
            return Drawing::default();
        }
        let Some(opened) = self.opened_at else {
            return Drawing {
                shapes: vec![faint_circle()],
                wobble: None,
            };
        };
        let age = now - opened;
        if age < OPENING_SECS {
            let shapes = if motion == Motion::Full {
                vec![ripple(
                    SEAL_SCALE * BOUNDARY_RADIUS * (age / OPENING_SECS).max(0.0),
                    0.5,
                    1.5,
                )]
            } else {
                vec![faint_circle()]
            };
            return Drawing {
                shapes,
                wobble: None,
            };
        }
        let mut drawing = self.seal_so_far(now).drawing().scaled(SEAL_SCALE);
        drawing.shapes.extend(self.corona(now, motion));
        drawing
    }

    pub fn reveal_secs(&self, motion: Motion) -> f64 {
        match (motion, self.kind) {
            (Motion::Reduced, _) => 0.0,
            (Motion::Full, SceneKind::Corona) => FADE_SECS + SETTLE_SECS + GROW_SECS,
            (Motion::Full, SceneKind::Darkroom) => DEVELOP_SECS,
        }
    }

    pub fn reveal(&self, seal: &Seal, t: f64, motion: Motion) -> Reveal {
        if self.kind == SceneKind::Darkroom {
            let progress = if motion == Motion::Reduced {
                1.0
            } else {
                (t / DEVELOP_SECS).clamp(0.0, 1.0)
            };
            return Reveal::Develop {
                seal: seal.drawing(),
                t: progress,
            };
        }
        if t >= self.reveal_secs(motion) {
            return Reveal::Drawing(seal.drawing());
        }
        let settled = ((t - FADE_SECS) / SETTLE_SECS).clamp(0.0, 1.0);
        let grown = ease(((t - FADE_SECS - SETTLE_SECS) / GROW_SECS).clamp(0.0, 1.0));
        let scale = SEAL_SCALE + (1.0 - SEAL_SCALE) * grown;
        let mut drawing = seal.drawing_partial(settled).scaled(scale);
        let ended = self.closed_at.unwrap_or(self.input.duration);
        let fade = 1.0 - (t / FADE_SECS).clamp(0.0, 1.0);
        if fade > 0.0 {
            let corona = Drawing {
                shapes: self.corona(ended, Motion::Reduced),
                wobble: None,
            };
            drawing.shapes.extend(corona.faded(fade).shapes);
        }
        if t < CLOSING_RIPPLE_SECS {
            let q = t / CLOSING_RIPPLE_SECS;
            drawing.shapes.push(ripple(
                self.base(0.5) + 0.25 * q,
                0.55 * (1.0 - q),
                2.0 * (1.0 - q) + 0.4,
            ));
        }
        Reveal::Drawing(drawing)
    }

    fn base(&self, swell: f64) -> f64 {
        SEAL_SCALE * BOUNDARY_RADIUS + 0.03 + SWELL * swell
    }

    fn corona(&self, now: f64, motion: Motion) -> Vec<Shape> {
        let full = motion == Motion::Full;
        let swell = match (full, self.breath) {
            (true, Some(value)) => (value.clamp(-1.0, 1.0) + 1.0) / 2.0,
            _ => 0.5,
        };
        let lost_since = self.lost_since(now);
        let relax = lost_since.map_or(0.0, |since| ((now - since) / RELAX_SECS).clamp(0.0, 1.0));
        let pop = match (full, self.last_raw_beat, lost_since) {
            (true, Some(beat), None) if now >= beat => (-(now - beat) / POP_SECS).exp(),
            _ => 0.0,
        };
        let drift = match (full, lost_since) {
            (true, Some(since)) => (now - since).max(0.0) * DRIFT_PER_SEC,
            _ => 0.0,
        };
        let base = self.base(swell);
        let mut shapes = vec![Shape::Band {
            inner: base - 0.04,
            outer: base + 0.12,
            alpha: 0.05 + 0.09 * swell + 0.08 * pop,
        }];
        let count = self.beats.len();
        if count > 0 {
            let mean = self.beats.iter().sum::<f64>() / count as f64;
            let spread = self
                .beats
                .iter()
                .map(|rr| (rr - mean).abs())
                .fold(MIN_SPREAD_MS, f64::max);
            for (i, rr) in self.beats.iter().rev().enumerate() {
                let age = i as f64 / LINES as f64;
                let d = (rr - mean) / spread;
                let reach = MIN_LINE + LINE_REACH * (0.5 + 0.5 * d);
                let length = reach * (1.0 - relax) + MIN_LINE * relax + POP * pop * (1.0 - age);
                let angle = -FRAC_PI_2 + i as f64 * TAU / LINES as f64 + drift;
                shapes.push(Shape::Line {
                    from: point_at(base, angle),
                    to: point_at(base + length, angle),
                    width: LINE_WIDTH,
                    alpha: 0.22 + 0.55 * (1.0 - age),
                });
            }
        }
        if full {
            for &at in &self.movement_ripples {
                let q = (now - at) / MOVEMENT_RIPPLE_SECS;
                if (0.0..1.0).contains(&q) {
                    shapes.push(ripple(
                        base + 0.22 * q,
                        0.5 * (1.0 - q),
                        2.0 * (1.0 - q) + 0.4,
                    ));
                }
            }
        }
        shapes
    }

    fn lost_since(&self, now: f64) -> Option<f64> {
        if let Some(at) = self.disconnected_at {
            return Some(at);
        }
        let quiet_from =
            self.last_raw_beat.unwrap_or(self.opened_at.unwrap_or(0.0)) + QUIET_AFTER_SECS;
        (now > quiet_from).then_some(quiet_from)
    }
}

fn faint_circle() -> Shape {
    Shape::Arc {
        radius: SEAL_SCALE * BOUNDARY_RADIUS,
        start: 0.0,
        end: TAU,
        width: 1.0 / 400.0,
        alpha: 0.25,
    }
}

fn ripple(radius: f64, alpha: f64, width_px: f64) -> Shape {
    Shape::Arc {
        radius,
        start: 0.0,
        end: TAU,
        width: width_px / 400.0,
        alpha,
    }
}

fn ease(x: f64) -> f64 {
    x * x * (3.0 - 2.0 * x)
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
pub mod scene;
pub mod seal;
pub mod session;
pub mod sim;
pub mod sit;
```

- [ ] **Step 4: Run the tests**

Run: `cargo test -p pilgrim-pulse-core --test scene`
Expected: PASS (17 tests).

- [ ] **Step 5: Check the wasm build, format, lint, commit**

```bash
cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core/src/scene.rs crates/pulse-core/src/lib.rs crates/pulse-core/tests/scene.rs
git commit -m "Animate the Corona scene and the reveals

The corona's 96 lines carry the wave of the heart around a seal that
writes itself; the opening bell draws its boundary and the closing bell
stamps it. Darkroom's reveal develops the seal. Nothing in the corona
changes to signal a good state.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5: Reference images

**Files:**
- Create: `crates/pulse-core/tests/references.rs`, `crates/pulse-core/tests/references/*.ppm` (generated)

**Interfaces:**
- Consumes: `analyze`, `Output` (Task 1); `ink_map`, `Surface` (Task 2); `palette`, `Seal`, `SealInput` (Task 3); `SceneState`, `SceneKind`, `BellStrike`, `Motion` (Task 4); `sim::simulated_session`.

- [ ] **Step 1: Write the failing test**

Three seals (a 20-minute morning zazen, a 12-minute evening breath sit, an hour before dawn) and one corona frame six minutes into a sit, each 128×128, compared with committed PPM files within a channel difference of 2 on at least 99.5% of pixels.

**File:** `crates/pulse-core/tests/references.rs`
```rust
//! Seals and a corona frame for simulated sits, compared with committed reference
//! images. Run with `PULSE_UPDATE_REFERENCES=1` to rewrite them, then look at them.

use std::path::PathBuf;

use pulse_core::analysis::{Output, analyze};
use pulse_core::palette::{Theme, paper, practice_ink};
use pulse_core::raster::{Surface, ink_map};
use pulse_core::scene::{BellStrike, Motion, SceneKind, SceneState};
use pulse_core::seal::{Seal, SealInput};
use pulse_core::sim::simulated_session;

const SIZE: usize = 128;
const CHANNEL_TOLERANCE: i32 = 2;
const PIXEL_TOLERANCE: f64 = 0.005;

fn seal_image(seed: u64, minutes: f64, started_at: &str, practice: &str) -> Surface {
    let session = simulated_session(seed, minutes * 60.0, started_at, started_at, practice);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analyze(&session)));
    ink_map(&seal.drawing(), SIZE, SIZE)
        .paint(practice_ink(practice, Theme::Dark), paper(Theme::Dark))
}

fn output_time(output: &Output) -> f64 {
    match *output {
        Output::Beat { at, .. }
        | Output::HeartRate { at, .. }
        | Output::Rmssd { at, .. }
        | Output::Breath { at, .. }
        | Output::BreathEvent { at, .. } => at,
        Output::LowSignal { end, .. }
        | Output::Movement { end, .. }
        | Output::Swing { end, .. }
        | Output::InStep { end, .. }
        | Output::Gap { end, .. } => end,
    }
}

fn corona_image(seed: u64, at: f64) -> Surface {
    let started_at = "2026-12-17T06:40:00+09:00";
    let session = simulated_session(seed, 1200.0, started_at, started_at, "zazen");
    let mut scene = SceneState::new(
        SceneKind::Corona,
        SealInput::new(&session.id, started_at, "zazen"),
    );
    scene.bell(0.0, BellStrike::Opening);
    for output in analyze(&session).outputs {
        let time = output_time(&output);
        if time > at {
            continue;
        }
        if let Output::Beat { at, .. } = output {
            scene.raw_beat(at);
        }
        scene.push(time, &[output]);
    }
    ink_map(&scene.frame(at, Motion::Full), SIZE, SIZE)
        .paint(practice_ink("zazen", Theme::Dark), paper(Theme::Dark))
}

fn reference_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests/references")
        .join(format!("{name}.ppm"))
}

fn write_ppm(path: &PathBuf, surface: &Surface) {
    let mut bytes = format!("P6\n{} {}\n255\n", surface.width, surface.height).into_bytes();
    for pixel in surface.rgba.chunks(4) {
        bytes.extend_from_slice(&pixel[..3]);
    }
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, bytes).unwrap();
}

fn read_ppm(path: &PathBuf) -> Option<(usize, usize, Vec<u8>)> {
    let bytes = std::fs::read(path).ok()?;
    let mut fields = Vec::new();
    let mut i = 0;
    while fields.len() < 4 {
        while bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        let start = i;
        while !bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        fields.push(String::from_utf8(bytes[start..i].to_vec()).ok()?);
    }
    if fields[0] != "P6" || fields[3] != "255" {
        return None;
    }
    let (width, height) = (fields[1].parse().ok()?, fields[2].parse().ok()?);
    Some((width, height, bytes[i + 1..].to_vec()))
}

fn check(name: &str, surface: &Surface) {
    let path = reference_path(name);
    if std::env::var_os("PULSE_UPDATE_REFERENCES").is_some() {
        write_ppm(&path, surface);
        return;
    }
    let (width, height, rgb) = read_ppm(&path).unwrap_or_else(|| {
        panic!(
            "no reference image at {}; run with PULSE_UPDATE_REFERENCES=1 and look at it",
            path.display()
        )
    });
    assert_eq!(
        (width, height),
        (surface.width, surface.height),
        "{name}: size"
    );
    let differing = surface
        .rgba
        .chunks(4)
        .zip(rgb.chunks(3))
        .filter(|(actual, expected)| {
            (0..3)
                .any(|c| (i32::from(actual[c]) - i32::from(expected[c])).abs() > CHANNEL_TOLERANCE)
        })
        .count();
    let allowed = (PIXEL_TOLERANCE * (width * height) as f64) as usize;
    assert!(
        differing <= allowed,
        "{name}: {differing} pixels differ (allowed {allowed})"
    );
}

#[test]
fn seal_of_a_twenty_minute_morning_zazen() {
    check(
        "seal-zazen-20min-0640",
        &seal_image(7, 20.0, "2026-12-17T06:40:00+09:00", "zazen"),
    );
}

#[test]
fn seal_of_a_short_evening_breath_sit() {
    check(
        "seal-breath-12min-2110",
        &seal_image(11, 12.0, "2026-12-17T21:10:00+09:00", "breath"),
    );
}

#[test]
fn seal_of_an_hour_before_dawn() {
    check(
        "seal-zazen-60min-0530",
        &seal_image(17, 60.0, "2026-12-17T05:30:00+09:00", "zazen"),
    );
}

#[test]
fn corona_six_minutes_into_a_sit() {
    check("corona-zazen-400s", &corona_image(7, 400.0));
}

#[test]
fn images_render_identically_twice() {
    assert_eq!(
        seal_image(7, 20.0, "2026-12-17T06:40:00+09:00", "zazen"),
        seal_image(7, 20.0, "2026-12-17T06:40:00+09:00", "zazen")
    );
    assert_eq!(corona_image(7, 400.0), corona_image(7, 400.0));
}
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cargo test -p pilgrim-pulse-core --test references`
Expected: FAIL: four tests panic with "no reference image at …; run with PULSE_UPDATE_REFERENCES=1 and look at it"; `images_render_identically_twice` passes.

- [ ] **Step 3: Generate the reference images**

Run: `PULSE_UPDATE_REFERENCES=1 cargo test -p pilgrim-pulse-core --test references`
Expected: PASS (5 tests), and four `.ppm` files under `crates/pulse-core/tests/references/`.

- [ ] **Step 4: Look at them before trusting them**

Run: `for f in crates/pulse-core/tests/references/*.ppm; do sips -s format png "$f" --out "${TMPDIR:-/tmp}/$(basename "$f" .ppm).png"; done` and open the PNGs.
Expected: the 20-minute seal has four rings, heaviest outside, its boundary gap near seven o'clock, and a settling line crossing out; the 12-minute seal is teal with its gap near nine o'clock; the hour seal has twelve tight rings; the corona frame shows lines and a soft glow around a seal two rings in.

- [ ] **Step 5: Run the test against the committed images**

Run: `cargo test -p pilgrim-pulse-core --test references`
Expected: PASS (5 tests).

- [ ] **Step 6: Format, lint, commit**

```bash
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core/tests/references.rs crates/pulse-core/tests/references
git commit -m "Pin the seal and the corona with reference images

Seeded simulated sits only, so no recorded heart data is committed.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 6: Pictures in the terminal

**Files:**
- Create: `src/term/mod.rs`, `src/term/caps.rs`, `src/term/kitty.rs`, `src/term/iterm.rs`, `src/term/braille.rs`
- Modify: `src/lib.rs`
- Test: `tests/term.rs`

**Interfaces:**
- Consumes: `Rgb`, `Drawing` (Task 2); `Surface`, `InkMap`, `ink_map` (Task 2).
- Produces (`pulse::term::caps`): `Graphics::{Kitty, ITerm2, Braille}`, `ColorDepth::{Truecolor, Ansi256, Ansi16, None}`, `Caps { graphics, color, reduce_motion }` with `Caps::detect(&impl Env)`, `Env`, `SystemEnv`, `MapEnv::new(&[(&str, &str)])`.
- Produces (`pulse::term`): `LIVE_EDGE` (320), `STILL_EDGE` (512), `Region { col, row, cols, rows }`, `Placement::{InPlace, Inline}`, `square(width, height, reserved_rows) -> Region`, `pixel_size(Graphics, cols, rows, max_edge) -> (usize, usize)`, `ink(&Drawing, &Caps, cols, rows, max_edge) -> InkMap`, `picture(&Caps, &Surface, paper, Region, Placement) -> String`, `move_to(col, row) -> String`, `base64(&[u8]) -> String`; `kitty::{image(&Surface, cols, rows, in_place) -> String, clear() -> &str}`; `iterm::{image(&Surface, cols, rows) -> String, bmp(&Surface) -> Vec<u8>}`; `braille::lines(&Surface, paper, ColorDepth) -> Vec<String>`.

- [ ] **Step 1: Write the failing tests**

**File:** `tests/term.rs`
```rust
use pulse::term::caps::{Caps, ColorDepth, Graphics, MapEnv};
use pulse::term::{Placement, Region, base64, braille, iterm, kitty, picture, pixel_size, square};
use pulse_core::draw::Rgb;
use pulse_core::raster::Surface;

const PAPER: Rgb = Rgb(18, 22, 29);

fn caps(pairs: &[(&str, &str)]) -> Caps {
    Caps::detect(&MapEnv::new(pairs))
}

fn surface(width: usize, height: usize, lit: &[(usize, usize)]) -> Surface {
    let mut s = Surface::filled(width, height, PAPER);
    for &(x, y) in lit {
        let i = (y * width + x) * 4;
        s.rgba[i..i + 4].copy_from_slice(&[200, 168, 122, 255]);
    }
    s
}

#[test]
fn kitty_ghostty_and_wezterm_get_kitty_graphics() {
    for env in [
        vec![("TERM", "xterm-kitty")],
        vec![("KITTY_WINDOW_ID", "1")],
        vec![("TERM", "xterm-ghostty")],
        vec![("TERM_PROGRAM", "ghostty")],
        vec![("GHOSTTY_RESOURCES_DIR", "/usr/share/ghostty")],
        vec![("TERM_PROGRAM", "WezTerm")],
    ] {
        assert_eq!(caps(&env).graphics, Graphics::Kitty, "{env:?}");
    }
}

#[test]
fn iterm_gets_inline_images_and_everything_else_braille() {
    assert_eq!(
        caps(&[("TERM_PROGRAM", "iTerm.app")]).graphics,
        Graphics::ITerm2
    );
    assert_eq!(
        caps(&[
            ("TERM", "xterm-256color"),
            ("TERM_PROGRAM", "Apple_Terminal")
        ])
        .graphics,
        Graphics::Braille
    );
}

#[test]
fn color_depth_follows_the_environment() {
    assert_eq!(
        caps(&[("TERM", "xterm-256color"), ("COLORTERM", "truecolor")]).color,
        ColorDepth::Truecolor
    );
    assert_eq!(
        caps(&[("TERM", "xterm-256color")]).color,
        ColorDepth::Ansi256
    );
    assert_eq!(caps(&[("TERM", "xterm")]).color, ColorDepth::Ansi16);
    assert_eq!(caps(&[("TERM", "dumb")]).color, ColorDepth::None);
    assert_eq!(
        caps(&[("TERM", "xterm-256color"), ("NO_COLOR", "1")]).color,
        ColorDepth::None
    );
}

#[test]
fn reduce_motion_is_read_from_the_environment() {
    assert!(caps(&[("REDUCE_MOTION", "1")]).reduce_motion);
    assert!(!caps(&[("REDUCE_MOTION", "0")]).reduce_motion);
    assert!(!caps(&[]).reduce_motion);
}

#[test]
fn base64_matches_the_standard_vectors() {
    for (input, expected) in [
        ("", ""),
        ("f", "Zg=="),
        ("fo", "Zm8="),
        ("foo", "Zm9v"),
        ("foobar", "Zm9vYmFy"),
    ] {
        assert_eq!(base64(input.as_bytes()), expected);
    }
}

#[test]
fn kitty_sends_the_pixels_in_chunks_of_at_most_4096() {
    let image = surface(64, 64, &[(3, 3)]);
    let escapes = kitty::image(&image, 20, 10, true);
    let chunks: Vec<&str> = escapes.split("\x1b\\").filter(|c| !c.is_empty()).collect();
    assert!(chunks.len() > 1);
    let first = chunks[0];
    assert!(
        first.starts_with("\x1b_Ga=T,f=32,s=64,v=64,c=20,r=10,i=1,p=1,C=1,q=2,m=1;"),
        "{first}"
    );
    let mut payload = String::new();
    for (i, chunk) in chunks.iter().enumerate() {
        let (keys, data) = chunk.split_once(';').unwrap();
        let last = i == chunks.len() - 1;
        assert!(keys.ends_with(if last { "m=0" } else { "m=1" }), "{keys}");
        assert!(data.len() <= 4096);
        payload.push_str(data);
    }
    assert_eq!(payload, base64(&image.rgba));
}

#[test]
fn kitty_inline_images_carry_no_placement_ids() {
    let escapes = kitty::image(&surface(4, 4, &[]), 2, 1, false);
    assert!(escapes.starts_with("\x1b_Ga=T,f=32,s=4,v=4,c=2,r=1,q=2,m=0;"));
}

#[test]
fn iterm_gets_a_bottom_up_bgr_bitmap() {
    let mut image = surface(3, 2, &[]);
    image.rgba[0..4].copy_from_slice(&[1, 2, 3, 255]);
    image.rgba[12..16].copy_from_slice(&[4, 5, 6, 255]);
    let file = iterm::bmp(&image);
    let row_bytes = 12;
    assert_eq!(&file[0..2], b"BM");
    assert_eq!(
        u32::from_le_bytes(file[2..6].try_into().unwrap()) as usize,
        54 + 2 * row_bytes
    );
    assert_eq!(u32::from_le_bytes(file[10..14].try_into().unwrap()), 54);
    assert_eq!(i32::from_le_bytes(file[18..22].try_into().unwrap()), 3);
    assert_eq!(i32::from_le_bytes(file[22..26].try_into().unwrap()), 2);
    assert_eq!(u16::from_le_bytes(file[28..30].try_into().unwrap()), 24);
    assert_eq!(
        &file[54..57],
        &[6, 5, 4],
        "the bottom row comes first, blue first"
    );
    assert_eq!(&file[54 + row_bytes..54 + row_bytes + 3], &[3, 2, 1]);
    assert_eq!(file.len(), 54 + 2 * row_bytes);
    let escape = iterm::image(&image, 6, 3);
    assert!(
        escape
            .starts_with("\x1b]1337;File=inline=1;size=78;width=6;height=3;preserveAspectRatio=1:")
    );
    assert!(escape.ends_with('\x07'));
}

#[test]
fn braille_dots_follow_the_unicode_order() {
    let plain = |lit: &[(usize, usize)]| {
        braille::lines(&surface(2, 4, lit), PAPER, ColorDepth::None)[0].clone()
    };
    assert_eq!(plain(&[]), " ");
    assert_eq!(plain(&[(0, 0)]), "\u{2801}");
    assert_eq!(plain(&[(0, 3)]), "\u{2840}");
    assert_eq!(plain(&[(1, 0)]), "\u{2808}");
    assert_eq!(plain(&[(1, 3)]), "\u{2880}");
    let all: Vec<(usize, usize)> = (0..2).flat_map(|x| (0..4).map(move |y| (x, y))).collect();
    assert_eq!(plain(&all), "\u{28FF}");
}

#[test]
fn braille_colors_the_dots_by_their_ink() {
    let lines = braille::lines(&surface(4, 4, &[(0, 0)]), PAPER, ColorDepth::Truecolor);
    assert_eq!(
        lines[0],
        "\x1b[48;2;18;22;29m\x1b[38;2;200;168;122m\u{2801} \x1b[0m"
    );
    let lines = braille::lines(&surface(2, 4, &[(0, 0)]), PAPER, ColorDepth::Ansi256);
    assert!(lines[0].contains("\x1b[38;5;"));
}

#[test]
fn a_faint_glow_under_bright_ink_stays_dark() {
    let mut image = surface(4, 4, &[(0, 0)]);
    image.rgba[8..12].copy_from_slice(&[70, 60, 50, 255]);
    assert_eq!(
        braille::lines(&image, PAPER, ColorDepth::None)[0],
        "\u{2801} "
    );
}

#[test]
fn faint_ink_stays_dark_in_braille() {
    let mut image = surface(2, 4, &[]);
    image.rgba[0..4].copy_from_slice(&[40, 44, 50, 255]);
    assert_eq!(braille::lines(&image, PAPER, ColorDepth::None)[0], " ");
}

#[test]
fn the_square_fits_above_the_caption() {
    assert_eq!(
        square(80, 24, 2),
        Region {
            col: 18,
            row: 0,
            cols: 44,
            rows: 22
        }
    );
    assert_eq!(
        square(40, 50, 2),
        Region {
            col: 0,
            row: 14,
            cols: 40,
            rows: 20
        }
    );
    assert_eq!(
        square(1, 1, 5),
        Region {
            col: 0,
            row: 0,
            cols: 2,
            rows: 1
        }
    );
}

#[test]
fn pixel_sizes_suit_the_protocol() {
    assert_eq!(pixel_size(Graphics::Braille, 44, 22, 320), (88, 88));
    assert_eq!(pixel_size(Graphics::Kitty, 44, 22, 320), (308, 308));
    assert_eq!(pixel_size(Graphics::Kitty, 10, 5, 320), (100, 100));
    assert_eq!(pixel_size(Graphics::ITerm2, 100, 10, 512), (500, 100));
}

#[test]
fn a_braille_picture_in_place_moves_to_each_row() {
    let caps = Caps {
        graphics: Graphics::Braille,
        color: ColorDepth::None,
        reduce_motion: false,
    };
    let region = Region {
        col: 5,
        row: 2,
        cols: 1,
        rows: 2,
    };
    let escapes = picture(
        &caps,
        &surface(2, 8, &[(0, 0), (0, 4)]),
        PAPER,
        region,
        Placement::InPlace,
    );
    assert_eq!(escapes, "\x1b[3;6H\u{2801}\x1b[4;6H\u{2801}");
    let inline = picture(
        &caps,
        &surface(2, 8, &[(0, 0), (0, 4)]),
        PAPER,
        region,
        Placement::Inline,
    );
    assert_eq!(inline, "\u{2801}\r\n\u{2801}\r\n");
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test term`
Expected: FAIL to compile, because `pulse::term` doesn't exist yet.

- [ ] **Step 3: Write the terminal module and register it**

**File:** `src/term/caps.rs`
```rust
//! What the terminal can show, read from an injected environment so detection
//! is testable without touching the real one. Ported from meditate-cli.

use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Graphics {
    Kitty,
    ITerm2,
    Braille,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ColorDepth {
    Truecolor,
    Ansi256,
    Ansi16,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Caps {
    pub graphics: Graphics,
    pub color: ColorDepth,
    pub reduce_motion: bool,
}

pub trait Env {
    fn get(&self, key: &str) -> Option<String>;

    fn has(&self, key: &str) -> bool {
        self.get(key).is_some()
    }
}

pub struct SystemEnv;

impl Env for SystemEnv {
    fn get(&self, key: &str) -> Option<String> {
        std::env::var(key).ok()
    }
}

#[derive(Default)]
pub struct MapEnv(HashMap<String, String>);

impl MapEnv {
    pub fn new(pairs: &[(&str, &str)]) -> MapEnv {
        MapEnv(
            pairs
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
        )
    }
}

impl Env for MapEnv {
    fn get(&self, key: &str) -> Option<String> {
        self.0.get(key).cloned()
    }
}

impl Caps {
    pub fn detect(env: &impl Env) -> Caps {
        Caps {
            graphics: graphics(env),
            color: color(env),
            reduce_motion: matches!(env.get("REDUCE_MOTION").as_deref(), Some(v) if !v.is_empty() && v != "0"),
        }
    }
}

fn graphics(env: &impl Env) -> Graphics {
    let term = env.get("TERM").unwrap_or_default();
    let program = env.get("TERM_PROGRAM").unwrap_or_default();
    if env.has("KITTY_WINDOW_ID")
        || term == "xterm-kitty"
        || term == "xterm-ghostty"
        || env.has("GHOSTTY_RESOURCES_DIR")
        || program == "ghostty"
        || program == "WezTerm"
    {
        Graphics::Kitty
    } else if program == "iTerm.app" {
        Graphics::ITerm2
    } else {
        Graphics::Braille
    }
}

fn color(env: &impl Env) -> ColorDepth {
    if env.has("NO_COLOR") {
        return ColorDepth::None;
    }
    let term = env.get("TERM").unwrap_or_default();
    if term.is_empty() || term == "dumb" {
        return ColorDepth::None;
    }
    if matches!(env.get("COLORTERM").as_deref(), Some("truecolor" | "24bit")) {
        return ColorDepth::Truecolor;
    }
    if term.contains("256color") {
        return ColorDepth::Ansi256;
    }
    ColorDepth::Ansi16
}
```

**File:** `src/term/kitty.rs`
```rust
//! The kitty graphics protocol (kitty, Ghostty, WezTerm): raw RGBA, base64, in
//! chunks of at most 4096 bytes.

use pulse_core::raster::Surface;

use super::base64;

const CHUNK: usize = 4096;

pub fn image(surface: &Surface, cols: u16, rows: u16, in_place: bool) -> String {
    let placement = if in_place { ",i=1,p=1,C=1" } else { "" };
    let keys = format!(
        "a=T,f=32,s={},v={},c={cols},r={rows}{placement},q=2",
        surface.width, surface.height
    );
    let payload = base64(&surface.rgba);
    let bytes = payload.as_bytes();
    let mut out = String::new();
    let mut start = 0;
    loop {
        let end = (start + CHUNK).min(bytes.len());
        let more = u8::from(end < bytes.len());
        let chunk = &payload[start..end];
        if start == 0 {
            out.push_str(&format!("\x1b_G{keys},m={more};{chunk}\x1b\\"));
        } else {
            out.push_str(&format!("\x1b_Gm={more};{chunk}\x1b\\"));
        }
        if end == bytes.len() {
            return out;
        }
        start = end;
    }
}

pub fn clear() -> &'static str {
    "\x1b_Ga=d,d=a,q=2\x1b\\"
}
```

**File:** `src/term/iterm.rs`
```rust
//! iTerm2 inline images. iTerm2 wants an image file, so the pixels go out as a
//! 24-bit BMP, which needs no compression library.

use pulse_core::raster::Surface;

use super::base64;

pub fn image(surface: &Surface, cols: u16, rows: u16) -> String {
    let file = bmp(surface);
    format!(
        "\x1b]1337;File=inline=1;size={};width={cols};height={rows};preserveAspectRatio=1:{}\x07",
        file.len(),
        base64(&file)
    )
}

pub fn bmp(surface: &Surface) -> Vec<u8> {
    let row_bytes = (surface.width * 3).div_ceil(4) * 4;
    let pixels = row_bytes * surface.height;
    let mut out = Vec::with_capacity(54 + pixels);
    out.extend_from_slice(b"BM");
    out.extend_from_slice(&((54 + pixels) as u32).to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&54u32.to_le_bytes());
    out.extend_from_slice(&40u32.to_le_bytes());
    out.extend_from_slice(&(surface.width as i32).to_le_bytes());
    out.extend_from_slice(&(surface.height as i32).to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&24u16.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&(pixels as u32).to_le_bytes());
    out.extend_from_slice(&2835u32.to_le_bytes());
    out.extend_from_slice(&2835u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    for y in (0..surface.height).rev() {
        for x in 0..surface.width {
            let [r, g, b, _] = surface.pixel(x, y);
            out.extend_from_slice(&[b, g, r]);
        }
        out.resize(out.len() + row_bytes - surface.width * 3, 0);
    }
    out
}
```

**File:** `src/term/braille.rs`
```rust
//! Braille for terminals without an image protocol: each cell holds 2×4 dots,
//! colored by the ink under them, on the paper as background.

use pulse_core::draw::Rgb;
use pulse_core::raster::Surface;

use super::caps::ColorDepth;

const LIT_FLOOR: u8 = 24;
const LIT_SHARE: f32 = 0.35;
const BITS: [[u32; 4]; 2] = [[0x01, 0x02, 0x04, 0x40], [0x08, 0x10, 0x20, 0x80]];

pub fn lines(surface: &Surface, paper: Rgb, color: ColorDepth) -> Vec<String> {
    let cols = surface.width / 2;
    let rows = surface.height / 4;
    let strongest = surface
        .rgba
        .chunks(4)
        .map(|p| distance(Rgb(p[0], p[1], p[2]), paper))
        .max()
        .unwrap_or(0);
    let threshold = LIT_FLOOR.max((f32::from(strongest) * LIT_SHARE).round() as u8);
    let mut out = Vec::with_capacity(rows);
    for row in 0..rows {
        let mut line = String::new();
        let mut current: Option<Rgb> = None;
        if color != ColorDepth::None {
            line.push_str(&background(paper, color));
        }
        for col in 0..cols {
            let mut bits = 0;
            let mut sum = [0u32; 3];
            let mut lit = 0;
            for (dx, column) in BITS.iter().enumerate() {
                for (dy, bit) in column.iter().enumerate() {
                    let [r, g, b, _] = surface.pixel(col * 2 + dx, row * 4 + dy);
                    if distance(Rgb(r, g, b), paper) >= threshold {
                        bits |= bit;
                        sum[0] += u32::from(r);
                        sum[1] += u32::from(g);
                        sum[2] += u32::from(b);
                        lit += 1;
                    }
                }
            }
            if lit == 0 {
                line.push(' ');
                continue;
            }
            let ink = Rgb(
                (sum[0] / lit) as u8,
                (sum[1] / lit) as u8,
                (sum[2] / lit) as u8,
            );
            if color != ColorDepth::None && current != Some(ink) {
                line.push_str(&foreground(ink, color));
                current = Some(ink);
            }
            line.push(char::from_u32(0x2800 + bits).unwrap_or(' '));
        }
        if color != ColorDepth::None {
            line.push_str("\x1b[0m");
        }
        out.push(line);
    }
    out
}

fn distance(a: Rgb, b: Rgb) -> u8 {
    a.0.abs_diff(b.0)
        .max(a.1.abs_diff(b.1))
        .max(a.2.abs_diff(b.2))
}

fn foreground(c: Rgb, color: ColorDepth) -> String {
    match color {
        ColorDepth::Truecolor => format!("\x1b[38;2;{};{};{}m", c.0, c.1, c.2),
        ColorDepth::Ansi256 => format!("\x1b[38;5;{}m", cube(c)),
        ColorDepth::Ansi16 => format!(
            "\x1b[{}m",
            if luminance(c) > 160 {
                97
            } else if luminance(c) > 90 {
                37
            } else {
                90
            }
        ),
        ColorDepth::None => String::new(),
    }
}

fn background(c: Rgb, color: ColorDepth) -> String {
    match color {
        ColorDepth::Truecolor => format!("\x1b[48;2;{};{};{}m", c.0, c.1, c.2),
        ColorDepth::Ansi256 => format!("\x1b[48;5;{}m", cube(c)),
        ColorDepth::Ansi16 => "\x1b[40m".to_string(),
        ColorDepth::None => String::new(),
    }
}

fn cube(c: Rgb) -> u8 {
    let level = |v: u8| ((u16::from(v) * 5 + 127) / 255) as u8;
    16 + 36 * level(c.0) + 6 * level(c.1) + level(c.2)
}

fn luminance(c: Rgb) -> u32 {
    (299 * u32::from(c.0) + 587 * u32::from(c.1) + 114 * u32::from(c.2)) / 1000
}
```

**File:** `src/term/mod.rs`
```rust
//! Showing pictures in the terminal: kitty graphics, iTerm2 inline images, or
//! braille, whichever the terminal supports.

pub mod braille;
pub mod caps;
pub mod iterm;
pub mod kitty;

use pulse_core::draw::{Drawing, Rgb};
use pulse_core::raster::{InkMap, Surface, ink_map};

use caps::{Caps, Graphics};

pub const LIVE_EDGE: usize = 320;
pub const STILL_EDGE: usize = 512;
const CELL_PIXELS: usize = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Region {
    pub col: u16,
    pub row: u16,
    pub cols: u16,
    pub rows: u16,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Placement {
    InPlace,
    Inline,
}

pub fn square(width: u16, height: u16, reserved_rows: u16) -> Region {
    let available = height.saturating_sub(reserved_rows).max(1);
    let cols = (width.min(available.saturating_mul(2)) / 2 * 2).max(2);
    let rows = cols / 2;
    Region {
        col: width.saturating_sub(cols) / 2,
        row: available.saturating_sub(rows) / 2,
        cols,
        rows,
    }
}

pub fn pixel_size(graphics: Graphics, cols: u16, rows: u16, max_edge: usize) -> (usize, usize) {
    let (cols, rows) = (usize::from(cols.max(1)), usize::from(rows.max(1)));
    if graphics == Graphics::Braille {
        return (cols * 2, rows * 4);
    }
    let cell = CELL_PIXELS.min(max_edge / cols.max(rows * 2)).max(1);
    (cols * cell, rows * 2 * cell)
}

pub fn ink(drawing: &Drawing, caps: &Caps, cols: u16, rows: u16, max_edge: usize) -> InkMap {
    let (width, height) = pixel_size(caps.graphics, cols, rows, max_edge);
    ink_map(drawing, width, height)
}

pub fn picture(
    caps: &Caps,
    surface: &Surface,
    paper: Rgb,
    region: Region,
    placement: Placement,
) -> String {
    let mut out = String::new();
    match caps.graphics {
        Graphics::Braille => {
            for (i, line) in braille::lines(surface, paper, caps.color)
                .iter()
                .enumerate()
            {
                match placement {
                    Placement::InPlace => out.push_str(&move_to(region.col, region.row + i as u16)),
                    Placement::Inline => {
                        if i > 0 {
                            out.push_str("\r\n");
                        }
                    }
                }
                out.push_str(line);
            }
        }
        Graphics::Kitty => {
            if placement == Placement::InPlace {
                out.push_str(&move_to(region.col, region.row));
            }
            out.push_str(&kitty::image(
                surface,
                region.cols,
                region.rows,
                placement == Placement::InPlace,
            ));
        }
        Graphics::ITerm2 => {
            if placement == Placement::InPlace {
                out.push_str(&move_to(region.col, region.row));
            }
            out.push_str(&iterm::image(surface, region.cols, region.rows));
        }
    }
    if placement == Placement::Inline {
        out.push_str("\r\n");
    }
    out
}

pub fn move_to(col: u16, row: u16) -> String {
    format!("\x1b[{};{}H", u32::from(row) + 1, u32::from(col) + 1)
}

pub fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (u32::from(chunk[0]) << 16)
            | (u32::from(chunk.get(1).copied().unwrap_or(0)) << 8)
            | u32::from(chunk.get(2).copied().unwrap_or(0));
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(char::from(ALPHABET[((n >> (18 - 6 * i)) & 63) as usize]));
            } else {
                out.push('=');
            }
        }
    }
    out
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
pub mod term;

pub async fn run(cli: cli::Cli) -> anyhow::Result<()> {
    match cli.command {
        cli::Command::Sit(args) => commands::sit(args).await,
        cli::Command::Devices => commands::devices().await,
        cli::Command::Summary(args) => commands::summary(args),
    }
}
```

- [ ] **Step 4: Run the tests**

Run: `cargo test --test term`
Expected: PASS (15 tests).

- [ ] **Step 5: Format, lint, commit**

```bash
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
git add src/term src/lib.rs tests/term.rs
git commit -m "Show pictures in the terminal: kitty, iTerm2, or braille

Detection follows meditate-cli. Braille lights a dot only where the ink is
strong enough, so a soft glow doesn't smear into a band.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 7: The sit hears the scene and reveals the seal

**Files:**
- Modify: `src/sit.rs` (setup, frames, view trait, live analysis, reveal, note), `src/cli.rs` (`Scene::kind`), `src/darkroom.rs` (new trait methods), `src/commands.rs` (`motion` in the setup)
- Modify tests: `tests/sit_flow.rs`, `tests/simulated.rs`, `tests/darkroom.rs` (new fields)
- Test: `tests/sit_scene.rs`

**Interfaces:**
- Consumes: `Analyzer`, `Output`, `analyze` (Task 1); `Seal`, `SealInput` (Task 3); `SceneState`, `SceneKind`, `BellStrike`, `Motion` (Task 4); `Caps`, `SystemEnv` (Task 6).
- Produces (`pulse::sit`): `SitSetup` gains `motion: Motion`; `Frame` gains `scene: &SceneState`, `scene_now: f64`, `motion: Motion`; `RevealFrame { scene, seal, t, motion }`; `SitView` gains `render_reveal(&RevealFrame)` and `render_note(Option<&Seal>, &str)` replaces `render_note(&str)`; `seal_from_journal(&Path, ended_at: &str) -> Result<Seal>`.
- Produces (`pulse::cli`): `Scene::kind(self) -> SceneKind`.

- [ ] **Step 1: Write the failing tests**

The new tests drive a simulated sit through a recording view: the seal writes breaths during the sit, the reveal runs from 0 to its end before the note, a key skips it without becoming part of the note, the seal shown is the one the saved journal gives, and a sit ended a second after the bell still gets one. The existing tests gain the new fields.

**File:** `tests/sit_scene.rs`
```rust
use std::time::Duration;

use anyhow::Result;
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse::bell::SilentBell;
use pulse::cli::{BellMode, Scene};
use pulse::config::SitSettings;
use pulse::diagnostics::Diagnostics;
use pulse::simulated;
use pulse::sit::{Frame, RevealFrame, SitOutcome, SitSetup, SitView, run_sit, seal_from_journal};
use pulse_core::scene::Motion;
use pulse_core::seal::Seal;
use pulse_core::sit::Phase;
use tempfile::tempdir;
use tokio::sync::mpsc;
use tokio::time::sleep;

fn press(code: KeyCode) -> KeyEvent {
    KeyEvent::new(code, KeyModifiers::NONE)
}

fn fixed_clock() -> String {
    "2026-12-17T06:40:00+09:00".to_string()
}

#[derive(Default)]
struct Recorder {
    frames: usize,
    frames_with_breaths: usize,
    reveals: Vec<f64>,
    notes: Vec<Option<Seal>>,
    order: Vec<&'static str>,
}

impl SitView for Recorder {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()> {
        if matches!(frame.phase, Phase::Sitting { .. }) {
            self.frames += 1;
            if self.frames.is_multiple_of(200)
                && !frame.scene.seal_so_far(frame.scene_now).marks.is_empty()
            {
                self.frames_with_breaths += 1;
            }
        }
        Ok(())
    }

    fn render_reveal(&mut self, reveal: &RevealFrame<'_>) -> Result<()> {
        self.reveals.push(reveal.t);
        if self.order.last() != Some(&"reveal") {
            self.order.push("reveal");
        }
        Ok(())
    }

    fn render_note(&mut self, seal: Option<&Seal>, _text: &str) -> Result<()> {
        self.notes.push(seal.cloned());
        if self.order.last() != Some(&"note") {
            self.order.push("note");
        }
        Ok(())
    }
}

fn setup(dir: &std::path::Path, scene: Scene, minutes: u32) -> SitSetup {
    SitSetup {
        id: "scene-sit".into(),
        settings: SitSettings {
            practice: "zazen".into(),
            minutes: Some(minutes),
            scene,
            bell: BellMode::Off,
            dot: true,
        },
        journal_dir: dir.join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
    }
}

#[tokio::test(start_paused = true)]
async fn the_scene_hears_the_sit_and_the_seal_comes_before_the_note() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(140)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Darkroom, 2),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();

    assert!(matches!(outcome, SitOutcome::Saved { .. }));
    assert!(
        view.frames_with_breaths > 0,
        "the seal never wrote a breath"
    );
    assert_eq!(view.order, vec!["reveal", "note"]);
    assert_eq!(view.reveals.first(), Some(&0.0));
    assert_eq!(view.reveals.last(), Some(&8.0));
    let seal = view.notes[0]
        .as_ref()
        .expect("the note is asked under the seal");
    assert_eq!(seal.caption.minutes, 2);
    assert_eq!(seal.caption.started_at, "2026-12-17T06:40:00+09:00");
    assert!(!seal.marks.is_empty());
}

#[tokio::test(start_paused = true)]
async fn a_key_skips_the_reveal() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(61)).await;
        key_tx.send(press(KeyCode::Char(' '))).await.unwrap();
        sleep(Duration::from_secs(1)).await;
        for c in "ok".chars() {
            key_tx.send(press(KeyCode::Char(c))).await.unwrap();
        }
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Darkroom, 1),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();

    assert_eq!(view.reveals.last(), Some(&8.0));
    assert!(
        view.reveals.len() < 60,
        "{} reveal frames",
        view.reveals.len()
    );
    let SitOutcome::Saved { note, .. } = outcome else {
        panic!("expected a saved sit");
    };
    assert_eq!(
        note.as_deref(),
        Some("ok"),
        "the skip key is not part of the note"
    );
}

#[tokio::test(start_paused = true)]
async fn the_seal_comes_from_the_saved_journal() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(70)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Darkroom, 1),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();
    let SitOutcome::Saved {
        journal, ended_at, ..
    } = outcome
    else {
        panic!("expected a saved sit");
    };
    let seal = seal_from_journal(&journal, &ended_at).unwrap();
    assert_eq!(Some(&seal), view.notes[0].as_ref());
}

#[tokio::test(start_paused = true)]
async fn a_sit_ended_right_after_the_bell_still_gets_a_seal() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(1)).await;
        key_tx.send(press(KeyCode::Char('q'))).await.unwrap();
        sleep(Duration::from_secs(20)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Darkroom, 20),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();
    assert!(matches!(outcome, SitOutcome::Saved { .. }));
    let seal = view.notes[0].as_ref().expect("even a short sit has a seal");
    assert_eq!(seal.caption.minutes, 0);
    assert_eq!(seal.rings(), 1);
}

#[test]
fn an_unreadable_journal_gives_no_seal() {
    let dir = tempdir().unwrap();
    assert!(
        seal_from_journal(
            &dir.path().join("missing.jsonl"),
            "2026-12-17T07:00:00+09:00"
        )
        .is_err()
    );
}
```

**File:** `tests/sit_flow.rs`
```rust
use std::cell::RefCell;
use std::time::Duration;

use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse::bell::{Bell, SilentBell};
use pulse::cli::{BellMode, Scene};
use pulse::config::SitSettings;
use pulse::device::{DeviceEvent, DeviceInfo, DeviceLink};
use pulse::diagnostics::Diagnostics;
use pulse::sit::{NullView, SitKey, SitOutcome, SitSetup, run_sit, sit_key};
use pulse::store;
use pulse_core::pmd::{start_acc_command, start_ecg_command};
use pulse_core::scene::Motion;
use pulse_core::session::{EventKind, Session};
use tempfile::tempdir;
use tokio::sync::mpsc;
use tokio::time::sleep;

fn press(code: KeyCode) -> KeyEvent {
    KeyEvent::new(code, KeyModifiers::NONE)
}

fn hr_packet() -> Vec<u8> {
    vec![0x16, 60, 0x00, 0x04]
}

fn pmd_frame(measurement: u8, frame_type: u8, content: &[u8]) -> Vec<u8> {
    let mut bytes = vec![measurement];
    bytes.extend_from_slice(&1u64.to_le_bytes());
    bytes.push(frame_type);
    bytes.extend_from_slice(content);
    bytes
}

fn settings(minutes: Option<u32>) -> SitSettings {
    SitSettings {
        practice: "metta".into(),
        minutes,
        scene: Scene::Darkroom,
        bell: BellMode::Off,
        dot: true,
    }
}

fn fixed_clock() -> String {
    "2026-12-16T07:30:00-08:00".to_string()
}

#[test]
fn keys_map_to_sit_controls() {
    assert_eq!(sit_key(&press(KeyCode::Enter)), Some(SitKey::Enter));
    assert_eq!(sit_key(&press(KeyCode::Char('q'))), Some(SitKey::Quit));
    assert_eq!(sit_key(&press(KeyCode::Esc)), Some(SitKey::Quit));
    assert_eq!(
        sit_key(&KeyEvent::new(KeyCode::Char('c'), KeyModifiers::CONTROL)),
        Some(SitKey::Quit)
    );
    assert_eq!(sit_key(&press(KeyCode::Char('t'))), Some(SitKey::PeekTime));
    assert_eq!(sit_key(&press(KeyCode::Char('x'))), None);
}

#[tokio::test(start_paused = true)]
async fn records_a_timed_sit_from_signal_to_saved_file() {
    let dir = tempdir().unwrap();
    let (strap_tx, strap_rx) = mpsc::channel(64);
    let (command_tx, mut command_rx) = mpsc::channel(8);
    let (key_tx, key_rx) = mpsc::channel(8);
    let link = DeviceLink {
        info: DeviceInfo {
            name: "Polar H10 A1B2C3D4".into(),
            has_pmd: true,
            firmware: Some("3.1.1".into()),
        },
        events: strap_rx,
        commands: command_tx,
    };
    let setup = SitSetup {
        id: "test-sit".into(),
        settings: settings(Some(1)),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
    };

    let strap = tokio::spawn(async move {
        for _ in 0..3 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        assert_eq!(command_rx.recv().await.unwrap(), start_ecg_command());
        strap_tx
            .send(DeviceEvent::PmdControl(vec![0xF0, 0x02, 0x00, 0x00, 0x00]))
            .await
            .unwrap();
        assert_eq!(command_rx.recv().await.unwrap(), start_acc_command());
        strap_tx
            .send(DeviceEvent::PmdControl(vec![0xF0, 0x02, 0x02, 0x00, 0x00]))
            .await
            .unwrap();
        sleep(Duration::from_millis(200)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_millis(200)).await;
        for _ in 0..5 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            strap_tx
                .send(DeviceEvent::PmdData(pmd_frame(
                    0x00,
                    0x00,
                    &[0x10, 0x00, 0x00],
                )))
                .await
                .unwrap();
            strap_tx
                .send(DeviceEvent::PmdData(pmd_frame(
                    0x02,
                    0x01,
                    &[1, 0, 2, 0, 3, 0],
                )))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        sleep(Duration::from_secs(70)).await;
        for c in "calm".chars() {
            key_tx.send(press(KeyCode::Char(c))).await.unwrap();
        }
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
    });

    let outcome = run_sit(
        &setup,
        link,
        key_rx,
        &mut NullView,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    strap.await.unwrap();

    let SitOutcome::Saved {
        journal,
        ended_at,
        note,
    } = outcome
    else {
        panic!("expected a saved sit, got {outcome:?}");
    };
    assert_eq!(note.as_deref(), Some("calm"));
    let saved = store::finalize(&journal, &dir.path().join("sits"), Some(ended_at), note).unwrap();
    assert_eq!(
        saved.file_name().unwrap(),
        "2026-12-16_0730_metta.pulse.json"
    );
    let session = Session::from_json(&std::fs::read(&saved).unwrap()).unwrap();
    assert_eq!(session.device.id, "A1B2C3D4");
    assert_eq!(session.device.firmware.as_deref(), Some("3.1.1"));
    assert_eq!(session.streams.heart_rate.len(), 5);
    assert_eq!(session.streams.ecg.as_ref().unwrap().frames.len(), 5);
    assert_eq!(
        session.streams.accelerometer.as_ref().unwrap().frames.len(),
        5
    );
    let kinds: Vec<EventKind> = session.events.iter().map(|e| e.kind).collect();
    assert_eq!(kinds, vec![EventKind::Bell, EventKind::ClosingBell]);
    assert!((session.events[1].at - 60.0).abs() < 0.1);
    assert!(!journal.exists());
}

#[tokio::test(start_paused = true)]
async fn quitting_before_the_bell_saves_nothing() {
    let dir = tempdir().unwrap();
    let (strap_tx, strap_rx) = mpsc::channel(64);
    let (command_tx, _command_rx) = mpsc::channel(8);
    let (key_tx, key_rx) = mpsc::channel(8);
    let link = DeviceLink {
        info: DeviceInfo {
            name: "TICKR".into(),
            has_pmd: false,
            firmware: None,
        },
        events: strap_rx,
        commands: command_tx,
    };
    let setup = SitSetup {
        id: "quit".into(),
        settings: settings(None),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
    };
    let strap = tokio::spawn(async move {
        for _ in 0..3 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        key_tx.send(press(KeyCode::Char('q'))).await.unwrap();
        strap_tx
    });

    let outcome = run_sit(
        &setup,
        link,
        key_rx,
        &mut NullView,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    drop(strap.await.unwrap());
    assert_eq!(outcome, SitOutcome::Quit);
    assert!(!dir.path().join("journal").exists());
}

struct TroubledBell {
    problem: RefCell<Option<String>>,
}

impl Bell for TroubledBell {
    fn ring(&self) {}

    fn take_problem(&self) -> Option<String> {
        self.problem.borrow_mut().take()
    }
}

#[tokio::test(start_paused = true)]
async fn bell_problems_are_noted_for_after_the_sit_not_printed() {
    let dir = tempdir().unwrap();
    let (strap_tx, strap_rx) = mpsc::channel(64);
    let (command_tx, _command_rx) = mpsc::channel(8);
    let (key_tx, key_rx) = mpsc::channel(8);
    let link = DeviceLink {
        info: DeviceInfo {
            name: "TICKR".into(),
            has_pmd: false,
            firmware: None,
        },
        events: strap_rx,
        commands: command_tx,
    };
    let setup = SitSetup {
        id: "bell".into(),
        settings: settings(None),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
    };
    let bell = TroubledBell {
        problem: RefCell::new(Some("the audio device went away".into())),
    };
    let strap = tokio::spawn(async move {
        strap_tx
            .send(DeviceEvent::HeartRate(hr_packet()))
            .await
            .unwrap();
        sleep(Duration::from_secs(1)).await;
        key_tx.send(press(KeyCode::Char('q'))).await.unwrap();
        strap_tx
    });

    let mut diag = Diagnostics::none();
    run_sit(&setup, link, key_rx, &mut NullView, &bell, &mut diag)
        .await
        .unwrap();
    drop(strap.await.unwrap());
    assert_eq!(
        diag.summary(),
        vec!["1 × bell: the audio device went away".to_string()]
    );
}
```

**File:** `tests/simulated.rs`
```rust
use std::time::Duration;

use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse::bell::SilentBell;
use pulse::cli::{BellMode, Scene};
use pulse::config::SitSettings;
use pulse::diagnostics::Diagnostics;
use pulse::simulated::{self, SIMULATED_NAME};
use pulse::sit::{NullView, SitOutcome, SitSetup, run_sit};
use pulse::store;
use pulse_core::scene::Motion;
use pulse_core::session::{EventKind, Session};
use tempfile::tempdir;
use tokio::sync::mpsc;
use tokio::time::sleep;

fn press(code: KeyCode) -> KeyEvent {
    KeyEvent::new(code, KeyModifiers::NONE)
}

fn fixed_clock() -> String {
    "2026-12-16T07:30:00-08:00".to_string()
}

#[tokio::test(start_paused = true)]
async fn a_simulated_strap_records_a_full_sit() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let setup = SitSetup {
        id: "simulated".into(),
        settings: SitSettings {
            practice: "breath".into(),
            minutes: Some(1),
            scene: Scene::Darkroom,
            bell: BellMode::Off,
            dot: true,
        },
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
    };
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(70)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });

    let mut diag = Diagnostics::none();
    let outcome = run_sit(
        &setup,
        simulated::connect(7),
        key_rx,
        &mut NullView,
        &SilentBell,
        &mut diag,
    )
    .await
    .unwrap();
    keys.await.unwrap();

    let SitOutcome::Saved {
        journal,
        ended_at,
        note,
    } = outcome
    else {
        panic!("expected a saved sit, got {outcome:?}");
    };
    let saved = store::finalize(&journal, &dir.path().join("sits"), Some(ended_at), note).unwrap();
    let session = Session::from_json(&std::fs::read(&saved).unwrap()).unwrap();
    assert_eq!(session.device.model, SIMULATED_NAME);
    assert!(
        (55..=65).contains(&session.streams.heart_rate.len()),
        "{} heart rate samples in a 1-minute sit",
        session.streams.heart_rate.len()
    );
    let ecg_samples: usize = session
        .streams
        .ecg
        .as_ref()
        .unwrap()
        .frames
        .iter()
        .map(|f| f.samples.len())
        .sum();
    assert!(
        (7_500..=7_900).contains(&ecg_samples),
        "{ecg_samples} ECG samples"
    );
    let acc_values: usize = session
        .streams
        .accelerometer
        .as_ref()
        .unwrap()
        .frames
        .iter()
        .map(|f| f.xyz.len())
        .sum();
    assert!(
        (8_800..=9_200).contains(&acc_values),
        "{acc_values} accelerometer values"
    );
    let kinds: Vec<EventKind> = session.events.iter().map(|e| e.kind).collect();
    assert_eq!(kinds, vec![EventKind::Bell, EventKind::ClosingBell]);
    assert!(diag.summary().is_empty(), "problems: {:?}", diag.summary());
}
```

**File:** `tests/darkroom.rs`
```rust
use crossterm::style::Color;
use pulse::darkroom::{caption, dot_color, place};
use std::sync::LazyLock;

use pulse::sit::Frame;
use pulse_core::scene::{Motion, SceneKind, SceneState};
use pulse_core::seal::SealInput;
use pulse_core::sit::{Phase, StreamSet};

static SCENE: LazyLock<SceneState> =
    LazyLock::new(|| SceneState::new(SceneKind::Darkroom, SealInput::default()));

fn frame(phase: Phase) -> Frame<'static> {
    Frame {
        phase,
        practice: "metta",
        minutes: Some(20),
        elapsed: None,
        show_time: false,
        glow: 0.0,
        dot: true,
        scene: &SCENE,
        scene_now: 0.0,
        motion: Motion::Full,
    }
}

#[test]
fn listening_says_so_and_adds_a_hint_when_contact_is_missing() {
    assert_eq!(
        caption(&frame(Phase::Listening {
            contact_hint: false
        })),
        vec!["listening for your heart…"]
    );
    let hinted = caption(&frame(Phase::Listening { contact_hint: true }));
    assert_eq!(hinted.len(), 2);
    assert!(hinted[1].contains("wet the strap"));
}

#[test]
fn starting_streams_says_the_sensors_are_waking() {
    assert_eq!(
        caption(&frame(Phase::StartingStreams)),
        vec!["waking the strap's sensors…"]
    );
}

#[test]
fn unavailable_streams_name_what_is_missing() {
    let none = caption(&frame(Phase::StreamsUnavailable {
        available: StreamSet::NONE,
    }));
    assert_eq!(none[0], "the strap didn't start ECG or breath sensing.");
    let ecg_only = caption(&frame(Phase::StreamsUnavailable {
        available: StreamSet {
            ecg: true,
            acc: false,
        },
    }));
    assert_eq!(ecg_only[0], "the strap didn't start breath sensing.");
    assert!(ecg_only[1].contains("enter"));
}

#[test]
fn arrival_shows_practice_length_and_what_will_be_recorded() {
    assert_eq!(
        caption(&frame(Phase::Arrival {
            streams: StreamSet::BOTH
        })),
        vec!["metta · 20 min", "enter to begin · q to quit"]
    );
    let mut open_ended = frame(Phase::Arrival {
        streams: StreamSet::NONE,
    });
    open_ended.minutes = None;
    assert_eq!(
        caption(&open_ended)[0],
        "metta · open-ended · heartbeats only"
    );
}

#[test]
fn the_sit_itself_shows_nothing_unless_asked_for_the_time() {
    let mut sitting = frame(Phase::Sitting {
        started: 0.0,
        streams: StreamSet::BOTH,
    });
    sitting.elapsed = Some(754.2);
    assert!(caption(&sitting).is_empty());
    sitting.show_time = true;
    assert_eq!(caption(&sitting), vec!["12:34"]);
    assert!(caption(&frame(Phase::Done)).is_empty());
}

#[test]
fn the_dot_sits_in_the_middle_with_captions_below() {
    let placement = place(20, 10, true, &["abcd".to_string()]);
    assert_eq!(placement.dot, Some((10, 4)));
    assert_eq!(placement.lines, vec![(8, 6, "abcd".to_string())]);
}

#[test]
fn placement_survives_tiny_terminals() {
    assert_eq!(place(0, 0, true, &["x".to_string()]).dot, None);
    let one = place(1, 1, true, &["listening…".to_string()]);
    assert_eq!(one.dot, Some((0, 0)));
    assert!(one.lines.is_empty());
    let narrow = place(10, 5, false, &["a much longer line than ten".to_string()]);
    assert_eq!(narrow.dot, None);
    assert_eq!(narrow.lines, vec![(0, 4, "a much lon".to_string())]);
}

#[test]
fn the_dot_brightens_with_the_glow_and_clamps() {
    assert_eq!(
        dot_color(0.0),
        Color::Rgb {
            r: 58,
            g: 51,
            b: 44
        }
    );
    assert_eq!(
        dot_color(1.0),
        Color::Rgb {
            r: 201,
            g: 183,
            b: 156
        }
    );
    assert_eq!(dot_color(7.0), dot_color(1.0));
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test sit_scene --test sit_flow --test simulated --test darkroom`
Expected: FAIL to compile, because `SitSetup.motion`, `Frame.scene`, `RevealFrame`, and `seal_from_journal` don't exist yet.

- [ ] **Step 3: Feed the scene, reveal the seal, and ask the note under it**

**File:** `src/sit.rs`
```rust
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Result, bail};
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse_core::analysis::{Analyzer, Output, analyze};
use pulse_core::journal::{Entry, Header, assemble};
use pulse_core::scene::{BellStrike, Motion, SceneState};
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::{Device, EventKind};
use pulse_core::sit::{Action, Input, Phase, SitConfig, SitEngine};
use tokio::sync::mpsc;
use tokio::time::{Instant, MissedTickBehavior, interval};

use crate::beat::BeatPulse;
use crate::bell::Bell;
use crate::config::SitSettings;
use crate::device::DeviceLink;
use crate::diagnostics::Diagnostics;
use crate::journal::JournalWriter;
use crate::note::{NoteEditor, NoteStatus};

pub const TICK: Duration = Duration::from_millis(50);
const FLUSH_EVERY_SECS: f64 = 2.0;
const PEEK_SECS: f64 = 3.0;

pub struct SitSetup {
    pub id: String,
    pub settings: SitSettings,
    pub journal_dir: PathBuf,
    pub clock: fn() -> String,
    pub motion: Motion,
}

#[derive(Debug, PartialEq, Eq)]
pub enum SitOutcome {
    Quit,
    Saved {
        journal: PathBuf,
        ended_at: String,
        note: Option<String>,
    },
}

pub struct Frame<'a> {
    pub phase: Phase,
    pub practice: &'a str,
    pub minutes: Option<u32>,
    pub elapsed: Option<f64>,
    pub show_time: bool,
    pub glow: f32,
    pub dot: bool,
    pub scene: &'a SceneState,
    pub scene_now: f64,
    pub motion: Motion,
}

pub struct RevealFrame<'a> {
    pub scene: &'a SceneState,
    pub seal: &'a Seal,
    pub t: f64,
    pub motion: Motion,
}

pub trait SitView {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()>;
    fn render_reveal(&mut self, reveal: &RevealFrame<'_>) -> Result<()>;
    fn render_note(&mut self, seal: Option<&Seal>, text: &str) -> Result<()>;
}

pub struct NullView;

impl SitView for NullView {
    fn render(&mut self, _frame: &Frame<'_>) -> Result<()> {
        Ok(())
    }

    fn render_reveal(&mut self, _reveal: &RevealFrame<'_>) -> Result<()> {
        Ok(())
    }

    fn render_note(&mut self, _seal: Option<&Seal>, _text: &str) -> Result<()> {
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SitKey {
    Enter,
    Quit,
    PeekTime,
}

pub fn sit_key(key: &KeyEvent) -> Option<SitKey> {
    match key.code {
        KeyCode::Enter => Some(SitKey::Enter),
        KeyCode::Esc | KeyCode::Char('q') => Some(SitKey::Quit),
        KeyCode::Char('c') if key.modifiers.contains(KeyModifiers::CONTROL) => Some(SitKey::Quit),
        KeyCode::Char('t') => Some(SitKey::PeekTime),
        _ => None,
    }
}

pub async fn run_sit(
    setup: &SitSetup,
    link: DeviceLink,
    mut keys: mpsc::Receiver<KeyEvent>,
    view: &mut dyn SitView,
    bell: &dyn Bell,
    diag: &mut Diagnostics,
) -> Result<SitOutcome> {
    let DeviceLink {
        info,
        mut events,
        commands,
    } = link;
    let clock = Instant::now();
    let mut engine = SitEngine::new(SitConfig {
        minutes: setup.settings.minutes,
        has_pmd: info.has_pmd,
    });
    let mut ticker = interval(TICK);
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut journal: Option<JournalWriter> = None;
    let mut beats = BeatPulse::default();
    let mut peek_until = f64::NEG_INFINITY;
    let mut last_flush = 0.0;
    let mut ended_at: Option<String> = None;
    let mut device_open = true;
    let kind = setup.settings.scene.kind();
    let mut scene = SceneState::new(
        kind,
        SealInput::new(&setup.id, "", &setup.settings.practice),
    );
    let mut analyzer: Option<Analyzer> = None;
    let mut began_at: Option<f64> = None;

    while engine.phase() != Phase::Done {
        let input = tokio::select! {
            event = events.recv(), if device_open => match event {
                Some(event) => {
                    if let Some((source, bytes)) = event.raw() {
                        diag.raw(seconds(clock), source, bytes);
                    }
                    match event.into_input() {
                        Ok(input) => Some(input),
                        Err(problem) => {
                            diag.line(&problem);
                            None
                        }
                    }
                }
                None => {
                    device_open = false;
                    diag.line("the Bluetooth connection closed");
                    Some(Input::Disconnected)
                }
            },
            key = keys.recv() => match key {
                Some(key) => match sit_key(&key) {
                    Some(SitKey::Enter) => Some(Input::Enter),
                    Some(SitKey::Quit) => Some(Input::Quit),
                    Some(SitKey::PeekTime) => {
                        peek_until = seconds(clock) + PEEK_SECS;
                        None
                    }
                    None => None,
                },
                None => {
                    diag.line("keyboard input closed; ending the sit");
                    Some(Input::Quit)
                }
            },
            _ = ticker.tick() => Some(Input::Tick),
        };

        let now = seconds(clock);
        let scene_now = began_at.map_or(0.0, |began| now - began);
        if let Some(input) = input {
            for action in engine.handle(now, input) {
                match action {
                    Action::SendPmd(bytes) => {
                        if commands.send(bytes).await.is_err() {
                            diag.line(
                                "couldn't send a command to the strap: the connection closed",
                            );
                        }
                    }
                    Action::Begin { streams } => {
                        let header = Header {
                            id: setup.id.clone(),
                            started_at: (setup.clock)(),
                            practice: setup.settings.practice.clone(),
                            scene: setup.settings.scene.as_str().to_string(),
                            recorded_by: format!("pulse {} (cli)", env!("CARGO_PKG_VERSION")),
                            device: Device::from_advertised_name(&info.name, info.firmware.clone()),
                            ecg: streams.ecg,
                            accelerometer: streams.acc,
                        };
                        scene = SceneState::new(
                            kind,
                            SealInput::new(&setup.id, &header.started_at, &setup.settings.practice),
                        );
                        journal = Some(JournalWriter::create(&setup.journal_dir, &header)?);
                        analyzer = Some(Analyzer::new());
                        began_at = Some(now);
                        last_flush = now;
                    }
                    Action::Record(entry) => {
                        match journal.as_mut() {
                            Some(journal) => journal.append(&entry)?,
                            None => bail!("the sit recorded data before it began"),
                        }
                        if let Some(analyzer) = analyzer.as_mut() {
                            let outputs = analyze_entry(analyzer, &entry);
                            scene.push(scene_now, &outputs);
                        }
                        if let Entry::Event(event) = &entry {
                            match event.kind {
                                EventKind::Disconnected => scene.signal(scene_now, false),
                                EventKind::Reconnected => scene.signal(scene_now, true),
                                _ => {}
                            }
                        }
                    }
                    Action::Beats(rr_ms) => {
                        beats.push(now, &rr_ms);
                        scene.raw_beat(scene_now);
                    }
                    Action::OpeningBell => {
                        bell.ring();
                        scene.bell(0.0, BellStrike::Opening);
                    }
                    Action::ClosingBell => {
                        bell.ring();
                        scene.bell(scene_now, BellStrike::Closing);
                    }
                    Action::Finished { .. } => ended_at = Some((setup.clock)()),
                    Action::Quit => {}
                    Action::Log(message) => diag.line(&message),
                }
            }
        }

        if let Some(problem) = bell.take_problem() {
            diag.line(&format!("bell: {problem}"));
        }

        if let Some(journal) = journal.as_mut()
            && now - last_flush >= FLUSH_EVERY_SECS
        {
            journal.flush()?;
            last_flush = now;
        }

        view.render(&Frame {
            phase: engine.phase(),
            practice: &setup.settings.practice,
            minutes: setup.settings.minutes,
            elapsed: engine.elapsed(now),
            show_time: now < peek_until,
            glow: beats.glow(now),
            dot: setup.settings.dot,
            scene: &scene,
            scene_now: began_at.map_or(0.0, |began| now - began),
            motion: setup.motion,
        })?;
    }

    drop(commands);
    drop(events);
    let (Some(mut journal), Some(ended_at)) = (journal, ended_at) else {
        return Ok(SitOutcome::Quit);
    };
    journal.flush()?;
    let seal = match seal_from_journal(journal.path(), &ended_at) {
        Ok(seal) => Some(seal),
        Err(err) => {
            diag.line(&format!("couldn't draw the seal: {err:#}"));
            None
        }
    };
    if let Some(seal) = &seal {
        reveal(&mut keys, view, &scene, seal, setup.motion).await?;
    }
    let note = ask_note(&mut keys, view, seal.as_ref()).await?;
    Ok(SitOutcome::Saved {
        journal: journal.path().to_path_buf(),
        ended_at,
        note,
    })
}

pub fn seal_from_journal(path: &Path, ended_at: &str) -> Result<Seal> {
    let (header, entries) = crate::journal::read(path)?;
    let session = assemble(header, entries, ended_at.to_string(), None);
    Ok(Seal::build(&SealInput::from_analysis(
        &session,
        &analyze(&session),
    )))
}

fn analyze_entry(analyzer: &mut Analyzer, entry: &Entry) -> Vec<Output> {
    match entry {
        Entry::HeartRate(sample) => analyzer.push_heart_rate(sample),
        Entry::Acc(frame) => analyzer.push_acc(frame),
        Entry::Event(event) => analyzer.push_event(event),
        Entry::Ecg(_) => Vec::new(),
    }
}

async fn reveal(
    keys: &mut mpsc::Receiver<KeyEvent>,
    view: &mut dyn SitView,
    scene: &SceneState,
    seal: &Seal,
    motion: Motion,
) -> Result<()> {
    let total = scene.reveal_secs(motion);
    let start = Instant::now();
    let mut ticker = interval(TICK);
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
    loop {
        let t = start.elapsed().as_secs_f64().min(total);
        view.render_reveal(&RevealFrame {
            scene,
            seal,
            t,
            motion,
        })?;
        if t >= total {
            return Ok(());
        }
        tokio::select! {
            _ = keys.recv() => {
                view.render_reveal(&RevealFrame { scene, seal, t: total, motion })?;
                return Ok(());
            }
            _ = ticker.tick() => {}
        }
    }
}

async fn ask_note(
    keys: &mut mpsc::Receiver<KeyEvent>,
    view: &mut dyn SitView,
    seal: Option<&Seal>,
) -> Result<Option<String>> {
    let mut editor = NoteEditor::default();
    view.render_note(seal, editor.text())?;
    while let Some(key) = keys.recv().await {
        match editor.apply(&key) {
            NoteStatus::Editing => view.render_note(seal, editor.text())?,
            NoteStatus::Done(note) => return Ok(note),
        }
    }
    Ok(None)
}

fn seconds(start: Instant) -> f64 {
    start.elapsed().as_secs_f64()
}
```

**File:** `src/cli.rs`
```rust
use clap::{Args, Parser, Subcommand, ValueEnum};
use pulse_core::scene::SceneKind;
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

    pub fn kind(self) -> SceneKind {
        match self {
            Scene::Darkroom => SceneKind::Darkroom,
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

**File:** `src/darkroom.rs`
```rust
use std::io::{self, Stdout, Write};

use anyhow::Result;
use crossterm::cursor::{Hide, MoveTo, Show};
use crossterm::style::{Color, Print, SetBackgroundColor, SetForegroundColor};
use crossterm::terminal::{self, Clear, ClearType, EnterAlternateScreen, LeaveAlternateScreen};
use crossterm::{execute, queue};
use pulse_core::seal::Seal;
use pulse_core::sit::{Phase, StreamSet};

use crate::sit::{Frame, RevealFrame, SitView};

const PAPER: (u8, u8, u8) = (20, 18, 16);
const DOT_REST: (u8, u8, u8) = (58, 51, 44);
const DOT_PEAK: (u8, u8, u8) = (201, 183, 156);
const INK: (u8, u8, u8) = (120, 108, 96);
const DOT: &str = "●";

pub struct TerminalGuard;

impl TerminalGuard {
    pub fn enter() -> io::Result<TerminalGuard> {
        terminal::enable_raw_mode()?;
        execute!(io::stdout(), EnterAlternateScreen, Hide)?;
        Ok(TerminalGuard)
    }
}

impl Drop for TerminalGuard {
    fn drop(&mut self) {
        let _ = execute!(io::stdout(), Show, LeaveAlternateScreen);
        let _ = terminal::disable_raw_mode();
    }
}

pub fn caption(frame: &Frame<'_>) -> Vec<String> {
    match frame.phase {
        Phase::Listening { contact_hint } => {
            let mut lines = vec!["listening for your heart…".to_string()];
            if contact_hint {
                lines.push(
                    "no skin contact yet. wet the strap's electrodes and wait a moment."
                        .to_string(),
                );
            }
            lines
        }
        Phase::StartingStreams => vec!["waking the strap's sensors…".to_string()],
        Phase::StreamsUnavailable { available } => vec![
            format!("the strap didn't start {}.", missing(available)),
            "enter to continue with what's available · q to quit".to_string(),
        ],
        Phase::Arrival { streams } => vec![
            arrival_line(frame.practice, frame.minutes, streams),
            "enter to begin · q to quit".to_string(),
        ],
        Phase::Sitting { .. } if frame.show_time => frame
            .elapsed
            .map(|elapsed| vec![clock_text(elapsed)])
            .unwrap_or_default(),
        Phase::Sitting { .. } | Phase::Done => Vec::new(),
    }
}

fn missing(available: StreamSet) -> &'static str {
    match (available.ecg, available.acc) {
        (false, false) => "ECG or breath sensing",
        (true, false) => "breath sensing",
        (false, true) => "ECG",
        (true, true) => "anything it was missing",
    }
}

fn arrival_line(practice: &str, minutes: Option<u32>, streams: StreamSet) -> String {
    let length = minutes.map_or_else(|| "open-ended".to_string(), |m| format!("{m} min"));
    let recording = match (streams.ecg, streams.acc) {
        (true, true) => "",
        (false, false) => " · heartbeats only",
        (true, false) => " · no breath sensing",
        (false, true) => " · no ECG",
    };
    format!("{practice} · {length}{recording}")
}

fn clock_text(elapsed: f64) -> String {
    let total = elapsed.max(0.0) as u64;
    format!("{}:{:02}", total / 60, total % 60)
}

#[derive(Debug, PartialEq, Eq)]
pub struct Placement {
    pub dot: Option<(u16, u16)>,
    pub lines: Vec<(u16, u16, String)>,
}

pub fn place(width: u16, height: u16, show_dot: bool, lines: &[String]) -> Placement {
    if width == 0 || height == 0 {
        return Placement {
            dot: None,
            lines: Vec::new(),
        };
    }
    let dot_row = height.saturating_sub(1) / 2;
    let placed = lines
        .iter()
        .enumerate()
        .filter_map(|(i, line)| {
            let row = dot_row
                .checked_add(2)?
                .checked_add(u16::try_from(i).ok()?)?;
            if row >= height {
                return None;
            }
            let text: String = line.chars().take(usize::from(width)).collect();
            let len = u16::try_from(text.chars().count()).ok()?;
            Some(((width - len) / 2, row, text))
        })
        .collect();
    Placement {
        dot: show_dot.then_some((width / 2, dot_row)),
        lines: placed,
    }
}

pub fn dot_color(glow: f32) -> Color {
    let t = glow.clamp(0.0, 1.0);
    let mix = |a: u8, b: u8| (f32::from(a) + (f32::from(b) - f32::from(a)) * t).round() as u8;
    Color::Rgb {
        r: mix(DOT_REST.0, DOT_PEAK.0),
        g: mix(DOT_REST.1, DOT_PEAK.1),
        b: mix(DOT_REST.2, DOT_PEAK.2),
    }
}

fn rgb((r, g, b): (u8, u8, u8)) -> Color {
    Color::Rgb { r, g, b }
}

pub struct DarkroomView {
    out: Stdout,
    last: Option<(u16, u16, Vec<String>)>,
}

impl DarkroomView {
    pub fn new() -> DarkroomView {
        DarkroomView {
            out: io::stdout(),
            last: None,
        }
    }

    fn clear_with(&mut self, placement: &Placement) -> io::Result<()> {
        queue!(
            self.out,
            SetBackgroundColor(rgb(PAPER)),
            Clear(ClearType::All),
            SetForegroundColor(rgb(INK))
        )?;
        for (x, y, text) in &placement.lines {
            queue!(self.out, MoveTo(*x, *y), Print(text))?;
        }
        Ok(())
    }
}

impl Default for DarkroomView {
    fn default() -> DarkroomView {
        DarkroomView::new()
    }
}

impl SitView for DarkroomView {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()> {
        let (width, height) = terminal::size()?;
        let lines = caption(frame);
        let show_dot = match frame.phase {
            Phase::Sitting { .. } => frame.dot,
            Phase::Done => false,
            _ => true,
        };
        let placement = place(width, height, show_dot, &lines);
        let key = (width, height, lines);
        if self.last.as_ref() != Some(&key) {
            self.clear_with(&placement)?;
            self.last = Some(key);
        }
        if let Some((x, y)) = placement.dot {
            queue!(
                self.out,
                MoveTo(x, y),
                SetForegroundColor(dot_color(frame.glow)),
                Print(DOT)
            )?;
        }
        self.out.flush()?;
        Ok(())
    }

    fn render_reveal(&mut self, _reveal: &RevealFrame<'_>) -> Result<()> {
        Ok(())
    }

    fn render_note(&mut self, _seal: Option<&Seal>, text: &str) -> Result<()> {
        let (width, height) = terminal::size()?;
        let lines = vec![
            "a word about this sit? enter to save · esc to skip".to_string(),
            format!("{text}▏"),
        ];
        let placement = place(width, height, false, &lines);
        self.clear_with(&placement)?;
        self.out.flush()?;
        self.last = None;
        Ok(())
    }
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
use pulse_core::scene::Motion;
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
use crate::term::caps::{Caps, SystemEnv};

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
        motion: motion(),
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

fn motion() -> Motion {
    if Caps::detect(&SystemEnv).reduce_motion {
        Motion::Reduced
    } else {
        Motion::Full
    }
}

fn now_rfc3339() -> String {
    chrono::Local::now().to_rfc3339_opts(SecondsFormat::Secs, false)
}
```

- [ ] **Step 4: Run the tests**

Run: `cargo test --test sit_scene --test sit_flow --test simulated --test darkroom`
Expected: PASS (sit_scene 5, sit_flow and simulated and darkroom as before).

- [ ] **Step 5: Format, lint, commit**

```bash
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
git add src/sit.rs src/cli.rs src/darkroom.rs src/commands.rs tests/sit_scene.rs tests/sit_flow.rs tests/simulated.rs tests/darkroom.rs
git commit -m "Feed the live analysis to the scene and reveal the seal

During the sit the analysis runs live and the scene hears every beat,
breath, and bell. At the closing bell the seal is rebuilt from the saved
journal, so it matches every later view, and the note is asked under it.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 8: The Corona scene and the Darkroom reveal on screen

**Files:**
- Create: `src/canvas.rs`, `src/corona.rs`
- Modify: `src/darkroom.rs` (image reveal and note), `src/cli.rs` (`Scene::Corona`), `src/config.rs` (Corona is the default), `src/commands.rs` (view by scene), `src/report.rs` (`seal_caption`), `src/lib.rs`
- Modify tests: `tests/config.rs` (the default), `tests/sit_scene.rs` (a Corona sit)
- Test: `tests/canvas.rs`

**Interfaces:**
- Consumes: Tasks 2–7.
- Produces (`pulse::canvas`): `NOTE_PROMPT`; `Picture { drawing: &Drawing, develop: Option<f64>, ink: Rgb, edge: usize }`; `Canvas::new(Caps, paper: Rgb)` with `due(Motion) -> bool`, `show(&mut impl Write, String)`, `compose(&Picture, (u16, u16), &[String]) -> String`, `text((u16, u16), &[String]) -> String`, `reveal(&SceneState, &Seal, t, Motion, (u16, u16)) -> String`, `note(&Seal, &str, (u16, u16)) -> String`; free `compose(&Caps, paper, &Picture, size, lines) -> String`.
- Produces (`pulse::corona`): `CoronaView::new(Caps)`; `show_reveal`, `show_note`, `forget_images` shared with `DarkroomView::new(Caps)`.
- Produces (`pulse::report`): `seal_caption(&Caption) -> String`, e.g. `zazen · Thursday 17 December 2026, 6:40 am · 20 min`.
- Produces (`pulse::cli`): `Scene::Corona` (`--scene corona`), the default when neither flag nor config names a scene.

- [ ] **Step 1: Write the failing tests**

**File:** `tests/canvas.rs`
```rust
use clap::Parser;
use pulse::canvas::{Canvas, NOTE_PROMPT, Picture};
use pulse::cli::{Cli, Command, Scene};
use pulse::report::seal_caption;
use pulse::term::caps::{Caps, ColorDepth, Graphics};
use pulse_core::draw::{Drawing, Rgb, Shape};
use pulse_core::scene::{Motion, SceneKind};
use pulse_core::seal::{Seal, SealInput};

const PAPER: Rgb = Rgb(18, 22, 29);

fn braille() -> Caps {
    Caps {
        graphics: Graphics::Braille,
        color: ColorDepth::None,
        reduce_motion: false,
    }
}

fn ring() -> Drawing {
    Drawing {
        shapes: vec![Shape::Arc {
            radius: 0.4,
            start: 0.0,
            end: std::f64::consts::TAU,
            width: 0.02,
            alpha: 1.0,
        }],
        wobble: None,
    }
}

fn seal() -> Seal {
    let mut input = SealInput::new("sit-1", "2026-12-17T06:40:00+09:00", "zazen");
    input.duration = 1200.0;
    Seal::build(&input)
}

fn picture(drawing: &Drawing) -> Picture<'_> {
    Picture {
        drawing,
        develop: None,
        ink: Rgb(200, 168, 122),
        edge: 512,
    }
}

#[test]
fn the_caption_sits_centered_under_the_picture() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let drawing = ring();
    let out = canvas.compose(&picture(&drawing), (40, 24), &["hello".to_string()]);
    assert!(out.contains("\x1b[23;18Hhello"), "{out:?}");
    assert!(
        out.chars().any(|c| ('\u{2801}'..='\u{28FF}').contains(&c)),
        "the ring is drawn in braille"
    );
}

#[test]
fn the_screen_is_cleared_only_when_the_layout_changes() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let drawing = ring();
    let lines = ["a".to_string()];
    assert!(
        canvas
            .compose(&picture(&drawing), (40, 24), &lines)
            .contains("\x1b[2J")
    );
    assert!(
        !canvas
            .compose(&picture(&drawing), (40, 24), &lines)
            .contains("\x1b[2J")
    );
    assert!(
        canvas
            .compose(&picture(&drawing), (40, 24), &[])
            .contains("\x1b[2J")
    );
    assert!(
        canvas
            .compose(&picture(&drawing), (50, 24), &[])
            .contains("\x1b[2J")
    );
}

#[test]
fn kitty_screens_forget_old_images_when_cleared() {
    let caps = Caps {
        graphics: Graphics::Kitty,
        color: ColorDepth::Truecolor,
        reduce_motion: false,
    };
    let mut canvas = Canvas::new(caps, PAPER);
    let drawing = ring();
    let out = canvas.compose(&picture(&drawing), (40, 24), &[]);
    assert!(out.starts_with("\x1b_Ga=d,d=a,q=2\x1b\\"));
    assert!(out.contains("\x1b[48;2;18;22;29m"));
}

#[test]
fn a_tiny_terminal_does_not_break_the_screen() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let drawing = ring();
    let lines: Vec<String> = (0..4).map(|i| format!("line {i}")).collect();
    let out = canvas.compose(&picture(&drawing), (10, 3), &lines);
    assert!(!out.is_empty());
    assert!(
        !out.contains("line 3"),
        "lines past the bottom are left out"
    );
    let out = canvas.compose(&picture(&drawing), (1, 1), &[]);
    assert!(!out.is_empty());
}

#[test]
fn the_note_is_asked_under_the_seal_and_its_caption() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let seal = seal();
    let out = canvas.note(&seal, "rain", (60, 30));
    assert!(out.contains(&seal_caption(&seal.caption)));
    assert!(out.contains(NOTE_PROMPT));
    assert!(out.contains("rain▏"));
}

#[test]
fn without_a_seal_the_note_is_plain_text() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let out = canvas.text((60, 30), &[NOTE_PROMPT.to_string(), "x▏".to_string()]);
    assert!(out.contains(NOTE_PROMPT));
    assert!(!out.chars().any(|c| ('\u{2801}'..='\u{28FF}').contains(&c)));
}

#[test]
fn the_reveal_shows_the_caption_only_once_finished() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let seal = seal();
    let scene = pulse_core::scene::SceneState::new(
        SceneKind::Corona,
        SealInput::new("sit-1", "2026-12-17T06:40:00+09:00", "zazen"),
    );
    let caption = seal_caption(&seal.caption);
    assert!(
        !canvas
            .reveal(&scene, &seal, 1.0, Motion::Full, (60, 30))
            .contains(&caption)
    );
    assert!(
        canvas
            .reveal(&scene, &seal, 3.1, Motion::Full, (60, 30))
            .contains(&caption)
    );
}

#[test]
fn the_seal_caption_reads_like_the_summary() {
    assert_eq!(
        seal_caption(&seal().caption),
        "zazen · Thursday 17 December 2026, 6:40 am · 20 min"
    );
}

#[test]
fn frames_are_paced_and_repeats_are_not_resent() {
    let mut canvas = Canvas::new(braille(), PAPER);
    assert!(canvas.due(Motion::Full));
    let mut out = Vec::new();
    canvas.show(&mut out, "frame".to_string()).unwrap();
    assert_eq!(out, b"frame");
    assert!(!canvas.due(Motion::Full));
    assert!(!canvas.due(Motion::Reduced));
    canvas.show(&mut out, "frame".to_string()).unwrap();
    assert_eq!(out, b"frame", "an identical frame is not written again");
}

#[test]
fn the_corona_is_a_scene_you_can_choose() {
    assert_eq!(Scene::Corona.as_str(), "corona");
    assert_eq!(Scene::Corona.kind(), SceneKind::Corona);
    assert_eq!(Scene::Darkroom.kind(), SceneKind::Darkroom);
    let cli = Cli::try_parse_from(["pulse", "sit", "--scene", "corona"]).unwrap();
    let Command::Sit(args) = cli.command else {
        panic!("expected pulse sit");
    };
    assert_eq!(args.scene, Some(Scene::Corona));
}
```

**File:** `tests/config.rs`
```rust
use std::fs;

use pulse::cli::{BellMode, Scene, SitArgs};
use pulse::config::{
    Config, DEFAULT_PRACTICE, State, load_config, load_state, resolve_sit, save_state,
};
use tempfile::tempdir;

#[test]
fn flags_override_config_and_state() {
    let args = SitArgs {
        practice: Some("zazen".into()),
        minutes: Some(10),
        bell: Some(BellMode::Off),
        ..SitArgs::default()
    };
    let config = Config {
        minutes: Some(20),
        bell: Some(BellMode::Plain),
        ..Config::default()
    };
    let state = State {
        last_practice: Some("metta".into()),
        ..State::default()
    };
    let settings = resolve_sit(&args, &config, &state).unwrap();
    assert_eq!(settings.practice, "zazen");
    assert_eq!(settings.minutes, Some(10));
    assert_eq!(settings.bell, BellMode::Off);
}

#[test]
fn practice_falls_back_to_the_last_one_used_then_breath() {
    let remembered = State {
        last_practice: Some("metta".into()),
        ..State::default()
    };
    assert_eq!(
        resolve_sit(&SitArgs::default(), &Config::default(), &remembered)
            .unwrap()
            .practice,
        "metta"
    );
    assert_eq!(
        resolve_sit(&SitArgs::default(), &Config::default(), &State::default())
            .unwrap()
            .practice,
        DEFAULT_PRACTICE
    );
}

#[test]
fn defaults_to_the_corona_a_plain_bell_and_the_dot() {
    let settings = resolve_sit(&SitArgs::default(), &Config::default(), &State::default()).unwrap();
    assert_eq!(settings.scene, Scene::Corona);
    assert_eq!(settings.bell, BellMode::Plain);
    assert_eq!(settings.minutes, None);
    assert!(settings.dot);
}

#[test]
fn rejects_a_blank_practice() {
    let args = SitArgs {
        practice: Some("   ".into()),
        ..SitArgs::default()
    };
    assert!(resolve_sit(&args, &Config::default(), &State::default()).is_err());
}

#[test]
fn rejects_out_of_range_minutes_in_the_config() {
    let config = Config {
        minutes: Some(0),
        ..Config::default()
    };
    assert!(resolve_sit(&SitArgs::default(), &config, &State::default()).is_err());
}

#[test]
fn missing_files_load_as_defaults() {
    let dir = tempdir().unwrap();
    assert_eq!(
        load_config(&dir.path().join("config.toml")).unwrap(),
        Config::default()
    );
    assert_eq!(
        load_state(&dir.path().join("state.toml")).unwrap(),
        State::default()
    );
}

#[test]
fn reads_a_config_file() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("config.toml");
    fs::write(
        &path,
        "scene = \"darkroom\"\nbell = \"off\"\nminutes = 20\ndot = false\n",
    )
    .unwrap();
    assert_eq!(
        load_config(&path).unwrap(),
        Config {
            scene: Some(Scene::Darkroom),
            bell: Some(BellMode::Off),
            minutes: Some(20),
            dot: Some(false),
        }
    );
}

#[test]
fn an_unknown_config_key_names_the_file() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("config.toml");
    fs::write(&path, "colour = \"blue\"\n").unwrap();
    let err = load_config(&path).unwrap_err();
    assert!(format!("{err:#}").contains("config.toml"));
}

#[test]
fn state_round_trips() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("nested/state.toml");
    let state = State {
        device: Some("Polar H10 A1B2C3D4".into()),
        last_practice: Some("metta".into()),
    };
    save_state(&path, &state).unwrap();
    assert_eq!(load_state(&path).unwrap(), state);
}
```

**File:** `tests/sit_scene.rs`
```rust
use std::time::Duration;

use anyhow::Result;
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse::bell::SilentBell;
use pulse::cli::{BellMode, Scene};
use pulse::config::SitSettings;
use pulse::diagnostics::Diagnostics;
use pulse::simulated;
use pulse::sit::{Frame, RevealFrame, SitOutcome, SitSetup, SitView, run_sit, seal_from_journal};
use pulse_core::draw::Shape;
use pulse_core::scene::Motion;
use pulse_core::seal::Seal;
use pulse_core::sit::Phase;
use tempfile::tempdir;
use tokio::sync::mpsc;
use tokio::time::sleep;

fn press(code: KeyCode) -> KeyEvent {
    KeyEvent::new(code, KeyModifiers::NONE)
}

fn fixed_clock() -> String {
    "2026-12-17T06:40:00+09:00".to_string()
}

#[derive(Default)]
struct Recorder {
    frames: usize,
    frames_with_breaths: usize,
    frames_with_lines: usize,
    reveals: Vec<f64>,
    notes: Vec<Option<Seal>>,
    order: Vec<&'static str>,
}

impl SitView for Recorder {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()> {
        if matches!(frame.phase, Phase::Sitting { .. }) {
            self.frames += 1;
            if self.frames.is_multiple_of(200)
                && !frame.scene.seal_so_far(frame.scene_now).marks.is_empty()
            {
                self.frames_with_breaths += 1;
            }
            if self.frames.is_multiple_of(200)
                && frame
                    .scene
                    .frame(frame.scene_now, frame.motion)
                    .shapes
                    .iter()
                    .any(|s| matches!(s, Shape::Line { .. }))
            {
                self.frames_with_lines += 1;
            }
        }
        Ok(())
    }

    fn render_reveal(&mut self, reveal: &RevealFrame<'_>) -> Result<()> {
        self.reveals.push(reveal.t);
        if self.order.last() != Some(&"reveal") {
            self.order.push("reveal");
        }
        Ok(())
    }

    fn render_note(&mut self, seal: Option<&Seal>, _text: &str) -> Result<()> {
        self.notes.push(seal.cloned());
        if self.order.last() != Some(&"note") {
            self.order.push("note");
        }
        Ok(())
    }
}

fn setup(dir: &std::path::Path, scene: Scene, minutes: u32) -> SitSetup {
    SitSetup {
        id: "scene-sit".into(),
        settings: SitSettings {
            practice: "zazen".into(),
            minutes: Some(minutes),
            scene,
            bell: BellMode::Off,
            dot: true,
        },
        journal_dir: dir.join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
    }
}

#[tokio::test(start_paused = true)]
async fn the_scene_hears_the_sit_and_the_seal_comes_before_the_note() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(140)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Darkroom, 2),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();

    assert!(matches!(outcome, SitOutcome::Saved { .. }));
    assert!(
        view.frames_with_breaths > 0,
        "the seal never wrote a breath"
    );
    assert_eq!(view.order, vec!["reveal", "note"]);
    assert_eq!(view.reveals.first(), Some(&0.0));
    assert_eq!(view.reveals.last(), Some(&8.0));
    let seal = view.notes[0]
        .as_ref()
        .expect("the note is asked under the seal");
    assert_eq!(seal.caption.minutes, 2);
    assert_eq!(seal.caption.started_at, "2026-12-17T06:40:00+09:00");
    assert!(!seal.marks.is_empty());
}

#[tokio::test(start_paused = true)]
async fn the_corona_moves_with_the_heart() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(70)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    run_sit(
        &setup(dir.path(), Scene::Corona, 1),
        simulated::connect(5),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();
    assert!(view.frames_with_lines > 0, "the corona drew no heartbeats");
    assert_eq!(view.reveals.last(), Some(&3.1));
}

#[tokio::test(start_paused = true)]
async fn a_key_skips_the_reveal() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(61)).await;
        key_tx.send(press(KeyCode::Char(' '))).await.unwrap();
        sleep(Duration::from_secs(1)).await;
        for c in "ok".chars() {
            key_tx.send(press(KeyCode::Char(c))).await.unwrap();
        }
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Darkroom, 1),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();

    assert_eq!(view.reveals.last(), Some(&8.0));
    assert!(
        view.reveals.len() < 60,
        "{} reveal frames",
        view.reveals.len()
    );
    let SitOutcome::Saved { note, .. } = outcome else {
        panic!("expected a saved sit");
    };
    assert_eq!(
        note.as_deref(),
        Some("ok"),
        "the skip key is not part of the note"
    );
}

#[tokio::test(start_paused = true)]
async fn the_seal_comes_from_the_saved_journal() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(70)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Darkroom, 1),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();
    let SitOutcome::Saved {
        journal, ended_at, ..
    } = outcome
    else {
        panic!("expected a saved sit");
    };
    let seal = seal_from_journal(&journal, &ended_at).unwrap();
    assert_eq!(Some(&seal), view.notes[0].as_ref());
}

#[tokio::test(start_paused = true)]
async fn a_sit_ended_right_after_the_bell_still_gets_a_seal() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(1)).await;
        key_tx.send(press(KeyCode::Char('q'))).await.unwrap();
        sleep(Duration::from_secs(20)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Darkroom, 20),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();
    assert!(matches!(outcome, SitOutcome::Saved { .. }));
    let seal = view.notes[0].as_ref().expect("even a short sit has a seal");
    assert_eq!(seal.caption.minutes, 0);
    assert_eq!(seal.rings(), 1);
}

#[test]
fn an_unreadable_journal_gives_no_seal() {
    let dir = tempdir().unwrap();
    assert!(
        seal_from_journal(
            &dir.path().join("missing.jsonl"),
            "2026-12-17T07:00:00+09:00"
        )
        .is_err()
    );
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test canvas --test config --test sit_scene`
Expected: FAIL to compile, because `pulse::canvas` and `Scene::Corona` don't exist yet.

- [ ] **Step 3: Write the canvas and the Corona view, and wire them in**

**File:** `src/canvas.rs`
```rust
//! Puts scene frames, reveals, and the finished seal on the sit's screen, with
//! caption lines under the picture. `compose` is pure; `Canvas` paces and
//! writes.

use std::io::{self, Write};
use std::time::Instant;

use pulse_core::draw::{Drawing, Rgb};
use pulse_core::palette::{Theme, practice_ink};
use pulse_core::scene::{Motion, Reveal, SceneState};
use pulse_core::seal::Seal;

use crate::report;
use crate::term::caps::{Caps, ColorDepth, Graphics};
use crate::term::{LIVE_EDGE, Placement, STILL_EDGE, ink, kitty, move_to, picture, square};

pub const NOTE_PROMPT: &str = "a word about this sit? enter to save · esc to skip";
const CAPTION: Rgb = Rgb(150, 144, 134);

pub struct Canvas {
    caps: Caps,
    paper: Rgb,
    last: String,
    drawn_at: Option<Instant>,
    layout: Option<((u16, u16), usize)>,
}

pub struct Picture<'a> {
    pub drawing: &'a Drawing,
    pub develop: Option<f64>,
    pub ink: Rgb,
    pub edge: usize,
}

impl Canvas {
    pub fn new(caps: Caps, paper: Rgb) -> Canvas {
        Canvas {
            caps,
            paper,
            last: String::new(),
            drawn_at: None,
            layout: None,
        }
    }

    pub fn due(&self, motion: Motion) -> bool {
        let interval = match (motion, self.caps.graphics) {
            (Motion::Reduced, _) => 1.0,
            (Motion::Full, Graphics::Kitty) => 0.05,
            (Motion::Full, _) => 0.1,
        };
        self.drawn_at
            .is_none_or(|at| at.elapsed().as_secs_f64() >= interval - 0.001)
    }

    pub fn show(&mut self, out: &mut impl Write, escapes: String) -> io::Result<()> {
        self.drawn_at = Some(Instant::now());
        if escapes == self.last {
            return Ok(());
        }
        out.write_all(escapes.as_bytes())?;
        out.flush()?;
        self.last = escapes;
        Ok(())
    }

    pub fn compose(
        &mut self,
        picture_: &Picture<'_>,
        size: (u16, u16),
        lines: &[String],
    ) -> String {
        let mut out = self.clear_if_moved(size, lines.len());
        out.push_str(&compose(&self.caps, self.paper, picture_, size, lines));
        out
    }

    pub fn text(&mut self, size: (u16, u16), lines: &[String]) -> String {
        let mut out = self.clear_if_moved(size, lines.len());
        out.push_str(&caption_colors(self.caps.color, self.paper));
        let top = size.1.saturating_sub(lines.len() as u16) / 2;
        for (i, line) in lines.iter().enumerate() {
            let col = size.0.saturating_sub(line.chars().count() as u16) / 2;
            out.push_str(&move_to(col, top + i as u16));
            out.push_str(line);
        }
        out
    }

    fn clear_if_moved(&mut self, size: (u16, u16), lines: usize) -> String {
        if self.layout == Some((size, lines)) {
            return String::new();
        }
        self.layout = Some((size, lines));
        let mut out = String::new();
        if self.caps.graphics == Graphics::Kitty {
            out.push_str(kitty::clear());
        }
        out.push_str(&caption_colors(self.caps.color, self.paper));
        out.push_str("\x1b[2J");
        out
    }

    pub fn reveal(
        &mut self,
        scene: &SceneState,
        seal: &Seal,
        t: f64,
        motion: Motion,
        size: (u16, u16),
    ) -> String {
        let ink_color = practice_ink(&seal.practice, Theme::Dark);
        let done = t >= scene.reveal_secs(motion);
        let lines = if done {
            vec![report::seal_caption(&seal.caption)]
        } else {
            Vec::new()
        };
        let edge = if done { STILL_EDGE } else { LIVE_EDGE };
        match scene.reveal(seal, t, motion) {
            Reveal::Drawing(drawing) => self.compose(
                &Picture {
                    drawing: &drawing,
                    develop: None,
                    ink: ink_color,
                    edge,
                },
                size,
                &lines,
            ),
            Reveal::Develop { seal: drawing, t } => self.compose(
                &Picture {
                    drawing: &drawing,
                    develop: Some(t),
                    ink: ink_color,
                    edge,
                },
                size,
                &lines,
            ),
        }
    }

    pub fn note(&mut self, seal: &Seal, text: &str, size: (u16, u16)) -> String {
        let lines = vec![
            report::seal_caption(&seal.caption),
            String::new(),
            NOTE_PROMPT.to_string(),
            format!("{text}▏"),
        ];
        self.compose(
            &Picture {
                drawing: &seal.drawing(),
                develop: None,
                ink: practice_ink(&seal.practice, Theme::Dark),
                edge: STILL_EDGE,
            },
            size,
            &lines,
        )
    }
}

pub fn compose(
    caps: &Caps,
    paper: Rgb,
    picture_: &Picture<'_>,
    (width, height): (u16, u16),
    lines: &[String],
) -> String {
    let reserved = lines.len() as u16 + 1;
    let region = square(width, height, reserved);
    let mut map = ink(
        picture_.drawing,
        caps,
        region.cols,
        region.rows,
        picture_.edge,
    );
    if let Some(t) = picture_.develop {
        map = map.develop(t);
    }
    let surface = map.paint(picture_.ink, paper);
    let mut out = picture(caps, &surface, paper, region, Placement::InPlace);
    let first_line = region.row + region.rows + 1;
    out.push_str(&caption_colors(caps.color, paper));
    for (i, line) in lines.iter().enumerate() {
        let row = first_line + i as u16;
        if row >= height {
            break;
        }
        let text: String = line.chars().take(usize::from(width)).collect();
        let col = width.saturating_sub(text.chars().count() as u16) / 2;
        out.push_str(&move_to(0, row));
        out.push_str("\x1b[2K");
        out.push_str(&move_to(col, row));
        out.push_str(&text);
    }
    out
}

fn caption_colors(depth: ColorDepth, paper: Rgb) -> String {
    match depth {
        ColorDepth::Truecolor => format!(
            "\x1b[48;2;{};{};{}m\x1b[38;2;{};{};{}m",
            paper.0, paper.1, paper.2, CAPTION.0, CAPTION.1, CAPTION.2
        ),
        _ => "\x1b[0m".to_string(),
    }
}
```

**File:** `src/corona.rs`
```rust
//! The Corona scene in the terminal: lines that move with the heart around a
//! seal that writes itself one breath at a time.

use std::io::{self, Stdout, Write};

use anyhow::Result;
use crossterm::terminal;
use pulse_core::palette::{Theme, paper, practice_ink};
use pulse_core::seal::Seal;

use crate::canvas::{Canvas, NOTE_PROMPT, Picture};
use crate::darkroom::caption;
use crate::sit::{Frame, RevealFrame, SitView};
use crate::term::caps::{Caps, Graphics};
use crate::term::{LIVE_EDGE, kitty};

pub struct CoronaView {
    out: Stdout,
    canvas: Canvas,
    caps: Caps,
}

impl CoronaView {
    pub fn new(caps: Caps) -> CoronaView {
        CoronaView {
            out: io::stdout(),
            canvas: Canvas::new(caps, paper(Theme::Dark)),
            caps,
        }
    }
}

impl SitView for CoronaView {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()> {
        if !self.canvas.due(frame.motion) {
            return Ok(());
        }
        let size = terminal::size()?;
        let drawing = frame.scene.frame(frame.scene_now, frame.motion);
        let escapes = self.canvas.compose(
            &Picture {
                drawing: &drawing,
                develop: None,
                ink: practice_ink(frame.practice, Theme::Dark),
                edge: LIVE_EDGE,
            },
            size,
            &caption(frame),
        );
        self.canvas.show(&mut self.out, escapes)?;
        Ok(())
    }

    fn render_reveal(&mut self, reveal: &RevealFrame<'_>) -> Result<()> {
        show_reveal(&mut self.canvas, &mut self.out, reveal)
    }

    fn render_note(&mut self, seal: Option<&Seal>, text: &str) -> Result<()> {
        show_note(&mut self.canvas, &mut self.out, seal, text)
    }
}

impl Drop for CoronaView {
    fn drop(&mut self) {
        forget_images(&mut self.out, &self.caps);
    }
}

pub fn show_reveal(canvas: &mut Canvas, out: &mut Stdout, reveal: &RevealFrame<'_>) -> Result<()> {
    let finished = reveal.t >= reveal.scene.reveal_secs(reveal.motion);
    if !finished && !canvas.due(reveal.motion) {
        return Ok(());
    }
    let size = terminal::size()?;
    let escapes = canvas.reveal(reveal.scene, reveal.seal, reveal.t, reveal.motion, size);
    canvas.show(out, escapes)?;
    Ok(())
}

pub fn show_note(
    canvas: &mut Canvas,
    out: &mut Stdout,
    seal: Option<&Seal>,
    text: &str,
) -> Result<()> {
    let size = terminal::size()?;
    let escapes = match seal {
        Some(seal) => canvas.note(seal, text, size),
        None => canvas.text(size, &[NOTE_PROMPT.to_string(), format!("{text}▏")]),
    };
    canvas.show(out, escapes)?;
    Ok(())
}

pub fn forget_images(out: &mut impl Write, caps: &Caps) {
    if caps.graphics == Graphics::Kitty {
        let _ = out.write_all(kitty::clear().as_bytes());
        let _ = out.flush();
    }
}
```

**File:** `src/darkroom.rs`
```rust
use std::io::{self, Stdout, Write};

use anyhow::Result;
use crossterm::cursor::{Hide, MoveTo, Show};
use crossterm::style::{Color, Print, SetBackgroundColor, SetForegroundColor};
use crossterm::terminal::{self, Clear, ClearType, EnterAlternateScreen, LeaveAlternateScreen};
use crossterm::{execute, queue};
use pulse_core::draw::Rgb;
use pulse_core::seal::Seal;
use pulse_core::sit::{Phase, StreamSet};

use crate::canvas::Canvas;
use crate::corona::{forget_images, show_note, show_reveal};
use crate::sit::{Frame, RevealFrame, SitView};
use crate::term::caps::Caps;

const PAPER: (u8, u8, u8) = (20, 18, 16);
const DOT_REST: (u8, u8, u8) = (58, 51, 44);
const DOT_PEAK: (u8, u8, u8) = (201, 183, 156);
const INK: (u8, u8, u8) = (120, 108, 96);
const DOT: &str = "●";

pub struct TerminalGuard;

impl TerminalGuard {
    pub fn enter() -> io::Result<TerminalGuard> {
        terminal::enable_raw_mode()?;
        execute!(io::stdout(), EnterAlternateScreen, Hide)?;
        Ok(TerminalGuard)
    }
}

impl Drop for TerminalGuard {
    fn drop(&mut self) {
        let _ = execute!(io::stdout(), Show, LeaveAlternateScreen);
        let _ = terminal::disable_raw_mode();
    }
}

pub fn caption(frame: &Frame<'_>) -> Vec<String> {
    match frame.phase {
        Phase::Listening { contact_hint } => {
            let mut lines = vec!["listening for your heart…".to_string()];
            if contact_hint {
                lines.push(
                    "no skin contact yet. wet the strap's electrodes and wait a moment."
                        .to_string(),
                );
            }
            lines
        }
        Phase::StartingStreams => vec!["waking the strap's sensors…".to_string()],
        Phase::StreamsUnavailable { available } => vec![
            format!("the strap didn't start {}.", missing(available)),
            "enter to continue with what's available · q to quit".to_string(),
        ],
        Phase::Arrival { streams } => vec![
            arrival_line(frame.practice, frame.minutes, streams),
            "enter to begin · q to quit".to_string(),
        ],
        Phase::Sitting { .. } if frame.show_time => frame
            .elapsed
            .map(|elapsed| vec![clock_text(elapsed)])
            .unwrap_or_default(),
        Phase::Sitting { .. } | Phase::Done => Vec::new(),
    }
}

fn missing(available: StreamSet) -> &'static str {
    match (available.ecg, available.acc) {
        (false, false) => "ECG or breath sensing",
        (true, false) => "breath sensing",
        (false, true) => "ECG",
        (true, true) => "anything it was missing",
    }
}

fn arrival_line(practice: &str, minutes: Option<u32>, streams: StreamSet) -> String {
    let length = minutes.map_or_else(|| "open-ended".to_string(), |m| format!("{m} min"));
    let recording = match (streams.ecg, streams.acc) {
        (true, true) => "",
        (false, false) => " · heartbeats only",
        (true, false) => " · no breath sensing",
        (false, true) => " · no ECG",
    };
    format!("{practice} · {length}{recording}")
}

fn clock_text(elapsed: f64) -> String {
    let total = elapsed.max(0.0) as u64;
    format!("{}:{:02}", total / 60, total % 60)
}

#[derive(Debug, PartialEq, Eq)]
pub struct Placement {
    pub dot: Option<(u16, u16)>,
    pub lines: Vec<(u16, u16, String)>,
}

pub fn place(width: u16, height: u16, show_dot: bool, lines: &[String]) -> Placement {
    if width == 0 || height == 0 {
        return Placement {
            dot: None,
            lines: Vec::new(),
        };
    }
    let dot_row = height.saturating_sub(1) / 2;
    let placed = lines
        .iter()
        .enumerate()
        .filter_map(|(i, line)| {
            let row = dot_row
                .checked_add(2)?
                .checked_add(u16::try_from(i).ok()?)?;
            if row >= height {
                return None;
            }
            let text: String = line.chars().take(usize::from(width)).collect();
            let len = u16::try_from(text.chars().count()).ok()?;
            Some(((width - len) / 2, row, text))
        })
        .collect();
    Placement {
        dot: show_dot.then_some((width / 2, dot_row)),
        lines: placed,
    }
}

pub fn dot_color(glow: f32) -> Color {
    let t = glow.clamp(0.0, 1.0);
    let mix = |a: u8, b: u8| (f32::from(a) + (f32::from(b) - f32::from(a)) * t).round() as u8;
    Color::Rgb {
        r: mix(DOT_REST.0, DOT_PEAK.0),
        g: mix(DOT_REST.1, DOT_PEAK.1),
        b: mix(DOT_REST.2, DOT_PEAK.2),
    }
}

fn rgb((r, g, b): (u8, u8, u8)) -> Color {
    Color::Rgb { r, g, b }
}

pub struct DarkroomView {
    out: Stdout,
    last: Option<(u16, u16, Vec<String>)>,
    canvas: Canvas,
    caps: Caps,
}

impl DarkroomView {
    pub fn new(caps: Caps) -> DarkroomView {
        DarkroomView {
            out: io::stdout(),
            last: None,
            canvas: Canvas::new(caps, Rgb(PAPER.0, PAPER.1, PAPER.2)),
            caps,
        }
    }

    fn clear_with(&mut self, placement: &Placement) -> io::Result<()> {
        queue!(
            self.out,
            SetBackgroundColor(rgb(PAPER)),
            Clear(ClearType::All),
            SetForegroundColor(rgb(INK))
        )?;
        for (x, y, text) in &placement.lines {
            queue!(self.out, MoveTo(*x, *y), Print(text))?;
        }
        Ok(())
    }
}

impl Drop for DarkroomView {
    fn drop(&mut self) {
        forget_images(&mut self.out, &self.caps);
    }
}

impl SitView for DarkroomView {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()> {
        let (width, height) = terminal::size()?;
        let lines = caption(frame);
        let show_dot = match frame.phase {
            Phase::Sitting { .. } => frame.dot,
            Phase::Done => false,
            _ => true,
        };
        let placement = place(width, height, show_dot, &lines);
        let key = (width, height, lines);
        if self.last.as_ref() != Some(&key) {
            self.clear_with(&placement)?;
            self.last = Some(key);
        }
        if let Some((x, y)) = placement.dot {
            queue!(
                self.out,
                MoveTo(x, y),
                SetForegroundColor(dot_color(frame.glow)),
                Print(DOT)
            )?;
        }
        self.out.flush()?;
        Ok(())
    }

    fn render_reveal(&mut self, reveal: &RevealFrame<'_>) -> Result<()> {
        show_reveal(&mut self.canvas, &mut self.out, reveal)
    }

    fn render_note(&mut self, seal: Option<&Seal>, text: &str) -> Result<()> {
        show_note(&mut self.canvas, &mut self.out, seal, text)
    }
}
```

**File:** `src/cli.rs`
```rust
use clap::{Args, Parser, Subcommand, ValueEnum};
use pulse_core::scene::SceneKind;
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
    Corona,
    Darkroom,
}

impl Scene {
    pub fn as_str(self) -> &'static str {
        match self {
            Scene::Corona => "corona",
            Scene::Darkroom => "darkroom",
        }
    }

    pub fn kind(self) -> SceneKind {
        match self {
            Scene::Corona => SceneKind::Corona,
            Scene::Darkroom => SceneKind::Darkroom,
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

**File:** `src/config.rs`
```rust
use std::fs;
use std::io;
use std::path::Path;

use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};

use crate::cli::{BellMode, Scene, SitArgs};

pub const DEFAULT_PRACTICE: &str = "breath";
const MINUTES_RANGE: std::ops::RangeInclusive<u32> = 1..=600;

#[derive(Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Config {
    pub scene: Option<Scene>,
    pub bell: Option<BellMode>,
    pub minutes: Option<u32>,
    pub dot: Option<bool>,
}

#[derive(Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct State {
    pub device: Option<String>,
    pub last_practice: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SitSettings {
    pub practice: String,
    pub minutes: Option<u32>,
    pub scene: Scene,
    pub bell: BellMode,
    pub dot: bool,
}

pub fn load_config(path: &Path) -> Result<Config> {
    read_toml(path)
}

pub fn load_state(path: &Path) -> Result<State> {
    read_toml(path)
}

pub fn save_state(path: &Path, state: &State) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .with_context(|| format!("couldn't create {}", parent.display()))?;
    }
    let text = toml::to_string(state).context("couldn't serialize state")?;
    let temp = path.with_extension("toml.tmp");
    fs::write(&temp, text).with_context(|| format!("couldn't write {}", temp.display()))?;
    fs::rename(&temp, path).with_context(|| format!("couldn't replace {}", path.display()))
}

pub fn resolve_sit(args: &SitArgs, config: &Config, state: &State) -> Result<SitSettings> {
    let practice = args
        .practice
        .clone()
        .or_else(|| state.last_practice.clone())
        .unwrap_or_else(|| DEFAULT_PRACTICE.to_string())
        .trim()
        .to_string();
    if practice.is_empty() {
        bail!("--practice can't be empty");
    }
    let minutes = args.minutes.or(config.minutes);
    if let Some(m) = minutes
        && !MINUTES_RANGE.contains(&m)
    {
        bail!("minutes must be between 1 and 600, got {m}");
    }
    Ok(SitSettings {
        practice,
        minutes,
        scene: args.scene.or(config.scene).unwrap_or(Scene::Corona),
        bell: args.bell.or(config.bell).unwrap_or(BellMode::Plain),
        dot: config.dot.unwrap_or(true),
    })
}

fn read_toml<T: for<'de> Deserialize<'de> + Default>(path: &Path) -> Result<T> {
    match fs::read_to_string(path) {
        Ok(text) => {
            toml::from_str(&text).with_context(|| format!("couldn't read {}", path.display()))
        }
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(T::default()),
        Err(err) => Err(err).with_context(|| format!("couldn't read {}", path.display())),
    }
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
use pulse_core::scene::Motion;
use pulse_core::session::Session;
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::bell::{Bell, SilentBell};
use crate::ble;
use crate::cli::{BellMode, Scene, SitArgs, SummaryArgs};
use crate::config::{load_config, load_state, resolve_sit, save_state};
use crate::corona::CoronaView;
use crate::darkroom::{DarkroomView, TerminalGuard};
use crate::diagnostics::Diagnostics;
use crate::help;
use crate::index;
use crate::journal;
use crate::keys;
use crate::paths::Layout;
use crate::report;
use crate::simulated;
use crate::sit::{SitOutcome, SitSetup, SitView, run_sit};
use crate::store;
use crate::term::caps::{Caps, SystemEnv};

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
    let caps = Caps::detect(&SystemEnv);
    let setup = SitSetup {
        id,
        settings,
        journal_dir: layout.journal.clone(),
        clock: now_rfc3339,
        motion: if caps.reduce_motion {
            Motion::Reduced
        } else {
            Motion::Full
        },
    };

    let (outcome, key_task) = {
        let _terminal = TerminalGuard::enter().context("couldn't take over the terminal")?;
        let (keys, key_task) = keys::spawn();
        let mut view: Box<dyn SitView> = match setup.settings.scene {
            Scene::Corona => Box::new(CoronaView::new(caps)),
            Scene::Darkroom => Box::new(DarkroomView::new(caps)),
        };
        let outcome = run_sit(&setup, link, keys, view.as_mut(), bell.as_ref(), &mut diag).await;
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

**File:** `src/report.rs`
```rust
//! Plain-text views of a sit's summary for `pulse summary`. Numbers come
//! with a plain explanation and no judgment.

use chrono::DateTime;
use pulse_core::analysis::summary::{Measure, Summary};
use pulse_core::seal::Caption;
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

pub fn seal_caption(caption: &Caption) -> String {
    let length = if caption.minutes == 0 {
        "<1 min".to_string()
    } else {
        format!("{} min", caption.minutes)
    };
    format!(
        "{} · {} · {}",
        caption.practice,
        long_date(&caption.started_at),
        length
    )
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

**File:** `src/lib.rs`
```rust
#[cfg(feature = "audio")]
pub mod audio;
pub mod beat;
pub mod bell;
pub mod ble;
pub mod canvas;
pub mod cli;
pub mod commands;
pub mod config;
pub mod corona;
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
pub mod term;

pub async fn run(cli: cli::Cli) -> anyhow::Result<()> {
    match cli.command {
        cli::Command::Sit(args) => commands::sit(args).await,
        cli::Command::Devices => commands::devices().await,
        cli::Command::Summary(args) => commands::summary(args),
    }
}
```

- [ ] **Step 4: Run the tests**

Run: `cargo test --test canvas --test config --test sit_scene`
Expected: PASS (canvas 10, config 9, sit_scene 6).

- [ ] **Step 5: Format, lint, commit**

```bash
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
git add src/canvas.rs src/corona.rs src/darkroom.rs src/cli.rs src/config.rs src/commands.rs src/report.rs src/lib.rs tests/canvas.rs tests/config.rs tests/sit_scene.rs
git commit -m "Add the Corona scene and draw the Darkroom reveal

Corona becomes the default scene until Wet paper exists. Both scenes end
on the seal with its caption, and the note is asked beneath it.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 9: `pulse wall` and the seal atop `pulse summary`

**Files:**
- Create: `src/wall.rs`
- Modify: `src/cli.rs` (`Command::Wall`, `WallArgs`), `src/commands.rs` (`wall()`, seal in `summary()`), `src/lib.rs`
- Test: `tests/wall.rs`

**Interfaces:**
- Consumes: `index::Listing`, `store::save` (existing); `Seal`, `SealInput` (Task 3); `term` (Task 6).
- Produces (`pulse::wall`): `TILE_COLS` (18), `SUMMARY_COLS` (24), `Tile { seal, date, line }`, `load(&Path, &Listing, count) -> (Vec<Tile>, Vec<String>)`, `tile(&Session) -> Tile`, `short_date(&str) -> String` (`Thu 17 Dec · 6:40 am`), `columns(width) -> usize`, `render(&Caps, &[Tile], width) -> String`, `still(&Caps, &Seal, cols) -> String`.
- Produces (CLI): `pulse wall [--count N] [--simulated]`.

- [ ] **Step 1: Write the failing tests**

**File:** `tests/wall.rs`
```rust
use pulse::index;
use pulse::store;
use pulse::term::caps::{Caps, ColorDepth, Graphics};
use pulse::wall::{self, TILE_COLS, columns, render, short_date, still};
use pulse_core::sim::simulated_session;
use tempfile::tempdir;

fn braille() -> Caps {
    Caps {
        graphics: Graphics::Braille,
        color: ColorDepth::None,
        reduce_motion: false,
    }
}

fn save_sits(dir: &std::path::Path, starts: &[&str]) {
    for (i, start) in starts.iter().enumerate() {
        let session = simulated_session(i as u64 + 1, 300.0, start, start, "zazen");
        store::save(dir, &session).unwrap();
    }
}

#[test]
fn tiles_fit_the_terminal_width() {
    assert_eq!(columns(80), 4);
    assert_eq!(columns(78), 4);
    assert_eq!(columns(77), 3);
    assert_eq!(columns(10), 1);
}

#[test]
fn dates_are_short_under_each_seal() {
    assert_eq!(
        short_date("2026-12-17T06:40:00+09:00"),
        "Thu 17 Dec · 6:40 am"
    );
    assert_eq!(
        short_date("2026-12-16T21:10:00-08:00"),
        "Wed 16 Dec · 9:10 pm"
    );
    assert_eq!(short_date("whenever"), "whenever");
}

#[test]
fn the_wall_shows_the_newest_sits_first_and_skips_unreadable_files() {
    let dir = tempdir().unwrap();
    save_sits(
        dir.path(),
        &[
            "2026-12-15T06:40:00+09:00",
            "2026-12-16T06:40:00+09:00",
            "2026-12-17T06:40:00+09:00",
        ],
    );
    let listing = index::refresh(dir.path()).unwrap();
    let (tiles, problems) = wall::load(dir.path(), &listing, 2);
    assert!(problems.is_empty());
    let dates: Vec<&str> = tiles.iter().map(|t| t.date.as_str()).collect();
    assert_eq!(dates, vec!["Thu 17 Dec · 6:40 am", "Wed 16 Dec · 6:40 am"]);
    assert_eq!(tiles[0].line, "Thu 17 Dec · 6:40 am  zazen  5 min");

    std::fs::remove_file(dir.path().join(&listing.entries[0].file)).unwrap();
    let (tiles, problems) = wall::load(dir.path(), &listing, 24);
    assert_eq!(tiles.len(), 2);
    assert_eq!(problems.len(), 1);
}

#[test]
fn a_braille_wall_prints_rows_of_seals_with_their_dates() {
    let dir = tempdir().unwrap();
    let starts: Vec<String> = (10..15)
        .map(|day| format!("2026-12-{day}T06:40:00+09:00"))
        .collect();
    let refs: Vec<&str> = starts.iter().map(String::as_str).collect();
    save_sits(dir.path(), &refs);
    let listing = index::refresh(dir.path()).unwrap();
    let (tiles, _) = wall::load(dir.path(), &listing, 24);
    let out = render(&braille(), &tiles, 80);
    let lines: Vec<&str> = out.split("\r\n").collect();
    let label_lines: Vec<&&str> = lines.iter().filter(|l| l.contains("Dec ·")).collect();
    assert_eq!(
        label_lines.len(),
        2,
        "five seals make two rows of four and one"
    );
    assert_eq!(label_lines[0].matches("Dec ·").count(), 4);
    assert_eq!(label_lines[1].matches("Dec ·").count(), 1);
    let first_row: Vec<&&str> = lines.iter().take_while(|l| !l.contains("Dec ·")).collect();
    assert_eq!(first_row.len(), usize::from(TILE_COLS / 2));
    assert!(first_row.iter().all(|l| l.chars().count() <= 78));
    assert!(out.chars().any(|c| ('\u{2801}'..='\u{28FF}').contains(&c)));
}

#[test]
fn the_summary_seal_is_a_small_still() {
    let session = simulated_session(
        3,
        600.0,
        "2026-12-17T06:40:00+09:00",
        "2026-12-17T06:50:00+09:00",
        "metta",
    );
    let tile = wall::tile(&session);
    let out = still(&braille(), &tile.seal, 24);
    let lines: Vec<&str> = out.trim_end_matches("\r\n").split("\r\n").collect();
    assert_eq!(lines.len(), 12);
    assert!(lines.iter().all(|l| l.chars().count() == 24));
}

#[test]
fn piped_output_is_plain_text() {
    let home = tempdir().unwrap();
    let sits = home.path().join("data/pulse/simulated/sits");
    std::fs::create_dir_all(&sits).unwrap();
    save_sits(
        &sits,
        &["2026-12-16T06:40:00+09:00", "2026-12-17T06:40:00+09:00"],
    );
    let run = |args: &[&str]| {
        let output = std::process::Command::new(env!("CARGO_BIN_EXE_pulse"))
            .args(args)
            .env("HOME", home.path())
            .env("XDG_DATA_HOME", home.path().join("data"))
            .env("XDG_CONFIG_HOME", home.path().join("config"))
            .env("TERM", "xterm-kitty")
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8(output.stdout).unwrap()
    };
    let wall = run(&["wall", "--simulated"]);
    assert_eq!(
        wall.lines().collect::<Vec<_>>(),
        vec![
            "Thu 17 Dec · 6:40 am  zazen  5 min",
            "Wed 16 Dec · 6:40 am  zazen  5 min"
        ]
    );
    let summary = run(&["summary", "last", "--simulated"]);
    assert!(summary.contains("zazen"));
    assert!(!summary.contains('\x1b'), "no image escapes when piped");
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test wall`
Expected: FAIL to compile, because `pulse::wall` doesn't exist yet.

- [ ] **Step 3: Write the wall and the command**

**File:** `src/wall.rs`
```rust
//! The seal wall: recent sits' seals in rows, each with its date underneath,
//! and the single seal that heads `pulse summary`.

use std::fs;
use std::path::Path;

use chrono::DateTime;
use pulse_core::analysis::analyze;
use pulse_core::palette::{Theme, paper, practice_ink};
use pulse_core::raster::{Surface, ink_map};
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::Session;

use crate::index::Listing;
use crate::term::caps::Caps;
use crate::term::{Placement, Region, picture, pixel_size};

pub const TILE_COLS: u16 = 18;
const TILE_ROWS: u16 = TILE_COLS / 2;
const GAP: u16 = 2;
const WALL_EDGE: usize = 4096;
pub const SUMMARY_COLS: u16 = 24;

#[derive(Debug, Clone, PartialEq)]
pub struct Tile {
    pub seal: Seal,
    pub date: String,
    pub line: String,
}

pub fn load(sits_dir: &Path, listing: &Listing, count: usize) -> (Vec<Tile>, Vec<String>) {
    let mut tiles = Vec::new();
    let mut problems = Vec::new();
    for entry in listing.entries.iter().take(count) {
        let path = sits_dir.join(&entry.file);
        let session = fs::read(&path)
            .map_err(|err| err.to_string())
            .and_then(|bytes| Session::from_json(&bytes).map_err(|err| err.to_string()));
        match session {
            Ok(session) => tiles.push(tile(&session)),
            Err(err) => problems.push(format!("{}: {err}", entry.file)),
        }
    }
    (tiles, problems)
}

pub fn tile(session: &Session) -> Tile {
    let seal = Seal::build(&SealInput::from_analysis(session, &analyze(session)));
    let date = short_date(&session.started_at);
    let line = format!(
        "{date}  {}  {} min",
        seal.caption.practice, seal.caption.minutes
    );
    Tile { seal, date, line }
}

pub fn short_date(started_at: &str) -> String {
    DateTime::parse_from_rfc3339(started_at).map_or_else(
        |_| started_at.to_string(),
        |t| t.format("%a %-d %b · %-I:%M %P").to_string(),
    )
}

pub fn columns(width: u16) -> usize {
    usize::from((width + GAP) / (TILE_COLS + GAP)).max(1)
}

pub fn render(caps: &Caps, tiles: &[Tile], width: u16) -> String {
    let mut out = String::new();
    let dark = paper(Theme::Dark);
    for row in tiles.chunks(columns(width)) {
        let count = row.len() as u16;
        let cols = count * TILE_COLS + (count - 1) * GAP;
        let (px_width, px_height) = pixel_size(caps.graphics, cols, TILE_ROWS, WALL_EDGE);
        let cell = px_width / usize::from(cols);
        let mut surface = Surface::filled(px_width, px_height, dark);
        for (i, tile) in row.iter().enumerate() {
            let left = usize::from(i as u16 * (TILE_COLS + GAP)) * cell;
            let size = usize::from(TILE_COLS) * cell;
            let image = ink_map(&tile.seal.drawing(), size, px_height)
                .paint(practice_ink(&tile.seal.practice, Theme::Dark), dark);
            surface.blit(&image, left, 0);
        }
        let region = Region {
            col: 0,
            row: 0,
            cols,
            rows: TILE_ROWS,
        };
        out.push_str(&picture(caps, &surface, dark, region, Placement::Inline));
        let mut labels = String::new();
        for (i, tile) in row.iter().enumerate() {
            let span = usize::from(TILE_COLS);
            let text: String = tile.date.chars().take(span).collect();
            let pad = span - text.chars().count();
            if i > 0 {
                labels.push_str(&" ".repeat(usize::from(GAP)));
            }
            labels.push_str(&" ".repeat(pad / 2));
            labels.push_str(&text);
            labels.push_str(&" ".repeat(pad - pad / 2));
        }
        out.push_str(labels.trim_end());
        out.push_str("\r\n\r\n");
    }
    out
}

pub fn still(caps: &Caps, seal: &Seal, cols: u16) -> String {
    let rows = cols / 2;
    let (width, height) = pixel_size(caps.graphics, cols, rows, 1024);
    let dark = paper(Theme::Dark);
    let surface = ink_map(&seal.drawing(), width, height)
        .paint(practice_ink(&seal.practice, Theme::Dark), dark);
    let region = Region {
        col: 0,
        row: 0,
        cols,
        rows,
    };
    picture(caps, &surface, dark, region, Placement::Inline)
}
```

**File:** `src/cli.rs`
```rust
use clap::{Args, Parser, Subcommand, ValueEnum};
use pulse_core::scene::SceneKind;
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
    /// Show the seals of your recent sits.
    Wall(WallArgs),
}

#[derive(Debug, Args)]
pub struct WallArgs {
    /// How many recent sits to show.
    #[arg(long, default_value_t = 24)]
    pub count: usize,
    /// Read simulated sits instead of real ones.
    #[arg(long)]
    pub simulated: bool,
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
    Corona,
    Darkroom,
}

impl Scene {
    pub fn as_str(self) -> &'static str {
        match self {
            Scene::Corona => "corona",
            Scene::Darkroom => "darkroom",
        }
    }

    pub fn kind(self) -> SceneKind {
        match self {
            Scene::Corona => SceneKind::Corona,
            Scene::Darkroom => SceneKind::Darkroom,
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
use std::io::{self, IsTerminal, Write};
use std::time::{SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, bail};
use chrono::SecondsFormat;
use pulse_core::analysis::summary::Summary;
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::scene::Motion;
use pulse_core::session::Session;
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::bell::{Bell, SilentBell};
use crate::ble;
use crate::cli::{BellMode, Scene, SitArgs, SummaryArgs, WallArgs};
use crate::config::{load_config, load_state, resolve_sit, save_state};
use crate::corona::CoronaView;
use crate::darkroom::{DarkroomView, TerminalGuard};
use crate::diagnostics::Diagnostics;
use crate::help;
use crate::index;
use crate::journal;
use crate::keys;
use crate::paths::Layout;
use crate::report;
use crate::simulated;
use crate::sit::{SitOutcome, SitSetup, SitView, run_sit};
use crate::store;
use crate::term::caps::{Caps, SystemEnv};
use crate::wall;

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
    let caps = Caps::detect(&SystemEnv);
    let setup = SitSetup {
        id,
        settings,
        journal_dir: layout.journal.clone(),
        clock: now_rfc3339,
        motion: if caps.reduce_motion {
            Motion::Reduced
        } else {
            Motion::Full
        },
    };

    let (outcome, key_task) = {
        let _terminal = TerminalGuard::enter().context("couldn't take over the terminal")?;
        let (keys, key_task) = keys::spawn();
        let mut view: Box<dyn SitView> = match setup.settings.scene {
            Scene::Corona => Box::new(CoronaView::new(caps)),
            Scene::Darkroom => Box::new(DarkroomView::new(caps)),
        };
        let outcome = run_sit(&setup, link, keys, view.as_mut(), bell.as_ref(), &mut diag).await;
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
    if io::stdout().is_terminal() {
        let tile = wall::tile(&session);
        print!(
            "{}",
            wall::still(&Caps::detect(&SystemEnv), &tile.seal, wall::SUMMARY_COLS)
        );
        println!();
    }
    let summary = Summary::new(&session, analysis.measures, session_duration(&session));
    for line in report::details(&session, &summary) {
        println!("{line}");
    }
    if analysis.skipped > 0 {
        println!("{} malformed records were skipped.", analysis.skipped);
    }
    Ok(())
}

pub fn wall(args: WallArgs) -> Result<()> {
    let layout = if args.simulated {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let listing = index::refresh(&layout.sits)?;
    for problem in &listing.problems {
        eprintln!("pulse: couldn't read {problem}");
    }
    if listing.entries.is_empty() {
        println!("no sits yet. record one with `pulse sit`.");
        return Ok(());
    }
    let (tiles, problems) = wall::load(&layout.sits, &listing, args.count);
    for problem in &problems {
        eprintln!("pulse: couldn't read {problem}");
    }
    if io::stdout().is_terminal() {
        let width = crossterm::terminal::size().map_or(80, |(width, _)| width);
        print!("{}", wall::render(&Caps::detect(&SystemEnv), &tiles, width));
    } else {
        for tile in &tiles {
            println!("{}", tile.line);
        }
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
pub mod canvas;
pub mod cli;
pub mod commands;
pub mod config;
pub mod corona;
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
pub mod term;
pub mod wall;

pub async fn run(cli: cli::Cli) -> anyhow::Result<()> {
    match cli.command {
        cli::Command::Sit(args) => commands::sit(args).await,
        cli::Command::Devices => commands::devices().await,
        cli::Command::Summary(args) => commands::summary(args),
        cli::Command::Wall(args) => commands::wall(args),
    }
}
```

- [ ] **Step 4: Run the tests**

Run: `cargo test --test wall`
Expected: PASS (6 tests).

- [ ] **Step 5: Format, lint, run everything, commit**

```bash
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown
git add src/wall.rs src/cli.rs src/commands.rs src/lib.rs tests/wall.rs
git commit -m "Add pulse wall and put the seal atop pulse summary

Recent sits' seals in rows with their dates; plain text when piped.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 6: Try it in a real terminal**

Run: `cargo run -- sit --simulate --minutes 2` in kitty, Ghostty, WezTerm, iTerm2, or any other terminal (braille), then `cargo run -- wall --simulated` and `cargo run -- summary --simulated last`.
Expected: the corona moves with the simulated heart around a seal that writes itself; at the closing bell the settling line appears and the seal grows to full size with its caption; the note is asked under it. The wall shows the seals with their dates.

