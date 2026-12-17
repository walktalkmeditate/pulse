//! Puts scene frames, reveals, and the finished seal on the sit's screen, with
//! caption lines under the picture. `compose` is pure; `Canvas` paces and
//! writes.

use std::io::{self, Write};
use std::time::Instant;

use pulse_core::draw::{Drawing, Rgb};
use pulse_core::palette::{Theme, practice_ink};
use pulse_core::scene::{Motion, Reveal, SceneState};
use pulse_core::seal::Seal;

use crate::report;
use crate::term::caps::{Caps, ColorDepth, Graphics};
use crate::term::{LIVE_EDGE, Placement, STILL_EDGE, ink, kitty, move_to, picture, square};

pub const NOTE_PROMPT: &str = "a word about this sit? enter to save · esc to skip";
const CAPTION: Rgb = Rgb(150, 144, 134);

pub struct Canvas {
    caps: Caps,
    paper: Rgb,
    last: String,
    drawn_at: Option<Instant>,
    layout: Option<((u16, u16), usize)>,
}

pub struct Picture<'a> {
    pub drawing: &'a Drawing,
    pub develop: Option<f64>,
    pub ink: Rgb,
    pub edge: usize,
}

impl Canvas {
    pub fn new(caps: Caps, paper: Rgb) -> Canvas {
        Canvas {
            caps,
            paper,
            last: String::new(),
            drawn_at: None,
            layout: None,
        }
    }

    pub fn due(&self, motion: Motion) -> bool {
        let interval = match (motion, self.caps.graphics) {
            (Motion::Reduced, _) => 1.0,
            (Motion::Full, Graphics::Kitty) => 0.05,
            (Motion::Full, _) => 0.1,
        };
        self.drawn_at
            .is_none_or(|at| at.elapsed().as_secs_f64() >= interval - 0.001)
    }

    pub fn show(&mut self, out: &mut impl Write, escapes: String) -> io::Result<()> {
        self.drawn_at = Some(Instant::now());
        if escapes == self.last {
            return Ok(());
        }
        out.write_all(escapes.as_bytes())?;
        out.flush()?;
        self.last = escapes;
        Ok(())
    }

    pub fn compose(
        &mut self,
        picture_: &Picture<'_>,
        size: (u16, u16),
        lines: &[String],
    ) -> String {
        let mut out = self.clear_if_moved(size, lines.len());
        out.push_str(&compose(&self.caps, self.paper, picture_, size, lines));
        out
    }

    pub fn text(&mut self, size: (u16, u16), lines: &[String]) -> String {
        let mut out = self.clear_if_moved(size, lines.len());
        out.push_str(&caption_colors(self.caps.color, self.paper));
        let top = size.1.saturating_sub(lines.len() as u16) / 2;
        for (i, line) in lines.iter().enumerate() {
            let col = size.0.saturating_sub(line.chars().count() as u16) / 2;
            out.push_str(&move_to(col, top + i as u16));
            out.push_str(line);
        }
        out
    }

    fn clear_if_moved(&mut self, size: (u16, u16), lines: usize) -> String {
        if self.layout == Some((size, lines)) {
            return String::new();
        }
        self.layout = Some((size, lines));
        let mut out = String::new();
        if self.caps.graphics == Graphics::Kitty {
            out.push_str(kitty::clear());
        }
        out.push_str(&caption_colors(self.caps.color, self.paper));
        out.push_str("\x1b[2J");
        out
    }

    pub fn reveal(
        &mut self,
        scene: &SceneState,
        seal: &Seal,
        t: f64,
        motion: Motion,
        size: (u16, u16),
    ) -> String {
        let ink_color = practice_ink(&seal.practice, Theme::Dark);
        let done = t >= scene.reveal_secs(motion);
        let lines = if done {
            vec![report::seal_caption(&seal.caption)]
        } else {
            Vec::new()
        };
        let edge = if done { STILL_EDGE } else { LIVE_EDGE };
        match scene.reveal(seal, t, motion) {
            Reveal::Drawing(drawing) => self.compose(
                &Picture {
                    drawing: &drawing,
                    develop: None,
                    ink: ink_color,
                    edge,
                },
                size,
                &lines,
            ),
            Reveal::Develop { seal: drawing, t } => self.compose(
                &Picture {
                    drawing: &drawing,
                    develop: Some(t),
                    ink: ink_color,
                    edge,
                },
                size,
                &lines,
            ),
        }
    }

    pub fn note(&mut self, seal: &Seal, text: &str, size: (u16, u16)) -> String {
        let lines = vec![
            report::seal_caption(&seal.caption),
            String::new(),
            NOTE_PROMPT.to_string(),
            format!("{text}▏"),
        ];
        self.compose(
            &Picture {
                drawing: &seal.drawing(),
                develop: None,
                ink: practice_ink(&seal.practice, Theme::Dark),
                edge: STILL_EDGE,
            },
            size,
            &lines,
        )
    }
}

pub fn compose(
    caps: &Caps,
    paper: Rgb,
    picture_: &Picture<'_>,
    (width, height): (u16, u16),
    lines: &[String],
) -> String {
    let reserved = lines.len() as u16 + 1;
    let region = square(width, height, reserved);
    let mut map = ink(
        picture_.drawing,
        caps,
        region.cols,
        region.rows,
        picture_.edge,
    );
    if let Some(t) = picture_.develop {
        map = map.develop(t);
    }
    let surface = map.paint(picture_.ink, paper);
    let mut out = picture(caps, &surface, paper, region, Placement::InPlace);
    let first_line = region.row + region.rows + 1;
    out.push_str(&caption_colors(caps.color, paper));
    for (i, line) in lines.iter().enumerate() {
        let row = first_line + i as u16;
        if row >= height {
            break;
        }
        let text: String = line.chars().take(usize::from(width)).collect();
        let col = width.saturating_sub(text.chars().count() as u16) / 2;
        out.push_str(&move_to(0, row));
        out.push_str("\x1b[2K");
        out.push_str(&move_to(col, row));
        out.push_str(&text);
    }
    out
}

fn caption_colors(depth: ColorDepth, paper: Rgb) -> String {
    match depth {
        ColorDepth::Truecolor => format!(
            "\x1b[48;2;{};{};{}m\x1b[38;2;{};{};{}m",
            paper.0, paper.1, paper.2, CAPTION.0, CAPTION.1, CAPTION.2
        ),
        _ => "\x1b[0m".to_string(),
    }
}
