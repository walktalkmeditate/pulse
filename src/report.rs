//! Plain-text views for the terminal: a sit's summary for `pulse summary`,
//! with each number explained and never judged, and what `pulse export` and
//! `pulse import` did.

use std::path::Path;

use chrono::DateTime;
pub use pulse_core::analysis::summary::clock;
use pulse_core::analysis::summary::{Measure, Summary, rows};
use pulse_core::seal::Caption;
use pulse_core::session::Session;

use crate::export::Exported;
use crate::import::ImportReport;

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

/// "exported 214 sits to pulse-sits-2026-12-17.zip (612 MB)".
pub fn exported_all_line(exported: &Exported, cwd: &Path) -> String {
    format!(
        "exported {} {} to {} ({})",
        exported.count,
        if exported.count == 1 { "sit" } else { "sits" },
        shown(&exported.path, cwd),
        size_text(exported.bytes)
    )
}

/// "exported 2026-12-17_0640_zazen.pulse.json to … (3 MB)".
pub fn exported_one_line(sit: &str, exported: &Exported, cwd: &Path) -> String {
    format!(
        "exported {sit} to {} ({})",
        shown(&exported.path, cwd),
        size_text(exported.bytes)
    )
}

/// A file size in decimal kilobytes, megabytes or gigabytes.
pub fn size_text(bytes: u64) -> String {
    let bytes = bytes as f64;
    if bytes < 1e6 {
        format!("{} KB", (bytes / 1e3).ceil().max(1.0))
    } else if bytes < 1e9 {
        format!("{} MB", (bytes / 1e6).round())
    } else {
        format!("{:.1} GB", bytes / 1e9)
    }
}

/// "added 12 sits · 3 were already here", then each file that couldn't be read.
pub fn import_lines(report: &ImportReport) -> Vec<String> {
    let mut first = match report.added.len() {
        0 => "nothing new to add".to_string(),
        1 => "added 1 sit".to_string(),
        n => format!("added {n} sits"),
    };
    match report.skipped {
        0 => {}
        1 => first.push_str(" · 1 was already here"),
        n => first.push_str(&format!(" · {n} were already here")),
    }
    let mut lines = vec![first];
    if !report.invalid.is_empty() {
        lines.push(format!("couldn't read {}:", report.invalid.len()));
        lines.extend(
            report.invalid.iter().map(|invalid| {
                format!("  {}: {}", as_text(&invalid.name), as_text(&invalid.reason))
            }),
        );
    }
    lines
}

/// `text` with its control characters written out, so a name from someone
/// else's zip can't move the cursor, recolor or retitle the terminal.
fn as_text(text: &str) -> String {
    text.chars()
        .map(|c| {
            if c.is_control() {
                c.escape_default().to_string()
            } else {
                c.to_string()
            }
        })
        .collect()
}

/// A path as typed: relative to `cwd` when it lies inside it.
fn shown(path: &Path, cwd: &Path) -> String {
    path.strip_prefix(cwd).map_or_else(
        |_| path.display().to_string(),
        |inside| inside.display().to_string(),
    )
}
