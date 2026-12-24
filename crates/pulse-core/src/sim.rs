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
        inhale: None,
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
