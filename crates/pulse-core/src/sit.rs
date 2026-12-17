use crate::frame::{self, DataFrame};
use crate::hr::{self, Contact};
use crate::journal::Entry;
use crate::pmd::{self, MEASUREMENT_ACC, MEASUREMENT_ECG};
use crate::session::{AccFrame, EcgFrame, Event, EventKind, HeartRateSample};

pub const GOOD_PACKETS_TO_START: u32 = 3;
pub const CONTACT_HINT_AFTER_SECS: f64 = 15.0;
pub const STREAM_START_TIMEOUT_SECS: f64 = 5.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SitConfig {
    pub minutes: Option<u32>,
    pub has_pmd: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Input {
    HeartRate(Vec<u8>),
    PmdControl(Vec<u8>),
    PmdData(Vec<u8>),
    Disconnected,
    Reconnected,
    Enter,
    Quit,
    Tick,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct StreamSet {
    pub ecg: bool,
    pub acc: bool,
}

impl StreamSet {
    pub const BOTH: StreamSet = StreamSet {
        ecg: true,
        acc: true,
    };
    pub const NONE: StreamSet = StreamSet {
        ecg: false,
        acc: false,
    };
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Phase {
    Listening { contact_hint: bool },
    StartingStreams,
    StreamsUnavailable { available: StreamSet },
    Arrival { streams: StreamSet },
    Sitting { started: f64, streams: StreamSet },
    Done,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Action {
    SendPmd(Vec<u8>),
    Begin { streams: StreamSet },
    Record(Entry),
    Beats(Vec<f64>),
    OpeningBell,
    ClosingBell,
    Finished { ended_early: bool },
    Quit,
    Log(String),
}

#[derive(Debug, Clone, Copy, Default)]
struct StreamStart {
    ecg: Option<bool>,
    acc: Option<bool>,
    deadline: f64,
}

#[derive(Debug)]
pub struct SitEngine {
    config: SitConfig,
    phase: Phase,
    listening_since: f64,
    good_packets: u32,
    start: StreamStart,
    contact: Option<bool>,
    acc_restart_pending: bool,
}

impl SitEngine {
    pub fn new(config: SitConfig) -> SitEngine {
        SitEngine {
            config,
            phase: Phase::Listening {
                contact_hint: false,
            },
            listening_since: 0.0,
            good_packets: 0,
            start: StreamStart::default(),
            contact: None,
            acc_restart_pending: false,
        }
    }

    pub fn phase(&self) -> Phase {
        self.phase
    }

    pub fn elapsed(&self, now: f64) -> Option<f64> {
        match self.phase {
            Phase::Sitting { started, .. } => Some(now - started),
            _ => None,
        }
    }

    pub fn handle(&mut self, now: f64, input: Input) -> Vec<Action> {
        let mut actions = Vec::new();
        match input {
            Input::HeartRate(bytes) => self.on_heart_rate(now, &bytes, &mut actions),
            Input::PmdControl(bytes) => self.on_pmd_control(now, &bytes, &mut actions),
            Input::PmdData(bytes) => self.on_pmd_data(now, &bytes, &mut actions),
            Input::Disconnected => self.on_disconnected(now, &mut actions),
            Input::Reconnected => self.on_reconnected(now, &mut actions),
            Input::Enter => self.on_enter(now, &mut actions),
            Input::Quit => self.on_quit(now, &mut actions),
            Input::Tick => self.on_tick(now, &mut actions),
        }
        actions
    }

    fn on_heart_rate(&mut self, now: f64, bytes: &[u8], actions: &mut Vec<Action>) {
        let measurement = match hr::decode(bytes) {
            Ok(measurement) => measurement,
            Err(err) => {
                actions.push(Action::Log(format!("heart rate packet: {err}")));
                return;
            }
        };
        let rr_ms = measurement.rr_ms();
        let good = measurement.contact_ok() && !rr_ms.is_empty();
        if good {
            actions.push(Action::Beats(rr_ms.clone()));
        }
        match self.phase {
            Phase::Listening { .. } => {
                self.good_packets = if good { self.good_packets + 1 } else { 0 };
                if self.good_packets >= GOOD_PACKETS_TO_START {
                    self.signal_ready(now, actions);
                }
            }
            Phase::Sitting { started, .. } => {
                let at = now - started;
                let contact = match measurement.contact {
                    Contact::NotSupported => None,
                    Contact::Detected => Some(true),
                    Contact::NotDetected => Some(false),
                };
                if let Some(kind) = contact_change(self.contact, contact) {
                    actions.push(record_event(at, kind));
                }
                if contact.is_some() {
                    self.contact = contact;
                }
                actions.push(Action::Record(Entry::HeartRate(HeartRateSample {
                    at,
                    bpm: measurement.bpm,
                    rr_ms,
                    contact,
                })));
            }
            _ => {}
        }
    }

    fn signal_ready(&mut self, now: f64, actions: &mut Vec<Action>) {
        if self.config.has_pmd {
            self.start = StreamStart {
                ecg: None,
                acc: None,
                deadline: now + STREAM_START_TIMEOUT_SECS,
            };
            actions.push(Action::SendPmd(pmd::start_ecg_command()));
            self.phase = Phase::StartingStreams;
        } else {
            self.phase = Phase::Arrival {
                streams: StreamSet::NONE,
            };
        }
    }

    fn on_pmd_control(&mut self, now: f64, bytes: &[u8], actions: &mut Vec<Action>) {
        let response = match pmd::decode_control_response(bytes) {
            Ok(response) => response,
            Err(err) => {
                actions.push(Action::Log(format!("PMD control response: {err}")));
                return;
            }
        };
        if !response.is_start() {
            return;
        }
        if !response.accepted() {
            actions.push(Action::Log(format!(
                "strap refused to start measurement {} (status {})",
                response.measurement, response.status
            )));
        }
        match self.phase {
            Phase::StartingStreams => match response.measurement {
                MEASUREMENT_ECG if self.start.ecg.is_none() => {
                    self.start.ecg = Some(response.accepted());
                    self.start.deadline = now + STREAM_START_TIMEOUT_SECS;
                    actions.push(Action::SendPmd(pmd::start_acc_command()));
                }
                MEASUREMENT_ACC if self.start.acc.is_none() => {
                    self.start.acc = Some(response.accepted());
                    self.finish_stream_start();
                }
                _ => {}
            },
            Phase::Sitting { .. }
                if self.acc_restart_pending && response.measurement == MEASUREMENT_ECG =>
            {
                self.acc_restart_pending = false;
                actions.push(Action::SendPmd(pmd::start_acc_command()));
            }
            _ => {}
        }
    }

    fn finish_stream_start(&mut self) {
        let available = StreamSet {
            ecg: self.start.ecg == Some(true),
            acc: self.start.acc == Some(true),
        };
        self.phase = if available == StreamSet::BOTH {
            Phase::Arrival { streams: available }
        } else {
            Phase::StreamsUnavailable { available }
        };
    }

    fn on_pmd_data(&mut self, now: f64, bytes: &[u8], actions: &mut Vec<Action>) {
        let Phase::Sitting { started, streams } = self.phase else {
            return;
        };
        let at = now - started;
        match frame::decode_data(bytes) {
            Ok(DataFrame::Ecg {
                device_time,
                samples,
            }) if streams.ecg => actions.push(Action::Record(Entry::Ecg(EcgFrame {
                device_time,
                at,
                samples,
            }))),
            Ok(DataFrame::Acc { device_time, xyz }) if streams.acc => {
                actions.push(Action::Record(Entry::Acc(AccFrame {
                    device_time,
                    at,
                    xyz,
                })))
            }
            Ok(_) => {}
            Err(err) => actions.push(Action::Log(format!("PMD data frame: {err}"))),
        }
    }

    fn on_disconnected(&mut self, now: f64, actions: &mut Vec<Action>) {
        match self.phase {
            Phase::Sitting { started, .. } => {
                actions.push(record_event(now - started, EventKind::Disconnected));
            }
            Phase::Done => {}
            _ => {
                self.phase = Phase::Listening {
                    contact_hint: false,
                };
                self.listening_since = now;
                self.good_packets = 0;
            }
        }
    }

    fn on_reconnected(&mut self, now: f64, actions: &mut Vec<Action>) {
        let Phase::Sitting { started, streams } = self.phase else {
            return;
        };
        actions.push(record_event(now - started, EventKind::Reconnected));
        if streams.ecg {
            actions.push(Action::SendPmd(pmd::start_ecg_command()));
            self.acc_restart_pending = streams.acc;
        } else if streams.acc {
            actions.push(Action::SendPmd(pmd::start_acc_command()));
        }
    }

    fn on_enter(&mut self, now: f64, actions: &mut Vec<Action>) {
        match self.phase {
            Phase::StreamsUnavailable { available } => {
                self.phase = Phase::Arrival { streams: available };
            }
            Phase::Arrival { streams } => {
                self.phase = Phase::Sitting {
                    started: now,
                    streams,
                };
                self.contact = None;
                actions.push(Action::Begin { streams });
                actions.push(Action::OpeningBell);
                actions.push(record_event(0.0, EventKind::Bell));
            }
            _ => {}
        }
    }

    fn on_quit(&mut self, now: f64, actions: &mut Vec<Action>) {
        match self.phase {
            Phase::Sitting { started, .. } => {
                actions.push(record_event(now - started, EventKind::EndedEarly));
                actions.push(Action::Finished { ended_early: true });
            }
            Phase::Done => return,
            _ => actions.push(Action::Quit),
        }
        self.phase = Phase::Done;
    }

    fn on_tick(&mut self, now: f64, actions: &mut Vec<Action>) {
        match self.phase {
            Phase::Listening {
                contact_hint: false,
            } if now - self.listening_since >= CONTACT_HINT_AFTER_SECS => {
                self.phase = Phase::Listening { contact_hint: true };
            }
            Phase::StartingStreams if now >= self.start.deadline => {
                actions.push(Action::Log(
                    "strap didn't answer the request to start ECG and accelerometer streams"
                        .to_string(),
                ));
                self.start.ecg.get_or_insert(false);
                self.start.acc.get_or_insert(false);
                self.finish_stream_start();
            }
            Phase::Sitting { started, .. } => {
                let Some(minutes) = self.config.minutes else {
                    return;
                };
                let elapsed = now - started;
                if elapsed >= f64::from(minutes) * 60.0 {
                    actions.push(Action::ClosingBell);
                    actions.push(record_event(elapsed, EventKind::ClosingBell));
                    actions.push(Action::Finished { ended_early: false });
                    self.phase = Phase::Done;
                }
            }
            _ => {}
        }
    }
}

fn contact_change(previous: Option<bool>, current: Option<bool>) -> Option<EventKind> {
    match (previous, current) {
        (Some(true), Some(false)) => Some(EventKind::ContactLost),
        (Some(false), Some(true)) => Some(EventKind::ContactRestored),
        _ => None,
    }
}

fn record_event(at: f64, kind: EventKind) -> Action {
    Action::Record(Entry::Event(Event { at, kind }))
}
