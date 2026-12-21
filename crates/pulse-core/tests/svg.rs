use std::f64::consts::{PI, TAU};

use pulse_core::analysis::analyze;
use pulse_core::draw::{Drawing, Rgb, Shape, Wobble};
use pulse_core::palette::{HANKO, Theme, practice_ink};
use pulse_core::raster::ink_map;
use pulse_core::seal::{GUIDE_ALPHA, Seal, SealInput};
use pulse_core::sim::simulated_session;
use pulse_core::svg;

const INK: Rgb = Rgb(200, 168, 122);

fn zazen() -> Seal {
    let start = "2026-12-17T06:40:00+09:00";
    let session = simulated_session(7, 1200.0, start, start, "zazen");
    Seal::build(&SealInput::from_analysis(&session, &analyze(&session)))
}

struct Element {
    tag: String,
    attrs: Vec<(String, String)>,
}

impl Element {
    fn attr(&self, name: &str) -> &str {
        self.attrs
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
            .unwrap_or_else(|| panic!("<{}> has no {name}", self.tag))
    }

    fn number(&self, name: &str) -> f64 {
        self.attr(name).parse().unwrap()
    }
}

fn elements(svg: &str) -> Vec<Element> {
    svg.split('<')
        .filter_map(|part| {
            let body = part.trim_end().strip_suffix("/>")?;
            let (tag, rest) = body.split_once(' ')?;
            if tag != "path" && tag != "circle" {
                return None;
            }
            let attrs = rest
                .split("\" ")
                .filter_map(|pair| {
                    let (key, value) = pair.split_once("=\"")?;
                    Some((
                        key.trim().to_string(),
                        value.trim_end_matches('"').to_string(),
                    ))
                })
                .collect();
            Some(Element {
                tag: tag.to_string(),
                attrs,
            })
        })
        .collect()
}

fn points(d: &str) -> Vec<(f64, f64)> {
    let numbers: Vec<f64> = d
        .split(['M', 'L', 'Z', ' '])
        .filter(|s| !s.is_empty())
        .map(|s| s.parse().unwrap())
        .collect();
    numbers.chunks(2).map(|pair| (pair[0], pair[1])).collect()
}

fn close(a: f64, b: f64, tolerance: f64) -> bool {
    (a - b).abs() <= tolerance
}

#[test]
fn every_shape_becomes_one_element_with_its_width_and_opacity() {
    let drawing = zazen().drawing();
    let drawn = elements(&svg::shapes(&drawing, INK));
    assert_eq!(drawn.len(), drawing.shapes.len());
    for (shape, element) in drawing.shapes.iter().zip(&drawn) {
        match *shape {
            Shape::Arc { width, alpha, .. } | Shape::Line { width, alpha, .. } => {
                assert_eq!(element.tag, "path");
                assert!(close(element.number("stroke-width"), width, 5e-6));
                assert!(close(element.number("stroke-opacity"), alpha, 5e-4));
            }
            Shape::Dot { radius, alpha, .. } => {
                assert_eq!(element.tag, "circle");
                assert!(close(element.number("r"), radius, 5e-6));
                assert!(close(element.number("fill-opacity"), alpha, 5e-4));
            }
            Shape::Band { .. } => panic!("seals have no bands"),
        }
    }
}

#[test]
fn every_point_of_the_svg_lies_on_the_rasterized_ink() {
    let drawing = zazen().drawing();
    let size = 1024;
    let map = ink_map(&drawing, size, size);
    for element in elements(&svg::shapes(&drawing, INK)) {
        let (spots, alpha) = match element.tag.as_str() {
            "path" => (points(element.attr("d")), element.number("stroke-opacity")),
            _ => (
                vec![(element.number("cx"), element.number("cy"))],
                element.number("fill-opacity"),
            ),
        };
        for (x, y) in spots {
            let (px, py) = ((x * size as f64) as usize, (y * size as f64) as usize);
            let cover = f64::from(map.at(px, py));
            assert!(
                cover >= 0.4 * alpha,
                "({x}, {y}) has coverage {cover} under a stroke of opacity {alpha}"
            );
        }
    }
}

#[test]
fn the_wobble_moves_each_point_to_where_the_terminal_shows_it() {
    let wobble = Wobble {
        seed: 42,
        amount: 0.004,
    };
    let line = Shape::Line {
        from: (0.2, 0.3),
        to: (0.8, 0.6),
        width: 0.01,
        alpha: 1.0,
    };
    let still = Drawing {
        shapes: vec![line],
        wobble: None,
    };
    let wobbly = Drawing {
        shapes: vec![line],
        wobble: Some(wobble),
    };
    let straight = points(elements(&svg::shapes(&still, INK))[0].attr("d"));
    let bent = points(elements(&svg::shapes(&wobbly, INK))[0].attr("d"));
    assert_eq!(straight.len(), bent.len());
    assert!(
        straight.len() > 100,
        "a line is split so the wobble can bend it"
    );
    let mut moved = 0.0_f64;
    for (&s, &u) in straight.iter().zip(&bent) {
        let (dx, dy) = wobble.displacement(u);
        assert!(close(u.0 + dx, s.0, 2e-4) && close(u.1 + dy, s.1, 2e-4));
        moved = moved.max((u.0 - s.0).hypot(u.1 - s.1));
    }
    assert!(moved > 0.001, "the wobble moved nothing");
}

#[test]
fn arcs_follow_their_length_and_full_circles_close() {
    let half = Shape::Arc {
        radius: 0.4,
        start: 0.0,
        end: PI,
        width: 0.01,
        alpha: 1.0,
    };
    let full = Shape::Arc {
        radius: 0.3,
        start: 0.0,
        end: TAU,
        width: 0.01,
        alpha: 1.0,
    };
    let drawing = Drawing {
        shapes: vec![half, full],
        wobble: None,
    };
    let drawn = elements(&svg::shapes(&drawing, INK));
    let half_points = points(drawn[0].attr("d"));
    assert_eq!(half_points.len(), 316);
    assert!(close(half_points[0].0, 0.9, 1e-4) && close(half_points[0].1, 0.5, 1e-4));
    assert!(!drawn[0].attr("d").ends_with('Z'));
    assert!(drawn[1].attr("d").ends_with('Z'));
}

#[test]
fn the_page_seal_is_drawn_in_the_practice_ink_with_room_for_the_legend() {
    let seal = zazen();
    let dark = svg::seal(&seal, Theme::Dark);
    let light = svg::seal(&seal, Theme::Light);
    assert!(dark.starts_with(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.06 -0.06 1.12 1.12">"#
    ));
    assert!(dark.contains(&format!(
        r#"stroke="{}""#,
        practice_ink("zazen", Theme::Dark).css()
    )));
    assert!(light.contains(&format!(
        r#"stroke="{}""#,
        practice_ink("zazen", Theme::Light).css()
    )));
    assert!(!dark.contains("<text") && !dark.contains("<rect"));
    assert!(dark.ends_with("</svg>"));
}

#[test]
fn colors_are_written_as_css_hex() {
    assert_eq!(Rgb(200, 168, 122).css(), "#c8a87a");
    assert_eq!(Rgb(0, 10, 255).css(), "#000aff");
}

fn layer<'a>(svg: &'a str, label: &str) -> &'a str {
    let open = format!(r#"inkscape:label="{label}""#);
    let start = svg
        .find(&open)
        .unwrap_or_else(|| panic!("no {label} layer"));
    let end = svg[start..].find("</g>").unwrap() + start;
    &svg[start..end]
}

fn guide(radius: f64) -> Shape {
    Shape::Arc {
        radius,
        start: 0.0,
        end: 1.0,
        width: 0.5 / 300.0,
        alpha: GUIDE_ALPHA,
    }
}

#[test]
fn the_plotter_draws_heavier_marks_with_more_passes_of_the_pen() {
    let drawing = Drawing {
        shapes: vec![
            Shape::Arc {
                radius: 0.4,
                start: 0.0,
                end: 1.0,
                width: 0.01,
                alpha: 0.72,
            },
            guide(0.35),
            Shape::Line {
                from: (0.3, 0.5),
                to: (0.1, 0.5),
                width: 1.0 / 300.0,
                alpha: 0.8,
            },
            Shape::Dot {
                at: (0.5, 0.2),
                radius: 0.008,
                alpha: 0.85,
            },
        ],
        wobble: None,
    };
    let svg = svg::plot(&drawing);
    let marks = elements(layer(&svg, "marks"));
    let guides = elements(layer(&svg, "guides"));
    assert_eq!(guides.len(), 1, "a guide is one pass");
    assert_eq!(marks.len(), 5 + 2 + 4, "5 passes, 2 passes, 4 rings");
    let radii: Vec<f64> = marks[..5]
        .iter()
        .map(|m| {
            let (x, y) = points(m.attr("d"))[0];
            (x - 0.5).hypot(y - 0.5)
        })
        .collect();
    for (pass, radius) in radii.iter().enumerate() {
        assert!(close(*radius, 0.4 + (pass as f64 - 2.0) * svg::PEN, 1e-4));
    }
}

#[test]
fn the_plotter_file_is_black_line_art_at_150_mm() {
    let svg = svg::plotter(&zazen());
    assert!(svg.contains(r#"width="150mm" height="150mm" viewBox="0 0 1 1""#));
    assert!(svg.contains(r#"xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape""#));
    assert!(!svg.contains("opacity"));
    assert!(!svg.contains("<circle"));
    for label in ["marks", "guides"] {
        let group = layer(&svg, label);
        assert!(group.contains(r##"fill="none" stroke="#000000""##));
        assert!(group.contains(&format!(r#"stroke-width="{:.6}""#, svg::PEN)));
    }
    let seal = zazen();
    assert_eq!(elements(layer(&svg, "guides")).len(), seal.guides.len());
}

#[test]
fn the_hanko_is_one_vermilion_at_full_ink_without_guides() {
    let seal = zazen();
    let drawing = seal.drawing();
    let svg = svg::hanko(&seal);
    let stamped = elements(&svg);
    assert_eq!(stamped.len(), drawing.shapes.len() - seal.guides.len());
    assert!(svg.contains(r#"viewBox="-0.02 -0.02 1.04 1.04""#));
    assert!(!svg.contains("<rect"));
    let colors: Vec<&str> = svg
        .split('"')
        .filter(|s| s.starts_with('#') && s.len() == 7)
        .collect();
    assert!(colors.iter().all(|c| *c == HANKO.css()), "{colors:?}");
    for element in &stamped {
        let alpha = match element.tag.as_str() {
            "path" => element.number("stroke-opacity"),
            _ => element.number("fill-opacity"),
        };
        assert_eq!(alpha, 1.0);
    }
    let Shape::Arc { width: rim, .. } = drawing.shapes[0] else {
        panic!("the rim comes first");
    };
    assert!(close(stamped[0].number("stroke-width"), rim * 2.6, 5e-6));
}

#[test]
fn each_sit_stamps_with_its_own_grain() {
    let seal = zazen();
    let mut other = seal.clone();
    other.wobble.seed = seal.wobble.seed.wrapping_add(1);
    let seed = |svg: &str| {
        let at = svg.find("seed=\"").unwrap() + 6;
        svg[at..at + svg[at..].find('"').unwrap()].to_string()
    };
    assert_eq!(seed(&svg::hanko(&seal)), seed(&svg::hanko(&seal)));
    assert_ne!(seed(&svg::hanko(&seal)), seed(&svg::hanko(&other)));
}

#[test]
fn a_drawing_gives_a_canvas_the_marks_its_svg_draws() {
    let drawing = zazen().drawing();
    let picture = svg::shapes(&drawing, INK);
    let strokes = svg::strokes(&drawing);
    assert_eq!(strokes.len(), drawing.shapes.len());
    for (stroke, shape) in strokes.iter().zip(&drawing.shapes) {
        match *shape {
            Shape::Arc { width, alpha, .. } | Shape::Line { width, alpha, .. } => {
                assert!(picture.contains(&format!(r#"d="{}""#, stroke.d)));
                assert_eq!(
                    (stroke.width, stroke.alpha, stroke.fill),
                    (width, alpha, None)
                );
            }
            Shape::Dot { alpha, .. } => {
                assert!(stroke.d.ends_with('Z'));
                assert_eq!((stroke.alpha, stroke.fill), (alpha, Some("nonzero")));
            }
            Shape::Band {
                inner,
                outer,
                alpha,
            } => {
                assert_eq!(
                    (stroke.alpha, stroke.fill, stroke.band),
                    (alpha, None, Some([inner, outer]))
                );
            }
        }
    }
}

#[test]
fn a_band_gives_a_canvas_the_rings_it_glows_between_as_the_cli_draws_it() {
    let drawing = Drawing {
        shapes: vec![Shape::Band {
            inner: 0.2,
            outer: 0.3,
            alpha: 0.5,
        }],
        wobble: None,
    };
    let [band] = svg::strokes(&drawing).try_into().unwrap();
    assert_eq!(
        (band.band, band.fill, band.alpha),
        (Some([0.2, 0.3]), None, 0.5)
    );
}
