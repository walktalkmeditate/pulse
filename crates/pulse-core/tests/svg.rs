use std::f64::consts::{PI, TAU};

use pulse_core::analysis::analyze;
use pulse_core::draw::{Drawing, Rgb, Shape, Wobble};
use pulse_core::palette::{Theme, practice_ink};
use pulse_core::raster::ink_map;
use pulse_core::seal::{Seal, SealInput};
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
