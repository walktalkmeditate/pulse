//! Movement spans: moments the chest moved far from where it has been
//! resting, such as shifting posture.

use std::collections::VecDeque;

pub const BASELINE_SECS: f64 = 20.0;
pub const START_MG: f64 = 60.0;
pub const END_MG: f64 = 30.0;
pub const QUIET_SECS: f64 = 1.0;
pub const MIN_SECS: f64 = 0.2;
pub const MERGE_SECS: f64 = 2.0;

#[derive(Debug, Clone, Copy)]
struct Active {
    start: f64,
    last_loud: f64,
}

#[derive(Debug, Default)]
pub struct MovementStage {
    window: VecDeque<(f64, [f64; 3])>,
    sums: [f64; 3],
    active: Option<Active>,
    pending: Option<(f64, f64)>,
    last_at: Option<f64>,
}

impl MovementStage {
    pub fn new() -> MovementStage {
        MovementStage::default()
    }

    pub fn push(&mut self, at: f64, xyz: [f64; 3]) -> Vec<(f64, f64)> {
        let mut done = Vec::new();
        let deviation = match self.window.len() {
            0 => 0.0,
            n => {
                let mean = self.sums.map(|s| s / n as f64);
                distance(xyz, mean)
            }
        };
        self.add(at, xyz);
        self.last_at = Some(at);
        match self.active {
            None if deviation > START_MG => {
                self.active = Some(Active {
                    start: at,
                    last_loud: at,
                });
            }
            None => {}
            Some(ref mut active) if deviation >= END_MG => active.last_loud = at,
            Some(active) if at - active.last_loud >= QUIET_SECS => {
                self.active = None;
                self.settle(active.start, active.last_loud, &mut done);
            }
            Some(_) => {}
        }
        if self.active.is_none()
            && let Some((start, end)) = self.pending
            && at - end >= MERGE_SECS
        {
            self.pending = None;
            done.push((start, end));
        }
        done
    }

    pub fn is_moving(&self) -> bool {
        self.active.is_some()
    }

    pub fn final_until(&self) -> f64 {
        let open = self
            .pending
            .map(|(start, _)| start)
            .or(self.active.map(|a| a.start));
        let settled = self
            .last_at
            .map_or(f64::NEG_INFINITY, |at| at - QUIET_SECS - MERGE_SECS);
        open.map_or(settled, |start| start.min(settled))
    }

    pub fn finish(&mut self) -> Vec<(f64, f64)> {
        let mut done = Vec::new();
        if let Some(active) = self.active.take() {
            self.settle(active.start, active.last_loud, &mut done);
        }
        if let Some(span) = self.pending.take() {
            done.push(span);
        }
        self.window.clear();
        self.sums = [0.0; 3];
        self.last_at = None;
        done
    }

    fn add(&mut self, at: f64, xyz: [f64; 3]) {
        self.window.push_back((at, xyz));
        for (sum, v) in self.sums.iter_mut().zip(xyz) {
            *sum += v;
        }
        while let Some(&(old_at, old)) = self.window.front() {
            if old_at > at - BASELINE_SECS {
                break;
            }
            self.window.pop_front();
            for (sum, v) in self.sums.iter_mut().zip(old) {
                *sum -= v;
            }
        }
    }

    fn settle(&mut self, start: f64, end: f64, done: &mut Vec<(f64, f64)>) {
        if end - start < MIN_SECS {
            return;
        }
        match self.pending {
            Some((pending_start, pending_end)) if start - pending_end < MERGE_SECS => {
                self.pending = Some((pending_start, end));
            }
            Some(previous) => {
                done.push(previous);
                self.pending = Some((start, end));
            }
            None => self.pending = Some((start, end)),
        }
    }
}

fn distance(a: [f64; 3], b: [f64; 3]) -> f64 {
    a.iter()
        .zip(b)
        .map(|(x, y)| (x - y).powi(2))
        .sum::<f64>()
        .sqrt()
}
