//! The Corona scene in the terminal: lines that move with the heart around a
//! seal that writes itself one breath at a time.

use std::io::{self, Write};

use anyhow::Result;
use crossterm::terminal;
use pulse_core::palette::{Theme, paper, practice_ink};
use pulse_core::seal::Seal;

use crate::canvas::{Job, NOTE_PROMPT, note_job, reveal_job};
use crate::darkroom::caption;
use crate::painter::Painter;
use crate::sit::{Frame, RevealFrame, SitView};
use crate::term::caps::{Caps, Graphics};
use crate::term::{LIVE_EDGE, kitty};

pub struct CoronaView {
    painter: Painter,
    caps: Caps,
}

impl CoronaView {
    pub fn new(caps: Caps) -> CoronaView {
        CoronaView {
            painter: Painter::spawn(caps, paper(Theme::Dark), io::stdout()),
            caps,
        }
    }
}

impl SitView for CoronaView {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()> {
        if !self.painter.due(frame.motion) {
            return Ok(());
        }
        let size = terminal::size()?;
        self.painter.paint(Job::Picture {
            drawing: frame.scene.frame(frame.scene_now, frame.motion),
            develop: None,
            ink: practice_ink(frame.practice, Theme::Dark),
            edge: LIVE_EDGE,
            size,
            lines: caption(frame),
        })?;
        Ok(())
    }

    fn render_reveal(&mut self, reveal: &RevealFrame<'_>) -> Result<()> {
        show_reveal(&mut self.painter, reveal)
    }

    fn render_note(&mut self, seal: Option<&Seal>, text: &str) -> Result<()> {
        show_note(&mut self.painter, seal, text)
    }
}

impl Drop for CoronaView {
    fn drop(&mut self) {
        self.painter.finish();
        forget_images(&mut io::stdout(), &self.caps);
    }
}

pub fn show_reveal(painter: &mut Painter, reveal: &RevealFrame<'_>) -> Result<()> {
    let finished = reveal.t >= reveal.scene.reveal_secs(reveal.motion);
    if !finished && !painter.due(reveal.motion) {
        return Ok(());
    }
    let size = terminal::size()?;
    painter.paint(reveal_job(
        reveal.scene,
        reveal.seal,
        reveal.t,
        reveal.motion,
        size,
    ))?;
    Ok(())
}

pub fn show_note(painter: &mut Painter, seal: Option<&Seal>, text: &str) -> Result<()> {
    let size = terminal::size()?;
    let job = match seal {
        Some(seal) => note_job(seal, text, size),
        None => Job::Text {
            size,
            lines: vec![NOTE_PROMPT.to_string(), format!("{text}▏")],
        },
    };
    painter.paint(job)?;
    Ok(())
}

pub fn forget_images(out: &mut impl Write, caps: &Caps) {
    if caps.graphics == Graphics::Kitty {
        let _ = out.write_all(kitty::clear().as_bytes());
        let _ = out.flush();
    }
}
