# pulse breath retune, part 2: teaching and the retune — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** pulse learns which way a sitter breathes in from one marked sit (`pulse sit --teach`), reads every sit from that strap with it, guesses better for everyone else, and ships as 0.1.1.

**Architecture:** `pulse_core::analysis::breath::learn_inhale` turns marks into a unit direction in the strap's axes. `BreathStage` and `Analyzer` take it through `with_inhale`: it points the chest's principal axis and turns off the heart's vote. The session gains an optional `inhale` field that `analyze` reads, so the terminal, `pulse open` and the website all read a taught sit alike. The CLI keeps the direction in `state.toml` with the remembered strap, records it in each sit through the journal header, and `pulse sit --teach` learns it, then writes it into the teaching sit and into earlier sits from the same strap that lack one. Separately, the breath stage's settings are retuned, heart gaps stop voiding breath cycles, and cycles count up to 40 s.

**Tech Stack:** Rust 1.99 (edition 2024), clap, tokio, serde/serde_json, toml, anyhow; no new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-23-pulse-breath-retune-design.md` (approved 2026-12-23; the decisions in §5 and the revised bar approved in conversation 2026-12-24). Part 1 (marking, the score, the fixtures) is `docs/superpowers/plans/2026-12-23-pulse-breath-retune-part-1.md`, merged.

**Validated:** every task below was run in a scratch clone of main (`ca451fa`), task by task. Each test was seen to fail before its code and to pass after, and the whole suite was green after every task: 593, 597, 603 and 611 Rust tests, then 356 web tests.

**Status:** Complete; executed on branch `breath-retune-2`.

## Global Constraints

- The session format's version stays 1. `Session.inhale`, `journal::Header.inhale` and `config::State.inhale` are `Option<[f64; 3]>`. The first two are `#[serde(default, skip_serializing_if = "Option::is_none")]`, and `State`'s is `#[serde(skip_serializing_if = "Option::is_none")]` under the struct's existing `#[serde(default)]`. An untaught sit writes no `inhale` key, so its file is what 0.1.0 wrote.
- Learning: for each mark, the change in the motion from 2 s before to 2 s after, on motion detrended over a centered 60 s and smoothed over a centered 1.5 s. The direction is the mean change as a unit vector. It needs at least 8 usable marks, and at least 70% of the changes must have a positive dot product with the mean; otherwise there is no direction.
- With a direction, the heart's vote is off and the principal axis is pointed so its dot product with the direction is positive, through resets too. Without one, behavior is as before.
- The bar (`agreement::meets_bar`: rate within 0.5 a minute, at least 90% matched, at most 10% extra) holds for `natural` taught by `shifting`. The floors are at least 85% matched for `slow` taught by `natural`, and at least 75% for `shifting` taught by `slow`, each with at most 15% extra and the rate within 0.5. No fixture is taught by its own marks.
- Teaching rewrites the teaching sit with the new direction, always. Of the other sits in the sits folder, it rewrites only those from the same `device.id` with no `inhale`, adding that field and nothing else, through a temporary file and a rename. A sit with an empty `device.id` reaches no other sit. A file that isn't a sit is passed over.
- `pulse sit --teach` is visible in `--help`, `conflicts_with = "simulate"`, and refuses a strap without PMD (`!link.info.has_pmd`). Its words, verbatim:
  - `teaching pulse your breath: press Space as each in-breath begins, at least 8 times`
  - `pulse learned which way you breathe in from {N} marked breaths, and reads your sits with it from now on`
  - `it reads your one earlier sit from this strap with it too` / `it reads your {n} earlier sits from this strap with it too`
  - `pulse couldn't learn which way you breathe in: mark at least 8 in-breaths with Space, as each begins`
  - `{strap} doesn't sense the chest's motion, so it can't learn your breath; teaching needs a Polar H10`
- `State::remember(device)` sets the strap and clears `inhale` whenever the strap changes. It's used in both `pulse sit` and `pulse devices`.
- `ANALYSIS_VERSION` goes from 2 to 3. Versions go to 0.1.1 in `Cargo.toml` (package and the `pilgrim-pulse-core` dependency), `crates/pulse-core/Cargo.toml`, `crates/pulse-wasm/Cargo.toml`, `web/package.json`, `web/package-lock.json` and `Cargo.lock`.
- Never run `pulse` against the author's real `~/.local/share/pulse` or `~/.config/pulse`: any run sets `XDG_DATA_HOME` and `XDG_CONFIG_HOME` to scratch folders.
- TDD: each step's test is written and run, and seen to fail, before its code. American English. No comments that restate the code. Never `--no-verify`. Stage files by name. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Merging, pushing and tagging need the author's OK.

## Review Focus

- A sit that pulse 0.1.0 was recording when it stopped, recovered by 0.1.1: its journal header has no `inhale` and must still read (Task 3, `a_journal_header_from_pulse_0_1_0_reads_without_a_direction`).
- A `state.toml` written by 0.1.0 must load, with no direction (Task 3, `a_state_from_before_teaching_loads_without_a_direction`).
- A teaching sit whose motion never arrived must teach nothing and change nothing (Task 4, `a_sit_without_motion_teaches_nothing`; the command also refuses a strap without motion before the sit).
- A file in the sits folder that isn't a sit, or is damaged, must be passed over, not end the teaching (Task 4, `teaching_passes_over_a_file_that_isnt_a_sit`).
- A gap in the motion resets the breath stage mid-sit: the taught direction must survive it (Task 1, `a_taught_direction_survives_a_reset`).

Known and accepted: the seal shown at the end of a teaching sit was drawn with the direction pulse had before; the sit reopened afterward uses the new one. Sits recorded in the browser always get the guess.

## File Structure

- `crates/pulse-core/src/session.rs`: `Session.inhale`.
- `crates/pulse-core/src/analysis/breath.rs`: `BreathStage::with_inhale`, the vote and orientation changes, `learn_inhale`, the retuned constants.
- `crates/pulse-core/src/analysis/mod.rs`: `Analyzer::with_inhale`; `analyze` reads `session.inhale`; heart gaps kept apart from motion gaps.
- `crates/pulse-core/src/analysis/coupling.rs`: `MAX_CYCLE_SECS` 40; `Context.heart_gaps`.
- `crates/pulse-core/src/analysis/agreement.rs`: `MarkedSit::learn_inhale`, `MarkedSit::score_with`; only motion gaps leave breaths out.
- `crates/pulse-core/src/analysis/summary.rs`: `ANALYSIS_VERSION` 3.
- `crates/pulse-core/src/journal.rs`, `crates/pulse-core/src/live.rs`, `crates/pulse-core/src/sim.rs`: the new field in `Header` and in `Session` literals.
- `crates/pulse-core/examples/breath_score.rs`: each fixture guessed and taught.
- `src/config.rs`: `State.inhale`, `State::remember`. `src/sit.rs`: `SitSetup.inhale`. `src/store.rs`: `rewrite`. `src/teach.rs` (new): `teach`, `add_to_sits`. `src/cli.rs`, `src/commands.rs`: `--teach`.
- Tests: `crates/pulse-core/tests/{session,analysis_breath,agreement,analysis_coupling,analysis_truth,journal}.rs`, `crates/pulse-core/tests/breath_fixtures.rs` (new), `tests/{index,store,sit_flow,sit_scene,simulated,config}.rs`, `tests/teach.rs` (new); reference images in `crates/pulse-core/tests/references/`.
- Docs: `README.md`, `IMPLEMENTATION_PLAN.md`, this plan.

---

### Task 1: The core reads breaths the way it was taught

**Files:**
- Modify: `crates/pulse-core/src/session.rs` (`Session`), `crates/pulse-core/src/sim.rs` (`simulated_session`), `crates/pulse-core/src/journal.rs` (`assemble`), `crates/pulse-core/src/analysis/breath.rs`, `crates/pulse-core/src/analysis/mod.rs` (`Analyzer::new`, `analyze`), `crates/pulse-core/src/analysis/agreement.rs` (`MarkedSit`)
- Rewrite: `crates/pulse-core/examples/breath_score.rs`
- Test: `crates/pulse-core/tests/session.rs`, `crates/pulse-core/tests/analysis_breath.rs`, `crates/pulse-core/tests/agreement.rs`, `crates/pulse-core/tests/breath_fixtures.rs` (new)

**Interfaces:**
- Produces: `Session.inhale: Option<[f64; 3]>`; `pulse_core::analysis::breath::learn_inhale(acc: &AccStream, marks: &[f64]) -> Option<[f64; 3]>` and `LEARN_DETREND_SECS`, `LEARN_SMOOTH_SECS`, `LEARN_SPAN_SECS`, `LEARN_MIN_MARKS`, `LEARN_MIN_AGREEMENT`; `BreathStage::with_inhale(inhale: Option<[f64; 3]>) -> BreathStage`; `Analyzer::with_inhale(inhale: Option<[f64; 3]>) -> Analyzer`; `MarkedSit::learn_inhale(&self) -> Option<[f64; 3]>`; `MarkedSit::score_with(&self, inhale: Option<[f64; 3]>) -> Score`.

- [ ] **Step 1: Write the failing tests**

In `crates/pulse-core/tests/session.rs`, in `sample_session`, after the `events: vec![ … ],` field add:

```rust
        inhale: None,
```

and add at the end of the file:

```rust
#[test]
fn a_taught_session_keeps_the_way_its_sitter_breathes_in() {
    let mut session = sample_session();
    session.inhale = Some([-0.15, -0.38, -0.91]);
    assert_eq!(as_value(&session)["inhale"][2], -0.91);
    assert_eq!(
        Session::from_json(&session.to_json().unwrap()).unwrap(),
        session
    );
}

#[test]
fn an_untaught_session_writes_no_inhale() {
    assert!(as_value(&sample_session()).get("inhale").is_none());
}
```

In `crates/pulse-core/tests/analysis_breath.rs`, replace `fn run` with these two functions:

```rust
fn run(
    chest: &Chest,
    seconds: f64,
    swing_bpm: f64,
    moving: impl Fn(f64) -> bool,
) -> Vec<BreathOutput> {
    drive(BreathStage::new(), chest, seconds, swing_bpm, moving, None)
}

fn drive(
    mut stage: BreathStage,
    chest: &Chest,
    seconds: f64,
    swing_bpm: f64,
    moving: impl Fn(f64) -> bool,
    reset_at: Option<f64>,
) -> Vec<BreathOutput> {
    let beats = heart_beats(seconds, swing_bpm);
    let mut next_beat = 0;
    let mut out = Vec::new();
    for n in 0..(seconds * HZ) as usize {
        let at = n as f64 / HZ;
        if reset_at == Some(at) {
            stage.reset();
        }
        out.extend(stage.push_sample(at, chest_sample(chest, at), moving(at)));
        while next_beat < beats.len() && beats[next_beat].at <= at - HEART_LAG_SECS {
            stage.push_beat(&beats[next_beat]);
            next_beat += 1;
        }
    }
    out
}
```

replace `const UPRIGHT: Chest = …;` with:

```rust
fn assert_on_high_points(inhales: &[f64]) {
    assert!(!inhales.is_empty());
    for &at in inhales {
        let cycles = at * BREATH_HZ - 0.25;
        let off_secs = (cycles - cycles.round()).abs() / BREATH_HZ;
        assert!(off_secs < 1.0, "inhale at {at} should sit on a high point");
    }
}

const UPRIGHT: Chest = Chest {
    axis: [0.0, 0.0, 1.0],
    amplitude_mg: 15.0,
};

const INVERTED: Chest = Chest {
    axis: [0.0, 0.0, -1.0],
    amplitude_mg: 15.0,
};
```

and replace `without_a_heart_swing_an_upside_down_strap_stays_upside_down` with it and three new tests:

```rust
#[test]
fn without_a_heart_swing_an_upside_down_strap_stays_upside_down() {
    let inhales = events(
        &run(&INVERTED, 240.0, 0.0, |_| false),
        BreathKind::Inhale,
        90.0,
    );
    assert_on_high_points(&inhales);
}

#[test]
fn a_taught_direction_sets_an_upside_down_strap_right_without_the_heart() {
    let taught = BreathStage::with_inhale(Some([0.0, 0.0, -1.0]));
    let out = drive(taught, &INVERTED, 240.0, 0.0, |_| false, None);
    assert_on_true_inhales(&events(&out, BreathKind::Inhale, 30.0));
}

#[test]
fn a_taught_direction_outweighs_the_heart() {
    let taught_backwards = BreathStage::with_inhale(Some([0.0, 0.0, 1.0]));
    let out = drive(taught_backwards, &INVERTED, 240.0, 5.0, |_| false, None);
    assert_on_high_points(&events(&out, BreathKind::Inhale, 90.0));
}

#[test]
fn a_taught_direction_survives_a_reset() {
    let taught_backwards = BreathStage::with_inhale(Some([0.0, 0.0, 1.0]));
    let out = drive(
        taught_backwards,
        &INVERTED,
        360.0,
        5.0,
        |_| false,
        Some(120.0),
    );
    assert_on_high_points(&events(&out, BreathKind::Inhale, 210.0));
}
```

In `crates/pulse-core/tests/agreement.rs`, replace `fn true_inhales` with:

```rust
fn true_inhales(until: f64) -> Vec<f64> {
    phase_crossings(1.5 * std::f64::consts::PI, until)
}

fn true_exhales(until: f64) -> Vec<f64> {
    phase_crossings(0.5 * std::f64::consts::PI, until)
}

fn phase_crossings(target: f64, until: f64) -> Vec<f64> {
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
```

(the body of `phase_crossings` is the old body of `true_inhales` without its `let target` line), and add at the end of the file:

```rust
fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a.iter().zip(&b).map(|(x, y)| x * y).sum()
}

/// A sitter's mark comes a moment after the breath it marks.
const REACTION_SECS: f64 = 1.0;

fn marked_at(breaths: Vec<f64>) -> MarkedSit {
    let marks = breaths.into_iter().map(|at| at + REACTION_SECS).collect();
    MarkedSit::from_session(&ten_minutes(), marks).expect("the simulated sit has motion")
}

#[test]
fn marks_on_the_out_breaths_teach_the_opposite_way_to_marks_on_the_in_breaths() {
    let breathing_in = marked_at(true_inhales(600.0))
        .learn_inhale()
        .expect("in-breaths teach");
    let breathing_out = marked_at(true_exhales(600.0))
        .learn_inhale()
        .expect("out-breaths teach");
    assert!(
        dot(breathing_in, breathing_out) < -0.9,
        "{breathing_in:?} vs {breathing_out:?}"
    );
}

#[test]
fn a_taught_direction_is_a_unit_vector() {
    let inhale = marked_at(true_inhales(600.0))
        .learn_inhale()
        .expect("in-breaths teach");
    assert!((dot(inhale, inhale) - 1.0).abs() < 1e-9, "{inhale:?}");
}

#[test]
fn a_sit_read_with_the_direction_its_marks_teach_meets_the_bar() {
    let sit = marked_at(true_inhales(600.0));
    let inhale = sit.learn_inhale().expect("in-breaths teach");
    assert!(sit.score_with(Some(inhale)).meets_bar());
}

#[test]
fn a_sit_read_with_the_opposite_direction_finds_its_out_breaths_instead() {
    let sit = marked_at(true_inhales(600.0));
    let inhale = sit.learn_inhale().expect("in-breaths teach");
    let backwards = sit.score_with(Some(inhale.map(|x| -x))).agreement;
    assert!(
        backwards.matched_share().unwrap_or(0.0) < 0.5,
        "{backwards:?}"
    );
}

#[test]
fn fewer_than_eight_marks_teach_nothing() {
    let seven = true_inhales(600.0).into_iter().take(7).collect();
    assert_eq!(marked_at(seven).learn_inhale(), None);
}

#[test]
fn marks_that_disagree_teach_nothing() {
    let mut mixed: Vec<f64> = true_inhales(600.0).into_iter().step_by(2).collect();
    mixed.extend(true_exhales(600.0).into_iter().skip(1).step_by(2));
    mixed.sort_by(f64::total_cmp);
    assert_eq!(marked_at(mixed).learn_inhale(), None);
}
```

The simulated marks come 1 s after each breath: a mark placed exactly at the bottom of an even breath teaches nothing, since the chest is level across it, and a real sitter's mark always trails the breath.

Create `crates/pulse-core/tests/breath_fixtures.rs`:

```rust
//! The bar pulse's breaths hold on the author's marked sits, each read with the
//! in-breath direction another sit's marks taught, as `pulse sit --teach` would.

use pulse_core::analysis::agreement::{MarkedSit, Score};

fn fixture(name: &str) -> MarkedSit {
    let path = format!(
        "{}/tests/fixtures/breath/{name}.json",
        env!("CARGO_MANIFEST_DIR")
    );
    let bytes = std::fs::read(&path).unwrap_or_else(|err| panic!("couldn't read {path}: {err}"));
    serde_json::from_slice(&bytes)
        .unwrap_or_else(|err| panic!("{name} isn't a breath fixture: {err}"))
}

fn taught(name: &str, teacher: &str) -> Score {
    let inhale = fixture(teacher)
        .learn_inhale()
        .unwrap_or_else(|| panic!("{teacher}'s marks teach no direction"));
    fixture(name).score_with(Some(inhale))
}

#[test]
fn a_natural_sit_meets_the_bar() {
    let score = taught("natural", "shifting");
    assert!(score.meets_bar(), "{score:?}");
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test --locked -p pilgrim-pulse-core --test session --test analysis_breath --test agreement --test breath_fixtures`
Expected: FAIL to compile: "struct `Session` has no field named `inhale`", "no field `inhale` on type `Session`", no function `with_inhale` on `BreathStage`, and "no method named `learn_inhale`" and "no method named `score_with` found for struct `MarkedSit`".

- [ ] **Step 3: Teach the session, the breath stage, the analyzer and the score**

In `crates/pulse-core/src/session.rs`, in `pub struct Session`, after `pub events: Vec<Event>,` add:

```rust
    /// Which way the sitter's chest moves as an in-breath begins, in the strap's axes,
    /// as pulse learned it with `pulse sit --teach`; none when pulse guesses.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inhale: Option<[f64; 3]>,
```

In `crates/pulse-core/src/sim.rs` (`simulated_session`) and `crates/pulse-core/src/journal.rs` (`assemble`), add `inhale: None,` as the last field of the `Session { … }` literal, after `events`.

In `crates/pulse-core/src/analysis/breath.rs`, replace the module comment with:

```rust
//! Breathing from the chest accelerometer: a live signal for scenes and
//! confirmed inhale/exhale events for analysis. Which way is in comes from the
//! sitter's own marks when pulse was taught it (`pulse sit --teach`); otherwise
//! the heart decides, since it speeds up on the inhale.
```

after `use super::beats::Beat;` add:

```rust
use crate::session::AccStream;
```

after `pub const MIN_HYSTERESIS_MG: f64 = 8.0;` add:

```rust
pub const LEARN_DETREND_SECS: f64 = 60.0;
pub const LEARN_SMOOTH_SECS: f64 = 1.5;
pub const LEARN_SPAN_SECS: f64 = 2.0;
pub const LEARN_MIN_MARKS: usize = 8;
pub const LEARN_MIN_AGREEMENT: f64 = 0.7;
```

add the field `inhale: Option<[f64; 3]>,` to `pub struct BreathStage` after `last_sample_at: f64,`, and `inhale: None,` to the literal in `BreathStage::new` after `last_sample_at: f64::NEG_INFINITY,`. After `BreathStage::new` add:

```rust
    /// A breath stage that reads `inhale` as the in-breath direction, or guesses it
    /// from the heart without one.
    pub fn with_inhale(inhale: Option<[f64; 3]>) -> BreathStage {
        BreathStage {
            inhale,
            ..BreathStage::new()
        }
    }
```

at the start of `fn vote` add:

```rust
        if self.inhale.is_some() {
            return;
        }
```

in `pub fn reset`, replace `*self = BreathStage::new();` with:

```rust
        *self = BreathStage::with_inhale(self.inhale);
```

in `fn update_direction`, replace `let mut v = self.direction.unwrap_or_else(|| {` with:

```rust
        let mut v = self.direction.or(self.inhale).unwrap_or_else(|| {
```

and replace the first two lines of the closing `match`:

```rust
        match self.direction {
            Some(previous) if dot(v, previous) < 0.0 => v = v.map(|x| -x),
```

with:

```rust
        match self.inhale.or(self.direction) {
            Some(toward) if dot(v, toward) < 0.0 => v = v.map(|x| -x),
```

Then add at the end of the file:

```rust
/// The direction the chest's motion takes as an in-breath begins, in the strap's axes,
/// learned from in-breaths a sitter marked: the average change across each mark of the
/// motion, detrended over a minute and smoothed over a second and a half. None with
/// fewer than LEARN_MIN_MARKS usable marks, or when fewer than LEARN_MIN_AGREEMENT of
/// them agree with the average.
pub fn learn_inhale(acc: &AccStream, marks: &[f64]) -> Option<[f64; 3]> {
    let rate = f64::from(acc.rate_hz.max(1));
    let mut samples: Vec<(f64, [f64; 3])> = Vec::new();
    for frame in &acc.frames {
        let n = frame.xyz.len() / 3;
        for k in 0..n {
            let at = frame.at - (n - 1 - k) as f64 / rate;
            samples.push((at, [0, 1, 2].map(|a| f64::from(frame.xyz[3 * k + a]))));
        }
    }
    samples.sort_by(|a, b| a.0.total_cmp(&b.0));
    if samples.len() < 2 {
        return None;
    }
    let centered = |values: &[[f64; 3]], half: usize| -> Vec<[f64; 3]> {
        let mut prefix = vec![[0.0; 3]; values.len() + 1];
        for (i, v) in values.iter().enumerate() {
            prefix[i + 1] = [0, 1, 2].map(|a| prefix[i][a] + v[a]);
        }
        (0..values.len())
            .map(|i| {
                let (lo, hi) = (i.saturating_sub(half), (i + half + 1).min(values.len()));
                [0, 1, 2].map(|a| (prefix[hi][a] - prefix[lo][a]) / (hi - lo) as f64)
            })
            .collect()
    };
    let raw: Vec<[f64; 3]> = samples.iter().map(|s| s.1).collect();
    let trend = centered(&raw, (LEARN_DETREND_SECS * rate / 2.0) as usize);
    let detrended: Vec<[f64; 3]> = raw
        .iter()
        .zip(&trend)
        .map(|(v, t)| [0, 1, 2].map(|a| v[a] - t[a]))
        .collect();
    let smooth = centered(&detrended, (LEARN_SMOOTH_SECS * rate / 2.0) as usize);
    let times: Vec<f64> = samples.iter().map(|s| s.0).collect();
    let at = |t: f64| -> Option<[f64; 3]> {
        let i = times.partition_point(|&x| x < t);
        (i > 0 && i < times.len()).then(|| smooth[i])
    };
    let changes: Vec<[f64; 3]> = marks
        .iter()
        .filter_map(|&m| {
            let (before, after) = (at(m - LEARN_SPAN_SECS)?, at(m + LEARN_SPAN_SECS)?);
            Some([0, 1, 2].map(|a| after[a] - before[a]))
        })
        .collect();
    if changes.len() < LEARN_MIN_MARKS {
        return None;
    }
    let n = changes.len() as f64;
    let mean: [f64; 3] = [0, 1, 2].map(|a| changes.iter().map(|c| c[a]).sum::<f64>() / n);
    let size = dot(mean, mean).sqrt();
    if size <= f64::EPSILON {
        return None;
    }
    let unit = mean.map(|x| x / size);
    let agreeing = changes.iter().filter(|c| dot(**c, unit) > 0.0).count() as f64;
    (agreeing / n >= LEARN_MIN_AGREEMENT).then_some(unit)
}
```

In `crates/pulse-core/src/analysis/mod.rs`, replace the head of `Analyzer::new`:

```rust
    pub fn new() -> Analyzer {
        Analyzer {
```

with:

```rust
    pub fn new() -> Analyzer {
        Analyzer::with_inhale(None)
    }

    /// An analyzer that reads `inhale` as the in-breath direction, or guesses it without one.
    pub fn with_inhale(inhale: Option<[f64; 3]>) -> Analyzer {
        Analyzer {
```

in it replace `breath: BreathStage::new(),` with `breath: BreathStage::with_inhale(inhale),`, and in `pub fn analyze` replace `let mut analyzer = Analyzer::new();` with:

```rust
    let mut analyzer = Analyzer::with_inhale(session.inhale);
```

In `crates/pulse-core/src/analysis/agreement.rs`, before `use super::coupling::{MAX_CYCLE_SECS, MIN_CYCLE_SECS};` add:

```rust
use super::breath::learn_inhale;
```

add `inhale: None,` as the last field of the `Session { … }` literal in `MarkedSit::session`, after `events`, and replace the head of `score`:

```rust
    /// How pulse's breaths in this sit agree with its marks.
    pub fn score(&self) -> Score {
        let analysis = analyze(&self.session());
```

with:

```rust
    /// How pulse's breaths in this sit agree with its marks.
    pub fn score(&self) -> Score {
        self.score_with(None)
    }

    /// The in-breath direction this sit's marks teach, as `pulse sit --teach` would learn it.
    pub fn learn_inhale(&self) -> Option<[f64; 3]> {
        learn_inhale(&self.accelerometer, &self.marks)
    }

    /// How pulse's breaths agree with the marks when it reads the sit with `inhale` as
    /// the in-breath direction, or guesses the direction itself without one.
    pub fn score_with(&self, inhale: Option<[f64; 3]>) -> Score {
        let analysis = analyze(&Session {
            inhale,
            ..self.session()
        });
```

Replace `crates/pulse-core/examples/breath_score.rs` with:

```rust
//! Prints how pulse's breaths agree with each breath fixture's marks, for
//! tuning breath detection against real sits: once as pulse guesses the
//! in-breath direction itself, and once taught it by the next fixture's marks,
//! as `pulse sit --teach` would.
//!
//! cargo run -p pilgrim-pulse-core --example breath_score

use std::fs;
use std::path::{Path, PathBuf};

use pulse_core::analysis::agreement::{MarkedSit, Score};

fn fixtures(folder: &Path) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = fs::read_dir(folder)
        .map(|entries| {
            entries
                .filter_map(|entry| entry.ok().map(|entry| entry.path()))
                .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
                .collect()
        })
        .unwrap_or_default();
    paths.sort();
    paths
}

fn name(path: &Path) -> String {
    path.file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

fn load(path: &Path) -> MarkedSit {
    let name = name(path);
    let bytes = fs::read(path).unwrap_or_else(|err| panic!("couldn't read {name}: {err}"));
    serde_json::from_slice(&bytes)
        .unwrap_or_else(|err| panic!("{name} isn't a breath fixture: {err}"))
}

fn or_dash(value: Option<f64>, show: impl Fn(f64) -> String) -> String {
    value.map_or_else(|| "-".to_string(), show)
}

fn row(fixture: &str, reading: &str, score: &Score) {
    let a = &score.agreement;
    let share = |value: Option<f64>| or_dash(value, |s| format!("{:.0}%", s * 100.0));
    let rate = |value: Option<f64>| or_dash(value, |r| format!("{r:.1}/min"));
    println!(
        "{:<10} {:<18} {:>6} {:>8} {:>6} {:>7} {:>8} {:>8} {:>5}",
        fixture,
        reading,
        a.marks,
        share(a.matched_share()),
        share(a.extra_share()),
        a.missed(),
        rate(a.marked_rate),
        rate(score.pulse_rate),
        if score.meets_bar() { "meets" } else { "short" }
    );
}

fn main() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/breath");
    let paths = fixtures(&folder);
    if paths.is_empty() {
        println!("no breath fixtures in {}", folder.display());
        return;
    }
    let sits: Vec<MarkedSit> = paths.iter().map(|path| load(path)).collect();
    println!(
        "{:<10} {:<18} {:>6} {:>8} {:>6} {:>7} {:>8} {:>8} {:>5}",
        "fixture", "reading", "marks", "matched", "extra", "missed", "marked", "pulse", "bar"
    );
    for (i, (path, sit)) in paths.iter().zip(&sits).enumerate() {
        let fixture = name(path);
        row(&fixture, "guessed", &sit.score());
        let teacher = (i + 1) % sits.len();
        match sits[teacher].learn_inhale() {
            Some(inhale) => row(
                &fixture,
                &format!("taught by {}", name(&paths[teacher])),
                &sit.score_with(Some(inhale)),
            ),
            None => println!(
                "{fixture:<10} {} teaches no direction",
                name(&paths[teacher])
            ),
        }
    }
}
```

- [ ] **Step 4: Run them to see them pass**

Run: `cargo fmt --all && cargo test --locked -p pilgrim-pulse-core --test session --test analysis_breath --test agreement --test breath_fixtures`
Expected: PASS: 29 in `agreement`, 13 in `analysis_breath`, 1 in `breath_fixtures`, 13 in `session`.

- [ ] **Step 5: Read the report**

Run: `cargo run --locked -p pilgrim-pulse-core --example breath_score`
Expected (teaching alone, on the old settings):

```
fixture    reading             marks  matched  extra  missed   marked    pulse   bar
natural    guessed                40      55%    45%      18  4.3/min  4.3/min short
natural    taught by shifting     40      92%     8%       3  4.3/min  4.3/min meets
shifting   guessed                53      62%    35%      20  5.8/min  5.9/min short
shifting   taught by slow         53      81%    17%      10  5.8/min  6.0/min short
slow       guessed                15      27%    69%      11        -        - short
slow       taught by natural      15      33%    67%      10        -        - short
```

- [ ] **Step 6: Check the whole workspace and commit**

Run: `cargo clippy --locked --workspace --all-targets -- -D warnings && cargo test --locked --workspace`
Expected: no warnings; every test passes (593).

```bash
git add crates/pulse-core/src/session.rs crates/pulse-core/src/sim.rs crates/pulse-core/src/journal.rs crates/pulse-core/src/analysis/breath.rs crates/pulse-core/src/analysis/mod.rs crates/pulse-core/src/analysis/agreement.rs crates/pulse-core/examples/breath_score.rs crates/pulse-core/tests/session.rs crates/pulse-core/tests/analysis_breath.rs crates/pulse-core/tests/agreement.rs crates/pulse-core/tests/breath_fixtures.rs
git commit -m "Let pulse read breaths the way the sitter's marks taught it

The heart's vote on which way is in was weak on real sits, so pulse often
read the breath upside down. A direction learned from marked in-breaths
now points the chest's axis and turns the vote off; natural meets the bar
taught by another sit's marks.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2: Retune the breath stage against the marked sits

**Files:**
- Modify: `crates/pulse-core/src/analysis/breath.rs` (constants), `crates/pulse-core/src/analysis/coupling.rs` (`MAX_CYCLE_SECS`, `Context`, `process`), `crates/pulse-core/src/analysis/mod.rs` (`Analyzer`), `crates/pulse-core/src/analysis/agreement.rs` (`score_with`, `agreement` doc), `crates/pulse-core/src/analysis/summary.rs` (`ANALYSIS_VERSION`)
- Test: `crates/pulse-core/tests/analysis_coupling.rs`, `crates/pulse-core/tests/agreement.rs`, `crates/pulse-core/tests/analysis_truth.rs`, `crates/pulse-core/tests/breath_fixtures.rs`, `tests/index.rs`; regenerate `crates/pulse-core/tests/references/{corona-zazen-400s,seal-breath-12min-2110,seal-zazen-20min-0640,seal-zazen-60min-0530}.ppm`

**Interfaces:**
- Consumes: `MarkedSit::learn_inhale`, `MarkedSit::score_with` (Task 1).
- Produces: `coupling::Context.heart_gaps: &[(f64, f64)]`; `MAX_CYCLE_SECS = 40.0`; `ANALYSIS_VERSION = 3`.

- [ ] **Step 1: Write the failing tests**

In `crates/pulse-core/tests/analysis_coupling.rs`, in both `Context { … }` literals (in `cycles_across_movement_or_gaps_are_left_out` and `low_signal_keeps_the_breath_but_not_the_swing`), after the `gaps:` line add:

```rust
        heart_gaps: &[],
```

in `impossible_cycles_are_rejected`, replace `&[5.0, 5.5, 40.0, 50.0]` with `&[5.0, 5.5, 50.0, 60.0]`, and after that test add:

```rust
#[test]
fn a_breath_of_thirty_seconds_is_counted() {
    let (stage, _) = run(&[5.0, 35.0, 65.0], 5.0, 10.0, Context::default());
    assert_eq!(stage.rates(), &[2.0, 2.0]);
}

#[test]
fn a_heart_gap_keeps_the_breath_but_not_the_swing() {
    let heart_gaps = [(30.0, 31.0)];
    let context = Context {
        movements: &[],
        gaps: &[],
        heart_gaps: &heart_gaps,
        low_signal: &[],
    };
    let (stage, out) = run(&every(10.0, 7, 7.5), 5.0, 10.0, context);
    assert_eq!((stage.rates().len(), swings(&out).len()), (6, 5));
}
```

In `crates/pulse-core/tests/agreement.rs`, replace `a_heart_gap_is_left_out_as_pulse_leaves_it_out_of_its_own_rate` with:

```rust
#[test]
fn a_heart_gap_doesnt_cut_breaths_from_the_rate() {
    let mut sit = ten_minutes();
    sit.streams
        .heart_rate
        .retain(|sample| !(200.0..260.0).contains(&sample.at));
    let score = MarkedSit::from_session(&sit, true_inhales(600.0))
        .unwrap()
        .score();
    assert!(
        !score.left_out.iter().any(|&(s, e)| s < 230.0 && e > 230.0),
        "{:?}",
        score.left_out
    );
}
```

In `crates/pulse-core/tests/analysis_truth.rs` (`the_summary_carries_the_version_and_the_sit`), replace `assert_eq!(json["analysisVersion"], 2);` with `assert_eq!(json["analysisVersion"], 3);`.

In `tests/index.rs`, before `use pulse_core::analysis::{analyze, session_duration};` add `use pulse_core::analysis::summary::ANALYSIS_VERSION;`, and in `an_index_from_before_seals_is_rebuilt_with_them` replace `assert_eq!(read_index(dir.path()).analysis_version, 2);` with:

```rust
    assert_eq!(read_index(dir.path()).analysis_version, ANALYSIS_VERSION);
```

In `crates/pulse-core/tests/breath_fixtures.rs`, replace `use pulse_core::analysis::agreement::{MarkedSit, Score};` with `use pulse_core::analysis::agreement::{MarkedSit, RATE_BAR, Score};`, and add at the end of the file:

```rust
/// Whether the sit's breaths hold a floor below the bar: the rate as close, at least
/// `matched` of the marks matched, and at most `extra` of the inhales unmatched.
fn holds_floor(score: &Score, matched: f64, extra: f64) -> bool {
    let a = &score.agreement;
    let rate = match (score.pulse_rate, a.marked_rate) {
        (Some(pulse), Some(marked)) => (pulse - marked).abs() <= RATE_BAR,
        _ => false,
    };
    rate && a.matched_share().is_some_and(|share| share >= matched)
        && a.extra_share().is_some_and(|share| share <= extra)
}

#[test]
fn a_slow_sit_holds_its_floor() {
    let score = taught("slow", "natural");
    assert!(holds_floor(&score, 0.85, 0.15), "{score:?}");
}

#[test]
fn a_sit_with_shifts_in_posture_holds_its_floor() {
    let score = taught("shifting", "slow");
    assert!(holds_floor(&score, 0.75, 0.15), "{score:?}");
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test --locked --no-fail-fast -p pilgrim-pulse-core --test analysis_coupling --test agreement --test analysis_truth --test breath_fixtures`
Expected: `analysis_coupling` fails to compile ("struct `Context<'_>` has no field named `heart_gaps`"); FAIL: `a_heart_gap_doesnt_cut_breaths_from_the_rate`, `the_summary_carries_the_version_and_the_sit`, `a_slow_sit_holds_its_floor` (no rate: its 30 s breaths are past 20 s) and `a_sit_with_shifts_in_posture_holds_its_floor` (17% extra). `a_natural_sit_meets_the_bar` passes. `tests/index.rs` passes before and after: it now names the constant.

- [ ] **Step 3: Retune**

In `crates/pulse-core/src/analysis/breath.rs`, change these constants:

```rust
pub const DETREND_SECS: f64 = 60.0;
```

```rust
pub const SMOOTH_SAMPLES: usize = 125;
pub const SMOOTH_DELAY_SECS: f64 = 1.25;
```

```rust
pub const RMS_SECS: f64 = 60.0;
pub const HYSTERESIS_FRACTION: f64 = 0.65;
```

(they were 20.0; 50 and 0.5; 30.0 and 0.5).

In `crates/pulse-core/src/analysis/coupling.rs`, set `pub const MAX_CYCLE_SECS: f64 = 40.0;`, add `pub heart_gaps: &'a [(f64, f64)],` to `pub struct Context` after `pub gaps: &'a [(f64, f64)],`, and in `fn process` replace `if overlaps(context.low_signal) {` with:

```rust
        if overlaps(context.heart_gaps) || overlaps(context.low_signal) {
```

In `crates/pulse-core/src/analysis/mod.rs`, add `heart_gaps: Vec<(f64, f64)>,` to `pub struct Analyzer` after `gaps: Vec<(f64, f64)>,`, and `heart_gaps: Vec::new(),` to the literal in `Analyzer::with_inhale` after `gaps: Vec::new(),`. In `pub fn finish`, replace `self.gaps.len()` with `self.heart_gaps.len()` in both the `closed_before` and the `recovered` lines. In `handle_beats`, where a beat closes a heart gap, replace `self.gaps.push((start, beat.at));` with:

```rust
                        self.heart_gaps.push((start, beat.at));
```

and in both `Context { … }` literals (in `finish` and in `advance_coupling`), after `gaps: &self.gaps,` add:

```rust
            heart_gaps: &self.heart_gaps,
```

In `crates/pulse-core/src/analysis/agreement.rs`, replace `use super::{BreathKind, MIN_BREATH_CYCLES, Output, analyze, session_duration};` with:

```rust
use super::{BreathKind, GapKind, MIN_BREATH_CYCLES, Output, analyze, session_duration};
```

in `score_with` replace the arm:

```rust
                Output::Movement { start, end } | Output::Gap { start, end, .. } => {
                    left_out.push((*start, *end));
                }
```

with:

```rust
                Output::Movement { start, end }
                | Output::Gap {
                    start,
                    end,
                    kind: GapKind::Motion,
                } => left_out.push((*start, *end)),
```

and in the doc comment of `pub fn agreement`, replace `(movements and data gaps, which pulse leaves out of` with `(movements and gaps in the motion, which pulse leaves out of`.

In `crates/pulse-core/src/analysis/summary.rs`, set `pub const ANALYSIS_VERSION: u32 = 3;`.

- [ ] **Step 4: Run them to see them pass**

Run: `cargo fmt --all && cargo test --locked -p pilgrim-pulse-core --test analysis_coupling --test agreement --test analysis_truth --test breath_fixtures && cargo test --locked --test index`
Expected: PASS: 29 in `agreement`, 11 in `analysis_coupling`, 25 in `analysis_truth`, 3 in `breath_fixtures`; 20 in `index`.

- [ ] **Step 5: Redraw the reference images, and look at them**

Run: `cargo test --locked -p pilgrim-pulse-core --test references`
Expected: FAIL: `seal_of_a_short_evening_breath_sit`, `corona_six_minutes_into_a_sit`, `seal_of_a_twenty_minute_morning_zazen`, `seal_of_an_hour_before_dawn` (the breaths moved).

Run: `PULSE_UPDATE_REFERENCES=1 cargo test --locked -p pilgrim-pulse-core --test references`, then convert the four changed images and look at each beside its old version (`git show HEAD:<path> > old.ppm`), for example `magick crates/pulse-core/tests/references/seal-breath-12min-2110.ppm new.png`.
Expected: PASS (6). The seals keep their shape and rings; breath dashes shift and thin a little (about 3–9% of pixels in the seals, 35% in the Corona frame, whose breathing ring moves). Nothing is blank or broken.

- [ ] **Step 6: Read the report**

Run: `cargo run --locked -p pilgrim-pulse-core --example breath_score`
Expected:

```
fixture    reading             marks  matched  extra  missed   marked    pulse   bar
natural    guessed                40      65%    33%      14  4.5/min  4.4/min short
natural    taught by shifting     40      98%     0%       1  4.5/min  4.4/min meets
shifting   guessed                53      66%    19%      18  5.8/min  5.7/min short
shifting   taught by slow         53      77%    11%      12  5.8/min  5.7/min short
slow       guessed                15      60%    31%       6  2.1/min  2.2/min short
slow       taught by natural      15      87%    13%       2  2.1/min  2.1/min short
```

(`short` on slow and shifting is against the full bar; their tests hold the floors.)

- [ ] **Step 7: Check the whole workspace and commit**

Run: `cargo clippy --locked --workspace --all-targets -- -D warnings && cargo test --locked --workspace`
Expected: no warnings; every test passes (597).

```bash
git add crates/pulse-core/src/analysis/breath.rs crates/pulse-core/src/analysis/coupling.rs crates/pulse-core/src/analysis/mod.rs crates/pulse-core/src/analysis/agreement.rs crates/pulse-core/src/analysis/summary.rs crates/pulse-core/tests/analysis_coupling.rs crates/pulse-core/tests/agreement.rs crates/pulse-core/tests/analysis_truth.rs crates/pulse-core/tests/breath_fixtures.rs tests/index.rs crates/pulse-core/tests/references/corona-zazen-400s.ppm crates/pulse-core/tests/references/seal-breath-12min-2110.ppm crates/pulse-core/tests/references/seal-zazen-20min-0640.ppm crates/pulse-core/tests/references/seal-zazen-60min-0530.ppm
git commit -m "Retune breath detection against the marked sits

A 20 s detrend flattened slow breaths, 1 s of smoothing let heartbeat
bumps split them, gaps in the heart data voided breaths the motion still
carried, and breaths past 20 s weren't counted. Slow and shifting now
hold their floors; the analysis version goes to 3 so old sits redraw.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3: Keep the direction with the strap and record it in each sit

**Files:**
- Modify: `crates/pulse-core/src/journal.rs` (`Header`, `assemble`), `crates/pulse-core/src/live.rs` (`LiveSit`), `src/sit.rs` (`SitSetup`, `run_sit`), `src/config.rs` (`State`), `src/commands.rs` (`sit`, `devices`)
- Test: `crates/pulse-core/tests/journal.rs`, `tests/store.rs`, `tests/sit_flow.rs`, `tests/config.rs`; `tests/sit_scene.rs` and `tests/simulated.rs` only gain the new field

**Interfaces:**
- Consumes: `Session.inhale`, `Analyzer::with_inhale` (Task 1).
- Produces: `Header.inhale: Option<[f64; 3]>`; `SitSetup.inhale: Option<[f64; 3]>`; `State.inhale: Option<[f64; 3]>`; `State::remember(&mut self, device: &str) -> bool`.

- [ ] **Step 1: Write the failing tests**

In `crates/pulse-core/tests/journal.rs`, add `inhale: None,` as the last field of the `Header { … }` literal in `fn header`, and add at the end of the file:

```rust
#[test]
fn a_journal_header_from_pulse_0_1_0_reads_without_a_direction() {
    let written_by_0_1_0 = serde_json::to_string(&header(true, true)).unwrap();
    assert!(!written_by_0_1_0.contains("inhale"));
    let read: Header = serde_json::from_str(&written_by_0_1_0).unwrap();
    assert_eq!(read.inhale, None);
}
```

In `tests/store.rs`, add `inhale: None,` as the last field of the `Header { … }` literal in `fn header`, and add at the end of the file:

```rust
#[test]
fn finalize_keeps_the_in_breath_the_sit_was_recorded_with() {
    let dir = tempdir().unwrap();
    let header = Header {
        inhale: Some([0.0, -0.6, -0.8]),
        ..header("taught")
    };
    let mut journal = JournalWriter::create(&dir.path().join("journal"), &header).unwrap();
    journal.append(&beat(1.0)).unwrap();
    journal.flush().unwrap();
    let saved = finalize(
        journal.path(),
        &dir.path().join("sits"),
        Some("2026-12-16T07:50:00-08:00".into()),
        None,
    )
    .unwrap();
    let session = Session::from_json(&fs::read(&saved).unwrap()).unwrap();
    assert_eq!(session.inhale, Some([0.0, -0.6, -0.8]));
}
```

In every `SitSetup { … }` literal in `tests/sit_flow.rs` (five), `tests/sit_scene.rs` (`fn setup`) and `tests/simulated.rs`, after the `marks:` line add:

```rust
        inhale: None,
```

and add at the end of `tests/sit_flow.rs`:

```rust
#[tokio::test(start_paused = true)]
async fn a_sit_records_the_in_breath_it_was_given() {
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
        id: "taught".into(),
        settings: settings(Some(1)),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
        marks: None,
        inhale: Some([0.0, -0.6, -0.8]),
    };
    let strap = tokio::spawn(async move {
        for _ in 0..3 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(70)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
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
    assert_eq!(session.inhale, Some([0.0, -0.6, -0.8]));
}
```

In `tests/config.rs`, in `state_round_trips`, add `inhale: Some([-0.1, -0.4, -0.9]),` to the `State` literal after `last_practice`, and add at the end of the file:

```rust
#[test]
fn remembering_another_strap_forgets_the_in_breath_taught_with_the_last() {
    let mut state = State {
        device: Some("Polar H10 A1B2C3D4".into()),
        last_practice: None,
        inhale: Some([-0.1, -0.4, -0.9]),
    };
    assert!(state.remember("Polar H10 E5F6A7B8"));
    assert_eq!(state.device.as_deref(), Some("Polar H10 E5F6A7B8"));
    assert_eq!(state.inhale, None);
}

#[test]
fn remembering_the_same_strap_keeps_its_in_breath() {
    let mut state = State {
        device: Some("Polar H10 A1B2C3D4".into()),
        last_practice: None,
        inhale: Some([-0.1, -0.4, -0.9]),
    };
    assert!(!state.remember("Polar H10 A1B2C3D4"));
    assert_eq!(state.inhale, Some([-0.1, -0.4, -0.9]));
}

#[test]
fn a_state_from_before_teaching_loads_without_a_direction() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("state.toml");
    fs::write(
        &path,
        "device = \"Polar H10 A1B2C3D4\"\nlast_practice = \"metta\"\n",
    )
    .unwrap();
    assert_eq!(load_state(&path).unwrap().inhale, None);
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test --locked -p pilgrim-pulse-core --test journal; cargo test --locked --test store --test sit_flow --test sit_scene --test simulated --test config`
Expected: FAIL to compile: "struct `Header` has no field named `inhale`", "struct `SitSetup` has no field named `inhale`", "struct `State` has no field named `inhale`", "no field `inhale` on type `State`" and "no method named `remember` found for struct `State`".

- [ ] **Step 3: Carry the direction from the state into each sit**

In `crates/pulse-core/src/journal.rs`, in `pub struct Header`, after `pub accelerometer: bool,` add:

```rust
    /// Which way the sitter's chest moves as an in-breath begins, as pulse learned it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inhale: Option<[f64; 3]>,
```

and in `assemble` replace the `inhale: None,` that Task 1 added with:

```rust
        inhale: header.inhale,
```

In `crates/pulse-core/src/live.rs`, add `inhale: None,` as the last field of the `Header { … }` literal in `Action::Begin` (the browser guesses).

In `src/sit.rs`, in `pub struct SitSetup`, after `pub marks: Option<PathBuf>,` add:

```rust
    /// Which way the sitter's chest moves as an in-breath begins, if pulse has learned it.
    pub inhale: Option<[f64; 3]>,
```

in `run_sit`, add `inhale: setup.inhale,` as the last field of the `Header { … }` literal, and replace `analyzer = Some(Analyzer::new());` with:

```rust
                        analyzer = Some(Analyzer::with_inhale(setup.inhale));
```

In `src/config.rs`, replace `pub struct State` and its derive line with the following. `Eq` comes off the derive, because `f64` isn't `Eq`:

```rust
#[derive(Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct State {
    pub device: Option<String>,
    pub last_practice: Option<String>,
    /// Which way the sitter's chest moves as an in-breath begins, learned with
    /// `pulse sit --teach` for the remembered strap.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inhale: Option<[f64; 3]>,
}

impl State {
    /// Remembers `device` as the strap to look for; true when that changed it. A
    /// different strap may sit on a different chest, so its in-breath is forgotten.
    pub fn remember(&mut self, device: &str) -> bool {
        if self.device.as_deref() == Some(device) {
            return false;
        }
        self.device = Some(device.to_string());
        self.inhale = None;
        true
    }
}
```

In `src/commands.rs` (`sit`), replace:

```rust
        if state.device.as_deref() != Some(link.info.name.as_str()) {
            state.device = Some(link.info.name.clone());
            save_state(&layout.state_file, &state)?;
        }
```

with:

```rust
        if state.remember(&link.info.name) {
            save_state(&layout.state_file, &state)?;
        }
```

after the `let marks = …;` statement add:

```rust
    let inhale = if args.simulate { None } else { state.inhale };
```

add `inhale,` to the `SitSetup { … }` literal after `marks,`, and in `devices` replace `state.device = Some(names[chosen].clone());` with:

```rust
    state.remember(&names[chosen]);
```

- [ ] **Step 4: Run them to see them pass**

Run: `cargo fmt --all && cargo test --locked -p pilgrim-pulse-core --test journal && cargo test --locked --test store --test sit_flow --test sit_scene --test simulated --test config`
Expected: PASS: 10 in `journal`; 12 in `config`, 1 in `simulated`, 7 in `sit_flow`, 9 in `sit_scene`, 9 in `store`.

- [ ] **Step 5: Check the whole workspace and commit**

Run: `cargo clippy --locked --workspace --all-targets -- -D warnings && cargo test --locked --workspace`
Expected: no warnings; every test passes (603).

```bash
git add crates/pulse-core/src/journal.rs crates/pulse-core/src/live.rs crates/pulse-core/tests/journal.rs src/sit.rs src/config.rs src/commands.rs tests/store.rs tests/sit_flow.rs tests/sit_scene.rs tests/simulated.rs tests/config.rs
git commit -m "Keep a taught in-breath with the strap and record it in each sit

The direction lives in the state beside the remembered strap, is
forgotten when the strap changes, and goes into each sit through the
journal header, so a reopened sit reads its breaths as it was recorded.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4: `pulse sit --teach`

**Files:**
- Create: `src/teach.rs`, `tests/teach.rs`
- Modify: `src/store.rs` (`rewrite`), `src/lib.rs`, `src/cli.rs` (`SitArgs`), `src/commands.rs` (`sit`, `report_teaching`), `README.md`

**Interfaces:**
- Consumes: `learn_inhale` (Task 1); `State.inhale`, `SitSetup.inhale`, `Session.inhale` (Tasks 1 and 3); `pulse::marks::read_marks` (part 1).
- Produces: `pulse::store::rewrite(path: &Path, bytes: &[u8]) -> anyhow::Result<()>`; `pulse::teach::{Taught, teach, add_to_sits}`: `teach(sit: &Path, marks: &Path, sits_dir: &Path, state: &mut State) -> Result<Option<Taught>>`, `add_to_sits(sits_dir: &Path, device: &str, inhale: [f64; 3]) -> Result<usize>`, `Taught { marks: usize, earlier_sits: usize }`; `SitArgs.teach: bool`.

- [ ] **Step 1: Write the failing tests**

Create `tests/teach.rs`:

```rust
use std::fs;
use std::path::{Path, PathBuf};

use pulse::config::State;
use pulse::teach::{Taught, teach};
use pulse_core::analysis::agreement::MarkedSit;
use pulse_core::session::Session;
use tempfile::tempdir;

const STRAP: &str = "A1B2C3D4";

fn natural() -> MarkedSit {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/crates/pulse-core/tests/fixtures/breath/natural.json"
    );
    serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
}

fn write_sit(sits: &Path, name: &str, strap: &str, inhale: Option<[f64; 3]>) -> PathBuf {
    let mut session = natural().session();
    session.device.id = strap.into();
    session.inhale = inhale;
    fs::create_dir_all(sits).unwrap();
    let path = sits.join(name);
    fs::write(&path, session.to_json().unwrap()).unwrap();
    path
}

fn write_marks(dir: &Path, marks: &[f64]) -> PathBuf {
    let path = dir.join("marks.jsonl");
    let lines: String = marks
        .iter()
        .map(|at| format!("{{\"at\":{at}}}\n"))
        .collect();
    fs::write(&path, lines).unwrap();
    path
}

fn inhale_in(path: &Path) -> Option<[f64; 3]> {
    Session::from_json(&fs::read(path).unwrap()).unwrap().inhale
}

#[test]
fn teaching_records_the_direction_in_the_sit_and_with_the_strap() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let marks = write_marks(dir.path(), &natural().marks);
    let mut state = State::default();

    let taught = teach(&sit, &marks, &sits, &mut state).unwrap();

    assert_eq!(
        taught,
        Some(Taught {
            marks: natural().marks.len(),
            earlier_sits: 0
        })
    );
    assert!(state.inhale.is_some());
    assert_eq!(inhale_in(&sit), state.inhale);
}

#[test]
fn too_few_marks_teach_nothing_and_change_nothing() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let before = fs::read(&sit).unwrap();
    let marks = write_marks(dir.path(), &natural().marks[..5]);
    let mut state = State::default();

    assert_eq!(teach(&sit, &marks, &sits, &mut state).unwrap(), None);
    assert_eq!(state, State::default());
    assert_eq!(fs::read(&sit).unwrap(), before);
}

#[test]
fn teaching_reaches_only_earlier_sits_from_the_same_strap_that_lack_a_direction() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let earlier = write_sit(&sits, "2026-12-20_0700_breath.pulse.json", STRAP, None);
    let other_strap = write_sit(&sits, "2026-12-21_0700_breath.pulse.json", "E5F6A7B8", None);
    let already = write_sit(
        &sits,
        "2026-12-22_0700_breath.pulse.json",
        STRAP,
        Some([1.0, 0.0, 0.0]),
    );
    let untouched = [fs::read(&other_strap).unwrap(), fs::read(&already).unwrap()];
    let marks = write_marks(dir.path(), &natural().marks);
    let mut state = State::default();

    let taught = teach(&sit, &marks, &sits, &mut state).unwrap().unwrap();

    assert_eq!(taught.earlier_sits, 1);
    assert_eq!(inhale_in(&earlier), state.inhale);
    assert_eq!(fs::read(&other_strap).unwrap(), untouched[0]);
    assert_eq!(fs::read(&already).unwrap(), untouched[1]);
}

#[test]
fn an_earlier_sit_gains_only_the_direction() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let earlier = write_sit(&sits, "2026-12-20_0700_breath.pulse.json", STRAP, None);
    let as_value = |path: &Path| -> serde_json::Value {
        serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
    };
    let before = as_value(&earlier);
    let marks = write_marks(dir.path(), &natural().marks);

    teach(&sit, &marks, &sits, &mut State::default())
        .unwrap()
        .unwrap();

    let mut after = as_value(&earlier);
    assert!(after["inhale"].is_array());
    after.as_object_mut().unwrap().remove("inhale");
    assert_eq!(after, before);
}

#[test]
fn teaching_again_replaces_the_direction_the_teaching_sit_was_recorded_with() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(
        &sits,
        "2026-12-24_1423_breath.pulse.json",
        STRAP,
        Some([1.0, 0.0, 0.0]),
    );
    let marks = write_marks(dir.path(), &natural().marks);
    let mut state = State {
        inhale: Some([1.0, 0.0, 0.0]),
        ..State::default()
    };

    teach(&sit, &marks, &sits, &mut state).unwrap().unwrap();

    assert_ne!(state.inhale, Some([1.0, 0.0, 0.0]));
    assert_eq!(inhale_in(&sit), state.inhale);
}

#[test]
fn rewriting_a_sit_leaves_no_temporary_file() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let marks = write_marks(dir.path(), &natural().marks);

    teach(&sit, &marks, &sits, &mut State::default())
        .unwrap()
        .unwrap();

    let names: Vec<String> = fs::read_dir(&sits)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(names, vec!["2026-12-24_1423_breath.pulse.json".to_string()]);
}

#[test]
fn a_sit_without_motion_teaches_nothing() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let mut session = Session::from_json(&fs::read(&sit).unwrap()).unwrap();
    session.streams.accelerometer = None;
    fs::write(&sit, session.to_json().unwrap()).unwrap();
    let marks = write_marks(dir.path(), &natural().marks);
    let mut state = State::default();

    assert_eq!(teach(&sit, &marks, &sits, &mut state).unwrap(), None);
    assert_eq!(state, State::default());
}

#[test]
fn teaching_passes_over_a_file_that_isnt_a_sit() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let stray = sits.join("2026-12-19_0700_breath.pulse.json");
    fs::write(&stray, b"not a sit").unwrap();
    let marks = write_marks(dir.path(), &natural().marks);

    let taught = teach(&sit, &marks, &sits, &mut State::default()).unwrap();

    assert_eq!(taught.map(|taught| taught.earlier_sits), Some(0));
    assert_eq!(fs::read(&stray).unwrap(), b"not a sit");
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test --locked --test teach`
Expected: FAIL to compile: "unresolved import `pulse::teach`".

- [ ] **Step 3: Teach**

In `src/store.rs`, before `fn write_synced` add:

```rust
/// Replaces `path` with `bytes` through a temporary file beside it, so a reader never
/// sees half a file.
pub fn rewrite(path: &Path, bytes: &[u8]) -> Result<()> {
    let temp = path.with_extension("tmp");
    let dir = path.parent().unwrap_or(Path::new("."));
    write_synced(&temp, bytes)
        .and_then(|()| fs::rename(&temp, path))
        .and_then(|()| sync_dir(dir))
        .with_context(|| format!("couldn't rewrite {}", path.display()))
}
```

Create `src/teach.rs`:

```rust
//! Teaching pulse which way a sitter's chest moves as an in-breath begins, from a sit
//! marked with Space (`pulse sit --teach`). The direction is kept with the strap, each
//! later sit records it, and earlier sits from the same strap that lack it gain it, so
//! the terminal, `pulse open` and the website all read them alike.

use std::fs;
use std::path::Path;

use anyhow::{Context, Result};
use pulse_core::analysis::breath::learn_inhale;
use pulse_core::session::Session;

use crate::config::State;
use crate::marks::read_marks;
use crate::store;

/// What teaching came to: how many marks it learned from, and how many earlier sits
/// gained the direction.
#[derive(Debug, PartialEq, Eq)]
pub struct Taught {
    pub marks: usize,
    pub earlier_sits: usize,
}

/// Learns the in-breath direction from the sit at `sit` and its marks, records it in that
/// sit and in `state`, and adds it to the sits in `sits_dir` from the same strap that have
/// none. None, with nothing changed, when the marks don't show a direction clearly.
pub fn teach(
    sit: &Path,
    marks: &Path,
    sits_dir: &Path,
    state: &mut State,
) -> Result<Option<Taught>> {
    let mut session = read_session(sit)?;
    let marked = read_marks(marks)?;
    let Some(inhale) = session
        .streams
        .accelerometer
        .as_ref()
        .and_then(|acc| learn_inhale(acc, &marked))
    else {
        return Ok(None);
    };
    session.inhale = Some(inhale);
    store::rewrite(sit, &session.to_json()?)?;
    state.inhale = Some(inhale);
    let earlier_sits = add_to_sits(sits_dir, &session.device.id, inhale)?;
    Ok(Some(Taught {
        marks: marked.len(),
        earlier_sits,
    }))
}

/// Adds `inhale` to each sit in `sits_dir` from strap `device` that has none, leaving
/// the rest of each file as it was; returns how many it changed.
pub fn add_to_sits(sits_dir: &Path, device: &str, inhale: [f64; 3]) -> Result<usize> {
    if device.is_empty() {
        return Ok(0);
    }
    let mut changed = 0;
    let entries =
        fs::read_dir(sits_dir).with_context(|| format!("couldn't read {}", sits_dir.display()))?;
    for entry in entries {
        let path = entry?.path();
        if !path.to_string_lossy().ends_with(".pulse.json") {
            continue;
        }
        let Ok(mut session) = read_session(&path) else {
            continue;
        };
        if session.device.id != device || session.inhale.is_some() {
            continue;
        }
        session.inhale = Some(inhale);
        store::rewrite(&path, &session.to_json()?)?;
        changed += 1;
    }
    Ok(changed)
}

fn read_session(path: &Path) -> Result<Session> {
    let bytes = fs::read(path).with_context(|| format!("couldn't read {}", path.display()))?;
    Session::from_json(&bytes).with_context(|| format!("{} isn't a pulse sit", path.display()))
}
```

In `src/lib.rs`, add `pub mod teach;` after `pub mod store;`.

- [ ] **Step 4: Run them to see them pass**

Run: `cargo fmt --all && cargo test --locked --test teach`
Expected: PASS (8).

- [ ] **Step 5: The flag and the command**

In `src/cli.rs`, in `pub struct SitArgs`, after the `mark_breaths` field add:

```rust
    /// Teach pulse which way you breathe in: press Space as each in-breath begins.
    #[arg(long, conflicts_with = "simulate")]
    pub teach: bool,
```

In `src/commands.rs`, add `use std::path::Path;` after `use std::io::{self, IsTerminal, Write};`, replace `use crate::config::{load_config, load_state, resolve_sit, save_state};` with `use crate::config::{State, load_config, load_state, resolve_sit, save_state};`, and add `use crate::teach;` after `use crate::store;`. In `sit`, before `let link = if args.simulate {` add:

```rust
    if args.teach {
        println!(
            "teaching pulse your breath: press Space as each in-breath begins, at least 8 times"
        );
    }
```

after the `let link = … };` statement add:

```rust
    if args.teach && !link.info.has_pmd {
        bail!(
            "{} doesn't sense the chest's motion, so it can't learn your breath; teaching needs a Polar H10",
            link.info.name
        );
    }
```

replace the `let marks = args.mark_breaths.then(…);` statement with:

```rust
    let marks = (args.mark_breaths || args.teach).then(|| layout.marks.join(format!("{id}.jsonl")));
```

in the `SitSetup { … }` literal replace `marks,` with `marks: marks.clone(),`, and after `println!("saved {}", saved.display());` add:

```rust
            if args.teach {
                report_teaching(&saved, marks.as_deref(), &layout, &mut state)?;
            }
```

Then add at the end of the file:

```rust
fn report_teaching(
    saved: &Path,
    marks: Option<&Path>,
    layout: &Layout,
    state: &mut State,
) -> Result<()> {
    let taught = match marks {
        Some(marks) if marks.exists() => teach::teach(saved, marks, &layout.sits, state)?,
        _ => None,
    };
    match taught {
        Some(taught) => {
            save_state(&layout.state_file, state)?;
            println!(
                "pulse learned which way you breathe in from {} marked breaths, and reads your sits with it from now on",
                taught.marks
            );
            match taught.earlier_sits {
                0 => {}
                1 => println!("it reads your one earlier sit from this strap with it too"),
                n => println!("it reads your {n} earlier sits from this strap with it too"),
            }
        }
        None => println!(
            "pulse couldn't learn which way you breathe in: mark at least 8 in-breaths with Space, as each begins"
        ),
    }
    Ok(())
}
```

- [ ] **Step 6: Try the flag, apart from real data**

Run:

```bash
scratch=$(mktemp -d)
XDG_DATA_HOME=$scratch/data XDG_CONFIG_HOME=$scratch/config cargo run --locked -q -- sit --help | grep -A1 -- --teach
XDG_DATA_HOME=$scratch/data XDG_CONFIG_HOME=$scratch/config cargo run --locked -q -- sit --teach --simulate
```

Expected: the help shows `--teach                Teach pulse which way you breathe in: press Space as each in-breath begins`; the second command fails with `error: the argument '--teach' cannot be used with '--simulate'`.

- [ ] **Step 7: Document it**

In `README.md`, in the `### Use` block, after the `pulse sit --simulate` line add:

```sh
pulse sit --teach                         # teach pulse which way you breathe in, once
```

after the paragraph that begins `**While you sit:**`, add:

```markdown
**Teach it your breath, once.** pulse finds each breath in the motion of your chest, but
which way the chest moves as you breathe in depends on you and on how the strap sits.
Sit once with `pulse sit --teach` and press `Space` as each in-breath begins, at least
eight times. pulse learns the direction, keeps it with your strap, and reads every sit
from that strap with it, earlier ones included. Without it, pulse guesses the direction
in each sit, as the website always does.
```

in `## Your data`, before the `- **Browser:**` item, add:

```markdown
- **Teaching** (`pulse sit --teach`) adds one field, which way you breathe in, to your
  earlier sits from the same strap that don't have it yet. Nothing else in them changes.
```

and replace the paragraph under `## Status` with:

```markdown
pulse is young. Its analysis was tuned on simulated sits, then retuned on real ones: three
sits where the author pressed a key at each in-breath. Taught which way the author
breathes in, pulse found 98% of those breaths in a still sit, 87% in a slow one and 77% in
one with shifts in posture; guessing, it finds 60 to 66%. Since every sit keeps its raw
data, old sits are redrawn whenever the analysis improves. Next up: following the breath
through changes in posture, three more scenes (Wet paper, Lantern and Night sky) and a
replay of the whole sit.
```

- [ ] **Step 8: Check the whole workspace and commit**

Run: `cargo fmt --all --check && cargo clippy --locked --workspace --all-targets -- -D warnings && cargo test --locked --workspace`
Expected: no diffs, no warnings; every test passes (611).

```bash
git add src/teach.rs tests/teach.rs src/store.rs src/lib.rs src/cli.rs src/commands.rs README.md
git commit -m "Add pulse sit --teach: learn the sitter's in-breath once

A sit marked with Space teaches the direction; pulse keeps it with the
strap, writes it into that sit, and adds it to earlier sits from the
same strap that lack one, changing nothing else in them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5: Record the result and set the version to 0.1.1

**Files:**
- Modify: `IMPLEMENTATION_PLAN.md`, `docs/superpowers/plans/2026-12-24-pulse-breath-retune-part-2.md` (status), `Cargo.toml`, `crates/pulse-core/Cargo.toml`, `crates/pulse-wasm/Cargo.toml`, `web/package.json`, `web/package-lock.json`, `Cargo.lock`

- [ ] **Step 1: Record the result**

In `IMPLEMENTATION_PLAN.md`, under `## Breath retune (0.1.1)`:
- in **Success Criteria**, after the first sentence, add: "Revised 2026-12-24: each fixture is read with the direction another fixture's marks taught (`pulse sit --teach`); `natural` meets the bar, `slow` holds at least 85% matched and `shifting` at least 75%, each with at most 15% extra."
- in **Tests**, replace the text after the colon with: "`crates/pulse-core/tests/agreement.rs` (the score and learning), `crates/pulse-core/tests/breath_fixtures.rs` (the bar and the floors), `tests/teach.rs` (teaching)."
- set **Plan** to: "`docs/superpowers/plans/2026-12-23-pulse-breath-retune-part-1.md` (marking and fixtures), `docs/superpowers/plans/2026-12-24-pulse-breath-retune-part-2.md` (teaching and the retune)."
- replace the **Status** paragraph and its baseline table with:

```markdown
**Status**: Complete on branch `breath-retune-2`, pending release. Marking, the score and three fixtures (part 1), then teaching (`pulse sit --teach`) and a retune (part 2). From `breath_score`:

    fixture    reading             marks  matched  extra   marked    pulse
    natural    guessed                40      65%    33%  4.5/min  4.4/min
    natural    taught by shifting     40      98%     0%  4.5/min  4.4/min
    shifting   guessed                53      66%    19%  5.8/min  5.7/min
    shifting   taught by slow         53      77%    11%  5.8/min  5.7/min
    slow       guessed                15      60%    31%  2.1/min  2.2/min
    slow       taught by natural      15      87%    13%  2.1/min  2.1/min

Later: following the breath through changes in posture (most of what `shifting` misses), tuned against more marked sits; teaching in the browser.
```

At the top of this plan, after the **Validated** line, add: "**Status:** Complete; executed on branch `breath-retune-2`."

- [ ] **Step 2: Set every version to 0.1.1**

Change `version = "0.1.0"` to `version = "0.1.1"` in `[package]` of `Cargo.toml`, `crates/pulse-core/Cargo.toml` and `crates/pulse-wasm/Cargo.toml`. In `Cargo.toml` also change the `pilgrim-pulse-core` dependency's `version = "0.1.0"` to `"0.1.1"`. In `web/package.json`, and in both `pulse-web` entries at the top of `web/package-lock.json` (the root and `packages[""]`), change `"version": "0.1.0"` to `"version": "0.1.1"`. Then:

Run: `cargo update --workspace --offline && sh scripts/check-versions.sh v0.1.1`
Expected: cargo updates `pilgrim-pulse`, `pilgrim-pulse-core` and `pulse-wasm` from v0.1.0 to v0.1.1 in `Cargo.lock`, and nothing else; the script prints `rehearsal=false`.

- [ ] **Step 3: Check everything**

Run: `cargo fmt --all --check && cargo clippy --locked --workspace --all-targets -- -D warnings && cargo test --locked --workspace`
Expected: no diffs, no warnings; every test passes (611).

Run: `cd web && npm ci && npm run build:wasm && npx tsc --noEmit && npx vitest run`
Expected: the wasm builds; tsc prints nothing; 356 tests pass in 47 files.

- [ ] **Step 4: Commit**

```bash
git add IMPLEMENTATION_PLAN.md docs/superpowers/plans/2026-12-24-pulse-breath-retune-part-2.md Cargo.toml Cargo.lock crates/pulse-core/Cargo.toml crates/pulse-wasm/Cargo.toml web/package.json web/package-lock.json
git commit -m "Set pulse to 0.1.1, with the breath retune recorded

Teaching and the retune ship together as 0.1.1.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

## After the plan

A fresh review of the whole branch; then, each with the author's OK:
1. Optionally, before merging, the author tries a real teaching sit with a build of the branch in their own terminal: `cargo run --release -- sit --teach`. It reads their real data, and it adds the direction to their earlier H10 sits, which is the intended behavior.
2. Merge `breath-retune-2` into main and push.
3. Tag with `git tag -m "pulse 0.1.1" v0.1.1` and push the tag. The release workflow publishes both crates and the formula.
