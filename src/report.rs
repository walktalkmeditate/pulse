//! Plain-text views of a sit's summary for `pulse summary`. Numbers come
//! with a plain explanation and no judgment.

use chrono::DateTime;
pub use pulse_core::analysis::summary::clock;
use pulse_core::analysis::summary::{Measure, Summary, rows};
use pulse_core::seal::Caption;
use pulse_core::session::Session;

const LABEL_WIDTH: usize = 18;
const PRACTICE_WIDTH: usize = 12;

pub fn list_line(summary: &Summary) -> String {
    let m = &summary.measures;
    let when = summary
        .started_at
        .get(..16)
        .map_or_else(|| summary.started_at.clone(), |s| s.replacen('T', " ", 1));
    let mut parts = vec![format!(
        "{when}  {:<PRACTICE_WIDTH$}  {}",
        summary.practice,
        minutes(summary.duration_secs)
    )];
    parts.push(match m.settling_secs {
        Measure::Measured(t) => format!("settled {}", clock(t)),
        Measure::NoSettlingPoint => "no settling point".to_string(),
        _ => "settling too short to say".to_string(),
    });
    parts.push(match m.breath_rate {
        Measure::Measured(rate) => format!("{rate:.1} breaths/min"),
        Measure::NoBreathData => "no breath data".to_string(),
        _ => "breathing too short to say".to_string(),
    });
    match m.swing_bpm {
        Measure::Measured(swing) => parts.push(format!("swing {swing:.0} bpm")),
        Measure::NoBreathData => {}
        _ => parts.push("swing too short to say".to_string()),
    }
    parts.join("  ")
}

pub fn details(session: &Session, summary: &Summary) -> Vec<String> {
    let mut lines = vec![format!(
        "{} · {} · {}",
        summary.practice,
        long_date(&summary.started_at),
        minutes(summary.duration_secs)
    )];
    if let Some(note) = &session.note {
        lines.push(format!("\"{note}\""));
    }
    lines.push(String::new());
    for row in rows(summary) {
        let text = if row.explanation.is_empty() {
            row.value
        } else {
            format!("{}   {}", row.value, row.explanation)
        };
        lines.push(format!("{:<LABEL_WIDTH$}{text}", row.label));
    }
    lines
}

pub fn after_save(simulated: bool) -> String {
    let flag = if simulated { " --simulated" } else { "" };
    format!("look at it with `pulse open{flag}`")
}

pub fn seal_caption(caption: &Caption) -> String {
    format!(
        "{} · {} · {}",
        caption.practice,
        long_date(&caption.started_at),
        sit_length(caption.minutes)
    )
}

pub fn sit_length(minutes: u32) -> String {
    if minutes == 0 {
        "<1 min".to_string()
    } else {
        format!("{minutes} min")
    }
}

fn minutes(secs: f64) -> String {
    if secs < 60.0 {
        "<1 min".to_string()
    } else {
        format!("{} min", (secs / 60.0).round())
    }
}

fn long_date(started_at: &str) -> String {
    DateTime::parse_from_rfc3339(started_at).map_or_else(
        |_| started_at.to_string(),
        |t| t.format("%A %-d %B %Y, %-I:%M %P").to_string(),
    )
}
