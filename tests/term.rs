use pulse::term::caps::{Caps, ColorDepth, Graphics, MapEnv};
use pulse::term::{Placement, Region, base64, braille, iterm, kitty, picture, pixel_size, square};
use pulse_core::draw::Rgb;
use pulse_core::raster::Surface;

const PAPER: Rgb = Rgb(18, 22, 29);

fn caps(pairs: &[(&str, &str)]) -> Caps {
    Caps::detect(&MapEnv::new(pairs))
}

fn surface(width: usize, height: usize, lit: &[(usize, usize)]) -> Surface {
    let mut s = Surface::filled(width, height, PAPER);
    for &(x, y) in lit {
        let i = (y * width + x) * 4;
        s.rgba[i..i + 4].copy_from_slice(&[200, 168, 122, 255]);
    }
    s
}

#[test]
fn kitty_ghostty_and_wezterm_get_kitty_graphics() {
    for env in [
        vec![("TERM", "xterm-kitty")],
        vec![("KITTY_WINDOW_ID", "1")],
        vec![("TERM", "xterm-ghostty")],
        vec![("TERM_PROGRAM", "ghostty")],
        vec![("GHOSTTY_RESOURCES_DIR", "/usr/share/ghostty")],
        vec![("TERM_PROGRAM", "WezTerm")],
    ] {
        assert_eq!(caps(&env).graphics, Graphics::Kitty, "{env:?}");
    }
}

#[test]
fn multiplexers_and_other_terminals_ignore_inherited_kitty_variables() {
    for env in [
        vec![
            ("TERM", "tmux-256color"),
            ("TERM_PROGRAM", "tmux"),
            ("TMUX", "/tmp/tmux-501/default,1,0"),
            (
                "GHOSTTY_RESOURCES_DIR",
                "/Applications/Ghostty.app/Contents/Resources/ghostty",
            ),
        ],
        vec![
            ("TERM", "screen-256color"),
            ("STY", "123.pts-0"),
            ("KITTY_WINDOW_ID", "1"),
        ],
        vec![
            ("TERM", "xterm-256color"),
            ("ZELLIJ", "0"),
            ("KITTY_WINDOW_ID", "1"),
        ],
        vec![
            ("TERM", "xterm-256color"),
            ("TERM_PROGRAM", "vscode"),
            ("KITTY_WINDOW_ID", "1"),
        ],
        vec![
            ("TERM", "xterm-256color"),
            ("TERM_PROGRAM", "Apple_Terminal"),
            ("GHOSTTY_RESOURCES_DIR", "/x"),
        ],
    ] {
        assert_eq!(caps(&env).graphics, Graphics::Braille, "{env:?}");
    }
    assert_eq!(
        caps(&[("TERM", "xterm-kitty"), ("TERM_PROGRAM", "kitty")]).graphics,
        Graphics::Kitty
    );
}

#[test]
fn iterm_gets_inline_images_and_everything_else_braille() {
    assert_eq!(
        caps(&[("TERM_PROGRAM", "iTerm.app")]).graphics,
        Graphics::ITerm2
    );
    assert_eq!(
        caps(&[
            ("TERM", "xterm-256color"),
            ("TERM_PROGRAM", "Apple_Terminal")
        ])
        .graphics,
        Graphics::Braille
    );
}

#[test]
fn color_depth_follows_the_environment() {
    assert_eq!(
        caps(&[("TERM", "xterm-256color"), ("COLORTERM", "truecolor")]).color,
        ColorDepth::Truecolor
    );
    assert_eq!(
        caps(&[("TERM", "xterm-256color")]).color,
        ColorDepth::Ansi256
    );
    assert_eq!(caps(&[("TERM", "xterm")]).color, ColorDepth::Ansi16);
    assert_eq!(caps(&[("TERM", "dumb")]).color, ColorDepth::None);
    assert_eq!(
        caps(&[("TERM", "xterm-256color"), ("NO_COLOR", "1")]).color,
        ColorDepth::None
    );
}

#[test]
fn reduce_motion_is_read_from_the_environment() {
    assert!(caps(&[("REDUCE_MOTION", "1")]).reduce_motion);
    assert!(!caps(&[("REDUCE_MOTION", "0")]).reduce_motion);
    assert!(!caps(&[]).reduce_motion);
}

#[test]
fn base64_matches_the_standard_vectors() {
    for (input, expected) in [
        ("", ""),
        ("f", "Zg=="),
        ("fo", "Zm8="),
        ("foo", "Zm9v"),
        ("foobar", "Zm9vYmFy"),
    ] {
        assert_eq!(base64(input.as_bytes()), expected);
    }
}

#[test]
fn kitty_sends_the_pixels_in_chunks_of_at_most_4096() {
    let image = surface(64, 64, &[(3, 3)]);
    let escapes = kitty::image(&image, 20, 10, Some(1));
    let chunks: Vec<&str> = escapes.split("\x1b\\").filter(|c| !c.is_empty()).collect();
    assert!(chunks.len() > 1);
    let first = chunks[0];
    assert!(
        first.starts_with("\x1b_Ga=T,f=32,s=64,v=64,c=20,r=10,i=1,p=1,C=1,q=2,m=1;"),
        "{first}"
    );
    let mut payload = String::new();
    for (i, chunk) in chunks.iter().enumerate() {
        let (keys, data) = chunk.split_once(';').unwrap();
        let last = i == chunks.len() - 1;
        assert!(keys.ends_with(if last { "m=0" } else { "m=1" }), "{keys}");
        assert!(data.len() <= 4096);
        payload.push_str(data);
    }
    assert_eq!(payload, base64(&image.rgba));
}

#[test]
fn kitty_inline_images_carry_no_placement_ids() {
    let escapes = kitty::image(&surface(4, 4, &[]), 2, 1, None);
    assert!(escapes.starts_with("\x1b_Ga=T,f=32,s=4,v=4,c=2,r=1,q=2,m=0;"));
}

#[test]
fn iterm_gets_a_bottom_up_bgr_bitmap() {
    let mut image = surface(3, 2, &[]);
    image.rgba[0..4].copy_from_slice(&[1, 2, 3, 255]);
    image.rgba[12..16].copy_from_slice(&[4, 5, 6, 255]);
    let file = iterm::bmp(&image);
    let row_bytes = 12;
    assert_eq!(&file[0..2], b"BM");
    assert_eq!(
        u32::from_le_bytes(file[2..6].try_into().unwrap()) as usize,
        54 + 2 * row_bytes
    );
    assert_eq!(u32::from_le_bytes(file[10..14].try_into().unwrap()), 54);
    assert_eq!(i32::from_le_bytes(file[18..22].try_into().unwrap()), 3);
    assert_eq!(i32::from_le_bytes(file[22..26].try_into().unwrap()), 2);
    assert_eq!(u16::from_le_bytes(file[28..30].try_into().unwrap()), 24);
    assert_eq!(
        &file[54..57],
        &[6, 5, 4],
        "the bottom row comes first, blue first"
    );
    assert_eq!(&file[54 + row_bytes..54 + row_bytes + 3], &[3, 2, 1]);
    assert_eq!(file.len(), 54 + 2 * row_bytes);
    let escape = iterm::image(&image, 6, 3);
    assert!(
        escape
            .starts_with("\x1b]1337;File=inline=1;size=78;width=6;height=3;preserveAspectRatio=1:")
    );
    assert!(escape.ends_with('\x07'));
}

#[test]
fn braille_dots_follow_the_unicode_order() {
    let plain = |lit: &[(usize, usize)]| {
        braille::lines(&surface(2, 4, lit), PAPER, ColorDepth::None)[0].clone()
    };
    assert_eq!(plain(&[]), " ");
    assert_eq!(plain(&[(0, 0)]), "\u{2801}");
    assert_eq!(plain(&[(0, 3)]), "\u{2840}");
    assert_eq!(plain(&[(1, 0)]), "\u{2808}");
    assert_eq!(plain(&[(1, 3)]), "\u{2880}");
    let all: Vec<(usize, usize)> = (0..2).flat_map(|x| (0..4).map(move |y| (x, y))).collect();
    assert_eq!(plain(&all), "\u{28FF}");
}

#[test]
fn braille_colors_the_dots_by_their_ink() {
    let lines = braille::lines(&surface(4, 4, &[(0, 0)]), PAPER, ColorDepth::Truecolor);
    assert_eq!(
        lines[0],
        "\x1b[48;2;18;22;29m\x1b[38;2;200;168;122m\u{2801} \x1b[0m"
    );
    let lines = braille::lines(&surface(2, 4, &[(0, 0)]), PAPER, ColorDepth::Ansi256);
    assert!(lines[0].contains("\x1b[38;5;"));
}

#[test]
fn a_faint_glow_under_bright_ink_stays_dark() {
    let mut image = surface(4, 4, &[(0, 0)]);
    image.rgba[8..12].copy_from_slice(&[70, 60, 50, 255]);
    assert_eq!(
        braille::lines(&image, PAPER, ColorDepth::None)[0],
        "\u{2801} "
    );
}

#[test]
fn faint_ink_stays_dark_in_braille() {
    let mut image = surface(2, 4, &[]);
    image.rgba[0..4].copy_from_slice(&[40, 44, 50, 255]);
    assert_eq!(braille::lines(&image, PAPER, ColorDepth::None)[0], " ");
}

#[test]
fn the_square_fits_above_the_caption() {
    assert_eq!(
        square(80, 24, 2),
        Region {
            col: 18,
            row: 0,
            cols: 44,
            rows: 22
        }
    );
    assert_eq!(
        square(40, 50, 2),
        Region {
            col: 0,
            row: 14,
            cols: 40,
            rows: 20
        }
    );
    assert_eq!(
        square(1, 1, 5),
        Region {
            col: 0,
            row: 0,
            cols: 2,
            rows: 1
        }
    );
}

#[test]
fn pixel_sizes_suit_the_protocol() {
    assert_eq!(pixel_size(Graphics::Braille, 44, 22, 320), (88, 88));
    assert_eq!(pixel_size(Graphics::Kitty, 44, 22, 320), (308, 308));
    assert_eq!(pixel_size(Graphics::Kitty, 10, 5, 320), (100, 100));
    assert_eq!(pixel_size(Graphics::ITerm2, 100, 10, 512), (500, 100));
}

#[test]
fn a_braille_picture_in_place_moves_to_each_row() {
    let caps = Caps {
        graphics: Graphics::Braille,
        color: ColorDepth::None,
        reduce_motion: false,
    };
    let region = Region {
        col: 5,
        row: 2,
        cols: 1,
        rows: 2,
    };
    let escapes = picture(
        &caps,
        &surface(2, 8, &[(0, 0), (0, 4)]),
        PAPER,
        region,
        Placement::InPlace { image: 1 },
    );
    assert_eq!(escapes, "\x1b[3;6H\u{2801}\x1b[4;6H\u{2801}");
    let inline = picture(
        &caps,
        &surface(2, 8, &[(0, 0), (0, 4)]),
        PAPER,
        region,
        Placement::Inline,
    );
    assert_eq!(inline, "\u{2801}\r\n\u{2801}\r\n");
}

#[test]
fn the_256_color_palette_keeps_the_paper_dark_and_the_ink_warm() {
    let lines = braille::lines(&surface(2, 4, &[(0, 0)]), PAPER, ColorDepth::Ansi256);
    assert!(lines[0].starts_with("\x1b[48;5;233m"), "{:?}", lines[0]);
    assert!(lines[0].contains("\x1b[38;5;180m"), "{:?}", lines[0]);
}
