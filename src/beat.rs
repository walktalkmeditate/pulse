use std::collections::VecDeque;

const DECAY_SECS: f32 = 0.18;
const MAX_QUEUED_BEATS: usize = 4;

#[derive(Debug, Default)]
pub struct BeatPulse {
    upcoming: VecDeque<f64>,
    last_beat: Option<f64>,
}

impl BeatPulse {
    pub fn push(&mut self, now: f64, rr_ms: &[f64]) {
        for &rr in rr_ms {
            let next = match self.upcoming.back() {
                Some(&last) => (last + rr / 1000.0).max(now),
                None => now,
            };
            self.upcoming.push_back(next);
        }
        while self.upcoming.len() > MAX_QUEUED_BEATS {
            self.upcoming.pop_front();
        }
    }

    pub fn last_beat(&self) -> Option<f64> {
        self.last_beat
    }

    pub fn glow(&mut self, now: f64) -> f32 {
        while let Some(&next) = self.upcoming.front() {
            if next > now {
                break;
            }
            self.last_beat = Some(next);
            self.upcoming.pop_front();
        }
        self.last_beat
            .map_or(0.0, |beat| (-((now - beat) as f32) / DECAY_SECS).exp())
    }
}
