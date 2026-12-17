use std::path::PathBuf;
use std::time::Duration;

use anyhow::{Result, bail};
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse_core::journal::Header;
use pulse_core::session::Device;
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
}

pub trait SitView {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()>;
    fn render_note(&mut self, text: &str) -> Result<()>;
}

pub struct NullView;

impl SitView for NullView {
    fn render(&mut self, _frame: &Frame<'_>) -> Result<()> {
        Ok(())
    }

    fn render_note(&mut self, _text: &str) -> Result<()> {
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
                        journal = Some(JournalWriter::create(&setup.journal_dir, &header)?);
                        last_flush = now;
                    }
                    Action::Record(entry) => match journal.as_mut() {
                        Some(journal) => journal.append(&entry)?,
                        None => bail!("the sit recorded data before it began"),
                    },
                    Action::Beats(rr_ms) => beats.push(now, &rr_ms),
                    Action::OpeningBell | Action::ClosingBell => bell.ring(),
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
        })?;
    }

    drop(commands);
    drop(events);
    let (Some(mut journal), Some(ended_at)) = (journal, ended_at) else {
        return Ok(SitOutcome::Quit);
    };
    journal.flush()?;
    let note = ask_note(&mut keys, view).await?;
    Ok(SitOutcome::Saved {
        journal: journal.path().to_path_buf(),
        ended_at,
        note,
    })
}

async fn ask_note(
    keys: &mut mpsc::Receiver<KeyEvent>,
    view: &mut dyn SitView,
) -> Result<Option<String>> {
    let mut editor = NoteEditor::default();
    view.render_note(editor.text())?;
    while let Some(key) = keys.recv().await {
        match editor.apply(&key) {
            NoteStatus::Editing => view.render_note(editor.text())?,
            NoteStatus::Done(note) => return Ok(note),
        }
    }
    Ok(None)
}

fn seconds(start: Instant) -> f64 {
    start.elapsed().as_secs_f64()
}
