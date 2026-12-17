//! Plain-text views of a sit's summary for `pulse summary`. Numbers come
//! with a plain explanation and no judgment.

use chrono::DateTime;
use pulse_core::analysis::summary::{Measure, Summary};
use pulse_core::seal::Caption;
use pulse_core::session::Session;

const LABEL_WIDTH: usize = 18;
const PRACTICE_WIDTH: usize = 12;
const NO_BREATH: &str = "no breath data   this sit has no chest movement recording";
const SHORT_BREATH: &str = "too short to say   needs at least 3 full breaths";

pub fn clock(secs: f64) -> String {
    let total = secs.max(0.0).round() as u64;
    let (hours, minutes, seconds) = (total / 3600, (total % 3600) / 60, total % 60);
    if hours > 0 {
        format!("{hours}:{minutes:02}:{seconds:02}")
    } else {
        format!("{minutes}:{seconds:02}")
    }
}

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
    let m = &summary.measures;
    let no_breath = m.breath_rate == Measure::NoBreathData;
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
    lines.push(row(
        "heart rate",
        &heart_rate_text(m.mean_heart_rate, m.plateau_heart_rate),
    ));
    lines.push(row(
        "settling time",
        &match m.settling_secs {
            Measure::Measured(t) => format!(
                "{}   when your heart rate came within 3 bpm of where it settled",
                clock(t)
            ),
            Measure::NoSettlingPoint => {
                "no settling point   your heart rate never held within 3 bpm of where it ended up"
                    .to_string()
            }
            _ => "too short to say   needs a sit of at least 5 minutes".to_string(),
        },
    ));
    lines.push(row(
        "breathing",
        &match m.breath_rate {
            Measure::Measured(rate) => {
                format!("{rate:.1} breaths a minute   the middle value across the sit")
            }
            Measure::NoBreathData => NO_BREATH.to_string(),
            _ => SHORT_BREATH.to_string(),
        },
    ));
    lines.push(row(
        "heart and breath",
        &match m.swing_bpm {
            Measure::Measured(swing) => {
                format!("{swing:.0} bpm   how far your heart rate rose and fell within each breath")
            }
            Measure::NoBreathData => NO_BREATH.to_string(),
            _ => SHORT_BREATH.to_string(),
        },
    ));
    lines.push(row(
        "in step",
        &if no_breath {
            NO_BREATH.to_string()
        } else if m.in_step_count == 0 {
            "none".to_string()
        } else {
            format!(
                "{} {}, {} in total   breaths where heart and breath moved together",
                m.in_step_count,
                if m.in_step_count == 1 {
                    "stretch"
                } else {
                    "stretches"
                },
                clock(m.in_step_secs)
            )
        },
    ));
    lines.push(row(
        "HRV (RMSSD)",
        &ms_text(
            m.rmssd_ms,
            "how much the gap between beats changes from one beat to the next",
        ),
    ));
    lines.push(row(
        "HRV (SDNN)",
        &ms_text(m.sdnn_ms, "the overall spread of the gaps between beats"),
    ));
    lines.push(row(
        "movement",
        &if no_breath {
            "no movement data".to_string()
        } else {
            match m.movement_count {
                0 => "none".to_string(),
                1 => "1 moment".to_string(),
                n => format!("{n} moments"),
            }
        },
    ));
    let low_signal = if m.low_signal_secs > 0.0 {
        format!("{} of low signal", clock(m.low_signal_secs))
    } else {
        "no low-signal stretches".to_string()
    };
    lines.push(row(
        "signal",
        &format!(
            "{:.1}% of beats corrected; {low_signal}",
            m.corrected_percent
        ),
    ));
    lines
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

fn row(label: &str, text: &str) -> String {
    format!("{label:<LABEL_WIDTH$}{text}")
}

fn heart_rate_text(mean: Measure, plateau: Measure) -> String {
    match (mean, plateau) {
        (Measure::Measured(mean), Measure::Measured(plateau)) => {
            format!("{mean:.0} bpm on average, settling to {plateau:.0}")
        }
        (Measure::Measured(mean), _) => format!("{mean:.0} bpm on average"),
        _ => "too short to say   needs a minute of heartbeats".to_string(),
    }
}

fn ms_text(measure: Measure, explanation: &str) -> String {
    match measure {
        Measure::Measured(ms) => format!("{ms:.0} ms   {explanation}"),
        _ => "too short to say   needs a minute of clean heartbeats".to_string(),
    }
}

fn long_date(started_at: &str) -> String {
    DateTime::parse_from_rfc3339(started_at).map_or_else(
        |_| started_at.to_string(),
        |t| t.format("%A %-d %B %Y, %-I:%M %P").to_string(),
    )
}
