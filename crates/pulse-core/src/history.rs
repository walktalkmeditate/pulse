//! Numbers across sits for a practice's page: each sit's heart-rate curve over
//! its first 20 minutes, a measure week by week, and the practice's portrait.

use serde::{Deserialize, Serialize};

use crate::analysis::summary::{Measure, Summary};
use crate::analysis::{Analysis, GapKind, Output, analyze, session_duration};
use crate::seal::{Seal, SealInput, within};
use crate::session::Session;

pub const CURVE_STEP_SECS: f64 = 30.0;
pub const CURVE_STEPS: usize = 40;
const PORTRAIT_SITS: usize = 3;
const LINE_BREAK_DAYS: i64 = 14;

/// What a list of sits keeps of each one, so that lists, the seal wall and
/// the practice pages never reopen a session.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summarized {
    pub summary: Summary,
    pub seal: Seal,
    pub curve: Vec<Option<f64>>,
}

pub fn summarize(session: &Session) -> Summarized {
    let analysis = analyze(session);
    let duration = session_duration(session);
    let seal = Seal::build(&SealInput::from_analysis(session, &analysis));
    let curve = curve(&analysis, duration);
    Summarized {
        summary: Summary::new(session, analysis.measures, duration),
        seal,
        curve,
    }
}

/// The mean heart rate in each 30 s of the first 20 minutes, outside low
/// signal and lost contact; blank where there is none or the sit has ended.
pub fn curve(analysis: &Analysis, duration: f64) -> Vec<Option<f64>> {
    let mut hidden = Vec::new();
    for output in &analysis.outputs {
        match *output {
            Output::LowSignal { start, end }
            | Output::Gap {
                start,
                end,
                kind: GapKind::Heart,
            } => hidden.push((start, end)),
            _ => {}
        }
    }
    let mut steps = vec![(0.0, 0usize); CURVE_STEPS];
    for output in &analysis.outputs {
        if let Output::HeartRate { at, bpm } = *output {
            let step = (at / CURVE_STEP_SECS).floor();
            if (0.0..CURVE_STEPS as f64).contains(&step) && at < duration && !within(&hidden, at) {
                let (sum, count) = &mut steps[step as usize];
                *sum += bpm;
                *count += 1;
            }
        }
    }
    steps
        .iter()
        .enumerate()
        .map(|(step, &(sum, count))| {
            (count > 0 && (step as f64) * CURVE_STEP_SECS < duration).then(|| sum / count as f64)
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Dot {
    pub started_at: String,
    pub value: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeekPoint {
    pub week: String,
    pub median: f64,
    pub count: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Missing {
    pub started_at: String,
    pub kind: Measure,
}

/// One measure of one practice over the weeks: a dot per measured sit, the
/// weekly medians as runs of a line, and the sits the measure is missing for.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Weeks {
    pub dots: Vec<Dot>,
    pub line: Vec<Vec<WeekPoint>>,
    pub missing: Vec<Missing>,
}

/// Each sit lands in the week, Monday to Sunday, of its own local date. A new
/// run of the line starts after two weeks in a row without a measured sit,
/// and there is no line until two weeks have one.
pub fn weeks(points: &[(String, Measure)]) -> Weeks {
    let mut dots = Vec::new();
    let mut missing = Vec::new();
    let mut by_week: Vec<(i64, f64)> = Vec::new();
    for (started_at, measure) in points {
        match measure.value() {
            Some(value) => {
                if let Some(day) = local_day(started_at) {
                    by_week.push((day - (day + 3).rem_euclid(7), value));
                }
                dots.push(Dot {
                    started_at: started_at.clone(),
                    value,
                });
            }
            None => missing.push(Missing {
                started_at: started_at.clone(),
                kind: *measure,
            }),
        }
    }
    by_week.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)));
    let mut medians: Vec<(i64, f64, usize)> = Vec::new();
    for chunk in by_week.chunk_by(|a, b| a.0 == b.0) {
        let values: Vec<f64> = chunk.iter().map(|&(_, v)| v).collect();
        medians.push((chunk[0].0, percentile(&values, 0.5), values.len()));
    }
    let mut line: Vec<Vec<WeekPoint>> = Vec::new();
    if medians.len() >= 2 {
        let mut previous: Option<i64> = None;
        for &(week, median, count) in &medians {
            let point = WeekPoint {
                week: civil(week),
                median,
                count,
            };
            match (previous, line.last_mut()) {
                (Some(before), Some(run)) if week - before <= LINE_BREAK_DAYS => run.push(point),
                _ => line.push(vec![point]),
            }
            previous = Some(week);
        }
    }
    Weeks {
        dots,
        line,
        missing,
    }
}

/// A moment of a practice's portrait: the median heart rate and the middle half
/// (25th to 75th percentile) of the sits there.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Band {
    pub median: f64,
    pub low: f64,
    pub high: f64,
}

/// Step by step across the curves, a band wherever at least three sits have a
/// value.
pub fn portrait(curves: &[Vec<Option<f64>>]) -> Vec<Option<Band>> {
    let steps = curves.iter().map(Vec::len).max().unwrap_or(0);
    (0..steps)
        .map(|step| {
            let mut values: Vec<f64> = curves
                .iter()
                .filter_map(|curve| curve.get(step).copied().flatten())
                .collect();
            (values.len() >= PORTRAIT_SITS).then(|| {
                values.sort_by(f64::total_cmp);
                Band {
                    median: percentile(&values, 0.5),
                    low: percentile(&values, 0.25),
                    high: percentile(&values, 0.75),
                }
            })
        })
        .collect()
}

/// Linear interpolation between closest ranks of sorted values.
fn percentile(sorted: &[f64], p: f64) -> f64 {
    let rank = (sorted.len() - 1) as f64 * p;
    let below = rank.floor() as usize;
    let above = (below + 1).min(sorted.len() - 1);
    sorted[below] + (rank - below as f64) * (sorted[above] - sorted[below])
}

/// Days since 1970-01-01 of the local date that starts `started_at`.
fn local_day(started_at: &str) -> Option<i64> {
    let number = |range: std::ops::Range<usize>| started_at.get(range)?.parse::<i64>().ok();
    let (year, month, day) = (number(0..4)?, number(5..7)?, number(8..10)?);
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let of_era = year - era * 400;
    let of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let of_era_days = of_era * 365 + of_era / 4 - of_era / 100 + of_year;
    Some(era * 146_097 + of_era_days - 719_468)
}

/// The date `days` after 1970-01-01, as YYYY-MM-DD.
fn civil(days: i64) -> String {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let of_era = z - era * 146_097;
    let year_of_era = (of_era - of_era / 1460 + of_era / 36_524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted = (5 * of_year + 2) / 153;
    let day = of_year - (153 * shifted + 2) / 5 + 1;
    let month = if shifted < 10 {
        shifted + 3
    } else {
        shifted - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}
