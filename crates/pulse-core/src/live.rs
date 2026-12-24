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
                        inhale: None,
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
