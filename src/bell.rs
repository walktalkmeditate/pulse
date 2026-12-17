use std::f32::consts::TAU;

pub const BELL_SECONDS: f32 = 6.0;
const FUNDAMENTAL_HZ: f32 = 262.0;
const PEAK: f32 = 0.25;
const ATTACK_SECS: f32 = 0.005;
const PARTIALS: [(f32, f32, f32); 5] = [
    (1.0, 1.0, 0.6),
    (1.004, 0.6, 0.6),
    (2.76, 0.5, 0.9),
    (5.40, 0.25, 1.4),
    (8.93, 0.12, 2.0),
];

pub trait Bell {
    fn ring(&self);

    fn take_problem(&self) -> Option<String> {
        None
    }
}

pub struct SilentBell;

impl Bell for SilentBell {
    fn ring(&self) {}
}

pub fn bowl_samples(sample_rate: u32) -> Vec<f32> {
    let rate = sample_rate as f32;
    let count = (rate * BELL_SECONDS) as usize;
    let norm: f32 = PARTIALS.iter().map(|&(_, amplitude, _)| amplitude).sum();
    (0..count)
        .map(|i| {
            let t = i as f32 / rate;
            let attack = (t / ATTACK_SECS).min(1.0);
            let tone: f32 = PARTIALS
                .iter()
                .map(|&(ratio, amplitude, decay)| {
                    amplitude * (-decay * t).exp() * (TAU * FUNDAMENTAL_HZ * ratio * t).sin()
                })
                .sum();
            PEAK * attack * tone / norm
        })
        .collect()
}
