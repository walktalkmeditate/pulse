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
    assert!(out.contains("\x1b[23;18Hhello"), "{out:?}");
    assert!(
        out.chars().any(|c| ('\u{2801}'..='\u{28FF}').contains(&c)),
        "the ring is drawn in braille"
    );
}

#[test]
fn the_screen_is_cleared_only_when_the_layout_changes() {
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
        canvas
            .compose(&picture(&drawing), (40, 24), &[])
            .contains("\x1b[2J")
    );
    assert!(
        canvas
            .compose(&picture(&drawing), (50, 24), &[])
            .contains("\x1b[2J")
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
fn frames_are_paced_and_repeats_are_not_resent() {
    let mut canvas = Canvas::new(braille(), PAPER);
    assert!(canvas.due(Motion::Full));
    let mut out = Vec::new();
    canvas.show(&mut out, "frame".to_string()).unwrap();
    assert_eq!(out, b"frame");
    assert!(!canvas.due(Motion::Full));
    assert!(!canvas.due(Motion::Reduced));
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
