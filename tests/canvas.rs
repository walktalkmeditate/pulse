use clap::Parser;
use pulse::canvas::{Canvas, NOTE_PROMPT, Picture};
use pulse::cli::{Cli, Command, Scene};
use pulse::report::seal_caption;
use pulse::term::caps::{Caps, ColorDepth, Graphics};
use pulse_core::draw::{Drawing, Rgb, Shape};
use pulse_core::scene::{Motion, SceneKind};
use pulse_core::seal::{Seal, SealInput};

const PAPER: Rgb = Rgb(18, 22, 29);

fn braille() -> Caps {
    Caps {
        graphics: Graphics::Braille,
        color: ColorDepth::None,
        reduce_motion: false,
    }
}

fn ring() -> Drawing {
    Drawing {
        shapes: vec![Shape::Arc {
            radius: 0.4,
            start: 0.0,
            end: std::f64::consts::TAU,
            width: 0.02,
            alpha: 1.0,
        }],
        wobble: None,
    }
}

fn kitty() -> Caps {
    Caps {
        graphics: Graphics::Kitty,
        color: ColorDepth::Truecolor,
        reduce_motion: false,
    }
}

fn ring_of(radius: f64) -> Drawing {
    Drawing {
        shapes: vec![Shape::Arc {
            radius,
            start: 0.0,
            end: std::f64::consts::TAU,
            width: 0.02,
            alpha: 1.0,
        }],
        wobble: None,
    }
}

fn seal() -> Seal {
    let mut input = SealInput::new("sit-1", "2026-12-17T06:40:00+09:00", "zazen");
    input.duration = 1200.0;
    Seal::build(&input)
}

fn picture(drawing: &Drawing) -> Picture<'_> {
    Picture {
        drawing,
        develop: None,
        ink: Rgb(200, 168, 122),
        edge: 512,
    }
}

#[test]
fn the_caption_sits_centered_under_the_picture() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let drawing = ring();
    let out = canvas.compose(&picture(&drawing), (40, 24), &["hello".to_string()]);
    assert!(out.contains("\x1b[21;18Hhello"), "{out:?}");
    assert!(
        out.chars().any(|c| ('\u{2801}'..='\u{28FF}').contains(&c)),
        "the ring is drawn in braille"
    );
}

#[test]
fn the_screen_is_cleared_only_when_the_terminal_is_resized() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let drawing = ring();
    let lines = ["a".to_string()];
    assert!(
        canvas
            .compose(&picture(&drawing), (40, 24), &lines)
            .contains("\x1b[2J")
    );
    assert!(
        !canvas
            .compose(&picture(&drawing), (40, 24), &lines)
            .contains("\x1b[2J")
    );
    assert!(
        !canvas
            .compose(&picture(&drawing), (40, 24), &[])
            .contains("\x1b[2J"),
        "a caption coming or going leaves the picture alone"
    );
    assert!(
        canvas
            .compose(&picture(&drawing), (50, 24), &[])
            .contains("\x1b[2J")
    );
    assert!(
        canvas
            .text((50, 24), &["plain".to_string()])
            .contains("\x1b[2J"),
        "text replaces the picture"
    );
}

#[test]
fn a_caption_that_goes_away_is_erased() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let drawing = ring();
    let first = canvas.compose(&picture(&drawing), (40, 24), &["0:42".to_string()]);
    let row = first.find("0:42").map(|at| &first[..at]).unwrap();
    let place = &row[row.rfind("\x1b[").unwrap()..];
    let line = place.split(';').next().unwrap();
    let after = canvas.compose(&picture(&drawing), (40, 24), &[]);
    assert!(after.contains(&format!("{line};1H\x1b[2K")), "{after:?}");
}

#[test]
fn the_caption_stays_put_when_more_lines_are_added() {
    let drawing = ring();
    let one =
        Canvas::new(braille(), PAPER).compose(&picture(&drawing), (40, 24), &["first".to_string()]);
    let four: Vec<String> = ["first", "", "second", "third"]
        .iter()
        .map(|s| s.to_string())
        .collect();
    let more = Canvas::new(braille(), PAPER).compose(&picture(&drawing), (40, 24), &four);
    let place = |out: &str| {
        let before = &out[..out.find("first").unwrap()];
        before[before.rfind("\x1b[").unwrap()..].to_string()
    };
    assert_eq!(place(&one), place(&more));
}

#[test]
fn typing_a_note_redraws_only_the_text() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let seal = seal();
    let first = canvas.note(&seal, "r", (60, 30));
    assert!(
        first
            .chars()
            .any(|c| ('\u{2801}'..='\u{28FF}').contains(&c))
    );
    let next = canvas.note(&seal, "ra", (60, 30));
    assert!(next.contains("ra▏"));
    assert!(
        !next.chars().any(|c| ('\u{2801}'..='\u{28FF}').contains(&c)),
        "the seal was sent again for one keystroke"
    );
}

#[test]
fn kitty_screens_forget_old_images_when_cleared() {
    let caps = Caps {
        graphics: Graphics::Kitty,
        color: ColorDepth::Truecolor,
        reduce_motion: false,
    };
    let mut canvas = Canvas::new(caps, PAPER);
    let drawing = ring();
    let out = canvas.compose(&picture(&drawing), (40, 24), &[]);
    assert!(out.starts_with("\x1b_Ga=d,d=a,q=2\x1b\\"));
    assert!(out.contains("\x1b[48;2;18;22;29m"));
}

#[test]
fn a_tiny_terminal_does_not_break_the_screen() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let drawing = ring();
    let lines: Vec<String> = (0..4).map(|i| format!("line {i}")).collect();
    let out = canvas.compose(&picture(&drawing), (10, 3), &lines);
    assert!(!out.is_empty());
    assert!(
        !out.contains("line 3"),
        "lines past the bottom are left out"
    );
    let out = canvas.compose(&picture(&drawing), (1, 1), &[]);
    assert!(!out.is_empty());
}

#[test]
fn the_note_is_asked_under_the_seal_and_its_caption() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let seal = seal();
    let out = canvas.note(&seal, "rain", (60, 30));
    assert!(out.contains(&seal_caption(&seal.caption)));
    assert!(out.contains(NOTE_PROMPT));
    assert!(out.contains("rain▏"));
}

#[test]
fn without_a_seal_the_note_is_plain_text() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let out = canvas.text((60, 30), &[NOTE_PROMPT.to_string(), "x▏".to_string()]);
    assert!(out.contains(NOTE_PROMPT));
    assert!(!out.chars().any(|c| ('\u{2801}'..='\u{28FF}').contains(&c)));
}

#[test]
fn the_reveal_shows_the_caption_only_once_finished() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let seal = seal();
    let scene = pulse_core::scene::SceneState::new(
        SceneKind::Corona,
        SealInput::new("sit-1", "2026-12-17T06:40:00+09:00", "zazen"),
    );
    let caption = seal_caption(&seal.caption);
    assert!(
        !canvas
            .reveal(&scene, &seal, 1.0, Motion::Full, (60, 30))
            .contains(&caption)
    );
    assert!(
        canvas
            .reveal(&scene, &seal, 3.1, Motion::Full, (60, 30))
            .contains(&caption)
    );
}

#[test]
fn the_seal_caption_reads_like_the_summary() {
    assert_eq!(
        seal_caption(&seal().caption),
        "zazen · Thursday 17 December 2026, 6:40 am · 20 min"
    );
}

#[test]
fn repeated_frames_are_not_resent() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let mut out = Vec::new();
    canvas.show(&mut out, "frame".to_string()).unwrap();
    assert_eq!(out, b"frame");
    canvas.show(&mut out, "frame".to_string()).unwrap();
    assert_eq!(out, b"frame", "an identical frame is not written again");
}

#[test]
fn the_corona_is_a_scene_you_can_choose() {
    assert_eq!(Scene::Corona.as_str(), "corona");
    assert_eq!(Scene::Corona.kind(), SceneKind::Corona);
    assert_eq!(Scene::Darkroom.kind(), SceneKind::Darkroom);
    let cli = Cli::try_parse_from(["pulse", "sit", "--scene", "corona"]).unwrap();
    let Command::Sit(args) = cli.command else {
        panic!("expected pulse sit");
    };
    assert_eq!(args.scene, Some(Scene::Corona));
}

#[test]
fn a_256_color_screen_is_painted_with_the_paper() {
    let caps = Caps {
        graphics: Graphics::Braille,
        color: ColorDepth::Ansi256,
        reduce_motion: false,
    };
    let mut canvas = Canvas::new(caps, PAPER);
    let drawing = ring();
    let out = canvas.compose(&picture(&drawing), (40, 24), &["hello".to_string()]);
    assert!(out.starts_with("\x1b[48;5;233m"), "{out:?}");
    assert!(!out.contains("\x1b[48;5;17m"), "no navy");
}

#[test]
fn kitty_frames_take_turns_between_two_images() {
    let mut canvas = Canvas::new(kitty(), PAPER);
    let ids: Vec<String> = [0.40, 0.35, 0.30]
        .iter()
        .map(|&radius| {
            let out = canvas.compose(&picture(&ring_of(radius)), (40, 24), &[]);
            out.split(",i=")
                .nth(1)
                .unwrap()
                .split(',')
                .next()
                .unwrap()
                .to_string()
        })
        .collect();
    assert_eq!(ids, ["1", "2", "1"]);
}

#[test]
fn a_new_kitty_frame_is_shown_before_the_last_is_forgotten() {
    let mut canvas = Canvas::new(kitty(), PAPER);
    canvas.compose(&picture(&ring_of(0.40)), (40, 24), &[]);
    let next = canvas.compose(&picture(&ring_of(0.35)), (40, 24), &[]);
    let shown = next.find(",i=2,p=1").unwrap();
    let forgotten = next.find("\x1b_Ga=d,d=I,i=1,q=2\x1b\\");
    assert!(forgotten.is_some_and(|at| at > shown), "{next:?}");
}

#[test]
fn an_unchanged_caption_is_not_written_again_with_a_new_frame() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let lines = ["listening for your heart…".to_string()];
    canvas.compose(&picture(&ring_of(0.40)), (40, 24), &lines);
    let next = canvas.compose(&picture(&ring_of(0.35)), (40, 24), &lines);
    assert!(
        !next.contains("listening") && !next.contains("\x1b[2K"),
        "{next:?}"
    );
}

#[test]
fn the_caption_is_written_again_after_a_resize() {
    let mut canvas = Canvas::new(braille(), PAPER);
    let lines = ["0:42".to_string()];
    canvas.compose(&picture(&ring()), (40, 24), &lines);
    let resized = canvas.compose(&picture(&ring()), (50, 30), &lines);
    assert!(resized.contains("0:42"), "{resized:?}");
}
