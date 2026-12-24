//! Puts scene frames, reveals, and the finished seal on the sit's screen, with
//! caption lines under the picture. The picture keeps one place for the whole
//! sit, so captions can come and go without moving it, and `Canvas` redraws
//! only what changed. Views describe what to draw as `Job`s.

use std::io::{self, Write};

use pulse_core::draw::{Drawing, Rgb};
use pulse_core::palette::{Theme, practice_ink};
use pulse_core::scene::{Motion, Reveal, SceneState};
use pulse_core::seal::Seal;

use crate::report;
use crate::term::braille::{background, foreground};
use crate::term::caps::{Caps, ColorDepth, Graphics};
use crate::term::{LIVE_EDGE, Placement, Region, STILL_EDGE, ink, kitty, move_to, picture, square};

pub const NOTE_PROMPT: &str = "a word about this sit? enter to save · esc to skip";
const CAPTION: Rgb = Rgb(150, 144, 134);
const CAPTION_ROWS: u16 = 4;

pub struct Canvas {
    caps: Caps,
    paper: Rgb,
    last: String,
    layout: Option<Layout>,
    drawn: Option<Drawn>,
    /// The kitty image on screen (1 or 2), so the next frame takes the other id; 0 for none.
    image: u32,
    captioned: Option<Vec<String>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Layout {
    Picture((u16, u16)),
    Text((u16, u16)),
}

#[derive(Debug, Clone, PartialEq)]
struct Drawn {
    drawing: Drawing,
    develop: Option<f64>,
    ink: Rgb,
    edge: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Job {
    Picture {
        drawing: Drawing,
        develop: Option<f64>,
        ink: Rgb,
        edge: usize,
        size: (u16, u16),
        lines: Vec<String>,
    },
    Text {
        size: (u16, u16),
        lines: Vec<String>,
    },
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
            layout: None,
            drawn: None,
            image: 0,
            captioned: None,
        }
    }

    pub fn show(&mut self, out: &mut impl Write, escapes: String) -> io::Result<()> {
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
        let mut out = self.clear_if_moved(Layout::Picture(size));
        let drawn = Drawn {
            drawing: picture_.drawing.clone(),
            develop: picture_.develop,
            ink: picture_.ink,
            edge: picture_.edge,
        };
        if self.drawn.as_ref() != Some(&drawn) {
            let image = if self.image == 1 { 2 } else { 1 };
            out.push_str(&draw(&self.caps, self.paper, picture_, size, image));
            if self.caps.graphics == Graphics::Kitty && self.image != 0 {
                out.push_str(&kitty::forget(self.image));
            }
            self.image = image;
            self.drawn = Some(drawn);
        }
        if self.captioned.as_deref() != Some(lines) {
            out.push_str(&captions(&self.caps, self.paper, size, lines));
            self.captioned = Some(lines.to_vec());
        }
        out
    }

    pub fn text(&mut self, size: (u16, u16), lines: &[String]) -> String {
        let mut out = self.clear_if_moved(Layout::Text(size));
        out.push_str(&caption_colors(self.caps.color, self.paper));
        let top = size.1.saturating_sub(lines.len() as u16) / 2;
        for (i, line) in lines.iter().enumerate() {
            let col = size.0.saturating_sub(line.chars().count() as u16) / 2;
            out.push_str(&move_to(col, top + i as u16));
            out.push_str(line);
        }
        out
    }

    fn clear_if_moved(&mut self, layout: Layout) -> String {
        if self.layout == Some(layout) {
            return String::new();
        }
        self.layout = Some(layout);
        self.drawn = None;
        self.image = 0;
        self.captioned = None;
        let mut out = String::new();
        if self.caps.graphics == Graphics::Kitty {
            out.push_str(kitty::clear());
        }
        out.push_str(&caption_colors(self.caps.color, self.paper));
        out.push_str("\x1b[2J");
        out
    }

    pub fn render(&mut self, job: &Job) -> String {
        match job {
            Job::Picture {
                drawing,
                develop,
                ink,
                edge,
                size,
                lines,
            } => self.compose(
                &Picture {
                    drawing,
                    develop: *develop,
                    ink: *ink,
                    edge: *edge,
                },
                *size,
                lines,
            ),
            Job::Text { size, lines } => self.text(*size, lines),
        }
    }

    pub fn reveal(
        &mut self,
        scene: &SceneState,
        seal: &Seal,
        t: f64,
        motion: Motion,
        size: (u16, u16),
    ) -> String {
        self.render(&reveal_job(scene, seal, t, motion, size))
    }

    pub fn note(&mut self, seal: &Seal, text: &str, size: (u16, u16)) -> String {
        self.render(&note_job(seal, text, size))
    }
}

pub fn reveal_job(
    scene: &SceneState,
    seal: &Seal,
    t: f64,
    motion: Motion,
    size: (u16, u16),
) -> Job {
    let done = t >= scene.reveal_secs(motion);
    let lines = if done {
        vec![report::seal_caption(&seal.caption)]
    } else {
        Vec::new()
    };
    let (drawing, develop) = match scene.reveal(seal, t, motion) {
        Reveal::Drawing(drawing) => (drawing, None),
        Reveal::Develop { seal, t } => (seal, Some(t)),
    };
    Job::Picture {
        drawing,
        develop,
        ink: practice_ink(&seal.practice, Theme::Dark),
        edge: if done { STILL_EDGE } else { LIVE_EDGE },
        size,
        lines,
    }
}

pub fn note_job(seal: &Seal, text: &str, size: (u16, u16)) -> Job {
    Job::Picture {
        drawing: seal.drawing(),
        develop: None,
        ink: practice_ink(&seal.practice, Theme::Dark),
        edge: STILL_EDGE,
        size,
        lines: vec![
            report::seal_caption(&seal.caption),
            String::new(),
            NOTE_PROMPT.to_string(),
            format!("{text}▏"),
        ],
    }
}

fn region((width, height): (u16, u16)) -> Region {
    square(width, height, CAPTION_ROWS + 1)
}

fn draw(caps: &Caps, paper: Rgb, picture_: &Picture<'_>, size: (u16, u16), image: u32) -> String {
    let region = region(size);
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
    picture(caps, &surface, paper, region, Placement::InPlace { image })
}

fn captions(caps: &Caps, paper: Rgb, size: (u16, u16), lines: &[String]) -> String {
    let (width, height) = size;
    let picture_ = region(size);
    let first_line = picture_.row + picture_.rows + 1;
    let mut out = caption_colors(caps.color, paper);
    for i in 0..lines.len().max(usize::from(CAPTION_ROWS)) {
        let row = first_line + i as u16;
        if row >= height {
            break;
        }
        out.push_str(&move_to(0, row));
        out.push_str("\x1b[2K");
        if let Some(line) = lines.get(i) {
            let text: String = line.chars().take(usize::from(width)).collect();
            let col = width.saturating_sub(text.chars().count() as u16) / 2;
            out.push_str(&move_to(col, row));
            out.push_str(&text);
        }
    }
    out
}

fn caption_colors(depth: ColorDepth, paper: Rgb) -> String {
    match depth {
        ColorDepth::None => "\x1b[0m".to_string(),
        _ => format!("{}{}", background(paper, depth), foreground(CAPTION, depth)),
    }
}
