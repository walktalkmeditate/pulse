use std::f64::consts::{FRAC_PI_2, PI, TAU};

use pulse_core::draw::{Drawing, Rgb, Shape, Wobble, point_at};
use pulse_core::raster::{InkMap, Surface, ink_map};

fn drawing(shapes: Vec<Shape>) -> Drawing {
    Drawing {
        shapes,
        wobble: None,
    }
}

fn ring(radius: f64, start: f64, end: f64) -> Shape {
    Shape::Arc {
        radius,
        start,
        end,
        width: 0.02,
        alpha: 1.0,
    }
}

fn inked(map: &InkMap) -> Vec<(usize, usize)> {
    let mut points = Vec::new();
    for y in 0..map.height() {
        for x in 0..map.width() {
            if map.at(x, y) > 0.0 {
                points.push((x, y));
            }
        }
    }
    points
}

#[test]
fn angles_run_clockwise_from_the_right() {
    let (x, y) = point_at(0.25, -FRAC_PI_2);
    assert!((x - 0.5).abs() < 1e-12 && (y - 0.25).abs() < 1e-12);
    let (x, y) = point_at(0.25, 0.0);
    assert!((x - 0.75).abs() < 1e-12 && (y - 0.5).abs() < 1e-12);
    let (x, y) = point_at(0.25, FRAC_PI_2);
    assert!((x - 0.5).abs() < 1e-12 && (y - 0.75).abs() < 1e-12);
}

#[test]
fn a_full_ring_is_inked_on_the_ring_and_not_at_the_center() {
    let map = ink_map(&drawing(vec![ring(0.3, 0.0, TAU)]), 100, 100);
    assert!(map.at(80, 50) > 0.9);
    assert!(map.at(50, 20) > 0.9);
    assert_eq!(map.at(50, 50), 0.0);
    assert_eq!(map.at(65, 50), 0.0);
}

#[test]
fn an_arc_covers_only_its_span() {
    let map = ink_map(&drawing(vec![ring(0.3, -FRAC_PI_2, 0.0)]), 100, 100);
    assert!(map.at(50, 20) > 0.9, "top");
    assert!(map.at(71, 29) > 0.9, "between top and right");
    assert!(map.at(79, 50) > 0.5, "right end cap");
    assert_eq!(map.at(50, 80), 0.0, "bottom");
    assert_eq!(map.at(20, 50), 0.0, "left");
}

#[test]
fn an_arc_can_wrap_past_the_right() {
    let map = ink_map(&drawing(vec![ring(0.3, -0.4, 0.4)]), 100, 100);
    assert!(map.at(80, 50) > 0.9);
    assert_eq!(map.at(20, 50), 0.0);
}

#[test]
fn lines_and_dots_are_inked_where_drawn() {
    let map = ink_map(
        &drawing(vec![
            Shape::Line {
                from: (0.1, 0.1),
                to: (0.4, 0.1),
                width: 0.02,
                alpha: 1.0,
            },
            Shape::Dot {
                at: (0.7, 0.7),
                radius: 0.03,
                alpha: 1.0,
            },
        ]),
        100,
        100,
    );
    assert!(map.at(25, 10) > 0.9);
    assert!(map.at(70, 70) > 0.9);
    assert_eq!(map.at(25, 30), 0.0);
    assert_eq!(map.at(60, 60), 0.0);
}

#[test]
fn a_hairline_still_covers_a_whole_pixel() {
    let map = ink_map(
        &drawing(vec![Shape::Arc {
            radius: 0.3,
            start: 0.0,
            end: TAU,
            width: 0.001,
            alpha: 1.0,
        }]),
        100,
        100,
    );
    let ink: f32 = (70..90).map(|x| map.at(x, 50)).sum();
    assert!(ink > 0.95, "the hairline carries only {ink} of a pixel");
}

#[test]
fn edges_are_antialiased() {
    let map = ink_map(&drawing(vec![ring(0.3, 0.0, TAU)]), 100, 100);
    let partial = (0..100)
        .flat_map(|y| (0..100).map(move |x| (x, y)))
        .filter(|&(x, y)| {
            let a = map.at(x, y);
            a > 0.05 && a < 0.95
        })
        .count();
    assert!(partial > 50, "only {partial} partly covered pixels");
}

#[test]
fn overlapping_ink_composites_over() {
    let dot = Shape::Dot {
        at: (0.5, 0.5),
        radius: 0.1,
        alpha: 0.5,
    };
    let map = ink_map(&drawing(vec![dot, dot]), 40, 40);
    assert!((map.at(20, 20) - 0.75).abs() < 1e-6);
}

#[test]
fn a_band_glows_most_in_its_middle() {
    let map = ink_map(
        &drawing(vec![Shape::Band {
            inner: 0.2,
            outer: 0.4,
            alpha: 0.5,
        }]),
        100,
        100,
    );
    let middle = map.at(80, 50);
    assert!((middle - 0.5).abs() < 0.02);
    assert!(map.at(75, 50) < middle);
    assert_eq!(map.at(50, 50), 0.0);
    assert_eq!(map.at(95, 50), 0.0);
}

#[test]
fn the_same_drawing_rasterizes_identically() {
    let mut picture = drawing(vec![ring(0.3, 0.2, 4.0), ring(0.2, 1.0, 2.0)]);
    picture.wobble = Some(Wobble {
        seed: 99,
        amount: 0.01,
    });
    assert_eq!(ink_map(&picture, 120, 120), ink_map(&picture, 120, 120));
}

#[test]
fn wobble_moves_ink_but_keeps_it_near_the_shape() {
    let plain = drawing(vec![ring(0.3, 0.0, TAU)]);
    let mut wobbly = plain.clone();
    wobbly.wobble = Some(Wobble {
        seed: 7,
        amount: 0.01,
    });
    let a = ink_map(&plain, 200, 200);
    let b = ink_map(&wobbly, 200, 200);
    assert_ne!(a, b);
    for (x, y) in inked(&b) {
        let r =
            ((x as f64 + 0.5 - 100.0).powi(2) + (y as f64 + 0.5 - 100.0).powi(2)).sqrt() / 200.0;
        assert!(
            (r - 0.3).abs() < 0.01 + 0.01 + 2.0 / 200.0,
            "ink at radius {r}"
        );
    }
}

#[test]
fn a_different_seed_wobbles_differently() {
    let mut a = drawing(vec![ring(0.3, 0.0, TAU)]);
    let mut b = a.clone();
    a.wobble = Some(Wobble {
        seed: 1,
        amount: 0.01,
    });
    b.wobble = Some(Wobble {
        seed: 2,
        amount: 0.01,
    });
    assert_ne!(ink_map(&a, 100, 100), ink_map(&b, 100, 100));
}

#[test]
fn a_wide_surface_keeps_the_square_centered() {
    let map = ink_map(&drawing(vec![ring(0.3, 0.0, TAU)]), 200, 100);
    assert!(map.at(130, 50) > 0.9);
    assert!(map.at(70, 50) > 0.9);
    assert_eq!(map.at(10, 50), 0.0);
}

#[test]
fn developing_starts_blank_ends_whole_and_shows_dense_ink_first() {
    let picture = drawing(vec![
        Shape::Dot {
            at: (0.25, 0.5),
            radius: 0.1,
            alpha: 1.0,
        },
        Shape::Dot {
            at: (0.75, 0.5),
            radius: 0.1,
            alpha: 0.3,
        },
    ]);
    let map = ink_map(&picture, 100, 100);
    assert!(inked(&map.develop(0.0)).is_empty());
    assert_eq!(map.develop(1.0), map);
    let early = map.develop(0.3);
    assert!(early.at(25, 50) > 0.0, "dense ink has started to show");
    assert_eq!(early.at(75, 50), 0.0, "faint ink is still hidden");
    let mut last = 0.0;
    for step in 0..=10 {
        let value = map.develop(f64::from(step) / 10.0).at(75, 50);
        assert!(value >= last);
        last = value;
    }
}

#[test]
fn paint_mixes_ink_and_paper_by_coverage() {
    let map = ink_map(
        &drawing(vec![Shape::Dot {
            at: (0.5, 0.5),
            radius: 0.2,
            alpha: 0.5,
        }]),
        20,
        20,
    );
    let surface = map.paint(Rgb(200, 100, 0), Rgb(0, 0, 100));
    assert_eq!(surface.pixel(0, 0), [0, 0, 100, 255]);
    assert_eq!(surface.pixel(10, 10), [100, 50, 50, 255]);
}

#[test]
fn hex_colors_split_into_channels() {
    assert_eq!(Rgb::hex(0x12161D), Rgb(0x12, 0x16, 0x1D));
}

#[test]
fn blit_copies_and_clips() {
    let mut big = Surface::filled(4, 4, Rgb(0, 0, 0));
    let small = Surface::filled(3, 3, Rgb(9, 9, 9));
    big.blit(&small, 2, 2);
    assert_eq!(big.pixel(1, 1), [0, 0, 0, 255]);
    assert_eq!(big.pixel(2, 2), [9, 9, 9, 255]);
    assert_eq!(big.pixel(3, 3), [9, 9, 9, 255]);
}

#[test]
fn a_drawing_scales_and_fades_around_the_center() {
    let picture = drawing(vec![
        ring(0.4, 0.0, PI),
        Shape::Dot {
            at: (0.9, 0.5),
            radius: 0.02,
            alpha: 0.8,
        },
    ]);
    let half = picture.scaled(0.5);
    assert_eq!(
        half.shapes[0],
        Shape::Arc {
            radius: 0.2,
            start: 0.0,
            end: PI,
            width: 0.01,
            alpha: 1.0
        }
    );
    assert_eq!(
        half.shapes[1],
        Shape::Dot {
            at: (0.7, 0.5),
            radius: 0.01,
            alpha: 0.8
        }
    );
    let faded = picture.faded(0.5);
    assert!(matches!(faded.shapes[1], Shape::Dot { alpha, .. } if (alpha - 0.4).abs() < 1e-12));
}
