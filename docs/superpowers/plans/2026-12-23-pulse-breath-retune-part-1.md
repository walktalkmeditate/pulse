# pulse breath retune, part 1: marking and fixtures — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a sitter mark each in-breath with Space during a CLI sit, turn three marked sits into committed breath fixtures, and score pulse's breath detection against them, so part 2 can tune the detector until it meets the bar.

**Architecture:** A hidden `pulse sit --mark-breaths` appends each Space press while sitting to `<data>/marks/<sit id>.jsonl`, on the session's clock, leaving the session format unchanged. `pulse_core::analysis::agreement` holds the fixture type (`MarkedSit`: the sit's length, heart rate, motion and marks), the score (pairing marks with detected inhales and comparing breath rates) and the bar. Two examples build fixtures from marked sits and print the score for every fixture.

**Tech Stack:** Rust 1.99 (edition 2024), clap, crossterm, tokio, serde/serde_json, anyhow; no new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-23-pulse-breath-retune-design.md` (approved 2026-12-23). Part 2 (the bar tests, the tuning, `ANALYSIS_VERSION` 2 → 3, and the 0.1.1 release) is a second plan, written once the fixtures exist: tests that fail can't be committed before the fix.

## Global Constraints

- The session format doesn't change: marks live beside the sit in `marks/<sit id>.jsonl`, one `{"at": <seconds>}` per line, on the session's clock (`SitEngine::elapsed`).
- `--mark-breaths` is hidden (`#[arg(long, hide = true)]`), like `--raw-log`. Space marks an in-breath only while sitting; nothing changes on screen; the arrival line ends "· marking breaths".
- A breath fixture holds only `durationSecs`, `heartRate`, `accelerometer` and `marks`: no ECG, date, note, practice or device id. The author consented on 2026-12-23 to committing three of them (`natural`, `slow`, `shifting`) to the public repository, heart rate included.
- The score: marks and inhales in the first 60 s aren't paired; a mark and an inhale within 2 s are one breath, each inhale paired once; the marked rate is the median of 60 ÷ each gap between consecutive marks over gaps of 1.5–20 s that no detected movement overlaps, over the whole sit, and needs at least 3 such gaps (`MIN_BREATH_CYCLES`).
- The bar: pulse's breath rate within 0.5 breaths a minute of the marked rate; at least 90% of marks matched; at most 10% of inhales matching no mark.
- Never run `pulse` against the author's real `~/.local/share/pulse` or `~/.config/pulse`: any run by the executor sets `XDG_DATA_HOME` and `XDG_CONFIG_HOME` to scratch folders. The author records the three marked sits themselves; the executor only reads the files they name.
- TDD: each step's test is written and run, and seen to fail, before its code. American English. No comments that restate the code. Never `--no-verify`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- A held or auto-repeating Space key sends a burst of presses: it must make one mark, not dozens (Task 1, `a_held_key_makes_one_mark`).
- Space before Begin, on the note screen after the closing bell, or in a sit without `--mark-breaths` must mark nothing (Task 2, `space_marks_breaths_while_sitting_and_only_then`; without the flag there is no writer at all).
- The marks folder doesn't exist before the first marked sit: the first mark creates it (Task 1, `each_mark_is_kept_as_it_is_made_in_a_folder_made_on_first_use`).
- A sit without motion, an empty marks file, or a file that isn't a sit must make the fixture builder refuse with a plain message, not a panic or an empty fixture (Task 3, `a_sit_without_motion_makes_no_marked_sit`; Task 4, Step 3).
- A sit too short to score (no marks after the first minute) must score without dividing by zero and miss the bar (Task 3, `nothing_in_the_first_minute_is_scored`, `a_sit_with_no_marks_misses_the_bar`).

## File Structure

- `src/marks.rs` (new): `MarkWriter` appends marks as they are made; `read_marks` reads a marks file.
- `src/paths.rs`: `Layout` gains `marks`.
- `src/sit.rs`: `SitKey::Mark` for Space; `SitSetup.marks`; `Frame.marking`; `run_sit` writes marks while sitting.
- `src/darkroom.rs`: the arrival line says "· marking breaths".
- `src/cli.rs`, `src/commands.rs`: the hidden flag and its marks path.
- `crates/pulse-core/src/analysis/agreement.rs` (new): `MarkedSit`, `Score`, `Agreement`, `agreement`, the bar.
- `examples/breath_fixture.rs` (new), `crates/pulse-core/examples/breath_score.rs` (new): the fixture builder and the report.
- `crates/pulse-core/tests/fixtures/breath/{natural,slow,shifting}.json` (new): the three fixtures.
- Tests: `tests/marks.rs` (new), `tests/paths.rs`, `tests/sit_flow.rs`, `tests/darkroom.rs`, `tests/sit_scene.rs`, `tests/simulated.rs`, `crates/pulse-core/tests/agreement.rs` (new).

---

### Task 1: The marks file

**Files:**
- Create: `src/marks.rs`
- Modify: `src/lib.rs`, `src/paths.rs` (`Layout`, `Layout::new`, `Layout::simulated`)
- Test: `tests/marks.rs` (new), `tests/paths.rs`

**Interfaces:**
- Produces: `pulse::marks::MarkWriter::new(path: PathBuf) -> MarkWriter`; `MarkWriter::mark(&mut self, at: f64) -> anyhow::Result<()>`; `pulse::marks::read_marks(path: &Path) -> anyhow::Result<Vec<f64>>`; `pulse::marks::MIN_MARK_GAP_SECS: f64 = 0.5`; `Layout.marks: PathBuf` (`<data>/marks`, and `<data>/simulated/marks` for simulated sits).

- [ ] **Step 1: Write the failing tests**

Create `tests/marks.rs`:

```rust
use pulse::marks::{MarkWriter, read_marks};
use tempfile::tempdir;

#[test]
fn each_mark_is_kept_as_it_is_made_in_a_folder_made_on_first_use() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("marks").join("sit-1.jsonl");
    let mut writer = MarkWriter::new(path.clone());
    writer.mark(12.5).unwrap();
    let after_one = read_marks(&path).unwrap();
    writer.mark(17.25).unwrap();
    assert_eq!(
        (after_one, read_marks(&path).unwrap()),
        (vec![12.5], vec![12.5, 17.25])
    );
}

#[test]
fn a_held_key_makes_one_mark() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("sit.jsonl");
    let mut writer = MarkWriter::new(path.clone());
    for i in 0..=33 {
        writer.mark(30.0 + f64::from(i) * 0.03).unwrap();
    }
    writer.mark(34.0).unwrap();
    assert_eq!(read_marks(&path).unwrap(), vec![30.0, 34.0]);
}

#[test]
fn a_line_that_isnt_a_mark_is_named() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("sit.jsonl");
    std::fs::write(&path, "{\"at\":1.0}\nnot a mark\n").unwrap();
    let err = read_marks(&path).unwrap_err();
    assert!(format!("{err:#}").contains("\"not a mark\""), "{err:#}");
}
```

In `tests/paths.rs`, in `the_layout_places_everything_under_the_two_roots`, after the `layout.logs` assertion add:

```rust
    assert_eq!(layout.marks, Path::new("/d/pulse/marks"));
```

and in `simulated_sits_live_in_their_own_folder`, after its `layout.logs` assertion add:

```rust
    assert_eq!(layout.marks, Path::new("/d/pulse/simulated/marks"));
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test --locked --test marks --test paths`
Expected: FAIL to compile: "unresolved import `pulse::marks`" and "no field `marks` on type `pulse::paths::Layout`".

- [ ] **Step 3: Write the marks module and the layout's folder**

Create `src/marks.rs`:

```rust
//! Breaths a sitter marks with Space during `pulse sit --mark-breaths`, kept
//! beside the sit for tuning breath detection against.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

/// Presses closer together than this are one mark: a held key repeats, and no breath is this short.
pub const MIN_MARK_GAP_SECS: f64 = 0.5;

#[derive(Serialize, Deserialize)]
struct Mark {
    at: f64,
}

/// Appends each mark to a sit's marks file as it is made, so a sit cut short keeps its marks.
pub struct MarkWriter {
    path: PathBuf,
    last_press: Option<f64>,
}

impl MarkWriter {
    pub fn new(path: PathBuf) -> MarkWriter {
        MarkWriter {
            path,
            last_press: None,
        }
    }

    /// Marks an in-breath `at` seconds into the sit, unless the key was pressed moments before.
    pub fn mark(&mut self, at: f64) -> Result<()> {
        let repeated = self
            .last_press
            .is_some_and(|last| at - last < MIN_MARK_GAP_SECS);
        self.last_press = Some(at);
        if repeated {
            return Ok(());
        }
        if let Some(folder) = self.path.parent() {
            fs::create_dir_all(folder)
                .with_context(|| format!("couldn't create {}", folder.display()))?;
        }
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)
            .with_context(|| format!("couldn't open {}", self.path.display()))?;
        writeln!(file, "{}", serde_json::to_string(&Mark { at })?)
            .with_context(|| format!("couldn't write to {}", self.path.display()))
    }
}

/// The marks in a marks file, in the order they were made.
pub fn read_marks(path: &Path) -> Result<Vec<f64>> {
    let text =
        fs::read_to_string(path).with_context(|| format!("couldn't read {}", path.display()))?;
    text.lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| {
            let mark: Mark = serde_json::from_str(line)
                .with_context(|| format!("{line:?} in {} isn't a mark", path.display()))?;
            Ok(mark.at)
        })
        .collect()
}
```

In `src/lib.rs`, add `pub mod marks;` after `pub mod keys;`.

In `src/paths.rs`, add the field after `pub logs: PathBuf,` in `pub struct Layout`:

```rust
    pub marks: PathBuf,
```

in `Layout::new`, after `logs: data_dir.join("logs"),`:

```rust
            marks: data_dir.join("marks"),
```

and in `Layout::simulated`, after `logs: root.join("logs"),`:

```rust
            marks: root.join("marks"),
```

- [ ] **Step 4: Run them to see them pass**

Run: `cargo fmt --all && cargo test --locked --test marks --test paths`
Expected: PASS: 3 passed in `marks`, 6 passed in `paths`.

- [ ] **Step 5: Commit**

```bash
git add src/marks.rs src/lib.rs src/paths.rs tests/marks.rs tests/paths.rs
git commit -m "Keep breaths marked during a sit in a marks file beside it

Each mark is appended as it is made, so a sit cut short keeps its marks,
and presses closer than half a second are one mark, as a held key repeats.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2: The sit marks breaths with Space

**Files:**
- Modify: `src/sit.rs` (`SitSetup`, `Frame`, `SitKey`, `sit_key`, `run_sit`), `src/darkroom.rs` (`caption`, `arrival_line`), `src/cli.rs` (`SitArgs`), `src/commands.rs` (`sit`)
- Test: `tests/sit_flow.rs`, `tests/darkroom.rs`; `tests/sit_scene.rs` and `tests/simulated.rs` only gain the new field

**Interfaces:**
- Consumes: `pulse::marks::{MarkWriter, read_marks}`, `Layout.marks` (Task 1).
- Produces: `SitKey::Mark`; `SitSetup.marks: Option<PathBuf>`; `Frame.marking: bool`; `SitArgs.mark_breaths: bool` (`--mark-breaths`, hidden).

- [ ] **Step 1: Write the failing tests**

In `tests/sit_flow.rs`, add the import after `use pulse::diagnostics::Diagnostics;`:

```rust
use pulse::marks::read_marks;
```

in `keys_map_to_sit_controls`, before the `Char('x')` assertion, add:

```rust
    assert_eq!(sit_key(&press(KeyCode::Char(' '))), Some(SitKey::Mark));
```

in each of the file's three existing `SitSetup { … }` literals, after `motion: Motion::Full,` add:

```rust
        marks: None,
```

and add this test at the end of the file:

```rust
#[tokio::test(start_paused = true)]
async fn space_marks_breaths_while_sitting_and_only_then() {
    let dir = tempdir().unwrap();
    let marks = dir.path().join("marks").join("marked-sit.jsonl");
    let (strap_tx, strap_rx) = mpsc::channel(64);
    let (command_tx, mut command_rx) = mpsc::channel(8);
    let (key_tx, key_rx) = mpsc::channel(8);
    let link = DeviceLink {
        info: DeviceInfo {
            name: "Polar H10 A1B2C3D4".into(),
            has_pmd: true,
            firmware: None,
        },
        events: strap_rx,
        commands: command_tx,
    };
    let setup = SitSetup {
        id: "marked-sit".into(),
        settings: settings(Some(1)),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
        marks: Some(marks.clone()),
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
        key_tx.send(press(KeyCode::Char(' '))).await.unwrap();
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(4)).await;
        key_tx.send(press(KeyCode::Char(' '))).await.unwrap();
        sleep(Duration::from_secs(5)).await;
        key_tx.send(press(KeyCode::Char(' '))).await.unwrap();
        sleep(Duration::from_secs(60)).await;
        key_tx.send(press(KeyCode::Char(' '))).await.unwrap();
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

    assert!(matches!(outcome, SitOutcome::Saved { .. }), "{outcome:?}");
    let kept = read_marks(&marks).unwrap();
    assert!(
        kept.len() == 2 && (kept[0] - 4.0).abs() < 0.2 && (kept[1] - 9.0).abs() < 0.2,
        "{kept:?}"
    );
}
```

In `tests/darkroom.rs`, in `fn frame`, after `motion: Motion::Full,` add `marking: false,`, and add this test before `the_sit_itself_shows_nothing_unless_asked_for_the_time`:

```rust
#[test]
fn arrival_says_when_breaths_are_being_marked() {
    let mut marking = frame(Phase::Arrival {
        streams: StreamSet::BOTH,
    });
    marking.marking = true;
    assert_eq!(caption(&marking)[0], "metta · 20 min · marking breaths");
}
```

In `tests/sit_scene.rs` (`fn setup`) and `tests/simulated.rs`, after `motion: Motion::Full,` in the `SitSetup` literal, add `marks: None,`.

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test --locked --test sit_flow --test darkroom`
Expected: FAIL to compile: "struct `SitSetup` has no field named `marks`", "struct `Frame<'_>` has no field named `marking`", and "no variant … named `Mark` found for enum `SitKey`".

- [ ] **Step 3: Mark breaths in the sit**

In `src/sit.rs`, add the import after `use crate::journal::JournalWriter;`:

```rust
use crate::marks::MarkWriter;
```

add the field to `pub struct SitSetup`, after `pub motion: Motion,`:

```rust
    /// Where Space keeps marked in-breaths (`--mark-breaths`); none when not marking.
    pub marks: Option<PathBuf>,
```

add the field to `pub struct Frame`, after `pub motion: Motion,`:

```rust
    pub marking: bool,
```

add `Mark,` to `pub enum SitKey` after `PeekTime,`, and in `sit_key`, after the `Char('t')` arm:

```rust
        KeyCode::Char(' ') => Some(SitKey::Mark),
```

In `run_sit`, after `let mut began_at: Option<f64> = None;`:

```rust
    let mut marks = setup.marks.clone().map(MarkWriter::new);
```

in the key arm of the `select!`, after the `Some(SitKey::PeekTime) => { … }` arm:

```rust
                    Some(SitKey::Mark) => {
                        if let (Some(writer), Some(at)) =
                            (marks.as_mut(), engine.elapsed(seconds(clock)))
                            && let Err(err) = writer.mark(at)
                        {
                            diag.line(&format!("couldn't keep a marked breath: {err:#}"));
                        }
                        None
                    }
```

and in the `view.render(&Frame { … })` call, after `motion: setup.motion,`:

```rust
            marking: setup.marks.is_some(),
```

`engine.elapsed` is `Some` only while sitting, so a press at arrival, or on the note screen after the loop, marks nothing.

In `src/darkroom.rs`, in `caption`'s arrival arm, pass the flag:

```rust
            arrival_line(frame.practice, frame.minutes, streams, frame.marking),
```

and give `arrival_line` the parameter and the words:

```rust
fn arrival_line(practice: &str, minutes: Option<u32>, streams: StreamSet, marking: bool) -> String {
```

replacing its last line, `format!("{practice} · {length}{recording}")`, with:

```rust
    let marking = if marking { " · marking breaths" } else { "" };
    format!("{practice} · {length}{recording}{marking}")
```

In `src/cli.rs`, in `pub struct SitArgs`, after `pub raw_log: bool,`:

```rust
    /// Mark each in-breath with Space, for tuning breath detection against.
    #[arg(long, hide = true)]
    pub mark_breaths: bool,
```

In `src/commands.rs`, in `sit`, right before `let setup = SitSetup {`:

```rust
    let marks = args
        .mark_breaths
        .then(|| layout.marks.join(format!("{id}.jsonl")));
```

and in that `SitSetup` literal, after the `motion: … ,` field:

```rust
        marks,
```

- [ ] **Step 4: Run them to see them pass, then the whole suite**

Run: `cargo fmt --all && cargo test --locked --test sit_flow --test darkroom`
Expected: PASS: 5 passed in `sit_flow`, 9 passed in `darkroom`.

Run: `cargo clippy --workspace --all-targets --locked -- -D warnings && cargo test --workspace --locked`
Expected: no warnings; every test passes.

- [ ] **Step 5: Commit**

```bash
git add src/sit.rs src/darkroom.rs src/cli.rs src/commands.rs tests/sit_flow.rs tests/darkroom.rs tests/sit_scene.rs tests/simulated.rs
git commit -m "Mark in-breaths with Space during pulse sit --mark-breaths

A hidden flag for tuning breath detection: while sitting, Space keeps a
mark on the session's clock in marks/<sit id>.jsonl, nothing changes on
screen, and the arrival line says breaths are being marked.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3: The score

**Files:**
- Create: `crates/pulse-core/src/analysis/agreement.rs`
- Modify: `crates/pulse-core/src/analysis/mod.rs` (add `pub mod agreement;` before `pub mod beats;`)
- Test: `crates/pulse-core/tests/agreement.rs` (new)

**Interfaces:**
- Consumes: `analysis::{analyze, session_duration, Output, BreathKind, MIN_BREATH_CYCLES}`, `analysis::coupling::{MIN_CYCLE_SECS, MAX_CYCLE_SECS}`, `analysis::summary::median`, `session::{Session, AccStream, HeartRateSample, …}`.
- Produces: `pulse_core::analysis::agreement::{MarkedSit, Score, Agreement, agreement, WARMUP_SECS, MATCH_SECS, RATE_BAR, MATCHED_BAR, EXTRA_BAR}`, with `MarkedSit::from_session(&Session, Vec<f64>) -> Option<MarkedSit>`, `MarkedSit::session(&self) -> Session`, `MarkedSit::score(&self) -> Score`, `Score::meets_bar(&self) -> bool`, `Agreement::{missed, extra, matched_share, extra_share}`. `MarkedSit` serializes as camelCase `{durationSecs, heartRate, accelerometer, marks}`: the breath fixture format.

- [ ] **Step 1: Write the failing tests**

Create `crates/pulse-core/tests/agreement.rs`:

```rust
//! The score that compares pulse's breaths with breaths a sitter marked.

use std::f64::consts::TAU;

use pulse_core::analysis::agreement::{Agreement, MarkedSit, Score, agreement};
use pulse_core::analysis::{BreathKind, Output, analyze};
use pulse_core::session::Session;
use pulse_core::sim::body::breath_phase;
use pulse_core::sim::simulated_session;

fn every(start: f64, step: f64, end: f64) -> Vec<f64> {
    (0..)
        .map(|i| start + f64::from(i) * step)
        .take_while(|&t| t < end)
        .collect()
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

fn inhales(session: &Session) -> Vec<f64> {
    analyze(session)
        .outputs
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

fn ten_minutes() -> Session {
    simulated_session(
        42,
        600.0,
        "2026-12-16T07:30:00-08:00",
        "2026-12-16T07:40:00-08:00",
        "breath",
    )
}

#[test]
fn marks_a_steady_moment_behind_each_inhale_all_match() {
    let inhales = every(60.0, 10.0, 300.0);
    let marks: Vec<f64> = inhales.iter().map(|t| t + 0.6).collect();
    let scored = agreement(&inhales, &marks, &[]);
    assert_eq!(
        (scored.matched, scored.missed(), scored.extra()),
        (24, 0, 0)
    );
}

#[test]
fn a_breath_counted_twice_and_a_breath_missed_are_told_apart() {
    let scored = agreement(&[100.3, 105.0], &[100.0, 110.0], &[]);
    assert_eq!((scored.matched, scored.missed(), scored.extra()), (1, 1, 1));
}

#[test]
fn marks_out_of_order_are_paired_in_order() {
    let scored = agreement(&[60.2, 70.1, 80.3], &[70.0, 60.0, 80.0], &[]);
    assert_eq!(scored.matched, 3);
}

#[test]
fn nothing_in_the_first_minute_is_scored() {
    let scored = agreement(&[15.0], &[10.0, 20.0, 30.0], &[]);
    assert_eq!(
        (
            scored.marks,
            scored.inhales,
            scored.matched_share(),
            scored.extra_share()
        ),
        (0, 0, None, None)
    );
}

#[test]
fn the_marked_rate_leaves_out_gaps_too_short_or_long_to_be_breaths() {
    let scored = agreement(&[], &[0.0, 1.0, 2.0, 3.0, 13.0, 23.0, 33.0, 60.0], &[]);
    assert_eq!(scored.marked_rate, Some(6.0));
}

#[test]
fn the_marked_rate_leaves_out_gaps_a_movement_overlaps() {
    let scored = agreement(
        &[],
        &[0.0, 4.0, 8.0, 12.0, 22.0, 32.0, 42.0],
        &[(1.0, 11.0)],
    );
    assert_eq!(scored.marked_rate, Some(6.0));
}

#[test]
fn too_few_marked_breaths_give_no_rate() {
    assert_eq!(agreement(&[], &[0.0, 10.0, 20.0], &[]).marked_rate, None);
}

#[test]
fn a_marked_sit_replays_the_breaths_of_the_sit_it_came_from() {
    let sit = ten_minutes();
    let marked = MarkedSit::from_session(&sit, Vec::new()).unwrap();
    assert_eq!(inhales(&marked.session()), inhales(&sit));
}

#[test]
fn a_sit_without_motion_makes_no_marked_sit() {
    let mut sit = ten_minutes();
    sit.streams.accelerometer = None;
    assert!(MarkedSit::from_session(&sit, Vec::new()).is_none());
}

fn score(marks: usize, inhales: usize, matched: usize, rates: (f64, f64)) -> Score {
    Score {
        agreement: Agreement {
            marks,
            inhales,
            matched,
            marked_rate: Some(rates.0),
        },
        pulse_rate: Some(rates.1),
    }
}

#[test]
fn a_sit_whose_breaths_agree_meets_the_bar() {
    assert!(score(50, 52, 47, (6.0, 6.4)).meets_bar());
}

#[test]
fn a_sit_counted_twice_misses_the_bar() {
    assert!(!score(50, 100, 50, (6.0, 12.0)).meets_bar());
}

#[test]
fn a_sit_with_no_marks_misses_the_bar() {
    assert!(!score(0, 40, 0, (6.0, 6.0)).meets_bar());
}

#[test]
fn a_simulated_sit_marked_at_its_true_inhales_meets_the_bar() {
    let marked = MarkedSit::from_session(&ten_minutes(), true_inhales(600.0)).unwrap();
    let score = marked.score();
    assert!(score.meets_bar(), "{score:?}");
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test -p pilgrim-pulse-core --locked --test agreement`
Expected: FAIL to compile: "unresolved import `pulse_core::analysis::agreement`".

- [ ] **Step 3: Write the score**

Create `crates/pulse-core/src/analysis/agreement.rs`:

```rust
//! How far pulse's breaths agree with breaths a sitter marked with
//! `pulse sit --mark-breaths`, for tuning breath detection against real sits.

use serde::{Deserialize, Serialize};

use super::coupling::{MAX_CYCLE_SECS, MIN_CYCLE_SECS};
use super::summary::median;
use super::{BreathKind, MIN_BREATH_CYCLES, Output, analyze, session_duration};
use crate::session::{
    AccStream, Device, Event, EventKind, FORMAT, HeartRateSample, Session, Streams, VERSION,
};

/// Marks and inhales in a sit's first minute aren't paired, while the breath stage warms up.
pub const WARMUP_SECS: f64 = 60.0;
/// How far apart a mark and an inhale may be and still be one breath; it absorbs the sitter's reaction time.
pub const MATCH_SECS: f64 = 2.0;
/// The bar a marked sit must meet: pulse's breath rate within this many breaths a minute of the marked rate,
pub const RATE_BAR: f64 = 0.5;
/// at least this share of marks matched,
pub const MATCHED_BAR: f64 = 0.9;
/// and at most this share of inhales matching no mark.
pub const EXTRA_BAR: f64 = 0.1;

/// A marked sit as a breath fixture keeps it: what breath detection reads, and the marks.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkedSit {
    pub duration_secs: f64,
    pub heart_rate: Vec<HeartRateSample>,
    pub accelerometer: AccStream,
    pub marks: Vec<f64>,
}

impl MarkedSit {
    /// `session`'s length, heartbeats and motion, with `marks`; none for a sit without motion.
    pub fn from_session(session: &Session, marks: Vec<f64>) -> Option<MarkedSit> {
        Some(MarkedSit {
            duration_secs: session_duration(session),
            heart_rate: session.streams.heart_rate.clone(),
            accelerometer: session.streams.accelerometer.clone()?,
            marks,
        })
    }

    /// A session holding only this sit's heartbeats and motion, closed by a bell at its length.
    pub fn session(&self) -> Session {
        Session {
            format: FORMAT.to_string(),
            version: VERSION,
            id: "marked-sit".to_string(),
            started_at: "2026-01-01T00:00:00Z".to_string(),
            ended_at: "2026-01-01T00:00:00Z".to_string(),
            practice: "breath".to_string(),
            note: None,
            scene: "corona".to_string(),
            recorded_by: "a breath fixture".to_string(),
            device: Device {
                model: "Polar H10".to_string(),
                id: String::new(),
                firmware: None,
            },
            streams: Streams {
                heart_rate: self.heart_rate.clone(),
                ecg: None,
                accelerometer: Some(self.accelerometer.clone()),
            },
            events: vec![Event {
                at: self.duration_secs,
                kind: EventKind::ClosingBell,
            }],
        }
    }

    /// How pulse's breaths in this sit agree with its marks.
    pub fn score(&self) -> Score {
        let analysis = analyze(&self.session());
        let mut inhales = Vec::new();
        let mut movements = Vec::new();
        for output in &analysis.outputs {
            match output {
                Output::BreathEvent {
                    at,
                    kind: BreathKind::Inhale,
                } => inhales.push(*at),
                Output::Movement { start, end } => movements.push((*start, *end)),
                _ => {}
            }
        }
        Score {
            agreement: agreement(&inhales, &self.marks, &movements),
            pulse_rate: analysis.measures.breath_rate.value(),
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Score {
    pub agreement: Agreement,
    /// The breath rate pulse reports for the sit, in breaths a minute.
    pub pulse_rate: Option<f64>,
}

impl Score {
    /// Whether pulse's breaths in the sit meet the bar; a sit without a rate or without marks doesn't.
    pub fn meets_bar(&self) -> bool {
        let a = &self.agreement;
        let rate = match (self.pulse_rate, a.marked_rate) {
            (Some(pulse), Some(marked)) => (pulse - marked).abs() <= RATE_BAR,
            _ => false,
        };
        rate && a.matched_share().is_some_and(|share| share >= MATCHED_BAR)
            && a.extra_share().is_some_and(|share| share <= EXTRA_BAR)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Agreement {
    /// Marks after the first minute.
    pub marks: usize,
    /// Inhales pulse found after the first minute.
    pub inhales: usize,
    /// Marks paired with an inhale within MATCH_SECS, each inhale paired once.
    pub matched: usize,
    /// The marked breath rate over the whole sit, in breaths a minute, by pulse's own rule.
    pub marked_rate: Option<f64>,
}

impl Agreement {
    pub fn missed(&self) -> usize {
        self.marks - self.matched
    }

    pub fn extra(&self) -> usize {
        self.inhales - self.matched
    }

    /// The share of marks an inhale matched; none without marks.
    pub fn matched_share(&self) -> Option<f64> {
        (self.marks > 0).then(|| self.matched as f64 / self.marks as f64)
    }

    /// The share of inhales that match no mark; none without inhales.
    pub fn extra_share(&self) -> Option<f64> {
        (self.inhales > 0).then(|| self.extra() as f64 / self.inhales as f64)
    }
}

/// Pairs marks with inhales after the first minute, in time order, and finds the
/// marked breath rate by the rule pulse uses for its own: the median of 60 ÷ each
/// gap between consecutive marks, over gaps of MIN_CYCLE_SECS to MAX_CYCLE_SECS
/// that no movement overlaps.
pub fn agreement(inhales: &[f64], marks: &[f64], movements: &[(f64, f64)]) -> Agreement {
    let marks = in_order(marks);
    let paired_marks: Vec<f64> = marks
        .iter()
        .copied()
        .filter(|&t| t >= WARMUP_SECS)
        .collect();
    let paired_inhales: Vec<f64> = in_order(inhales)
        .into_iter()
        .filter(|&t| t >= WARMUP_SECS)
        .collect();
    let (mut i, mut j, mut matched) = (0, 0, 0);
    while i < paired_marks.len() && j < paired_inhales.len() {
        let (mark, inhale) = (paired_marks[i], paired_inhales[j]);
        if (mark - inhale).abs() <= MATCH_SECS {
            matched += 1;
            i += 1;
            j += 1;
        } else if inhale < mark {
            j += 1;
        } else {
            i += 1;
        }
    }
    let rates: Vec<f64> = marks
        .windows(2)
        .filter_map(|pair| {
            let (start, end) = (pair[0], pair[1]);
            let moved = movements.iter().any(|&(s, e)| s < end && e > start);
            let gap = end - start;
            ((MIN_CYCLE_SECS..=MAX_CYCLE_SECS).contains(&gap) && !moved).then(|| 60.0 / gap)
        })
        .collect();
    Agreement {
        marks: paired_marks.len(),
        inhales: paired_inhales.len(),
        matched,
        marked_rate: (rates.len() >= MIN_BREATH_CYCLES)
            .then(|| median(&rates))
            .flatten(),
    }
}

fn in_order(values: &[f64]) -> Vec<f64> {
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    sorted
}
```

In `crates/pulse-core/src/analysis/mod.rs`, add `pub mod agreement;` before `pub mod beats;`.

- [ ] **Step 4: Run them to see them pass, then the core's other builds**

Run: `cargo fmt --all && cargo test -p pilgrim-pulse-core --locked --test agreement`
Expected: PASS: 13 passed. `a_simulated_sit_marked_at_its_true_inhales_meets_the_bar` shows the score agrees with the simulator, where pulse's breaths are known to be right; `a_marked_sit_replays_the_breaths_of_the_sit_it_came_from` shows a fixture keeps everything breath detection reads.

Run: `cargo clippy --workspace --all-targets --locked -- -D warnings && cargo build --locked -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: no warnings; the core still builds for the browser.

- [ ] **Step 5: Commit**

```bash
git add crates/pulse-core/src/analysis/agreement.rs crates/pulse-core/src/analysis/mod.rs crates/pulse-core/tests/agreement.rs
git commit -m "Score pulse's breaths against breaths a sitter marked

A marked sit keeps only its length, heart rate, motion and marks. Its
score pairs marks with inhales after the first minute, within 2 seconds,
and finds the marked rate by pulse's own rule, so the retune's bar can be
checked: rate within 0.5 a minute, 90% matched, at most 10% extra. A
simulated sit marked at its true inhales meets it.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4: The fixture builder and the report

**Files:**
- Create: `examples/breath_fixture.rs`, `crates/pulse-core/examples/breath_score.rs`

**Interfaces:**
- Consumes: `pulse::marks::read_marks` (Task 1); `MarkedSit`, `Score::meets_bar` (Task 3).
- Produces: `cargo run --example breath_fixture -- <sit file> <marks file> <name>` writes `crates/pulse-core/tests/fixtures/breath/<name>.json`; `cargo run -p pilgrim-pulse-core --example breath_score` prints one row per fixture: marks after the first minute, matched and extra shares, missed, the marked and pulse rates, and whether it meets the bar.

- [ ] **Step 1: Write the builder**

Create `examples/breath_fixture.rs`:

```rust
//! Builds a breath fixture from a sit marked with `pulse sit --mark-breaths`:
//! its length, heartbeats and motion, and its marks, written to
//! `crates/pulse-core/tests/fixtures/breath/<name>.json`. Nothing else of the
//! sit is kept: no ECG, date, note, practice or device id.
//!
//! cargo run --example breath_fixture -- <sit file> <marks file> <name>

use std::fs;
use std::path::Path;

use anyhow::{Context, Result, bail};
use pulse::marks::read_marks;
use pulse_core::analysis::agreement::MarkedSit;
use pulse_core::session::Session;

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [sit_path, marks_path, name] = args.as_slice() else {
        bail!("usage: breath_fixture <sit file> <marks file> <name>");
    };
    let bytes = fs::read(sit_path).with_context(|| format!("couldn't read {sit_path}"))?;
    let session =
        Session::from_json(&bytes).with_context(|| format!("{sit_path} isn't a pulse sit"))?;
    let marks = read_marks(Path::new(marks_path))?;
    if marks.is_empty() {
        bail!("{marks_path} holds no marks");
    }
    let Some(marked) = MarkedSit::from_session(&session, marks) else {
        bail!("{sit_path} has no motion recording to tune breath detection against");
    };
    let folder =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/pulse-core/tests/fixtures/breath");
    fs::create_dir_all(&folder).with_context(|| format!("couldn't create {}", folder.display()))?;
    let path = folder.join(format!("{name}.json"));
    fs::write(&path, serde_json::to_vec(&marked)?)
        .with_context(|| format!("couldn't write {}", path.display()))?;
    println!(
        "wrote {} ({} marks over {:.0} s)",
        path.display(),
        marked.marks.len(),
        marked.duration_secs
    );
    Ok(())
}
```

- [ ] **Step 2: Write the report**

Create `crates/pulse-core/examples/breath_score.rs`:

```rust
//! Prints how pulse's breaths agree with each breath fixture's marks, for
//! tuning breath detection against real sits.
//!
//! cargo run -p pilgrim-pulse-core --example breath_score

use std::fs;
use std::path::{Path, PathBuf};

use pulse_core::analysis::agreement::MarkedSit;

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

fn or_dash(value: Option<f64>, show: impl Fn(f64) -> String) -> String {
    value.map_or_else(|| "-".to_string(), show)
}

fn main() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/breath");
    let paths = fixtures(&folder);
    if paths.is_empty() {
        println!("no breath fixtures in {}", folder.display());
        return;
    }
    println!(
        "{:<10} {:>6} {:>8} {:>6} {:>7} {:>8} {:>8} {:>5}",
        "fixture", "marks", "matched", "extra", "missed", "marked", "pulse", "bar"
    );
    for path in paths {
        let name = path.file_stem().unwrap_or_default().to_string_lossy();
        let bytes = fs::read(&path).unwrap_or_else(|err| panic!("couldn't read {name}: {err}"));
        let marked: MarkedSit = serde_json::from_slice(&bytes)
            .unwrap_or_else(|err| panic!("{name} isn't a breath fixture: {err}"));
        let score = marked.score();
        let a = &score.agreement;
        let share = |value: Option<f64>| or_dash(value, |s| format!("{:.0}%", s * 100.0));
        let rate = |value: Option<f64>| or_dash(value, |r| format!("{r:.1}/min"));
        println!(
            "{:<10} {:>6} {:>8} {:>6} {:>7} {:>8} {:>8} {:>5}",
            name,
            a.marks,
            share(a.matched_share()),
            share(a.extra_share()),
            a.missed(),
            rate(a.marked_rate),
            rate(score.pulse_rate),
            if score.meets_bar() { "meets" } else { "short" }
        );
    }
}
```

- [ ] **Step 3: Run both on a simulated sit, and the builder's refusals**

```bash
SMOKE=$(mktemp -d)
cargo run -q --locked --example zip_fixtures -- "$SMOKE"
printf '{"at":5.0}\n{"at":15.0}\n{"at":25.0}\n' > "$SMOKE/marks.jsonl"
: > "$SMOKE/empty.jsonl"
cargo run -q --locked --example breath_fixture -- "$SMOKE/sits/2026-12-16_2110_breath.pulse.json" "$SMOKE/marks.jsonl" smoke
cargo run -q --locked -p pilgrim-pulse-core --example breath_score
cargo run -q --locked --example breath_fixture -- "$SMOKE/sits/2026-12-16_2110_breath.pulse.json" "$SMOKE/empty.jsonl" smoke
cargo run -q --locked --example breath_fixture -- "$SMOKE/marks.jsonl" "$SMOKE/marks.jsonl" smoke
cargo run -q --locked --example breath_fixture -- only-one-argument
```

Expected, in order:
- `wrote …/crates/pulse-core/tests/fixtures/breath/smoke.json (3 marks over 40 s)`;
- a header row, then `smoke  0  -  -  0  -  11.6/min  short` (a 40-second sit has nothing after its first minute to pair);
- `Error: …/empty.jsonl holds no marks`;
- `Error: …/marks.jsonl isn't a pulse sit`, with the session error beneath;
- `Error: usage: breath_fixture <sit file> <marks file> <name>`.

Then remove the trial fixture and its folder: `rm crates/pulse-core/tests/fixtures/breath/smoke.json && rmdir crates/pulse-core/tests/fixtures/breath`.

- [ ] **Step 4: Lint**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets --locked -- -D warnings`
Expected: no warnings.

- [ ] **Step 5: Commit**

```bash
git add examples/breath_fixture.rs crates/pulse-core/examples/breath_score.rs
git commit -m "Build breath fixtures from marked sits, and print their scores

breath_fixture keeps a marked sit's length, heart rate, motion and marks
and nothing else; breath_score prints each fixture's agreement with
pulse's breaths and whether it meets the bar.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5: Record the three sits, and commit their fixtures

This task needs the author: they sit, and they mark. The executor builds, explains, waits, then turns the sits into fixtures.

**Files:**
- Create: `crates/pulse-core/tests/fixtures/breath/natural.json`, `slow.json`, `shifting.json`
- Modify: `IMPLEMENTATION_PLAN.md` (a stage entry for the breath retune, with the baseline scores)

**Interfaces:**
- Consumes: `pulse sit --mark-breaths` (Task 2); `breath_fixture` and `breath_score` (Task 4).
- Produces: the three fixtures part 2 tunes against, and their baseline scores.

- [ ] **Step 1: Build the branch**

Run: `(cd web && npm ci && npm run build) && cargo build --release --locked`
Expected: `target/release/pulse` exists, and `target/release/pulse sit --help` doesn't list `--mark-breaths` (it's hidden).

- [ ] **Step 2: The author records three marked sits**

Ask the author to run each sit in their own terminal (their keystrokes must reach pulse, which a session-driven terminal can't relay), wearing the strap with damp electrodes, sitting still, and pressing Space as each in-breath begins:

```sh
./target/release/pulse sit --mark-breaths --minutes 10 --practice breath
```

- `natural`: breathing as it comes;
- `slow`: deliberately slow, around 5 breaths a minute;
- `shifting`: breathing as it comes, shifting posture three or four times.

At the end of each, they type its name (`natural`, `slow` or `shifting`) as the note. These are real sits in the author's own data folder; the executor reads them and runs no `pulse` against that folder.

- [ ] **Step 3: Find each sit and its marks**

For each name, the sit is the newest file in `~/.local/share/pulse/sits/` whose note is that name, and its marks are `~/.local/share/pulse/marks/<id>.jsonl`, where `<id>` is the sit's `id`:

```bash
for name in natural slow shifting; do
  sit=$(grep -l "\"note\":\"$name\"" ~/.local/share/pulse/sits/*.pulse.json | tail -1)
  id=$(jq -r .id "$sit")
  echo "$name: $sit, $(wc -l < ~/.local/share/pulse/marks/$id.jsonl) marks"
done
```

Expected: three sits, each with at least 40 marks (30 for `slow`). Fewer means Space didn't reach pulse or the sit was cut short: ask the author before going on.

- [ ] **Step 4: Build the fixtures and check what they hold**

```bash
for name in natural slow shifting; do
  sit=$(grep -l "\"note\":\"$name\"" ~/.local/share/pulse/sits/*.pulse.json | tail -1)
  cargo run -q --locked --example breath_fixture -- "$sit" ~/.local/share/pulse/marks/$(jq -r .id "$sit").jsonl $name
done
for f in crates/pulse-core/tests/fixtures/breath/*.json; do echo "$f: $(jq -r 'keys | join(",")' $f), $(du -k $f | cut -f1) KB"; done
```

Expected: each fixture's keys are exactly `accelerometer,durationSecs,heartRate,marks`, and each is about 500 KB.

- [ ] **Step 5: Record the baseline**

Run: `cargo run -q --locked -p pilgrim-pulse-core --release --example breath_score`
Expected: one row per fixture. `slow` is expected to fall short (pulse counted the author's slow breathing about twice on 2026-12-23); whatever the rows say is the baseline part 2 starts from.

In `IMPLEMENTATION_PLAN.md`, add this stage before `## Stage 5b: Scenes`, with the report's table pasted where shown:

```markdown
## Breath retune (0.1.1)
**Goal**: Breath detection agrees with breaths the sitter marked, including slow meditative breathing, and old sits redraw with it.
**Success Criteria**: For each breath fixture: pulse's breath rate within 0.5 a minute of the marked rate; after the first minute, at least 90% of marks matched by an inhale within 2 seconds and at most 10% of inhales unmatched; the simulator's truth tests still pass.
**Tests**: `crates/pulse-core/tests/agreement.rs` (the score); the bar tests over `crates/pulse-core/tests/fixtures/breath/` come with the tuning.
**Spec**: `docs/superpowers/specs/2026-12-23-pulse-breath-retune-design.md`
**Plan**: `docs/superpowers/plans/2026-12-23-pulse-breath-retune-part-1.md` (marking and fixtures); part 2 (tuning and release) follows.
**Status**: In Progress. Marking, the score and the three fixtures are done; baseline from `breath_score`:

    <the breath_score table>
```

- [ ] **Step 6: Commit**

```bash
git add crates/pulse-core/tests/fixtures/breath IMPLEMENTATION_PLAN.md
git commit -m "Add three marked sits as breath fixtures, with their baseline

Natural, slow and shifting sits marked by the author, kept as length,
heart rate, motion and marks only, and published with their consent.
The baseline scores are what the tuning starts from.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
