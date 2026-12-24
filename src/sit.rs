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

use crate::bell::Bell;
use crate::config::SitSettings;
use crate::device::DeviceLink;
use crate::diagnostics::Diagnostics;
use crate::journal::JournalWriter;
use crate::marks::MarkWriter;
use crate::note::{NoteEditor, NoteStatus};
use pulse_core::beat::BeatPulse;

pub const TICK: Duration = Duration::from_millis(50);
const FLUSH_EVERY_SECS: f64 = 2.0;
const PEEK_SECS: f64 = 3.0;

pub struct SitSetup {
    pub id: String,
    pub settings: SitSettings,
    pub journal_dir: PathBuf,
    pub clock: fn() -> String,
    pub motion: Motion,
    /// Where Space keeps marked in-breaths (`--mark-breaths`); none when not marking.
    pub marks: Option<PathBuf>,
    /// Which way the sitter's chest moves as an in-breath begins, if pulse has learned it.
    pub inhale: Option<[f64; 3]>,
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
    pub marking: bool,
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
    Mark,
}

pub fn sit_key(key: &KeyEvent) -> Option<SitKey> {
    match key.code {
        KeyCode::Enter => Some(SitKey::Enter),
        KeyCode::Esc | KeyCode::Char('q') => Some(SitKey::Quit),
        KeyCode::Char('c') if key.modifiers.contains(KeyModifiers::CONTROL) => Some(SitKey::Quit),
        KeyCode::Char('t') => Some(SitKey::PeekTime),
        KeyCode::Char(' ') => Some(SitKey::Mark),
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
    let mut scene = SceneState::new(kind, scene_input(setup, ""));
    let mut analyzer: Option<Analyzer> = None;
    let mut began_at: Option<f64> = None;
    let mut marks = setup.marks.clone().map(MarkWriter::new);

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
                    Some(SitKey::Mark) => {
                        if let (Some(writer), Some(at)) =
                            (marks.as_mut(), engine.elapsed(seconds(clock)))
                            && let Err(err) = writer.mark(at)
                        {
                            diag.line(&format!("couldn't keep a marked breath: {err:#}"));
                        }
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
                            inhale: setup.inhale,
                        };
                        scene = SceneState::new(kind, scene_input(setup, &header.started_at));
                        journal = Some(JournalWriter::create(&setup.journal_dir, &header)?);
                        analyzer = Some(Analyzer::with_inhale(setup.inhale));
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
                        if let Entry::Event(event) = &entry
                            && event.kind == EventKind::Disconnected
                        {
                            scene.disconnected(scene_now);
                        }
                    }
                    Action::Beats(rr_ms) => beats.push(now, &rr_ms),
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

        let glow = beats.glow(now);
        if let (Some(beat), Some(began)) = (beats.last_beat(), began_at) {
            scene.raw_beat(beat - began);
        }
        view.render(&Frame {
            phase: engine.phase(),
            practice: &setup.settings.practice,
            minutes: setup.settings.minutes,
            elapsed: engine.elapsed(now),
            show_time: now < peek_until,
            glow,
            dot: setup.settings.dot,
            scene: &scene,
            scene_now: began_at.map_or(0.0, |began| now - began),
            motion: setup.motion,
            marking: setup.marks.is_some(),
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
        reveal(
            &mut keys,
            view,
            &scene,
            seal,
            setup.motion,
            setup.marks.is_some(),
        )
        .await?;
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

fn scene_input(setup: &SitSetup, started_at: &str) -> SealInput {
    let mut input = SealInput::new(&setup.id, started_at, &setup.settings.practice);
    input.planned = setup
        .settings
        .minutes
        .map(|minutes| f64::from(minutes) * 60.0);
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

/// Plays the seal's reveal; a key cuts it short, except Space in a marked sit, which a
/// sitter marking with eyes closed may press once more after the bell.
async fn reveal(
    keys: &mut mpsc::Receiver<KeyEvent>,
    view: &mut dyn SitView,
    scene: &SceneState,
    seal: &Seal,
    motion: Motion,
    marking: bool,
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
            key = keys.recv() => {
                if marking && key.as_ref().is_some_and(|k| sit_key(k) == Some(SitKey::Mark)) {
                    continue;
                }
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
