//! The Corona scene in the terminal: lines that move with the heart around a
//! seal that writes itself one breath at a time.

use std::io::{self, Stdout, Write};

use anyhow::Result;
use crossterm::terminal;
use pulse_core::palette::{Theme, paper, practice_ink};
use pulse_core::seal::Seal;

use crate::canvas::{Canvas, NOTE_PROMPT, Picture};
use crate::darkroom::caption;
use crate::sit::{Frame, RevealFrame, SitView};
use crate::term::caps::{Caps, Graphics};
use crate::term::{LIVE_EDGE, kitty};

pub struct CoronaView {
    out: Stdout,
    canvas: Canvas,
    caps: Caps,
}

impl CoronaView {
    pub fn new(caps: Caps) -> CoronaView {
        CoronaView {
            out: io::stdout(),
            canvas: Canvas::new(caps, paper(Theme::Dark)),
            caps,
        }
    }
}

impl SitView for CoronaView {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()> {
        if !self.canvas.due(frame.motion) {
            return Ok(());
        }
        let size = terminal::size()?;
        let drawing = frame.scene.frame(frame.scene_now, frame.motion);
        let escapes = self.canvas.compose(
            &Picture {
                drawing: &drawing,
                develop: None,
                ink: practice_ink(frame.practice, Theme::Dark),
                edge: LIVE_EDGE,
            },
            size,
            &caption(frame),
        );
        self.canvas.show(&mut self.out, escapes)?;
        Ok(())
    }

    fn render_reveal(&mut self, reveal: &RevealFrame<'_>) -> Result<()> {
        show_reveal(&mut self.canvas, &mut self.out, reveal)
    }

    fn render_note(&mut self, seal: Option<&Seal>, text: &str) -> Result<()> {
        show_note(&mut self.canvas, &mut self.out, seal, text)
    }
}

impl Drop for CoronaView {
    fn drop(&mut self) {
        forget_images(&mut self.out, &self.caps);
    }
}

pub fn show_reveal(canvas: &mut Canvas, out: &mut Stdout, reveal: &RevealFrame<'_>) -> Result<()> {
    let finished = reveal.t >= reveal.scene.reveal_secs(reveal.motion);
    if !finished && !canvas.due(reveal.motion) {
        return Ok(());
    }
    let size = terminal::size()?;
    let escapes = canvas.reveal(reveal.scene, reveal.seal, reveal.t, reveal.motion, size);
    canvas.show(out, escapes)?;
    Ok(())
}

pub fn show_note(
    canvas: &mut Canvas,
    out: &mut Stdout,
    seal: Option<&Seal>,
    text: &str,
) -> Result<()> {
    let size = terminal::size()?;
    let escapes = match seal {
        Some(seal) => canvas.note(seal, text, size),
        None => canvas.text(size, &[NOTE_PROMPT.to_string(), format!("{text}▏")]),
    };
    canvas.show(out, escapes)?;
    Ok(())
}

pub fn forget_images(out: &mut impl Write, caps: &Caps) {
    if caps.graphics == Graphics::Kitty {
        let _ = out.write_all(kitty::clear().as_bytes());
        let _ = out.flush();
    }
}
