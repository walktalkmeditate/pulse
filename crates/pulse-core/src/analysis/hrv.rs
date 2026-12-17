//! Smoothed heart rate, rolling RMSSD, low-signal stretches, and whole-sit
//! RMSSD and SDNN, all from corrected beats.

use super::beats::{Beat, MIN_WINDOW};

pub const HEART_RATE_WINDOW_SECS: f64 = 5.0;
pub const RMSSD_WINDOW_SECS: f64 = 60.0;
pub const RMSSD_EVERY_SECS: f64 = 10.0;
pub const LOW_SIGNAL_FRACTION: f64 = 0.2;
pub const RUN_COVER_SLACK_SECS: f64 = 2.0;
pub const MIN_CLEAN_SECS: f64 = 60.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum HrvEvent {
    HeartRate { at: f64, bpm: f64 },
    Rmssd { at: f64, ms: Option<f64> },
    LowSignal { start: f64, end: f64 },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WholeSit {
    pub rmssd_ms: f64,
    pub sdnn_ms: f64,
}

#[derive(Debug)]
pub struct HrvStage {
    beats: Vec<Beat>,
    next_second: Option<f64>,
    next_mark: f64,
    last_mark: f64,
    open: Vec<(f64, f64)>,
    stretches: Vec<(f64, f64)>,
    points: Vec<(f64, f64)>,
}

impl Default for HrvStage {
    fn default() -> HrvStage {
        HrvStage::new()
    }
}

impl HrvStage {
    pub fn new() -> HrvStage {
        HrvStage {
            beats: Vec::new(),
            next_second: None,
            next_mark: RMSSD_EVERY_SECS,
            last_mark: 0.0,
            open: Vec::new(),
            stretches: Vec::new(),
            points: Vec::new(),
        }
    }

    pub fn push_beat(&mut self, beat: &Beat) -> Vec<HrvEvent> {
        let mut events = Vec::new();
        self.beats.push(*beat);
        let first_second = *self.next_second.get_or_insert(beat.at.ceil());
        let mut second = first_second;
        while second < beat.at {
            self.heart_rate_point(second, &mut events);
            second += 1.0;
        }
        self.next_second = Some(second);
        while self.next_mark < beat.at {
            self.evaluate(self.next_mark, &mut events);
            self.next_mark += RMSSD_EVERY_SECS;
        }
        self.close_stretches(self.closing_point(), &mut events);
        events
    }

    pub fn end_run(&mut self, start: f64, end: f64, beats: usize) -> Vec<HrvEvent> {
        let mut events = Vec::new();
        if beats < MIN_WINDOW {
            self.mark_low_signal(start, end);
            self.close_stretches(self.closing_point(), &mut events);
        }
        events
    }

    pub fn finish(&mut self, duration: f64) -> Vec<HrvEvent> {
        let mut events = Vec::new();
        if let (Some(mut second), Some(last)) = (self.next_second, self.beats.last().map(|b| b.at))
        {
            while second <= last.min(duration) {
                self.heart_rate_point(second, &mut events);
                second += 1.0;
            }
            self.next_second = Some(second);
        }
        while self.next_mark <= duration {
            self.evaluate(self.next_mark, &mut events);
            self.next_mark += RMSSD_EVERY_SECS;
        }
        self.close_stretches(f64::INFINITY, &mut events);
        events
    }

    pub fn final_until(&self) -> f64 {
        let open = self.open.first().map_or(f64::INFINITY, |&(start, _)| start);
        self.closing_point().min(open)
    }

    fn closing_point(&self) -> f64 {
        let latest = self.beats.last().map_or(f64::NEG_INFINITY, |b| b.at);
        latest.min(self.last_mark + RMSSD_EVERY_SECS - RMSSD_WINDOW_SECS)
    }

    pub fn beats(&self) -> &[Beat] {
        &self.beats
    }

    pub fn points(&self) -> &[(f64, f64)] {
        &self.points
    }

    pub fn stretches(&self) -> &[(f64, f64)] {
        &self.stretches
    }

    pub fn whole_sit(&self) -> Option<WholeSit> {
        let clean = |b: &Beat| !self.stretches.iter().any(|&(s, e)| b.at >= s && b.at <= e);
        let clean_beats: Vec<&Beat> = self.beats.iter().filter(|b| clean(b)).collect();
        let clean_secs: f64 = clean_beats.iter().map(|b| b.rr_ms).sum::<f64>() / 1000.0;
        if clean_secs < MIN_CLEAN_SECS {
            return None;
        }
        let diffs: Vec<f64> = self
            .beats
            .windows(2)
            .filter(|w| w[0].run == w[1].run && clean(&w[0]) && clean(&w[1]))
            .map(|w| w[1].rr_ms - w[0].rr_ms)
            .collect();
        let rr: Vec<f64> = clean_beats.iter().map(|b| b.rr_ms).collect();
        Some(WholeSit {
            rmssd_ms: root_mean_square(&diffs),
            sdnn_ms: standard_deviation(&rr),
        })
    }

    fn heart_rate_point(&mut self, second: f64, events: &mut Vec<HrvEvent>) {
        let window: Vec<f64> = self
            .beats
            .iter()
            .rev()
            .skip_while(|b| b.at > second)
            .take_while(|b| b.at > second - HEART_RATE_WINDOW_SECS)
            .map(|b| b.rr_ms)
            .collect();
        if window.is_empty() {
            return;
        }
        let bpm = 60_000.0 * window.len() as f64 / window.iter().sum::<f64>();
        self.points.push((second, bpm));
        events.push(HrvEvent::HeartRate { at: second, bpm });
    }

    fn evaluate(&mut self, mark: f64, events: &mut Vec<HrvEvent>) {
        self.last_mark = mark;
        let start = mark - RMSSD_WINDOW_SECS;
        let window: Vec<Beat> = self
            .beats
            .iter()
            .filter(|b| b.at > start && b.at <= mark)
            .copied()
            .collect();
        let corrected = window.iter().filter(|b| b.corrected).count();
        let low_signal =
            !window.is_empty() && corrected as f64 > LOW_SIGNAL_FRACTION * window.len() as f64;
        if low_signal {
            self.mark_low_signal(start.max(0.0), mark);
        }
        let covers = match (window.first(), window.last()) {
            (Some(first), Some(last)) => {
                first.at <= start + RUN_COVER_SLACK_SECS
                    && last.at >= mark - RUN_COVER_SLACK_SECS
                    && window.iter().all(|b| b.run == first.run)
            }
            _ => false,
        };
        let ms = (!low_signal && covers && window.len() >= 2).then(|| {
            let diffs: Vec<f64> = window.windows(2).map(|w| w[1].rr_ms - w[0].rr_ms).collect();
            root_mean_square(&diffs)
        });
        events.push(HrvEvent::Rmssd { at: mark, ms });
    }

    fn mark_low_signal(&mut self, start: f64, end: f64) {
        self.open.push((start, end));
        self.open.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut merged: Vec<(f64, f64)> = Vec::new();
        for &(s, e) in &self.open {
            match merged.last_mut() {
                Some(last) if s <= last.1 => last.1 = last.1.max(e),
                _ => merged.push((s, e)),
            }
        }
        self.open = merged;
    }

    fn close_stretches(&mut self, until: f64, events: &mut Vec<HrvEvent>) {
        while let Some(&(start, end)) = self.open.first() {
            if end >= until {
                break;
            }
            self.open.remove(0);
            self.stretches.push((start, end));
            events.push(HrvEvent::LowSignal { start, end });
        }
    }
}

pub fn root_mean_square(values: &[f64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    (values.iter().map(|v| v * v).sum::<f64>() / values.len() as f64).sqrt()
}

pub fn standard_deviation(values: &[f64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mean = values.iter().sum::<f64>() / values.len() as f64;
    root_mean_square(&values.iter().map(|v| v - mean).collect::<Vec<_>>())
}
