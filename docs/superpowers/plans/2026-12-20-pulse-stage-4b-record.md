# pulse Stage 4b (Record) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A whole sit in the browser, as `pulse sit` does it in the terminal: a Polar H10 over Web Bluetooth (or a simulated strap), the core's own sit engine, analysis and scenes on canvas, the CLI's bowl, a journal in IndexedDB that survives a closed tab, and the sit kept in the browser; then the Pages workflow deploys on every push, ready for the author's launch.

**Architecture:** The pure half of the CLI's sit loop moves into the core as `pulse_core::live::LiveSit` (inputs with the time in, actions out, frames and reveals drawn), and pulse-wasm exposes it with a `Simulator`, `assembleJournal` and `readJournal`; drawings reach the page as strokes (SVG path data, a band as its two radii). On the page, a `Sit` drives the core from a `Strap` (Web Bluetooth or simulated) and a `Clock`, writing journal chunks to IndexedDB; `sitScreen` shows the scene and almost nothing else; `runSit` carries a sit from the strap to its reveal, note and keeping; `main.ts` adds Begin a sit, recovery notes and the wiring. The Pages workflow gains a push trigger.

**Tech Stack:** Rust 1.99.1 (edition 2024), wasm-bindgen 0.2.130; Vite 8, TypeScript 7, Vitest 5, jsdom, `fake-indexeddb` 6; Web Bluetooth, Web Locks, Web Audio, the Screen Wake Lock and Fullscreen APIs, through minimal interfaces of our own.

**Spec:** `docs/superpowers/specs/2026-12-20-pulse-stage-4b-record-design.md` (parent: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`; builds on `docs/superpowers/specs/2026-12-20-pulse-stage-4a-keep-design.md` and the CLI's `src/sit.rs`)

## Global Constraints

- Edition 2024, toolchain 1.99.1.
- pulse-core stays pure: no I/O, no clock, no environment, no randomness. Its dependencies stay `serde` and `serde_json`, and it must still build for `wasm32-unknown-unknown`. Time comes in as arguments (`now` in seconds, `wall` as RFC 3339).
- `wasm-bindgen` stays pinned at `=0.2.130`, matching the CLI that `web/scripts/build-wasm.sh` runs.
- No new dependency anywhere, runtime or dev.
- The CLI keeps its own sit loop; only the beat pulse moves into the core.
- The sit as the CLI runs it: a tick every 50 ms (`TICK`); journal flushes every 2 seconds (`FLUSH_EVERY_SECS`); the simulated strap advances every 100 ms; reconnects after 1, 2, 4 and 8 seconds, then every 10; the corner shows for 3 seconds; frames at up to 30 a second.
- IndexedDB: database `pulse` goes to version 2, adding the store `journals` (auto-increment keys, index `id`); version 1's stores are untouched. A journal goes only after its sit is kept and every chunk has been written.
- Web Locks: the sitting tab holds `pulse-sit-<id>`; a journal whose lock is held is never offered for recovery.
- Remembered under the `localStorage` key `pulse-sit`: practice, minutes, scene, bell and your own practices. A simulated sit never changes them. Defaults: breath, open-ended, corona, bowl.
- `recordedBy` is `"pulse 0.1.0 (web)"`. A simulated sit writes no journal and is never kept.
- Wording, exactly: `Begin a sit`; `Import sits`; `Recording needs a Polar H10 and Chrome or Edge.`; `Connect the strap`; `or try it with a simulated strap`; `change`; `other…`; `Wet the strap’s electrodes and put it on first; it wakes on skin contact. Close Polar Beat or a watch that may be holding it.`; `Recording needs Chrome or Edge on a computer or Android, and a Polar H10. Everything else works here, and so does a simulated sit.`; `Bluetooth is off or missing on this device.`; `Couldn’t open the strap picker (…).`; `Couldn’t connect to <name> (<reason>). Is it on and damp? Close Polar Beat or a watch that may be holding it.`; `Try again`; `That device doesn’t send heart rate.`; the listening captions as the CLI's (`listening for your heart…`, `no skin contact yet. wet the strap's electrodes and wait a moment.`, `waking the strap's sensors…`, `the strap didn't start breath sensing.` with `Continue` and `Stop`); the arrival line as the CLI's, ` · simulated` for a simulated strap, `Begin`; `Keep this page open; the screen will stay on.`; `end the sit`; `A word about this sit?`; `This was a simulated sit; it isn’t kept.`; `seal as PNG`; `This browser couldn’t keep the sit (…). It was downloaded as <name>, and will be offered again on your next visit.`; `An unfinished zazen sit from Thursday 17 December, 6:40 am. Recover it · Discard`; `An unfinished sit couldn’t be read (…). Discard`; `Recovered the zazen sit from 6:40 am.`
- Names and reasons are text on the page, never markup.
- Never commit real heart data; tests play the core's simulator.
- Nothing goes public: don't create the GitHub repository, push, or turn on Pages. The launch is the author's, after the merge.
- American English. No comments that restate code.
- Rust: `cargo fmt --all` before every commit; `cargo clippy --workspace --all-targets -- -D warnings` must pass (check its exit status, not a piped tail). Web: `npx vitest run` and `npx tsc --noEmit` in `web/` must pass; after any change under `crates/`, run `npm run build:wasm` in `web/` before the web tests, which load the real WASM.
- Web tests use `// #given`, `// #when`, `// #then`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never run `pulse` against the real `~/.local/share/pulse` or `~/.config/pulse`; try it with `XDG_DATA_HOME`, `XDG_CONFIG_HOME` and `HOME` pointed at a scratch folder.

## Review Focus

1. **A strap that drops and comes back, or connects and then won't send** (flaky Bluetooth right after pairing): a drop is recorded and the strap reconnects in the background; a strap that won't start sending goes back to Begin a sit with `Couldn’t connect to …`, the strap disconnected and the lock freed, never a frozen screen. Tests: Task 1 `a_drop_and_a_return_are_journaled_and_the_streams_restarted`; Task 4 "reconnects after a drop, trying after 1, 2, 4 and 8 seconds and then every 10" and "says plainly when it connects but won’t start sending"; Task 6 "records a drop and a return, and carries on"; Task 10 "lets the strap, the lock and the screen go when the strap won’t start, and says why".
2. **A hidden or backgrounded tab**: browsers slow a hidden tab's timers, so a timed sit keeps its time from the strap's packets and its closing bell is on time; the wake lock, which the browser drops when the page hides, is taken again when it shows. Tests: Task 6 "keeps time on the strap’s packets when the browser stalls its timers, so the closing bell isn’t late"; Task 10 "takes the wake lock again whenever the page shows again, and lets it and fullscreen go at the end".
3. **Two tabs, and a tab reopened after a crash**: a journal whose sit is in progress in another tab is never offered; a journal that can't be read says so; a reopened tab lands on Begin a sit, which offers the sit cut short too. Tests: Task 5 "are found in journals whose sit isn’t in progress in another tab" and "include a journal that can’t be read, saying why"; Task 10 "keeps a recorded sit with its note, lets its journal go, and opens it" (the lock held while sitting); Task 11 `recovery-notes.test.ts`; Task 12's reload by eye.
4. **A full browser at the end of a sit**: nothing is lost; the session file downloads and the journal stays to recover; a journal is never removed before its last chunk lands. Tests: Task 10 "downloads a sit the browser won’t keep, and keeps its journal to recover" and "keeps a recorded sit with its note, lets its journal go, and opens it".
5. **The scene looking as it does in the terminal**: Corona's band is a soft glow, not a solid ring; the reveal plays on the scene alone, without the corner left over; a touch screen is told once to keep the page open. Tests: Task 2 `a_band_gives_a_canvas_the_rings_it_glows_between_as_the_cli_draws_it`; Task 7 "glows a band between its rings as the CLI draws it, strongest midway and clear at both edges"; Task 9 "leaves only the scene for the reveal once put away, even with the corner showing" and "asks a touch screen to keep the page open at arrival".

## File Structure

```
crates/pulse-core/src/beat.rs        moved from the CLI: the beat pulse that lights Darkroom's dot
crates/pulse-core/src/live.rs        LiveSetup, LiveAction, LiveSit, scene_name
crates/pulse-core/src/svg.rs         Stroke, strokes: a drawing as marks for a canvas
crates/pulse-wasm/src/live.rs        Sitting, Simulated, assemble_journal, read_journal; JS LiveSit, Simulator
src/lib.rs, src/sit.rs               the CLI uses pulse_core::beat
web/src/
├── types.ts, wasm.ts                SitSetup, SitPhase, SitAction, Stroke…; liveSit, simulator, assembleJournal, readJournal
├── node-fs.d.ts, real-core.ts       the web tests load the real WASM
├── clock.ts, stepped-clock.ts       Clock, browserClock, localTime, later; SteppedClock for tests
├── strap.ts                         Strap, StrapEvents, simulatedStrap
├── bluetooth.ts                     connectStrap, bluetoothState, StrapProblem
├── idb.ts                           version 2: the journals store
├── journal.ts, locks.ts             Journals, JournalWriter; Locks, sitLock, browserLocks
├── recovery.ts                      unfinishedSits, recoverSit
├── browser-store.ts                 keepSit
├── played-sit.ts                    a simulated sit played through the core, for tests
├── sitting.ts                       Sit: the sit's loop
├── painter.ts, bell.ts              the canvas painter; the bowl in Web Audio
├── choices.ts, begin.ts             what is remembered; the Begin a sit page
├── sit-captions.ts, sit-screen.ts   the captions; the sit's screen
├── sit-end.ts, sit-flow.ts          the reveal, the note, the simulated end; runSit, browserScreen
├── recovery-notes.ts                the notes for sits cut short
├── routes.ts, sit.ts, first-visit.ts   #/begin; dayName; Begin a sit on the first visit
├── main.ts                          Begin a sit, recovery, the wiring
└── style.css                        the begin page, the sit screen, the end, the notes
.github/workflows/pages.yml          deploys on every push to main
IMPLEMENTATION_PLAN.md               Stage 4b's plan, status and launch step 5
```

---

### Task 1: Run a sit in the core, as the CLI's loop runs it

**Files:**
- Move: `src/beat.rs` → `crates/pulse-core/src/beat.rs`; `tests/beat.rs` → `crates/pulse-core/tests/beat.rs`
- Modify: `crates/pulse-core/src/lib.rs`, `src/lib.rs`, `src/sit.rs`
- Create: `crates/pulse-core/src/live.rs`, `crates/pulse-core/tests/live.rs`

**Interfaces:**
- Consumes: `pulse_core::sit::{SitEngine, SitConfig, Input, Action, Phase}`, `pulse_core::analysis::Analyzer`, `pulse_core::scene::{SceneState, SceneKind, Motion, BellStrike, Reveal}`, `pulse_core::seal::Seal`, `pulse_core::draw::Drawing`, `pulse_core::session::Device`, `pulse_core::sim` (tests).
- Produces: `pulse_core::beat::BeatPulse` (moved, unchanged).
- Produces: `pulse_core::live::{LiveSetup { id: String, practice: String, minutes: Option<u32>, scene: SceneKind, has_pmd: bool, recorded_by: String, device: Device }, LiveAction::{Send(Vec<u8>), Journal(String), Bell(BellStrike), Ended { ended_at: String, early: bool }, Log(String)}, LiveSit, scene_name(SceneKind) -> &'static str}`; `LiveSit::new(LiveSetup)`, `phase() -> Phase`, `elapsed(now: f64) -> Option<f64>`, `handle(&mut self, now: f64, wall: &str, input: Input) -> Vec<LiveAction>`, `glow() -> f32`, `frame(now: f64, motion: Motion) -> Drawing`, `reveal_secs(motion: Motion) -> f64`, `reveal(&seal, t: f64, motion: Motion) -> Reveal`.

- [ ] **Step 1: Move the beat pulse into the core**

The beat pulse is pure (it is given the time), and the live sit needs it.

Run: `git mv src/beat.rs crates/pulse-core/src/beat.rs && git mv tests/beat.rs crates/pulse-core/tests/beat.rs`

In `crates/pulse-core/tests/beat.rs`, replace `use pulse::beat::BeatPulse;` with `use pulse_core::beat::BeatPulse;`. In `crates/pulse-core/src/lib.rs`, add `pub mod beat;` after `pub mod analysis;`. In `src/lib.rs`, delete `pub mod beat;`. In `src/sit.rs`, delete `use crate::beat::BeatPulse;` and add `use pulse_core::beat::BeatPulse;` after `use crate::note::{NoteEditor, NoteStatus};`.

Run: `cargo test --workspace 2>&1 | grep -E "^test result" | awk '{p+=$4; f+=$6} END {print p, f}'`
Expected: `525 0`: the same tests pass, five of them now in pulse-core.

- [ ] **Step 2: Write the failing tests**

The tests drive `LiveSit` as the page will: the core's simulator plays the strap, every command is answered, and time moves in 50 ms ticks. A sit's journal lines assemble, with the CLI's own `parse_journal` and `assemble`, into the session the simulator sent.

**File:** `crates/pulse-core/tests/live.rs`
```rust
use std::collections::VecDeque;

use pulse_core::analysis::analyze;
use pulse_core::journal::{Entry, assemble, parse_journal};
use pulse_core::live::{LiveAction, LiveSetup, LiveSit};
use pulse_core::scene::{BellStrike, Motion, Reveal, SceneKind};
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::{Device, EventKind};
use pulse_core::sim::{SimPacket, Simulator};
use pulse_core::sit::{Input, Phase};

const STEP: f64 = 0.05;

fn setup(minutes: Option<u32>, scene: SceneKind, has_pmd: bool) -> LiveSetup {
    LiveSetup {
        id: "live-test".to_string(),
        practice: "zazen".to_string(),
        minutes,
        scene,
        has_pmd,
        recorded_by: "pulse 0.1.0 (web)".to_string(),
        device: Device::from_advertised_name("Polar H10 A1B2C3D4", Some("3.1.1".to_string())),
    }
}

/// The local time `now` seconds after 06:40, as the page passes it.
fn wall(now: f64) -> String {
    let secs = now as u64;
    format!("2026-12-17T06:{:02}:{:02}+09:00", 40 + secs / 60, secs % 60)
}

/// A sit played against the simulator, beginning at arrival, until `until`
/// or its end, with `events` fed in at their times.
struct Played {
    sit: LiveSit,
    actions: Vec<(f64, LiveAction)>,
    now: f64,
    brightest: f32,
}

impl Played {
    fn journal(&self) -> String {
        self.actions
            .iter()
            .filter_map(|(_, action)| match action {
                LiveAction::Journal(line) => Some(line.as_str()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("\n")
    }

    fn when(&self, wanted: impl Fn(&LiveAction) -> bool) -> Option<f64> {
        self.actions
            .iter()
            .find(|(_, action)| wanted(action))
            .map(|(at, _)| *at)
    }

    fn seal(&self) -> Seal {
        let (header, entries) = parse_journal(&self.journal()).unwrap();
        let session = assemble(header, entries, wall(self.now), None);
        Seal::build(&SealInput::from_analysis(&session, &analyze(&session)))
    }
}

fn play(setup: LiveSetup, until: f64, events: &[(f64, Input)]) -> Played {
    let mut sit = LiveSit::new(setup);
    let mut sim = Simulator::new(7);
    let mut actions = Vec::new();
    let mut pending: VecDeque<(f64, Input)> = events.iter().cloned().collect();
    let mut now = 0.0;
    let mut begun = false;
    let mut brightest: f32 = 0.0;
    while now <= until && sit.phase() != Phase::Done {
        let mut inputs: Vec<Input> = sim
            .advance(now)
            .into_iter()
            .map(|(_, packet)| match packet {
                SimPacket::HeartRate(bytes) => Input::HeartRate(bytes),
                SimPacket::PmdData(bytes) => Input::PmdData(bytes),
            })
            .collect();
        while pending.front().is_some_and(|(at, _)| *at <= now) {
            inputs.push(pending.pop_front().unwrap().1);
        }
        if !begun && matches!(sit.phase(), Phase::Arrival { .. }) {
            inputs.push(Input::Enter);
            begun = true;
        }
        inputs.push(Input::Tick);
        let mut queue: VecDeque<Input> = inputs.into();
        while let Some(input) = queue.pop_front() {
            for action in sit.handle(now, &wall(now), input) {
                if let LiveAction::Send(command) = &action {
                    queue.push_back(Input::PmdControl(sim.answer(command)));
                }
                actions.push((now, action));
            }
        }
        brightest = brightest.max(sit.glow());
        now += STEP;
    }
    Played {
        sit,
        actions,
        now,
        brightest,
    }
}

fn event_kinds(journal: &str) -> Vec<EventKind> {
    let (_, entries) = parse_journal(journal).unwrap();
    entries
        .into_iter()
        .filter_map(|entry| match entry {
            Entry::Event(event) => Some(event.kind),
            _ => None,
        })
        .collect()
}

#[test]
fn a_timed_sit_journals_what_the_strap_sent() {
    let played = play(setup(Some(1), SceneKind::Corona, true), 200.0, &[]);
    let (header, entries) = parse_journal(&played.journal()).unwrap();
    assert_eq!(
        (
            header.practice.as_str(),
            header.scene.as_str(),
            header.recorded_by.as_str()
        ),
        ("zazen", "corona", "pulse 0.1.0 (web)")
    );
    assert_eq!(header.device.model, "Polar H10");
    assert!(header.ecg && header.accelerometer);
    let heart = entries
        .iter()
        .filter(|e| matches!(e, Entry::HeartRate(_)))
        .count();
    let motion: usize = entries
        .iter()
        .map(|e| match e {
            Entry::Acc(frame) => frame.xyz.len() / 3,
            _ => 0,
        })
        .sum();
    assert!(heart > 50, "{heart} heart-rate entries");
    assert!(
        motion > 2500,
        "{motion} accelerometer samples in a minute at 50 Hz"
    );
}

#[test]
fn the_sit_starts_at_the_wall_time_of_begin_and_ends_on_time_with_the_closing_bell() {
    let played = play(setup(Some(1), SceneKind::Corona, true), 200.0, &[]);
    let opened = played
        .when(|a| *a == LiveAction::Bell(BellStrike::Opening))
        .unwrap();
    let closed = played
        .when(|a| *a == LiveAction::Bell(BellStrike::Closing))
        .unwrap();
    let (header, _) = parse_journal(&played.journal()).unwrap();
    assert_eq!(header.started_at, wall(opened));
    assert!(
        (closed - opened - 60.0).abs() <= STEP * 1.5,
        "{opened} → {closed}"
    );
    assert!(played.actions.iter().any(|(at, a)| *a
        == LiveAction::Ended {
            ended_at: wall(*at),
            early: false,
        }));
    assert_eq!(played.sit.phase(), Phase::Done);
    assert!(event_kinds(&played.journal()).contains(&EventKind::ClosingBell));
}

#[test]
fn quitting_ends_the_sit_early_and_keeps_what_was_recorded() {
    let played = play(
        setup(None, SceneKind::Corona, true),
        200.0,
        &[(40.0, Input::Quit)],
    );
    assert!(
        played
            .actions
            .iter()
            .any(|(_, a)| matches!(a, LiveAction::Ended { early: true, .. }))
    );
    assert!(event_kinds(&played.journal()).contains(&EventKind::EndedEarly));
    assert!(played.now < 42.0);
}

#[test]
fn a_drop_and_a_return_are_journaled_and_the_streams_restarted() {
    let played = play(
        setup(None, SceneKind::Corona, true),
        40.0,
        &[(20.0, Input::Disconnected), (25.0, Input::Reconnected)],
    );
    let kinds = event_kinds(&played.journal());
    assert!(kinds.contains(&EventKind::Disconnected) && kinds.contains(&EventKind::Reconnected));
    assert!(
        played
            .actions
            .iter()
            .any(|(at, a)| *at >= 25.0 && matches!(a, LiveAction::Send(_)))
    );
}

#[test]
fn a_strap_without_pmd_records_heartbeats_only() {
    let played = play(setup(Some(1), SceneKind::Corona, false), 200.0, &[]);
    let (header, entries) = parse_journal(&played.journal()).unwrap();
    assert!(!header.ecg && !header.accelerometer);
    assert!(
        !entries
            .iter()
            .any(|e| matches!(e, Entry::Acc(_) | Entry::Ecg(_)))
    );
    assert!(
        !played
            .actions
            .iter()
            .any(|(_, a)| matches!(a, LiveAction::Send(_)))
    );
}

#[test]
fn the_corona_waits_as_a_faint_circle_then_moves_with_the_sit() {
    let waiting = LiveSit::new(setup(None, SceneKind::Corona, true));
    let played = play(setup(None, SceneKind::Corona, true), 30.0, &[]);
    assert_eq!(waiting.frame(0.0, Motion::Full).shapes.len(), 1);
    assert!(played.sit.frame(played.now, Motion::Full).shapes.len() > 20);
    assert!(played.sit.elapsed(played.now).unwrap() > 20.0);
}

#[test]
fn the_darkroom_draws_nothing_live_but_its_dot_glows_with_the_beats() {
    let played = play(setup(None, SceneKind::Darkroom, true), 30.0, &[]);
    assert!(played.sit.frame(played.now, Motion::Full).shapes.is_empty());
    assert!(played.brightest > 0.5, "{}", played.brightest);
}

#[test]
fn the_reveal_plays_from_the_sit_into_its_seal() {
    let played = play(setup(Some(1), SceneKind::Corona, true), 200.0, &[]);
    let seal = played.seal();
    let secs = played.sit.reveal_secs(Motion::Full);
    let Reveal::Drawing(start) = played.sit.reveal(&seal, 0.0, Motion::Full) else {
        panic!("the corona's reveal is a drawing");
    };
    let Reveal::Drawing(end) = played.sit.reveal(&seal, secs, Motion::Full) else {
        panic!("the corona's reveal is a drawing");
    };
    assert!(secs > 0.0);
    assert!(!start.shapes.is_empty());
    assert_eq!(end, seal.drawing());
}
```

- [ ] **Step 3: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test live`
Expected: compile error `unresolved import pulse_core::live`.

- [ ] **Step 4: Write the live sit**

`LiveSit` mirrors `src/sit.rs`: Begin makes the journal's header with `started_at` the wall time given; each recorded entry goes into the journal and, once the sit has begun, through the analyzer into the scene; a disconnect and the bells reach the scene; each raw beat comes from the beat pulse. Add `pub mod live;` after `pub mod journal;` in `crates/pulse-core/src/lib.rs`.

**File:** `crates/pulse-core/src/live.rs`
```rust
//! A sit as it happens, apart from how it is shown, heard or kept: the sit
//! engine's decisions, the live analysis and the scene, fed in order as the
//! CLI's sit loop feeds them, answering with what to do. No I/O and no clock:
//! the caller passes the time with every input.

use crate::analysis::{Analyzer, Output};
use crate::beat::BeatPulse;
use crate::draw::Drawing;
use crate::journal::{Entry, Header};
use crate::scene::{BellStrike, Motion, Reveal, SceneKind, SceneState};
use crate::seal::{Seal, SealInput};
use crate::session::{Device, EventKind};
use crate::sit::{Action, Input, Phase, SitConfig, SitEngine};

/// What a sit is before it begins: who is sitting what, for how long, on which strap.
#[derive(Debug, Clone)]
pub struct LiveSetup {
    pub id: String,
    pub practice: String,
    pub minutes: Option<u32>,
    pub scene: SceneKind,
    pub has_pmd: bool,
    pub recorded_by: String,
    pub device: Device,
}

/// What the caller does next.
#[derive(Debug, Clone, PartialEq)]
pub enum LiveAction {
    /// Write these bytes to the strap's PMD control point.
    Send(Vec<u8>),
    /// Keep this line of the journal: the header first, then one entry per line.
    Journal(String),
    Bell(BellStrike),
    /// The sit is over at this wall-clock time; keep it.
    Ended {
        ended_at: String,
        early: bool,
    },
    Log(String),
}

pub struct LiveSit {
    setup: LiveSetup,
    engine: SitEngine,
    analyzer: Option<Analyzer>,
    scene: SceneState,
    beats: BeatPulse,
    began_at: Option<f64>,
    glow: f32,
}

impl LiveSit {
    pub fn new(setup: LiveSetup) -> LiveSit {
        let engine = SitEngine::new(SitConfig {
            minutes: setup.minutes,
            has_pmd: setup.has_pmd,
        });
        let scene = SceneState::new(setup.scene, scene_input(&setup, ""));
        LiveSit {
            setup,
            engine,
            analyzer: None,
            scene,
            beats: BeatPulse::default(),
            began_at: None,
            glow: 0.0,
        }
    }

    pub fn phase(&self) -> Phase {
        self.engine.phase()
    }

    pub fn elapsed(&self, now: f64) -> Option<f64> {
        self.engine.elapsed(now)
    }

    /// Feeds one input at `now` (seconds on a steady clock) and `wall` (the
    /// local time, RFC 3339), and says what to do.
    pub fn handle(&mut self, now: f64, wall: &str, input: Input) -> Vec<LiveAction> {
        let scene_now = self.began_at.map_or(0.0, |began| now - began);
        let mut out = Vec::new();
        for action in self.engine.handle(now, input) {
            match action {
                Action::SendPmd(bytes) => out.push(LiveAction::Send(bytes)),
                Action::Begin { streams } => {
                    let header = Header {
                        id: self.setup.id.clone(),
                        started_at: wall.to_string(),
                        practice: self.setup.practice.clone(),
                        scene: scene_name(self.setup.scene).to_string(),
                        recorded_by: self.setup.recorded_by.clone(),
                        device: self.setup.device.clone(),
                        ecg: streams.ecg,
                        accelerometer: streams.acc,
                    };
                    out.push(journal_line(&header));
                    self.scene = SceneState::new(self.setup.scene, scene_input(&self.setup, wall));
                    self.analyzer = Some(Analyzer::new());
                    self.began_at = Some(now);
                }
                Action::Record(entry) => {
                    out.push(journal_line(&entry));
                    if let Some(analyzer) = self.analyzer.as_mut() {
                        let outputs = analyze_entry(analyzer, &entry);
                        self.scene.push(scene_now, &outputs);
                    }
                    if let Entry::Event(event) = &entry
                        && event.kind == EventKind::Disconnected
                    {
                        self.scene.disconnected(scene_now);
                    }
                }
                Action::Beats(rr_ms) => self.beats.push(now, &rr_ms),
                Action::OpeningBell => {
                    out.push(LiveAction::Bell(BellStrike::Opening));
                    self.scene.bell(0.0, BellStrike::Opening);
                }
                Action::ClosingBell => {
                    out.push(LiveAction::Bell(BellStrike::Closing));
                    self.scene.bell(scene_now, BellStrike::Closing);
                }
                Action::Finished { ended_early } => out.push(LiveAction::Ended {
                    ended_at: wall.to_string(),
                    early: ended_early,
                }),
                Action::Quit => {}
                Action::Log(message) => out.push(LiveAction::Log(message)),
            }
        }
        self.glow = self.beats.glow(now);
        if let (Some(beat), Some(began)) = (self.beats.last_beat(), self.began_at) {
            self.scene.raw_beat(beat - began);
        }
        out
    }

    /// How brightly Darkroom's dot shows: 1 at a beat, fading after it.
    pub fn glow(&self) -> f32 {
        self.glow
    }

    pub fn frame(&self, now: f64, motion: Motion) -> Drawing {
        let scene_now = self.began_at.map_or(0.0, |began| now - began);
        self.scene.frame(scene_now, motion)
    }

    pub fn reveal_secs(&self, motion: Motion) -> f64 {
        self.scene.reveal_secs(motion)
    }

    /// The scene's ending, `t` seconds in, toward the finished sit's `seal`.
    pub fn reveal(&self, seal: &Seal, t: f64, motion: Motion) -> Reveal {
        self.scene.reveal(seal, t, motion)
    }
}

pub fn scene_name(kind: SceneKind) -> &'static str {
    match kind {
        SceneKind::Corona => "corona",
        SceneKind::Darkroom => "darkroom",
    }
}

fn scene_input(setup: &LiveSetup, started_at: &str) -> SealInput {
    let mut input = SealInput::new(&setup.id, started_at, &setup.practice);
    input.planned = setup.minutes.map(|minutes| f64::from(minutes) * 60.0);
    input
}

fn analyze_entry(analyzer: &mut Analyzer, entry: &Entry) -> Vec<Output> {
    match entry {
        Entry::HeartRate(sample) => analyzer.push_heart_rate(sample),
        Entry::Acc(frame) => analyzer.push_acc(frame),
        Entry::Event(event) => analyzer.push_event(event),
        Entry::Ecg(_) => Vec::new(),
    }
}

fn journal_line(value: &impl serde::Serialize) -> LiveAction {
    LiveAction::Journal(serde_json::to_string(value).expect("journal lines serialize"))
}
```

- [ ] **Step 5: Run them and watch them pass**

Run: `cargo test -p pilgrim-pulse-core --test live`
Expected: `8 passed`.

- [ ] **Step 6: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace 2>&1 | grep -E "^test result" | awk '{p+=$4; f+=$6} END {print p, f}' && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: clippy exits 0; `533 0`; the core builds for wasm32.

```bash
git add -A crates/pulse-core src/lib.rs src/sit.rs src/beat.rs tests/beat.rs
git commit -m "Run a sit in the core, as the CLI's loop runs it

The browser will drive the same sit as the terminal. LiveSit takes the
engine's inputs with the time and answers with what to do: commands for
the strap, journal lines in the CLI's format, bells, and the end. It
feeds the analysis and the scene as src/sit.rs does, and draws the frame
and the reveal. The beat pulse that lights Darkroom's dot moves into the
core with it.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2: Give the page the live sit, the simulated strap and journals

**Files:**
- Modify: `crates/pulse-core/src/svg.rs` (`Stroke`, `strokes`), `crates/pulse-core/tests/svg.rs`
- Create: `crates/pulse-wasm/src/live.rs`; Modify: `crates/pulse-wasm/src/lib.rs`, `crates/pulse-wasm/tests/facade.rs`
- Modify: `web/src/types.ts`, `web/src/wasm.ts`
- Create: `web/src/node-fs.d.ts`, `web/src/real-core.ts`, `web/src/live-core.test.ts`

**Interfaces:**
- Consumes: `LiveSit`, `LiveSetup`, `LiveAction`, `scene_name` (Task 1); `pulse_core::sim::Simulator`; `pulse_core::journal::{parse_journal, assemble}`.
- Produces: `pulse_core::svg::{Stroke { d: String, width: f64, alpha: f64, fill: Option<&'static str>, band: Option<[f64; 2]> }, strokes(&Drawing) -> Vec<Stroke>}`: lines and arcs stroked at their width, dots filled `"nonzero"`, a band with no path and its inner and outer radii.
- Produces, to JS: class `LiveSit(setupJson)` with `handle(now, wall, input, bytes) -> actions JSON`, `phase() -> JSON`, `elapsed(now)`, `glow()`, `frame(now, reduced) -> strokes JSON`, `revealSecs(reduced)`, `reveal(sealJson, t, reduced) -> { strokes, develop }` JSON; class `Simulator(seed)` with `advance(until) -> packets JSON`, `answer(command) -> bytes`; `assembleJournal(text, endedAt, note) -> session`; `readJournal(text) -> { id, startedAt, practice, lastAt }` JSON.
- Produces, in `web/src/types.ts`: `SceneName`, `SitSetup`, `SitInput`, `StreamSet`, `SitPhase`, `SitAction`, `Stroke { d; width; alpha; fill: 'nonzero' | null; band: [number, number] | null }`, `RevealFrame { strokes; develop: number | null }`, `SimPacket`, `JournalSummary`.
- Produces, in `web/src/wasm.ts`: `interface SitCore { handle(now, wall, input, bytes?): SitAction[]; phase(): SitPhase; elapsed(now): number | null; glow(): number; frame(now, reduced): Stroke[]; revealSecs(reduced): number; reveal(seal, t, reduced): RevealFrame; release(): void }`, `liveSit(setup: SitSetup): SitCore`; `interface SimCore { advance(until): SimPacket[]; answer(command: Uint8Array): Uint8Array; release(): void }`, `simulator(seed: number): SimCore`; `assembleJournal(text: string, endedAt: string, note: string | null): string`; `readJournal(text: string): JournalSummary`.
- Produces, for tests: `loadRealCore(): Promise<void>` in `web/src/real-core.ts`.

- [ ] **Step 1: Write the failing stroke tests**

A canvas draws the same marks as the SVG seals: the same path data, wobble included. Corona's band is the exception: the CLI's rasterizer draws it as a glow strongest midway between its rings, where an SVG fill would be a solid ring, so a band's stroke carries its radii instead of a path.

**Change:** `crates/pulse-core/tests/svg.rs`
```diff
diff --git a/crates/pulse-core/tests/svg.rs b/crates/pulse-core/tests/svg.rs
index f4bc3a1..992c08e 100644
--- a/crates/pulse-core/tests/svg.rs
+++ b/crates/pulse-core/tests/svg.rs
@@ -327,3 +327,53 @@ fn each_sit_stamps_with_its_own_grain() {
     assert_eq!(seed(&svg::hanko(&seal)), seed(&svg::hanko(&seal)));
     assert_ne!(seed(&svg::hanko(&seal)), seed(&svg::hanko(&other)));
 }
+
+#[test]
+fn a_drawing_gives_a_canvas_the_marks_its_svg_draws() {
+    let drawing = zazen().drawing();
+    let picture = svg::shapes(&drawing, INK);
+    let strokes = svg::strokes(&drawing);
+    assert_eq!(strokes.len(), drawing.shapes.len());
+    for (stroke, shape) in strokes.iter().zip(&drawing.shapes) {
+        match *shape {
+            Shape::Arc { width, alpha, .. } | Shape::Line { width, alpha, .. } => {
+                assert!(picture.contains(&format!(r#"d="{}""#, stroke.d)));
+                assert_eq!(
+                    (stroke.width, stroke.alpha, stroke.fill),
+                    (width, alpha, None)
+                );
+            }
+            Shape::Dot { alpha, .. } => {
+                assert!(stroke.d.ends_with('Z'));
+                assert_eq!((stroke.alpha, stroke.fill), (alpha, Some("nonzero")));
+            }
+            Shape::Band {
+                inner,
+                outer,
+                alpha,
+            } => {
+                assert_eq!(
+                    (stroke.alpha, stroke.fill, stroke.band),
+                    (alpha, None, Some([inner, outer]))
+                );
+            }
+        }
+    }
+}
+
+#[test]
+fn a_band_gives_a_canvas_the_rings_it_glows_between_as_the_cli_draws_it() {
+    let drawing = Drawing {
+        shapes: vec![Shape::Band {
+            inner: 0.2,
+            outer: 0.3,
+            alpha: 0.5,
+        }],
+        wobble: None,
+    };
+    let [band] = svg::strokes(&drawing).try_into().unwrap();
+    assert_eq!(
+        (band.band, band.fill, band.alpha),
+        (Some([0.2, 0.3]), None, 0.5)
+    );
+}
```

Run: `cargo test -p pilgrim-pulse-core --test svg`
Expected: compile error: no `strokes` in `svg`, no `Stroke`.

- [ ] **Step 2: Write the strokes**

**Change:** `crates/pulse-core/src/svg.rs`
```diff
diff --git a/crates/pulse-core/src/svg.rs b/crates/pulse-core/src/svg.rs
index 5336b5a..aefa594 100644
--- a/crates/pulse-core/src/svg.rs
+++ b/crates/pulse-core/src/svg.rs
@@ -3,6 +3,8 @@
 
 use std::f64::consts::TAU;
 
+use serde::Serialize;
+
 use crate::draw::{Drawing, Rgb, Shape, Wobble, point_at};
 use crate::palette::{HANKO, Theme, practice_ink};
 use crate::seal::{BOUNDARY_RADIUS, GUIDE_ALPHA, Seal};
@@ -70,6 +72,79 @@ pub fn shapes(drawing: &Drawing, ink: Rgb) -> String {
     out
 }
 
+/// One mark of a drawing for a canvas: SVG path data in the unit square, wobble
+/// included, stroked at `width` or filled (with this rule) for dots. A band has
+/// no path: it glows between its inner and outer radii, strongest midway and
+/// fading softly to both edges, as the CLI draws it.
+#[derive(Debug, Clone, PartialEq, Serialize)]
+pub struct Stroke {
+    pub d: String,
+    pub width: f64,
+    pub alpha: f64,
+    pub fill: Option<&'static str>,
+    pub band: Option<[f64; 2]>,
+}
+
+/// The marks `shapes` draws, one per shape, for a canvas to draw as `Path2D`s.
+pub fn strokes(drawing: &Drawing) -> Vec<Stroke> {
+    drawing
+        .shapes
+        .iter()
+        .map(|shape| mark(shape, drawing.wobble))
+        .collect()
+}
+
+fn mark(shape: &Shape, wobble: Option<Wobble>) -> Stroke {
+    let stroked = |d: String, width: f64, alpha: f64| Stroke {
+        d,
+        width,
+        alpha,
+        fill: None,
+        band: None,
+    };
+    match *shape {
+        Shape::Arc {
+            radius,
+            start,
+            end,
+            width,
+            alpha,
+        } => stroked(
+            path_data(&arc_points(radius, start, end, wobble), end - start >= TAU),
+            width,
+            alpha,
+        ),
+        Shape::Line {
+            from,
+            to,
+            width,
+            alpha,
+        } => stroked(
+            path_data(&line_points(from, to, wobble), false),
+            width,
+            alpha,
+        ),
+        Shape::Dot { at, radius, alpha } => Stroke {
+            d: path_data(&circle_points(place(at, wobble), radius, None), true),
+            width: 0.0,
+            alpha,
+            fill: Some("nonzero"),
+            band: None,
+        },
+        Shape::Band {
+            inner,
+            outer,
+            alpha,
+        } => Stroke {
+            d: String::new(),
+            width: 0.0,
+            alpha,
+            fill: None,
+            band: Some([inner, outer]),
+        },
+    }
+}
+
 fn element(shape: &Shape, wobble: Option<Wobble>, ink: Rgb) -> String {
     match *shape {
         Shape::Arc {
```

Run: `cargo test -p pilgrim-pulse-core --test svg`
Expected: `12 passed`.

- [ ] **Step 3: Write the failing façade tests**

**Change:** `crates/pulse-wasm/tests/facade.rs`
```diff
diff --git a/crates/pulse-wasm/tests/facade.rs b/crates/pulse-wasm/tests/facade.rs
index 371afc6..5b1156a 100644
--- a/crates/pulse-wasm/tests/facade.rs
+++ b/crates/pulse-wasm/tests/facade.rs
@@ -1,11 +1,12 @@
 use pulse_core::analysis::analyze;
 use pulse_core::analysis::summary::ANALYSIS_VERSION;
 use pulse_core::seal::{Seal, SealInput};
+use pulse_core::session::Session;
 use pulse_core::sim::simulated_session;
 use pulse_wasm::{
-    analysis_version, braid_picture, example_seal, hanko, ink_scroll_picture, open, plotter,
-    poincare_picture, practice_ink, practice_portrait, practice_seal, practice_weeks, read_sit,
-    seal_picture,
+    Simulated, Sitting, analysis_version, assemble_journal, braid_picture, example_seal, hanko,
+    ink_scroll_picture, open, plotter, poincare_picture, practice_ink, practice_portrait,
+    practice_seal, practice_weeks, read_journal, read_sit, seal_picture,
 };
 use serde_json::Value;
 
@@ -198,3 +199,188 @@ fn each_practice_ink_comes_back_as_a_css_color() {
     assert_eq!(practice_ink("walking", "light").unwrap(), "#2f5a45");
     assert!(practice_ink("zazen", "sepia").is_err());
 }
+
+fn live_setup(scene: &str) -> String {
+    serde_json::json!({
+        "id": "facade-sit",
+        "practice": "zazen",
+        "minutes": 1,
+        "scene": scene,
+        "hasPmd": true,
+        "recordedBy": "pulse 0.1.0 (web)",
+        "deviceName": "Polar H10 A1B2C3D4",
+        "firmware": "3.1.1",
+    })
+    .to_string()
+}
+
+fn wall(now: f64) -> String {
+    let secs = now as u64;
+    format!("2026-12-17T06:{:02}:{:02}+09:00", 40 + secs / 60, secs % 60)
+}
+
+/// A one-minute simulated sit through the façade: its journal and when it ended.
+fn sit_through_the_facade(scene: &str) -> (Sitting, String, String, f64) {
+    let mut sit = Sitting::new(&live_setup(scene)).unwrap();
+    let mut sim = Simulated::new(7);
+    let mut journal = Vec::new();
+    let mut ended = None;
+    let mut now = 0.0;
+    while ended.is_none() && now < 200.0 {
+        let packets: Value = serde_json::from_str(&sim.advance(now)).unwrap();
+        let mut inputs: Vec<(String, Vec<u8>)> = packets
+            .as_array()
+            .unwrap()
+            .iter()
+            .map(|p| {
+                (
+                    p["kind"].as_str().unwrap().to_string(),
+                    bytes_of(&p["bytes"]),
+                )
+            })
+            .collect();
+        let phase: Value = serde_json::from_str(&sit.phase()).unwrap();
+        if phase["phase"] == "arrival" {
+            inputs.push(("enter".to_string(), Vec::new()));
+        }
+        inputs.push(("tick".to_string(), Vec::new()));
+        while let Some((input, bytes)) = (!inputs.is_empty()).then(|| inputs.remove(0)) {
+            let actions: Value =
+                serde_json::from_str(&sit.handle(now, &wall(now), &input, &bytes).unwrap())
+                    .unwrap();
+            for action in actions.as_array().unwrap() {
+                match action["kind"].as_str().unwrap() {
+                    "send" => inputs.push((
+                        "pmdControl".to_string(),
+                        sim.answer(&bytes_of(&action["bytes"])),
+                    )),
+                    "journal" => journal.push(action["line"].as_str().unwrap().to_string()),
+                    "ended" => ended = Some(action["endedAt"].as_str().unwrap().to_string()),
+                    _ => {}
+                }
+            }
+        }
+        now += 0.05;
+    }
+    (sit, journal.join("\n"), ended.unwrap(), now)
+}
+
+fn bytes_of(value: &Value) -> Vec<u8> {
+    value
+        .as_array()
+        .unwrap()
+        .iter()
+        .map(|b| b.as_u64().unwrap() as u8)
+        .collect()
+}
+
+#[test]
+fn a_live_sit_played_through_the_facade_assembles_into_a_session() {
+    let (_, journal, ended_at, _) = sit_through_the_facade("corona");
+    let session = Session::from_json(
+        assemble_journal(&journal, &ended_at, Some("rain".to_string()))
+            .unwrap()
+            .as_bytes(),
+    )
+    .unwrap();
+    assert_eq!(
+        (
+            session.practice.as_str(),
+            session.note.as_deref(),
+            session.recorded_by.as_str()
+        ),
+        ("zazen", Some("rain"), "pulse 0.1.0 (web)")
+    );
+    assert_eq!(session.ended_at, ended_at);
+    assert_eq!(session.device.id, "A1B2C3D4");
+    assert!(session.streams.accelerometer.is_some());
+}
+
+#[test]
+fn a_live_sit_says_its_phase_and_refuses_inputs_it_does_not_know() {
+    let mut sit = Sitting::new(&live_setup("corona")).unwrap();
+    let phase: Value = serde_json::from_str(&sit.phase()).unwrap();
+    assert_eq!(
+        phase,
+        serde_json::json!({ "phase": "listening", "contactHint": false })
+    );
+    assert_eq!(
+        sit.handle(0.0, &wall(0.0), "jump", &[]).unwrap_err(),
+        "unknown input \"jump\""
+    );
+    assert!(
+        Sitting::new("{}")
+            .err()
+            .unwrap()
+            .contains("couldn't read the sit's setup")
+    );
+}
+
+#[test]
+fn a_live_sit_draws_its_frames_as_strokes() {
+    let sit = Sitting::new(&live_setup("corona")).unwrap();
+    let strokes: Value = serde_json::from_str(&sit.frame(0.0, false)).unwrap();
+    let [only] = strokes.as_array().unwrap().as_slice() else {
+        panic!("a waiting corona is one faint circle");
+    };
+    assert!(only["d"].as_str().unwrap().starts_with('M'));
+    assert!(only["width"].as_f64().unwrap() > 0.0);
+    assert_eq!(only["fill"], Value::Null);
+}
+
+#[test]
+fn a_reveal_develops_in_the_darkroom_and_is_drawn_in_the_corona() {
+    let (corona, journal, ended_at, _) = sit_through_the_facade("corona");
+    let (darkroom, _, _, _) = sit_through_the_facade("darkroom");
+    let session = assemble_journal(&journal, &ended_at, None).unwrap();
+    let seal = serde_json::to_string(
+        &serde_json::from_str::<Value>(&read_sit(session.as_bytes()).unwrap()).unwrap()["seal"],
+    )
+    .unwrap();
+    let drawn: Value = serde_json::from_str(&corona.reveal(&seal, 1.0, false).unwrap()).unwrap();
+    let developing: Value =
+        serde_json::from_str(&darkroom.reveal(&seal, 4.0, false).unwrap()).unwrap();
+    assert_eq!(drawn["develop"], Value::Null);
+    assert!(!drawn["strokes"].as_array().unwrap().is_empty());
+    assert_eq!(developing["develop"], 0.5);
+    assert!(corona.reveal_secs(false) > 0.0 && corona.reveal_secs(true) == 0.0);
+}
+
+#[test]
+fn an_unfinished_journal_says_whose_sit_it_is_and_how_far_it_got() {
+    let (_, journal, _, _) = sit_through_the_facade("corona");
+    let read: Value = serde_json::from_str(&read_journal(&journal).unwrap()).unwrap();
+    assert_eq!(read["id"], "facade-sit");
+    assert_eq!(read["practice"], "zazen");
+    assert!(
+        read["startedAt"]
+            .as_str()
+            .unwrap()
+            .starts_with("2026-12-17T06:40")
+    );
+    assert!(read["lastAt"].as_f64().unwrap() > 50.0);
+    assert!(
+        read_journal("not a journal")
+            .unwrap_err()
+            .contains("journal")
+    );
+    assert!(assemble_journal("", &wall(0.0), None).is_err());
+}
+
+#[test]
+fn the_simulator_sends_heartbeats_and_answers_commands() {
+    let mut sim = Simulated::new(7);
+    let packets: Value = serde_json::from_str(&sim.advance(3.0)).unwrap();
+    assert!(
+        packets
+            .as_array()
+            .unwrap()
+            .iter()
+            .all(|p| p["kind"] == "heartRate")
+    );
+    assert!(!packets.as_array().unwrap().is_empty());
+    assert_eq!(
+        sim.answer(&[2, 0, 0, 1, 130, 0, 1, 1, 14, 0]),
+        [240, 2, 0, 0, 0]
+    );
+}
```

Run: `cargo test -p pulse-wasm --test facade`
Expected: compile error: unresolved imports from `pulse_wasm` (`Sitting`, `Simulated`, `assemble_journal`, `read_journal`).

- [ ] **Step 4: Write the façade's live sit**

`Sitting` and `Simulated` are plain Rust, tested natively; `LiveSit` and `Simulator` wrap them for JS. Inputs arrive as their names (`"heartRate"`, `"pmdControl"`, `"pmdData"`, `"disconnected"`, `"reconnected"`, `"enter"`, `"quit"`, `"tick"`); an unknown name is refused.

**File:** `crates/pulse-wasm/src/live.rs`
```rust
//! A sit in the browser: the core's live sit, its simulator, and journals made
//! into sessions. Plain types do the work so native tests can drive them; the
//! `Js` types are what the page sees.

use pulse_core::journal::{assemble, last_at, parse_journal};
use pulse_core::live::{LiveAction, LiveSetup, LiveSit};
use pulse_core::scene::{BellStrike, Motion, Reveal, SceneKind};
use pulse_core::seal::Seal;
use pulse_core::session::Device;
use pulse_core::sim::{SimPacket, Simulator};
use pulse_core::sit::{Input, Phase, StreamSet};
use pulse_core::svg::{Stroke, strokes};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SetupIn {
    id: String,
    practice: String,
    minutes: Option<u32>,
    scene: String,
    has_pmd: bool,
    recorded_by: String,
    device_name: String,
    firmware: Option<String>,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum ActionOut {
    Send {
        bytes: Vec<u8>,
    },
    Journal {
        line: String,
    },
    Bell {
        strike: &'static str,
    },
    Ended {
        #[serde(rename = "endedAt")]
        ended_at: String,
        early: bool,
    },
    Log {
        message: String,
    },
}

#[derive(Serialize)]
#[serde(tag = "phase", rename_all = "camelCase")]
enum PhaseOut {
    Listening {
        #[serde(rename = "contactHint")]
        contact_hint: bool,
    },
    StartingStreams,
    StreamsUnavailable {
        available: Streams,
    },
    Arrival {
        streams: Streams,
    },
    Sitting {
        streams: Streams,
    },
    Done,
}

#[derive(Serialize)]
struct Streams {
    ecg: bool,
    acc: bool,
}

#[derive(Serialize)]
struct RevealOut {
    strokes: Vec<Stroke>,
    develop: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JournalOut {
    id: String,
    started_at: String,
    practice: String,
    last_at: f64,
}

#[derive(Serialize)]
struct PacketOut {
    at: f64,
    kind: &'static str,
    bytes: Vec<u8>,
}

/// The core's live sit, speaking JSON.
pub struct Sitting {
    sit: LiveSit,
}

impl Sitting {
    pub fn new(setup_json: &str) -> Result<Sitting, String> {
        let setup: SetupIn = serde_json::from_str(setup_json)
            .map_err(|err| format!("couldn't read the sit's setup: {err}"))?;
        let scene = match setup.scene.as_str() {
            "corona" => SceneKind::Corona,
            "darkroom" => SceneKind::Darkroom,
            other => return Err(format!("unknown scene {other:?}; use corona or darkroom")),
        };
        Ok(Sitting {
            sit: LiveSit::new(LiveSetup {
                id: setup.id,
                practice: setup.practice,
                minutes: setup.minutes,
                scene,
                has_pmd: setup.has_pmd,
                recorded_by: setup.recorded_by,
                device: Device::from_advertised_name(&setup.device_name, setup.firmware),
            }),
        })
    }

    /// Feeds one input, named as the page names it, and gives the actions as JSON.
    pub fn handle(
        &mut self,
        now: f64,
        wall: &str,
        input: &str,
        bytes: &[u8],
    ) -> Result<String, String> {
        let input = match input {
            "heartRate" => Input::HeartRate(bytes.to_vec()),
            "pmdControl" => Input::PmdControl(bytes.to_vec()),
            "pmdData" => Input::PmdData(bytes.to_vec()),
            "disconnected" => Input::Disconnected,
            "reconnected" => Input::Reconnected,
            "enter" => Input::Enter,
            "quit" => Input::Quit,
            "tick" => Input::Tick,
            other => return Err(format!("unknown input {other:?}")),
        };
        let actions: Vec<ActionOut> = self
            .sit
            .handle(now, wall, input)
            .into_iter()
            .map(|action| match action {
                LiveAction::Send(bytes) => ActionOut::Send { bytes },
                LiveAction::Journal(line) => ActionOut::Journal { line },
                LiveAction::Bell(strike) => ActionOut::Bell {
                    strike: match strike {
                        BellStrike::Opening => "opening",
                        BellStrike::Closing => "closing",
                    },
                },
                LiveAction::Ended { ended_at, early } => ActionOut::Ended { ended_at, early },
                LiveAction::Log(message) => ActionOut::Log { message },
            })
            .collect();
        to_json(&actions)
    }

    pub fn phase(&self) -> String {
        let phase = match self.sit.phase() {
            Phase::Listening { contact_hint } => PhaseOut::Listening { contact_hint },
            Phase::StartingStreams => PhaseOut::StartingStreams,
            Phase::StreamsUnavailable { available } => PhaseOut::StreamsUnavailable {
                available: streams(available),
            },
            Phase::Arrival { streams: set } => PhaseOut::Arrival {
                streams: streams(set),
            },
            Phase::Sitting { streams: set, .. } => PhaseOut::Sitting {
                streams: streams(set),
            },
            Phase::Done => PhaseOut::Done,
        };
        to_json(&phase).unwrap_or_default()
    }

    pub fn elapsed(&self, now: f64) -> Option<f64> {
        self.sit.elapsed(now)
    }

    pub fn glow(&self) -> f32 {
        self.sit.glow()
    }

    /// The scene's frame at `now`, as strokes.
    pub fn frame(&self, now: f64, reduced: bool) -> String {
        to_json(&strokes(&self.sit.frame(now, motion(reduced)))).unwrap_or_default()
    }

    pub fn reveal_secs(&self, reduced: bool) -> f64 {
        self.sit.reveal_secs(motion(reduced))
    }

    /// The scene's ending `t` seconds in, toward `seal_json`, the finished sit's seal.
    pub fn reveal(&self, seal_json: &str, t: f64, reduced: bool) -> Result<String, String> {
        let seal: Seal = serde_json::from_str(seal_json)
            .map_err(|err| format!("couldn't read the seal: {err}"))?;
        let out = match self.sit.reveal(&seal, t, motion(reduced)) {
            Reveal::Drawing(drawing) => RevealOut {
                strokes: strokes(&drawing),
                develop: None,
            },
            Reveal::Develop { seal, t } => RevealOut {
                strokes: strokes(&seal),
                develop: Some(t),
            },
        };
        to_json(&out)
    }
}

/// The core's simulated strap, speaking JSON.
pub struct Simulated {
    sim: Simulator,
}

impl Simulated {
    pub fn new(seed: u32) -> Simulated {
        Simulated {
            sim: Simulator::new(u64::from(seed)),
        }
    }

    /// The packets due by `until`, as JSON.
    pub fn advance(&mut self, until: f64) -> String {
        let packets: Vec<PacketOut> = self
            .sim
            .advance(until)
            .into_iter()
            .map(|(at, packet)| match packet {
                SimPacket::HeartRate(bytes) => PacketOut {
                    at,
                    kind: "heartRate",
                    bytes,
                },
                SimPacket::PmdData(bytes) => PacketOut {
                    at,
                    kind: "pmdData",
                    bytes,
                },
            })
            .collect();
        to_json(&packets).unwrap_or_default()
    }

    pub fn answer(&mut self, command: &[u8]) -> Vec<u8> {
        self.sim.answer(command)
    }
}

/// A journal, finished or not, as the session file it becomes.
pub fn assemble_journal(
    text: &str,
    ended_at: &str,
    note: Option<String>,
) -> Result<String, String> {
    let (header, entries) = parse_journal(text).map_err(|err| err.to_string())?;
    let session = assemble(header, entries, ended_at.to_string(), note);
    let bytes = session.to_json().map_err(|err| err.to_string())?;
    String::from_utf8(bytes).map_err(|err| err.to_string())
}

/// Whose sit a journal holds and how far it got, for offering it back.
pub fn read_journal(text: &str) -> Result<String, String> {
    let (header, entries) = parse_journal(text).map_err(|err| err.to_string())?;
    to_json(&JournalOut {
        id: header.id,
        started_at: header.started_at,
        practice: header.practice,
        last_at: last_at(&entries),
    })
}

#[wasm_bindgen(js_name = LiveSit)]
pub struct JsLiveSit(Sitting);

#[wasm_bindgen(js_class = LiveSit)]
impl JsLiveSit {
    #[wasm_bindgen(constructor)]
    pub fn new(setup_json: &str) -> Result<JsLiveSit, JsError> {
        Sitting::new(setup_json)
            .map(JsLiveSit)
            .map_err(|err| JsError::new(&err))
    }

    pub fn handle(
        &mut self,
        now: f64,
        wall: &str,
        input: &str,
        bytes: &[u8],
    ) -> Result<String, JsError> {
        self.0
            .handle(now, wall, input, bytes)
            .map_err(|err| JsError::new(&err))
    }

    pub fn phase(&self) -> String {
        self.0.phase()
    }

    pub fn elapsed(&self, now: f64) -> Option<f64> {
        self.0.elapsed(now)
    }

    pub fn glow(&self) -> f32 {
        self.0.glow()
    }

    pub fn frame(&self, now: f64, reduced: bool) -> String {
        self.0.frame(now, reduced)
    }

    #[wasm_bindgen(js_name = revealSecs)]
    pub fn reveal_secs(&self, reduced: bool) -> f64 {
        self.0.reveal_secs(reduced)
    }

    pub fn reveal(&self, seal_json: &str, t: f64, reduced: bool) -> Result<String, JsError> {
        self.0
            .reveal(seal_json, t, reduced)
            .map_err(|err| JsError::new(&err))
    }
}

#[wasm_bindgen(js_name = Simulator)]
pub struct JsSimulator(Simulated);

#[wasm_bindgen(js_class = Simulator)]
impl JsSimulator {
    #[wasm_bindgen(constructor)]
    pub fn new(seed: u32) -> JsSimulator {
        JsSimulator(Simulated::new(seed))
    }

    pub fn advance(&mut self, until: f64) -> String {
        self.0.advance(until)
    }

    pub fn answer(&mut self, command: &[u8]) -> Vec<u8> {
        self.0.answer(command)
    }
}

#[wasm_bindgen(js_name = assembleJournal)]
pub fn assemble_journal_json(
    text: &str,
    ended_at: &str,
    note: Option<String>,
) -> Result<String, JsError> {
    assemble_journal(text, ended_at, note).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = readJournal)]
pub fn read_journal_json(text: &str) -> Result<String, JsError> {
    read_journal(text).map_err(|err| JsError::new(&err))
}

fn streams(set: StreamSet) -> Streams {
    Streams {
        ecg: set.ecg,
        acc: set.acc,
    }
}

fn motion(reduced: bool) -> Motion {
    if reduced {
        Motion::Reduced
    } else {
        Motion::Full
    }
}

fn to_json(value: &impl Serialize) -> Result<String, String> {
    serde_json::to_string(value).map_err(|err| err.to_string())
}
```

**Change:** `crates/pulse-wasm/src/lib.rs`
```diff
diff --git a/crates/pulse-wasm/src/lib.rs b/crates/pulse-wasm/src/lib.rs
index ea70b1a..b5910dc 100644
--- a/crates/pulse-wasm/src/lib.rs
+++ b/crates/pulse-wasm/src/lib.rs
@@ -16,6 +16,10 @@ use pulse_core::svg;
 use serde::Serialize;
 use wasm_bindgen::prelude::*;
 
+mod live;
+
+pub use live::{Simulated, Sitting, assemble_journal, read_journal};
+
 const MAX_PRACTICE_SEAL: usize = 2048;
 const EXAMPLE_SEED: u64 = 7;
 const EXAMPLE_SECS: f64 = 1200.0;
```

Run: `cargo test -p pulse-wasm --test facade`
Expected: `19 passed`.

- [ ] **Step 5: Write the failing web test**

The web tests load the real WASM: `real-core.ts` reads the built `.wasm` and initializes the module with it, as the page does with its fetched copy.

**File:** `web/src/node-fs.d.ts`
```typescript
// The web tests read the built WASM from disk through Node, the one Node API
// they use; the app itself never imports it.
declare module 'node:fs' {
  export function readFileSync(path: URL): Uint8Array<ArrayBuffer>;
}
```

**File:** `web/src/real-core.ts`
```typescript
import { readFileSync } from 'node:fs';
import { initSync } from './wasm/pulse_wasm.js';

let loaded = false;

/** Loads the built WASM for tests that run the real core; `npm run build:wasm` makes it. */
export function loadRealCore(): void {
  if (loaded) return;
  initSync({ module: readFileSync(new URL('./wasm/pulse_wasm_bg.wasm', import.meta.url)) });
  loaded = true;
}
```

**File:** `web/src/live-core.test.ts`
```typescript
import { beforeAll, describe, expect, it } from 'vitest';
import { loadRealCore } from './real-core';
import type { SitAction, SitSetup } from './types';
import { assembleJournal, liveSit, readJournal, simulator } from './wasm';

const SETUP: SitSetup = {
  id: 'typed-sit',
  practice: 'zazen',
  minutes: 1,
  scene: 'corona',
  hasPmd: true,
  recordedBy: 'pulse 0.1.0 (web)',
  deviceName: 'Polar H10 A1B2C3D4',
  firmware: '3.1.1',
};

function wall(now: number): string {
  const secs = Math.floor(now);
  return `2026-12-17T06:${String(40 + Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}+09:00`;
}

/** A one-minute simulated sit through the typed core: everything it asked for. */
function playedSit(): SitAction[] {
  const sit = liveSit(SETUP);
  const strap = simulator(7);
  const actions: SitAction[] = [];
  for (let now = 0; now < 200 && sit.phase().phase !== 'done'; now += 0.05) {
    const inputs: [Parameters<typeof sit.handle>[2], Uint8Array][] = strap
      .advance(now)
      .map((packet) => [packet.kind, new Uint8Array(packet.bytes)]);
    if (sit.phase().phase === 'arrival') inputs.push(['enter', new Uint8Array()]);
    inputs.push(['tick', new Uint8Array()]);
    for (let next = inputs.shift(); next; next = inputs.shift()) {
      for (const action of sit.handle(now, wall(now), next[0], next[1])) {
        if (action.kind === 'send') inputs.push(['pmdControl', strap.answer(new Uint8Array(action.bytes))]);
        actions.push(action);
      }
    }
  }
  sit.release();
  return actions;
}

beforeAll(loadRealCore);

describe('the typed core', () => {
  it('plays a simulated sit whose journal assembles into the sit it was', () => {
    // #given
    const actions = playedSit();
    const journal = actions.flatMap((action) => (action.kind === 'journal' ? [action.line] : [])).join('\n');
    const ended = actions.find((action) => action.kind === 'ended');
    // #when
    const session = JSON.parse(assembleJournal(journal, ended?.kind === 'ended' ? ended.endedAt : '', 'rain'));
    // #then
    expect([session.practice, session.note, session.recordedBy, session.device.id]).toEqual([
      'zazen',
      'rain',
      'pulse 0.1.0 (web)',
      'A1B2C3D4',
    ]);
    expect(actions.filter((action) => action.kind === 'bell').map((action) => action.kind === 'bell' && action.strike)).toEqual([
      'opening',
      'closing',
    ]);
  });

  it('says whose sit a journal holds and how far it got', () => {
    // #given
    const journal = playedSit()
      .flatMap((action) => (action.kind === 'journal' ? [action.line] : []))
      .join('\n');
    // #when
    const read = readJournal(journal);
    // #then
    expect([read.id, read.practice, read.startedAt.slice(0, 13), read.lastAt > 50]).toEqual([
      'typed-sit',
      'zazen',
      '2026-12-17T06',
      true,
    ]);
  });

  it('draws a waiting corona as one faint circle of strokes', () => {
    // #given
    const sit = liveSit(SETUP);
    // #when
    const strokes = sit.frame(0, false);
    // #then
    expect(strokes).toHaveLength(1);
    expect([strokes[0]?.d.startsWith('M'), strokes[0]?.fill]).toEqual([true, null]);
    expect(sit.phase()).toEqual({ phase: 'listening', contactHint: false });
    sit.release();
  });
});
```

Run: `cd web && npm run build:wasm && npx vitest run src/live-core.test.ts`
Expected: its 3 tests fail: `liveSit`, `simulator` and `readJournal` aren't in `./wasm` yet.

- [ ] **Step 6: Write the types and wrappers**

**Change:** `web/src/types.ts`
```diff
diff --git a/web/src/types.ts b/web/src/types.ts
index 8ca71b2..c9dc575 100644
--- a/web/src/types.ts
+++ b/web/src/types.ts
@@ -159,3 +159,70 @@ export interface Band {
   low: number;
   high: number;
 }
+
+export type SceneName = 'corona' | 'darkroom';
+
+/** What a live sit is given before it begins. */
+export interface SitSetup {
+  id: string;
+  practice: string;
+  minutes: number | null;
+  scene: SceneName;
+  hasPmd: boolean;
+  recordedBy: string;
+  deviceName: string;
+  firmware: string | null;
+}
+
+export type SitInput = 'heartRate' | 'pmdControl' | 'pmdData' | 'disconnected' | 'reconnected' | 'enter' | 'quit' | 'tick';
+
+export interface StreamSet {
+  ecg: boolean;
+  acc: boolean;
+}
+
+export type SitPhase =
+  | { phase: 'listening'; contactHint: boolean }
+  | { phase: 'startingStreams' }
+  | { phase: 'streamsUnavailable'; available: StreamSet }
+  | { phase: 'arrival'; streams: StreamSet }
+  | { phase: 'sitting'; streams: StreamSet }
+  | { phase: 'done' };
+
+/** What a live sit asks the page to do. */
+export type SitAction =
+  | { kind: 'send'; bytes: number[] }
+  | { kind: 'journal'; line: string }
+  | { kind: 'bell'; strike: 'opening' | 'closing' }
+  | { kind: 'ended'; endedAt: string; early: boolean }
+  | { kind: 'log'; message: string };
+
+/** One mark for a canvas: SVG path data in the unit square, stroked at `width` or filled. */
+export interface Stroke {
+  d: string;
+  width: number;
+  alpha: number;
+  fill: 'nonzero' | null;
+  /** A band's inner and outer radii, which it glows between; it has no path. */
+  band: [number, number] | null;
+}
+
+/** A scene's ending at one moment: its strokes, and how far a darkroom print has developed. */
+export interface RevealFrame {
+  strokes: Stroke[];
+  develop: number | null;
+}
+
+export interface SimPacket {
+  at: number;
+  kind: 'heartRate' | 'pmdData';
+  bytes: number[];
+}
+
+/** Whose sit an unfinished journal holds, and how far it got. */
+export interface JournalSummary {
+  id: string;
+  startedAt: string;
+  practice: string;
+  lastAt: number;
+}
```

**Change:** `web/src/wasm.ts`
```diff
diff --git a/web/src/wasm.ts b/web/src/wasm.ts
index 5b58841..48ec5e8 100644
--- a/web/src/wasm.ts
+++ b/web/src/wasm.ts
@@ -1,9 +1,11 @@
 import init, {
   analysisVersion as coreAnalysisVersion,
+  assembleJournal as coreAssembleJournal,
   braidSvg,
   exampleSeal as coreExampleSeal,
   hankoSvg,
   inkScrollSvg,
+  LiveSit,
   openSit,
   plotterSvg,
   poincareSvg,
@@ -11,12 +13,31 @@ import init, {
   practicePortrait,
   practiceSeal,
   practiceWeeks,
+  readJournal as coreReadJournal,
   readSit as coreReadSit,
+  Simulator,
   sealSvg,
 } from './wasm/pulse_wasm.js';
 import type { Stretch } from './stretch';
 import type { Theme } from './theme';
-import type { Band, Cloud, Measure, Opened, Picture, ReadSit, Seal, Weeks } from './types';
+import type {
+  Band,
+  Cloud,
+  JournalSummary,
+  Measure,
+  Opened,
+  Picture,
+  ReadSit,
+  RevealFrame,
+  Seal,
+  SimPacket,
+  SitAction,
+  SitInput,
+  SitPhase,
+  SitSetup,
+  Stroke,
+  Weeks,
+} from './types';
 
 export function loadCore(): Promise<unknown> {
   return init();
@@ -80,3 +101,55 @@ export function portraitOf(curves: (number | null)[][]): (Band | null)[] {
 export function inkOf(practice: string, theme: Theme): string {
   return practiceInk(practice, theme);
 }
+
+/** The core's live sit: inputs in with the time, what to do out, and the scene drawn as strokes. */
+export interface SitCore {
+  handle(now: number, wall: string, input: SitInput, bytes?: Uint8Array): SitAction[];
+  phase(): SitPhase;
+  elapsed(now: number): number | null;
+  glow(): number;
+  frame(now: number, reduced: boolean): Stroke[];
+  revealSecs(reduced: boolean): number;
+  reveal(seal: Seal, t: number, reduced: boolean): RevealFrame;
+  /** Frees the core's memory for this sit; the sit can't be used after. */
+  release(): void;
+}
+
+export function liveSit(setup: SitSetup): SitCore {
+  const sit = new LiveSit(JSON.stringify(setup));
+  return {
+    handle: (now, wall, input, bytes = new Uint8Array()) => JSON.parse(sit.handle(now, wall, input, bytes)),
+    phase: () => JSON.parse(sit.phase()),
+    elapsed: (now) => sit.elapsed(now) ?? null,
+    glow: () => sit.glow(),
+    frame: (now, reduced) => JSON.parse(sit.frame(now, reduced)),
+    revealSecs: (reduced) => sit.revealSecs(reduced),
+    reveal: (seal, t, reduced) => JSON.parse(sit.reveal(JSON.stringify(seal), t, reduced)),
+    release: () => sit.free(),
+  };
+}
+
+/** The core's simulated strap: the packets due by a time, and answers to commands. */
+export interface SimCore {
+  advance(until: number): SimPacket[];
+  answer(command: Uint8Array): Uint8Array;
+  release(): void;
+}
+
+export function simulator(seed: number): SimCore {
+  const sim = new Simulator(seed);
+  return {
+    advance: (until) => JSON.parse(sim.advance(until)),
+    answer: (command) => sim.answer(command),
+    release: () => sim.free(),
+  };
+}
+
+/** A journal, finished or not, as the session file it becomes; throws when it can't be read. */
+export function assembleJournal(text: string, endedAt: string, note: string | null): string {
+  return coreAssembleJournal(text, endedAt, note);
+}
+
+export function readJournal(text: string): JournalSummary {
+  return JSON.parse(coreReadJournal(text));
+}
```

Run: `cd web && npx vitest run src/live-core.test.ts && npx tsc --noEmit`
Expected: `3 passed`; `tsc` is silent.

- [ ] **Step 7: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace 2>&1 | grep -E "^test result" | awk '{p+=$4; f+=$6} END {print p, f}' && (cd web && npx vitest run)`
Expected: clippy exits 0; `541 0`; 233 web tests pass.

```bash
git add crates/pulse-core/src/svg.rs crates/pulse-core/tests/svg.rs crates/pulse-wasm web/src/types.ts web/src/wasm.ts web/src/node-fs.d.ts web/src/real-core.ts web/src/live-core.test.ts
git commit -m "Give the page the live sit, the simulated strap and journals

pulse-wasm gains a LiveSit class (inputs in with the time, actions out,
the frame and reveal as strokes), a Simulator class, assembleJournal and
readJournal. Strokes are SVG path data from the same helpers as the
seals' SVG, wobble included, so a canvas draws identical marks; Corona's
band carries its radii, to glow as the CLI draws it. The web tests can
now load the real WASM, and play a simulated sit through the typed
wrappers into a session.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3: Keep a sit's time, and give it a simulated strap

**Files:**
- Create: `web/src/clock.ts`, `web/src/stepped-clock.ts`, `web/src/clock.test.ts`
- Create: `web/src/strap.ts`, `web/src/strap.test.ts`

**Interfaces:**
- Consumes: `SimCore`, `simulator` (Task 2).
- Produces, from `web/src/clock.ts`: `interface Clock { now(): number /* seconds, monotonic */; wall(): string /* RFC 3339, local offset */; every(ms, run): () => void; after(ms, run): () => void }`; `browserClock`; `localTime(date: Date, offset?: number): string`; `later(start: string, secs: number): string`.
- Produces, from `web/src/stepped-clock.ts` (tests): `class SteppedClock implements Clock` starting at `2026-12-17T06:40:00+09:00`, with `advance(secs)` and `stall()` (timers stop firing; time still moves).
- Produces, from `web/src/strap.ts`: `type PacketKind = 'heartRate' | 'pmdControl' | 'pmdData'`; `interface StrapEvents { packet(kind, bytes: Uint8Array): void; disconnected(): void; reconnected(): void }`; `interface Strap { readonly name: string; readonly firmware: string | null; readonly hasPmd: boolean; readonly simulated: boolean; start(events): Promise<void>; send(command: Uint8Array): Promise<void>; close(): void }`; `simulatedStrap(core: SimCore, clock: Clock): Strap`.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/clock.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { later, localTime } from './clock';
import { SteppedClock } from './stepped-clock';

describe('local time', () => {
  it('is written as the CLI writes it, to the second, with its offset', () => {
    // #given
    const moment = new Date(Date.UTC(2026, 11, 16, 21, 40, 5, 900));
    // #when
    const times = [localTime(moment, 540), localTime(moment, -480), localTime(moment, 0), localTime(moment, 330)];
    // #then
    expect(times).toEqual([
      '2026-12-17T06:40:05+09:00',
      '2026-12-16T13:40:05-08:00',
      '2026-12-16T21:40:05+00:00',
      '2026-12-17T03:10:05+05:30',
    ]);
  });

  it('runs on from a start, keeping the start’s offset, across midnight', () => {
    // #given
    const starts = ['2026-12-17T06:40:00+09:00', '2026-12-31T23:50:00-08:00', '2026-12-17T06:40:00Z'];
    // #when
    const ends = starts.map((start) => later(start, 1265.6));
    // #then
    expect(ends).toEqual(['2026-12-17T07:01:05+09:00', '2027-01-01T00:11:05-08:00', '2026-12-17T07:01:05+00:00']);
  });
});

describe('the stepped clock tests use', () => {
  it('runs timers in time order as it is stepped, until it stalls', () => {
    // #given
    const clock = new SteppedClock();
    const ran: string[] = [];
    clock.every(100, () => ran.push(`tick ${clock.now().toFixed(1)}`));
    clock.after(250, () => ran.push(`once ${clock.now().toFixed(2)}`));
    // #when
    clock.advance(0.3);
    clock.stall();
    clock.advance(1);
    // #then
    expect(ran).toEqual(['tick 0.1', 'tick 0.2', 'once 0.25', 'tick 0.3']);
    expect([clock.now(), clock.wall()]).toEqual([1.3, '2026-12-17T06:40:01+09:00']);
  });
});
```

**File:** `web/src/strap.test.ts`
```typescript
import { beforeAll, describe, expect, it } from 'vitest';
import { loadRealCore } from './real-core';
import { SteppedClock } from './stepped-clock';
import { type PacketKind, simulatedStrap, type StrapEvents } from './strap';
import { simulator } from './wasm';

const START_ECG = new Uint8Array([2, 0, 0, 1, 130, 0, 1, 1, 14, 0]);
const START_ACC = new Uint8Array([2, 2, 0, 1, 50, 0, 1, 1, 16, 0, 2, 1, 2, 0]);

function listener(): { heard: [PacketKind, number[]][]; events: StrapEvents } {
  const heard: [PacketKind, number[]][] = [];
  return {
    heard,
    events: {
      packet: (kind, bytes) => void heard.push([kind, [...bytes]]),
      disconnected: () => {},
      reconnected: () => {},
    },
  };
}

beforeAll(loadRealCore);

describe('the simulated strap', () => {
  it('is named as the CLI names it, with PMD, and says it is simulated', () => {
    // #given
    const strap = simulatedStrap(simulator(7), new SteppedClock());
    // #when
    const about = [strap.name, strap.firmware, strap.hasPmd, strap.simulated];
    // #then
    expect(about).toEqual(['Simulated H10', 'simulated', true, true]);
  });

  it('sends a heartbeat packet about every second as its clock moves', async () => {
    // #given
    const clock = new SteppedClock();
    const strap = simulatedStrap(simulator(7), clock);
    const { heard, events } = listener();
    await strap.start(events);
    // #when
    clock.advance(5);
    // #then
    const beats = heard.filter(([kind]) => kind === 'heartRate').length;
    expect(beats >= 4 && beats <= 6).toBe(true);
  });

  it('answers commands, and streams what they started', async () => {
    // #given
    const clock = new SteppedClock();
    const strap = simulatedStrap(simulator(7), clock);
    const { heard, events } = listener();
    await strap.start(events);
    // #when
    await strap.send(START_ECG);
    await strap.send(START_ACC);
    clock.advance(2);
    // #then
    expect(heard.filter(([kind]) => kind === 'pmdControl').map(([, bytes]) => bytes)).toEqual([
      [240, 2, 0, 0, 0],
      [240, 2, 2, 0, 0],
    ]);
    expect(heard.some(([kind]) => kind === 'pmdData')).toBe(true);
  });

  it('falls silent once closed', async () => {
    // #given
    const clock = new SteppedClock();
    const strap = simulatedStrap(simulator(7), clock);
    const { heard, events } = listener();
    await strap.start(events);
    clock.advance(2);
    const before = heard.length;
    // #when
    strap.close();
    clock.advance(5);
    // #then
    expect(heard.length).toBe(before);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/clock.test.ts src/strap.test.ts`
Expected: both suites fail: `Cannot find module './clock'` and `Cannot find module './strap'`.

- [ ] **Step 3: Write the clocks and the simulated strap**

The wall time is written as the CLI writes it, to the second with the local offset. `SteppedClock` keeps whole milliseconds so timers fire in exact order; `stall()` lets tests do what a browser does to a hidden tab. The simulated strap delivers answers on a microtask, as a real strap's indications arrive after the write.

**File:** `web/src/clock.ts`
```typescript
/**
 * Time for a sit: a steady clock in seconds for the engine, the local time
 * written as the CLI writes it for the session file, and timers. Passed in,
 * so tests can step it.
 */
export interface Clock {
  /** Seconds on a steady clock. */
  now(): number;
  /** The local time, RFC 3339 to the second with its offset. */
  wall(): string;
  /** Runs `run` every `ms` until the returned function is called. */
  every(ms: number, run: () => void): () => void;
  /** Runs `run` once after `ms`, unless the returned function is called first. */
  after(ms: number, run: () => void): () => void;
}

export const browserClock: Clock = {
  now: () => performance.now() / 1000,
  wall: () => localTime(new Date()),
  every: (ms, run) => {
    const id = setInterval(run, ms);
    return () => clearInterval(id);
  },
  after: (ms, run) => {
    const id = setTimeout(run, ms);
    return () => clearTimeout(id);
  },
};

/** `date` as `2026-12-17T06:40:05+09:00`, at `offset` minutes east of UTC (this machine's by default). */
export function localTime(date: Date, offset = -date.getTimezoneOffset()): string {
  return written(date.getTime(), offset);
}

/** The time `secs` after `start`, in `start`'s own offset, as the CLI dates a recovered sit's end. */
export function later(start: string, secs: number): string {
  return written(Date.parse(start) + Math.round(secs * 1000), offsetOf(start));
}

function written(instant: number, offset: number): string {
  const shown = new Date(instant + offset * 60_000).toISOString().slice(0, 19);
  const sign = offset < 0 ? '-' : '+';
  const minutes = Math.abs(offset);
  return `${shown}${sign}${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

function offsetOf(time: string): number {
  const found = /([+-])(\d\d):(\d\d)$/.exec(time);
  if (!found) return 0;
  const minutes = Number(found[2]) * 60 + Number(found[3]);
  return found[1] === '-' ? -minutes : minutes;
}

function two(value: number): string {
  return String(value).padStart(2, '0');
}
```

**File:** `web/src/stepped-clock.ts`
```typescript
import { type Clock, later } from './clock';

const START = '2026-12-17T06:40:00+09:00';

interface Timer {
  at: number;
  every: number | null;
  run: () => void;
}

/**
 * A clock for tests, which moves only when stepped and runs the timers that
 * fall due as it goes, in time order. A stalled clock still moves but runs no
 * timers, as a browser may in a hidden tab.
 */
export class SteppedClock implements Clock {
  private ms = 0;
  private timers: Timer[] = [];
  private stalled = false;

  now(): number {
    return this.ms / 1000;
  }

  wall(): string {
    return later(START, this.now());
  }

  every(ms: number, run: () => void): () => void {
    return this.add(ms, ms, run);
  }

  after(ms: number, run: () => void): () => void {
    return this.add(ms, null, run);
  }

  /** Moves on by `secs`, running each timer that falls due on the way. */
  advance(secs: number): void {
    const end = this.ms + Math.round(secs * 1000);
    for (;;) {
      const due = this.stalled ? undefined : this.timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.ms = due.at;
      if (due.every === null) this.timers = this.timers.filter((timer) => timer !== due);
      else due.at += due.every;
      due.run();
    }
    this.ms = end;
  }

  stall(): void {
    this.stalled = true;
  }

  private add(ms: number, every: number | null, run: () => void): () => void {
    const timer = { at: this.ms + ms, every, run };
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((other) => other !== timer);
    };
  }
}
```

**File:** `web/src/strap.ts`
```typescript
import type { Clock } from './clock';
import type { SimCore } from './wasm';

export type PacketKind = 'heartRate' | 'pmdControl' | 'pmdData';

export interface StrapEvents {
  packet(kind: PacketKind, bytes: Uint8Array): void;
  disconnected(): void;
  reconnected(): void;
}

/** A strap as a sit uses it, whether over Bluetooth or simulated. */
export interface Strap {
  readonly name: string;
  readonly firmware: string | null;
  readonly hasPmd: boolean;
  readonly simulated: boolean;
  /** Starts the strap's packets flowing to `events`. */
  start(events: StrapEvents): Promise<void>;
  /** Writes a command to the PMD control point; its answer arrives as a `pmdControl` packet. */
  send(command: Uint8Array): Promise<void>;
  close(): void;
}

const SIMULATED_NAME = 'Simulated H10';
const SIMULATED_FIRMWARE = 'simulated';
const TICK_MS = 100;

/**
 * The core's simulated strap, ticking against `clock` every 100 ms as
 * `pulse sit --simulate` does. Answers to commands arrive a moment after
 * they are sent, as a real strap's do.
 */
export function simulatedStrap(core: SimCore, clock: Clock): Strap {
  const began = clock.now();
  let events: StrapEvents | null = null;
  let stop: (() => void) | null = null;
  let closed = false;
  return {
    name: SIMULATED_NAME,
    firmware: SIMULATED_FIRMWARE,
    hasPmd: true,
    simulated: true,
    async start(listener) {
      events = listener;
      stop = clock.every(TICK_MS, () => {
        for (const packet of core.advance(clock.now() - began)) {
          listener.packet(packet.kind, new Uint8Array(packet.bytes));
        }
      });
    },
    async send(command) {
      const answer = core.answer(command);
      queueMicrotask(() => events?.packet('pmdControl', answer));
    },
    close() {
      if (closed) return;
      closed = true;
      stop?.();
      events = null;
      core.release();
    },
  };
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/clock.test.ts src/strap.test.ts && npx tsc --noEmit`
Expected: `3 passed` and `4 passed`; `tsc` is silent.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run`
Expected: 240 web tests pass.

```bash
git add web/src/clock.ts web/src/stepped-clock.ts web/src/clock.test.ts web/src/strap.ts web/src/strap.test.ts
git commit -m "Keep a sit's time, and give it a simulated strap

A sit needs a steady clock for the engine, the local time written as
the CLI writes it, and timers; the clock is passed in so tests can step
it, and can stall it as a browser stalls a hidden tab's timers. The
simulated strap ticks the core's simulator every 100 ms, as pulse sit
--simulate does, behind the same interface the Bluetooth strap will
have.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4: Connect an H10, or any heart-rate strap, over Web Bluetooth

**Files:**
- Create: `web/src/bluetooth.ts`, `web/src/bluetooth.test.ts`

**Interfaces:**
- Consumes: `Clock` (Task 3); `Strap`, `StrapEvents`, `PacketKind` (Task 3).
- Produces: `PMD_SERVICE`, `PMD_CONTROL`, `PMD_DATA`; `interface BluetoothLike`, `interface DeviceLike` (the few parts of Web Bluetooth a strap needs; TypeScript's DOM types don't include it); `class StrapProblem extends Error` (words to show); `type BluetoothState = 'missing' | 'off' | 'ready'`; `bluetoothOf(nav: Navigator): BluetoothLike | null`; `bluetoothState(bluetooth: BluetoothLike | null): Promise<BluetoothState>`; `connectStrap(bluetooth, clock): Promise<Strap | null>` (null when the picker is cancelled). A strap's `start` throws a `StrapProblem` when it won't start sending.

- [ ] **Step 1: Write the failing tests**

The fake device makes its services afresh on every connection, as a browser does, so a reconnect must look its characteristics up again.

**File:** `web/src/bluetooth.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import {
  type BluetoothLike,
  bluetoothState,
  connectStrap,
  type DeviceLike,
  PMD_CONTROL,
  PMD_DATA,
  PMD_SERVICE,
  StrapProblem,
} from './bluetooth';
import { SteppedClock } from './stepped-clock';
import type { PacketKind, StrapEvents } from './strap';

class FakeCharacteristic extends EventTarget {
  value: DataView | undefined;
  notifying = false;
  refuses = false;
  writes: number[][] = [];
  constructor(private readonly reading: number[] = []) {
    super();
  }
  async startNotifications(): Promise<FakeCharacteristic> {
    if (this.refuses) throw new DOMException('GATT operation failed for unknown reason.', 'NetworkError');
    this.notifying = true;
    return this;
  }
  async writeValueWithResponse(value: BufferSource): Promise<void> {
    this.writes.push([...new Uint8Array(value as ArrayBuffer)]);
  }
  async readValue(): Promise<DataView> {
    return new DataView(new Uint8Array(this.reading).buffer);
  }
  emit(bytes: number[]): void {
    this.value = new DataView(new Uint8Array(bytes).buffer);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}

/** A strap's GATT services, made afresh on every connection as a browser makes them. */
function services(withPmd: boolean, withHeart = true): Map<string, Map<string, FakeCharacteristic>> {
  const made = new Map<string, Map<string, FakeCharacteristic>>();
  if (withHeart) made.set('heart_rate', new Map([['heart_rate_measurement', new FakeCharacteristic()]]));
  if (withPmd) {
    made.set(
      PMD_SERVICE,
      new Map([
        [PMD_CONTROL, new FakeCharacteristic()],
        [PMD_DATA, new FakeCharacteristic()],
      ]),
    );
  }
  made.set(
    'device_information',
    new Map([['firmware_revision_string', new FakeCharacteristic([...new TextEncoder().encode('3.1.1')])]]),
  );
  return made;
}

class FakeDevice extends EventTarget implements DeviceLike {
  connections = 0;
  attempts: number[] = [];
  failures = 0;
  current = services(true);
  disconnects = 0;
  constructor(
    readonly name: string,
    private readonly clock: SteppedClock,
    private readonly withPmd = true,
    private readonly withHeart = true,
  ) {
    super();
  }
  gatt = {
    connected: false,
    connect: async () => {
      this.attempts.push(this.clock.now());
      if (this.failures > 0) {
        this.failures -= 1;
        throw new DOMException('Connection failed for unknown reason.', 'NetworkError');
      }
      this.connections += 1;
      this.current = services(this.withPmd, this.withHeart);
      this.gatt.connected = true;
      return this.server;
    },
    disconnect: () => {
      this.disconnects += 1;
      this.gatt.connected = false;
    },
  };
  server = {
    getPrimaryService: async (uuid: string) => {
      const service = this.current.get(uuid);
      if (!service) throw new DOMException(`No service ${uuid}.`, 'NotFoundError');
      return {
        getCharacteristic: async (id: string) => {
          const characteristic = service.get(id);
          if (!characteristic) throw new DOMException(`No characteristic ${id}.`, 'NotFoundError');
          return characteristic;
        },
      };
    },
  };
  drop(): void {
    this.gatt.connected = false;
    this.dispatchEvent(new Event('gattserverdisconnected'));
  }
  characteristic(service: string, id: string): FakeCharacteristic {
    const found = this.current.get(service)?.get(id);
    if (!found) throw new Error(`no ${id}`);
    return found;
  }
}

function bluetooth(device: FakeDevice | Error): BluetoothLike & { asked: unknown[] } {
  const asked: unknown[] = [];
  return {
    asked,
    getAvailability: async () => true,
    requestDevice: async (options) => {
      asked.push(options);
      if (device instanceof Error) throw device;
      return device;
    },
  };
}

type Heard = [PacketKind | 'disconnected' | 'reconnected', number[]];

function listener(): { heard: Heard[]; events: StrapEvents } {
  const heard: Heard[] = [];
  return {
    heard,
    events: {
      packet: (kind, bytes) => void heard.push([kind, [...bytes]]),
      disconnected: () => void heard.push(['disconnected', []]),
      reconnected: () => void heard.push(['reconnected', []]),
    },
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

async function problem(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof StrapProblem) return err.message;
    throw err;
  }
  throw new Error('expected a StrapProblem');
}

describe('Bluetooth on this device', () => {
  it('is missing, off or ready', async () => {
    // #given
    const answer = (available: boolean | Error): BluetoothLike => ({
      getAvailability: async () => {
        if (available instanceof Error) throw available;
        return available;
      },
      requestDevice: async () => {
        throw new Error('unused');
      },
    });
    // #when
    const states = await Promise.all([
      bluetoothState(null),
      bluetoothState(answer(false)),
      bluetoothState(answer(true)),
      bluetoothState(answer(new Error('not supported'))),
    ]);
    // #then
    expect(states).toEqual(['missing', 'off', 'ready', 'ready']);
  });
});

describe('connecting a strap', () => {
  it('asks the picker for heart-rate straps, and for PMD and device information if they have them', async () => {
    // #given
    const clock = new SteppedClock();
    const browser = bluetooth(new FakeDevice('Polar H10 A1B2C3D4', clock));
    // #when
    await connectStrap(browser, clock);
    // #then
    expect(browser.asked).toEqual([
      { filters: [{ services: ['heart_rate'] }], optionalServices: [PMD_SERVICE, 'device_information'] },
    ]);
  });

  it('answers nothing when the picker is cancelled', async () => {
    // #given
    const clock = new SteppedClock();
    const browser = bluetooth(new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError'));
    // #when
    const strap = await connectStrap(browser, clock);
    // #then
    expect(strap).toBeNull();
  });

  it('knows the strap’s name, its firmware, and whether it has PMD', async () => {
    // #given
    const clock = new SteppedClock();
    const browsers = [
      bluetooth(new FakeDevice('Polar H10 A1B2C3D4', clock)),
      bluetooth(new FakeDevice('Garmin HRM', clock, false)),
    ];
    // #when
    const straps = await Promise.all(browsers.map((browser) => connectStrap(browser, clock)));
    // #then
    expect(straps.map((strap) => [strap?.name, strap?.firmware, strap?.hasPmd, strap?.simulated])).toEqual([
      ['Polar H10 A1B2C3D4', '3.1.1', true, false],
      ['Garmin HRM', '3.1.1', false, false],
    ]);
  });

  it('says plainly when the strap won’t connect', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    device.failures = 1;
    // #when
    const said = await problem(connectStrap(bluetooth(device), clock));
    // #then
    expect(said).toBe(
      'Couldn’t connect to Polar H10 A1B2C3D4 (Connection failed for unknown reason.). Is it on and damp? Close Polar Beat or a watch that may be holding it.',
    );
  });

  it('says plainly when the device doesn’t send heart rate', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Some Lamp', clock, false, false);
    // #when
    const said = await problem(connectStrap(bluetooth(device), clock));
    // #then
    expect(said).toBe('That device doesn’t send heart rate.');
  });
});

describe('a connected strap', () => {
  it('passes its packets on as they come, and writes commands to the PMD control point', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    const { heard, events } = listener();
    await strap?.start(events);
    // #when
    device.characteristic('heart_rate', 'heart_rate_measurement').emit([16, 64, 0, 4]);
    device.characteristic(PMD_SERVICE, PMD_CONTROL).emit([240, 2, 0, 0, 0]);
    device.characteristic(PMD_SERVICE, PMD_DATA).emit([2, 1, 2, 3]);
    await strap?.send(new Uint8Array([2, 0, 0, 1]));
    // #then
    expect(heard).toEqual([
      ['heartRate', [16, 64, 0, 4]],
      ['pmdControl', [240, 2, 0, 0, 0]],
      ['pmdData', [2, 1, 2, 3]],
    ]);
    expect(device.characteristic(PMD_SERVICE, PMD_CONTROL).writes).toEqual([[2, 0, 0, 1]]);
  });

  it('says plainly when it connects but won’t start sending', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    device.characteristic('heart_rate', 'heart_rate_measurement').refuses = true;
    // #when
    const said = await problem(strap?.start(listener().events) ?? Promise.resolve());
    // #then
    expect(said).toBe(
      'Couldn’t connect to Polar H10 A1B2C3D4 (GATT operation failed for unknown reason.). Is it on and damp? Close Polar Beat or a watch that may be holding it.',
    );
  });

  it('reconnects after a drop, trying after 1, 2, 4 and 8 seconds and then every 10', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    const { heard, events } = listener();
    await strap?.start(events);
    device.failures = 5;
    device.attempts = [];
    // #when
    device.drop();
    for (let i = 0; i < 50; i += 1) {
      clock.advance(1);
      await settle();
    }
    device.characteristic('heart_rate', 'heart_rate_measurement').emit([16, 60, 0, 4]);
    // #then
    expect(device.attempts).toEqual([1, 3, 7, 15, 25, 35]);
    expect(heard).toEqual([
      ['disconnected', []],
      ['reconnected', []],
      ['heartRate', [16, 60, 0, 4]],
    ]);
  });

  it('stops trying to reconnect once closed', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    const { events } = listener();
    await strap?.start(events);
    device.failures = 100;
    device.attempts = [];
    device.drop();
    // #when
    strap?.close();
    for (let i = 0; i < 30; i += 1) {
      clock.advance(1);
      await settle();
    }
    // #then
    expect([device.attempts, device.disconnects]).toEqual([[], 1]);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/bluetooth.test.ts`
Expected: the suite fails: `Cannot find module './bluetooth'`.

- [ ] **Step 3: Write the Bluetooth strap**

Commands are copied into a fresh `Uint8Array` before writing, as `writeValueWithResponse` wants a buffer it owns. A strap that connects but whose notifications won't start says so in the connect words, so Begin a sit can offer Try again.

**File:** `web/src/bluetooth.ts`
```typescript
import type { Clock } from './clock';
import type { PacketKind, Strap, StrapEvents } from './strap';

export const PMD_SERVICE = 'fb005c80-02e7-f387-1cad-8acd2d8df0c8';
export const PMD_CONTROL = 'fb005c81-02e7-f387-1cad-8acd2d8df0c8';
export const PMD_DATA = 'fb005c82-02e7-f387-1cad-8acd2d8df0c8';
const HEART_RATE = 'heart_rate';
const MEASUREMENT = 'heart_rate_measurement';
const DEVICE_INFORMATION = 'device_information';
const FIRMWARE = 'firmware_revision_string';
const RETRY_MS = [1000, 2000, 4000, 8000];
const RETRY_EVERY_MS = 10_000;
const UNNAMED = 'the strap';

/** The few parts of Web Bluetooth a strap needs; TypeScript's DOM types don't include it. */
export interface BluetoothLike {
  getAvailability(): Promise<boolean>;
  requestDevice(options: { filters: { services: string[] }[]; optionalServices: string[] }): Promise<DeviceLike>;
}

export interface DeviceLike extends EventTarget {
  readonly name?: string;
  readonly gatt?: { connect(): Promise<ServerLike>; disconnect(): void };
}

interface ServerLike {
  getPrimaryService(uuid: string): Promise<{ getCharacteristic(uuid: string): Promise<CharacteristicLike> }>;
}

interface CharacteristicLike extends EventTarget {
  readonly value?: DataView;
  startNotifications(): Promise<unknown>;
  writeValueWithResponse(value: BufferSource): Promise<void>;
  readValue(): Promise<DataView>;
}

/** Why a strap couldn't be connected, in words to show. */
export class StrapProblem extends Error {}

export type BluetoothState = 'missing' | 'off' | 'ready';

/** This browser's Web Bluetooth, if it has one. */
export function bluetoothOf(nav: Navigator): BluetoothLike | null {
  return (nav as Navigator & { bluetooth?: BluetoothLike }).bluetooth ?? null;
}

/** Whether a strap can be connected here: no Web Bluetooth, Bluetooth off or missing, or ready. */
export async function bluetoothState(bluetooth: BluetoothLike | null): Promise<BluetoothState> {
  if (!bluetooth) return 'missing';
  try {
    return (await bluetooth.getAvailability()) ? 'ready' : 'off';
  } catch {
    return 'ready';
  }
}

/**
 * Opens the browser's picker for a heart-rate strap and connects to the one
 * chosen; nothing when the picker is cancelled. A strap without the PMD
 * service records heartbeats only.
 */
export async function connectStrap(bluetooth: BluetoothLike, clock: Clock): Promise<Strap | null> {
  let device: DeviceLike;
  try {
    device = await bluetooth.requestDevice({
      filters: [{ services: [HEART_RATE] }],
      optionalServices: [PMD_SERVICE, DEVICE_INFORMATION],
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotFoundError') return null;
    throw new StrapProblem(`Couldn’t open the strap picker (${reasonOf(err)}).`);
  }
  const name = device.name ?? UNNAMED;
  const gatt = device.gatt;
  let server: ServerLike;
  try {
    if (!gatt) throw new Error('it offers no connection');
    server = await gatt.connect();
  } catch (err) {
    throw couldntConnect(name, err);
  }
  let links: Links;
  try {
    links = await linksOf(server);
  } catch (err) {
    gatt.disconnect();
    throw err;
  }
  const firmware = await firmwareOf(server);
  let events: StrapEvents | null = null;
  let closed = false;

  const listen = (found: Links) => {
    for (const [kind, characteristic] of found.listened) {
      characteristic.addEventListener('characteristicvaluechanged', () => {
        const view = characteristic.value;
        if (view) events?.packet(kind, new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength)));
      });
    }
  };
  const subscribe = async (found: Links) => {
    listen(found);
    for (const [, characteristic] of found.listened) await characteristic.startNotifications();
  };
  const wait = (ms: number) => new Promise<void>((resolve) => clock.after(ms, resolve));
  const reconnect = async () => {
    for (let attempt = 0; ; attempt += 1) {
      await wait(RETRY_MS[attempt] ?? RETRY_EVERY_MS);
      if (closed || !gatt) return;
      try {
        links = await linksOf(await gatt.connect());
        await subscribe(links);
        events?.reconnected();
        return;
      } catch {
        // Keep trying until the strap comes back or the sit ends.
      }
    }
  };
  const dropped = () => {
    if (closed) return;
    events?.disconnected();
    void reconnect();
  };

  return {
    name,
    firmware,
    hasPmd: links.control !== null,
    simulated: false,
    async start(listener) {
      events = listener;
      device.addEventListener('gattserverdisconnected', dropped);
      try {
        await subscribe(links);
      } catch (err) {
        throw couldntConnect(name, err);
      }
    },
    async send(command) {
      if (!links.control) throw new Error(`${name} has no PMD control point`);
      await links.control.writeValueWithResponse(new Uint8Array(command));
    },
    close() {
      closed = true;
      events = null;
      device.removeEventListener('gattserverdisconnected', dropped);
      gatt?.disconnect();
    },
  };
}

function couldntConnect(name: string, err: unknown): StrapProblem {
  return new StrapProblem(
    `Couldn’t connect to ${name} (${reasonOf(err)}). Is it on and damp? Close Polar Beat or a watch that may be holding it.`,
  );
}

interface Links {
  listened: [PacketKind, CharacteristicLike][];
  control: CharacteristicLike | null;
}

async function linksOf(server: ServerLike): Promise<Links> {
  let measurement: CharacteristicLike;
  try {
    measurement = await (await server.getPrimaryService(HEART_RATE)).getCharacteristic(MEASUREMENT);
  } catch {
    throw new StrapProblem('That device doesn’t send heart rate.');
  }
  const listened: [PacketKind, CharacteristicLike][] = [['heartRate', measurement]];
  try {
    const pmd = await server.getPrimaryService(PMD_SERVICE);
    const control = await pmd.getCharacteristic(PMD_CONTROL);
    listened.push(['pmdControl', control], ['pmdData', await pmd.getCharacteristic(PMD_DATA)]);
    return { listened, control };
  } catch {
    return { listened, control: null };
  }
}

async function firmwareOf(server: ServerLike): Promise<string | null> {
  try {
    const view = await (await (await server.getPrimaryService(DEVICE_INFORMATION)).getCharacteristic(FIRMWARE)).readValue();
    return new TextDecoder().decode(view).replace(/\0+$/, '').trim() || null;
  } catch {
    return null;
  }
}

function reasonOf(err: unknown): string {
  return err instanceof Error || err instanceof DOMException ? err.message : String(err);
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/bluetooth.test.ts && npx tsc --noEmit`
Expected: `10 passed`; `tsc` is silent.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run`
Expected: 250 web tests pass.

```bash
git add web/src/bluetooth.ts web/src/bluetooth.test.ts
git commit -m "Connect an H10, or any heart-rate strap, over Web Bluetooth

The browser's picker finds straps with the heart-rate service; PMD and
the device's firmware are read when the strap has them, and a strap
without PMD records heartbeats only. Packets pass to the sit as they
come; commands go to the PMD control point. After a drop it reconnects
in the background after 1, 2, 4 and 8 seconds and then every 10, until
the strap returns or the sit ends. A cancelled picker answers nothing;
a strap that won't connect or won't start sending, or a device without
heart rate, says so.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5: Journal a sit into IndexedDB, and recover a sit cut short

**Files:**
- Modify: `web/src/idb.ts` (version 2, `JOURNALS`), `web/src/idb.test.ts`
- Create: `web/src/journal.ts`, `web/src/locks.ts`, `web/src/recovery.ts`, `web/src/journal.test.ts`
- Modify: `web/src/browser-store.ts` (`keepSit`)
- Create: `web/src/played-sit.ts`; Modify: `web/src/live-core.test.ts` (plays through it)

**Interfaces:**
- Consumes: `openDatabase`, `requested`, `transact`, `BY_ID` (4a); `BrowserStore` (4a); `liveSit`, `assembleJournal`, `readJournal`, `SitSetup`, `SitAction`, `JournalSummary` (Task 2); `later` (Task 3).
- Produces, from `web/src/idb.ts`: `JOURNALS = 'journals'`, version 2; each upgrade step runs once, when the old version is below it.
- Produces, from `web/src/journal.ts`: `FLUSH_EVERY_SECS = 2`; `class Journals { static open(factory): Promise<Journals>; writer(id): JournalWriter; text(id): Promise<string>; ids(): Promise<string[]>; remove(id): Promise<void> }`; `class JournalWriter { add(line): void; flush(): Promise<void> /* the chain of every flush so far */ }`.
- Produces, from `web/src/locks.ts`: `interface Locks { hold(name): Promise<() => void>; held(): Promise<Set<string>> }`; `sitLock(id) = 'pulse-sit-' + id`; `browserLocks(nav: Navigator): Locks`.
- Produces, from `web/src/recovery.ts`: `type Unfinished = { id; text; summary: JournalSummary } | { id; problem: string }`; `interface RecoveryCore { readJournal; assembleJournal }`; `unfinishedSits(journals, locks, core): Promise<Unfinished[]>`; `recoverSit(found, journals, keep: (session) => Promise<string | null>, core): Promise<void>` (ends at `later(startedAt, lastAt)`).
- Produces: `BrowserStore.keepSit(session: string): Promise<string | null>` (the kept name, or null when already kept).
- Produces, from `web/src/played-sit.ts` (tests): `PLAYED_SETUP`, `playedWall(now)`, `playSimulatedSit(setup?, until?): SitAction[]`, `journalLines(actions): string[]`.

- [ ] **Step 1: Write the failing tests**

**Change:** `web/src/idb.test.ts`
```diff
diff --git a/web/src/idb.test.ts b/web/src/idb.test.ts
index 7af1fc7..6864e1d 100644
--- a/web/src/idb.test.ts
+++ b/web/src/idb.test.ts
@@ -1,6 +1,6 @@
 import { IDBFactory } from 'fake-indexeddb';
 import { describe, expect, it } from 'vitest';
-import { openDatabase, SITS, SUMMARIES, TRASH, UpgradeBlocked } from './idb';
+import { JOURNALS, openDatabase, requested, SITS, SUMMARIES, TRASH, transact, UpgradeBlocked } from './idb';
 
 /** A connection as a tab from before this version holds it: version 1, and deaf to upgrades. */
 function oldTab(factory: IDBFactory): Promise<IDBDatabase> {
@@ -17,7 +17,7 @@ describe('the database', () => {
     await openDatabase(factory);
     // #when
     const outcome = await new Promise<string>((resolve) => {
-      const newer = factory.open('pulse', 2);
+      const newer = factory.open('pulse', 3);
       newer.onsuccess = () => {
         newer.result.close();
         resolve('opened');
@@ -33,9 +33,9 @@ describe('the database', () => {
     const factory = new IDBFactory();
     await openDatabase(factory);
     // #when
-    const upgraded = await openDatabase(factory, 2);
+    const upgraded = await openDatabase(factory, 3);
     // #then
-    expect([upgraded.version, [...upgraded.objectStoreNames].sort()]).toEqual([2, [SITS, SUMMARIES, TRASH]]);
+    expect([upgraded.version, [...upgraded.objectStoreNames].sort()]).toEqual([3, [JOURNALS, SITS, SUMMARIES, TRASH]]);
   });
 
   it('says another tab is in the way when one holds the old version open during an update', async () => {
@@ -43,9 +43,23 @@ describe('the database', () => {
     const factory = new IDBFactory();
     const old = await oldTab(factory);
     // #when
-    const err = await openDatabase(factory, 2).catch((e: unknown) => e);
+    const err = await openDatabase(factory).catch((e: unknown) => e);
     // #then
     expect(err).toBeInstanceOf(UpgradeBlocked);
     old.close();
   });
+
+  it('gains a store for journals when opened after version 1, keeping its sits', async () => {
+    // #given
+    const factory = new IDBFactory();
+    const first = await openDatabase(factory, 1);
+    await transact(first, [SITS], 'readwrite', (tx) =>
+      requested(tx.objectStore(SITS).add({ file: 'a.pulse.json', id: 'a', bytes: new Blob(['{}']) })),
+    );
+    // #when
+    const second = await openDatabase(factory);
+    const kept = await transact(second, [SITS], 'readonly', (tx) => requested(tx.objectStore(SITS).count()));
+    // #then
+    expect([second.version, [...second.objectStoreNames].includes(JOURNALS), kept]).toEqual([2, true, 1]);
+  });
 });
```

**File:** `web/src/played-sit.ts`
```typescript
import type { SitAction, SitSetup } from './types';
import { liveSit, simulator } from './wasm';

export const PLAYED_SETUP: SitSetup = {
  id: 'played-sit',
  practice: 'zazen',
  minutes: 1,
  scene: 'corona',
  hasPmd: true,
  recordedBy: 'pulse 0.1.0 (web)',
  deviceName: 'Polar H10 A1B2C3D4',
  firmware: '3.1.1',
};

/** The local time `now` seconds after 06:40, as the page passes it. */
export function playedWall(now: number): string {
  const secs = Math.floor(now);
  return `2026-12-17T06:${String(40 + Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}+09:00`;
}

/**
 * A simulated sit played through the real core, beginning at arrival, until
 * it ends or `until` seconds pass, for tests: everything it asked for.
 */
export function playSimulatedSit(setup: SitSetup = PLAYED_SETUP, until = 200): SitAction[] {
  const sit = liveSit(setup);
  const strap = simulator(7);
  const actions: SitAction[] = [];
  for (let now = 0; now < until && sit.phase().phase !== 'done'; now += 0.05) {
    const inputs: [Parameters<typeof sit.handle>[2], Uint8Array][] = strap
      .advance(now)
      .map((packet) => [packet.kind, new Uint8Array(packet.bytes)]);
    if (sit.phase().phase === 'arrival') inputs.push(['enter', new Uint8Array()]);
    inputs.push(['tick', new Uint8Array()]);
    for (let next = inputs.shift(); next; next = inputs.shift()) {
      for (const action of sit.handle(now, playedWall(now), next[0], next[1])) {
        if (action.kind === 'send') inputs.push(['pmdControl', strap.answer(new Uint8Array(action.bytes))]);
        actions.push(action);
      }
    }
  }
  sit.release();
  strap.release();
  return actions;
}

/** The journal lines a played sit asked to keep. */
export function journalLines(actions: SitAction[]): string[] {
  return actions.flatMap((action) => (action.kind === 'journal' ? [action.line] : []));
}
```

**Change:** `web/src/live-core.test.ts`
```diff
diff --git a/web/src/live-core.test.ts b/web/src/live-core.test.ts
index cc5c2f2..120dc47 100644
--- a/web/src/live-core.test.ts
+++ b/web/src/live-core.test.ts
@@ -1,56 +1,19 @@
 import { beforeAll, describe, expect, it } from 'vitest';
+import { journalLines, PLAYED_SETUP, playSimulatedSit } from './played-sit';
 import { loadRealCore } from './real-core';
-import type { SitAction, SitSetup } from './types';
-import { assembleJournal, liveSit, readJournal, simulator } from './wasm';
-
-const SETUP: SitSetup = {
-  id: 'typed-sit',
-  practice: 'zazen',
-  minutes: 1,
-  scene: 'corona',
-  hasPmd: true,
-  recordedBy: 'pulse 0.1.0 (web)',
-  deviceName: 'Polar H10 A1B2C3D4',
-  firmware: '3.1.1',
-};
-
-function wall(now: number): string {
-  const secs = Math.floor(now);
-  return `2026-12-17T06:${String(40 + Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}+09:00`;
-}
-
-/** A one-minute simulated sit through the typed core: everything it asked for. */
-function playedSit(): SitAction[] {
-  const sit = liveSit(SETUP);
-  const strap = simulator(7);
-  const actions: SitAction[] = [];
-  for (let now = 0; now < 200 && sit.phase().phase !== 'done'; now += 0.05) {
-    const inputs: [Parameters<typeof sit.handle>[2], Uint8Array][] = strap
-      .advance(now)
-      .map((packet) => [packet.kind, new Uint8Array(packet.bytes)]);
-    if (sit.phase().phase === 'arrival') inputs.push(['enter', new Uint8Array()]);
-    inputs.push(['tick', new Uint8Array()]);
-    for (let next = inputs.shift(); next; next = inputs.shift()) {
-      for (const action of sit.handle(now, wall(now), next[0], next[1])) {
-        if (action.kind === 'send') inputs.push(['pmdControl', strap.answer(new Uint8Array(action.bytes))]);
-        actions.push(action);
-      }
-    }
-  }
-  sit.release();
-  return actions;
-}
+import { assembleJournal, liveSit, readJournal } from './wasm';
 
 beforeAll(loadRealCore);
 
 describe('the typed core', () => {
   it('plays a simulated sit whose journal assembles into the sit it was', () => {
     // #given
-    const actions = playedSit();
-    const journal = actions.flatMap((action) => (action.kind === 'journal' ? [action.line] : [])).join('\n');
+    const actions = playSimulatedSit();
     const ended = actions.find((action) => action.kind === 'ended');
     // #when
-    const session = JSON.parse(assembleJournal(journal, ended?.kind === 'ended' ? ended.endedAt : '', 'rain'));
+    const session = JSON.parse(
+      assembleJournal(journalLines(actions).join('\n'), ended?.kind === 'ended' ? ended.endedAt : '', 'rain'),
+    );
     // #then
     expect([session.practice, session.note, session.recordedBy, session.device.id]).toEqual([
       'zazen',
@@ -58,22 +21,17 @@ describe('the typed core', () => {
       'pulse 0.1.0 (web)',
       'A1B2C3D4',
     ]);
-    expect(actions.filter((action) => action.kind === 'bell').map((action) => action.kind === 'bell' && action.strike)).toEqual([
-      'opening',
-      'closing',
-    ]);
+    expect(actions.flatMap((action) => (action.kind === 'bell' ? [action.strike] : []))).toEqual(['opening', 'closing']);
   });
 
   it('says whose sit a journal holds and how far it got', () => {
     // #given
-    const journal = playedSit()
-      .flatMap((action) => (action.kind === 'journal' ? [action.line] : []))
-      .join('\n');
+    const journal = journalLines(playSimulatedSit()).join('\n');
     // #when
     const read = readJournal(journal);
     // #then
     expect([read.id, read.practice, read.startedAt.slice(0, 13), read.lastAt > 50]).toEqual([
-      'typed-sit',
+      'played-sit',
       'zazen',
       '2026-12-17T06',
       true,
@@ -82,7 +40,7 @@ describe('the typed core', () => {
 
   it('draws a waiting corona as one faint circle of strokes', () => {
     // #given
-    const sit = liveSit(SETUP);
+    const sit = liveSit(PLAYED_SETUP);
     // #when
     const strokes = sit.frame(0, false);
     // #then
```

**File:** `web/src/journal.test.ts`
```typescript
import { IDBFactory } from 'fake-indexeddb';
import { beforeAll, describe, expect, it } from 'vitest';
import { BrowserStore } from './browser-store';
import { Journals } from './journal';
import { type Locks, sitLock } from './locks';
import { journalLines, playSimulatedSit } from './played-sit';
import { loadRealCore } from './real-core';
import { recoverSit, unfinishedSits } from './recovery';
import { analysisVersion, assembleJournal, readJournal, readSit } from './wasm';

const CORE = { readSit, analysisVersion };
const RECOVERY = { readJournal, assembleJournal };

/** Locks as one browser keeps them, with names already held by other tabs. */
function locks(...heldElsewhere: string[]): Locks {
  const held = new Set(heldElsewhere);
  return {
    hold: async (name) => {
      held.add(name);
      return () => held.delete(name);
    },
    held: async () => new Set(held),
  };
}

async function opened(): Promise<{ journals: Journals; store: BrowserStore }> {
  const factory = new IDBFactory();
  return { journals: await Journals.open(factory), store: await BrowserStore.open(factory, CORE) };
}

/** A simulated sit's journal, kept as a sit in progress keeps it, in chunks. */
async function journaled(journals: Journals, lines: string[], id = 'played-sit'): Promise<void> {
  const writer = journals.writer(id);
  for (const [i, line] of lines.entries()) {
    writer.add(line);
    if (i % 200 === 199) await writer.flush();
  }
  await writer.flush();
}

beforeAll(loadRealCore);

describe('a sit’s journal', () => {
  it('keeps the lines added since the last flush as one chunk, and gives them all back in order', async () => {
    // #given
    const { journals } = await opened();
    const writer = journals.writer('sit-a');
    // #when
    writer.add('{"header":1}');
    writer.add('{"entry":1}');
    await writer.flush();
    await writer.flush();
    writer.add('{"entry":2}');
    await writer.flush();
    // #then
    expect(await journals.text('sit-a')).toBe('{"header":1}\n{"entry":1}\n{"entry":2}');
  });

  it('lists each journal once, and removes only the one asked for', async () => {
    // #given
    const { journals } = await opened();
    for (const id of ['sit-a', 'sit-b']) {
      const writer = journals.writer(id);
      writer.add(`{"id":"${id}"}`);
      await writer.flush();
      writer.add('{"more":true}');
      await writer.flush();
    }
    // #when
    await journals.remove('sit-a');
    // #then
    expect([await journals.ids(), await journals.text('sit-a')]).toEqual([['sit-b'], '']);
  });
});

describe('unfinished sits', () => {
  it('are found in journals whose sit isn’t in progress in another tab', async () => {
    // #given
    const { journals } = await opened();
    const lines = journalLines(playSimulatedSit());
    await journaled(journals, lines, 'played-sit');
    await journaled(journals, lines.map((line) => line.replace('played-sit', 'other-sit')), 'other-sit');
    // #when
    const found = await unfinishedSits(journals, locks(sitLock('other-sit')), RECOVERY);
    // #then
    expect(found.map((sit) => ('summary' in sit ? [sit.id, sit.summary.practice, sit.summary.lastAt > 50] : sit))).toEqual([
      ['played-sit', 'zazen', true],
    ]);
  });

  it('include a journal that can’t be read, saying why', async () => {
    // #given
    const { journals } = await opened();
    const writer = journals.writer('broken');
    writer.add('not a journal');
    await writer.flush();
    // #when
    const found = await unfinishedSits(journals, locks(), RECOVERY);
    // #then
    expect(found).toEqual([{ id: 'broken', problem: expect.stringContaining('journal') }]);
  });

  it('are recovered onto the shelf, ending at their last entry, and their journal goes', async () => {
    // #given
    const { journals, store } = await opened();
    await journaled(journals, journalLines(playSimulatedSit()));
    const [found] = await unfinishedSits(journals, locks(), RECOVERY);
    if (!found || !('summary' in found)) throw new Error('expected an unfinished sit');
    // #when
    const name = await recoverSit(found, journals, (session) => store.keepSit(session), RECOVERY);
    // #then
    const kept = JSON.parse(await store.get(name ?? ''));
    expect([name, kept.endedAt, await journals.ids()]).toEqual([
      '2026-12-17_0640_zazen.pulse.json',
      expect.stringMatching(/^2026-12-17T06:4[01]:\d\d\+09:00$/),
      [],
    ]);
  });

  it('whose sit is already kept lose their journal, and add nothing', async () => {
    // #given
    const { journals, store } = await opened();
    const actions = playSimulatedSit();
    const ended = actions.find((action) => action.kind === 'ended');
    await store.keepSit(assembleJournal(journalLines(actions).join('\n'), ended?.kind === 'ended' ? ended.endedAt : '', null));
    await journaled(journals, journalLines(actions));
    const [found] = await unfinishedSits(journals, locks(), RECOVERY);
    if (!found || !('summary' in found)) throw new Error('expected an unfinished sit');
    // #when
    const name = await recoverSit(found, journals, (session) => store.keepSit(session), RECOVERY);
    // #then
    expect([name, (await store.list()).sits.length, await journals.ids()]).toEqual([null, 1, []]);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/idb.test.ts src/live-core.test.ts src/journal.test.ts`
Expected: `journal.test.ts` fails with `Cannot find module './journal'`; three tests in `idb.test.ts` fail, each expecting a `journals` store; `live-core.test.ts` passes (it now plays through `played-sit.ts`).

- [ ] **Step 3: Write the database's second version, the journals, the locks and recovery**

Each flush writes its lines as a new record, so nothing written is ever rewritten, and a crash loses at most the last two seconds. `ids()` reads the records themselves, since `getAllKeys` on an index gives primary keys. A journal whose sit is already on the shelf (it was kept, then the tab closed before the journal went) is just removed.

**Change:** `web/src/idb.ts`
```diff
diff --git a/web/src/idb.ts b/web/src/idb.ts
index cc4fce6..fe66839 100644
--- a/web/src/idb.ts
+++ b/web/src/idb.ts
@@ -1,10 +1,11 @@
 /** The database the browser keeps sits in, and small promise wrappers over IndexedDB. */
 
 const DATABASE = 'pulse';
-const VERSION = 1;
+const VERSION = 2;
 export const SITS = 'sits';
 export const SUMMARIES = 'summaries';
 export const TRASH = 'trash';
+export const JOURNALS = 'journals';
 export const BY_ID = 'id';
 
 /** Another tab holds an older version of the database open, so this one can't update it. */
@@ -20,11 +21,13 @@ export function openDatabase(factory: IDBFactory, version = VERSION): Promise<ID
     const request = factory.open(DATABASE, version);
     request.onupgradeneeded = (event) => {
       const db = request.result;
-      if (event.oldVersion < 1) {
+      const step = (to: number) => event.oldVersion < to && version >= to;
+      if (step(1)) {
         db.createObjectStore(SITS, { keyPath: 'file' }).createIndex(BY_ID, 'id', { unique: true });
         db.createObjectStore(SUMMARIES, { keyPath: 'file' });
         db.createObjectStore(TRASH, { keyPath: 'file' });
       }
+      if (step(2)) db.createObjectStore(JOURNALS, { autoIncrement: true }).createIndex(BY_ID, 'id');
     };
     request.onblocked = () => reject(new UpgradeBlocked('another tab holds an older version of the database open'));
     request.onsuccess = () => {
```

**File:** `web/src/journal.ts`
```typescript
import { BY_ID, JOURNALS, openDatabase, requested, transact } from './idb';

/** How often a sit's new journal lines are kept, as the CLI flushes its journal. */
export const FLUSH_EVERY_SECS = 2;

interface Chunk {
  id: string;
  text: string;
}

/**
 * The journals of sits in progress or cut short, each kept as chunks of its
 * lines in the order they were written, so nothing written is rewritten.
 */
export class Journals {
  constructor(private readonly db: IDBDatabase) {}

  static async open(factory: IDBFactory): Promise<Journals> {
    return new Journals(await openDatabase(factory));
  }

  writer(id: string): JournalWriter {
    return new JournalWriter(this.db, id);
  }

  /** Sit `id`'s whole journal, its lines in order; empty when there is none. */
  async text(id: string): Promise<string> {
    const chunks = await transact(this.db, [JOURNALS], 'readonly', (tx) =>
      requested<Chunk[]>(tx.objectStore(JOURNALS).index(BY_ID).getAll(id)),
    );
    return chunks.map((chunk) => chunk.text).join('\n');
  }

  /** The id of every sit with a journal. */
  async ids(): Promise<string[]> {
    return transact(this.db, [JOURNALS], 'readonly', (tx) => {
      const ids: string[] = [];
      return new Promise<string[]>((resolve, reject) => {
        const request = tx.objectStore(JOURNALS).index(BY_ID).openKeyCursor(null, 'nextunique');
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return resolve(ids);
          ids.push(String(cursor.key));
          cursor.continue();
        };
        request.onerror = () => reject(request.error);
      });
    });
  }

  async remove(id: string): Promise<void> {
    await transact(this.db, [JOURNALS], 'readwrite', async (tx) => {
      const store = tx.objectStore(JOURNALS);
      for (const key of await requested(store.index(BY_ID).getAllKeys(id))) await requested(store.delete(key));
    });
  }
}

/** One sit's journal as it is written: lines gathered, then kept a chunk at a time. */
export class JournalWriter {
  private pending: string[] = [];
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly db: IDBDatabase,
    readonly id: string,
  ) {}

  add(line: string): void {
    this.pending.push(line);
  }

  /** Keeps the lines added since the last flush as one chunk; resolves once every chunk so far is kept. */
  flush(): Promise<void> {
    if (this.pending.length > 0) {
      const chunk: Chunk = { id: this.id, text: this.pending.join('\n') };
      this.pending = [];
      this.writing = this.writing.then(() =>
        transact(this.db, [JOURNALS], 'readwrite', async (tx) => {
          await requested(tx.objectStore(JOURNALS).add(chunk));
        }),
      );
    }
    return this.writing;
  }
}
```

**File:** `web/src/locks.ts`
```typescript
/** Named locks shared by this browser's tabs, so a sit in progress in one is never offered back in another. */
export interface Locks {
  /** Holds `name` until the returned function is called. */
  hold(name: string): Promise<() => void>;
  /** The names held now, by any tab. */
  held(): Promise<Set<string>>;
}

/** The name of the lock a tab holds while sit `id` is in progress. */
export function sitLock(id: string): string {
  return `pulse-sit-${id}`;
}

/** This browser's Web Locks; where there are none, nothing is held and nothing is guarded. */
export function browserLocks(nav: Navigator): Locks {
  const locks = (nav as Navigator & { locks?: LockManager }).locks;
  if (!locks) return { hold: async () => () => {}, held: async () => new Set() };
  return {
    hold: (name) =>
      new Promise((resolve) => {
        void locks.request(
          name,
          () =>
            new Promise<void>((release) => {
              resolve(() => release());
            }),
        );
      }),
    held: async () => new Set(((await locks.query()).held ?? []).flatMap((lock) => (lock.name ? [lock.name] : []))),
  };
}
```

**File:** `web/src/recovery.ts`
```typescript
import { later } from './clock';
import type { Journals } from './journal';
import { type Locks, sitLock } from './locks';
import type { JournalSummary } from './types';

/** A sit cut short, as its journal tells it, or why the journal can't be read. */
export type Unfinished = { id: string; text: string; summary: JournalSummary } | { id: string; problem: string };

export interface RecoveryCore {
  readJournal(text: string): JournalSummary;
  assembleJournal(text: string, endedAt: string, note: string | null): string;
}

/** Every journal whose sit isn't in progress in some tab. */
export async function unfinishedSits(journals: Journals, locks: Locks, core: RecoveryCore): Promise<Unfinished[]> {
  const held = await locks.held();
  const found: Unfinished[] = [];
  for (const id of await journals.ids()) {
    if (held.has(sitLock(id))) continue;
    const text = await journals.text(id);
    try {
      found.push({ id, text, summary: core.readJournal(text) });
    } catch (err) {
      found.push({ id, problem: err instanceof Error ? err.message : String(err) });
    }
  }
  return found;
}

/**
 * Keeps an unfinished sit, ending at its last entry as the CLI's recovery
 * does, then lets its journal go; answers the name it was kept under, or
 * nothing when it was already kept.
 */
export async function recoverSit(
  found: { id: string; text: string; summary: JournalSummary },
  journals: Journals,
  keep: (session: string) => Promise<string | null>,
  core: RecoveryCore,
): Promise<string | null> {
  const endedAt = later(found.summary.startedAt, found.summary.lastAt);
  const name = await keep(core.assembleJournal(found.text, endedAt, null));
  await journals.remove(found.id);
  return name;
}
```

**Change:** `web/src/browser-store.ts`
```diff
diff --git a/web/src/browser-store.ts b/web/src/browser-store.ts
index f5d3158..8b5bec6 100644
--- a/web/src/browser-store.ts
+++ b/web/src/browser-store.ts
@@ -47,6 +47,12 @@ export class BrowserStore implements SessionStore {
   importFile(file: File): Promise<ImportReport> {
     return importInto(this.shelf, this.core, file);
   }
+
+  /** Keeps a session recorded in this browser; answers its name, or nothing when it is already kept. */
+  async keepSit(session: string): Promise<string | null> {
+    const bytes = new TextEncoder().encode(session);
+    return this.shelf.keep(this.core.readSit(bytes), new Blob([bytes]));
+  }
 }
 
 /** `pulse-sits-YYYY-MM-DD.zip` for `day`'s local date. */
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/idb.test.ts src/live-core.test.ts src/journal.test.ts && npx tsc --noEmit`
Expected: `4 passed`, `3 passed`, `6 passed`; `tsc` is silent.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run`
Expected: 257 web tests pass.

```bash
git add web/src/idb.ts web/src/idb.test.ts web/src/journal.ts web/src/locks.ts web/src/recovery.ts web/src/journal.test.ts web/src/browser-store.ts web/src/played-sit.ts web/src/live-core.test.ts
git commit -m "Journal a sit into IndexedDB, and recover a sit cut short

The database's version 2 adds a journals store, its first upgrade. A
sit's lines are kept in chunks as they are flushed, so nothing written
is rewritten; a journal whose sit holds no lock in any tab is an
unfinished sit, recovered onto the shelf ending at its last entry, as
the CLI recovers, before its journal goes. A journal whose sit was
already kept just goes.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 6: Drive a sit in the page as the CLI drives its loop

**Files:**
- Create: `web/src/sitting.ts`, `web/src/sitting.test.ts`

**Interfaces:**
- Consumes: `SitCore`, `assembleJournal` (Task 2); `Clock`, `Strap` (Task 3); `JournalWriter`, `FLUSH_EVERY_SECS` (Task 5).
- Produces: `interface SitDeps { core: SitCore; strap: Strap; clock: Clock; journal: JournalWriter | null; bell(strike: 'opening' | 'closing'): void; log(message): void }`; `type SitEnd = { kind: 'ended'; early: boolean; endedAt: string } | { kind: 'stopped' }`; `class Sit` with `ended: Promise<SitEnd>`, `start(): Promise<void>`, `phase()`, `elapsed()`, `glow()`, `frame(reduced): Stroke[]`, `enter()`, `quit()`, `session(note): string`, `revealSecs(reduced)`, `reveal(seal, t, reduced)`, `release()`.

- [ ] **Step 1: Write the failing tests**

`HandStrap` sends packets only when the test says, as Bluetooth sends them whatever the page's timers do; with the clock stalled, only packets move the sit.

**File:** `web/src/sitting.test.ts`
```typescript
import { IDBFactory } from 'fake-indexeddb';
import { beforeAll, describe, expect, it } from 'vitest';
import { Journals } from './journal';
import { PLAYED_SETUP } from './played-sit';
import { loadRealCore } from './real-core';
import { Sit, type SitEnd } from './sitting';
import { SteppedClock } from './stepped-clock';
import { type PacketKind, type Strap, type StrapEvents, simulatedStrap } from './strap';
import { type SimCore, liveSit, simulator } from './wasm';

/** A strap whose packets the test sends, as Bluetooth sends them whatever the page's timers do. */
class HandStrap implements Strap {
  readonly name = 'Polar H10 A1B2C3D4';
  readonly firmware = '3.1.1';
  readonly hasPmd = true;
  readonly simulated = false;
  closed = false;
  private events: StrapEvents | null = null;
  constructor(private readonly sim: SimCore) {}
  async start(events: StrapEvents): Promise<void> {
    this.events = events;
  }
  async send(command: Uint8Array): Promise<void> {
    const answer = this.sim.answer(command);
    queueMicrotask(() => this.events?.packet('pmdControl', answer));
  }
  close(): void {
    this.closed = true;
  }
  sendDue(until: number): void {
    for (const packet of this.sim.advance(until)) this.events?.packet(packet.kind as PacketKind, new Uint8Array(packet.bytes));
  }
  drop(): void {
    this.events?.disconnected();
  }
  back(): void {
    this.events?.reconnected();
  }
}

interface Running {
  sit: Sit;
  clock: SteppedClock;
  bells: string[];
  journals: Journals;
  end: SitEnd | null;
}

async function running(strapFor: (clock: SteppedClock) => Strap, minutes: number | null = 1): Promise<Running> {
  const clock = new SteppedClock();
  const journals = await Journals.open(new IDBFactory());
  const bells: string[] = [];
  const setup = { ...PLAYED_SETUP, minutes };
  const sit = new Sit({
    core: liveSit(setup),
    strap: strapFor(clock),
    clock,
    journal: journals.writer(setup.id),
    bell: (strike) => void bells.push(strike),
    log: () => {},
  });
  const run: Running = { sit, clock, bells, journals, end: null };
  void sit.ended.then((end) => {
    run.end = end;
  });
  await sit.start();
  return run;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

/** Steps the clock by `step` until `until` holds or `secs` pass, letting answers arrive between steps. */
async function stepUntil(run: Running, until: () => boolean, secs: number, step = 0.05): Promise<void> {
  for (let gone = 0; gone < secs && !until(); gone += step) {
    run.clock.advance(step);
    await settle();
  }
}

async function arrived(run: Running): Promise<void> {
  await stepUntil(run, () => run.sit.phase().phase === 'arrival', 15);
  expect(run.sit.phase().phase).toBe('arrival');
}

beforeAll(loadRealCore);

describe('a sit', () => {
  it('runs from listening to its closing bell, and its session is the sit the strap sent', async () => {
    // #given
    const run = await running((clock) => simulatedStrap(simulator(7), clock));
    await arrived(run);
    // #when
    run.sit.enter();
    await stepUntil(run, () => run.end !== null, 70);
    // #then
    expect(run.end).toEqual({ kind: 'ended', early: false, endedAt: expect.stringMatching(/^2026-12-17T06:41:/) });
    const session = JSON.parse(run.sit.session('rain'));
    expect([session.practice, session.note, session.recordedBy, session.streams.heartRate.length > 50]).toEqual([
      'zazen',
      'rain',
      'pulse 0.1.0 (web)',
      true,
    ]);
    expect(run.bells).toEqual(['opening', 'closing']);
  });

  it('keeps its journal as it goes, so a sit cut short can come back', async () => {
    // #given
    const run = await running((clock) => simulatedStrap(simulator(7), clock), null);
    await arrived(run);
    run.sit.enter();
    // #when
    await stepUntil(run, () => false, 5);
    await new Promise((resolve) => setTimeout(resolve, 50));
    // #then
    const kept = (await run.journals.text(PLAYED_SETUP.id)).split('\n');
    expect([JSON.parse(kept[0] ?? '{}').practice, kept.length > 5]).toEqual(['zazen', true]);
  });

  it('ends early when asked, and its session says so', async () => {
    // #given
    const run = await running((clock) => simulatedStrap(simulator(7), clock), null);
    await arrived(run);
    run.sit.enter();
    await stepUntil(run, () => false, 10);
    // #when
    run.sit.quit();
    await settle();
    // #then
    expect(run.end).toEqual({ kind: 'ended', early: true, endedAt: expect.any(String) });
    const kinds = JSON.parse(run.sit.session(null)).events.map((event: { type: string }) => event.type);
    expect(kinds).toContain('ended-early');
  });

  it('stops without a session when quit before it begins', async () => {
    // #given
    const run = await running((clock) => simulatedStrap(simulator(7), clock));
    await stepUntil(run, () => false, 2);
    // #when
    run.sit.quit();
    await settle();
    // #then
    expect(run.end).toEqual({ kind: 'stopped' });
  });

  it('keeps time on the strap’s packets when the browser stalls its timers, so the closing bell isn’t late', async () => {
    // #given
    const sim = simulator(7);
    const strap = new HandStrap(sim);
    const run = await running(() => strap);
    for (let i = 0; i < 300 && run.sit.phase().phase !== 'arrival'; i += 1) {
      run.clock.advance(0.05);
      strap.sendDue(run.clock.now());
      await settle();
    }
    run.sit.enter();
    const began = run.clock.now();
    run.clock.stall();
    // #when
    for (let i = 0; i < 700 && run.end === null; i += 1) {
      run.clock.advance(0.1);
      strap.sendDue(run.clock.now());
      await settle();
    }
    // #then
    expect(run.end?.kind).toBe('ended');
    expect(Math.abs(run.clock.now() - began - 60)).toBeLessThan(1.5);
    expect(strap.closed).toBe(true);
  });

  it('records a drop and a return, and carries on', async () => {
    // #given
    const sim = simulator(7);
    const strap = new HandStrap(sim);
    const run = await running(() => strap, null);
    for (let i = 0; i < 300 && run.sit.phase().phase !== 'arrival'; i += 1) {
      run.clock.advance(0.05);
      strap.sendDue(run.clock.now());
      await settle();
    }
    run.sit.enter();
    // #when
    run.clock.advance(5);
    strap.drop();
    run.clock.advance(5);
    strap.back();
    await settle();
    run.sit.quit();
    await settle();
    // #then
    const kinds = JSON.parse(run.sit.session(null)).events.map((event: { type: string }) => event.type);
    expect(kinds).toEqual(expect.arrayContaining(['disconnected', 'reconnected']));
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/sitting.test.ts`
Expected: the suite fails: `Cannot find module './sitting'`.

- [ ] **Step 3: Write the sit's loop**

**File:** `web/src/sitting.ts`
```typescript
import type { Clock } from './clock';
import { FLUSH_EVERY_SECS, type JournalWriter } from './journal';
import type { Strap } from './strap';
import type { RevealFrame, Seal, SitAction, SitInput, SitPhase, Stroke } from './types';
import { assembleJournal, type SitCore } from './wasm';

/** The CLI's sit loop ticks every 50 ms; so does this one. */
const TICK_MS = 50;

export interface SitDeps {
  core: SitCore;
  strap: Strap;
  clock: Clock;
  /** Where the sit's journal is kept as it goes; none for a simulated sit. */
  journal: JournalWriter | null;
  bell: (strike: 'opening' | 'closing') => void;
  log: (message: string) => void;
}

/** How a sit finished: ended (on time or early) with a session to keep, or stopped before it began. */
export type SitEnd = { kind: 'ended'; early: boolean; endedAt: string } | { kind: 'stopped' };

/**
 * One sit, driven as the CLI drives its loop: the strap's packets, a tick
 * every 50 ms and the sitter's keys go into the core, and what the core asks
 * for is done. Every packet is followed by a tick, so a sit keeps time on the
 * strap's packets when the browser slows the page's timers.
 */
export class Sit {
  readonly ended: Promise<SitEnd>;
  private finish: (end: SitEnd) => void = () => {};
  private readonly lines: string[] = [];
  private stopTicking: () => void = () => {};
  private lastFlush = 0;
  private endedAt: string | null = null;
  private over = false;

  constructor(private readonly deps: SitDeps) {
    this.ended = new Promise((resolve) => {
      this.finish = resolve;
    });
  }

  async start(): Promise<void> {
    const { strap, clock } = this.deps;
    this.lastFlush = clock.now();
    await strap.start({
      packet: (kind, bytes) => {
        this.feed(kind, bytes);
        this.feed('tick');
      },
      disconnected: () => this.feed('disconnected'),
      reconnected: () => this.feed('reconnected'),
    });
    this.stopTicking = clock.every(TICK_MS, () => this.feed('tick'));
  }

  phase(): SitPhase {
    return this.deps.core.phase();
  }

  elapsed(): number | null {
    return this.deps.core.elapsed(this.deps.clock.now());
  }

  glow(): number {
    return this.deps.core.glow();
  }

  frame(reduced: boolean): Stroke[] {
    return this.deps.core.frame(this.deps.clock.now(), reduced);
  }

  /** Begins the sit at arrival, or carries on when the strap didn't start every stream. */
  enter(): void {
    this.feed('enter');
  }

  /** Ends the sit early, or stops it before it began. */
  quit(): void {
    this.feed('quit');
  }

  /** The finished sit as a session file, with `note`. */
  session(note: string | null): string {
    if (this.endedAt === null) throw new Error('the sit hasn’t ended');
    return assembleJournal(this.lines.join('\n'), this.endedAt, note);
  }

  revealSecs(reduced: boolean): number {
    return this.deps.core.revealSecs(reduced);
  }

  reveal(seal: Seal, t: number, reduced: boolean): RevealFrame {
    return this.deps.core.reveal(seal, t, reduced);
  }

  /** Frees the core once the page is done with the sit. */
  release(): void {
    this.deps.core.release();
  }

  private feed(input: SitInput, bytes?: Uint8Array): void {
    if (this.over) return;
    const { core, clock } = this.deps;
    for (const action of core.handle(clock.now(), clock.wall(), input, bytes)) this.act(action);
    if (this.over) return;
    if (core.phase().phase === 'done') {
      this.close({ kind: 'stopped' });
      return;
    }
    if (clock.now() - this.lastFlush >= FLUSH_EVERY_SECS) this.flush();
  }

  private act(action: SitAction): void {
    const { strap, journal, bell, log } = this.deps;
    switch (action.kind) {
      case 'send':
        strap.send(new Uint8Array(action.bytes)).catch((err: unknown) => log(`couldn’t send a command to the strap: ${err}`));
        break;
      case 'journal':
        this.lines.push(action.line);
        journal?.add(action.line);
        break;
      case 'bell':
        bell(action.strike);
        break;
      case 'ended':
        this.endedAt = action.endedAt;
        this.close({ kind: 'ended', early: action.early, endedAt: action.endedAt });
        break;
      case 'log':
        log(action.message);
        break;
    }
  }

  private flush(): void {
    this.lastFlush = this.deps.clock.now();
    this.deps.journal?.flush().catch((err: unknown) => this.deps.log(`couldn’t keep the journal: ${err}`));
  }

  private close(end: SitEnd): void {
    this.over = true;
    this.stopTicking();
    this.flush();
    this.deps.strap.close();
    this.finish(end);
  }
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/sitting.test.ts && npx tsc --noEmit`
Expected: `6 passed`; `tsc` is silent.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run`
Expected: 263 web tests pass.

```bash
git add web/src/sitting.ts web/src/sitting.test.ts
git commit -m "Drive a sit in the page as the CLI drives its loop

The strap's packets, a 50 ms tick and the sitter's keys go into the
core; what it asks for is done: commands sent, journal lines kept and
flushed every two seconds, bells rung, and the end. Every packet is
followed by a tick, so a timed sit still ends on time when the browser
stalls a hidden tab's timers. The session is assembled from the lines
kept in memory, so a journal that couldn't be written loses nothing.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 7: Paint a sit's scene on canvas, and ring the bowl with Web Audio

**Files:**
- Create: `web/src/painter.ts`, `web/src/painter.test.ts`
- Create: `web/src/bell.ts`, `web/src/bell.test.ts`

**Interfaces:**
- Consumes: `Stroke` (Task 2).
- Produces, from `web/src/painter.ts`: `interface Square { x; y; side }`; `interface Look { ink: string /* #rrggbb */; paper: string; develop: number | null }`; `sceneSquare(width, height): Square` (the room above the captions is 0.78 of the height; the side is the smaller of 0.9 of the width and 0.92 of the room); `paintStrokes(context, strokes, look, pathOf?)`; `developed(alpha, t): number`; `paintDot(context, glow, square)`; `dotColor(glow): string`.
- Produces, from `web/src/bell.ts`: `type BellMode = 'bowl' | 'none'`; `interface AudioLike` (the parts of `AudioContext` the bell uses); `class Bell(makeAudio: () => AudioLike | null, mode)` with `unlock()` and `ring()`.

- [ ] **Step 1: Write the failing tests**

The painter is tested against a 2D context that writes down what is drawn; the bell against a fake audio context.

**File:** `web/src/painter.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { developed, dotColor, paintDot, paintStrokes, sceneSquare } from './painter';
import type { Stroke } from './types';

/** A 2D context that writes down what is drawn. */
function recorder(width: number, height: number) {
  const calls: unknown[][] = [];
  const context = {
    canvas: { width, height },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    setTransform: (...args: number[]) => void calls.push(['setTransform', ...args]),
    fillRect: (...args: number[]) => void calls.push(['fillRect', context.fillStyle, ...args]),
    stroke: (path: unknown) =>
      void calls.push(['stroke', path, context.strokeStyle, context.lineWidth, Number(context.globalAlpha.toFixed(3))]),
    fill: (path: unknown, rule?: string) =>
      void calls.push(['fill', path, rule, context.fillStyle, Number(context.globalAlpha.toFixed(3))]),
    beginPath: () => void calls.push(['beginPath']),
    arc: (...args: number[]) => void calls.push(['arc', ...args.map((n) => Number(n.toFixed(3)))]),
    createRadialGradient: (...args: number[]) => {
      const gradient = { args, stops: new Map<number, string>(), addColorStop: (t: number, color: string) => gradient.stops.set(t, color) };
      return gradient;
    },
  };
  return { calls, context: context as unknown as CanvasRenderingContext2D };
}

const LINE: Stroke = { d: 'M0.1 0.1L0.9 0.9', width: 0.01, alpha: 0.8, fill: null, band: null };
const DOT: Stroke = { d: 'M0.5 0.5Z', width: 0, alpha: 0.5, fill: 'nonzero', band: null };
const BAND: Stroke = { d: '', width: 0, alpha: 0.2, fill: null, band: [0.3, 0.46] };

describe('the painter', () => {
  it('paints the paper, then each stroke as a path in the scene’s square, in the ink', () => {
    // #given
    const { calls, context } = recorder(1000, 800);
    const square = sceneSquare(1000, 800);
    // #when
    paintStrokes(context, [LINE, DOT], { ink: '#c8a87a', paper: '#12161D', develop: null }, (d) => `path:${d}`);
    // #then
    expect(calls).toEqual([
      ['setTransform', 1, 0, 0, 1, 0, 0],
      ['fillRect', '#12161D', 0, 0, 1000, 800],
      ['setTransform', square.side, 0, 0, square.side, square.x, square.y],
      ['stroke', 'path:M0.1 0.1L0.9 0.9', '#c8a87a', 0.01, 0.8],
      ['fill', 'path:M0.5 0.5Z', 'nonzero', '#c8a87a', 0.5],
      ['setTransform', 1, 0, 0, 1, 0, 0],
    ]);
  });

  it('glows a band between its rings as the CLI draws it, strongest midway and clear at both edges', () => {
    // #given
    const { calls, context } = recorder(1000, 800);
    // #when
    paintStrokes(context, [BAND], { ink: '#c8a87a', paper: '#12161D', develop: null }, (d) => `path:${d}`);
    // #then
    const [, , , ...painted] = calls;
    const gradient = (painted[2]?.[3] ?? {}) as { args: number[]; stops: Map<number, string> };
    expect(painted.slice(0, 2)).toEqual([['beginPath'], ['arc', 0.5, 0.5, 0.46, 0, 6.283]]);
    expect([painted[2]?.[4], gradient.args]).toEqual([0.2, [0.5, 0.5, 0.3, 0.5, 0.5, 0.46]]);
    expect([0, 0.25, 0.5, 1].map((t) => gradient.stops.get(t))).toEqual([
      'rgba(200, 168, 122, 0)',
      'rgba(200, 168, 122, 0.5)',
      'rgba(200, 168, 122, 1)',
      'rgba(200, 168, 122, 0)',
    ]);
  });

  it('develops a print as the CLI does, its strongest marks first', () => {
    // #given
    const moments = [0, 0.25, 0.5, 1];
    // #when
    const strong = moments.map((t) => Number(developed(1, t).toFixed(3)));
    const faint = moments.map((t) => Number(developed(0.2, t).toFixed(3)));
    // #then
    expect([strong, faint]).toEqual([
      [0, 0.667, 1, 1],
      [0, 0, 0, 0.2],
    ]);
  });

  it('fits the scene in a square centred above the captions', () => {
    // #given
    const screens = [sceneSquare(1000, 800), sceneSquare(400, 900)];
    // #when
    const shapes = screens.map(({ x, y, side }) => [Math.round(x), Math.round(y), Math.round(side)]);
    // #then
    expect(shapes).toEqual([
      [213, 25, 574],
      [20, 171, 360],
    ]);
  });

  it('glows Darkroom’s dot from rest to its peak with each beat, as the CLI does', () => {
    // #given
    const { calls, context } = recorder(1000, 800);
    // #when
    const colors = [dotColor(0), dotColor(0.5), dotColor(1), dotColor(2)];
    paintDot(context, 1, sceneSquare(1000, 800));
    // #then
    expect(colors).toEqual(['#3a332c', '#827564', '#c9b79c', '#c9b79c']);
    expect(calls).toEqual([
      ['beginPath'],
      ['arc', 500, 312, 6.889, 0, Number((Math.PI * 2).toFixed(3))],
      ['fill', undefined, undefined, '#c9b79c', 1],
    ]);
  });
});
```

**File:** `web/src/bell.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { type AudioLike, Bell } from './bell';

/** An audio context that writes down the oscillators and gains it is asked for. */
function audio(state: 'running' | 'suspended' = 'running') {
  const made: { frequency: number; started: number; stopped: number; gain: unknown[][] }[] = [];
  let resumed = 0;
  const context = {
    currentTime: 10,
    state,
    destination: { name: 'speakers' },
    resume: async () => {
      resumed += 1;
    },
    createOscillator() {
      const oscillator = {
        frequency: { value: 0 },
        connect: (gain: { record: unknown[][] }) => {
          made.push({ frequency: oscillator.frequency.value, started: 0, stopped: 0, gain: gain.record });
          return gain;
        },
        start: (at: number) => {
          const last = made.at(-1);
          if (last) last.started = at;
        },
        stop: (at: number) => {
          const last = made.at(-1);
          if (last) last.stopped = at;
        },
      };
      return oscillator;
    },
    createGain() {
      const record: unknown[][] = [];
      return {
        record,
        gain: {
          setValueAtTime: (value: number, at: number) => void record.push(['set', value, at]),
          linearRampToValueAtTime: (value: number, at: number) =>
            void record.push(['ramp', Number(value.toFixed(4)), Number(at.toFixed(3))]),
          setTargetAtTime: (value: number, at: number, constant: number) =>
            void record.push(['target', value, Number(at.toFixed(3)), Number(constant.toFixed(3))]),
        },
        connect: () => undefined,
      };
    },
  };
  return { made, context: context as unknown as AudioLike, resumed: () => resumed };
}

describe('the bell', () => {
  it('strikes the CLI’s bowl: five partials over 262 Hz, each fading at its own rate for six seconds', () => {
    // #given
    const { made, context } = audio();
    const bell = new Bell(() => context, 'bowl');
    bell.unlock();
    // #when
    bell.ring();
    // #then
    expect(made.map((partial) => Number(partial.frequency.toFixed(2)))).toEqual([262, 263.05, 723.12, 1414.8, 2339.66]);
    expect(made.map((partial) => [partial.started, partial.stopped])).toEqual(Array(5).fill([10, 16]));
    expect(made[0]?.gain).toEqual([
      ['set', 0, 10],
      ['ramp', 0.1012, 10.005],
      ['target', 0, 10.005, 1.667],
    ]);
    expect(made.map((partial) => partial.gain[2]?.[3])).toEqual([1.667, 1.667, 1.111, 0.714, 0.5]);
  });

  it('rings nothing when the sit has no bell', () => {
    // #given
    const { made, context } = audio();
    const bell = new Bell(() => context, 'none');
    bell.unlock();
    // #when
    bell.ring();
    // #then
    expect(made).toEqual([]);
  });

  it('wakes a suspended audio context on the click that unlocks it', () => {
    // #given
    const { context, resumed } = audio('suspended');
    const bell = new Bell(() => context, 'bowl');
    // #when
    bell.unlock();
    // #then
    expect(resumed()).toBe(1);
  });

  it('stays quiet when the browser gives it no audio', () => {
    // #given
    const bell = new Bell(() => null, 'bowl');
    // #when
    bell.unlock();
    // #then
    expect(() => bell.ring()).not.toThrow();
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/painter.test.ts src/bell.test.ts`
Expected: both suites fail: `Cannot find module './painter'` and `Cannot find module './bell'`.

- [ ] **Step 3: Write the painter and the bell**

A band is filled with a radial gradient from its inner to its outer radius, its stops following the CLI rasterizer's smoothstep from clear at both edges to full at the middle. The bowl is the CLI's: five partials over 262 Hz with their own decays, a short attack, six seconds long.

**File:** `web/src/painter.ts`
```typescript
import type { Stroke } from './types';

/** The share of the screen's height kept below the scene for its captions. */
const SCENE_HEIGHT = 0.78;
const FILL_WIDTH = 0.9;
const FILL_HEIGHT = 0.92;
const DOT_RADIUS = 0.012;
const DOT_REST: [number, number, number] = [58, 51, 44];
const DOT_PEAK: [number, number, number] = [201, 183, 156];
const BAND_STOPS = 16;

export interface Square {
  x: number;
  y: number;
  side: number;
}

export interface Look {
  ink: string;
  paper: string;
  /** How far a darkroom print has developed, from 0 to 1; none for a scene drawn whole. */
  develop: number | null;
}

/** Where a sit's scene goes on a canvas of `width` × `height`: a centered square above its captions. */
export function sceneSquare(width: number, height: number): Square {
  const room = height * SCENE_HEIGHT;
  const side = Math.min(width * FILL_WIDTH, room * FILL_HEIGHT);
  return { x: (width - side) / 2, y: (room - side) / 2, side };
}

/**
 * Paints the paper, then each stroke in the scene's square, as the CLI draws
 * them: lines stroked round at their width, dots filled, bands glowing.
 */
export function paintStrokes(
  context: CanvasRenderingContext2D,
  strokes: Stroke[],
  look: Look,
  pathOf: (d: string) => Path2D | string = (d) => new Path2D(d),
): void {
  const { width, height } = context.canvas;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.fillStyle = look.paper;
  context.fillRect(0, 0, width, height);
  const { x, y, side } = sceneSquare(width, height);
  context.setTransform(side, 0, 0, side, x, y);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = look.ink;
  context.fillStyle = look.ink;
  for (const stroke of strokes) {
    context.globalAlpha = look.develop === null ? stroke.alpha : developed(stroke.alpha, look.develop);
    if (stroke.band) {
      paintBand(context, stroke.band, look.ink);
      continue;
    }
    const path = pathOf(stroke.d) as Path2D;
    if (stroke.fill) {
      context.fill(path, stroke.fill);
    } else {
      context.lineWidth = stroke.width;
      context.stroke(path);
    }
  }
  context.setTransform(1, 0, 0, 1, 0, 0);
}

/** A band between `inner` and `outer`, strongest midway and fading to both edges along the CLI's smoothstep. */
function paintBand(context: CanvasRenderingContext2D, [inner, outer]: [number, number], ink: string): void {
  const glow = context.createRadialGradient(0.5, 0.5, inner, 0.5, 0.5, outer);
  for (let i = 0; i <= BAND_STOPS; i += 1) {
    const t = i / BAND_STOPS;
    glow.addColorStop(t, withAlpha(ink, smoothstep(1 - Math.abs(t - 0.5) * 2)));
  }
  context.beginPath();
  context.arc(0.5, 0.5, outer, 0, Math.PI * 2);
  context.fillStyle = glow;
  context.fill();
  context.fillStyle = ink;
}

function smoothstep(x: number): number {
  const t = Math.min(Math.max(x, 0), 1);
  return t * t * (3 - 2 * t);
}

/** `#rrggbb` as `rgba(…)` at `alpha`. */
function withAlpha(hex: string, alpha: number): string {
  const channel = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16);
  return `rgba(${channel(1)}, ${channel(3)}, ${channel(5)}, ${Number(alpha.toFixed(3))})`;
}

/** How strongly a mark of `alpha` shows `t` of the way through developing: the strongest marks first, as the CLI develops. */
export function developed(alpha: number, t: number): number {
  const progress = Math.min(Math.max(t, 0), 1);
  return alpha * Math.min(Math.max((1.6 * progress - (1 - alpha)) / 0.6, 0), 1);
}

/** Darkroom's faint dot at the scene's center, brighter as `glow` nears a beat. */
export function paintDot(context: CanvasRenderingContext2D, glow: number, square: Square): void {
  context.beginPath();
  context.arc(square.x + square.side / 2, square.y + square.side / 2, square.side * DOT_RADIUS, 0, Math.PI * 2);
  context.globalAlpha = 1;
  context.fillStyle = dotColor(glow);
  context.fill();
}

/** The dot's color from rest to its peak, as the CLI mixes it. */
export function dotColor(glow: number): string {
  const t = Math.min(Math.max(glow, 0), 1);
  const channel = (i: number) => {
    const rest = DOT_REST[i] ?? 0;
    return Math.round(rest + ((DOT_PEAK[i] ?? 0) - rest) * t)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}
```

**File:** `web/src/bell.ts`
```typescript
/** The CLI's bowl, partial by partial: frequency ratio, amplitude, decay per second. */
const PARTIALS: [number, number, number][] = [
  [1, 1, 0.6],
  [1.004, 0.6, 0.6],
  [2.76, 0.5, 0.9],
  [5.4, 0.25, 1.4],
  [8.93, 0.12, 2.0],
];
const FUNDAMENTAL_HZ = 262;
const PEAK = 0.25;
const ATTACK_SECS = 0.005;
const BELL_SECONDS = 6;

export type BellMode = 'bowl' | 'none';

/** The few parts of Web Audio the bell uses. */
export interface AudioLike {
  readonly currentTime: number;
  readonly state: string;
  readonly destination: AudioNode;
  resume(): Promise<void>;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
}

/**
 * The sit's bell: the CLI's bowl, made with oscillators. Browsers start audio
 * only after a click, so `unlock` is called on the click that begins the sit.
 */
export class Bell {
  private audio: AudioLike | null = null;

  constructor(
    private readonly makeAudio: () => AudioLike | null,
    private readonly mode: BellMode,
  ) {}

  unlock(): void {
    if (this.mode === 'none') return;
    this.audio ??= this.makeAudio();
    if (this.audio?.state === 'suspended') void this.audio.resume().catch(() => undefined);
  }

  ring(): void {
    const audio = this.audio;
    if (this.mode === 'none' || !audio) return;
    const at = audio.currentTime;
    const norm = PARTIALS.reduce((sum, [, amplitude]) => sum + amplitude, 0);
    for (const [ratio, amplitude, decay] of PARTIALS) {
      const oscillator = audio.createOscillator();
      oscillator.frequency.value = FUNDAMENTAL_HZ * ratio;
      const gain = audio.createGain();
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime((PEAK * amplitude) / norm, at + ATTACK_SECS);
      gain.gain.setTargetAtTime(0, at + ATTACK_SECS, 1 / decay);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(at);
      oscillator.stop(at + BELL_SECONDS);
    }
  }
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/painter.test.ts src/bell.test.ts && npx tsc --noEmit`
Expected: `5 passed` and `4 passed`; `tsc` is silent.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run`
Expected: 272 web tests pass.

```bash
git add web/src/painter.ts web/src/painter.test.ts web/src/bell.ts web/src/bell.test.ts
git commit -m "Paint a sit's scene on canvas, and ring the bowl with Web Audio

The painter draws the core's strokes in a square centered above the
captions, lines stroked round and dots filled, as the SVG seals are, and
Corona's band glowing between its rings as the CLI draws it; a darkroom
print develops strongest marks first, by the CLI's own rule, and
Darkroom's dot glows between the CLI's colors. The bell is the CLI's
bowl: the same five partials, attack and decays, made with oscillators,
woken by the click that begins the sit.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 8: Begin a sit with your last sit's choices, one click away

**Files:**
- Create: `web/src/choices.ts`, `web/src/choices.test.ts`
- Create: `web/src/begin.ts`, `web/src/begin.test.ts`
- Modify: `web/src/style.css` (the begin page)

**Interfaces:**
- Consumes: `SceneName` (Task 2); `BellMode` (Task 7); `BluetoothState` (Task 4); `el` (dom.ts).
- Produces, from `web/src/choices.ts`: `PRACTICES`, `LENGTHS`, `SCENES`, `BELLS`; `interface SitChoices { practice: string; minutes: number | null; scene: SceneName; bell: BellMode; practices: string[] }`; `DEFAULT_CHOICES`; `readChoices(storage): { choices; first: boolean }`; `saveChoices(storage, choices)`; `lengthText(minutes)`; `minutesOf(typed): number | null`.
- Produces, from `web/src/begin.ts`: `interface BeginActions { connect(choices): void; simulate(choices): void }`; `beginPage(initial: SitChoices, first: boolean, state: BluetoothState, actions: BeginActions): HTMLElement`; `beginLink(): HTMLAnchorElement` (to `#/begin`). Rows carry `data-row` `practice`, `minutes`, `scene`, `bell`.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/choices.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { DEFAULT_CHOICES, readChoices, saveChoices } from './choices';

function storage(initial: Record<string, string> = {}) {
  const kept = new Map(Object.entries(initial));
  return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
}

describe('a sit’s choices', () => {
  it('start as the CLI’s defaults, the first time', () => {
    // #given
    const fresh = storage();
    // #when
    const read = readChoices(fresh);
    // #then
    expect(read).toEqual({ choices: DEFAULT_CHOICES, first: true });
    expect(DEFAULT_CHOICES).toEqual({ practice: 'breath', minutes: null, scene: 'corona', bell: 'bowl', practices: [] });
  });

  it('are remembered from the last sit', () => {
    // #given
    const kept = storage();
    const last = { practice: 'walking', minutes: 25, scene: 'darkroom' as const, bell: 'none' as const, practices: ['walking'] };
    // #when
    saveChoices(kept, last);
    // #then
    expect(readChoices(kept)).toEqual({ choices: last, first: false });
  });

  it('fall back to the defaults when what was kept can’t be read', () => {
    // #given
    const kept = storage({ 'pulse-sit': '{"practice": 3, "minutes": "soon"' });
    // #when
    const read = readChoices(kept);
    // #then
    expect(read).toEqual({ choices: DEFAULT_CHOICES, first: true });
  });
});
```

**File:** `web/src/begin.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { beginPage } from './begin';
import { DEFAULT_CHOICES, type SitChoices } from './choices';

const LAST: SitChoices = { practice: 'zazen', minutes: 20, scene: 'corona', bell: 'bowl', practices: [] };

function page(choices: SitChoices, first = false, state: 'ready' | 'missing' | 'off' = 'ready') {
  const started: [string, SitChoices][] = [];
  const element = beginPage(choices, first, state, {
    connect: (made) => void started.push(['connect', made]),
    simulate: (made) => void started.push(['simulate', made]),
  });
  const click = (text: string) => {
    const button = [...element.querySelectorAll('button')].find((b) => b.textContent === text);
    if (!button) throw new Error(`no button ${text}`);
    button.click();
  };
  const clickIn = (row: string, text: string) => {
    const button = [...element.querySelectorAll(`.begin-row[data-row="${row}"] button`)].find((b) => b.textContent === text);
    if (!(button instanceof HTMLButtonElement)) throw new Error(`no ${text} in ${row}`);
    button.click();
  };
  const text = (selector: string) => element.querySelector(selector)?.textContent;
  return { element, started, click, clickIn, text };
}

describe('Begin a sit', () => {
  it('shows your last sit as one line, with its scene and bell', () => {
    // #given
    const { element, text } = page(LAST);
    // #when
    const rows = element.querySelector<HTMLElement>('.begin-rows');
    // #then
    expect([text('.begin-line'), text('.begin-more'), rows?.hidden]).toEqual(['zazen · 20 min', 'corona · bowl · change', true]);
  });

  it('opens every choice the very first time', () => {
    // #given
    const { element, text } = page(DEFAULT_CHOICES, true);
    // #when
    const rows = element.querySelector<HTMLElement>('.begin-rows');
    // #then
    expect([text('.begin-line'), rows?.hidden]).toEqual(['breath · open-ended', false]);
  });

  it('opens the choices on change, and the line follows what is chosen', () => {
    // #given
    const { click, text, element } = page(LAST);
    // #when
    click('change');
    for (const choice of ['metta', '30', 'darkroom', 'none']) click(choice);
    // #then
    expect([text('.begin-line'), text('.begin-more'), element.querySelector<HTMLElement>('.begin-rows')?.hidden]).toEqual([
      'metta · 30 min',
      'darkroom · none · change',
      false,
    ]);
  });

  it('connects the strap with the choices made, or tries a simulated one with them', () => {
    // #given
    const { click, started } = page(LAST);
    // #when
    click('Connect the strap');
    click('or try it with a simulated strap');
    // #then
    expect(started).toEqual([
      ['connect', LAST],
      ['simulate', LAST],
    ]);
  });

  it('takes a practice of your own, and keeps it among your practices', () => {
    // #given
    const { click, clickIn, element, started, text } = page(LAST);
    click('change');
    clickIn('practice', 'other…');
    const named = element.querySelector<HTMLInputElement>('input[name="practice"]');
    // #when
    if (named) {
      named.value = 'walking';
      named.dispatchEvent(new Event('input'));
    }
    click('Connect the strap');
    // #then
    expect(text('.begin-line')).toBe('walking · 20 min');
    expect(started[0]?.[1]).toEqual({ ...LAST, practice: 'walking', practices: ['walking'] });
  });

  it('offers your own practices beside the five', () => {
    // #given
    const { element } = page({ ...LAST, practice: 'walking', practices: ['walking'] }, false);
    // #when
    const practices = [...element.querySelectorAll('.begin-row[data-row="practice"] button')].map((b) => b.textContent);
    // #then
    expect(practices).toEqual(['breath', 'zazen', 'metta', 'body scan', 'open awareness', 'walking', 'other…']);
  });

  it('takes a length of your own, in minutes', () => {
    // #given
    const { click, clickIn, element, text } = page(LAST);
    click('change');
    clickIn('minutes', 'other…');
    const minutes = [...element.querySelectorAll<HTMLInputElement>('input[name="minutes"]')][0];
    // #when
    if (minutes) {
      minutes.value = '25';
      minutes.dispatchEvent(new Event('input'));
    }
    // #then
    expect(text('.begin-line')).toBe('zazen · 25 min');
  });

  it('says recording needs Chrome or Edge where there is no Web Bluetooth, and keeps the simulated strap', () => {
    // #given
    const { element, text } = page(LAST, false, 'missing');
    // #when
    const buttons = [...element.querySelectorAll('button')].map((b) => b.textContent);
    // #then
    expect(text('.begin-note')).toBe(
      'Recording needs Chrome or Edge on a computer or Android, and a Polar H10. Everything else works here, and so does a simulated sit.',
    );
    expect(buttons).not.toContain('Connect the strap');
    expect(buttons).toContain('or try it with a simulated strap');
  });

  it('says when Bluetooth is off or missing on this device', () => {
    // #given
    const { element, text } = page(LAST, false, 'off');
    // #when
    const buttons = [...element.querySelectorAll('button')].map((b) => b.textContent);
    // #then
    expect(text('.begin-note')).toBe('Bluetooth is off or missing on this device.');
    expect(buttons).not.toContain('Connect the strap');
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/choices.test.ts src/begin.test.ts`
Expected: both suites fail: `Cannot find module './choices'` and `Cannot find module './begin'`.

- [ ] **Step 3: Write the choices and the page**

**File:** `web/src/choices.ts`
```typescript
import type { BellMode } from './bell';
import type { SceneName } from './types';

const KEY = 'pulse-sit';
const MAX_MINUTES = 600;

/** The practices `pulse sit --practice` names; your own words join them. */
export const PRACTICES = ['breath', 'zazen', 'metta', 'body-scan', 'open-awareness'];
export const LENGTHS: (number | null)[] = [null, 10, 20, 30, 45, 60];
export const SCENES: SceneName[] = ['corona', 'darkroom'];
export const BELLS: BellMode[] = ['bowl', 'none'];

/** What kind of sit comes next, remembered from the last real one. */
export interface SitChoices {
  practice: string;
  minutes: number | null;
  scene: SceneName;
  bell: BellMode;
  /** Practices of your own, typed once and offered from then on. */
  practices: string[];
}

/** The CLI's own defaults: breath, open-ended, Corona, the bowl. */
export const DEFAULT_CHOICES: SitChoices = { practice: 'breath', minutes: null, scene: 'corona', bell: 'bowl', practices: [] };

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/** The choices of the last sit, or the defaults and `first` when there was none. */
export function readChoices(storage: Storage): { choices: SitChoices; first: boolean } {
  try {
    const kept: unknown = JSON.parse(storage.getItem(KEY) ?? 'null');
    if (isChoices(kept)) return { choices: kept, first: false };
  } catch {
    // What was kept can't be read; start again from the defaults.
  }
  return { choices: DEFAULT_CHOICES, first: true };
}

export function saveChoices(storage: Storage, choices: SitChoices): void {
  try {
    storage.setItem(KEY, JSON.stringify(choices));
  } catch {
    // A browser that won't keep them asks again next time.
  }
}

/** "20 min", or "open-ended", as the CLI writes a sit's length. */
export function lengthText(minutes: number | null): string {
  return minutes === null ? 'open-ended' : `${minutes} min`;
}

/** Whole minutes from 1 to 600, as `pulse sit --minutes` takes them; nothing otherwise. */
export function minutesOf(typed: string): number | null {
  const minutes = Number(typed);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_MINUTES ? minutes : null;
}

function isChoices(value: unknown): value is SitChoices {
  if (typeof value !== 'object' || value === null) return false;
  const kept = value as Record<string, unknown>;
  return (
    typeof kept.practice === 'string' &&
    kept.practice.trim() !== '' &&
    (kept.minutes === null || (typeof kept.minutes === 'number' && minutesOf(String(kept.minutes)) !== null)) &&
    SCENES.includes(kept.scene as SceneName) &&
    BELLS.includes(kept.bell as BellMode) &&
    Array.isArray(kept.practices) &&
    kept.practices.every((practice) => typeof practice === 'string')
  );
}
```

**File:** `web/src/begin.ts`
```typescript
import type { BluetoothState } from './bluetooth';
import { BELLS, LENGTHS, lengthText, minutesOf, PRACTICES, SCENES, type SitChoices } from './choices';
import { el } from './dom';

const OTHER = 'other…';
const HINT =
  'Wet the strap’s electrodes and put it on first; it wakes on skin contact. Close Polar Beat or a watch that may be holding it.';
const NO_BLUETOOTH =
  'Recording needs Chrome or Edge on a computer or Android, and a Polar H10. Everything else works here, and so does a simulated sit.';
const BLUETOOTH_OFF = 'Bluetooth is off or missing on this device.';

export interface BeginActions {
  connect(choices: SitChoices): void;
  simulate(choices: SitChoices): void;
}

/**
 * Begin a sit: your last sit as one line, with every choice a "change" away
 * (open from the start the very first time), then the strap or a simulated one.
 */
export function beginPage(initial: SitChoices, first: boolean, state: BluetoothState, actions: BeginActions): HTMLElement {
  const choices: SitChoices = { ...initial, practices: [...initial.practices] };
  const line = el('p', { class: 'begin-line' });
  const more = el('p', { class: 'begin-more' });
  const change = button('change', 'link', () => {
    rows.hidden = false;
  });
  const marks: (() => void)[] = [];
  const redraw = () => {
    line.textContent = `${choices.practice} · ${lengthText(choices.minutes)}`;
    more.replaceChildren(`${choices.scene} · ${choices.bell} · `, change);
    for (const mark of marks) mark();
  };

  const practices = [...PRACTICES, ...choices.practices.filter((practice) => !PRACTICES.includes(practice))];
  const named = el('input', { type: 'text', name: 'practice', 'aria-label': 'your practice', hidden: '' });
  named.addEventListener('input', () => {
    const typed = named.value.trim();
    if (typed) choices.practice = typed;
    redraw();
  });
  const typedMinutes = el('input', { type: 'number', name: 'minutes', min: '1', max: '600', 'aria-label': 'minutes', hidden: '' });
  typedMinutes.addEventListener('input', () => {
    const minutes = minutesOf(typedMinutes.value);
    if (minutes !== null) choices.minutes = minutes;
    redraw();
  });

  const rows = el(
    'div',
    { class: 'begin-rows' },
    row('practice', 'practice', [
      ...practices.map((practice) =>
        chip(practice.replaceAll('-', ' '), () => choices.practice === practice, () => {
          choices.practice = practice;
          named.hidden = true;
        }),
      ),
      chip(OTHER, () => !practices.includes(choices.practice), () => {
        named.hidden = false;
        named.focus();
      }),
      named,
    ]),
    row('minutes', 'length', [
      ...LENGTHS.map((minutes) =>
        chip(minutes === null ? 'open' : String(minutes), () => choices.minutes === minutes, () => {
          choices.minutes = minutes;
          typedMinutes.hidden = true;
        }),
      ),
      chip(OTHER, () => !LENGTHS.includes(choices.minutes), () => {
        typedMinutes.hidden = false;
        typedMinutes.focus();
      }),
      typedMinutes,
    ]),
    row(
      'scene',
      'scene',
      SCENES.map((scene) => chip(scene, () => choices.scene === scene, () => (choices.scene = scene))),
    ),
    row(
      'bell',
      'bell',
      BELLS.map((bell) => chip(bell, () => choices.bell === bell, () => (choices.bell = bell))),
    ),
  );
  rows.hidden = !first;

  function chip(label: string, chosen: () => boolean, choose: () => void): HTMLButtonElement {
    const node = button(label, 'chip', () => {
      choose();
      redraw();
    });
    marks.push(() => node.setAttribute('aria-pressed', String(chosen())));
    return node;
  }

  const ways: Node[] = [];
  if (state === 'ready') {
    ways.push(
      el(
        'p',
        { class: 'actions' },
        button('Connect the strap', 'begin', () => actions.connect(withOwnPractice(choices))),
      ),
    );
  } else {
    ways.push(el('p', { class: 'begin-note' }, state === 'missing' ? NO_BLUETOOTH : BLUETOOTH_OFF));
  }
  ways.push(
    el('p', {}, button('or try it with a simulated strap', 'link', () => actions.simulate({ ...choices }))),
  );
  if (state === 'ready') ways.push(el('p', { class: 'small' }, HINT));

  redraw();
  return el('section', { class: 'begin-sit' }, el('h1', {}, 'Begin a sit'), line, more, rows, ...ways);
}

/** The choices, with a practice of your own kept among your practices. */
function withOwnPractice(choices: SitChoices): SitChoices {
  const own = !PRACTICES.includes(choices.practice) && !choices.practices.includes(choices.practice);
  return { ...choices, practices: own ? [...choices.practices, choices.practice] : [...choices.practices] };
}

function row(name: string, label: string, children: Node[]): HTMLElement {
  return el('div', { class: 'begin-row', 'data-row': name }, el('span', { class: 'label' }, label), ...children);
}

function button(label: string, className: string, run: () => void): HTMLButtonElement {
  const node = el('button', { class: className, type: 'button' }, label);
  node.addEventListener('click', run);
  return node;
}
```

**Change:** `web/src/style.css`
```diff
diff --git a/web/src/style.css b/web/src/style.css
index b328adc..120977d 100644
--- a/web/src/style.css
+++ b/web/src/style.css
@@ -402,6 +402,82 @@ button.begin {
   padding: 8px 18px;
 }
 
+.begin-sit {
+  max-width: 560px;
+  margin: 24px auto 0;
+  text-align: center;
+}
+
+.begin-sit h1 {
+  font-family: var(--display);
+  font-weight: 400;
+  font-size: 30px;
+  margin: 8px 0 16px;
+}
+
+.begin-line {
+  font-family: var(--display);
+  font-size: 26px;
+  margin: 8px 0 4px;
+}
+
+.begin-more {
+  color: var(--quiet);
+  font-size: 13px;
+  margin: 0 0 16px;
+}
+
+.begin-more button.link {
+  padding: 0;
+}
+
+.begin-row {
+  display: flex;
+  flex-wrap: wrap;
+  justify-content: center;
+  align-items: center;
+  gap: 6px;
+  margin: 10px 0;
+}
+
+.begin-row .label {
+  flex-basis: 100%;
+  color: var(--quiet);
+  font-size: 11px;
+  letter-spacing: 0.08em;
+  text-transform: uppercase;
+}
+
+button.chip {
+  background: none;
+  border: 1px solid var(--line);
+  border-radius: 14px;
+  color: var(--ink);
+  cursor: pointer;
+  font: inherit;
+  font-size: 13px;
+  padding: 4px 11px;
+}
+
+button.chip[aria-pressed='true'] {
+  background: var(--ink);
+  border-color: var(--ink);
+  color: var(--paper);
+}
+
+.begin-row input {
+  font: inherit;
+  font-size: 13px;
+  padding: 3px 6px;
+  width: 10em;
+}
+
+.begin-note {
+  font-family: var(--display);
+  font-size: 19px;
+  margin: 16px 0 8px;
+}
+
 .keep-note {
   margin: 16px 0 8px;
   color: var(--quiet);
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/choices.test.ts src/begin.test.ts && npx tsc --noEmit`
Expected: `3 passed` and `9 passed`; `tsc` is silent.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run`
Expected: 284 web tests pass.

```bash
git add web/src/choices.ts web/src/choices.test.ts web/src/begin.ts web/src/begin.test.ts web/src/style.css
git commit -m "Begin a sit with your last sit's choices, one click away

The begin page shows your last sit as one line, with practice, length,
scene and bell a \"change\" away, open from the start the very first
time; practices of your own are typed once and offered after. Choices
are the CLI's defaults until a real sit is begun. Without Web Bluetooth,
or with Bluetooth off, it says so and keeps the simulated strap.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 9: Show a sit on a screen of its own: the scene, and almost nothing else

**Files:**
- Create: `web/src/sit-captions.ts`, `web/src/sit-captions.test.ts`
- Create: `web/src/sit-screen.ts`, `web/src/sit-screen.test.ts`
- Modify: `web/src/style.css` (the sit screen)

**Interfaces:**
- Consumes: `SitPhase`, `StreamSet`, `Stroke`, `SceneName` (Task 2); `Clock` (Task 3); `sceneSquare`, `paintStrokes`, `paintDot` (Task 7).
- Produces, from `web/src/sit-captions.ts`: `type Choice = 'begin' | 'continue' | 'stop'`; `interface Caption { lines: string[]; choices: Choice[] }`; `interface About { practice; minutes; simulated; touch }`; `captionFor(phase, about): Caption`; `arrivalLine(practice, minutes, streams, simulated): string`; `clockText(secs): string`.
- Produces, from `web/src/sit-screen.ts`: `interface ScreenSit { phase(); elapsed(); glow(); frame(reduced): Stroke[]; enter(); quit() }`; `interface ScreenDeps { sit; clock; about; scene; reduced; frames(draw): () => void; draw(canvas, strokes, glow: number | null): void; begin(): void; stop(): void }`; `sitScreen(deps): { element; destroy() }`; `browserFrames(draw)` (at most 30 a second); `canvasDrawer(ink)`; `sizedContext(canvas)`.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/sit-captions.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { arrivalLine, captionFor, clockText } from './sit-captions';

const ABOUT = { practice: 'zazen', minutes: 20, simulated: false, touch: false };
const BOTH = { ecg: true, acc: true };

describe('what the sit screen says', () => {
  it('says what the strap is doing before the sit, in the CLI’s words', () => {
    // #given
    const phases = [
      { phase: 'listening', contactHint: false },
      { phase: 'listening', contactHint: true },
      { phase: 'startingStreams' },
      { phase: 'streamsUnavailable', available: { ecg: true, acc: false } },
    ] as const;
    // #when
    const captions = phases.map((phase) => captionFor(phase, ABOUT));
    // #then
    expect(captions).toEqual([
      { lines: ['listening for your heart…'], choices: ['stop'] },
      {
        lines: ['listening for your heart…', 'no skin contact yet. wet the strap’s electrodes and wait a moment.'],
        choices: ['stop'],
      },
      { lines: ['waking the strap’s sensors…'], choices: ['stop'] },
      { lines: ['the strap didn’t start breath sensing.'], choices: ['continue', 'stop'] },
    ]);
  });

  it('names the sit at arrival, with Begin, and asks a touch screen to keep the page open', () => {
    // #given
    const arrival = { phase: 'arrival', streams: BOTH } as const;
    // #when
    const captions = [captionFor(arrival, ABOUT), captionFor(arrival, { ...ABOUT, touch: true })];
    // #then
    expect(captions).toEqual([
      { lines: ['zazen · 20 min'], choices: ['begin', 'stop'] },
      { lines: ['zazen · 20 min', 'Keep this page open; the screen will stay on.'], choices: ['begin', 'stop'] },
    ]);
  });

  it('says nothing while sitting', () => {
    // #given
    const sitting = { phase: 'sitting', streams: BOTH } as const;
    // #when
    const caption = captionFor(sitting, ABOUT);
    // #then
    expect(caption).toEqual({ lines: [], choices: [] });
  });

  it('writes the arrival line as the CLI does, saying what isn’t recorded, and a simulated strap', () => {
    // #given
    const cases = [
      arrivalLine('zazen', null, BOTH, false),
      arrivalLine('metta', 30, { ecg: false, acc: false }, false),
      arrivalLine('breath', 10, { ecg: true, acc: false }, false),
      arrivalLine('breath', 10, { ecg: false, acc: true }, true),
    ];
    // #when
    const lines = cases;
    // #then
    expect(lines).toEqual([
      'zazen · open-ended',
      'metta · 30 min · heartbeats only',
      'breath · 10 min · no breath sensing',
      'breath · 10 min · no ECG · simulated',
    ]);
  });

  it('shows elapsed time as minutes and seconds', () => {
    // #given
    const times = [0, 59.9, 470.2, 3725];
    // #when
    const shown = times.map(clockText);
    // #then
    expect(shown).toEqual(['0:00', '0:59', '7:50', '62:05']);
  });
});
```

**File:** `web/src/sit-screen.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { type ScreenSit, sitScreen } from './sit-screen';
import { SteppedClock } from './stepped-clock';
import type { SitPhase, Stroke } from './types';

const BOTH = { ecg: true, acc: true };
const STROKES: Stroke[] = [{ d: 'M0 0L1 1', width: 0.01, alpha: 1, fill: null, band: null }];

class FakeSit implements ScreenSit {
  now: SitPhase = { phase: 'listening', contactHint: false };
  entered = 0;
  quit_ = 0;
  phase(): SitPhase {
    return this.now;
  }
  elapsed(): number | null {
    return this.now.phase === 'sitting' ? 470 : null;
  }
  glow(): number {
    return 0.75;
  }
  frame(): Stroke[] {
    return STROKES;
  }
  enter(): void {
    this.entered += 1;
  }
  quit(): void {
    this.quit_ += 1;
  }
}

function screen(scene: 'corona' | 'darkroom' = 'corona', touch = false) {
  const clock = new SteppedClock();
  const sit = new FakeSit();
  const calls: string[] = [];
  const drawn: [Stroke[], number | null][] = [];
  const view = sitScreen({
    sit,
    clock,
    about: { practice: 'zazen', minutes: 20, simulated: false, touch },
    scene,
    reduced: false,
    frames: (draw) => clock.every(33, draw),
    draw: (_canvas, strokes, glow) => void drawn.push([strokes, glow]),
    begin: () => void calls.push('begin'),
    stop: () => void calls.push('stop'),
  });
  document.body.replaceChildren(view.element);
  const step = (secs = 0.05) => clock.advance(secs);
  const text = (selector: string) => view.element.querySelector(selector)?.textContent ?? null;
  const press = (key: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key }));
  const click = (label: string) => {
    const button = [...view.element.querySelectorAll('button')].find((b) => b.textContent === label);
    if (!button) throw new Error(`no ${label}`);
    button.click();
  };
  const corner = () => view.element.querySelector<HTMLElement>('.sit-corner');
  return { view, sit, calls, drawn, step, text, press, click, corner, clock };
}

describe('the sit screen', () => {
  it('says what the strap is doing, then names the sit with Begin at arrival', () => {
    // #given
    const { sit, step, text, click, calls } = screen();
    step();
    const listening = text('.sit-captions');
    // #when
    sit.now = { phase: 'arrival', streams: BOTH };
    step();
    click('Begin');
    // #then
    expect([listening, text('.sit-captions'), calls]).toEqual(['listening for your heart…Stop', 'zazen · 20 minBeginStop', ['begin']]);
  });

  it('begins on Enter at arrival, and carries on with Enter when a stream didn’t start', () => {
    // #given
    const { sit, step, press, calls } = screen();
    sit.now = { phase: 'streamsUnavailable', available: { ecg: true, acc: false } };
    step();
    press('Enter');
    // #when
    sit.now = { phase: 'arrival', streams: BOTH };
    step();
    press('Enter');
    // #then
    expect([sit.entered, calls]).toEqual([1, ['begin']]);
  });

  it('shows only the scene while sitting', () => {
    // #given
    const { sit, step, text, corner, drawn } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    // #when
    step(0.1);
    // #then
    expect([text('.sit-captions'), corner()?.hidden, drawn.at(-1)]).toEqual(['', true, [STROKES, null]]);
  });

  it('shows the time and "end the sit" for three seconds on a key or a tap', () => {
    // #given
    const { sit, step, press, corner, view, text } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    // #when
    press('a');
    step();
    const shown = [corner()?.hidden, text('.sit-corner')];
    step(3.1);
    const after = corner()?.hidden;
    view.element.dispatchEvent(new Event('pointerdown'));
    // #then
    expect([shown, after, corner()?.hidden]).toEqual([[false, '7:50 · end the sit'], true, false]);
  });

  it('ends the sit only on a second step: "end the sit", or Enter while it shows', () => {
    // #given
    const { sit, step, press, click } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    // #when
    press('Enter');
    const afterFirst = sit.quit_;
    press('Enter');
    click('end the sit');
    // #then
    expect([afterFirst, sit.quit_]).toEqual([0, 2]);
  });

  it('carries on when Esc leaves fullscreen', () => {
    // #given
    const { sit, step, press } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    // #when
    press('Escape');
    press('Escape');
    // #then
    expect(sit.quit_).toBe(0);
  });

  it('stops before the sit begins when asked', () => {
    // #given
    const { step, click, calls } = screen();
    step();
    // #when
    click('Stop');
    // #then
    expect(calls).toEqual(['stop']);
  });

  it('asks a touch screen to keep the page open at arrival', () => {
    // #given
    const { sit, step, text } = screen('corona', true);
    // #when
    sit.now = { phase: 'arrival', streams: BOTH };
    step();
    // #then
    expect(text('.sit-captions')).toBe('zazen · 20 minKeep this page open; the screen will stay on.BeginStop');
  });

  it('glows Darkroom’s dot with the heart while sitting', () => {
    // #given
    const { sit, step, drawn } = screen('darkroom');
    // #when
    sit.now = { phase: 'sitting', streams: BOTH };
    step(0.1);
    // #then
    expect(drawn.at(-1)).toEqual([STROKES, 0.75]);
  });

  it('leaves only the scene for the reveal once put away, even with the corner showing', () => {
    // #given
    const { view, sit, step, press, corner } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    press('t');
    // #when
    view.destroy();
    // #then
    expect(corner()?.hidden).toBe(true);
  });

  it('stops drawing and listening once it is put away', () => {
    // #given
    const { view, sit, step, press, drawn } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    const before = drawn.length;
    // #when
    view.destroy();
    step(1);
    press('Enter');
    press('Enter');
    // #then
    expect([drawn.length, sit.quit_]).toEqual([before, 0]);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/sit-captions.test.ts src/sit-screen.test.ts`
Expected: both suites fail: `Cannot find module './sit-captions'` and `Cannot find module './sit-screen'`.

- [ ] **Step 3: Write the captions and the screen**

The captions use the CLI's own words. Esc is left to the browser, which leaves fullscreen with it; the sit carries on. Putting the screen away stops its frames and keys and hides the corner, leaving the scene's canvas for the reveal.

**File:** `web/src/sit-captions.ts`
```typescript
import { lengthText } from './choices';
import type { SitPhase, StreamSet } from './types';

export type Choice = 'begin' | 'continue' | 'stop';

/** What the sit screen says in a phase, and the buttons it offers. */
export interface Caption {
  lines: string[];
  choices: Choice[];
}

export interface About {
  practice: string;
  minutes: number | null;
  simulated: boolean;
  touch: boolean;
}

/** The sit screen's words for `phase`, as the CLI's sit screen says them; nothing while sitting. */
export function captionFor(phase: SitPhase, about: About): Caption {
  switch (phase.phase) {
    case 'listening':
      return {
        lines: [
          'listening for your heart…',
          ...(phase.contactHint ? ['no skin contact yet. wet the strap’s electrodes and wait a moment.'] : []),
        ],
        choices: ['stop'],
      };
    case 'startingStreams':
      return { lines: ['waking the strap’s sensors…'], choices: ['stop'] };
    case 'streamsUnavailable':
      return { lines: [`the strap didn’t start ${missing(phase.available)}.`], choices: ['continue', 'stop'] };
    case 'arrival':
      return {
        lines: [
          arrivalLine(about.practice, about.minutes, phase.streams, about.simulated),
          ...(about.touch ? ['Keep this page open; the screen will stay on.'] : []),
        ],
        choices: ['begin', 'stop'],
      };
    default:
      return { lines: [], choices: [] };
  }
}

/** "zazen · 20 min", with what the strap isn't recording, as the CLI writes it. */
export function arrivalLine(practice: string, minutes: number | null, streams: StreamSet, simulated: boolean): string {
  const recording = streams.ecg
    ? streams.acc
      ? ''
      : ' · no breath sensing'
    : streams.acc
      ? ' · no ECG'
      : ' · heartbeats only';
  return `${practice} · ${lengthText(minutes)}${recording}${simulated ? ' · simulated' : ''}`;
}

/** Elapsed seconds as "7:50". */
export function clockText(secs: number): string {
  const total = Math.max(0, Math.floor(secs));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function missing(available: StreamSet): string {
  if (!available.ecg && !available.acc) return 'ECG or breath sensing';
  if (available.ecg && !available.acc) return 'breath sensing';
  if (!available.ecg && available.acc) return 'ECG';
  return 'anything it was missing';
}
```

**File:** `web/src/sit-screen.ts`
```typescript
import type { Clock } from './clock';
import { el } from './dom';
import { paintDot, paintStrokes, sceneSquare } from './painter';
import { type About, type Caption, type Choice, captionFor, clockText } from './sit-captions';
import { PAPER } from './theme';
import type { SceneName, SitPhase, Stroke } from './types';

const CORNER_MS = 3000;
const FRAME_MS = 1000 / 30;
const LABELS: Record<Choice, string> = { begin: 'Begin', continue: 'Continue', stop: 'Stop' };

/** What the screen needs of a sit. */
export interface ScreenSit {
  phase(): SitPhase;
  elapsed(): number | null;
  glow(): number;
  frame(reduced: boolean): Stroke[];
  enter(): void;
  quit(): void;
}

export interface ScreenDeps {
  sit: ScreenSit;
  clock: Clock;
  about: About;
  scene: SceneName;
  reduced: boolean;
  /** Calls `draw` for each frame to show, at up to 30 a second, until the returned function is called. */
  frames: (draw: () => void) => () => void;
  /** Draws the scene's strokes, and Darkroom's dot at `glow` when there is one. */
  draw: (canvas: HTMLCanvasElement, strokes: Stroke[], glow: number | null) => void;
  /** Begins the sit, on a click or a key: the bell, fullscreen and the wake lock, then the sit. */
  begin: () => void;
  stop: () => void;
}

/**
 * The screen during a sit: the scene fills it; before the sit, what the strap
 * is doing and Begin. While sitting, a key or a tap shows the time and "end
 * the sit" for three seconds, and ending takes that second step. Esc is the
 * browser's, to leave fullscreen.
 */
export function sitScreen(deps: ScreenDeps): { element: HTMLElement; destroy(): void } {
  const { sit, clock } = deps;
  const canvas = el('canvas', { class: 'sit-canvas', 'aria-hidden': 'true' });
  const captions = el('div', { class: 'sit-captions', role: 'status' });
  const time = el('span', {});
  const end = el('button', { class: 'link', type: 'button' }, 'end the sit');
  end.addEventListener('click', () => sit.quit());
  const corner = el('div', { class: 'sit-corner' }, time, ' · ', end);
  corner.hidden = true;
  const element = el('div', { class: 'sit-screen' }, canvas, captions, corner);
  let said = '';
  let hideCorner: (() => void) | null = null;

  const sitting = () => sit.phase().phase === 'sitting';
  const showTime = () => {
    time.textContent = clockText(sit.elapsed() ?? 0);
  };
  const showCorner = () => {
    if (!sitting()) return;
    corner.hidden = false;
    showTime();
    hideCorner?.();
    hideCorner = clock.after(CORNER_MS, () => {
      corner.hidden = true;
      hideCorner = null;
    });
  };
  const choose = (choice: Choice) => {
    if (choice === 'begin') deps.begin();
    else if (choice === 'continue') sit.enter();
    else deps.stop();
  };
  const say = (caption: Caption) => {
    const key = JSON.stringify(caption);
    if (key === said) return;
    said = key;
    const buttons = caption.choices.map((choice) => {
      const node = el('button', { class: choice === 'begin' ? 'begin' : 'link', type: 'button' }, LABELS[choice]);
      node.addEventListener('click', () => choose(choice));
      return node;
    });
    captions.replaceChildren(
      ...caption.lines.map((line) => el('p', {}, line)),
      ...(buttons.length > 0 ? [el('p', { class: 'actions' }, ...buttons)] : []),
    );
  };
  const drawFrame = () => {
    const phase = sit.phase();
    say(captionFor(phase, deps.about));
    if (!corner.hidden) showTime();
    const glow = deps.scene === 'darkroom' && phase.phase === 'sitting' ? sit.glow() : null;
    deps.draw(canvas, sit.frame(deps.reduced), glow);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') return;
    const phase = sit.phase().phase;
    if (event.key === 'Enter') {
      if (phase === 'arrival') deps.begin();
      else if (phase === 'streamsUnavailable') sit.enter();
      else if (phase === 'sitting') {
        if (corner.hidden) showCorner();
        else sit.quit();
      }
      return;
    }
    showCorner();
  };
  const onPointer = (event: Event) => {
    if (event.target instanceof Node && corner.contains(event.target)) return;
    showCorner();
  };

  const stopFrames = deps.frames(drawFrame);
  document.addEventListener('keydown', onKey);
  element.addEventListener('pointerdown', onPointer);
  return {
    element,
    destroy() {
      stopFrames();
      hideCorner?.();
      corner.hidden = true;
      document.removeEventListener('keydown', onKey);
      element.removeEventListener('pointerdown', onPointer);
    },
  };
}

/** Frames from the browser, at most 30 a second; they pause on their own in a hidden tab. */
export function browserFrames(draw: () => void): () => void {
  let last = Number.NEGATIVE_INFINITY;
  let id = requestAnimationFrame(function frame(now) {
    if (now - last >= FRAME_MS - 1) {
      last = now;
      draw();
    }
    id = requestAnimationFrame(frame);
  });
  return () => cancelAnimationFrame(id);
}

/** Draws a frame on a canvas sized to its box and the screen's pixels, on the CLI's dark paper. */
export function canvasDrawer(ink: string): ScreenDeps['draw'] {
  return (canvas, strokes, glow) => {
    const context = sizedContext(canvas);
    if (!context) return;
    paintStrokes(context, strokes, { ink, paper: PAPER.dark, develop: null });
    if (glow !== null) paintDot(context, glow, sceneSquare(canvas.width, canvas.height));
  };
}

/** The canvas's 2D context, its size kept to its box at the screen's pixel ratio. */
export function sizedContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return canvas.getContext('2d');
}
```

**Change:** `web/src/style.css`
```diff
diff --git a/web/src/style.css b/web/src/style.css
index 120977d..6f37013 100644
--- a/web/src/style.css
+++ b/web/src/style.css
@@ -478,6 +478,65 @@ button.chip[aria-pressed='true'] {
   margin: 16px 0 8px;
 }
 
+.sit-screen {
+  position: fixed;
+  inset: 0;
+  z-index: 10;
+  background: #12161d;
+  color: #e8e1d5;
+  font-family: var(--ui);
+  touch-action: manipulation;
+  user-select: none;
+}
+
+.sit-canvas {
+  position: absolute;
+  inset: 0;
+  width: 100%;
+  height: 100%;
+}
+
+.sit-captions {
+  position: absolute;
+  left: 0;
+  right: 0;
+  bottom: 6%;
+  padding: 0 16px;
+  text-align: center;
+  color: rgba(232, 225, 213, 0.72);
+  font-size: 14px;
+}
+
+.sit-captions p {
+  margin: 6px 0;
+}
+
+.sit-captions p:first-child {
+  font-family: var(--display);
+  font-size: 22px;
+  color: #e8e1d5;
+}
+
+.sit-captions button.link,
+.sit-corner button.link {
+  color: rgba(232, 225, 213, 0.72);
+}
+
+.sit-captions button.begin {
+  background: #e8e1d5;
+  border-color: #e8e1d5;
+  color: #12161d;
+  margin-right: 12px;
+}
+
+.sit-corner {
+  position: absolute;
+  top: 12px;
+  right: 16px;
+  color: rgba(232, 225, 213, 0.6);
+  font-size: 13px;
+}
+
 .keep-note {
   margin: 16px 0 8px;
   color: var(--quiet);
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/sit-captions.test.ts src/sit-screen.test.ts && npx tsc --noEmit`
Expected: `5 passed` and `11 passed`; `tsc` is silent.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run`
Expected: 300 web tests pass.

```bash
git add web/src/sit-captions.ts web/src/sit-captions.test.ts web/src/sit-screen.ts web/src/sit-screen.test.ts web/src/style.css
git commit -m "Show a sit on a screen of its own: the scene, and almost nothing else

Before the sit, the screen says what the strap is doing in the CLI's
words, and offers Begin at arrival, with a word to touch screens to keep
the page open. While sitting there is only the scene, drawn at up to 30
frames a second; a key or a tap shows the time and \"end the sit\" for
three seconds, and ending takes that second step. Esc stays the
browser's, to leave fullscreen.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 10: End a sit as the CLI does: the reveal, a word, then its page

**Files:**
- Create: `web/src/sit-end.ts`, `web/src/sit-end.test.ts`
- Create: `web/src/sit-flow.ts`, `web/src/sit-flow.test.ts`
- Modify: `web/src/sitting.ts` (`journalKept`), `web/src/real-core.ts` and `web/src/node-fs.d.ts` (loading under jsdom), `web/src/style.css` (the end)

**Interfaces:**
- Consumes: everything from Tasks 2–9; `BrowserStore.keepSit`, `Journals`, `Locks`, `sitLock` (Task 5); `metaLine` (sit.ts), `sitHref` (routes.ts), `PAPER` (theme.ts).
- Produces, from `web/src/sit-end.ts`: `interface RevealDeps`; `playReveal(deps, skipFrom: EventTarget): Promise<void>`; `noteScreen(sealSvg, caption, done: (note: string | null) => void): HTMLElement`; `simulatedEnd(sealSvg, { png(), again() }): HTMLElement`.
- Produces, from `web/src/sit-flow.ts`: `RECORDED_BY = 'pulse 0.1.0 (web)'`; `interface ScreenControl { hold(); release() }`; `interface FlowDeps` (show, clock, keep, journals, locks, screen, bell, frames, drawer, revealPainter, ink, readSession, sealSvg, savePng, saveSession, goTo, newId, reduced, touch, log); `runSit(strap, choices, deps): Promise<void>` (rejects with the strap's problem when it won't start, having let everything go); `canvasRevealPainter(canvas, ink)`; `browserScreen(doc: Document, nav: Navigator): ScreenControl`.
- Produces: `Sit.journalKept(): Promise<void>`.

- [ ] **Step 1: Write the failing tests**

The flow's tests run whole sits through the real core into `fake-indexeddb`, under jsdom, with a stepped clock. A recorded sit is played by the simulator behind a strap that says it is real.

**File:** `web/src/sit-end.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { noteScreen, playReveal, simulatedEnd } from './sit-end';
import { SteppedClock } from './stepped-clock';
import type { RevealFrame, Seal } from './types';

const SEAL = { practice: 'zazen' } as Seal;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g stroke="#c8a87a"></g></svg>';

function reveal(secs: number) {
  const clock = new SteppedClock();
  const asked: number[] = [];
  const painted: RevealFrame[] = [];
  const sit = {
    revealSecs: () => secs,
    reveal: (_seal: Seal, t: number): RevealFrame => {
      asked.push(Number(t.toFixed(2)));
      return { strokes: [], develop: t };
    },
  };
  let done = false;
  const target = new EventTarget();
  void playReveal({ sit, seal: SEAL, clock, reduced: false, frames: (draw) => clock.every(100, draw), paint: (frame) => void painted.push(frame) }, target).then(() => {
    done = true;
  });
  return { clock, asked, painted, target, done: () => done };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

describe('the reveal', () => {
  it('plays the scene’s ending from start to finish, then is done', async () => {
    // #given
    const { clock, asked, done } = reveal(0.35);
    // #when
    clock.advance(0.5);
    await settle();
    // #then
    expect([asked, done()]).toEqual([[0.1, 0.2, 0.3, 0.35], true]);
  });

  it('skips to its end on a key or a tap', async () => {
    // #given
    const { clock, asked, target, done } = reveal(8);
    clock.advance(0.2);
    // #when
    target.dispatchEvent(new Event('pointerdown'));
    await settle();
    // #then
    expect([asked, done()]).toEqual([[0.1, 0.2, 8], true]);
  });

  it('is the finished seal at once when there is nothing to play', async () => {
    // #given
    const { clock, asked, done } = reveal(0);
    // #when
    clock.advance(0.1);
    await settle();
    // #then
    expect([asked, done()]).toEqual([[0], true]);
  });
});

describe('the note', () => {
  it('asks for a word under the seal, and keeps it on Enter', () => {
    // #given
    const notes: (string | null)[] = [];
    const screen = noteScreen(SVG, 'Thursday 17 December 2026 · 6:40 am · zazen · 1 min', (note) => void notes.push(note));
    const field = screen.querySelector('input');
    // #when
    if (field) field.value = '  rain on the roof ';
    field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    // #then
    expect([screen.querySelector('svg') !== null, screen.textContent?.includes('A word about this sit?'), notes]).toEqual([
      true,
      true,
      ['rain on the roof'],
    ]);
  });

  it('keeps no note on Esc, or when the word is blank', () => {
    // #given
    const notes: (string | null)[] = [];
    const escaped = noteScreen(SVG, '', (note) => void notes.push(note));
    const blank = noteScreen(SVG, '', (note) => void notes.push(note));
    // #when
    escaped.querySelector('input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    blank.querySelector('input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    // #then
    expect(notes).toEqual([null, null]);
  });
});

describe('the end of a simulated sit', () => {
  it('says it isn’t kept, and offers its seal and another sit', () => {
    // #given
    const done: string[] = [];
    const screen = simulatedEnd(SVG, { png: () => void done.push('png'), again: () => void done.push('again') });
    // #when
    for (const button of screen.querySelectorAll('button')) button.click();
    // #then
    expect([screen.textContent?.includes('This was a simulated sit; it isn’t kept.'), done]).toEqual([true, ['png', 'again']]);
  });
});
```

**File:** `web/src/sit-flow.test.ts`
```typescript
// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { beforeAll, describe, expect, it } from 'vitest';
import { Bell } from './bell';
import { StrapProblem } from './bluetooth';
import { BrowserStore } from './browser-store';
import type { SitChoices } from './choices';
import { Journals } from './journal';
import { type Locks, sitLock } from './locks';
import { loadRealCore } from './real-core';
import { browserScreen, type FlowDeps, runSit } from './sit-flow';
import { SteppedClock } from './stepped-clock';
import { simulatedStrap, type Strap } from './strap';
import { analysisVersion, readSit, simulator } from './wasm';

const CHOICES: SitChoices = { practice: 'zazen', minutes: 1, scene: 'corona', bell: 'bowl', practices: [] };

function locks(): Locks & { now: Set<string> } {
  const now = new Set<string>();
  return {
    now,
    hold: async (name) => {
      now.add(name);
      return () => now.delete(name);
    },
    held: async () => new Set(now),
  };
}

/** The simulator behind a strap that says it is real, so its sit is journaled and kept. */
function recordedStrap(clock: SteppedClock): Strap {
  return { ...simulatedStrap(simulator(7), clock), simulated: false };
}

async function flow(keepFails = false) {
  const factory = new IDBFactory();
  const store = await BrowserStore.open(factory, { readSit, analysisVersion });
  const journals = await Journals.open(factory);
  const clock = new SteppedClock();
  const held = locks();
  const went: string[] = [];
  const screen: string[] = [];
  const saved: string[] = [];
  const deps: FlowDeps = {
    show: (element) => document.body.replaceChildren(element),
    clock,
    keep: async (session) => {
      if (keepFails) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return store.keepSit(session);
    },
    journals,
    locks: held,
    screen: { hold: () => void screen.push('hold'), release: () => void screen.push('release') },
    bell: (mode) => new Bell(() => null, mode),
    frames: (draw) => clock.every(33, draw),
    drawer: () => () => {},
    revealPainter: () => () => {},
    ink: () => '#c8a87a',
    readSession: (session) => readSit(new TextEncoder().encode(session)),
    sealSvg: () => '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    savePng: () => void saved.push('png'),
    saveSession: (_session, name) => void saved.push(name),
    goTo: (hash) => void went.push(hash),
    newId: () => 'flow-sit',
    reduced: false,
    touch: false,
    log: () => {},
  };
  return { deps, store, journals, clock, held, went, screen, saved };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

async function step(clock: SteppedClock, secs: number, until: () => boolean = () => false): Promise<void> {
  for (let gone = 0; gone < secs && !until(); gone += 0.05) {
    clock.advance(0.05);
    await settle();
  }
}

function click(label: string): void {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent === label);
  if (!button) throw new Error(`no ${label} in ${document.body.textContent}`);
  button.click();
}

function writeNote(note: string): void {
  const field = document.querySelector('input');
  if (!field) throw new Error('no note field');
  field.value = note;
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
}

async function landed(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

beforeAll(loadRealCore);

describe('a sit from strap to keeping', () => {
  it('keeps a recorded sit with its note, lets its journal go, and opens it', async () => {
    // #given
    const { deps, store, journals, clock, held, went, screen } = await flow();
    void runSit(recordedStrap(clock), CHOICES, deps);
    await step(clock, 15, () => document.body.textContent?.includes('Begin') ?? false);
    click('Begin');
    const whileSitting = await held.held();
    // #when
    await step(clock, 75, () => document.querySelector('input') !== null);
    writeNote('rain');
    await landed();
    // #then
    const [kept] = (await store.list()).sits;
    expect([whileSitting.has(sitLock('flow-sit')), held.now.size]).toEqual([true, 0]);
    expect(kept?.seal.caption.note).toBe('rain');
    expect([went, screen, await journals.ids()]).toEqual([[`#/sit/${kept?.file}`], ['hold', 'release'], []]);
  });

  it('plays a simulated sit through its reveal and keeps nothing', async () => {
    // #given
    const { deps, store, journals, clock, saved, held } = await flow();
    void runSit(simulatedStrap(simulator(7), clock), CHOICES, deps);
    await step(clock, 15, () => document.body.textContent?.includes('Begin') ?? false);
    click('Begin');
    // #when
    await step(clock, 75, () => document.body.textContent?.includes('isn’t kept') ?? false);
    click('seal as PNG');
    await landed();
    // #then
    expect(document.body.textContent).toContain('This was a simulated sit; it isn’t kept.');
    expect([(await store.list()).sits, await journals.ids(), saved, held.now.size]).toEqual([[], [], ['png'], 0]);
  });

  it('goes back to Begin a sit when stopped before it begins', async () => {
    // #given
    const { deps, clock, went, held } = await flow();
    void runSit(recordedStrap(clock), CHOICES, deps);
    await step(clock, 2);
    // #when
    click('Stop');
    await settle();
    // #then
    expect([went, held.now.size]).toEqual([['#/begin'], 0]);
  });

  it('lets the strap, the lock and the screen go when the strap won’t start, and says why', async () => {
    // #given
    const { deps, clock, held } = await flow();
    const strap = recordedStrap(clock);
    let closed = false;
    const refusing: Strap = {
      ...strap,
      start: async () => {
        throw new StrapProblem('Couldn’t connect to Polar H10 A1B2C3D4 (GATT operation failed for unknown reason.).');
      },
      close: () => {
        closed = true;
        strap.close();
      },
    };
    // #when
    const said = await runSit(refusing, CHOICES, deps).then(
      () => 'it ran',
      (err: Error) => err.message,
    );
    clock.advance(1);
    // #then
    expect([said, held.now.size, closed]).toEqual([
      'Couldn’t connect to Polar H10 A1B2C3D4 (GATT operation failed for unknown reason.).',
      0,
      true,
    ]);
  });

  it('downloads a sit the browser won’t keep, and keeps its journal to recover', async () => {
    // #given
    const { deps, journals, clock, saved } = await flow(true);
    void runSit(recordedStrap(clock), CHOICES, deps);
    await step(clock, 15, () => document.body.textContent?.includes('Begin') ?? false);
    click('Begin');
    await step(clock, 75, () => document.querySelector('input') !== null);
    // #when
    writeNote('');
    await landed();
    // #then
    expect(saved).toEqual([expect.stringMatching(/^2026-12-17_0640_zazen\.pulse\.json$/)]);
    expect(await journals.ids()).toEqual(['flow-sit']);
    expect(document.body.textContent).toContain('It was downloaded as');
  });
});

describe('the screen during a sit', () => {
  it('takes the wake lock again whenever the page shows again, and lets it and fullscreen go at the end', async () => {
    // #given
    const taken: string[] = [];
    let visibility = 'visible';
    let fullscreen: object | null = null;
    const page = Object.assign(new EventTarget(), {
      documentElement: {
        requestFullscreen: async () => {
          taken.push('fullscreen');
          fullscreen = {};
        },
      },
      exitFullscreen: async () => {
        taken.push('fullscreen ends');
        fullscreen = null;
      },
    });
    Object.defineProperty(page, 'visibilityState', { get: () => visibility });
    Object.defineProperty(page, 'fullscreenElement', { get: () => fullscreen });
    const nav = {
      wakeLock: {
        request: async () => {
          taken.push('wake lock');
          return { release: async () => void taken.push('wake lock ends') };
        },
      },
    };
    const shown = (state: string) => {
      visibility = state;
      page.dispatchEvent(new Event('visibilitychange'));
    };
    const screen = browserScreen(page as unknown as Document, nav as unknown as Navigator);
    // #when
    screen.hold();
    await settle();
    shown('hidden');
    shown('visible');
    await settle();
    screen.release();
    shown('hidden');
    shown('visible');
    await settle();
    // #then
    expect(taken).toEqual(['fullscreen', 'wake lock', 'wake lock', 'wake lock ends', 'fullscreen ends']);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/sit-end.test.ts src/sit-flow.test.ts`
Expected: both suites fail: `Cannot find module './sit-end'` and `Cannot find module './sit-flow'`.

- [ ] **Step 3: Load the WASM under jsdom, and let a sit say when its journal is kept**

Under jsdom, `import.meta.url` is `http://localhost/…`, so the helper reads the `.wasm` by a path relative to the working folder unless the URL is a file URL. The journal must not be removed while its last flush is still on its way, or that flush would write a fresh chunk after it.

**Change:** `web/src/node-fs.d.ts`
```diff
diff --git a/web/src/node-fs.d.ts b/web/src/node-fs.d.ts
index 240aef4..6f39f7e 100644
--- a/web/src/node-fs.d.ts
+++ b/web/src/node-fs.d.ts
@@ -1,5 +1,5 @@
 // The web tests read the built WASM from disk through Node, the one Node API
 // they use; the app itself never imports it.
 declare module 'node:fs' {
-  export function readFileSync(path: URL): Uint8Array<ArrayBuffer>;
+  export function readFileSync(path: string): Uint8Array<ArrayBuffer>;
 }
```

**Change:** `web/src/real-core.ts`
```diff
diff --git a/web/src/real-core.ts b/web/src/real-core.ts
index 42ca336..5119733 100644
--- a/web/src/real-core.ts
+++ b/web/src/real-core.ts
@@ -3,9 +3,15 @@ import { initSync } from './wasm/pulse_wasm.js';
 
 let loaded = false;
 
-/** Loads the built WASM for tests that run the real core; `npm run build:wasm` makes it. */
+/**
+ * Loads the built WASM for tests that run the real core; `npm run build:wasm`
+ * makes it. Under jsdom a module's URL is served from the web folder, where
+ * the tests run, rather than being a file URL.
+ */
 export function loadRealCore(): void {
   if (loaded) return;
-  initSync({ module: readFileSync(new URL('./wasm/pulse_wasm_bg.wasm', import.meta.url)) });
+  const url = new URL('./wasm/pulse_wasm_bg.wasm', import.meta.url);
+  const path = decodeURIComponent(url.pathname);
+  initSync({ module: readFileSync(url.protocol === 'file:' ? path : `.${path}`) });
   loaded = true;
 }
```

**Change:** `web/src/sitting.ts`
```diff
diff --git a/web/src/sitting.ts b/web/src/sitting.ts
index 05ae68b..2e8fc35 100644
--- a/web/src/sitting.ts
+++ b/web/src/sitting.ts
@@ -34,6 +34,7 @@ export class Sit {
   private lastFlush = 0;
   private endedAt: string | null = null;
   private over = false;
+  private journaled: Promise<void> = Promise.resolve();
 
   constructor(private readonly deps: SitDeps) {
     this.ended = new Promise((resolve) => {
@@ -95,6 +96,11 @@ export class Sit {
     return this.deps.core.reveal(seal, t, reduced);
   }
 
+  /** Resolves once every journal line so far is kept, as it must be before the journal is let go. */
+  journalKept(): Promise<void> {
+    return this.journaled;
+  }
+
   /** Frees the core once the page is done with the sit. */
   release(): void {
     this.deps.core.release();
@@ -136,8 +142,9 @@ export class Sit {
   }
 
   private flush(): void {
-    this.lastFlush = this.deps.clock.now();
-    this.deps.journal?.flush().catch((err: unknown) => this.deps.log(`couldn’t keep the journal: ${err}`));
+    const { journal, clock, log } = this.deps;
+    this.lastFlush = clock.now();
+    if (journal) this.journaled = journal.flush().catch((err: unknown) => log(`couldn’t keep the journal: ${err}`));
   }
 
   private close(end: SitEnd): void {
```

- [ ] **Step 4: Write the end and the flow**

A recorded sit holds its lock from the start and keeps its journal until the sit is kept and every chunk has landed. A strap that won't start sending lets the screen, the strap, the core and the lock go before its problem is thrown. The wake lock is taken again each time the page shows again, since the browser drops it when the page hides.

**File:** `web/src/sit-end.ts`
```typescript
import type { Clock } from './clock';
import { el, picture } from './dom';
import type { RevealFrame, Seal } from './types';

export interface RevealDeps {
  sit: { revealSecs(reduced: boolean): number; reveal(seal: Seal, t: number, reduced: boolean): RevealFrame };
  seal: Seal;
  clock: Clock;
  reduced: boolean;
  frames: (draw: () => void) => () => void;
  paint: (frame: RevealFrame) => void;
}

/**
 * Plays the scene's ending into the finished sit's seal; a key or a tap on
 * `skipFrom` skips to its end. Resolves once the seal is drawn whole.
 */
export function playReveal(deps: RevealDeps, skipFrom: EventTarget): Promise<void> {
  const { sit, seal, clock, reduced } = deps;
  const total = sit.revealSecs(reduced);
  const start = clock.now();
  return new Promise((resolve) => {
    let stop = () => {};
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      deps.paint(sit.reveal(seal, total, reduced));
      stop();
      skipFrom.removeEventListener('keydown', finish);
      skipFrom.removeEventListener('pointerdown', finish);
      resolve();
    };
    skipFrom.addEventListener('keydown', finish);
    skipFrom.addEventListener('pointerdown', finish);
    stop = deps.frames(() => {
      const t = Math.min(clock.now() - start, total);
      if (t >= total) finish();
      else deps.paint(sit.reveal(seal, t, reduced));
    });
  });
}

/** The finished sit's seal and caption, and "A word about this sit?": Enter keeps the word, Esc keeps none. */
export function noteScreen(sealSvg: string, caption: string, done: (note: string | null) => void): HTMLElement {
  const field = el('input', { type: 'text', class: 'note-field', 'aria-label': 'A word about this sit' });
  let answered = false;
  const answer = (note: string | null) => {
    if (answered) return;
    answered = true;
    done(note);
  };
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') answer(field.value.trim() || null);
    else if (event.key === 'Escape') answer(null);
  });
  return el(
    'div',
    { class: 'sit-screen sit-end' },
    picture(sealSvg, 'end-seal'),
    el('p', { class: 'end-caption' }, caption),
    el('p', {}, 'A word about this sit?'),
    field,
    el('p', { class: 'small' }, 'Enter to save · Esc to skip'),
  );
}

/** How a simulated sit ends: not kept, with its seal to keep as a picture, and another sit. */
export function simulatedEnd(sealSvg: string, actions: { png(): void; again(): void }): HTMLElement {
  const png = el('button', { class: 'link', type: 'button' }, 'seal as PNG');
  png.addEventListener('click', actions.png);
  const again = el('button', { class: 'begin', type: 'button' }, 'Begin a sit');
  again.addEventListener('click', actions.again);
  return el(
    'div',
    { class: 'sit-screen sit-end' },
    picture(sealSvg, 'end-seal'),
    el('p', {}, 'This was a simulated sit; it isn’t kept.'),
    el('p', { class: 'actions' }, png, ' ', again),
  );
}
```

**File:** `web/src/sit-flow.ts`
```typescript
import type { Bell, BellMode } from './bell';
import type { SitChoices } from './choices';
import type { Clock } from './clock';
import { el } from './dom';
import type { Journals } from './journal';
import { type Locks, sitLock } from './locks';
import { paintStrokes } from './painter';
import { sitHref } from './routes';
import { metaLine } from './sit';
import { noteScreen, playReveal, simulatedEnd } from './sit-end';
import { type ScreenDeps, sitScreen, sizedContext } from './sit-screen';
import { Sit } from './sitting';
import type { Strap } from './strap';
import { PAPER } from './theme';
import type { ReadSit, RevealFrame, Seal, SitSetup } from './types';
import { liveSit } from './wasm';

export const RECORDED_BY = 'pulse 0.1.0 (web)';

/** Fullscreen and a screen wake lock, held from Begin until the reveal ends. */
export interface ScreenControl {
  hold(): void;
  release(): void;
}

export interface FlowDeps {
  /** Puts `element` on the page in place of what is there. */
  show(element: HTMLElement): void;
  clock: Clock;
  /** Keeps a session in this browser; its name, or nothing when it was already kept. */
  keep(session: string): Promise<string | null>;
  journals: Journals;
  locks: Locks;
  screen: ScreenControl;
  bell(mode: BellMode): Bell;
  frames: ScreenDeps['frames'];
  drawer(ink: string): ScreenDeps['draw'];
  revealPainter(canvas: HTMLCanvasElement, ink: string): (frame: RevealFrame) => void;
  ink(practice: string): string;
  readSession(session: string): ReadSit;
  sealSvg(seal: Seal): string;
  savePng(seal: Seal): void;
  saveSession(session: string, name: string): void;
  goTo(hash: string): void;
  newId(): string;
  reduced: boolean;
  touch: boolean;
  log(message: string): void;
}

/**
 * A sit from a connected strap to its keeping: the sit screen, the reveal,
 * the note, then the new sit's own page. A recorded sit holds its lock and
 * keeps its journal until it is kept; if the browser won't keep it, it is
 * downloaded and its journal stays to recover. A simulated sit keeps nothing.
 * A strap that won't start sending lets everything go, and its problem is thrown.
 */
export async function runSit(strap: Strap, choices: SitChoices, deps: FlowDeps): Promise<void> {
  const id = deps.newId();
  const setup: SitSetup = {
    id,
    practice: choices.practice,
    minutes: choices.minutes,
    scene: choices.scene,
    hasPmd: strap.hasPmd,
    recordedBy: RECORDED_BY,
    deviceName: strap.name,
    firmware: strap.firmware,
  };
  const release = strap.simulated ? () => {} : await deps.locks.hold(sitLock(id));
  const bell = deps.bell(choices.bell);
  const ink = deps.ink(choices.practice);
  const sit = new Sit({
    core: liveSit(setup),
    strap,
    clock: deps.clock,
    journal: strap.simulated ? null : deps.journals.writer(id),
    bell: () => bell.ring(),
    log: deps.log,
  });
  const view = sitScreen({
    sit,
    clock: deps.clock,
    about: { practice: choices.practice, minutes: choices.minutes, simulated: strap.simulated, touch: deps.touch },
    scene: choices.scene,
    reduced: deps.reduced,
    frames: deps.frames,
    draw: deps.drawer(ink),
    begin: () => {
      bell.unlock();
      deps.screen.hold();
      sit.enter();
    },
    stop: () => sit.quit(),
  });
  deps.show(view.element);
  try {
    await sit.start();
  } catch (err) {
    view.destroy();
    strap.close();
    sit.release();
    release();
    throw err;
  }
  const end = await sit.ended;
  view.destroy();
  if (end.kind === 'stopped') {
    release();
    deps.screen.release();
    sit.release();
    deps.goTo('#/begin');
    return;
  }

  const read = deps.readSession(sit.session(null));
  const canvas = view.element.querySelector('canvas');
  const paint = canvas ? deps.revealPainter(canvas, ink) : () => {};
  await playReveal({ sit, seal: read.seal, clock: deps.clock, reduced: deps.reduced, frames: deps.frames, paint }, document);
  deps.screen.release();

  if (strap.simulated) {
    sit.release();
    deps.show(simulatedEnd(deps.sealSvg(read.seal), { png: () => deps.savePng(read.seal), again: () => deps.goTo('#/begin') }));
    return;
  }

  const caption = metaLine(read.summary.startedAt, read.summary.practice, read.summary.durationSecs);
  await new Promise<void>((resolve) => {
    const note = noteScreen(deps.sealSvg(read.seal), caption, async (written) => {
      const session = sit.session(written);
      sit.release();
      try {
        const kept = await deps.keep(session);
        await sit.journalKept();
        await deps.journals.remove(id);
        release();
        deps.goTo(kept ? sitHref(kept) : '#/');
      } catch (err) {
        release();
        deps.saveSession(session, read.name);
        deps.show(couldntKeep(err, read.name));
      }
      resolve();
    });
    deps.show(note);
    note.querySelector('input')?.focus();
  });
}

function couldntKeep(err: unknown, name: string): HTMLElement {
  const reason = err instanceof Error || err instanceof DOMException ? err.message : String(err);
  return el(
    'div',
    { class: 'home' },
    el(
      'p',
      { class: 'notice' },
      `This browser couldn’t keep the sit (${reason}). It was downloaded as ${name}, and will be offered again on your next visit.`,
    ),
    el('a', { class: 'back', href: '#/' }, '← all sits'),
  );
}

/** Draws reveal frames on the sit screen's canvas, a darkroom print developing as it goes. */
export function canvasRevealPainter(canvas: HTMLCanvasElement, ink: string): (frame: RevealFrame) => void {
  return (frame) => {
    const context = sizedContext(canvas);
    if (context) paintStrokes(context, frame.strokes, { ink, paper: PAPER.dark, develop: frame.develop });
  };
}

/** The browser's fullscreen and wake lock, the lock taken again whenever the page shows again. */
export function browserScreen(doc: Document, nav: Navigator): ScreenControl {
  let wanted = false;
  let lock: WakeLockSentinel | null = null;
  const take = async () => {
    try {
      lock = (await nav.wakeLock?.request('screen')) ?? null;
    } catch {
      lock = null;
    }
  };
  const shown = () => {
    if (wanted && doc.visibilityState === 'visible') void take();
  };
  return {
    hold() {
      wanted = true;
      doc.addEventListener('visibilitychange', shown);
      void doc.documentElement.requestFullscreen?.().catch(() => undefined);
      void take();
    },
    release() {
      wanted = false;
      doc.removeEventListener('visibilitychange', shown);
      void lock?.release().catch(() => undefined);
      lock = null;
      if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => undefined);
    },
  };
}
```

**Change:** `web/src/style.css`
```diff
diff --git a/web/src/style.css b/web/src/style.css
index 6f37013..903e101 100644
--- a/web/src/style.css
+++ b/web/src/style.css
@@ -537,6 +537,59 @@ button.chip[aria-pressed='true'] {
   font-size: 13px;
 }
 
+.sit-end {
+  display: flex;
+  flex-direction: column;
+  align-items: center;
+  justify-content: center;
+  gap: 4px;
+  padding: 16px;
+  text-align: center;
+  user-select: text;
+}
+
+.end-seal {
+  width: min(60vmin, 420px);
+}
+
+.end-caption {
+  color: rgba(232, 225, 213, 0.72);
+  font-size: 13px;
+  letter-spacing: 0.04em;
+}
+
+.sit-end p {
+  margin: 6px 0;
+}
+
+.sit-end .small {
+  color: rgba(232, 225, 213, 0.55);
+  font-size: 12px;
+}
+
+.note-field {
+  background: transparent;
+  border: none;
+  border-bottom: 1px solid rgba(232, 225, 213, 0.5);
+  color: #e8e1d5;
+  font: inherit;
+  font-family: var(--display);
+  font-size: 20px;
+  outline: none;
+  text-align: center;
+  width: min(80vw, 420px);
+}
+
+.sit-end button.link {
+  color: rgba(232, 225, 213, 0.72);
+}
+
+.sit-end button.begin {
+  background: #e8e1d5;
+  border-color: #e8e1d5;
+  color: #12161d;
+}
+
 .keep-note {
   margin: 16px 0 8px;
   color: var(--quiet);
```

- [ ] **Step 5: Run them and watch them pass**

Run: `cd web && npx vitest run src/sit-end.test.ts src/sit-flow.test.ts && npx tsc --noEmit`
Expected: `6 passed` and `6 passed`; `tsc` is silent.

- [ ] **Step 6: Check and commit**

Run: `cd web && npx vitest run`
Expected: 312 web tests pass.

```bash
git add web/src/sit-end.ts web/src/sit-end.test.ts web/src/sit-flow.ts web/src/sit-flow.test.ts web/src/sitting.ts web/src/real-core.ts web/src/node-fs.d.ts web/src/style.css
git commit -m "End a sit as the CLI does: the reveal, a word, then its page

After the closing bell the scene plays its ending into the seal (a key
or tap skips it), fullscreen and the wake lock end, and \"A word about
this sit?\" takes a note. The sit is kept with it, its journal goes only
once every chunk is kept, and its own page opens. A sit the browser
won't keep is downloaded and its journal stays to recover; a simulated
sit says it isn't kept, with its seal as a PNG. A strap that won't
start lets everything go. The test helper loads the WASM under jsdom
too.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 11: Wire recording into the page: Begin a sit, the sit, recovery

**Files:**
- Create: `web/src/recovery-notes.ts`, `web/src/recovery-notes.test.ts`
- Modify: `web/src/routes.ts`, `web/src/routes.test.ts` (`#/begin`)
- Modify: `web/src/sit.ts`, `web/src/sit.test.ts` (`dayName`)
- Modify: `web/src/first-visit.ts`, `web/src/first-visit.test.ts` (Begin a sit)
- Modify: `web/src/begin.ts`, `web/src/begin.test.ts` (a problem, with Try again)
- Modify: `web/src/main.ts`, `web/src/style.css`

**Interfaces:**
- Consumes: everything above.
- Produces, from `web/src/recovery-notes.ts`: `interface RecoveryActions { recover(found); discard(id) }`; `recoveryNotes(unfinished, actions): HTMLElement | null`; `recoveredText(summary): string`.
- Produces: the route `{ page: 'begin' }` for `#/begin` and `BEGIN_HREF`; `dayName(startedAt): string`; `beginPage(…, problem: string | null)`.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/recovery-notes.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { recoveredText, recoveryNotes } from './recovery-notes';
import type { Unfinished } from './recovery';

const SUMMARY = { id: 'cut-short', startedAt: '2026-12-17T06:40:00+09:00', practice: 'zazen', lastAt: 412 };
const FOUND: Unfinished = { id: 'cut-short', text: '…', summary: SUMMARY };
const BROKEN: Unfinished = { id: 'broken', problem: 'the journal is empty' };

describe('notes about unfinished sits', () => {
  it('say nothing when there are none', () => {
    // #given
    const none: Unfinished[] = [];
    // #when
    const notes = recoveryNotes(none, { recover: () => {}, discard: () => {} });
    // #then
    expect(notes).toBeNull();
  });

  it('name each sit cut short, with Recover it and Discard', () => {
    // #given
    const done: string[] = [];
    const notes = recoveryNotes([FOUND, BROKEN], {
      recover: (found) => void done.push(`recover ${found.id}`),
      discard: (id) => void done.push(`discard ${id}`),
    });
    // #when
    for (const button of notes?.querySelectorAll('button') ?? []) button.click();
    // #then
    expect([...(notes?.querySelectorAll('p') ?? [])].map((p) => p.textContent)).toEqual([
      'An unfinished zazen sit from Thursday 17 December, 6:40 am. Recover it · Discard',
      'An unfinished sit couldn’t be read (the journal is empty). Discard',
    ]);
    expect(done).toEqual(['recover cut-short', 'discard cut-short', 'discard broken']);
  });

  it('say which sit came back', () => {
    // #given
    const summary = SUMMARY;
    // #when
    const said = recoveredText(summary);
    // #then
    expect(said).toBe('Recovered the zazen sit from 6:40 am.');
  });
});
```

**Change:** `web/src/routes.test.ts`
```diff
diff --git a/web/src/routes.test.ts b/web/src/routes.test.ts
index bf0be03..0f484bd 100644
--- a/web/src/routes.test.ts
+++ b/web/src/routes.test.ts
@@ -1,5 +1,5 @@
 import { describe, expect, it } from 'vitest';
-import { parseRoute, practiceHref, sitHref } from './routes';
+import { BEGIN_HREF, parseRoute, practiceHref, sitHref } from './routes';
 
 describe('routes', () => {
   it('opens on the wall', () => {
@@ -27,6 +27,15 @@ describe('routes', () => {
     expect(routes).toEqual(names.map((name) => ({ page: 'practice', name })));
   });
 
+  it('opens Begin a sit', () => {
+    // #given
+    const hash = BEGIN_HREF;
+    // #when
+    const route = parseRoute(hash);
+    // #then
+    expect([hash, route]).toEqual(['#/begin', { page: 'begin' }]);
+  });
+
   it('treats a broken practice link as the wall', () => {
     // #given
     const broken = ['#/practice/%E0%A4%A', '#/practice/'];
```

**Change:** `web/src/sit.test.ts`
```diff
diff --git a/web/src/sit.test.ts b/web/src/sit.test.ts
index c79686b..de9f30a 100644
--- a/web/src/sit.test.ts
+++ b/web/src/sit.test.ts
@@ -1,5 +1,5 @@
 import { describe, expect, it } from 'vitest';
-import { metaLine } from './sit';
+import { dayName, metaLine } from './sit';
 
 describe('the sit page', () => {
   it('says when, what, and how long in the sit’s own local time', () => {
@@ -10,4 +10,13 @@ describe('the sit page', () => {
       'Wednesday 16 December 2026 · 9:10 pm · metta · <1 min',
     );
   });
+
+  it('names a sit’s day in its own local time', () => {
+    // #given
+    const starts = ['2026-12-17T06:40:00+09:00', '2026-12-31T23:50:00-08:00'];
+    // #when
+    const days = starts.map(dayName);
+    // #then
+    expect(days).toEqual(['Thursday 17 December', 'Thursday 31 December']);
+  });
 });
```

**Change:** `web/src/first-visit.test.ts`
```diff
diff --git a/web/src/first-visit.test.ts b/web/src/first-visit.test.ts
index cc11858..adf6f74 100644
--- a/web/src/first-visit.test.ts
+++ b/web/src/first-visit.test.ts
@@ -24,10 +24,12 @@ describe('the first visit', () => {
     expect(page.querySelector('h1')?.textContent).toBe('Every sit leaves a seal.');
     expect(paragraphs).toEqual([
       'pulse listens to a Polar H10 strap while you meditate, then draws what your heart and breath did. Nothing is scored and nothing is better than anything else.',
-      'Import sits',
+      'Begin a sitImport sits',
+      'Recording needs a Polar H10 and Chrome or Edge.',
       'Recording in your terminal? Bring your sits here with pulse export.',
       'Your sits stay in this browser; nothing is uploaded.',
     ]);
+    expect(page.querySelector('a.begin')?.getAttribute('href')).toBe('#/begin');
     expect(page.querySelector('code')?.textContent).toBe('pulse export');
   });
```

**Change:** `web/src/begin.test.ts`
```diff
diff --git a/web/src/begin.test.ts b/web/src/begin.test.ts
index 0698990..01eb8f1 100644
--- a/web/src/begin.test.ts
+++ b/web/src/begin.test.ts
@@ -1,16 +1,22 @@
 // @vitest-environment jsdom
 import { describe, expect, it } from 'vitest';
-import { beginPage } from './begin';
+import { beginLink, beginPage } from './begin';
 import { DEFAULT_CHOICES, type SitChoices } from './choices';
 
 const LAST: SitChoices = { practice: 'zazen', minutes: 20, scene: 'corona', bell: 'bowl', practices: [] };
 
-function page(choices: SitChoices, first = false, state: 'ready' | 'missing' | 'off' = 'ready') {
+function page(choices: SitChoices, first = false, state: 'ready' | 'missing' | 'off' = 'ready', problem: string | null = null) {
   const started: [string, SitChoices][] = [];
-  const element = beginPage(choices, first, state, {
-    connect: (made) => void started.push(['connect', made]),
-    simulate: (made) => void started.push(['simulate', made]),
-  });
+  const element = beginPage(
+    choices,
+    first,
+    state,
+    {
+      connect: (made) => void started.push(['connect', made]),
+      simulate: (made) => void started.push(['simulate', made]),
+    },
+    problem,
+  );
   const click = (text: string) => {
     const button = [...element.querySelectorAll('button')].find((b) => b.textContent === text);
     if (!button) throw new Error(`no button ${text}`);
@@ -134,4 +140,25 @@ describe('Begin a sit', () => {
     expect(text('.begin-note')).toBe('Bluetooth is off or missing on this device.');
     expect(buttons).not.toContain('Connect the strap');
   });
+
+  it('says why the strap didn’t connect, and offers to try again', () => {
+    // #given
+    const problem = 'That device doesn’t send heart rate.';
+    const { click, started, text } = page(LAST, false, 'ready', problem);
+    // #when
+    click('Try again');
+    // #then
+    expect([text('.begin-problem'), started]).toEqual([problem, [['connect', LAST]]]);
+  });
+});
+
+describe('the way to Begin a sit', () => {
+  it('is a link to the begin page', () => {
+    // #given
+    const link = beginLink();
+    // #when
+    const shown = [link.tagName, link.getAttribute('href'), link.textContent];
+    // #then
+    expect(shown).toEqual(['A', '#/begin', 'Begin a sit']);
+  });
 });
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/recovery-notes.test.ts src/routes.test.ts src/sit.test.ts src/first-visit.test.ts src/begin.test.ts`
Expected: `recovery-notes.test.ts` fails with `Cannot find module './recovery-notes'`; the new tests in the other four fail.

- [ ] **Step 3: Write the notes, the route, the day's name, the first visit's way in and the problem**

**File:** `web/src/recovery-notes.ts`
```typescript
import { el } from './dom';
import type { Unfinished } from './recovery';
import { dayName } from './sit';
import type { JournalSummary } from './types';
import { clockTime } from './wall';

type Found = Extract<Unfinished, { summary: JournalSummary }>;

export interface RecoveryActions {
  recover(found: Found): void;
  discard(id: string): void;
}

/** A note above the wall for each sit cut short: Recover it or Discard; nothing when there are none. */
export function recoveryNotes(unfinished: Unfinished[], actions: RecoveryActions): HTMLElement | null {
  if (unfinished.length === 0) return null;
  return el(
    'section',
    { class: 'recovery' },
    ...unfinished.map((found) => {
      const discard = button('Discard', () => actions.discard(found.id));
      if (!('summary' in found)) {
        return el('p', {}, `An unfinished sit couldn’t be read (${found.problem}). `, discard);
      }
      const { practice, startedAt } = found.summary;
      return el(
        'p',
        {},
        `An unfinished ${practice} sit from ${dayName(startedAt)}, ${clockTime(startedAt)}. `,
        button('Recover it', () => actions.recover(found)),
        ' · ',
        discard,
      );
    }),
  );
}

/** "Recovered the zazen sit from 6:40 am." */
export function recoveredText(summary: JournalSummary): string {
  return `Recovered the ${summary.practice} sit from ${clockTime(summary.startedAt)}.`;
}

function button(label: string, run: () => void): HTMLButtonElement {
  const node = el('button', { class: 'link', type: 'button' }, label);
  node.addEventListener('click', run);
  return node;
}
```

**Change:** `web/src/routes.ts`
```diff
diff --git a/web/src/routes.ts b/web/src/routes.ts
index 773e94b..4cfa0ae 100644
--- a/web/src/routes.ts
+++ b/web/src/routes.ts
@@ -1,9 +1,11 @@
-export type Route = { page: 'wall' } | { page: 'sit'; file: string } | { page: 'practice'; name: string };
+export type Route = { page: 'wall' } | { page: 'begin' } | { page: 'sit'; file: string } | { page: 'practice'; name: string };
 
+export const BEGIN_HREF = '#/begin';
 const SIT = '#/sit/';
 const PRACTICE = '#/practice/';
 
 export function parseRoute(hash: string): Route {
+  if (hash === BEGIN_HREF) return { page: 'begin' };
   const sit = named(hash, SIT);
   if (sit) return { page: 'sit', file: sit };
   const practice = named(hash, PRACTICE);
```

**Change:** `web/src/sit.ts`
```diff
diff --git a/web/src/sit.ts b/web/src/sit.ts
index 6ca6ed5..d901c58 100644
--- a/web/src/sit.ts
+++ b/web/src/sit.ts
@@ -26,10 +26,15 @@ const SVG = 'http://www.w3.org/2000/svg';
 
 /** "Thursday 17 December 2026 · 6:40 am · zazen · 20 min", in the sit's own local time. */
 export function metaLine(startedAt: string, practice: string, durationSecs: number): string {
+  const date = `${dayName(startedAt)} ${startedAt.slice(0, 4)}`;
+  return `${date} · ${clockTime(startedAt)} · ${practice} · ${lengthText(durationSecs)}`;
+}
+
+/** "Thursday 17 December", the sit's day in its own local time. */
+export function dayName(startedAt: string): string {
   const [year, month, day] = startedAt.slice(0, 10).split('-').map(Number) as [number, number, number];
   const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
-  const date = `${weekday} ${day} ${MONTHS[month - 1]} ${year}`;
-  return `${date} · ${clockTime(startedAt)} · ${practice} · ${lengthText(durationSecs)}`;
+  return `${weekday} ${day} ${MONTHS[month - 1]}`;
 }
 
 export interface SitLook {
```

**Change:** `web/src/first-visit.ts`
```diff
diff --git a/web/src/first-visit.ts b/web/src/first-visit.ts
index 9493469..388ff42 100644
--- a/web/src/first-visit.ts
+++ b/web/src/first-visit.ts
@@ -1,3 +1,4 @@
+import { beginLink } from './begin';
 import { el, picture, prose } from './dom';
 import { EVERY_MARK, keyLines, sealKey } from './key';
 import { importButton } from './transfer';
@@ -21,7 +22,8 @@ export function firstVisit(sealSvg: string, onImport: (files: File[]) => void):
       'pulse listens to a Polar H10 strap while you meditate, then draws what your heart and breath did. Nothing is scored and nothing is better than anything else.',
     ),
     sealKey(keyLines(EVERY_MARK), 'How to read a seal'),
-    el('p', { class: 'actions' }, ...importButton('Import sits', 'begin', onImport)),
+    el('p', { class: 'actions' }, beginLink(), ...importButton('Import sits', 'begin quiet', onImport)),
+    el('p', { class: 'small' }, 'Recording needs a Polar H10 and Chrome or Edge.'),
     el('p', {}, ...prose('Recording in your terminal? Bring your sits here with `pulse export`.')),
     el('p', { class: 'small' }, 'Your sits stay in this browser; nothing is uploaded.'),
   );
```

**Change:** `web/src/begin.ts`
```diff
diff --git a/web/src/begin.ts b/web/src/begin.ts
index 8d3f3e5..8cc5442 100644
--- a/web/src/begin.ts
+++ b/web/src/begin.ts
@@ -1,6 +1,7 @@
 import type { BluetoothState } from './bluetooth';
 import { BELLS, LENGTHS, lengthText, minutesOf, PRACTICES, SCENES, type SitChoices } from './choices';
 import { el } from './dom';
+import { BEGIN_HREF } from './routes';
 
 const OTHER = 'other…';
 const HINT =
@@ -18,7 +19,13 @@ export interface BeginActions {
  * Begin a sit: your last sit as one line, with every choice a "change" away
  * (open from the start the very first time), then the strap or a simulated one.
  */
-export function beginPage(initial: SitChoices, first: boolean, state: BluetoothState, actions: BeginActions): HTMLElement {
+export function beginPage(
+  initial: SitChoices,
+  first: boolean,
+  state: BluetoothState,
+  actions: BeginActions,
+  problem: string | null = null,
+): HTMLElement {
   const choices: SitChoices = { ...initial, practices: [...initial.practices] };
   const line = el('p', { class: 'begin-line' });
   const more = el('p', { class: 'begin-more' });
@@ -98,12 +105,13 @@ export function beginPage(initial: SitChoices, first: boolean, state: BluetoothS
   }
 
   const ways: Node[] = [];
+  if (problem !== null) ways.push(el('p', { class: 'begin-problem' }, problem));
   if (state === 'ready') {
     ways.push(
       el(
         'p',
         { class: 'actions' },
-        button('Connect the strap', 'begin', () => actions.connect(withOwnPractice(choices))),
+        button(problem === null ? 'Connect the strap' : 'Try again', 'begin', () => actions.connect(withOwnPractice(choices))),
       ),
     );
   } else {
@@ -133,3 +141,8 @@ function button(label: string, className: string, run: () => void): HTMLButtonEl
   node.addEventListener('click', run);
   return node;
 }
+
+/** "Begin a sit", the way from the home page and the first visit. */
+export function beginLink(): HTMLAnchorElement {
+  return el('a', { class: 'begin', href: BEGIN_HREF }, 'Begin a sit');
+}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/recovery-notes.test.ts src/routes.test.ts src/sit.test.ts src/first-visit.test.ts src/begin.test.ts && npx tsc --noEmit`
Expected: `3`, `6`, `2`, `3` and `11 passed`; `tsc` is silent.

- [ ] **Step 5: Wire it into the page**

`main.ts` is the page's composition root and has no unit tests; Task 12 checks it by eye against the built site. With the browser store, the home page and the first visit get Begin a sit, and the home page and Begin a sit get the notes for sits cut short (a tab reopened after a crash comes back to Begin a sit). Connect opens the picker on the click; a strap that fails, before or after connecting, goes back to Begin a sit with its problem. While a sit is on the screen, the page draws nothing else. One audio context serves every sit's bell.

**Change:** `web/src/main.ts`
```diff
diff --git a/web/src/main.ts b/web/src/main.ts
index fa1d99f..69b5a68 100644
--- a/web/src/main.ts
+++ b/web/src/main.ts
@@ -4,22 +4,34 @@ import '@fontsource/lato/400.css';
 import '@fontsource/lato/700.css';
 import './style.css';
 
+import { beginLink, beginPage } from './begin';
+import { type AudioLike, Bell } from './bell';
+import { bluetoothOf, bluetoothState, connectStrap } from './bluetooth';
 import { BrowserStore } from './browser-store';
+import { readChoices, type SitChoices, saveChoices } from './choices';
+import { browserClock } from './clock';
 import { colophon } from './colophon';
 import { el, prose } from './dom';
 import { downloadName, type Kind, saveFile, sealPng } from './downloads';
 import { firstVisit } from './first-visit';
 import { UpgradeBlocked } from './idb';
+import { Journals } from './journal';
 import { dismissKeepNote, keepNote, needsKeepNote } from './keeping';
 import { LEGEND_FONT, LEGEND_FONT_SIZE } from './legend';
+import { browserLocks, type Locks } from './locks';
 import { prefCookie, readPref } from './prefs';
 import { exposureSeals, type Practice, practicePage, practiceRow, practices } from './practices';
+import { recoverSit, type Unfinished, unfinishedSits } from './recovery';
+import { recoveredText, recoveryNotes } from './recovery-notes';
 import { parseRoute } from './routes';
 import { guessHemisphere, type Hemisphere, HEMISPHERE_KEY } from './season';
 import { legendText, metaLine, sitPage } from './sit';
+import { browserScreen, canvasRevealPainter, type FlowDeps, runSit } from './sit-flow';
+import { browserFrames, canvasDrawer } from './sit-screen';
 import { cantKeep, cantStart, cantUpgrade, chooseStore, servedByPulseOpen } from './start';
 import type { Stretch } from './stretch';
 import type { SessionStore } from './store';
+import { simulatedStrap, type Strap } from './strap';
 import { chosenTheme, otherTheme, PAPER, TEXT, type Theme, THEME_KEY } from './theme';
 import { captureToken } from './token';
 import { acceptDrops, couldntImport, exportAll, importFiles, type Show, transferControls } from './transfer';
@@ -28,6 +40,7 @@ import type { ImportReport, Listing, Opened } from './types';
 import { KeptWall, wallPage } from './wall';
 import {
   analysisVersion,
+  assembleJournal,
   braidPicture,
   cloudPicture,
   exampleSeal,
@@ -39,8 +52,10 @@ import {
   plotterPicture,
   portraitOf,
   practiceSealPixels,
+  readJournal,
   readSit,
   sealPicture,
+  simulator,
   weeksOf,
 } from './wasm';
 import { wordsPng } from './words';
@@ -63,6 +78,18 @@ interface Page {
   importProblems: ImportReport['invalid'];
   /** Whether the home page says this browser may clear its sits. */
   keepNote: boolean;
+  /** What recording needs, when sits are kept in this browser. */
+  browser: Browser | null;
+  /** While a sit is on the screen, the page draws nothing else. */
+  sitting: boolean;
+  /** Why the strap last failed to connect, said once on Begin a sit. */
+  beginProblem: string | null;
+}
+
+interface Browser {
+  store: BrowserStore;
+  journals: Journals;
+  locks: Locks;
 }
 
 /** The sit on the page, kept so a new theme or stretch never analyzes it again. */
@@ -96,6 +123,7 @@ async function boot(): Promise<void> {
     return;
   }
   kind = store.kind;
+  const browser = store instanceof BrowserStore ? { store, journals: await Journals.open(indexedDB), locks: browserLocks(navigator) } : null;
   const system = matchMedia('(prefers-color-scheme: dark)');
   const saved = readPref(document.cookie, HEMISPHERE_KEY);
   const page: Page = {
@@ -111,6 +139,9 @@ async function boot(): Promise<void> {
     practiceSeals: new Map(),
     importProblems: [],
     keepNote: store.kind === 'browser' && (await needsKeepNote(navigator.storage, localStorage, false)),
+    browser,
+    sitting: false,
+    beginProblem: null,
   };
   document.documentElement.dataset.theme = page.theme;
   addEventListener('hashchange', () => void render(page));
@@ -128,6 +159,7 @@ async function boot(): Promise<void> {
 }
 
 async function render(page: Page): Promise<void> {
+  if (page.sitting) return;
   if (page.showing) {
     page.kept.keep(page.showing.element, page.showing.look, scrollY);
     page.showing = null;
@@ -138,15 +170,18 @@ async function render(page: Page): Promise<void> {
   app.replaceChildren(header(page), main, footer(page));
   const route = parseRoute(location.hash);
   try {
-    if (route.page !== 'sit') {
+    if (route.page === 'begin' && page.browser) {
       page.sit = null;
-      const look = `${page.theme}|${page.hemisphere}|${route.page === 'wall' ? '' : route.name}`;
+      main.append(beginView(page, page.browser));
+    } else if (route.page !== 'sit') {
+      page.sit = null;
+      const look = `${page.theme}|${page.hemisphere}|${route.page === 'practice' ? route.name : ''}`;
       const kept = page.kept.take(look);
       const built = kept
         ? null
-        : route.page === 'wall'
-          ? home(page, await page.store.list())
-          : practiceView(page, await page.store.list(), route.name);
+        : route.page === 'practice'
+          ? practiceView(page, await page.store.list(), route.name)
+          : home(page, await page.store.list(), await unfinished(page));
       const shown = kept?.element ?? built!.element;
       main.append(shown);
       page.showing = { element: shown, look };
@@ -192,12 +227,13 @@ async function render(page: Page): Promise<void> {
   }
 }
 
-function home(page: Page, listing: Listing): { element: HTMLElement; paint: () => void } {
+function home(page: Page, listing: Listing, cutShort: Unfinished[]): { element: HTMLElement; paint: () => void } {
   const problems = couldntImport(page.importProblems);
+  const notes = recoveryNotesFor(page, cutShort);
   if (page.store.kind === 'browser' && listing.sits.length === 0 && listing.problems.length === 0) {
     page.importProblems = [];
     const welcome = firstVisit(sealPicture(exampleSeal(), page.theme), (files) => void importInto(page, files));
-    return { element: el('div', { class: 'home' }, problems, welcome), paint: () => {} };
+    return { element: el('div', { class: 'home' }, notes, problems, welcome), paint: () => {} };
   }
   const row = practiceRow(practices(listing), (practice) => practiceCanvas(page, practice, ROW_SEAL_PX));
   const wall = wallPage(listing, {
@@ -211,7 +247,151 @@ function home(page: Page, listing: Listing): { element: HTMLElement; paint: () =
     (files) => void importInto(page, files),
   );
   const note = keepNoteFor(page, listing);
-  return { element: el('div', { class: 'home' }, problems, note, row.element, wall, controls), paint: row.paint };
+  const begin = page.browser ? el('p', { class: 'begin-way' }, beginLink()) : null;
+  return {
+    element: el('div', { class: 'home' }, begin, notes, problems, note, row.element, wall, controls),
+    paint: row.paint,
+  };
+}
+
+function recoveryNotesFor(page: Page, cutShort: Unfinished[]): HTMLElement | null {
+  return recoveryNotes(cutShort, {
+    recover: (found) => void recover(page, found),
+    discard: (id) => void discard(page, id),
+  });
+}
+
+/** The sits cut short in this browser that no tab is still sitting. */
+async function unfinished(page: Page): Promise<Unfinished[]> {
+  if (!page.browser) return [];
+  return unfinishedSits(page.browser.journals, page.browser.locks, { readJournal, assembleJournal });
+}
+
+async function recover(page: Page, found: Extract<Unfinished, { text: string }>): Promise<void> {
+  const browser = page.browser;
+  if (!browser) return;
+  try {
+    await recoverSit(found, browser.journals, (session) => browser.store.keepSit(session), { readJournal, assembleJournal });
+    toast(recoveredText(found.summary));
+  } catch (err) {
+    toast(message(err));
+  }
+  redraw(page);
+}
+
+async function discard(page: Page, id: string): Promise<void> {
+  await page.browser?.journals.remove(id);
+  redraw(page);
+}
+
+function redraw(page: Page): void {
+  page.kept.forget();
+  page.showing = null;
+  void render(page);
+}
+
+/**
+ * Begin a sit, once the browser has said whether it can reach a strap, below
+ * any sits cut short: a tab reopened after a crash comes back here.
+ */
+function beginView(page: Page, browser: Browser): HTMLElement {
+  const { choices, first } = readChoices(localStorage);
+  const notes = el('div', {});
+  const holder = el('div', {});
+  const problem = page.beginProblem;
+  page.beginProblem = null;
+  void unfinished(page).then((cutShort) => notes.replaceChildren(...[recoveryNotesFor(page, cutShort)].filter((n) => n !== null)));
+  void bluetoothState(bluetoothOf(navigator)).then((state) =>
+    holder.replaceChildren(
+      beginPage(
+        choices,
+        first,
+        state,
+        {
+          connect: (made) => void connect(page, browser, made),
+          simulate: (made) =>
+            void startSit(page, browser, simulatedStrap(simulator(Math.floor(Math.random() * 2 ** 32)), browserClock), made),
+        },
+        problem,
+      ),
+    ),
+  );
+  return el('div', {}, notes, holder);
+}
+
+/** Opens the browser's strap picker on the click, and begins the sit once a strap is connected. */
+async function connect(page: Page, browser: Browser, choices: SitChoices): Promise<void> {
+  const bluetooth = bluetoothOf(navigator);
+  if (!bluetooth) return;
+  saveChoices(localStorage, choices);
+  let strap: Strap | null;
+  try {
+    strap = await connectStrap(bluetooth, browserClock);
+  } catch (err) {
+    page.beginProblem = message(err);
+    void render(page);
+    return;
+  }
+  if (strap) await startSit(page, browser, strap, choices);
+}
+
+async function startSit(page: Page, browser: Browser, strap: Strap, choices: SitChoices): Promise<void> {
+  page.sitting = true;
+  page.showing = null;
+  const deps = flowDeps(page, browser, document.getElementById('app')!);
+  try {
+    await runSit(strap, choices, deps);
+  } catch (err) {
+    page.beginProblem = message(err);
+    deps.goTo('#/begin');
+  } finally {
+    page.sitting = false;
+  }
+}
+
+function flowDeps(page: Page, browser: Browser, app: HTMLElement): FlowDeps {
+  return {
+    show: (element) => app.replaceChildren(element),
+    clock: browserClock,
+    keep: (session) => browser.store.keepSit(session),
+    journals: browser.journals,
+    locks: browser.locks,
+    screen: browserScreen(document, navigator),
+    bell: (mode) => new Bell(audioContext, mode),
+    frames: browserFrames,
+    drawer: canvasDrawer,
+    revealPainter: canvasRevealPainter,
+    ink: (practice) => inkOf(practice, 'dark'),
+    readSession: (session) => readSit(new TextEncoder().encode(session)),
+    sealSvg: (seal) => sealPicture(seal, 'dark'),
+    savePng: (seal) =>
+      void sealPng(sealPicture(seal, 'dark'), 2048, PAPER.dark)
+        .then((png) => saveFile(png, downloadName(seal.caption.startedAt, seal.practice, 'seal', 'png')))
+        .catch(failed),
+    saveSession: (session, name) => saveFile(new Blob([session], { type: 'application/json' }), name),
+    goTo: (hash) => {
+      page.sitting = false;
+      page.kept.forget();
+      if (location.hash === hash) void render(page);
+      else location.hash = hash;
+    },
+    newId: () => crypto.randomUUID(),
+    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
+    touch: matchMedia('(pointer: coarse)').matches,
+    log: (line) => console.debug(`pulse: ${line}`),
+  };
+}
+
+/** One audio context for the page's bells, made on the first click that needs one. */
+let audio: AudioLike | null = null;
+
+function audioContext(): AudioLike | null {
+  try {
+    audio ??= new AudioContext();
+  } catch {
+    audio = null;
+  }
+  return audio;
 }
 
 /** The note that this browser may clear its sits, while there are sits to lose and it hasn't been dismissed. */
```

**Change:** `web/src/style.css`
```diff
diff --git a/web/src/style.css b/web/src/style.css
index 903e101..ec23d5d 100644
--- a/web/src/style.css
+++ b/web/src/style.css
@@ -590,6 +590,45 @@ button.chip[aria-pressed='true'] {
   color: #12161d;
 }
 
+a.begin {
+  display: inline-block;
+  background: var(--ink);
+  border: 1px solid var(--ink);
+  border-radius: 3px;
+  color: var(--paper);
+  font: inherit;
+  margin-right: 10px;
+  padding: 8px 18px;
+  text-decoration: none;
+}
+
+button.begin.quiet {
+  background: none;
+  color: var(--ink);
+}
+
+.begin-way {
+  margin: 8px 0 16px;
+}
+
+.begin-problem {
+  font-size: 14px;
+  margin: 16px 0 4px;
+}
+
+.recovery {
+  margin: 16px 0 8px;
+  font-size: 13px;
+}
+
+.recovery p {
+  margin: 4px 0;
+}
+
+.recovery button.link {
+  padding: 0;
+}
+
 .keep-note {
   margin: 16px 0 8px;
   color: var(--quiet);
```

Run: `cd web && npx tsc --noEmit && npm run build`
Expected: `tsc` is silent; the build writes `web/dist`.

- [ ] **Step 6: Check and commit**

Run: `cd web && npx vitest run`
Expected: 319 web tests pass.

```bash
git add web/src/recovery-notes.ts web/src/recovery-notes.test.ts web/src/routes.ts web/src/routes.test.ts web/src/sit.ts web/src/sit.test.ts web/src/first-visit.ts web/src/first-visit.test.ts web/src/begin.ts web/src/begin.test.ts web/src/main.ts web/src/style.css
git commit -m "Wire recording into the page: Begin a sit, the sit, recovery

Home and the first visit gain \"Begin a sit\"; #/begin opens the setup page
when sits are kept in this browser. Connecting opens the strap picker on
the click, and a strap that fails goes back to Begin a sit with its
problem. Sits cut short are offered on the home page and on Begin a sit,
where a reopened tab lands, to recover or discard. While a sit is on the
screen the page draws nothing else.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 12: Look at the whole stage, ready the launch, and mark it done

**Files:**
- Modify: `.github/workflows/pages.yml` (on every push to `main`)
- Modify: `IMPLEMENTATION_PLAN.md` (Stage 4b's plan, status and launch step 5)

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Build the site and pulse**

Run: `(cd web && npm run build) && cargo build --release`
Expected: `web/dist` is rebuilt; pulse builds and embeds it.

- [ ] **Step 2: Serve the built site**

Run: `cd web && npx vite preview --port 4177 --strictPort` (leave it running), and open `http://localhost:4177/` in a browser profile with no data for that address (headless Chrome driven over the DevTools protocol works; give each check below a fresh profile). Watch the console for content-policy violations throughout.

- [ ] **Step 3: Play simulated sits with each scene**

Expected:

- The first visit has `Begin a sit` and `Import sits`, and under them `Recording needs a Polar H10 and Chrome or Edge.`
- `Begin a sit` opens the page with every row open: practice, length, scene, bell, then `Connect the strap`, `or try it with a simulated strap` and the hint.
- Length `other…` 1, practice zazen, then `or try it with a simulated strap`: `listening for your heart…`, then `zazen · 1 min · simulated` with `Begin`. Begin: Corona's faint circle, then its lines over a soft glow (no solid grey ring) once the beats come, about 25 seconds in.
- A key shows `0:12 · end the sit` in the corner for three seconds. At one minute the reveal plays, without the corner; then `This was a simulated sit; it isn’t kept.`, `seal as PNG` and `Begin a sit`. Begin a sit still shows its rows open: a simulated sit changed nothing.
- Again with darkroom: the faint dot alone, glowing with the beats; a key, then `end the sit`, ends early; the print develops, without the corner, into the simulated end.

- [ ] **Step 4: Remove Web Bluetooth and look at Begin a sit**

In the page, run `Object.defineProperty(navigator, 'bluetooth', { value: undefined, configurable: true })`, then open `#/begin`.
Expected: `Recording needs Chrome or Edge on a computer or Android, and a Polar H10. Everything else works here, and so does a simulated sit.`; no `Connect the strap`; the simulated strap stays.

- [ ] **Step 5: Record real sits with a stand-in strap**

Simulated sits write no journal and are never kept, so these checks give the page a stand-in Web Bluetooth strap that sends a heartbeat packet with its RR interval about once a second (heart rate only: no PMD). Run this in the page before opening Begin a sit:

```javascript
(() => {
  let timer = null;
  let n = 0;
  const heart = Object.assign(new EventTarget(), {
    value: undefined,
    readValue: async () => new DataView(new ArrayBuffer(0)),
    writeValueWithResponse: async () => {},
    startNotifications: async () => {
      const beat = () => {
        n += 1;
        const bpm = 60 + 4 * Math.sin(n / 5);
        const rrMs = 60000 / bpm;
        timer = setTimeout(() => {
          const rr = Math.round(rrMs * 1.024);
          heart.value = new DataView(new Uint8Array([0x16, Math.round(bpm), rr & 255, rr >> 8]).buffer);
          heart.dispatchEvent(new Event('characteristicvaluechanged'));
          beat();
        }, rrMs);
      };
      if (timer === null) beat();
      return heart;
    },
  });
  const server = {
    getPrimaryService: async (uuid) => {
      if (uuid !== 'heart_rate') throw new DOMException(`No service ${uuid}.`, 'NotFoundError');
      return { getCharacteristic: async () => heart };
    },
  };
  const device = Object.assign(new EventTarget(), {
    name: 'Polar H10 FAKE0001',
    gatt: { connect: async () => server, disconnect: () => { clearTimeout(timer); timer = null; } },
  });
  Object.defineProperty(navigator, 'bluetooth', {
    value: { getAvailability: async () => true, requestDevice: async () => device },
    configurable: true,
  });
})();
```

Expected:

- **A sit kept.** Zazen, 1 min, `Connect the strap`: `zazen · 1 min · heartbeats only` and `Begin`. Begin, wait out the minute and the reveal, write `rain on the roof` and press Enter: the sit's own page opens (`#/sit/<today>_<hhmm>_zazen.pulse.json`) with the note. IndexedDB's `journals` store is empty. `export all sits` downloads `pulse-sits-<today>.zip`.
- **Read by the CLI.** With `XDG_DATA_HOME`, `XDG_CONFIG_HOME` and `HOME` in a scratch folder: `target/release/pulse import <the zip>` says `added 1 sit`; `pulse summary` lists it; its session file says `"recordedBy": "pulse 0.1.0 (web)"`, the note, about 60 heart-rate entries, and `bell` and `closing-bell` events.
- **A sit cut short.** In a fresh profile, the stand-in strap, a 1-minute zazen begun; after 12 seconds IndexedDB's `journals` store holds chunks for the sit. Reload the page: it comes back to Begin a sit with `An unfinished zazen sit from <day>, <time>. Recover it · Discard` at the top. `Recover it`: `Recovered the zazen sit from <time>.`, the note goes, the `journals` store is empty, and the sit is on the home page.
- **A strap that won't start.** Run the snippet with `startNotifications: async () => { throw new DOMException('GATT operation failed for unknown reason.', 'NetworkError'); }`, then `Connect the strap`: back on Begin a sit with `Couldn’t connect to Polar H10 FAKE0001 (GATT operation failed for unknown reason.). Is it on and damp? Close Polar Beat or a watch that may be holding it.` and `Try again`; `disconnect` was called; no sit screen is left.

Stop the preview server.

- [ ] **Step 6: Look at pulse open**

With the scratch folder's variables from the CLI check, run `target/release/pulse open --no-browser` and open the address it prints.
Expected: the wall with the imported sit, and no `Begin a sit` on it; `#/begin` shows the wall, since a sit recorded on pulse open's page would have nowhere to go. Close it with ctrl-c.

- [ ] **Step 7: Deploy on every push, and mark the stage**

Pages now deploys on every push to `main`. The author's first push comes before Pages is turned on, so its run fails; launch step 5 says to run the workflow once by hand after.

**Change:** `.github/workflows/pages.yml`
```diff
diff --git a/.github/workflows/pages.yml b/.github/workflows/pages.yml
index bac583d..62d8a36 100644
--- a/.github/workflows/pages.yml
+++ b/.github/workflows/pages.yml
@@ -1,12 +1,13 @@
 name: pages
 
-# Builds the site and deploys it to GitHub Pages. Until the launch after Stage
-# 4b it runs only when started by hand: Pages is off until then, and without
-# its custom domain the site would sit under /pilgrim-pulse/, where its root
-# paths break. The custom domain (pulse.pilgrimapp.org) is set in the
+# Builds the site and deploys it to GitHub Pages on every push to main, and
+# when started by hand. The custom domain (pulse.pilgrimapp.org) is set in the
 # repository's Pages settings, not by a committed CNAME, which Actions deploys
-# ignore.
+# ignore; without it the site would sit under /pilgrim-pulse/, where its root
+# paths break.
 on:
+  push:
+    branches: [main]
   workflow_dispatch:
 
 permissions:
```

**Change:** `IMPLEMENTATION_PLAN.md`
```diff
diff --git a/IMPLEMENTATION_PLAN.md b/IMPLEMENTATION_PLAN.md
index b3d1b02..765205f 100644
--- a/IMPLEMENTATION_PLAN.md
+++ b/IMPLEMENTATION_PLAN.md
@@ -64,13 +64,14 @@ The spec's six delivery stages are merged into five here: release work joins the
 **Success Criteria**: A sit recorded in desktop Chrome and Android Chrome saves, survives a tab crash, and exports a file the CLI reads.
 **Tests**: Fake Web Bluetooth device replaying captured or simulated packets; journals and recovery in Vitest; cross-compatibility with CLI files.
 **Spec**: `docs/superpowers/specs/2026-12-20-pulse-stage-4b-record-design.md`
-**Status**: In Progress (spec written)
+**Plan**: `docs/superpowers/plans/2026-12-20-pulse-stage-4b-record.md`
+**Status**: Complete (checked in headless Chrome on simulated sits with both scenes, and with a stand-in Web Bluetooth strap sending heartbeats: a sit kept and read by `pulse import`, a reload mid-sit recovered, a strap that won't start; a real H10 in desktop and Android Chrome, and a closed tab, still to try)
 **Launch** (by the author, once 4b is done):
 1. Create `walktalkmeditate/pilgrim-pulse` on GitHub and push `main`.
 2. In the repository's Settings → Pages, set the source to GitHub Actions and the custom domain to `pulse.pilgrimapp.org`.
 3. Add a DNS CNAME record from `pulse` to `walktalkmeditate.github.io`.
 4. Once GitHub has issued the certificate, turn on "Enforce HTTPS".
-5. Let `.github/workflows/pages.yml` run on every push to `main` (4b adds `push: branches: [main]` beside `workflow_dispatch`), and run it once.
+5. Run `.github/workflows/pages.yml` once by hand (Actions → pages → Run workflow); its run on the first push fails while Pages is off. From then on it deploys on every push to `main`.
 
 ## Stage 5: Scenes and release
 **Goal**: Wet paper, Lantern, and Night sky in terminal and web; the heart bell; replay at 60×, with the music-box replay (each breath-dash plucks a note pitched by heart rate); sample sits; release pipeline (Homebrew tap, crates.io, binaries, install scripts); README with the not-a-medical-device statement.
```

- [ ] **Step 8: Check and commit**

Run: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace 2>&1 | grep -E "^test result" | awk '{p+=$4; f+=$6} END {print p, f}' && (cd web && npx vitest run && npx tsc --noEmit)`
Expected: clippy exits 0; `541 0`; 319 web tests pass.

```bash
git add .github/workflows/pages.yml IMPLEMENTATION_PLAN.md
git commit -m "Deploy the site on every push to main, and mark Stage 4b done

Pages now runs on push as well as by hand; the launch steps say the first
push's run fails until Pages is turned on, and to run it once by hand.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

