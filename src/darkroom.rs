use std::io::{self, Stdout, Write};

use anyhow::Result;
use crossterm::cursor::{Hide, MoveTo, Show};
use crossterm::style::{Color, Print, SetBackgroundColor, SetForegroundColor};
use crossterm::terminal::{self, Clear, ClearType, EnterAlternateScreen, LeaveAlternateScreen};
use crossterm::{execute, queue};
use pulse_core::draw::Rgb;
use pulse_core::seal::Seal;
use pulse_core::sit::{Phase, StreamSet};

use crate::corona::{forget_images, show_note, show_reveal};
use crate::painter::Painter;
use crate::sit::{Frame, RevealFrame, SitView};
use crate::term::caps::Caps;

const PAPER: (u8, u8, u8) = (20, 18, 16);
const DOT_REST: (u8, u8, u8) = (58, 51, 44);
const DOT_PEAK: (u8, u8, u8) = (201, 183, 156);
const INK: (u8, u8, u8) = (120, 108, 96);
const DOT: &str = "●";

pub struct TerminalGuard;

impl TerminalGuard {
    pub fn enter() -> io::Result<TerminalGuard> {
        terminal::enable_raw_mode()?;
        execute!(io::stdout(), EnterAlternateScreen, Hide)?;
        Ok(TerminalGuard)
    }
}

impl Drop for TerminalGuard {
    fn drop(&mut self) {
        let _ = execute!(io::stdout(), Show, LeaveAlternateScreen);
        let _ = terminal::disable_raw_mode();
    }
}

pub fn caption(frame: &Frame<'_>) -> Vec<String> {
    match frame.phase {
        Phase::Listening { contact_hint } => {
            let mut lines = vec!["listening for your heart…".to_string()];
            if contact_hint {
                lines.push(
                    "no skin contact yet. wet the strap's electrodes and wait a moment."
                        .to_string(),
                );
            }
            lines
        }
        Phase::StartingStreams => vec!["waking the strap's sensors…".to_string()],
        Phase::StreamsUnavailable { available } => vec![
            format!("the strap didn't start {}.", missing(available)),
            "enter to continue with what's available · q to quit".to_string(),
        ],
        Phase::Arrival { streams } => vec![
            arrival_line(frame.practice, frame.minutes, streams, frame.marking),
            "enter to begin · q to quit".to_string(),
        ],
        Phase::Sitting { .. } if frame.show_time => frame
            .elapsed
            .map(|elapsed| vec![clock_text(elapsed)])
            .unwrap_or_default(),
        Phase::Sitting { .. } | Phase::Done => Vec::new(),
    }
}

fn missing(available: StreamSet) -> &'static str {
    match (available.ecg, available.acc) {
        (false, false) => "ECG or breath sensing",
        (true, false) => "breath sensing",
        (false, true) => "ECG",
        (true, true) => "anything it was missing",
    }
}

fn arrival_line(practice: &str, minutes: Option<u32>, streams: StreamSet, marking: bool) -> String {
    let length = minutes.map_or_else(|| "open-ended".to_string(), |m| format!("{m} min"));
    let recording = match (streams.ecg, streams.acc) {
        (true, true) => "",
        (false, false) => " · heartbeats only",
        (true, false) => " · no breath sensing",
        (false, true) => " · no ECG",
    };
    let marking = if marking { " · marking breaths" } else { "" };
    format!("{practice} · {length}{recording}{marking}")
}

fn clock_text(elapsed: f64) -> String {
    let total = elapsed.max(0.0) as u64;
    format!("{}:{:02}", total / 60, total % 60)
}

#[derive(Debug, PartialEq, Eq)]
pub struct Placement {
    pub dot: Option<(u16, u16)>,
    pub lines: Vec<(u16, u16, String)>,
}

pub fn place(width: u16, height: u16, show_dot: bool, lines: &[String]) -> Placement {
    if width == 0 || height == 0 {
        return Placement {
            dot: None,
            lines: Vec::new(),
        };
    }
    let dot_row = height.saturating_sub(1) / 2;
    let placed = lines
        .iter()
        .enumerate()
        .filter_map(|(i, line)| {
            let row = dot_row
                .checked_add(2)?
                .checked_add(u16::try_from(i).ok()?)?;
            if row >= height {
                return None;
            }
            let text: String = line.chars().take(usize::from(width)).collect();
            let len = u16::try_from(text.chars().count()).ok()?;
            Some(((width - len) / 2, row, text))
        })
        .collect();
    Placement {
        dot: show_dot.then_some((width / 2, dot_row)),
        lines: placed,
    }
}

pub fn dot_color(glow: f32) -> Color {
    let t = glow.clamp(0.0, 1.0);
    let mix = |a: u8, b: u8| (f32::from(a) + (f32::from(b) - f32::from(a)) * t).round() as u8;
    Color::Rgb {
        r: mix(DOT_REST.0, DOT_PEAK.0),
        g: mix(DOT_REST.1, DOT_PEAK.1),
        b: mix(DOT_REST.2, DOT_PEAK.2),
    }
}

fn rgb((r, g, b): (u8, u8, u8)) -> Color {
    Color::Rgb { r, g, b }
}

pub struct DarkroomView {
    out: Stdout,
    last: Option<(u16, u16, Vec<String>)>,
    painter: Painter,
    caps: Caps,
}

impl DarkroomView {
    pub fn new(caps: Caps) -> DarkroomView {
        DarkroomView {
            out: io::stdout(),
            last: None,
            painter: Painter::spawn(caps, Rgb(PAPER.0, PAPER.1, PAPER.2), io::stdout()),
            caps,
        }
    }

    fn clear_with(&mut self, placement: &Placement) -> io::Result<()> {
        queue!(
            self.out,
            SetBackgroundColor(rgb(PAPER)),
            Clear(ClearType::All),
            SetForegroundColor(rgb(INK))
        )?;
        for (x, y, text) in &placement.lines {
            queue!(self.out, MoveTo(*x, *y), Print(text))?;
        }
        Ok(())
    }
}

impl Drop for DarkroomView {
    fn drop(&mut self) {
        self.painter.finish();
        forget_images(&mut self.out, &self.caps);
    }
}

impl SitView for DarkroomView {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()> {
        let (width, height) = terminal::size()?;
        let lines = caption(frame);
        let show_dot = match frame.phase {
            Phase::Sitting { .. } => frame.dot,
            Phase::Done => false,
            _ => true,
        };
        let placement = place(width, height, show_dot, &lines);
        let key = (width, height, lines);
        if self.last.as_ref() != Some(&key) {
            self.clear_with(&placement)?;
            self.last = Some(key);
        }
        if let Some((x, y)) = placement.dot {
            queue!(
                self.out,
                MoveTo(x, y),
                SetForegroundColor(dot_color(frame.glow)),
                Print(DOT)
            )?;
        }
        self.out.flush()?;
        Ok(())
    }

    fn render_reveal(&mut self, reveal: &RevealFrame<'_>) -> Result<()> {
        show_reveal(&mut self.painter, reveal)
    }

    fn render_note(&mut self, seal: Option<&Seal>, text: &str) -> Result<()> {
        show_note(&mut self.painter, seal, text)
    }
}
