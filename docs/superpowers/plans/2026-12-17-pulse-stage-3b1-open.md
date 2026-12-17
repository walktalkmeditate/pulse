# pulse Stage 3b-1 (Open) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `pulse open` shows every recorded sit in the browser: a season-tinted seal wall, and a sit page with the seal as cover, the note as its legend, details, five downloads, and delete to the trash with undo.

**Architecture:** The pure core gains SVG output for the seal (page, plotter, hanko) using the terminal's wobble, serializable seals, the legend circle, and the details rows. The CLI keeps each sit's seal in `index.json`, moves sits to and from a trash folder, and serves the dashboard with `pulse open`: axum on 127.0.0.1, a per-launch token, a Host check, and the web app embedded with rust-embed. `pulse-wasm` gives the browser the same core; `web/` is a framework-free Vite and TypeScript app that arranges what the core draws.

**Tech Stack:** Rust 1.99.1 (edition 2024); axum 0.8, rust-embed 8, getrandom 0.3, webbrowser 1; wasm-bindgen 0.2.130; Vite 8, TypeScript 7, Vitest 5, jsdom; Cormorant Garamond and Lato from @fontsource.

**Spec:** `docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md` (parent: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`)

## Global Constraints

- Edition 2024, toolchain 1.99.1.
- pulse-core stays pure: no I/O, no clock, no environment, no randomness. Its dependencies stay `serde` and `serde_json` (`serde_json` gains its `float_roundtrip` feature). It must still build for `wasm32-unknown-unknown`.
- New CLI dependencies, exactly: `axum = "0.8"`, `rust-embed = { version = "8", features = ["mime-guess"] }`, `getrandom = "0.3"`, `webbrowser = "1"`; dev: `http-body-util = "0.1"`, `tower = { version = "0.5", features = ["util"] }`. tokio gains `net` and `signal` (and `io-util` for tests).
- `pulse-wasm` pins `wasm-bindgen = "=0.2.130"`. Its CLI lives in `target/tools`, never in the global cargo bin, so other projects' wasm-bindgen installs are untouched.
- Web: Vite 8, TypeScript 7, Vitest 5, jsdom for page tests, no framework. Fonts come from `@fontsource`; nothing loads from a CDN.
- Text from sit files (practice names, notes, file names) is never inserted as HTML. Only SVG drawn by the core goes through `innerHTML`.
- `pulse open` binds 127.0.0.1 only. Every `/api/` request needs the launch token in `X-Pulse-Token`; every request needs a `Host` of exactly `127.0.0.1:<port>` or `localhost:<port>`; no response carries CORS headers; every response carries the spec's CSP.
- Nothing is ever erased: delete moves a sit to `trash/` beside `sits/`.
- No scores, grades, personal bests, or streaks.
- American English. No comments that restate code.
- Rust: `cargo fmt --all` before every commit; `cargo clippy --workspace --all-targets -- -D warnings` must pass (check its exit status). Web: `npx vitest run` and `npx tsc --noEmit` in `web/` must pass.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never run `pulse` against the real `~/.local/share/pulse` or `~/.config/pulse`; try it with `XDG_DATA_HOME`, `XDG_CONFIG_HOME` and `HOME` pointed at a scratch folder.

## Review Focus

1. **Practice names and notes with markup characters** (`<`, `&`, quotes) show as text on the wall, the sit page, the legend, and the details, never as markup. Tests: Task 10 `pages.test.ts` "shows on the wall as text…"; Task 11 `pages.test.ts` "shows on the sit page, its legend, and its details as text…".
2. **A file copied into the sits folder by hand** with a space or `#` in its name (Finder's "… copy.pulse.json") opens, moves to the trash, and comes back. Test: Task 8 `a_file_copied_in_by_hand_opens_and_moves_like_any_other`.
3. **A sit with no note** has no legend and no note line, and nothing else breaks. Test: Task 11 `pages.test.ts` "a sit without a note".
4. **A sits folder pulse open can't read** gets an API error with the reason, not a hang or an empty page. Test: Task 8 `a_sits_folder_that_cannot_be_read_is_explained`.
5. **Delete clicked twice** moves the sit once; the second request is refused and nothing else moves. Test: Task 8 `deleting_twice_moves_the_sit_once`.

## File Structure

```
crates/pulse-core/
├── Cargo.toml                 serde_json float_roundtrip
└── src/
    ├── draw.rs                Rgb::css, Wobble::displacement and shown_at, Wobble serde
    ├── raster.rs              uses Wobble::displacement
    ├── svg.rs                 seal (page), plot/plotter (pen), hanko (stamp)
    ├── palette.rs             HANKO
    ├── seal.rs                GUIDE_ALPHA, Legend, Seal::legend, serde for seals
    └── analysis/summary.rs    Row, rows, clock; ANALYSIS_VERSION 2
crates/pulse-wasm/             openSit, sealSvg, plotterSvg, hankoSvg
src/
├── index.rs                   entries carry seals; pending
├── paths.rs                   Layout.trash
├── store.rs                   trash, restore, trashed
├── open.rs                    the dashboard: router, guard, API, assets, start, serve
├── cli.rs, commands.rs, lib.rs  pulse open
└── report.rs                  details from the core's rows; after_save
web/
├── package.json, tsconfig.json, vite.config.ts, index.html
├── scripts/build-wasm.sh
└── src/  main, token, routes, store, theme, season, dom, wasm, types,
          wall, sit, legend, downloads, words, trash, style.css, and tests
```

---

### Task 1: Draw seals as SVG with the terminal's wobble

**Files:**
- Modify: `crates/pulse-core/src/draw.rs` (Rgb::css; Wobble::displacement and shown_at; the value noise moves here)
- Modify: `crates/pulse-core/src/raster.rs` (uses `Wobble::displacement`)
- Create: `crates/pulse-core/src/svg.rs`
- Modify: `crates/pulse-core/src/lib.rs` (adds `svg`)
- Test: `crates/pulse-core/tests/svg.rs`

**Interfaces:**
- Produces: `Rgb::css(&self) -> String` ("#c8a87a"); `Wobble::displacement(&self, (f64, f64)) -> (f64, f64)`; `Wobble::shown_at(&self, (f64, f64)) -> (f64, f64)`; `svg::seal(&Seal, Theme) -> String`; `svg::shapes(&Drawing, Rgb) -> String` (one `<path>` or `<circle>` per shape, each on its own line, inside a `<g>` with the ink).

- [ ] **Step 1: Write the failing tests**

The strongest check is that every point of the SVG lies on the rasterized ink: if the wobble were inverted the wrong way, points would miss by about 8 px at 1024 px.

**File:** `crates/pulse-core/tests/svg.rs`
```rust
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
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test svg`
Expected: FAIL to compile: `unresolved import pulse_core::svg`, `no method named css found for struct Rgb`, `no method named displacement found for struct Wobble`.

- [ ] **Step 3: Move the wobble into draw.rs and write svg.rs**

The displacement field moves unchanged from `raster.rs`, so the reference images stay identical.

**File:** `crates/pulse-core/src/draw.rs`
```rust
//! Shape models: what a seal or a scene frame looks like, apart from how it is
//! shown. Coordinates are in a unit square with its center at (0.5, 0.5).
//! Angles are radians measured clockwise from the right, so the top is −π/2.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rgb(pub u8, pub u8, pub u8);

const NOISE_FREQUENCY: f64 = 12.0;

impl Rgb {
    pub const fn hex(value: u32) -> Rgb {
        Rgb((value >> 16) as u8, (value >> 8) as u8, value as u8)
    }

    pub fn css(&self) -> String {
        format!("#{:02x}{:02x}{:02x}", self.0, self.1, self.2)
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Wobble {
    pub seed: u64,
    pub amount: f64,
}

impl Wobble {
    /// The rasterizer gives the pixel at `point` the ink found at
    /// `point + displacement(point)`.
    pub fn displacement(&self, point: (f64, f64)) -> (f64, f64) {
        let x = point.0 * NOISE_FREQUENCY;
        let y = point.1 * NOISE_FREQUENCY;
        (
            self.amount * value_noise(self.seed, x, y),
            self.amount * value_noise(self.seed ^ 0x9E37_79B9_7F4A_7C15, x, y),
        )
    }

    /// Where a shape point appears once wobbled: the `u` with
    /// `u + displacement(u) = point`, found in two fixed-point steps.
    pub fn shown_at(&self, point: (f64, f64)) -> (f64, f64) {
        let d = self.displacement(point);
        let d = self.displacement((point.0 - d.0, point.1 - d.1));
        (point.0 - d.0, point.1 - d.1)
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Shape {
    Arc {
        radius: f64,
        start: f64,
        end: f64,
        width: f64,
        alpha: f64,
    },
    Line {
        from: (f64, f64),
        to: (f64, f64),
        width: f64,
        alpha: f64,
    },
    Dot {
        at: (f64, f64),
        radius: f64,
        alpha: f64,
    },
    Band {
        inner: f64,
        outer: f64,
        alpha: f64,
    },
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Drawing {
    pub shapes: Vec<Shape>,
    pub wobble: Option<Wobble>,
}

pub const CENTER: (f64, f64) = (0.5, 0.5);

pub fn point_at(radius: f64, angle: f64) -> (f64, f64) {
    (
        CENTER.0 + radius * angle.cos(),
        CENTER.1 + radius * angle.sin(),
    )
}

impl Drawing {
    pub fn scaled(&self, factor: f64) -> Drawing {
        let point = |(x, y): (f64, f64)| {
            (
                CENTER.0 + (x - CENTER.0) * factor,
                CENTER.1 + (y - CENTER.1) * factor,
            )
        };
        let shapes = self
            .shapes
            .iter()
            .map(|shape| match *shape {
                Shape::Arc {
                    radius,
                    start,
                    end,
                    width,
                    alpha,
                } => Shape::Arc {
                    radius: radius * factor,
                    start,
                    end,
                    width: width * factor,
                    alpha,
                },
                Shape::Line {
                    from,
                    to,
                    width,
                    alpha,
                } => Shape::Line {
                    from: point(from),
                    to: point(to),
                    width: width * factor,
                    alpha,
                },
                Shape::Dot { at, radius, alpha } => Shape::Dot {
                    at: point(at),
                    radius: radius * factor,
                    alpha,
                },
                Shape::Band {
                    inner,
                    outer,
                    alpha,
                } => Shape::Band {
                    inner: inner * factor,
                    outer: outer * factor,
                    alpha,
                },
            })
            .collect();
        Drawing {
            shapes,
            wobble: self.wobble.map(|w| Wobble {
                seed: w.seed,
                amount: w.amount * factor,
            }),
        }
    }

    pub fn faded(&self, factor: f64) -> Drawing {
        Drawing {
            shapes: self
                .shapes
                .iter()
                .map(|shape| shape.faded(factor))
                .collect(),
            wobble: self.wobble,
        }
    }
}

impl Shape {
    pub fn faded(self, factor: f64) -> Shape {
        let fade = |alpha: f64| alpha * factor.clamp(0.0, 1.0);
        match self {
            Shape::Arc {
                radius,
                start,
                end,
                width,
                alpha,
            } => Shape::Arc {
                radius,
                start,
                end,
                width,
                alpha: fade(alpha),
            },
            Shape::Line {
                from,
                to,
                width,
                alpha,
            } => Shape::Line {
                from,
                to,
                width,
                alpha: fade(alpha),
            },
            Shape::Dot { at, radius, alpha } => Shape::Dot {
                at,
                radius,
                alpha: fade(alpha),
            },
            Shape::Band {
                inner,
                outer,
                alpha,
            } => Shape::Band {
                inner,
                outer,
                alpha: fade(alpha),
            },
        }
    }
}

pub(crate) fn smoothstep(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

fn value_noise(seed: u64, x: f64, y: f64) -> f64 {
    let (xi, yi) = (x.floor(), y.floor());
    let (fx, fy) = (smoothstep(x - xi), smoothstep(y - yi));
    let corner = |dx: f64, dy: f64| lattice(seed, (xi + dx) as i64, (yi + dy) as i64);
    let top = corner(0.0, 0.0) + (corner(1.0, 0.0) - corner(0.0, 0.0)) * fx;
    let bottom = corner(0.0, 1.0) + (corner(1.0, 1.0) - corner(0.0, 1.0)) * fx;
    top + (bottom - top) * fy
}

fn lattice(seed: u64, x: i64, y: i64) -> f64 {
    let mut h = seed
        ^ (x as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ (y as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F);
    h ^= h >> 33;
    h = h.wrapping_mul(0xFF51_AFD7_ED55_8CCD);
    h ^= h >> 33;
    h = h.wrapping_mul(0xC4CE_B9FE_1A85_EC53);
    h ^= h >> 33;
    (h >> 11) as f64 / (1u64 << 53) as f64 * 2.0 - 1.0
}
```

**File:** `crates/pulse-core/src/raster.rs`
```rust
//! Turns a `Drawing` into pixels. Every drawing is one ink on one paper, so the
//! rasterizer produces an ink map (coverage per pixel) and colors come last.

use std::f64::consts::{FRAC_PI_2, TAU};

use crate::draw::{CENTER, Drawing, Rgb, Shape, point_at, smoothstep};

#[derive(Debug, Clone, PartialEq)]
pub struct InkMap {
    width: usize,
    height: usize,
    cover: Vec<f32>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Surface {
    pub width: usize,
    pub height: usize,
    pub rgba: Vec<u8>,
}

impl InkMap {
    pub fn blank(width: usize, height: usize) -> InkMap {
        InkMap {
            width,
            height,
            cover: vec![0.0; width * height],
        }
    }

    pub fn width(&self) -> usize {
        self.width
    }

    pub fn height(&self) -> usize {
        self.height
    }

    pub fn at(&self, x: usize, y: usize) -> f32 {
        self.cover[y * self.width + x]
    }

    pub fn develop(&self, t: f64) -> InkMap {
        let t = t.clamp(0.0, 1.0) as f32;
        let cover = self
            .cover
            .iter()
            .map(|&a| a * ((1.6 * t - (1.0 - a)) / 0.6).clamp(0.0, 1.0))
            .collect();
        InkMap {
            width: self.width,
            height: self.height,
            cover,
        }
    }

    pub fn paint(&self, ink: Rgb, paper: Rgb) -> Surface {
        let mix =
            |p: u8, i: u8, a: f32| (f32::from(p) + (f32::from(i) - f32::from(p)) * a).round() as u8;
        let mut rgba = Vec::with_capacity(self.cover.len() * 4);
        for &a in &self.cover {
            rgba.extend_from_slice(&[
                mix(paper.0, ink.0, a),
                mix(paper.1, ink.1, a),
                mix(paper.2, ink.2, a),
                255,
            ]);
        }
        Surface {
            width: self.width,
            height: self.height,
            rgba,
        }
    }
}

impl Surface {
    pub fn filled(width: usize, height: usize, color: Rgb) -> Surface {
        Surface {
            width,
            height,
            rgba: [color.0, color.1, color.2, 255].repeat(width * height),
        }
    }

    pub fn pixel(&self, x: usize, y: usize) -> [u8; 4] {
        let i = (y * self.width + x) * 4;
        [
            self.rgba[i],
            self.rgba[i + 1],
            self.rgba[i + 2],
            self.rgba[i + 3],
        ]
    }

    pub fn blit(&mut self, other: &Surface, left: usize, top: usize) {
        for y in 0..other.height {
            let ty = top + y;
            if ty >= self.height {
                break;
            }
            for x in 0..other.width {
                let tx = left + x;
                if tx >= self.width {
                    break;
                }
                let from = (y * other.width + x) * 4;
                let to = (ty * self.width + tx) * 4;
                self.rgba[to..to + 4].copy_from_slice(&other.rgba[from..from + 4]);
            }
        }
    }
}

pub fn ink_map(drawing: &Drawing, width: usize, height: usize) -> InkMap {
    let mut map = InkMap::blank(width, height);
    if width == 0 || height == 0 {
        return map;
    }
    let scale = width.min(height) as f64;
    let origin = ((width as f64 - scale) / 2.0, (height as f64 - scale) / 2.0);
    let pixel = 1.0 / scale;
    let pad = drawing.wobble.map_or(0.0, |w| w.amount) + 2.0 * pixel;
    for shape in &drawing.shapes {
        let ((x0, y0), (x1, y1)) = bounds(shape);
        let to_px =
            |u: f64, o: f64, limit: usize| ((u * scale + o).floor().max(0.0) as usize).min(limit);
        let left = to_px(x0 - pad, origin.0, width);
        let right = to_px(x1 + pad, origin.0, width.saturating_sub(1)) + 1;
        let top = to_px(y0 - pad, origin.1, height);
        let bottom = to_px(y1 + pad, origin.1, height.saturating_sub(1)) + 1;
        for py in top..bottom.min(height) {
            for px in left..right.min(width) {
                let mut u = (
                    (px as f64 + 0.5 - origin.0) / scale,
                    (py as f64 + 0.5 - origin.1) / scale,
                );
                if let Some(wobble) = drawing.wobble {
                    let (dx, dy) = wobble.displacement(u);
                    u = (u.0 + dx, u.1 + dy);
                }
                let s = coverage(shape, u, pixel) as f32;
                if s > 0.0 {
                    let a = &mut map.cover[py * width + px];
                    *a += s * (1.0 - *a);
                }
            }
        }
    }
    map
}

fn coverage(shape: &Shape, u: (f64, f64), pixel: f64) -> f64 {
    let edge = |half_width: f64, distance: f64| {
        ((half_width.max(pixel / 2.0) - distance) / pixel + 0.5).clamp(0.0, 1.0)
    };
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            alpha,
        } => alpha * edge(width / 2.0, arc_distance(u, radius, start, end)),
        Shape::Line {
            from,
            to,
            width,
            alpha,
        } => alpha * edge(width / 2.0, segment_distance(u, from, to)),
        Shape::Dot { at, radius, alpha } => alpha * edge(radius, distance(u, at)),
        Shape::Band {
            inner,
            outer,
            alpha,
        } => {
            let middle = (inner + outer) / 2.0;
            let half = (outer - inner) / 2.0;
            if half <= 0.0 {
                return 0.0;
            }
            let k = 1.0 - (distance(u, CENTER) - middle).abs() / half;
            alpha * smoothstep(k)
        }
    }
}

fn arc_distance(u: (f64, f64), radius: f64, start: f64, end: f64) -> f64 {
    let span = end - start;
    let r = distance(u, CENTER);
    if span >= TAU {
        return (r - radius).abs();
    }
    let angle = (u.1 - CENTER.1).atan2(u.0 - CENTER.0);
    if (angle - start).rem_euclid(TAU) <= span {
        (r - radius).abs()
    } else {
        distance(u, point_at(radius, start)).min(distance(u, point_at(radius, end)))
    }
}

fn segment_distance(u: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let length_squared = dx * dx + dy * dy;
    if length_squared == 0.0 {
        return distance(u, a);
    }
    let t = (((u.0 - a.0) * dx + (u.1 - a.1) * dy) / length_squared).clamp(0.0, 1.0);
    distance(u, (a.0 + t * dx, a.1 + t * dy))
}

fn distance(a: (f64, f64), b: (f64, f64)) -> f64 {
    ((a.0 - b.0).powi(2) + (a.1 - b.1).powi(2)).sqrt()
}

fn bounds(shape: &Shape) -> ((f64, f64), (f64, f64)) {
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            ..
        } => {
            let mut points = vec![point_at(radius, start), point_at(radius, end)];
            for k in 0..4 {
                let angle = f64::from(k) * FRAC_PI_2;
                if end - start >= TAU || (angle - start).rem_euclid(TAU) <= end - start {
                    points.push(point_at(radius, angle));
                }
            }
            grow(enclose(&points), width / 2.0)
        }
        Shape::Line {
            from, to, width, ..
        } => grow(enclose(&[from, to]), width / 2.0),
        Shape::Dot { at, radius, .. } => grow((at, at), radius),
        Shape::Band { outer, .. } => grow((CENTER, CENTER), outer),
    }
}

fn enclose(points: &[(f64, f64)]) -> ((f64, f64), (f64, f64)) {
    points.iter().fold(
        (
            (f64::INFINITY, f64::INFINITY),
            (f64::NEG_INFINITY, f64::NEG_INFINITY),
        ),
        |((x0, y0), (x1, y1)), &(x, y)| ((x0.min(x), y0.min(y)), (x1.max(x), y1.max(y))),
    )
}

fn grow(((x0, y0), (x1, y1)): ((f64, f64), (f64, f64)), by: f64) -> ((f64, f64), (f64, f64)) {
    ((x0 - by, y0 - by), (x1 + by, y1 + by))
}
```

**File:** `crates/pulse-core/src/svg.rs`
```rust
//! Seals as SVG. Each drawing is the same `Drawing` the terminal rasterizes,
//! wobble included, so a seal is the same picture on every screen.

use std::f64::consts::TAU;

use crate::draw::{Drawing, Rgb, Shape, Wobble, point_at};
use crate::palette::{Theme, practice_ink};
use crate::seal::Seal;

const STEP: f64 = 0.004;
const PAGE_VIEW: &str = "-0.06 -0.06 1.12 1.12";

pub fn seal(seal: &Seal, theme: Theme) -> String {
    let ink = practice_ink(&seal.practice, theme);
    format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="{PAGE_VIEW}">{}</svg>"#,
        shapes(&seal.drawing(), ink)
    )
}

pub fn shapes(drawing: &Drawing, ink: Rgb) -> String {
    let mut out = format!(
        r#"<g fill="none" stroke="{}" stroke-linecap="round" stroke-linejoin="round">"#,
        ink.css()
    );
    out.push('\n');
    for shape in &drawing.shapes {
        out.push_str(&element(shape, drawing.wobble, ink));
        out.push('\n');
    }
    out.push_str("</g>");
    out
}

fn element(shape: &Shape, wobble: Option<Wobble>, ink: Rgb) -> String {
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            alpha,
        } => stroke(
            &arc_points(radius, start, end, wobble),
            end - start >= TAU,
            width,
            alpha,
        ),
        Shape::Line {
            from,
            to,
            width,
            alpha,
        } => stroke(&line_points(from, to, wobble), false, width, alpha),
        Shape::Dot { at, radius, alpha } => {
            let (x, y) = place(at, wobble);
            format!(
                r#"<circle cx="{}" cy="{}" r="{}" fill="{}" stroke="none" fill-opacity="{}"/>"#,
                coordinate(x),
                coordinate(y),
                size(radius),
                ink.css(),
                opacity(alpha)
            )
        }
        Shape::Band {
            inner,
            outer,
            alpha,
        } => {
            let d = format!(
                "{} {}",
                path_data(&arc_points(outer, 0.0, TAU, wobble), true),
                path_data(&arc_points(inner, 0.0, TAU, wobble), true)
            );
            format!(
                r#"<path d="{d}" fill="{}" fill-rule="evenodd" stroke="none" fill-opacity="{}"/>"#,
                ink.css(),
                opacity(alpha)
            )
        }
    }
}

fn stroke(points: &[(f64, f64)], closed: bool, width: f64, alpha: f64) -> String {
    format!(
        r#"<path d="{}" stroke-width="{}" stroke-opacity="{}"/>"#,
        path_data(points, closed),
        size(width),
        opacity(alpha)
    )
}

pub(crate) fn arc_points(
    radius: f64,
    start: f64,
    end: f64,
    wobble: Option<Wobble>,
) -> Vec<(f64, f64)> {
    let span = (end - start).min(TAU);
    let full = end - start >= TAU;
    let segments = ((span.abs() * radius / STEP).ceil() as usize).max(2);
    let count = if full { segments } else { segments + 1 };
    (0..count)
        .map(|i| {
            let angle = start + span * i as f64 / segments as f64;
            place(point_at(radius, angle), wobble)
        })
        .collect()
}

pub(crate) fn line_points(
    from: (f64, f64),
    to: (f64, f64),
    wobble: Option<Wobble>,
) -> Vec<(f64, f64)> {
    let length = (to.0 - from.0).hypot(to.1 - from.1);
    let segments = ((length / STEP).ceil() as usize).max(1);
    (0..=segments)
        .map(|i| {
            let t = i as f64 / segments as f64;
            place(
                (from.0 + (to.0 - from.0) * t, from.1 + (to.1 - from.1) * t),
                wobble,
            )
        })
        .collect()
}

pub(crate) fn place(point: (f64, f64), wobble: Option<Wobble>) -> (f64, f64) {
    wobble.map_or(point, |w| w.shown_at(point))
}

pub(crate) fn path_data(points: &[(f64, f64)], closed: bool) -> String {
    let mut d = String::new();
    for (i, &(x, y)) in points.iter().enumerate() {
        d.push(if i == 0 { 'M' } else { 'L' });
        d.push_str(&coordinate(x));
        d.push(' ');
        d.push_str(&coordinate(y));
    }
    if closed {
        d.push('Z');
    }
    d
}

pub(crate) fn coordinate(value: f64) -> String {
    format!("{value:.4}")
}

pub(crate) fn size(value: f64) -> String {
    format!("{value:.6}")
}

pub(crate) fn opacity(value: f64) -> String {
    format!("{value:.3}")
}
```

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod analysis;
pub mod draw;
pub mod error;
pub mod frame;
pub mod hr;
pub mod journal;
pub mod palette;
pub mod pmd;
pub mod raster;
pub mod scene;
pub mod seal;
pub mod session;
pub mod sim;
pub mod sit;
pub mod svg;
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test -p pilgrim-pulse-core --test svg && cargo test -p pilgrim-pulse-core --test references`
Expected: `6 passed` for svg; references all pass (the terminal's pixels are unchanged).

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: all pass, clippy exit 0, wasm builds.

```bash
git add crates/pulse-core/src/draw.rs crates/pulse-core/src/raster.rs crates/pulse-core/src/svg.rs crates/pulse-core/src/lib.rs crates/pulse-core/tests/svg.rs
git commit -m "Draw seals as SVG with the terminal's wobble

The dashboard and the downloads need the seal as SVG. The wobble's
displacement field moves from the rasterizer onto Wobble, and the SVG
places each point where the terminal shows it, so a seal is the same
picture in the browser and the terminal.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2: Draw the seal for a pen plotter and as a vermilion hanko

**Files:**
- Modify: `crates/pulse-core/src/seal.rs` (`GUIDE_ALPHA`)
- Modify: `crates/pulse-core/src/palette.rs` (`HANKO`)
- Modify: `crates/pulse-core/src/svg.rs` (`PEN`, `plot`, `plotter`, `hanko`)
- Test: `crates/pulse-core/tests/svg.rs`

**Interfaces:**
- Consumes: `svg::shapes`, `Wobble::shown_at` (Task 1).
- Produces: `seal::GUIDE_ALPHA: f64 = 0.13` (how guide rings are recognized); `palette::HANKO: Rgb` (#C8372D); `svg::PEN: f64` (0.3 mm of a 150 mm seal); `svg::plot(&Drawing) -> String`; `svg::plotter(&Seal) -> String`; `svg::hanko(&Seal) -> String`.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/svg.rs`
```rust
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
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test svg`
Expected: FAIL to compile: `cannot find function hanko / plot / plotter in module svg`, `cannot find value PEN`, `unresolved import pulse_core::palette::HANKO`, `unresolved import pulse_core::seal::GUIDE_ALPHA`.

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/seal.rs`
```rust
//! The sit's seal: rings of five minutes, one dash per breath, ring weight from
//! heart rate, a line at the settling point, and a dot per movement. Every mark
//! is a measurement. The same input always gives the same seal.

use std::f64::consts::{FRAC_PI_2, TAU};

use crate::analysis::{Analysis, BreathKind, GapKind, Output, session_duration};
use crate::draw::{Drawing, Shape, Wobble, point_at};
use crate::session::Session;

pub const BOUNDARY_RADIUS: f64 = 0.445;
pub const GUIDE_ALPHA: f64 = 0.13;
const FIRST_RING: f64 = 0.392;
const INNERMOST_RING: f64 = 0.215;
const MAX_SPACING: f64 = 0.046;
const MAX_RINGS: f64 = 12.0;
const BASE_RING_SECS: f64 = 300.0;
const RING_SPILL_SECS: f64 = 1.0;
const START_GAP: f64 = 0.07;
const MIN_HEART_SPAN: f64 = 8.0;
const NO_HEART_WEIGHT: f64 = 0.08;
const WOBBLE: f64 = 0.004;
const SETTLING_REACH: f64 = 0.485;

#[derive(Debug, Clone, PartialEq, Default)]
pub struct SealInput {
    pub id: String,
    pub started_at: String,
    pub practice: String,
    pub duration: f64,
    pub note: Option<String>,
    pub heart_rate: Vec<(f64, f64)>,
    pub breaths: Vec<(f64, BreathKind)>,
    pub in_step: Vec<(f64, f64)>,
    pub low_signal: Vec<(f64, f64)>,
    pub gaps: Vec<(f64, f64)>,
    pub heart_gaps: Vec<(f64, f64)>,
    pub movements: Vec<(f64, f64)>,
    pub settling: Option<f64>,
    pub open_at: Option<f64>,
    pub planned: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stroke {
    Breath,
    InStep,
    Heart,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Mark {
    pub ring: usize,
    pub start: f64,
    pub end: f64,
    pub stroke: Stroke,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Span {
    pub ring: usize,
    pub start: f64,
    pub end: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Caption {
    pub minutes: u32,
    pub practice: String,
    pub started_at: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Seal {
    pub practice: String,
    pub caption: Caption,
    pub ring_secs: f64,
    pub start_angle: f64,
    pub weights: Vec<f64>,
    pub guides: Vec<Span>,
    pub marks: Vec<Mark>,
    pub settling: Option<f64>,
    pub movements: Vec<f64>,
    pub wobble: Wobble,
}

impl SealInput {
    pub fn new(id: &str, started_at: &str, practice: &str) -> SealInput {
        SealInput {
            id: id.to_string(),
            started_at: started_at.to_string(),
            practice: practice.to_string(),
            ..SealInput::default()
        }
    }

    pub fn from_analysis(session: &Session, analysis: &Analysis) -> SealInput {
        let mut input = SealInput::new(&session.id, &session.started_at, &session.practice);
        input.note = session.note.clone();
        for output in &analysis.outputs {
            input.push(output);
        }
        input.duration = session_duration(session);
        input.settling = analysis.measures.settling_secs.value();
        input
    }

    pub fn push(&mut self, output: &Output) {
        match *output {
            Output::HeartRate { at, bpm } => self.heart_rate.push((at, bpm)),
            Output::BreathEvent { at, kind } => self.breaths.push((at, kind)),
            Output::InStep { start, end } => self.in_step.push((start, end)),
            Output::LowSignal { start, end } => self.low_signal.push((start, end)),
            Output::Gap {
                start,
                end,
                kind: GapKind::Motion,
            } => self.gaps.push((start, end)),
            Output::Gap {
                start,
                end,
                kind: GapKind::Heart,
            } => self.heart_gaps.push((start, end)),
            Output::Movement { start, end } => self.movements.push((start, end)),
            Output::Beat { .. }
            | Output::Rmssd { .. }
            | Output::Breath { .. }
            | Output::Swing { .. } => {}
        }
    }
}

impl Seal {
    pub fn build(input: &SealInput) -> Seal {
        let duration = input.duration.max(0.0);
        let laid_out = duration.max(input.planned.unwrap_or(0.0));
        let ring_secs = ring_secs(laid_out);
        let rings = ring_count(laid_out, ring_secs);
        let breath_mode = !input.breaths.is_empty();
        let data = subtract(&[(0.0, duration)], &input.gaps);
        let guide_spans = if breath_mode {
            data.clone()
        } else {
            subtract(&subtract(&data, &input.low_signal), &input.heart_gaps)
        };
        let guides = split_by_ring(&guide_spans, ring_secs, rings);
        let marks = if breath_mode {
            breath_marks(input, duration, ring_secs, rings)
        } else if input.heart_rate.is_empty() {
            Vec::new()
        } else {
            split_by_ring(&guide_spans, ring_secs, rings)
                .into_iter()
                .map(|span| Mark {
                    ring: span.ring,
                    start: span.start,
                    end: span.end,
                    stroke: Stroke::Heart,
                })
                .collect()
        };
        Seal {
            practice: input.practice.clone(),
            caption: Caption {
                minutes: (duration / 60.0).round() as u32,
                practice: input.practice.clone(),
                started_at: input.started_at.clone(),
                note: input.note.clone(),
            },
            ring_secs,
            start_angle: start_angle(&input.started_at),
            weights: weights(input, ring_secs, rings),
            guides,
            marks,
            settling: input.settling.filter(|&t| t >= 0.0 && t <= duration),
            movements: input
                .movements
                .iter()
                .map(|&(start, _)| start)
                .filter(|&t| t >= 0.0 && t <= duration)
                .collect(),
            wobble: Wobble {
                seed: fnv1a(input.id.as_bytes()),
                amount: WOBBLE,
            },
        }
    }

    pub fn rings(&self) -> usize {
        self.weights.len()
    }

    pub fn ring_of(&self, t: f64) -> usize {
        ((t / self.ring_secs).floor().max(0.0) as usize).min(self.rings() - 1)
    }

    pub fn angle(&self, ring: usize, t: f64) -> f64 {
        self.start_angle + (t - ring as f64 * self.ring_secs) / self.ring_secs * TAU
    }

    pub fn radius(&self, ring: usize) -> f64 {
        FIRST_RING - ring as f64 * self.spacing()
    }

    fn spacing(&self) -> f64 {
        if self.rings() > 1 {
            MAX_SPACING.min((FIRST_RING - INNERMOST_RING) / (self.rings() - 1) as f64)
        } else {
            MAX_SPACING
        }
    }

    pub fn mark_width(&self, mark: &Mark) -> f64 {
        let widest = (3.8 / 300.0_f64).min(0.62 * self.spacing());
        let width = (0.24 + 0.76 * self.weights[mark.ring]) * widest;
        match mark.stroke {
            Stroke::InStep => width * 1.45,
            Stroke::Breath | Stroke::Heart => width,
        }
    }

    pub fn drawing(&self) -> Drawing {
        self.drawing_partial(1.0)
    }

    pub fn drawing_partial(&self, settling_drawn: f64) -> Drawing {
        let mut shapes = vec![Shape::Arc {
            radius: BOUNDARY_RADIUS,
            start: self.start_angle + START_GAP,
            end: self.start_angle + TAU - START_GAP,
            width: 1.5 / 300.0,
            alpha: 0.8,
        }];
        for guide in &self.guides {
            shapes.push(Shape::Arc {
                radius: self.radius(guide.ring),
                start: self.angle(guide.ring, guide.start),
                end: self.angle(guide.ring, guide.end),
                width: 0.5 / 300.0,
                alpha: GUIDE_ALPHA,
            });
        }
        for mark in &self.marks {
            shapes.push(Shape::Arc {
                radius: self.radius(mark.ring),
                start: self.angle(mark.ring, mark.start),
                end: self.angle(mark.ring, mark.end),
                width: self.mark_width(mark),
                alpha: if mark.stroke == Stroke::InStep {
                    1.0
                } else {
                    0.72
                },
            });
        }
        if let Some(t) = self.settling.filter(|_| settling_drawn > 0.0) {
            let ring = self.ring_of(t);
            let angle = self.angle(ring, t);
            let inner = self.radius(ring) - 0.025;
            let outer = inner + (SETTLING_REACH - inner) * settling_drawn.min(1.0);
            shapes.push(Shape::Line {
                from: point_at(inner, angle),
                to: point_at(outer, angle),
                width: 1.0 / 300.0,
                alpha: 0.8,
            });
        }
        for &t in &self.movements {
            let ring = self.ring_of(t);
            shapes.push(Shape::Dot {
                at: point_at(self.radius(ring) + 0.02, self.angle(ring, t)),
                radius: 0.008,
                alpha: 0.85,
            });
        }
        Drawing {
            shapes,
            wobble: Some(self.wobble),
        }
    }
}

pub fn ring_secs(duration: f64) -> f64 {
    let mut length = BASE_RING_SECS;
    while ring_count(duration, length) as f64 > MAX_RINGS {
        length *= 2.0;
    }
    length
}

fn ring_count(duration: f64, ring_secs: f64) -> usize {
    ((duration - RING_SPILL_SECS) / ring_secs).ceil().max(1.0) as usize
}

pub fn start_angle(started_at: &str) -> f64 {
    let number = |range: std::ops::Range<usize>| {
        started_at
            .get(range)
            .filter(|digits| digits.bytes().all(|b| b.is_ascii_digit()))
            .and_then(|digits| digits.parse::<u32>().ok())
    };
    let clock = (started_at.as_bytes().get(10) == Some(&b'T'))
        .then(|| number(11..13).zip(number(14..16)))
        .flatten()
        .filter(|&(hour, minute)| hour < 24 && minute < 60);
    let hours = clock.map_or(0.0, |(hour, minute)| {
        f64::from(hour % 12) + f64::from(minute) / 60.0
    });
    -FRAC_PI_2 + hours / 12.0 * TAU
}

fn weights(input: &SealInput, ring_secs: f64, rings: usize) -> Vec<f64> {
    let means: Vec<Option<f64>> = (0..rings)
        .map(|ring| {
            let (from, to) = (ring as f64 * ring_secs, (ring + 1) as f64 * ring_secs);
            let values: Vec<f64> = input
                .heart_rate
                .iter()
                .filter(|&&(t, _)| {
                    t >= from
                        && t < to
                        && !within(&input.low_signal, t)
                        && !within(&input.heart_gaps, t)
                })
                .map(|&(_, bpm)| bpm)
                .collect();
            (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
        })
        .collect();
    let known: Vec<f64> = means.iter().flatten().copied().collect();
    let lowest = known.iter().copied().fold(f64::INFINITY, f64::min);
    let highest = known.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let span = (highest - lowest).max(MIN_HEART_SPAN);
    means
        .iter()
        .map(|mean| mean.map_or(NO_HEART_WEIGHT, |bpm| (bpm - lowest) / span))
        .collect()
}

fn breath_marks(input: &SealInput, duration: f64, ring_secs: f64, rings: usize) -> Vec<Mark> {
    let mut events = input.breaths.clone();
    events.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut breaths = Vec::new();
    let mut pending: Option<f64> = None;
    for (at, kind) in events {
        match kind {
            BreathKind::Inhale => pending = Some(at),
            BreathKind::Exhale => {
                if let Some(start) = pending.take() {
                    breaths.push((start, at));
                }
            }
        }
    }
    if let (Some(start), Some(now)) = (pending, input.open_at) {
        breaths.push((start, now));
    }
    let breaths: Vec<(f64, f64)> = breaths
        .into_iter()
        .map(|(start, end)| (start.max(0.0), end.min(duration)))
        .filter(|&(start, end)| {
            end > start && !input.gaps.iter().any(|&(a, b)| a < end && b > start)
        })
        .collect();
    split_by_ring(&breaths, ring_secs, rings)
        .into_iter()
        .map(|span| Mark {
            ring: span.ring,
            start: span.start,
            end: span.end,
            stroke: if within(&input.in_step, (span.start + span.end) / 2.0) {
                Stroke::InStep
            } else {
                Stroke::Breath
            },
        })
        .collect()
}

fn split_by_ring(spans: &[(f64, f64)], ring_secs: f64, rings: usize) -> Vec<Span> {
    let mut out = Vec::new();
    for &(start, end) in spans {
        let first = (start / ring_secs).floor().max(0.0) as usize;
        for ring in first..rings {
            let (from, to) = (ring as f64 * ring_secs, (ring + 1) as f64 * ring_secs);
            if from >= end {
                break;
            }
            let (a, b) = (start.max(from), end.min(to));
            if b > a {
                out.push(Span {
                    ring,
                    start: a,
                    end: b,
                });
            }
        }
    }
    out
}

fn subtract(spans: &[(f64, f64)], holes: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let mut pieces = spans.to_vec();
    for &(hole_start, hole_end) in holes {
        pieces = pieces
            .into_iter()
            .flat_map(|(start, end)| {
                let mut kept = Vec::new();
                if hole_start > start {
                    kept.push((start, hole_start.min(end)));
                }
                if hole_end < end {
                    kept.push((hole_end.max(start), end));
                }
                if hole_end <= start || hole_start >= end {
                    kept = vec![(start, end)];
                }
                kept
            })
            .filter(|&(start, end)| end > start)
            .collect();
    }
    pieces
}

fn within(spans: &[(f64, f64)], t: f64) -> bool {
    spans.iter().any(|&(start, end)| t >= start && t <= end)
}

fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, &byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01B3)
    })
}
```

**File:** `crates/pulse-core/src/palette.rs`
```rust
//! Pilgrim's paper and the practice inks, after the pilgrim-podcast guide colors.

use crate::draw::Rgb;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Theme {
    Dark,
    Light,
}

pub const HANKO: Rgb = Rgb::hex(0xC8372D);

pub fn paper(theme: Theme) -> Rgb {
    match theme {
        Theme::Dark => Rgb::hex(0x12161D),
        Theme::Light => Rgb::hex(0xF3F1EB),
    }
}

pub fn practice_ink(practice: &str, theme: Theme) -> Rgb {
    let (dark, light) = match practice {
        "zazen" => (0xC8A87A, 0x7A5C36),
        "breath" => (0xA8D8D0, 0x3E7F78),
        "metta" => (0xD9A35A, 0x9A6420),
        "body-scan" => (0x7FA6BA, 0x1B3A4B),
        "open-awareness" => (0xB4C2CA, 0x56656E),
        _ => (0xC8B888, 0x6E6440),
    };
    Rgb::hex(match theme {
        Theme::Dark => dark,
        Theme::Light => light,
    })
}
```

**File:** `crates/pulse-core/src/svg.rs`
```rust
//! Seals as SVG. Each drawing is the same `Drawing` the terminal rasterizes,
//! wobble included, so a seal is the same picture on every screen.

use std::f64::consts::TAU;

use crate::draw::{Drawing, Rgb, Shape, Wobble, point_at};
use crate::palette::{HANKO, Theme, practice_ink};
use crate::seal::{BOUNDARY_RADIUS, GUIDE_ALPHA, Seal};

pub const PEN: f64 = 0.3 / 150.0;
const STEP: f64 = 0.004;
const PAGE_VIEW: &str = "-0.06 -0.06 1.12 1.12";
const HANKO_VIEW: &str = "-0.02 -0.02 1.04 1.04";
const HANKO_RIM: f64 = 2.6;
const HANKO_LINE: f64 = 1.4;

pub fn seal(seal: &Seal, theme: Theme) -> String {
    let ink = practice_ink(&seal.practice, theme);
    format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="{PAGE_VIEW}">{}</svg>"#,
        shapes(&seal.drawing(), ink)
    )
}

pub fn plotter(seal: &Seal) -> String {
    plot(&seal.drawing())
}

pub fn plot(drawing: &Drawing) -> String {
    let (guides, marks): (Vec<&Shape>, Vec<&Shape>) =
        drawing.shapes.iter().partition(|shape| is_guide(shape));
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" \
         xmlns:inkscape=\"http://www.inkscape.org/namespaces/inkscape\" \
         width=\"150mm\" height=\"150mm\" viewBox=\"0 0 1 1\">\n{}\n{}\n</svg>",
        layer("marks", &marks, drawing.wobble),
        layer("guides", &guides, drawing.wobble)
    )
}

pub fn hanko(seal: &Seal) -> String {
    let drawing = seal.drawing();
    let stamped = Drawing {
        shapes: drawing
            .shapes
            .iter()
            .filter(|shape| !is_guide(shape))
            .map(stamp)
            .collect(),
        wobble: drawing.wobble,
    };
    format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="{HANKO_VIEW}">{}<g filter="url(#grain)">{}</g></svg>"#,
        grain(seal.wobble.seed),
        shapes(&stamped, HANKO)
    )
}

pub fn shapes(drawing: &Drawing, ink: Rgb) -> String {
    let mut out = format!(
        r#"<g fill="none" stroke="{}" stroke-linecap="round" stroke-linejoin="round">"#,
        ink.css()
    );
    out.push('\n');
    for shape in &drawing.shapes {
        out.push_str(&element(shape, drawing.wobble, ink));
        out.push('\n');
    }
    out.push_str("</g>");
    out
}

fn element(shape: &Shape, wobble: Option<Wobble>, ink: Rgb) -> String {
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            alpha,
        } => stroke(
            &arc_points(radius, start, end, wobble),
            end - start >= TAU,
            width,
            alpha,
        ),
        Shape::Line {
            from,
            to,
            width,
            alpha,
        } => stroke(&line_points(from, to, wobble), false, width, alpha),
        Shape::Dot { at, radius, alpha } => {
            let (x, y) = place(at, wobble);
            format!(
                r#"<circle cx="{}" cy="{}" r="{}" fill="{}" stroke="none" fill-opacity="{}"/>"#,
                coordinate(x),
                coordinate(y),
                size(radius),
                ink.css(),
                opacity(alpha)
            )
        }
        Shape::Band {
            inner,
            outer,
            alpha,
        } => {
            let d = format!(
                "{} {}",
                path_data(&arc_points(outer, 0.0, TAU, wobble), true),
                path_data(&arc_points(inner, 0.0, TAU, wobble), true)
            );
            format!(
                r#"<path d="{d}" fill="{}" fill-rule="evenodd" stroke="none" fill-opacity="{}"/>"#,
                ink.css(),
                opacity(alpha)
            )
        }
    }
}

fn is_guide(shape: &Shape) -> bool {
    matches!(*shape, Shape::Arc { alpha, .. } if alpha == GUIDE_ALPHA)
}

fn stamp(shape: &Shape) -> Shape {
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            ..
        } => Shape::Arc {
            radius,
            start,
            end,
            width: if radius == BOUNDARY_RADIUS {
                width * HANKO_RIM
            } else {
                width
            },
            alpha: 1.0,
        },
        Shape::Line {
            from, to, width, ..
        } => Shape::Line {
            from,
            to,
            width: width * HANKO_LINE,
            alpha: 1.0,
        },
        Shape::Dot { at, radius, .. } => Shape::Dot {
            at,
            radius,
            alpha: 1.0,
        },
        Shape::Band { inner, outer, .. } => Shape::Band {
            inner,
            outer,
            alpha: 1.0,
        },
    }
}

fn grain(seed: u64) -> String {
    format!(
        r#"<defs><filter id="grain" filterUnits="userSpaceOnUse" x="-0.02" y="-0.02" width="1.04" height="1.04"><feTurbulence type="fractalNoise" baseFrequency="90" numOctaves="3" seed="{}" result="noise"/><feColorMatrix in="noise" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -9 5.9" result="mask"/><feComposite in="SourceGraphic" in2="mask" operator="in"/></filter></defs>"#,
        seed % 10_000
    )
}

fn layer(label: &str, shapes: &[&Shape], wobble: Option<Wobble>) -> String {
    let mut out = format!(
        r##"<g inkscape:groupmode="layer" inkscape:label="{label}" fill="none" stroke="#000000" stroke-width="{}" stroke-linecap="round" stroke-linejoin="round">"##,
        size(PEN)
    );
    out.push('\n');
    for shape in shapes {
        for (points, closed) in passes(shape, wobble) {
            out.push_str(&format!(r#"<path d="{}"/>"#, path_data(&points, closed)));
            out.push('\n');
        }
    }
    out.push_str("</g>");
    out
}

fn passes(shape: &Shape, wobble: Option<Wobble>) -> Vec<(Vec<(f64, f64)>, bool)> {
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            ..
        } => offsets(width)
            .map(|offset| {
                (
                    arc_points(radius + offset, start, end, wobble),
                    end - start >= TAU,
                )
            })
            .collect(),
        Shape::Line {
            from, to, width, ..
        } => {
            let length = (to.0 - from.0).hypot(to.1 - from.1).max(f64::EPSILON);
            let normal = (-(to.1 - from.1) / length, (to.0 - from.0) / length);
            let shift = |p: (f64, f64), by: f64| (p.0 + normal.0 * by, p.1 + normal.1 * by);
            offsets(width)
                .map(|offset| {
                    (
                        line_points(shift(from, offset), shift(to, offset), wobble),
                        false,
                    )
                })
                .collect()
        }
        Shape::Dot { at, radius, .. } => rings(radius, PEN / 2.0)
            .map(|r| (circle_points(at, r, wobble), true))
            .collect(),
        Shape::Band { inner, outer, .. } => rings(outer, inner)
            .map(|r| (circle_points((0.5, 0.5), r, wobble), true))
            .collect(),
    }
}

fn offsets(width: f64) -> impl Iterator<Item = f64> {
    let count = ((width / PEN).round() as usize).max(1);
    (0..count).map(move |k| (k as f64 - (count - 1) as f64 / 2.0) * PEN)
}

fn rings(outer: f64, inner: f64) -> impl Iterator<Item = f64> {
    let count = ((outer - inner) / PEN + 1e-9).floor() as usize + 1;
    (0..count).map(move |k| outer - k as f64 * PEN)
}

fn circle_points(center: (f64, f64), radius: f64, wobble: Option<Wobble>) -> Vec<(f64, f64)> {
    let segments = ((TAU * radius / STEP).ceil() as usize).max(8);
    (0..segments)
        .map(|i| {
            let angle = TAU * i as f64 / segments as f64;
            place(
                (
                    center.0 + radius * angle.cos(),
                    center.1 + radius * angle.sin(),
                ),
                wobble,
            )
        })
        .collect()
}

fn stroke(points: &[(f64, f64)], closed: bool, width: f64, alpha: f64) -> String {
    format!(
        r#"<path d="{}" stroke-width="{}" stroke-opacity="{}"/>"#,
        path_data(points, closed),
        size(width),
        opacity(alpha)
    )
}

fn arc_points(radius: f64, start: f64, end: f64, wobble: Option<Wobble>) -> Vec<(f64, f64)> {
    let span = (end - start).min(TAU);
    let full = end - start >= TAU;
    let segments = ((span.abs() * radius / STEP).ceil() as usize).max(2);
    let count = if full { segments } else { segments + 1 };
    (0..count)
        .map(|i| {
            let angle = start + span * i as f64 / segments as f64;
            place(point_at(radius, angle), wobble)
        })
        .collect()
}

fn line_points(from: (f64, f64), to: (f64, f64), wobble: Option<Wobble>) -> Vec<(f64, f64)> {
    let length = (to.0 - from.0).hypot(to.1 - from.1);
    let segments = ((length / STEP).ceil() as usize).max(1);
    (0..=segments)
        .map(|i| {
            let t = i as f64 / segments as f64;
            place(
                (from.0 + (to.0 - from.0) * t, from.1 + (to.1 - from.1) * t),
                wobble,
            )
        })
        .collect()
}

fn place(point: (f64, f64), wobble: Option<Wobble>) -> (f64, f64) {
    wobble.map_or(point, |w| w.shown_at(point))
}

fn path_data(points: &[(f64, f64)], closed: bool) -> String {
    let mut d = String::new();
    for (i, &(x, y)) in points.iter().enumerate() {
        d.push(if i == 0 { 'M' } else { 'L' });
        d.push_str(&coordinate(x));
        d.push(' ');
        d.push_str(&coordinate(y));
    }
    if closed {
        d.push('Z');
    }
    d
}

fn coordinate(value: f64) -> String {
    format!("{value:.4}")
}

fn size(value: f64) -> String {
    format!("{value:.6}")
}

fn opacity(value: f64) -> String {
    format!("{value:.3}")
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test -p pilgrim-pulse-core --test svg`
Expected: `10 passed`.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: all pass, clippy exit 0.

```bash
git add crates/pulse-core/src/seal.rs crates/pulse-core/src/palette.rs crates/pulse-core/src/svg.rs crates/pulse-core/tests/svg.rs
git commit -m "Draw the seal for a pen plotter and as a vermilion hanko

The sit page offers the seal as plotter line art and as a one-color
stamp. A pen can't vary its width or ink, so heavier marks become extra
passes and the guide rings get their own layer for a finer pen; the
hanko drops the guides, inks every mark fully, and grains each sit's
stamp with its own seed.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3: Save seals as JSON and say where the note's legend runs

**Files:**
- Modify: `crates/pulse-core/Cargo.toml` (`serde_json` with `float_roundtrip`)
- Modify: `crates/pulse-core/src/draw.rs` (Wobble serde; seed as a decimal string)
- Modify: `crates/pulse-core/src/seal.rs` (serde for Seal, Mark, Span, Caption, Stroke; `Legend`, `Seal::legend`)
- Test: `crates/pulse-core/tests/seal.rs`

**Interfaces:**
- Produces: `Seal: Serialize + Deserialize` (camelCase; `Stroke` as "breath", "inStep", "heart"; `wobble.seed` as a decimal string); `Legend { radius: f64, start: f64, sweep: f64 }: Serialize`; `Seal::legend(&self) -> Legend` (radius 0.494, start = start_angle + 0.07, sweep = TAU − 0.14).

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/seal.rs`
```rust
use std::f64::consts::{FRAC_PI_2, TAU};

use pulse_core::analysis::{BreathKind, analyze};
use pulse_core::draw::{Rgb, Shape};
use pulse_core::palette::{Theme, paper, practice_ink};
use pulse_core::seal::{BOUNDARY_RADIUS, Seal, SealInput, Stroke, ring_secs, start_angle};
use pulse_core::sim::simulated_session;

fn input(duration: f64) -> SealInput {
    let mut input = SealInput::new("sit-1", "2026-12-17T06:40:00+09:00", "zazen");
    input.duration = duration;
    input
}

fn breathe(input: &mut SealInput, pairs: &[(f64, f64)]) {
    for &(inhale, exhale) in pairs {
        input.breaths.push((inhale, BreathKind::Inhale));
        input.breaths.push((exhale, BreathKind::Exhale));
    }
}

fn heart(input: &mut SealInput, from: f64, to: f64, bpm: f64) {
    let mut t = from;
    while t < to {
        input.heart_rate.push((t, bpm));
        t += 1.0;
    }
}

fn degrees(angle: f64) -> f64 {
    (angle + FRAC_PI_2).rem_euclid(TAU).to_degrees()
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-9
}

#[test]
fn one_dash_per_breath() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(10.0, 13.0), (18.0, 21.5), (26.0, 29.0)]);
    let seal = Seal::build(&sit);
    let dashes: Vec<(f64, f64)> = seal.marks.iter().map(|m| (m.start, m.end)).collect();
    assert_eq!(dashes, vec![(10.0, 13.0), (18.0, 21.5), (26.0, 29.0)]);
    assert!(
        seal.marks
            .iter()
            .all(|m| m.stroke == Stroke::Breath && m.ring == 0)
    );
}

#[test]
fn a_breath_that_crosses_into_the_next_five_minutes_continues_on_the_next_ring() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(298.0, 302.0)]);
    let seal = Seal::build(&sit);
    let marks: Vec<(usize, f64, f64)> = seal
        .marks
        .iter()
        .map(|m| (m.ring, m.start, m.end))
        .collect();
    assert_eq!(marks, vec![(0, 298.0, 300.0), (1, 300.0, 302.0)]);
    assert!(close(seal.angle(0, 300.0), seal.start_angle + TAU));
    assert!(close(seal.angle(1, 300.0), seal.start_angle));
}

#[test]
fn an_unfinished_in_breath_is_dropped_unless_live() {
    let mut sit = input(120.0);
    breathe(&mut sit, &[(10.0, 13.0)]);
    sit.breaths.push((20.0, BreathKind::Inhale));
    assert_eq!(Seal::build(&sit).marks.len(), 1);
    sit.open_at = Some(22.5);
    let live = Seal::build(&sit);
    assert_eq!(live.marks.len(), 2);
    assert_eq!((live.marks[1].start, live.marks[1].end), (20.0, 22.5));
}

#[test]
fn a_breath_across_a_gap_is_dropped_and_the_gap_is_blank() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(100.0, 104.0), (118.0, 125.0), (140.0, 144.0)]);
    sit.gaps.push((120.0, 135.0));
    let seal = Seal::build(&sit);
    let starts: Vec<f64> = seal.marks.iter().map(|m| m.start).collect();
    assert_eq!(starts, vec![100.0, 140.0]);
    assert!(
        seal.guides
            .iter()
            .all(|g| g.end <= 120.0 || g.start >= 135.0),
        "guides cross the gap: {:?}",
        seal.guides
    );
}

#[test]
fn a_heart_gap_keeps_breath_dashes_and_guide_rings() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(100.0, 104.0)]);
    sit.heart_gaps.push((90.0, 110.0));
    let seal = Seal::build(&sit);
    assert_eq!(seal.marks.len(), 1);
    assert!(
        seal.guides
            .iter()
            .any(|g| g.start <= 100.0 && g.end >= 110.0)
    );
}

#[test]
fn a_heart_gap_breaks_heart_only_arcs() {
    let mut sit = input(300.0);
    heart(&mut sit, 0.0, 300.0, 60.0);
    sit.heart_gaps.push((100.0, 150.0));
    let seal = Seal::build(&sit);
    let spans: Vec<(f64, f64)> = seal.marks.iter().map(|m| (m.start, m.end)).collect();
    assert_eq!(spans, vec![(0.0, 100.0), (150.0, 300.0)]);
}

#[test]
fn breaths_recorded_while_contact_was_lost_stay_on_the_seal() {
    let mut session = simulated_session(
        7,
        1200.0,
        "2026-12-17T06:40:00+09:00",
        "2026-12-17T07:00:00+09:00",
        "zazen",
    );
    session
        .streams
        .heart_rate
        .retain(|s| s.at < 600.0 || s.at > 660.0);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analyze(&session)));
    assert!(
        seal.marks.iter().any(|m| m.start > 605.0 && m.end < 655.0),
        "no dashes while contact was lost"
    );
    assert!(
        seal.guides
            .iter()
            .any(|g| g.start <= 605.0 && g.end >= 655.0)
    );
}

#[test]
fn low_signal_keeps_breath_dashes_and_guide_rings() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(100.0, 104.0)]);
    sit.low_signal.push((90.0, 110.0));
    let seal = Seal::build(&sit);
    assert_eq!(seal.marks.len(), 1);
    assert!(
        seal.guides
            .iter()
            .any(|g| g.start <= 100.0 && g.end >= 110.0)
    );
}

#[test]
fn rings_are_five_minutes_up_to_an_hour() {
    for (duration, secs, rings) in [
        (0.0, 300.0, 1),
        (90.0, 300.0, 1),
        (1200.0, 300.0, 4),
        (1260.0, 300.0, 5),
        (3600.0, 300.0, 12),
        (3660.0, 600.0, 7),
        (7200.0, 600.0, 12),
        (7300.0, 1200.0, 7),
        (14_400.0, 1200.0, 12),
    ] {
        assert_eq!(ring_secs(duration), secs, "{duration} s");
        assert_eq!(Seal::build(&input(duration)).rings(), rings, "{duration} s");
    }
}

#[test]
fn a_bell_that_rings_a_tick_late_adds_no_ring() {
    for (duration, secs, rings) in [
        (300.04, 300.0, 1),
        (1200.04, 300.0, 4),
        (3600.04, 300.0, 12),
        (7200.04, 600.0, 12),
    ] {
        assert_eq!(ring_secs(duration), secs, "{duration} s");
        assert_eq!(Seal::build(&input(duration)).rings(), rings, "{duration} s");
    }
}

fn planned(minutes: f64, now: f64) -> Seal {
    let mut sit = input(now);
    sit.planned = Some(minutes * 60.0);
    breathe(&mut sit, &[(now - 20.0, now - 16.0)]);
    Seal::build(&sit)
}

#[test]
fn a_timed_sit_keeps_its_rings_still_as_it_grows() {
    let early = planned(40.0, 21.0 * 60.0);
    let late = planned(40.0, 36.0 * 60.0);
    assert_eq!(early.rings(), 8);
    assert_eq!(late.rings(), 8);
    for ring in 0..8 {
        assert!(close(early.radius(ring), late.radius(ring)), "ring {ring}");
    }
    assert!(early.guides.iter().all(|guide| guide.end <= 21.0 * 60.0));
}

#[test]
fn a_timed_sit_over_an_hour_has_ten_minute_rings_from_the_start() {
    let seal = planned(90.0, 10.0 * 60.0);
    assert_eq!(seal.ring_secs, 600.0);
    assert_eq!(seal.rings(), 9);
}

#[test]
fn rings_shrink_inward_and_stay_clear_of_the_caption() {
    let seal = Seal::build(&input(3600.0));
    assert!(seal.radius(0) < BOUNDARY_RADIUS);
    for ring in 1..seal.rings() {
        assert!(seal.radius(ring) < seal.radius(ring - 1));
    }
    assert!(seal.radius(seal.rings() - 1) >= 0.215 - 1e-9);
}

#[test]
fn rings_start_where_the_hour_hand_was() {
    assert!((degrees(start_angle("2026-12-17T06:40:00+09:00")) - 200.0).abs() < 1e-9);
    assert!((degrees(start_angle("2026-12-17T21:10:00-08:00")) - 275.0).abs() < 1e-9);
    assert!(degrees(start_angle("2026-12-17T12:00:00Z")).abs() < 1e-9);
    assert!((degrees(start_angle("2026-12-17T06:40:59.750+09:00")) - 200.0).abs() < 1e-9);
    assert!(close(start_angle("not a time"), -FRAC_PI_2));
    assert!(close(start_angle("2026-12-17T25:00:00Z"), -FRAC_PI_2));
}

#[test]
fn the_boundary_opens_where_the_sit_began() {
    let seal = Seal::build(&input(600.0));
    let Shape::Arc {
        radius, start, end, ..
    } = seal.drawing().shapes[0]
    else {
        panic!("the boundary comes first");
    };
    assert!(close(radius, BOUNDARY_RADIUS));
    assert!(close(start, seal.start_angle + 0.07));
    assert!(close(end, seal.start_angle + TAU - 0.07));
}

#[test]
fn rings_are_heavier_where_the_heart_was_faster() {
    let mut sit = input(900.0);
    heart(&mut sit, 0.0, 300.0, 70.0);
    heart(&mut sit, 300.0, 600.0, 60.0);
    heart(&mut sit, 600.0, 900.0, 62.0);
    let seal = Seal::build(&sit);
    assert!(close(seal.weights[0], 1.0));
    assert!(close(seal.weights[1], 0.0));
    assert!(close(seal.weights[2], 0.2));
}

#[test]
fn a_steady_heart_keeps_the_rings_even() {
    let mut sit = input(900.0);
    heart(&mut sit, 0.0, 300.0, 60.0);
    heart(&mut sit, 300.0, 600.0, 61.0);
    heart(&mut sit, 600.0, 900.0, 60.0);
    let seal = Seal::build(&sit);
    assert!(close(seal.weights[1], 1.0 / 8.0));
    assert!(close(seal.weights[0], 0.0) && close(seal.weights[2], 0.0));
}

#[test]
fn low_signal_heart_rate_is_left_out_of_the_ring_weight() {
    let mut sit = input(600.0);
    heart(&mut sit, 0.0, 280.0, 60.0);
    heart(&mut sit, 280.0, 300.0, 120.0);
    heart(&mut sit, 300.0, 600.0, 68.0);
    sit.low_signal.push((280.0, 300.0));
    let seal = Seal::build(&sit);
    assert!(close(seal.weights[0], 0.0));
    assert!(close(seal.weights[1], 1.0));
}

#[test]
fn breaths_in_step_are_drawn_bold() {
    let mut sit = input(600.0);
    heart(&mut sit, 0.0, 600.0, 60.0);
    breathe(&mut sit, &[(10.0, 13.0), (50.0, 53.0)]);
    sit.in_step.push((40.0, 80.0));
    let seal = Seal::build(&sit);
    assert_eq!(seal.marks[0].stroke, Stroke::Breath);
    assert_eq!(seal.marks[1].stroke, Stroke::InStep);
    assert!(seal.mark_width(&seal.marks[1]) > seal.mark_width(&seal.marks[0]));
    let shapes = seal.drawing().shapes;
    let dash_alphas: Vec<f64> = shapes[shapes.len() - 2..]
        .iter()
        .map(|s| match *s {
            Shape::Arc { alpha, .. } => alpha,
            _ => panic!("dashes are arcs"),
        })
        .collect();
    assert_eq!(dash_alphas, vec![0.72, 1.0]);
}

#[test]
fn the_settling_line_crosses_out_from_its_ring() {
    let mut sit = input(1200.0);
    sit.settling = Some(352.0);
    let seal = Seal::build(&sit);
    let lines: Vec<Shape> = seal
        .drawing()
        .shapes
        .into_iter()
        .filter(|s| matches!(s, Shape::Line { .. }))
        .collect();
    assert_eq!(lines.len(), 1);
    let Shape::Line { from, to, .. } = lines[0] else {
        unreachable!()
    };
    let radius = |(x, y): (f64, f64)| ((x - 0.5).powi(2) + (y - 0.5).powi(2)).sqrt();
    assert!(close(radius(from), seal.radius(1) - 0.025));
    assert!(close(radius(to), 0.485));
    let half = seal.drawing_partial(0.5);
    let Some(Shape::Line { to: half_to, .. }) = half
        .shapes
        .iter()
        .copied()
        .find(|s| matches!(s, Shape::Line { .. }))
    else {
        panic!("half-drawn settling line")
    };
    assert!(radius(half_to) < radius(to) && radius(half_to) > radius(from));
    assert!(
        !seal
            .drawing_partial(0.0)
            .shapes
            .iter()
            .any(|s| matches!(s, Shape::Line { .. }))
    );
}

#[test]
fn each_movement_is_a_dot_beside_its_ring() {
    let mut sit = input(1200.0);
    sit.movements.push((420.0, 421.5));
    sit.movements.push((900.0, 901.0));
    let seal = Seal::build(&sit);
    assert_eq!(seal.movements, vec![420.0, 900.0]);
    let dots = seal
        .drawing()
        .shapes
        .iter()
        .filter(|s| matches!(s, Shape::Dot { .. }))
        .count();
    assert_eq!(dots, 2);
}

#[test]
fn a_sit_without_breath_data_gets_solid_heart_arcs() {
    let mut sit = input(600.0);
    heart(&mut sit, 0.0, 600.0, 60.0);
    sit.low_signal.push((100.0, 150.0));
    let seal = Seal::build(&sit);
    assert!(seal.marks.iter().all(|m| m.stroke == Stroke::Heart));
    let spans: Vec<(usize, f64, f64)> = seal
        .marks
        .iter()
        .map(|m| (m.ring, m.start, m.end))
        .collect();
    assert_eq!(
        spans,
        vec![(0, 0.0, 100.0), (0, 150.0, 300.0), (1, 300.0, 600.0)]
    );
    assert!(
        seal.guides
            .iter()
            .all(|g| g.end <= 100.0 || g.start >= 150.0)
    );
}

#[test]
fn a_sit_without_heart_data_shows_only_its_rings() {
    let seal = Seal::build(&input(600.0));
    assert!(seal.marks.is_empty());
    assert!(seal.settling.is_none());
    assert_eq!(seal.weights, vec![0.08, 0.08]);
    assert_eq!(seal.guides.len(), 2);
}

#[test]
fn the_caption_travels_with_the_seal() {
    let mut sit = input(1170.0);
    sit.note = Some("rain on the roof".into());
    let seal = Seal::build(&sit);
    assert_eq!(seal.caption.minutes, 20);
    assert_eq!(seal.caption.practice, "zazen");
    assert_eq!(seal.caption.started_at, "2026-12-17T06:40:00+09:00");
    assert_eq!(seal.caption.note.as_deref(), Some("rain on the roof"));
}

#[test]
fn a_simulated_sit_has_a_dash_for_every_detected_breath() {
    let session = simulated_session(
        7,
        1200.0,
        "2026-12-17T06:40:00+09:00",
        "2026-12-17T07:00:00+09:00",
        "zazen",
    );
    let analysis = analyze(&session);
    let input = SealInput::from_analysis(&session, &analysis);
    let seal = Seal::build(&input);
    let mut inhale = None;
    let mut expected = Vec::new();
    for &(at, kind) in &input.breaths {
        match kind {
            BreathKind::Inhale => inhale = Some(at),
            BreathKind::Exhale => {
                if let Some(start) = inhale.take() {
                    expected.push(start);
                }
            }
        }
    }
    assert!(expected.len() > 100);
    for start in expected {
        assert!(
            seal.marks.iter().any(|m| m.start == start),
            "no dash at {start}"
        );
    }
    assert_eq!(seal.rings(), 4);
    assert!(
        seal.weights[0] > seal.weights[3],
        "the first five minutes run faster"
    );
    assert!(seal.settling.is_some());
    assert_eq!(seal.movements.len(), 1);
}

#[test]
fn the_same_sit_always_gives_the_same_seal() {
    let session = simulated_session(
        3,
        600.0,
        "2026-12-17T06:40:00+09:00",
        "2026-12-17T06:50:00+09:00",
        "metta",
    );
    let analysis = analyze(&session);
    let a = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let b = Seal::build(&SealInput::from_analysis(&session, &analysis));
    assert_eq!(a, b);
    let mut other = session.clone();
    other.id = "another".into();
    let c = Seal::build(&SealInput::from_analysis(&other, &analysis));
    assert_ne!(a.wobble.seed, c.wobble.seed);
}

#[test]
fn practices_take_pilgrim_inks_on_pilgrim_paper() {
    assert_eq!(practice_ink("zazen", Theme::Dark), Rgb::hex(0xC8A87A));
    assert_eq!(practice_ink("breath", Theme::Light), Rgb::hex(0x3E7F78));
    assert_eq!(
        practice_ink("my own thing", Theme::Dark),
        Rgb::hex(0xC8B888)
    );
    assert_eq!(paper(Theme::Dark), Rgb::hex(0x12161D));
    assert_eq!(paper(Theme::Light), Rgb::hex(0xF3F1EB));
}

fn simulated_seal() -> Seal {
    let start = "2026-12-17T06:40:00+09:00";
    let mut session = simulated_session(7, 1200.0, start, start, "zazen");
    session.note = Some("rain on the roof".to_string());
    Seal::build(&SealInput::from_analysis(&session, &analyze(&session)))
}

#[test]
fn the_legend_runs_from_just_after_the_gap_outside_the_settling_line() {
    let seal = simulated_seal();
    let legend = seal.legend();
    assert!(close(legend.start, seal.start_angle + 0.07));
    assert!(close(legend.sweep, TAU - 0.14));
    assert!(close(legend.radius, 0.494));
    let reach = seal
        .drawing()
        .shapes
        .iter()
        .filter_map(|s| match *s {
            Shape::Line { from, to, .. } => Some(
                (from.0 - 0.5)
                    .hypot(from.1 - 0.5)
                    .max((to.0 - 0.5).hypot(to.1 - 0.5)),
            ),
            _ => None,
        })
        .fold(0.0, f64::max);
    assert!(reach > 0.0, "the simulated sit has a settling line");
    assert!(legend.radius > reach);
}

#[test]
fn seals_round_trip_through_json() {
    let mut seal = simulated_seal();
    seal.wobble.seed = u64::MAX - 7;
    let json = serde_json::to_string(&seal).unwrap();
    assert!(
        json.contains(r#""seed":"18446744073709551608""#),
        "{}",
        &json[..200]
    );
    assert!(json.contains(r#""ringSecs":"#) && json.contains(r#""startAngle":"#));
    assert!(json.contains(r#""stroke":"inStep""#) || json.contains(r#""stroke":"breath""#));
    let back: Seal = serde_json::from_str(&json).unwrap();
    assert_eq!(back, seal);
}

#[test]
fn the_legend_is_json_too() {
    let json = serde_json::to_value(simulated_seal().legend()).unwrap();
    assert!(json["radius"].is_f64() && json["start"].is_f64() && json["sweep"].is_f64());
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test seal`
Expected: FAIL to compile: `the trait bound Seal: serde::Serialize is not satisfied`, `Seal: serde::Deserialize<'de>`, `no method named legend found for struct Seal`.

- [ ] **Step 3: Implement**

`float_roundtrip` makes serde_json parse floats exactly; without it a saved seal reads back off by one bit in the last place (255.52 becomes 255.51999999999998).

**File:** `crates/pulse-core/Cargo.toml`
```toml
[package]
name = "pilgrim-pulse-core"
version = "0.1.0"
edition = "2024"
rust-version = "1.99"
license = "MIT"
description = "Pure, I/O-free core of pulse: Polar H10 decoding, the session format, and the sit engine."
repository = "https://github.com/walktalkmeditate/pilgrim-pulse"

[lib]
name = "pulse_core"
path = "src/lib.rs"

[dependencies]
serde = { version = "1", features = ["derive"] }
serde_json = { version = "1", features = ["float_roundtrip"] }
```

**File:** `crates/pulse-core/src/draw.rs`
```rust
//! Shape models: what a seal or a scene frame looks like, apart from how it is
//! shown. Coordinates are in a unit square with its center at (0.5, 0.5).
//! Angles are radians measured clockwise from the right, so the top is −π/2.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rgb(pub u8, pub u8, pub u8);

const NOISE_FREQUENCY: f64 = 12.0;

impl Rgb {
    pub const fn hex(value: u32) -> Rgb {
        Rgb((value >> 16) as u8, (value >> 8) as u8, value as u8)
    }

    pub fn css(&self) -> String {
        format!("#{:02x}{:02x}{:02x}", self.0, self.1, self.2)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Wobble {
    #[serde(with = "decimal")]
    pub seed: u64,
    pub amount: f64,
}

impl Wobble {
    /// The rasterizer gives the pixel at `point` the ink found at
    /// `point + displacement(point)`.
    pub fn displacement(&self, point: (f64, f64)) -> (f64, f64) {
        let x = point.0 * NOISE_FREQUENCY;
        let y = point.1 * NOISE_FREQUENCY;
        (
            self.amount * value_noise(self.seed, x, y),
            self.amount * value_noise(self.seed ^ 0x9E37_79B9_7F4A_7C15, x, y),
        )
    }

    /// Where a shape point appears once wobbled: the `u` with
    /// `u + displacement(u) = point`, found in two fixed-point steps.
    pub fn shown_at(&self, point: (f64, f64)) -> (f64, f64) {
        let d = self.displacement(point);
        let d = self.displacement((point.0 - d.0, point.1 - d.1));
        (point.0 - d.0, point.1 - d.1)
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Shape {
    Arc {
        radius: f64,
        start: f64,
        end: f64,
        width: f64,
        alpha: f64,
    },
    Line {
        from: (f64, f64),
        to: (f64, f64),
        width: f64,
        alpha: f64,
    },
    Dot {
        at: (f64, f64),
        radius: f64,
        alpha: f64,
    },
    Band {
        inner: f64,
        outer: f64,
        alpha: f64,
    },
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Drawing {
    pub shapes: Vec<Shape>,
    pub wobble: Option<Wobble>,
}

pub const CENTER: (f64, f64) = (0.5, 0.5);

pub fn point_at(radius: f64, angle: f64) -> (f64, f64) {
    (
        CENTER.0 + radius * angle.cos(),
        CENTER.1 + radius * angle.sin(),
    )
}

impl Drawing {
    pub fn scaled(&self, factor: f64) -> Drawing {
        let point = |(x, y): (f64, f64)| {
            (
                CENTER.0 + (x - CENTER.0) * factor,
                CENTER.1 + (y - CENTER.1) * factor,
            )
        };
        let shapes = self
            .shapes
            .iter()
            .map(|shape| match *shape {
                Shape::Arc {
                    radius,
                    start,
                    end,
                    width,
                    alpha,
                } => Shape::Arc {
                    radius: radius * factor,
                    start,
                    end,
                    width: width * factor,
                    alpha,
                },
                Shape::Line {
                    from,
                    to,
                    width,
                    alpha,
                } => Shape::Line {
                    from: point(from),
                    to: point(to),
                    width: width * factor,
                    alpha,
                },
                Shape::Dot { at, radius, alpha } => Shape::Dot {
                    at: point(at),
                    radius: radius * factor,
                    alpha,
                },
                Shape::Band {
                    inner,
                    outer,
                    alpha,
                } => Shape::Band {
                    inner: inner * factor,
                    outer: outer * factor,
                    alpha,
                },
            })
            .collect();
        Drawing {
            shapes,
            wobble: self.wobble.map(|w| Wobble {
                seed: w.seed,
                amount: w.amount * factor,
            }),
        }
    }

    pub fn faded(&self, factor: f64) -> Drawing {
        Drawing {
            shapes: self
                .shapes
                .iter()
                .map(|shape| shape.faded(factor))
                .collect(),
            wobble: self.wobble,
        }
    }
}

impl Shape {
    pub fn faded(self, factor: f64) -> Shape {
        let fade = |alpha: f64| alpha * factor.clamp(0.0, 1.0);
        match self {
            Shape::Arc {
                radius,
                start,
                end,
                width,
                alpha,
            } => Shape::Arc {
                radius,
                start,
                end,
                width,
                alpha: fade(alpha),
            },
            Shape::Line {
                from,
                to,
                width,
                alpha,
            } => Shape::Line {
                from,
                to,
                width,
                alpha: fade(alpha),
            },
            Shape::Dot { at, radius, alpha } => Shape::Dot {
                at,
                radius,
                alpha: fade(alpha),
            },
            Shape::Band {
                inner,
                outer,
                alpha,
            } => Shape::Band {
                inner,
                outer,
                alpha: fade(alpha),
            },
        }
    }
}

pub(crate) fn smoothstep(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

fn value_noise(seed: u64, x: f64, y: f64) -> f64 {
    let (xi, yi) = (x.floor(), y.floor());
    let (fx, fy) = (smoothstep(x - xi), smoothstep(y - yi));
    let corner = |dx: f64, dy: f64| lattice(seed, (xi + dx) as i64, (yi + dy) as i64);
    let top = corner(0.0, 0.0) + (corner(1.0, 0.0) - corner(0.0, 0.0)) * fx;
    let bottom = corner(0.0, 1.0) + (corner(1.0, 1.0) - corner(0.0, 1.0)) * fx;
    top + (bottom - top) * fy
}

fn lattice(seed: u64, x: i64, y: i64) -> f64 {
    let mut h = seed
        ^ (x as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ (y as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F);
    h ^= h >> 33;
    h = h.wrapping_mul(0xFF51_AFD7_ED55_8CCD);
    h ^= h >> 33;
    h = h.wrapping_mul(0xC4CE_B9FE_1A85_EC53);
    h ^= h >> 33;
    (h >> 11) as f64 / (1u64 << 53) as f64 * 2.0 - 1.0
}

mod decimal {
    use serde::de::Error;
    use serde::{Deserialize, Deserializer, Serializer};

    pub fn serialize<S: Serializer>(value: &u64, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(value)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u64, D::Error> {
        String::deserialize(deserializer)?
            .parse()
            .map_err(D::Error::custom)
    }
}
```

**File:** `crates/pulse-core/src/seal.rs`
```rust
//! The sit's seal: rings of five minutes, one dash per breath, ring weight from
//! heart rate, a line at the settling point, and a dot per movement. Every mark
//! is a measurement. The same input always gives the same seal.

use std::f64::consts::{FRAC_PI_2, TAU};

use serde::{Deserialize, Serialize};

use crate::analysis::{Analysis, BreathKind, GapKind, Output, session_duration};
use crate::draw::{Drawing, Shape, Wobble, point_at};
use crate::session::Session;

pub const BOUNDARY_RADIUS: f64 = 0.445;
pub const GUIDE_ALPHA: f64 = 0.13;
const FIRST_RING: f64 = 0.392;
const INNERMOST_RING: f64 = 0.215;
const MAX_SPACING: f64 = 0.046;
const MAX_RINGS: f64 = 12.0;
const BASE_RING_SECS: f64 = 300.0;
const RING_SPILL_SECS: f64 = 1.0;
const START_GAP: f64 = 0.07;
const MIN_HEART_SPAN: f64 = 8.0;
const NO_HEART_WEIGHT: f64 = 0.08;
const WOBBLE: f64 = 0.004;
const SETTLING_REACH: f64 = 0.485;
const LEGEND_RADIUS: f64 = 0.494;

#[derive(Debug, Clone, PartialEq, Default)]
pub struct SealInput {
    pub id: String,
    pub started_at: String,
    pub practice: String,
    pub duration: f64,
    pub note: Option<String>,
    pub heart_rate: Vec<(f64, f64)>,
    pub breaths: Vec<(f64, BreathKind)>,
    pub in_step: Vec<(f64, f64)>,
    pub low_signal: Vec<(f64, f64)>,
    pub gaps: Vec<(f64, f64)>,
    pub heart_gaps: Vec<(f64, f64)>,
    pub movements: Vec<(f64, f64)>,
    pub settling: Option<f64>,
    pub open_at: Option<f64>,
    pub planned: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Stroke {
    Breath,
    InStep,
    Heart,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Mark {
    pub ring: usize,
    pub start: f64,
    pub end: f64,
    pub stroke: Stroke,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Span {
    pub ring: usize,
    pub start: f64,
    pub end: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Caption {
    pub minutes: u32,
    pub practice: String,
    pub started_at: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Seal {
    pub practice: String,
    pub caption: Caption,
    pub ring_secs: f64,
    pub start_angle: f64,
    pub weights: Vec<f64>,
    pub guides: Vec<Span>,
    pub marks: Vec<Mark>,
    pub settling: Option<f64>,
    pub movements: Vec<f64>,
    pub wobble: Wobble,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Legend {
    pub radius: f64,
    pub start: f64,
    pub sweep: f64,
}

impl SealInput {
    pub fn new(id: &str, started_at: &str, practice: &str) -> SealInput {
        SealInput {
            id: id.to_string(),
            started_at: started_at.to_string(),
            practice: practice.to_string(),
            ..SealInput::default()
        }
    }

    pub fn from_analysis(session: &Session, analysis: &Analysis) -> SealInput {
        let mut input = SealInput::new(&session.id, &session.started_at, &session.practice);
        input.note = session.note.clone();
        for output in &analysis.outputs {
            input.push(output);
        }
        input.duration = session_duration(session);
        input.settling = analysis.measures.settling_secs.value();
        input
    }

    pub fn push(&mut self, output: &Output) {
        match *output {
            Output::HeartRate { at, bpm } => self.heart_rate.push((at, bpm)),
            Output::BreathEvent { at, kind } => self.breaths.push((at, kind)),
            Output::InStep { start, end } => self.in_step.push((start, end)),
            Output::LowSignal { start, end } => self.low_signal.push((start, end)),
            Output::Gap {
                start,
                end,
                kind: GapKind::Motion,
            } => self.gaps.push((start, end)),
            Output::Gap {
                start,
                end,
                kind: GapKind::Heart,
            } => self.heart_gaps.push((start, end)),
            Output::Movement { start, end } => self.movements.push((start, end)),
            Output::Beat { .. }
            | Output::Rmssd { .. }
            | Output::Breath { .. }
            | Output::Swing { .. } => {}
        }
    }
}

impl Seal {
    pub fn build(input: &SealInput) -> Seal {
        let duration = input.duration.max(0.0);
        let laid_out = duration.max(input.planned.unwrap_or(0.0));
        let ring_secs = ring_secs(laid_out);
        let rings = ring_count(laid_out, ring_secs);
        let breath_mode = !input.breaths.is_empty();
        let data = subtract(&[(0.0, duration)], &input.gaps);
        let guide_spans = if breath_mode {
            data.clone()
        } else {
            subtract(&subtract(&data, &input.low_signal), &input.heart_gaps)
        };
        let guides = split_by_ring(&guide_spans, ring_secs, rings);
        let marks = if breath_mode {
            breath_marks(input, duration, ring_secs, rings)
        } else if input.heart_rate.is_empty() {
            Vec::new()
        } else {
            split_by_ring(&guide_spans, ring_secs, rings)
                .into_iter()
                .map(|span| Mark {
                    ring: span.ring,
                    start: span.start,
                    end: span.end,
                    stroke: Stroke::Heart,
                })
                .collect()
        };
        Seal {
            practice: input.practice.clone(),
            caption: Caption {
                minutes: (duration / 60.0).round() as u32,
                practice: input.practice.clone(),
                started_at: input.started_at.clone(),
                note: input.note.clone(),
            },
            ring_secs,
            start_angle: start_angle(&input.started_at),
            weights: weights(input, ring_secs, rings),
            guides,
            marks,
            settling: input.settling.filter(|&t| t >= 0.0 && t <= duration),
            movements: input
                .movements
                .iter()
                .map(|&(start, _)| start)
                .filter(|&t| t >= 0.0 && t <= duration)
                .collect(),
            wobble: Wobble {
                seed: fnv1a(input.id.as_bytes()),
                amount: WOBBLE,
            },
        }
    }

    pub fn legend(&self) -> Legend {
        Legend {
            radius: LEGEND_RADIUS,
            start: self.start_angle + START_GAP,
            sweep: TAU - 2.0 * START_GAP,
        }
    }

    pub fn rings(&self) -> usize {
        self.weights.len()
    }

    pub fn ring_of(&self, t: f64) -> usize {
        ((t / self.ring_secs).floor().max(0.0) as usize).min(self.rings() - 1)
    }

    pub fn angle(&self, ring: usize, t: f64) -> f64 {
        self.start_angle + (t - ring as f64 * self.ring_secs) / self.ring_secs * TAU
    }

    pub fn radius(&self, ring: usize) -> f64 {
        FIRST_RING - ring as f64 * self.spacing()
    }

    fn spacing(&self) -> f64 {
        if self.rings() > 1 {
            MAX_SPACING.min((FIRST_RING - INNERMOST_RING) / (self.rings() - 1) as f64)
        } else {
            MAX_SPACING
        }
    }

    pub fn mark_width(&self, mark: &Mark) -> f64 {
        let widest = (3.8 / 300.0_f64).min(0.62 * self.spacing());
        let width = (0.24 + 0.76 * self.weights[mark.ring]) * widest;
        match mark.stroke {
            Stroke::InStep => width * 1.45,
            Stroke::Breath | Stroke::Heart => width,
        }
    }

    pub fn drawing(&self) -> Drawing {
        self.drawing_partial(1.0)
    }

    pub fn drawing_partial(&self, settling_drawn: f64) -> Drawing {
        let mut shapes = vec![Shape::Arc {
            radius: BOUNDARY_RADIUS,
            start: self.start_angle + START_GAP,
            end: self.start_angle + TAU - START_GAP,
            width: 1.5 / 300.0,
            alpha: 0.8,
        }];
        for guide in &self.guides {
            shapes.push(Shape::Arc {
                radius: self.radius(guide.ring),
                start: self.angle(guide.ring, guide.start),
                end: self.angle(guide.ring, guide.end),
                width: 0.5 / 300.0,
                alpha: GUIDE_ALPHA,
            });
        }
        for mark in &self.marks {
            shapes.push(Shape::Arc {
                radius: self.radius(mark.ring),
                start: self.angle(mark.ring, mark.start),
                end: self.angle(mark.ring, mark.end),
                width: self.mark_width(mark),
                alpha: if mark.stroke == Stroke::InStep {
                    1.0
                } else {
                    0.72
                },
            });
        }
        if let Some(t) = self.settling.filter(|_| settling_drawn > 0.0) {
            let ring = self.ring_of(t);
            let angle = self.angle(ring, t);
            let inner = self.radius(ring) - 0.025;
            let outer = inner + (SETTLING_REACH - inner) * settling_drawn.min(1.0);
            shapes.push(Shape::Line {
                from: point_at(inner, angle),
                to: point_at(outer, angle),
                width: 1.0 / 300.0,
                alpha: 0.8,
            });
        }
        for &t in &self.movements {
            let ring = self.ring_of(t);
            shapes.push(Shape::Dot {
                at: point_at(self.radius(ring) + 0.02, self.angle(ring, t)),
                radius: 0.008,
                alpha: 0.85,
            });
        }
        Drawing {
            shapes,
            wobble: Some(self.wobble),
        }
    }
}

pub fn ring_secs(duration: f64) -> f64 {
    let mut length = BASE_RING_SECS;
    while ring_count(duration, length) as f64 > MAX_RINGS {
        length *= 2.0;
    }
    length
}

fn ring_count(duration: f64, ring_secs: f64) -> usize {
    ((duration - RING_SPILL_SECS) / ring_secs).ceil().max(1.0) as usize
}

pub fn start_angle(started_at: &str) -> f64 {
    let number = |range: std::ops::Range<usize>| {
        started_at
            .get(range)
            .filter(|digits| digits.bytes().all(|b| b.is_ascii_digit()))
            .and_then(|digits| digits.parse::<u32>().ok())
    };
    let clock = (started_at.as_bytes().get(10) == Some(&b'T'))
        .then(|| number(11..13).zip(number(14..16)))
        .flatten()
        .filter(|&(hour, minute)| hour < 24 && minute < 60);
    let hours = clock.map_or(0.0, |(hour, minute)| {
        f64::from(hour % 12) + f64::from(minute) / 60.0
    });
    -FRAC_PI_2 + hours / 12.0 * TAU
}

fn weights(input: &SealInput, ring_secs: f64, rings: usize) -> Vec<f64> {
    let means: Vec<Option<f64>> = (0..rings)
        .map(|ring| {
            let (from, to) = (ring as f64 * ring_secs, (ring + 1) as f64 * ring_secs);
            let values: Vec<f64> = input
                .heart_rate
                .iter()
                .filter(|&&(t, _)| {
                    t >= from
                        && t < to
                        && !within(&input.low_signal, t)
                        && !within(&input.heart_gaps, t)
                })
                .map(|&(_, bpm)| bpm)
                .collect();
            (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
        })
        .collect();
    let known: Vec<f64> = means.iter().flatten().copied().collect();
    let lowest = known.iter().copied().fold(f64::INFINITY, f64::min);
    let highest = known.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let span = (highest - lowest).max(MIN_HEART_SPAN);
    means
        .iter()
        .map(|mean| mean.map_or(NO_HEART_WEIGHT, |bpm| (bpm - lowest) / span))
        .collect()
}

fn breath_marks(input: &SealInput, duration: f64, ring_secs: f64, rings: usize) -> Vec<Mark> {
    let mut events = input.breaths.clone();
    events.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut breaths = Vec::new();
    let mut pending: Option<f64> = None;
    for (at, kind) in events {
        match kind {
            BreathKind::Inhale => pending = Some(at),
            BreathKind::Exhale => {
                if let Some(start) = pending.take() {
                    breaths.push((start, at));
                }
            }
        }
    }
    if let (Some(start), Some(now)) = (pending, input.open_at) {
        breaths.push((start, now));
    }
    let breaths: Vec<(f64, f64)> = breaths
        .into_iter()
        .map(|(start, end)| (start.max(0.0), end.min(duration)))
        .filter(|&(start, end)| {
            end > start && !input.gaps.iter().any(|&(a, b)| a < end && b > start)
        })
        .collect();
    split_by_ring(&breaths, ring_secs, rings)
        .into_iter()
        .map(|span| Mark {
            ring: span.ring,
            start: span.start,
            end: span.end,
            stroke: if within(&input.in_step, (span.start + span.end) / 2.0) {
                Stroke::InStep
            } else {
                Stroke::Breath
            },
        })
        .collect()
}

fn split_by_ring(spans: &[(f64, f64)], ring_secs: f64, rings: usize) -> Vec<Span> {
    let mut out = Vec::new();
    for &(start, end) in spans {
        let first = (start / ring_secs).floor().max(0.0) as usize;
        for ring in first..rings {
            let (from, to) = (ring as f64 * ring_secs, (ring + 1) as f64 * ring_secs);
            if from >= end {
                break;
            }
            let (a, b) = (start.max(from), end.min(to));
            if b > a {
                out.push(Span {
                    ring,
                    start: a,
                    end: b,
                });
            }
        }
    }
    out
}

fn subtract(spans: &[(f64, f64)], holes: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let mut pieces = spans.to_vec();
    for &(hole_start, hole_end) in holes {
        pieces = pieces
            .into_iter()
            .flat_map(|(start, end)| {
                let mut kept = Vec::new();
                if hole_start > start {
                    kept.push((start, hole_start.min(end)));
                }
                if hole_end < end {
                    kept.push((hole_end.max(start), end));
                }
                if hole_end <= start || hole_start >= end {
                    kept = vec![(start, end)];
                }
                kept
            })
            .filter(|&(start, end)| end > start)
            .collect();
    }
    pieces
}

fn within(spans: &[(f64, f64)], t: f64) -> bool {
    spans.iter().any(|&(start, end)| t >= start && t <= end)
}

fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, &byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01B3)
    })
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test -p pilgrim-pulse-core --test seal`
Expected: `30 passed`.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: all pass (exact float parsing touches every session read), clippy exit 0.

```bash
git add crates/pulse-core/Cargo.toml crates/pulse-core/src/draw.rs crates/pulse-core/src/seal.rs crates/pulse-core/tests/seal.rs Cargo.lock
git commit -m "Save seals as JSON and say where the note's legend runs

The seal wall reads seals from the index, so seals serialize, with the
wobble seed as a decimal string because JSON numbers lose precision past
2^53. JSON floats now parse exactly, so a saved seal reads back
identical. Seal::legend gives the cover's legend circle: just outside
the settling line, from just after the hour-hand gap.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4: Keep the words for a sit's measures in the core

**Files:**
- Modify: `crates/pulse-core/src/analysis/summary.rs` (`Row`, `rows`, `clock`)
- Modify: `src/report.rs` (`details` formats the core's rows; `clock` re-exported from the core)
- Test: `crates/pulse-core/tests/analysis_summary.rs`; `tests/report.rs` (unchanged, proves `pulse summary` prints the same)

**Interfaces:**
- Produces: `analysis::summary::Row { label: String, value: String, explanation: String }: Serialize`; `analysis::summary::rows(&Summary) -> Vec<Row>` (heart rate, settling time, breathing, heart and breath, in step, HRV (RMSSD), HRV (SDNN), movement, signal); `analysis::summary::clock(f64) -> String`.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/analysis_summary.rs`
```rust
use pulse_core::analysis::summary::{
    ANALYSIS_VERSION, Measure, Measures, Summary, clock, median, rows, settling_time,
};

fn points(duration: usize, bpm: impl Fn(f64) -> f64) -> Vec<(f64, f64)> {
    (1..=duration).map(|t| (t as f64, bpm(t as f64))).collect()
}

#[test]
fn medians_handle_odd_even_and_empty() {
    assert_eq!(median(&[3.0, 1.0, 2.0]), Some(2.0));
    assert_eq!(median(&[4.0, 1.0, 3.0, 2.0]), Some(2.5));
    assert_eq!(median(&[]), None);
}

#[test]
fn a_heart_that_eases_down_settles_when_its_average_reaches_the_band() {
    let pts = points(1200, |t| if t < 300.0 { 80.0 } else { 60.0 });
    assert_eq!(settling_time(&pts, 1200.0), Measure::Measured(350.0));
}

#[test]
fn a_heart_that_keeps_wandering_never_settles() {
    let pts = points(1200, |t| {
        60.0 + 10.0 * (std::f64::consts::TAU * t / 300.0).sin()
    });
    assert_eq!(settling_time(&pts, 1200.0), Measure::NoSettlingPoint);
}

#[test]
fn a_sit_under_five_minutes_is_too_short() {
    let pts = points(240, |_| 60.0);
    assert_eq!(settling_time(&pts, 240.0), Measure::TooShort);
}

#[test]
fn the_two_minute_hold_must_fit_inside_the_sit() {
    let pts = points(600, |t| if t < 450.0 { 80.0 } else { 60.0 });
    assert_eq!(settling_time(&pts, 600.0), Measure::NoSettlingPoint);
}

#[test]
fn measures_serialize_as_explicit_words() {
    assert_eq!(
        serde_json::to_value(Measure::Measured(48.5)).unwrap(),
        serde_json::json!({"measured": 48.5})
    );
    assert_eq!(
        serde_json::to_value(Measure::TooShort).unwrap(),
        serde_json::json!("tooShort")
    );
    assert_eq!(
        serde_json::to_value(Measure::NoBreathData).unwrap(),
        serde_json::json!("noBreathData")
    );
    assert_eq!(
        serde_json::to_value(Measure::NoSettlingPoint).unwrap(),
        serde_json::json!("noSettlingPoint")
    );
}

fn measures() -> Measures {
    Measures {
        mean_heart_rate: Measure::Measured(64.2),
        plateau_heart_rate: Measure::Measured(60.4),
        rmssd_ms: Measure::Measured(48.3),
        sdnn_ms: Measure::Measured(61.7),
        breath_rate: Measure::Measured(6.84),
        swing_bpm: Measure::Measured(9.2),
        settling_secs: Measure::Measured(330.0),
        movement_count: 2,
        corrected_percent: 1.23,
        low_signal_secs: 0.0,
        in_step_count: 3,
        in_step_secs: 250.0,
    }
}

fn summary(measures: Measures) -> Summary {
    Summary {
        analysis_version: ANALYSIS_VERSION,
        started_at: "2026-12-16T07:30:00-08:00".into(),
        practice: "metta".into(),
        duration_secs: 1200.0,
        measures,
    }
}

fn texts(summary: &Summary) -> Vec<(String, String, String)> {
    rows(summary)
        .into_iter()
        .map(|row| (row.label, row.value, row.explanation))
        .collect()
}

#[test]
fn clocks_read_as_minutes_or_hours() {
    assert_eq!(clock(330.0), "5:30");
    assert_eq!(clock(3725.0), "1:02:05");
}

#[test]
fn each_row_pairs_a_value_with_its_plain_explanation() {
    let got = texts(&summary(measures()));
    let labels: Vec<&str> = got.iter().map(|(label, _, _)| label.as_str()).collect();
    assert_eq!(
        labels,
        [
            "heart rate",
            "settling time",
            "breathing",
            "heart and breath",
            "in step",
            "HRV (RMSSD)",
            "HRV (SDNN)",
            "movement",
            "signal",
        ]
    );
    assert_eq!(
        got[0],
        (
            "heart rate".into(),
            "64 bpm on average, settling to 60".into(),
            String::new()
        )
    );
    assert_eq!(got[1].1, "5:30");
    assert_eq!(
        got[1].2,
        "when your heart rate came within 3 bpm of where it settled"
    );
    assert_eq!(got[4].1, "3 stretches, 4:10 in total");
    assert_eq!(got[7].1, "2 moments");
    assert_eq!(got[8].1, "1.2% of beats corrected; no low-signal stretches");
}

#[test]
fn a_missing_measure_is_never_a_number() {
    let mut m = measures();
    m.breath_rate = Measure::NoBreathData;
    m.swing_bpm = Measure::NoBreathData;
    m.rmssd_ms = Measure::TooShort;
    m.settling_secs = Measure::NoSettlingPoint;
    let got = texts(&summary(m));
    assert_eq!(
        (got[1].1.as_str(), got[1].2.as_str()),
        (
            "no settling point",
            "your heart rate never held within 3 bpm of where it ended up"
        )
    );
    assert_eq!(
        (got[2].1.as_str(), got[2].2.as_str()),
        ("no breath data", "this sit has no chest movement recording")
    );
    assert_eq!(got[5].1, "too short to say");
    assert_eq!(got[7].1, "no movement data");
}

#[test]
fn rows_serialize_for_the_page() {
    let json = serde_json::to_value(rows(&summary(measures()))).unwrap();
    assert_eq!(json[1]["label"], "settling time");
    assert_eq!(json[1]["value"], "5:30");
    assert!(json[1]["explanation"].is_string());
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test analysis_summary`
Expected: FAIL to compile: `unresolved imports pulse_core::analysis::summary::clock, pulse_core::analysis::summary::rows`.

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/analysis/summary.rs`
```rust
//! Whole-sit results: settling time, the per-sit measures, and the Summary
//! that `index.json` and the dashboard read.

use serde::{Deserialize, Serialize};

use crate::session::Session;

pub const ANALYSIS_VERSION: u32 = 1;
pub const SETTLING_MIN_SIT_SECS: f64 = 300.0;
pub const SETTLING_AVERAGE_SECS: f64 = 60.0;
pub const SETTLING_HOLD_SECS: f64 = 120.0;
pub const SETTLING_BAND_BPM: f64 = 3.0;
const MIN_AVERAGE_POINTS: usize = 30;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Measure {
    Measured(f64),
    TooShort,
    NoBreathData,
    NoSettlingPoint,
}

impl Measure {
    pub fn value(self) -> Option<f64> {
        match self {
            Measure::Measured(v) => Some(v),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Measures {
    pub mean_heart_rate: Measure,
    pub plateau_heart_rate: Measure,
    pub rmssd_ms: Measure,
    pub sdnn_ms: Measure,
    pub breath_rate: Measure,
    pub swing_bpm: Measure,
    pub settling_secs: Measure,
    pub movement_count: usize,
    pub corrected_percent: f64,
    pub low_signal_secs: f64,
    pub in_step_count: usize,
    pub in_step_secs: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub analysis_version: u32,
    pub started_at: String,
    pub practice: String,
    pub duration_secs: f64,
    #[serde(flatten)]
    pub measures: Measures,
}

impl Summary {
    pub fn new(session: &Session, measures: Measures, duration_secs: f64) -> Summary {
        Summary {
            analysis_version: ANALYSIS_VERSION,
            started_at: session.started_at.clone(),
            practice: session.practice.clone(),
            duration_secs,
            measures,
        }
    }
}

const NO_BREATH: (&str, &str) = ("no breath data", "this sit has no chest movement recording");
const SHORT_BREATH: (&str, &str) = ("too short to say", "needs at least 3 full breaths");

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Row {
    pub label: String,
    pub value: String,
    pub explanation: String,
}

/// The sit's measures in words, each with a plain explanation and no
/// judgment. `pulse summary` and the sit page both print these.
pub fn rows(summary: &Summary) -> Vec<Row> {
    let m = &summary.measures;
    let no_breath = m.breath_rate == Measure::NoBreathData;
    vec![
        row(
            "heart rate",
            heart_rate(m.mean_heart_rate, m.plateau_heart_rate),
        ),
        row(
            "settling time",
            match m.settling_secs {
                Measure::Measured(t) => (
                    clock(t),
                    "when your heart rate came within 3 bpm of where it settled",
                ),
                Measure::NoSettlingPoint => words((
                    "no settling point",
                    "your heart rate never held within 3 bpm of where it ended up",
                )),
                _ => words(("too short to say", "needs a sit of at least 5 minutes")),
            },
        ),
        row(
            "breathing",
            from_breath(
                m.breath_rate.value().map(|rate| {
                    (
                        format!("{rate:.1} breaths a minute"),
                        "the middle value across the sit",
                    )
                }),
                m.breath_rate,
            ),
        ),
        row(
            "heart and breath",
            from_breath(
                m.swing_bpm.value().map(|swing| {
                    (
                        format!("{swing:.0} bpm"),
                        "how far your heart rate rose and fell within each breath",
                    )
                }),
                m.swing_bpm,
            ),
        ),
        row(
            "in step",
            if no_breath {
                words(NO_BREATH)
            } else if m.in_step_count == 0 {
                words(("none", ""))
            } else {
                (
                    format!(
                        "{} {}, {} in total",
                        m.in_step_count,
                        if m.in_step_count == 1 {
                            "stretch"
                        } else {
                            "stretches"
                        },
                        clock(m.in_step_secs)
                    ),
                    "breaths where heart and breath moved together",
                )
            },
        ),
        row(
            "HRV (RMSSD)",
            milliseconds(
                m.rmssd_ms,
                "how much the gap between beats changes from one beat to the next",
            ),
        ),
        row(
            "HRV (SDNN)",
            milliseconds(m.sdnn_ms, "the overall spread of the gaps between beats"),
        ),
        row(
            "movement",
            if no_breath {
                words(("no movement data", ""))
            } else {
                match m.movement_count {
                    0 => words(("none", "")),
                    1 => words(("1 moment", "")),
                    n => (format!("{n} moments"), ""),
                }
            },
        ),
        row(
            "signal",
            (
                format!(
                    "{:.1}% of beats corrected; {}",
                    m.corrected_percent,
                    if m.low_signal_secs > 0.0 {
                        format!("{} of low signal", clock(m.low_signal_secs))
                    } else {
                        "no low-signal stretches".to_string()
                    }
                ),
                "",
            ),
        ),
    ]
}

pub fn clock(secs: f64) -> String {
    let total = secs.max(0.0).round() as u64;
    let (hours, minutes, seconds) = (total / 3600, (total % 3600) / 60, total % 60);
    if hours > 0 {
        format!("{hours}:{minutes:02}:{seconds:02}")
    } else {
        format!("{minutes}:{seconds:02}")
    }
}

fn from_breath(
    measured: Option<(String, &'static str)>,
    measure: Measure,
) -> (String, &'static str) {
    match (measured, measure) {
        (Some(text), _) => text,
        (None, Measure::NoBreathData) => words(NO_BREATH),
        _ => words(SHORT_BREATH),
    }
}

fn row(label: &str, (value, explanation): (String, &str)) -> Row {
    Row {
        label: label.to_string(),
        value,
        explanation: explanation.to_string(),
    }
}

fn words((value, explanation): (&str, &'static str)) -> (String, &'static str) {
    (value.to_string(), explanation)
}

fn heart_rate(mean: Measure, plateau: Measure) -> (String, &'static str) {
    match (mean, plateau) {
        (Measure::Measured(mean), Measure::Measured(plateau)) => (
            format!("{mean:.0} bpm on average, settling to {plateau:.0}"),
            "",
        ),
        (Measure::Measured(mean), _) => (format!("{mean:.0} bpm on average"), ""),
        _ => words(("too short to say", "needs a minute of heartbeats")),
    }
}

fn milliseconds(measure: Measure, explanation: &'static str) -> (String, &'static str) {
    match measure {
        Measure::Measured(ms) => (format!("{ms:.0} ms"), explanation),
        _ => words(("too short to say", "needs a minute of clean heartbeats")),
    }
}

pub fn median(values: &[f64]) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    let mid = sorted.len() / 2;
    Some(if sorted.len().is_multiple_of(2) {
        (sorted[mid - 1] + sorted[mid]) / 2.0
    } else {
        sorted[mid]
    })
}

pub fn settling_time(points: &[(f64, f64)], duration: f64) -> Measure {
    if duration < SETTLING_MIN_SIT_SECS {
        return Measure::TooShort;
    }
    let second_half: Vec<f64> = points
        .iter()
        .filter(|(at, _)| *at >= duration / 2.0)
        .map(|&(_, bpm)| bpm)
        .collect();
    let (Some(plateau), Some(&(first, _))) = (median(&second_half), points.first()) else {
        return Measure::TooShort;
    };
    let mut averages: Vec<(f64, f64)> = Vec::new();
    let (mut lo, mut sum) = (0, 0.0);
    for (hi, &(at, bpm)) in points.iter().enumerate() {
        sum += bpm;
        while points[lo].0 <= at - SETTLING_AVERAGE_SECS {
            sum -= points[lo].1;
            lo += 1;
        }
        let count = hi - lo + 1;
        if at - first >= SETTLING_AVERAGE_SECS && count >= MIN_AVERAGE_POINTS {
            averages.push((at, sum / count as f64));
        }
    }
    let n = averages.len();
    let mut next_outside = vec![n; n + 1];
    for i in (0..n).rev() {
        let within = (averages[i].1 - plateau).abs() <= SETTLING_BAND_BPM;
        next_outside[i] = if within { next_outside[i + 1] } else { i };
    }
    let mut end = 0;
    for (i, &(at, _)) in averages.iter().enumerate() {
        if at + SETTLING_HOLD_SECS > duration {
            break;
        }
        while end < n && averages[end].0 <= at + SETTLING_HOLD_SECS {
            end += 1;
        }
        if next_outside[i] >= end {
            return Measure::Measured(at);
        }
    }
    Measure::NoSettlingPoint
}
```

**File:** `src/report.rs`
```rust
//! Plain-text views of a sit's summary for `pulse summary`. Numbers come
//! with a plain explanation and no judgment.

use chrono::DateTime;
pub use pulse_core::analysis::summary::clock;
use pulse_core::analysis::summary::{Measure, Summary, rows};
use pulse_core::seal::Caption;
use pulse_core::session::Session;

const LABEL_WIDTH: usize = 18;
const PRACTICE_WIDTH: usize = 12;

pub fn list_line(summary: &Summary) -> String {
    let m = &summary.measures;
    let when = summary
        .started_at
        .get(..16)
        .map_or_else(|| summary.started_at.clone(), |s| s.replacen('T', " ", 1));
    let mut parts = vec![format!(
        "{when}  {:<PRACTICE_WIDTH$}  {}",
        summary.practice,
        minutes(summary.duration_secs)
    )];
    parts.push(match m.settling_secs {
        Measure::Measured(t) => format!("settled {}", clock(t)),
        Measure::NoSettlingPoint => "no settling point".to_string(),
        _ => "settling too short to say".to_string(),
    });
    parts.push(match m.breath_rate {
        Measure::Measured(rate) => format!("{rate:.1} breaths/min"),
        Measure::NoBreathData => "no breath data".to_string(),
        _ => "breathing too short to say".to_string(),
    });
    match m.swing_bpm {
        Measure::Measured(swing) => parts.push(format!("swing {swing:.0} bpm")),
        Measure::NoBreathData => {}
        _ => parts.push("swing too short to say".to_string()),
    }
    parts.join("  ")
}

pub fn details(session: &Session, summary: &Summary) -> Vec<String> {
    let mut lines = vec![format!(
        "{} · {} · {}",
        summary.practice,
        long_date(&summary.started_at),
        minutes(summary.duration_secs)
    )];
    if let Some(note) = &session.note {
        lines.push(format!("\"{note}\""));
    }
    lines.push(String::new());
    for row in rows(summary) {
        let text = if row.explanation.is_empty() {
            row.value
        } else {
            format!("{}   {}", row.value, row.explanation)
        };
        lines.push(format!("{:<LABEL_WIDTH$}{text}", row.label));
    }
    lines
}

pub fn seal_caption(caption: &Caption) -> String {
    format!(
        "{} · {} · {}",
        caption.practice,
        long_date(&caption.started_at),
        sit_length(caption.minutes)
    )
}

pub fn sit_length(minutes: u32) -> String {
    if minutes == 0 {
        "<1 min".to_string()
    } else {
        format!("{minutes} min")
    }
}

fn minutes(secs: f64) -> String {
    if secs < 60.0 {
        "<1 min".to_string()
    } else {
        format!("{} min", (secs / 60.0).round())
    }
}

fn long_date(started_at: &str) -> String {
    DateTime::parse_from_rfc3339(started_at).map_or_else(
        |_| started_at.to_string(),
        |t| t.format("%A %-d %B %Y, %-I:%M %P").to_string(),
    )
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test -p pilgrim-pulse-core --test analysis_summary && cargo test --test report`
Expected: `10 passed`, then `5 passed` (`pulse summary`'s lines are unchanged).

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: all pass, clippy exit 0.

```bash
git add crates/pulse-core/src/analysis/summary.rs crates/pulse-core/tests/analysis_summary.rs src/report.rs
git commit -m "Keep the words for a sit's measures in the core

The sit page and pulse summary must explain each measure the same way.
The rows of label, value, and plain explanation now come from the core;
pulse summary only lines them up, and its output is unchanged.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5: Keep each sit's seal in the index

**Files:**
- Modify: `crates/pulse-core/src/analysis/summary.rs` (`ANALYSIS_VERSION` 2)
- Modify: `src/index.rs` (`Entry.seal`, built with the summary from one analysis)
- Test: `tests/index.rs`; `crates/pulse-core/tests/analysis_truth.rs` (expects version 2)

**Interfaces:**
- Consumes: `Seal: Serialize + Deserialize` (Task 3).
- Produces: `index::Entry { file, size, modified_secs, summary, seal: Seal }`.

- [ ] **Step 1: Write the failing tests**

**File:** `tests/index.rs`
```rust
use std::fs;
use std::path::{Path, PathBuf};

use pulse::index::{INDEX_FILE, Index, find_sit, refresh};
use pulse::store;
use pulse_core::analysis::analyze;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::Session;
use pulse_core::sim::simulated_session;
use tempfile::tempdir;

fn save_sit(dir: &Path, seed: u64, started_at: &str) -> PathBuf {
    store::save(
        dir,
        &simulated_session(seed, 120.0, started_at, started_at, "breath"),
    )
    .unwrap()
}

fn read_index(dir: &Path) -> Index {
    serde_json::from_slice(&fs::read(dir.join(INDEX_FILE)).unwrap()).unwrap()
}

fn write_index(dir: &Path, index: &Index) {
    fs::write(dir.join(INDEX_FILE), serde_json::to_vec(index).unwrap()).unwrap();
}

#[test]
fn a_missing_folder_lists_nothing_and_writes_nothing() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let listing = refresh(&sits).unwrap();
    assert!(listing.entries.is_empty());
    assert!(!sits.exists());
}

#[test]
fn new_sits_are_analyzed_and_listed_newest_first() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let files: Vec<&str> = listing.entries.iter().map(|e| e.file.as_str()).collect();
    assert_eq!(
        files,
        vec![
            "2026-12-16_0730_breath.pulse.json",
            "2026-12-15_0730_breath.pulse.json"
        ]
    );
    assert_eq!(read_index(dir.path()).sits.len(), 2);
}

#[test]
fn unchanged_sits_come_from_the_index() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut index = read_index(dir.path());
    index.sits[0].summary.practice = "from the cache".into();
    write_index(dir.path(), &index);
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].summary.practice, "from the cache");
}

#[test]
fn a_changed_file_is_analyzed_again() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut index = read_index(dir.path());
    index.sits[0].summary.practice = "stale".into();
    write_index(dir.path(), &index);
    let longer = simulated_session(1, 180.0, "2026-12-16T07:30:00-08:00", "x", "breath");
    fs::write(&path, longer.to_json().unwrap()).unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].summary.practice, "breath");
    assert_eq!(listing.entries[0].summary.duration_secs, 180.0);
}

#[test]
fn an_index_from_another_analysis_version_is_rebuilt() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut index = read_index(dir.path());
    index.analysis_version = 0;
    index.sits[0].summary.practice = "old analysis".into();
    write_index(dir.path(), &index);
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].summary.practice, "breath");
}

#[test]
fn deleted_sits_leave_the_index() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    fs::remove_file(path).unwrap();
    assert!(refresh(dir.path()).unwrap().entries.is_empty());
    assert!(read_index(dir.path()).sits.is_empty());
}

#[test]
fn an_unreadable_sit_is_reported_and_the_rest_still_list() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    fs::write(
        dir.path().join("2026-12-17_0730_broken.pulse.json"),
        "not json",
    )
    .unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries.len(), 1);
    assert_eq!(listing.problems.len(), 1);
    assert!(listing.problems[0].starts_with("2026-12-17_0730_broken.pulse.json: "));
}

#[test]
fn sits_can_be_found_by_last_name_or_path() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    let newest = save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(find_sit("last", dir.path(), &listing).unwrap(), newest);
    assert_eq!(
        find_sit("2026-12-16_0730_breath", dir.path(), &listing).unwrap(),
        newest
    );
    assert_eq!(
        find_sit(newest.to_str().unwrap(), dir.path(), &listing).unwrap(),
        newest
    );
    assert!(find_sit("nope", dir.path(), &listing).is_err());
}

#[test]
fn last_with_no_sits_says_so() {
    let dir = tempdir().unwrap();
    let listing = refresh(dir.path()).unwrap();
    let err = find_sit("last", dir.path(), &listing).unwrap_err();
    assert!(err.to_string().contains("no sits yet"));
}

#[test]
fn every_entry_carries_the_seal_its_session_draws() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 3, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let session = Session::from_json(&fs::read(path).unwrap()).unwrap();
    let drawn = Seal::build(&SealInput::from_analysis(&session, &analyze(&session)));
    assert_eq!(listing.entries[0].seal, drawn);
    assert_eq!(read_index(dir.path()).sits[0].seal, drawn);
}

#[test]
fn an_index_from_before_seals_is_rebuilt_with_them() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut old: serde_json::Value =
        serde_json::from_slice(&fs::read(dir.path().join(INDEX_FILE)).unwrap()).unwrap();
    old["analysisVersion"] = 1.into();
    for sit in old["sits"].as_array_mut().unwrap() {
        sit.as_object_mut().unwrap().remove("seal");
    }
    fs::write(dir.path().join(INDEX_FILE), old.to_string()).unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert!(!listing.entries[0].seal.marks.is_empty());
    assert_eq!(read_index(dir.path()).analysis_version, 2);
}
```

**File:** `crates/pulse-core/tests/analysis_truth.rs`
```rust
//! The analysis checked against the simulator's ground truth.

use std::f64::consts::TAU;
use std::sync::OnceLock;

use pulse_core::analysis::summary::{Measure, Measures, Summary, median, settling_time};
use pulse_core::analysis::{Analysis, BreathKind, GapKind, Output, analyze};
use pulse_core::session::{AccFrame, Session};
use pulse_core::sim::body::{
    MOVEMENT_AT, MOVEMENT_SECS, breath_phase, breath_rate, heart_rate, rsa_amplitude,
};
use pulse_core::sim::simulated_session;

const DURATION: f64 = 1200.0;

fn twenty_minutes() -> &'static (Session, Analysis) {
    static SIT: OnceLock<(Session, Analysis)> = OnceLock::new();
    SIT.get_or_init(|| {
        let session = simulated_session(
            42,
            DURATION,
            "2026-12-16T07:30:00-08:00",
            "2026-12-16T07:50:00-08:00",
            "breath",
        );
        let analysis = analyze(&session);
        (session, analysis)
    })
}

fn measures() -> &'static Measures {
    &twenty_minutes().1.measures
}

fn outputs() -> &'static [Output] {
    &twenty_minutes().1.outputs
}

fn true_inhales(until: f64) -> Vec<f64> {
    let target = 1.5 * std::f64::consts::PI;
    let mut found = Vec::new();
    let mut previous = (breath_phase(0.0) - target).rem_euclid(TAU);
    let mut at = 0.0;
    while at < until {
        at += 0.001;
        let current = (breath_phase(at) - target).rem_euclid(TAU);
        if current < previous {
            found.push(at);
        }
        previous = current;
    }
    found
}

fn detected_inhales() -> Vec<f64> {
    outputs()
        .iter()
        .filter_map(|o| match o {
            Output::BreathEvent {
                at,
                kind: BreathKind::Inhale,
            } => Some(*at),
            _ => None,
        })
        .collect()
}

fn nearest(values: &[f64], at: f64) -> f64 {
    values
        .iter()
        .map(|v| (v - at).abs())
        .fold(f64::INFINITY, f64::min)
}

#[test]
fn settling_time_matches_the_simulated_body() {
    let truth: Vec<(f64, f64)> = (1..=DURATION as usize)
        .map(|t| (t as f64, heart_rate(t as f64)))
        .collect();
    let expected = settling_time(&truth, DURATION).value().unwrap();
    let measured = measures().settling_secs.value().unwrap();
    assert!(
        (measured - expected).abs() <= 30.0,
        "settled at {measured}, the body settles at {expected}"
    );
}

#[test]
fn breath_rate_matches_the_simulated_body() {
    let inhales = true_inhales(DURATION);
    let truth = median(
        &inhales
            .windows(2)
            .map(|w| breath_rate((w[0] + w[1]) / 2.0))
            .collect::<Vec<_>>(),
    )
    .unwrap();
    let measured = measures().breath_rate.value().unwrap();
    assert!(
        (measured - truth).abs() <= 0.5,
        "{measured} breaths/min, truth {truth}"
    );
}

#[test]
fn inhales_land_on_the_true_low_points() {
    let truth: Vec<f64> = true_inhales(DURATION)
        .into_iter()
        .filter(|&t| t > 60.0)
        .collect();
    let detected: Vec<f64> = detected_inhales()
        .into_iter()
        .filter(|&t| t > 60.0)
        .collect();
    for &at in &detected {
        assert!(
            nearest(&truth, at) <= 1.0,
            "inhale at {at} matches no true inhale"
        );
    }
    let found = truth
        .iter()
        .filter(|&&t| nearest(&detected, t) <= 1.0)
        .count();
    assert!(
        found as f64 >= 0.9 * truth.len() as f64,
        "found {found} of {} true inhales",
        truth.len()
    );
}

#[test]
fn swing_matches_the_simulated_body() {
    let inhales = true_inhales(DURATION);
    let truth = median(
        &inhales
            .windows(2)
            .map(|w| 2.0 * rsa_amplitude((w[0] + w[1]) / 2.0))
            .collect::<Vec<_>>(),
    )
    .unwrap();
    let measured = measures().swing_bpm.value().unwrap();
    assert!(
        (measured - truth).abs() <= 0.3 * truth,
        "swing {measured}, truth {truth}"
    );
}

#[test]
fn the_settled_half_is_mostly_in_step() {
    let in_step_second_half: f64 = outputs()
        .iter()
        .filter_map(|o| match o {
            Output::InStep { start, end } => Some((start.max(DURATION / 2.0), end.min(DURATION))),
            _ => None,
        })
        .map(|(s, e)| (e - s).max(0.0))
        .sum();
    assert!(
        in_step_second_half >= 0.5 * DURATION / 2.0,
        "{in_step_second_half} s in step"
    );
}

#[test]
fn the_fidget_is_the_only_movement() {
    let spans: Vec<(f64, f64)> = outputs()
        .iter()
        .filter_map(|o| match o {
            Output::Movement { start, end } => Some((*start, *end)),
            _ => None,
        })
        .collect();
    assert_eq!(spans.len(), 1, "{spans:?}");
    let (start, end) = spans[0];
    assert!(start <= MOVEMENT_AT + 0.2 && end >= MOVEMENT_AT);
    assert!((end - (MOVEMENT_AT + MOVEMENT_SECS)).abs() <= 2.0);
}

#[test]
fn a_clean_simulated_sit_has_no_low_signal_and_plausible_hrv() {
    let m = measures();
    assert_eq!(m.low_signal_secs, 0.0);
    assert!(
        m.corrected_percent < 1.0,
        "{}% corrected",
        m.corrected_percent
    );
    assert!(matches!(m.rmssd_ms, Measure::Measured(v) if v > 5.0 && v < 200.0));
    assert!(matches!(m.sdnn_ms, Measure::Measured(v) if v > 5.0 && v < 300.0));
    assert!(matches!(m.mean_heart_rate, Measure::Measured(v) if (60.0..70.0).contains(&v)));
    assert!(matches!(m.plateau_heart_rate, Measure::Measured(v) if (59.0..63.0).contains(&v)));
    assert_eq!(twenty_minutes().1.skipped, 0);
}

#[test]
fn a_heartbeat_only_sit_has_no_breath_data() {
    let mut session = twenty_minutes().0.clone();
    session.streams.accelerometer = None;
    let m = analyze(&session).measures;
    assert_eq!(m.breath_rate, Measure::NoBreathData);
    assert_eq!(m.swing_bpm, Measure::NoBreathData);
    assert_eq!(m.movement_count, 0);
    assert!(matches!(m.settling_secs, Measure::Measured(_)));
}

#[test]
fn a_two_minute_sit_is_too_short_to_settle() {
    let session = simulated_session(
        7,
        120.0,
        "2026-12-16T07:30:00-08:00",
        "2026-12-16T07:32:00-08:00",
        "breath",
    );
    let m = analyze(&session).measures;
    assert_eq!(m.settling_secs, Measure::TooShort);
    assert!(matches!(m.rmssd_ms, Measure::Measured(_)));
}

fn split_into_single_samples(frames: &[AccFrame]) -> Vec<AccFrame> {
    frames
        .iter()
        .flat_map(|frame| {
            let (samples, _) = frame.xyz.as_chunks::<3>();
            let count = samples.len();
            samples.iter().enumerate().map(move |(i, xyz)| {
                let back = (count - 1 - i) as u64;
                AccFrame {
                    device_time: frame.device_time - back * 20_000_000,
                    at: frame.at - back as f64 / 50.0,
                    xyz: xyz.to_vec(),
                }
            })
        })
        .collect()
}

fn rank(output: &Output) -> (u8, f64) {
    match output {
        Output::Beat { at, .. } => (0, *at),
        Output::HeartRate { at, .. } => (1, *at),
        Output::Rmssd { at, .. } => (2, *at),
        Output::LowSignal { start, .. } => (3, *start),
        Output::Breath { at, .. } => (4, *at),
        Output::BreathEvent { at, .. } => (5, *at),
        Output::Movement { start, .. } => (6, *start),
        Output::Swing { start, .. } => (7, *start),
        Output::InStep { start, .. } => (8, *start),
        Output::Gap { start, .. } => (9, *start),
    }
}

fn by_kind_and_time(outputs: &[Output]) -> Vec<Output> {
    let mut sorted = outputs.to_vec();
    sorted.sort_by(|a, b| {
        let (ra, ta) = rank(a);
        let (rb, tb) = rank(b);
        ra.cmp(&rb).then(ta.total_cmp(&tb))
    });
    sorted
}

#[test]
fn splitting_accelerometer_frames_changes_nothing() {
    let (session, whole) = twenty_minutes();
    let mut split = session.clone();
    if let Some(acc) = split.streams.accelerometer.as_mut() {
        acc.frames = split_into_single_samples(&acc.frames);
    }
    let pieces = analyze(&split);
    assert_eq!(pieces.measures, whole.measures);
    assert_eq!(
        by_kind_and_time(&pieces.outputs),
        by_kind_and_time(&whole.outputs)
    );
}

#[test]
fn analyzing_twice_gives_the_same_answer() {
    let (session, first) = twenty_minutes();
    assert_eq!(&analyze(session), first);
}

#[test]
fn the_summary_carries_the_version_and_the_sit() {
    let (session, analysis) = twenty_minutes();
    let summary = Summary::new(session, analysis.measures.clone(), DURATION);
    let json = serde_json::to_value(&summary).unwrap();
    assert_eq!(json["analysisVersion"], 2);
    assert_eq!(json["practice"], "breath");
    assert_eq!(json["durationSecs"], 1200.0);
    assert!(json["settlingSecs"]["measured"].is_number());
    let back: Summary = serde_json::from_value(json).unwrap();
    assert_eq!(back, summary);
}

#[test]
fn a_disconnect_gap_is_never_bridged() {
    use pulse_core::session::{Event, EventKind};
    let (gap_start, gap_end) = (500.0, 560.0);
    let mut session = twenty_minutes().0.clone();
    let outside = |at: f64| at < gap_start || at > gap_end;
    session.streams.heart_rate.retain(|s| outside(s.at));
    if let Some(acc) = session.streams.accelerometer.as_mut() {
        acc.frames.retain(|f| outside(f.at));
    }
    session.events.push(Event {
        at: gap_start,
        kind: EventKind::Disconnected,
    });
    session.events.push(Event {
        at: gap_end,
        kind: EventKind::Reconnected,
    });
    let analysis = analyze(&session);
    for output in &analysis.outputs {
        match *output {
            Output::Swing { start, end, .. } | Output::InStep { start, end } => {
                assert!(
                    end <= gap_start || start >= gap_end,
                    "{output:?} bridges the gap"
                );
            }
            Output::Rmssd { at, ms: Some(_) } => {
                assert!(
                    at <= gap_start || at - 60.0 >= gap_end - 2.0,
                    "RMSSD at {at} spans the gap"
                );
            }
            _ => {}
        }
    }
    assert!(matches!(
        analysis.measures.settling_secs,
        Measure::Measured(_)
    ));
    assert!(matches!(
        analysis.measures.breath_rate,
        Measure::Measured(_)
    ));
}

fn gaps(outputs: &[Output]) -> Vec<(f64, f64)> {
    outputs
        .iter()
        .filter_map(|o| match *o {
            Output::Gap { start, end, .. } => Some((start, end)),
            _ => None,
        })
        .collect()
}

fn with_disconnect(gap_start: f64, gap_end: Option<f64>) -> Session {
    use pulse_core::session::{Event, EventKind};
    let mut session = twenty_minutes().0.clone();
    let outside = |at: f64| at < gap_start || gap_end.is_some_and(|end| at > end);
    session.streams.heart_rate.retain(|s| outside(s.at));
    if let Some(acc) = session.streams.accelerometer.as_mut() {
        acc.frames.retain(|f| outside(f.at));
    }
    session.events.push(Event {
        at: gap_start,
        kind: EventKind::Disconnected,
    });
    if let Some(end) = gap_end {
        session.events.push(Event {
            at: end,
            kind: EventKind::Reconnected,
        });
    }
    session.events.sort_by(|a, b| a.at.total_cmp(&b.at));
    session
}

fn gaps_of(outputs: &[Output], wanted: GapKind) -> Vec<(f64, f64)> {
    outputs
        .iter()
        .filter_map(|o| match *o {
            Output::Gap { start, end, kind } if kind == wanted => Some((start, end)),
            _ => None,
        })
        .collect()
}

fn without_heart(from: f64, to: f64) -> Session {
    let mut session = twenty_minutes().0.clone();
    session
        .streams
        .heart_rate
        .retain(|s| s.at < from || s.at > to);
    session
}

#[test]
fn lost_contact_is_a_heart_gap_while_the_chest_keeps_moving() {
    let analysis = analyze(&without_heart(600.0, 660.0));
    let heart = gaps_of(&analysis.outputs, GapKind::Heart);
    assert!(
        heart.iter().any(|&(start, end)| (595.0..=600.0).contains(&start) && (660.0..=665.0).contains(&end)),
        "heart gaps: {heart:?}"
    );
    assert_eq!(gaps_of(&analysis.outputs, GapKind::Motion), vec![]);
}

#[test]
fn a_heart_that_returns_near_the_end_leaves_no_gap_to_the_end() {
    let analysis = analyze(&without_heart(1150.0, 1180.0));
    let found = gaps(&analysis.outputs);
    assert!(
        found.iter().all(|&(_, end)| end < DURATION),
        "gaps: {found:?}"
    );
    assert_eq!(found.len(), 1, "gaps: {found:?}");
}

#[test]
fn a_disconnect_is_a_motion_gap_too() {
    let analysis = analyze(&with_disconnect(500.0, Some(560.0)));
    assert_eq!(gaps_of(&analysis.outputs, GapKind::Motion).len(), 1);
    assert_eq!(gaps_of(&analysis.outputs, GapKind::Heart).len(), 1);
    let never = analyze(&with_disconnect(1100.0, None));
    assert!(
        gaps_of(&never.outputs, GapKind::Motion)
            .iter()
            .any(|&(_, end)| end == DURATION),
        "the chest's silence runs to the end too"
    );
}

#[test]
fn a_clean_sit_reports_no_gaps() {
    assert_eq!(gaps(outputs()), vec![]);
}

#[test]
fn a_disconnect_is_reported_as_a_gap() {
    let analysis = analyze(&with_disconnect(500.0, Some(560.0)));
    let found = gaps(&analysis.outputs);
    assert!(!found.is_empty(), "no gap reported");
    for (start, end) in &found {
        assert!((490.0..=500.0).contains(start), "gap starts at {start}");
        assert!((555.0..=565.0).contains(end), "gap ends at {end}");
    }
}

#[test]
fn a_disconnect_that_never_recovers_is_a_gap_to_the_end() {
    let session = with_disconnect(1100.0, None);
    let analysis = analyze(&session);
    let found = gaps(&analysis.outputs);
    assert!(
        found
            .iter()
            .any(|&(start, end)| (1090.0..=1100.0).contains(&start) && end == DURATION),
        "gaps: {found:?}"
    );
}

#[test]
fn gaps_are_the_same_however_the_frames_are_split() {
    let session = with_disconnect(500.0, Some(560.0));
    let mut split = session.clone();
    if let Some(acc) = split.streams.accelerometer.as_mut() {
        acc.frames = split_into_single_samples(&acc.frames);
    }
    assert_eq!(
        gaps(&by_kind_and_time(&analyze(&split).outputs)),
        gaps(&by_kind_and_time(&analyze(&session).outputs))
    );
}

#[test]
fn duplicate_frames_are_skipped_not_fatal() {
    let (session, original) = twenty_minutes();
    let mut doubled = session.clone();
    if let Some(acc) = doubled.streams.accelerometer.as_mut() {
        let copy = acc.frames[100].clone();
        acc.frames.insert(101, copy);
    }
    let analysis = analyze(&doubled);
    assert_eq!(analysis.skipped, 36);
    assert_eq!(analysis.measures, original.measures);
}

#[test]
fn a_sit_that_ends_before_any_data_reports_nothing_measured() {
    use pulse_core::session::{Event, EventKind};
    let mut session = twenty_minutes().0.clone();
    session.streams.heart_rate.clear();
    if let Some(acc) = session.streams.accelerometer.as_mut() {
        acc.frames.clear();
    }
    session.events = vec![
        Event {
            at: 0.0,
            kind: EventKind::Bell,
        },
        Event {
            at: 0.5,
            kind: EventKind::EndedEarly,
        },
    ];
    let m = analyze(&session).measures;
    assert_eq!(m.mean_heart_rate, Measure::TooShort);
    assert_eq!(m.rmssd_ms, Measure::TooShort);
    assert_eq!(m.settling_secs, Measure::TooShort);
    assert_eq!(m.breath_rate, Measure::NoBreathData);
    assert_eq!(m.corrected_percent, 0.0);
    assert_eq!(m.movement_count, 0);
}

#[test]
fn swing_and_in_step_never_overlap_low_signal() {
    let mut session = twenty_minutes().0.clone();
    for sample in session
        .streams
        .heart_rate
        .iter_mut()
        .filter(|s| (600.0..720.0).contains(&s.at))
    {
        sample.rr_ms = vec![250.0; 4];
    }
    let analysis = analyze(&session);
    let stretches: Vec<(f64, f64)> = analysis
        .outputs
        .iter()
        .filter_map(|o| match o {
            Output::LowSignal { start, end } => Some((*start, *end)),
            _ => None,
        })
        .collect();
    assert!(!stretches.is_empty());
    for output in &analysis.outputs {
        if let Output::Swing { start, end, .. } | Output::InStep { start, end } = *output {
            for &(s, e) in &stretches {
                assert!(
                    end <= s || start >= e,
                    "{output:?} overlaps low signal {s}..{e}"
                );
            }
        }
    }
}

#[test]
fn duplicate_heart_rate_packets_are_skipped_not_counted_twice() {
    let (session, original) = twenty_minutes();
    let mut doubled = session.clone();
    let copy = doubled.streams.heart_rate[300].clone();
    doubled.streams.heart_rate.insert(301, copy);
    let analysis = analyze(&doubled);
    assert_eq!(analysis.skipped, 1);
    assert_eq!(analysis.measures, original.measures);
}

#[test]
fn an_absurd_timestamp_is_skipped_instead_of_stalling() {
    let (session, original) = twenty_minutes();
    let mut corrupt = session.clone();
    let mut wild = corrupt.streams.heart_rate[10].clone();
    wild.at = 1e12;
    corrupt.streams.heart_rate.push(wild);
    let started = std::time::Instant::now();
    let analysis = analyze(&corrupt);
    assert!(started.elapsed().as_secs() < 30);
    assert_eq!(analysis.skipped, 1);
    assert_eq!(analysis.measures, original.measures);
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test index; cargo test -p pilgrim-pulse-core --test analysis_truth`
Expected: index FAILS to compile with `no field seal on type pulse::index::Entry`; analysis_truth FAILS one test (`left: 1, right: 2` on `analysisVersion`).

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/analysis/summary.rs`
```rust
//! Whole-sit results: settling time, the per-sit measures, and the Summary
//! that `index.json` and the dashboard read.

use serde::{Deserialize, Serialize};

use crate::session::Session;

pub const ANALYSIS_VERSION: u32 = 2;
pub const SETTLING_MIN_SIT_SECS: f64 = 300.0;
pub const SETTLING_AVERAGE_SECS: f64 = 60.0;
pub const SETTLING_HOLD_SECS: f64 = 120.0;
pub const SETTLING_BAND_BPM: f64 = 3.0;
const MIN_AVERAGE_POINTS: usize = 30;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Measure {
    Measured(f64),
    TooShort,
    NoBreathData,
    NoSettlingPoint,
}

impl Measure {
    pub fn value(self) -> Option<f64> {
        match self {
            Measure::Measured(v) => Some(v),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Measures {
    pub mean_heart_rate: Measure,
    pub plateau_heart_rate: Measure,
    pub rmssd_ms: Measure,
    pub sdnn_ms: Measure,
    pub breath_rate: Measure,
    pub swing_bpm: Measure,
    pub settling_secs: Measure,
    pub movement_count: usize,
    pub corrected_percent: f64,
    pub low_signal_secs: f64,
    pub in_step_count: usize,
    pub in_step_secs: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub analysis_version: u32,
    pub started_at: String,
    pub practice: String,
    pub duration_secs: f64,
    #[serde(flatten)]
    pub measures: Measures,
}

impl Summary {
    pub fn new(session: &Session, measures: Measures, duration_secs: f64) -> Summary {
        Summary {
            analysis_version: ANALYSIS_VERSION,
            started_at: session.started_at.clone(),
            practice: session.practice.clone(),
            duration_secs,
            measures,
        }
    }
}

const NO_BREATH: (&str, &str) = ("no breath data", "this sit has no chest movement recording");
const SHORT_BREATH: (&str, &str) = ("too short to say", "needs at least 3 full breaths");

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Row {
    pub label: String,
    pub value: String,
    pub explanation: String,
}

/// The sit's measures in words, each with a plain explanation and no
/// judgment. `pulse summary` and the sit page both print these.
pub fn rows(summary: &Summary) -> Vec<Row> {
    let m = &summary.measures;
    let no_breath = m.breath_rate == Measure::NoBreathData;
    vec![
        row(
            "heart rate",
            heart_rate(m.mean_heart_rate, m.plateau_heart_rate),
        ),
        row(
            "settling time",
            match m.settling_secs {
                Measure::Measured(t) => (
                    clock(t),
                    "when your heart rate came within 3 bpm of where it settled",
                ),
                Measure::NoSettlingPoint => words((
                    "no settling point",
                    "your heart rate never held within 3 bpm of where it ended up",
                )),
                _ => words(("too short to say", "needs a sit of at least 5 minutes")),
            },
        ),
        row(
            "breathing",
            from_breath(
                m.breath_rate.value().map(|rate| {
                    (
                        format!("{rate:.1} breaths a minute"),
                        "the middle value across the sit",
                    )
                }),
                m.breath_rate,
            ),
        ),
        row(
            "heart and breath",
            from_breath(
                m.swing_bpm.value().map(|swing| {
                    (
                        format!("{swing:.0} bpm"),
                        "how far your heart rate rose and fell within each breath",
                    )
                }),
                m.swing_bpm,
            ),
        ),
        row(
            "in step",
            if no_breath {
                words(NO_BREATH)
            } else if m.in_step_count == 0 {
                words(("none", ""))
            } else {
                (
                    format!(
                        "{} {}, {} in total",
                        m.in_step_count,
                        if m.in_step_count == 1 {
                            "stretch"
                        } else {
                            "stretches"
                        },
                        clock(m.in_step_secs)
                    ),
                    "breaths where heart and breath moved together",
                )
            },
        ),
        row(
            "HRV (RMSSD)",
            milliseconds(
                m.rmssd_ms,
                "how much the gap between beats changes from one beat to the next",
            ),
        ),
        row(
            "HRV (SDNN)",
            milliseconds(m.sdnn_ms, "the overall spread of the gaps between beats"),
        ),
        row(
            "movement",
            if no_breath {
                words(("no movement data", ""))
            } else {
                match m.movement_count {
                    0 => words(("none", "")),
                    1 => words(("1 moment", "")),
                    n => (format!("{n} moments"), ""),
                }
            },
        ),
        row(
            "signal",
            (
                format!(
                    "{:.1}% of beats corrected; {}",
                    m.corrected_percent,
                    if m.low_signal_secs > 0.0 {
                        format!("{} of low signal", clock(m.low_signal_secs))
                    } else {
                        "no low-signal stretches".to_string()
                    }
                ),
                "",
            ),
        ),
    ]
}

pub fn clock(secs: f64) -> String {
    let total = secs.max(0.0).round() as u64;
    let (hours, minutes, seconds) = (total / 3600, (total % 3600) / 60, total % 60);
    if hours > 0 {
        format!("{hours}:{minutes:02}:{seconds:02}")
    } else {
        format!("{minutes}:{seconds:02}")
    }
}

fn from_breath(
    measured: Option<(String, &'static str)>,
    measure: Measure,
) -> (String, &'static str) {
    match (measured, measure) {
        (Some(text), _) => text,
        (None, Measure::NoBreathData) => words(NO_BREATH),
        _ => words(SHORT_BREATH),
    }
}

fn row(label: &str, (value, explanation): (String, &str)) -> Row {
    Row {
        label: label.to_string(),
        value,
        explanation: explanation.to_string(),
    }
}

fn words((value, explanation): (&str, &'static str)) -> (String, &'static str) {
    (value.to_string(), explanation)
}

fn heart_rate(mean: Measure, plateau: Measure) -> (String, &'static str) {
    match (mean, plateau) {
        (Measure::Measured(mean), Measure::Measured(plateau)) => (
            format!("{mean:.0} bpm on average, settling to {plateau:.0}"),
            "",
        ),
        (Measure::Measured(mean), _) => (format!("{mean:.0} bpm on average"), ""),
        _ => words(("too short to say", "needs a minute of heartbeats")),
    }
}

fn milliseconds(measure: Measure, explanation: &'static str) -> (String, &'static str) {
    match measure {
        Measure::Measured(ms) => (format!("{ms:.0} ms"), explanation),
        _ => words(("too short to say", "needs a minute of clean heartbeats")),
    }
}

pub fn median(values: &[f64]) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    let mid = sorted.len() / 2;
    Some(if sorted.len().is_multiple_of(2) {
        (sorted[mid - 1] + sorted[mid]) / 2.0
    } else {
        sorted[mid]
    })
}

pub fn settling_time(points: &[(f64, f64)], duration: f64) -> Measure {
    if duration < SETTLING_MIN_SIT_SECS {
        return Measure::TooShort;
    }
    let second_half: Vec<f64> = points
        .iter()
        .filter(|(at, _)| *at >= duration / 2.0)
        .map(|&(_, bpm)| bpm)
        .collect();
    let (Some(plateau), Some(&(first, _))) = (median(&second_half), points.first()) else {
        return Measure::TooShort;
    };
    let mut averages: Vec<(f64, f64)> = Vec::new();
    let (mut lo, mut sum) = (0, 0.0);
    for (hi, &(at, bpm)) in points.iter().enumerate() {
        sum += bpm;
        while points[lo].0 <= at - SETTLING_AVERAGE_SECS {
            sum -= points[lo].1;
            lo += 1;
        }
        let count = hi - lo + 1;
        if at - first >= SETTLING_AVERAGE_SECS && count >= MIN_AVERAGE_POINTS {
            averages.push((at, sum / count as f64));
        }
    }
    let n = averages.len();
    let mut next_outside = vec![n; n + 1];
    for i in (0..n).rev() {
        let within = (averages[i].1 - plateau).abs() <= SETTLING_BAND_BPM;
        next_outside[i] = if within { next_outside[i + 1] } else { i };
    }
    let mut end = 0;
    for (i, &(at, _)) in averages.iter().enumerate() {
        if at + SETTLING_HOLD_SECS > duration {
            break;
        }
        while end < n && averages[end].0 <= at + SETTLING_HOLD_SECS {
            end += 1;
        }
        if next_outside[i] >= end {
            return Measure::Measured(at);
        }
    }
    Measure::NoSettlingPoint
}
```

**File:** `src/index.rs`
```rust
//! The summary cache in the sits folder: each sit's summary and seal, so lists
//! and the seal wall never reopen session files. It's rebuilt from the session
//! files whenever it's missing, stale, or from an older analysis version.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use anyhow::{Context, Result, bail};
use pulse_core::analysis::summary::{ANALYSIS_VERSION, Summary};
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::Session;
use serde::{Deserialize, Serialize};

pub const INDEX_FILE: &str = "index.json";
pub const SESSION_SUFFIX: &str = ".pulse.json";

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Index {
    pub analysis_version: u32,
    pub sits: Vec<Entry>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub file: String,
    pub size: u64,
    pub modified_secs: u64,
    pub summary: Summary,
    pub seal: Seal,
}

#[derive(Debug, Default)]
pub struct Listing {
    pub entries: Vec<Entry>,
    pub problems: Vec<String>,
}

pub fn refresh(sits_dir: &Path) -> Result<Listing> {
    let Some(files) = session_files(sits_dir)? else {
        return Ok(Listing::default());
    };
    let index_path = sits_dir.join(INDEX_FILE);
    let previous = read_index(&index_path);
    let mut listing = Listing::default();
    for (file, size, modified_secs) in files {
        let cached = previous
            .sits
            .iter()
            .find(|e| e.file == file && e.size == size && e.modified_secs == modified_secs);
        if let Some(entry) = cached {
            listing.entries.push(entry.clone());
            continue;
        }
        match summarize_file(&sits_dir.join(&file)) {
            Ok((summary, seal)) => listing.entries.push(Entry {
                file,
                size,
                modified_secs,
                summary,
                seal,
            }),
            Err(err) => listing.problems.push(format!("{file}: {err:#}")),
        }
    }
    listing.entries.sort_by(|a, b| b.file.cmp(&a.file));
    write_index(
        &index_path,
        &Index {
            analysis_version: ANALYSIS_VERSION,
            sits: listing.entries.clone(),
        },
    )?;
    Ok(listing)
}

pub fn find_sit(which: &str, sits_dir: &Path, listing: &Listing) -> Result<PathBuf> {
    if which == "last" {
        return listing
            .entries
            .first()
            .map(|entry| sits_dir.join(&entry.file))
            .context("no sits yet. record one with `pulse sit`.");
    }
    let candidates = [
        PathBuf::from(which),
        sits_dir.join(which),
        sits_dir.join(format!("{which}{SESSION_SUFFIX}")),
    ];
    match candidates.into_iter().find(|path| path.is_file()) {
        Some(path) => Ok(path),
        None => bail!(
            "couldn't find a sit called {which:?} in {}",
            sits_dir.display()
        ),
    }
}

fn summarize_file(path: &Path) -> Result<(Summary, Seal)> {
    let bytes = fs::read(path).with_context(|| format!("couldn't read {}", path.display()))?;
    let session = Session::from_json(&bytes)?;
    let analysis = analyze(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let summary = Summary::new(&session, analysis.measures, session_duration(&session));
    Ok((summary, seal))
}

fn session_files(dir: &Path) -> Result<Option<Vec<(String, u64, u64)>>> {
    let listing = match fs::read_dir(dir) {
        Ok(listing) => listing,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(err).with_context(|| format!("couldn't list {}", dir.display())),
    };
    let mut files = Vec::new();
    for entry in listing {
        let entry = entry.with_context(|| format!("couldn't list {}", dir.display()))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || !name.ends_with(SESSION_SUFFIX) {
            continue;
        }
        let meta = entry
            .metadata()
            .with_context(|| format!("couldn't inspect {name}"))?;
        let modified_secs = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_secs());
        files.push((name, meta.len(), modified_secs));
    }
    files.sort();
    Ok(Some(files))
}

fn read_index(path: &Path) -> Index {
    fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Index>(&bytes).ok())
        .filter(|index| index.analysis_version == ANALYSIS_VERSION)
        .unwrap_or_default()
}

fn write_index(path: &Path, index: &Index) -> Result<()> {
    let temp = path.with_file_name(format!(".{INDEX_FILE}.tmp"));
    let bytes = serde_json::to_vec(index).context("couldn't serialize the summary index")?;
    fs::write(&temp, bytes).with_context(|| format!("couldn't write {}", temp.display()))?;
    fs::rename(&temp, path).with_context(|| format!("couldn't replace {}", path.display()))
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test --test index && cargo test -p pilgrim-pulse-core --test analysis_truth`
Expected: `11 passed` for index; analysis_truth all pass.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: all pass, clippy exit 0.

```bash
git add crates/pulse-core/src/analysis/summary.rs crates/pulse-core/tests/analysis_truth.rs src/index.rs tests/index.rs
git commit -m "Keep each sit's seal in the index

The seal wall must not open every session file, which run to megabytes
each. Index entries now carry the sit's seal, built once with its
summary from a single analysis. The analysis version moves to 2, so
existing indexes rebuild once, which also picks up 3a's new ring rule.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 6: Give the browser the core through pulse-wasm

**Files:**
- Modify: `Cargo.toml` (workspace member `crates/pulse-wasm`)
- Create: `crates/pulse-wasm/Cargo.toml`, `crates/pulse-wasm/src/lib.rs`
- Create: `web/scripts/build-wasm.sh`
- Modify: `.gitignore` (`web/node_modules/`, `web/dist/`, `web/src/wasm/`)
- Modify: `docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md` (the wasm-bindgen pin, section 3)
- Test: `crates/pulse-wasm/tests/facade.rs`

**Interfaces:**
- Consumes: `Seal::legend`, serde for seals (Task 3); `rows` (Task 4); `svg::seal`, `svg::plotter`, `svg::hanko` (Tasks 1–2).
- Produces (Rust, for native tests): `pulse_wasm::open(&str) -> Result<String, String>` (JSON `{ summary, rows, seal, legend }`), `seal_picture(&str, theme: &str) -> Result<String, String>`, `plotter(&str)`, `hanko(&str)`. Produces (JS, from `web/src/wasm/pulse_wasm.js`): `openSit(json)`, `sealSvg(sealJson, theme)`, `plotterSvg(sealJson)`, `hankoSvg(sealJson)`, each throwing on error, and the default `init()`.

- [ ] **Step 0: Install the pinned wasm-bindgen CLI into target/tools (once)**

The workspace lockfile already resolves wasm-bindgen 0.2.130 through the CLI's dependencies, so one lockfile can't hold an older one. Install its CLI where only this repo uses it:

Run: `cargo install wasm-bindgen-cli --version 0.2.130 --locked --root target/tools`
Expected: `target/tools/bin/wasm-bindgen --version` prints `wasm-bindgen 0.2.130`.

- [ ] **Step 1: Write the failing tests and the crate's manifest**

**File:** `Cargo.toml`
```toml
[workspace]
members = ["crates/pulse-core", "crates/pulse-wasm"]

[package]
name = "pilgrim-pulse"
version = "0.1.0"
edition = "2024"
rust-version = "1.99"
license = "MIT"
description = "Record a Polar H10 while you meditate and turn each sit into art and insight."
repository = "https://github.com/walktalkmeditate/pilgrim-pulse"
keywords = ["meditation", "heart-rate", "hrv", "polar", "cli"]
categories = ["command-line-utilities"]

[features]
default = ["audio"]
audio = ["dep:cpal"]

[[bin]]
name = "pulse"
path = "src/main.rs"

[lib]
name = "pulse"
path = "src/lib.rs"

[dependencies]
pilgrim-pulse-core = { path = "crates/pulse-core", version = "0.1.0" }
anyhow = "1"
btleplug = "0.13"
chrono = { version = "0.4", default-features = false, features = ["clock", "std"] }
clap = { version = "4", features = ["derive"] }
cpal = { version = "0.15", optional = true }
crossterm = { version = "0.29", features = ["event-stream"] }
directories = "6"
futures = "0.3"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["macros", "rt-multi-thread", "sync", "time"] }
toml = "1"
uuid = { version = "1", features = ["v4"] }

[dev-dependencies]
tempfile = "3"
tokio = { version = "1", features = ["macros", "rt-multi-thread", "sync", "time", "test-util"] }

[profile.release]
opt-level = 3
lto = true
codegen-units = 1
strip = true
```

**File:** `crates/pulse-wasm/Cargo.toml`
```toml
[package]
name = "pulse-wasm"
version = "0.1.0"
edition = "2024"
rust-version = "1.99"
license = "MIT"
description = "wasm-bindgen façade that gives the pulse dashboard the core's analysis and seals."
repository = "https://github.com/walktalkmeditate/pilgrim-pulse"
publish = false

[lib]
crate-type = ["cdylib", "rlib"]

[dependencies]
pilgrim-pulse-core = { path = "../pulse-core" }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
# Pinned: must match the wasm-bindgen CLI that web/scripts/build-wasm.sh runs.
wasm-bindgen = "=0.2.130"
```

Create `crates/pulse-wasm/src/lib.rs` with only its first line for now, `//! The dashboard's way into pulse's core.`, so the crate builds and the tests can fail on what's missing.

**File:** `crates/pulse-wasm/tests/facade.rs`
```rust
use pulse_core::analysis::analyze;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::sim::simulated_session;
use pulse_wasm::{hanko, open, plotter, seal_picture};
use serde_json::Value;

const START: &str = "2026-12-17T06:40:00+09:00";

fn session_json() -> String {
    let mut session = simulated_session(7, 600.0, START, START, "zazen");
    session.note = Some("rain on the roof".to_string());
    String::from_utf8(session.to_json().unwrap()).unwrap()
}

fn seal_json() -> String {
    let session = simulated_session(7, 600.0, START, START, "zazen");
    let seal = Seal::build(&SealInput::from_analysis(&session, &analyze(&session)));
    serde_json::to_string(&seal).unwrap()
}

#[test]
fn opening_a_sit_gives_its_summary_rows_seal_and_legend() {
    let opened: Value = serde_json::from_str(&open(&session_json()).unwrap()).unwrap();
    assert_eq!(opened["summary"]["practice"], "zazen");
    assert_eq!(opened["summary"]["startedAt"], START);
    assert_eq!(opened["rows"][1]["label"], "settling time");
    assert_eq!(opened["seal"]["caption"]["note"], "rain on the roof");
    assert!(!opened["seal"]["marks"].as_array().unwrap().is_empty());
    assert_eq!(opened["legend"]["radius"], 0.494);
}

#[test]
fn a_file_that_is_not_a_sit_says_why() {
    assert!(open("{").unwrap_err().contains("couldn't read the session"));
    let newer = session_json().replacen("\"version\":1", "\"version\":99", 1);
    assert_eq!(
        open(&newer).unwrap_err(),
        "made by a newer pulse; update to open it"
    );
}

#[test]
fn a_seal_from_the_index_draws_for_each_theme() {
    let dark = seal_picture(&seal_json(), "dark").unwrap();
    let light = seal_picture(&seal_json(), "light").unwrap();
    assert!(dark.starts_with("<svg") && light.starts_with("<svg"));
    assert_ne!(dark, light);
    assert_eq!(
        seal_picture(&seal_json(), "sepia").unwrap_err(),
        "unknown theme \"sepia\"; use light or dark"
    );
    assert!(
        seal_picture("[]", "dark")
            .unwrap_err()
            .contains("couldn't read the seal")
    );
}

#[test]
fn a_seal_draws_for_the_plotter_and_as_a_hanko() {
    assert!(plotter(&seal_json()).unwrap().contains(r#"width="150mm""#));
    assert!(hanko(&seal_json()).unwrap().contains("#c8372d"));
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pulse-wasm`
Expected: FAIL to compile: `unresolved imports pulse_wasm::hanko, pulse_wasm::open, pulse_wasm::plotter, pulse_wasm::seal_picture`.

- [ ] **Step 3: Implement the façade and the build script**

Each export wraps a plain function, because a `JsError` can't be made on native targets.

**File:** `crates/pulse-wasm/src/lib.rs`
```rust
//! The dashboard's way into pulse's core: JSON strings in, JSON or SVG strings
//! out. Each export wraps a plain function, so native tests can drive the
//! same code the browser runs.

use pulse_core::analysis::summary::{Row, Summary, rows};
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::palette::Theme;
use pulse_core::seal::{Legend, Seal, SealInput};
use pulse_core::session::Session;
use pulse_core::svg;
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct Opened {
    summary: Summary,
    rows: Vec<Row>,
    seal: Seal,
    legend: Legend,
}

#[wasm_bindgen(js_name = openSit)]
pub fn open_sit(session_json: &str) -> Result<String, JsError> {
    open(session_json).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = sealSvg)]
pub fn seal_svg(seal_json: &str, theme: &str) -> Result<String, JsError> {
    seal_picture(seal_json, theme).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = plotterSvg)]
pub fn plotter_svg(seal_json: &str) -> Result<String, JsError> {
    plotter(seal_json).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = hankoSvg)]
pub fn hanko_svg(seal_json: &str) -> Result<String, JsError> {
    hanko(seal_json).map_err(|err| JsError::new(&err))
}

pub fn open(session_json: &str) -> Result<String, String> {
    let session = Session::from_json(session_json.as_bytes()).map_err(|err| err.to_string())?;
    let analysis = analyze(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let summary = Summary::new(&session, analysis.measures, session_duration(&session));
    let opened = Opened {
        rows: rows(&summary),
        legend: seal.legend(),
        summary,
        seal,
    };
    serde_json::to_string(&opened).map_err(|err| err.to_string())
}

pub fn seal_picture(seal_json: &str, theme: &str) -> Result<String, String> {
    let theme = match theme {
        "light" => Theme::Light,
        "dark" => Theme::Dark,
        other => return Err(format!("unknown theme {other:?}; use light or dark")),
    };
    Ok(svg::seal(&read_seal(seal_json)?, theme))
}

pub fn plotter(seal_json: &str) -> Result<String, String> {
    Ok(svg::plotter(&read_seal(seal_json)?))
}

pub fn hanko(seal_json: &str) -> Result<String, String> {
    Ok(svg::hanko(&read_seal(seal_json)?))
}

fn read_seal(seal_json: &str) -> Result<Seal, String> {
    serde_json::from_str(seal_json).map_err(|err| format!("couldn't read the seal: {err}"))
}
```

The build script turns stripping off for its own build: the CLI's release profile strips, and wasm-bindgen needs the wasm's feature section.

**File:** `web/scripts/build-wasm.sh`
```bash
#!/usr/bin/env bash
# Build pulse-wasm and write the JS bindings the web app imports to
# web/src/wasm/ (git-ignored). The wasm-bindgen CLI must be exactly the version
# pinned in crates/pulse-wasm/Cargo.toml; it lives in target/tools so other
# projects' wasm-bindgen installs are left alone.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/web/src/wasm"
TOOLS="$ROOT/target/tools"
BINDGEN="$TOOLS/bin/wasm-bindgen"

PINNED="$(sed -nE 's/^wasm-bindgen = "=([0-9.]+)".*/\1/p' "$ROOT/crates/pulse-wasm/Cargo.toml")"
if [ -z "$PINNED" ]; then
  echo "couldn't read the pinned wasm-bindgen version from crates/pulse-wasm/Cargo.toml" >&2
  exit 1
fi

if [ ! -x "$BINDGEN" ] || [ "$("$BINDGEN" --version | awk '{print $2}')" != "$PINNED" ]; then
  echo "wasm-bindgen $PINNED isn't in target/tools. Install it with:" >&2
  echo "  cargo install wasm-bindgen-cli --version $PINNED --locked --root \"$TOOLS\"" >&2
  exit 1
fi

# The CLI's release profile strips symbols; wasm-bindgen needs the wasm's
# feature section, so this build keeps it.
CARGO_PROFILE_RELEASE_STRIP=false RUSTFLAGS="-C panic=abort" \
  cargo build --release --target wasm32-unknown-unknown \
  -p pulse-wasm --manifest-path "$ROOT/Cargo.toml"

"$BINDGEN" --target web --out-dir "$OUT" \
  "$ROOT/target/wasm32-unknown-unknown/release/pulse_wasm.wasm"

if command -v wasm-opt >/dev/null 2>&1; then
  wasm-opt -Oz "$OUT/pulse_wasm_bg.wasm" -o "$OUT/pulse_wasm_bg.wasm"
else
  echo "note: wasm-opt not found; skipping size optimization (install binaryen)" >&2
fi

echo "wasm bindings written to $OUT"
```

**File:** `.gitignore`
```
/target
**/*.rs.bk
.DS_Store
.claude/worktrees/
.superpowers/
web/node_modules/
web/dist/
web/src/wasm/
```

Make the script executable: `chmod +x web/scripts/build-wasm.sh`.

In `docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md`, section 3, replace these two bullets:

```markdown
- `wasm-bindgen = "=0.2.95"`, pinned to the installed CLI. `web/scripts/build-wasm.sh` checks that the CLI version matches the pin and runs `wasm-bindgen --target web` into `web/src/wasm/` (git-ignored), then `wasm-opt -Oz` when available.
- Version 0.2.95 emits an `unexpected_cfgs` warning on edition 2024. The crate's `[lints.rust]` declares `check-cfg = ['cfg(wasm_bindgen_unstable_test_coverage)']` so `clippy -D warnings` stays clean.
```

with:

```markdown
- `wasm-bindgen = "=0.2.130"`, the version the workspace lockfile already resolves through the CLI's dependencies; one lockfile can't hold an older one. The matching `wasm-bindgen-cli` is installed into `target/tools` (`cargo install wasm-bindgen-cli --version 0.2.130 --locked --root target/tools`), so other projects' global installs are untouched.
- `web/scripts/build-wasm.sh` checks that `target/tools/bin/wasm-bindgen` matches the pin (and prints that install command if not), builds with `strip` turned off (wasm-bindgen needs the wasm's feature section; the CLI's release profile strips), runs `wasm-bindgen --target web` into `web/src/wasm/` (git-ignored), then `wasm-opt -Oz` when available.
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test -p pulse-wasm && bash web/scripts/build-wasm.sh`
Expected: `4 passed`; the script prints `wasm bindings written to …/web/src/wasm` (and a note if `wasm-opt` isn't installed), and `web/src/wasm/pulse_wasm.d.ts` declares `openSit`, `sealSvg`, `plotterSvg`, `hankoSvg`.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo clippy -p pulse-wasm --target wasm32-unknown-unknown -- -D warnings && cargo test --workspace`
Expected: all pass, both clippy runs exit 0. `git status` shows no `web/src/wasm`.

```bash
git add Cargo.toml Cargo.lock .gitignore crates/pulse-wasm web/scripts/build-wasm.sh docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md
git commit -m "Give the browser the core through pulse-wasm

The dashboard opens a sit, draws seals, and makes the plotter and hanko
files with the same core the CLI uses. pulse-wasm takes and returns
strings; each export wraps a plain function so native tests drive the
same code. wasm-bindgen is pinned to the version the lockfile already
resolves, with its CLI installed under target/tools so other projects'
installs are untouched.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 7: Move sits to a trash folder and back

**Files:**
- Modify: `src/paths.rs` (`Layout.trash`, beside `sits`, simulated included)
- Modify: `src/store.rs` (`trash`, `restore`, `trashed`)
- Test: `tests/trash.rs`

**Interfaces:**
- Produces: `Layout.trash: PathBuf`; `store::trash(sits_dir, trash_dir, file: &str) -> Result<String>` (the name in the trash); `store::restore(trash_dir, sits_dir, name: &str) -> Result<String>` (the name back in `sits`); `store::trashed(trash_dir) -> Result<Vec<String>>` (sorted; empty if missing). Only plain session file names are accepted (ending `.pulse.json`, no leading `.`, no `/`, `\` or `..`); a taken name gets `-2`, `-3`, ….

- [ ] **Step 1: Write the failing tests**

**File:** `tests/trash.rs`
```rust
use std::fs;
use std::path::Path;

use pulse::paths::Layout;
use pulse::store::{restore, save, trash, trashed};
use pulse_core::sim::simulated_session;
use tempfile::tempdir;

const NAME: &str = "2026-12-16_0730_breath.pulse.json";

fn save_sit(sits: &Path, seed: u64) -> String {
    let start = "2026-12-16T07:30:00-08:00";
    let path = save(sits, &simulated_session(seed, 60.0, start, start, "breath")).unwrap();
    path.file_name().unwrap().to_string_lossy().into_owned()
}

#[test]
fn the_trash_sits_beside_the_sits() {
    let layout = Layout::new(Path::new("/config"), Path::new("/data"));
    assert_eq!(layout.trash, Path::new("/data/trash"));
    assert_eq!(layout.simulated().trash, Path::new("/data/simulated/trash"));
}

#[test]
fn trashing_moves_the_sit_into_the_trash_folder() {
    let dir = tempdir().unwrap();
    let (sits, bin) = (dir.path().join("sits"), dir.path().join("trash"));
    let name = save_sit(&sits, 1);
    assert_eq!(trash(&sits, &bin, &name).unwrap(), NAME);
    assert!(!sits.join(NAME).exists());
    assert!(bin.join(NAME).is_file());
    assert_eq!(trashed(&bin).unwrap(), vec![NAME.to_string()]);
}

#[test]
fn a_name_already_in_the_trash_gets_its_own() {
    let dir = tempdir().unwrap();
    let (sits, bin) = (dir.path().join("sits"), dir.path().join("trash"));
    let first = save_sit(&sits, 1);
    trash(&sits, &bin, &first).unwrap();
    let second = save_sit(&sits, 2);
    assert_eq!(second, NAME);
    assert_eq!(
        trash(&sits, &bin, &second).unwrap(),
        "2026-12-16_0730_breath-2.pulse.json"
    );
    assert_eq!(trashed(&bin).unwrap().len(), 2);
}

#[test]
fn restoring_brings_a_sit_back_and_keeps_both_on_a_collision() {
    let dir = tempdir().unwrap();
    let (sits, bin) = (dir.path().join("sits"), dir.path().join("trash"));
    let name = save_sit(&sits, 1);
    let original = fs::read(sits.join(&name)).unwrap();
    let in_trash = trash(&sits, &bin, &name).unwrap();
    save_sit(&sits, 2);
    let back = restore(&bin, &sits, &in_trash).unwrap();
    assert_eq!(back, "2026-12-16_0730_breath-2.pulse.json");
    assert_eq!(fs::read(sits.join(&back)).unwrap(), original);
    assert!(sits.join(NAME).is_file());
    assert!(trashed(&bin).unwrap().is_empty());
}

#[test]
fn names_that_could_leave_the_folder_are_refused() {
    let dir = tempdir().unwrap();
    let (sits, bin) = (dir.path().join("sits"), dir.path().join("trash"));
    save_sit(&sits, 1);
    fs::write(dir.path().join("outside.pulse.json"), b"{}").unwrap();
    for name in [
        "../outside.pulse.json",
        "sub/x.pulse.json",
        "sub\\x.pulse.json",
        "..",
        ".hidden.pulse.json",
        "index.json",
        "",
    ] {
        assert!(trash(&sits, &bin, name).is_err(), "{name:?} was trashed");
        assert!(restore(&bin, &sits, name).is_err(), "{name:?} was restored");
    }
    assert!(dir.path().join("outside.pulse.json").is_file());
    assert!(sits.join(NAME).is_file());
}

#[test]
fn a_sit_that_is_not_there_says_so() {
    let dir = tempdir().unwrap();
    let (sits, bin) = (dir.path().join("sits"), dir.path().join("trash"));
    let err = trash(&sits, &bin, NAME).unwrap_err();
    assert!(format!("{err:#}").contains("no sit called"), "{err:#}");
    assert!(
        trashed(&bin).unwrap().is_empty(),
        "a missing trash is empty"
    );
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test trash`
Expected: FAIL to compile: `unresolved imports pulse::store::restore, pulse::store::trash, pulse::store::trashed`, `no field trash on type pulse::paths::Layout`.

- [ ] **Step 3: Implement**

**File:** `src/paths.rs`
```rust
use std::fmt;
use std::path::{Component, Path, PathBuf};

const APP: &str = "pulse";

#[derive(Debug)]
pub enum PathError {
    NotAbsolute(PathBuf),
    Traversal(PathBuf),
    Symlink(PathBuf),
    NoHome,
}

impl fmt::Display for PathError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            PathError::NotAbsolute(p) => write!(f, "directory is not absolute: {}", p.display()),
            PathError::Traversal(p) => {
                write!(f, "directory traverses parent directories: {}", p.display())
            }
            PathError::Symlink(p) => write!(f, "directory is a symlink: {}", p.display()),
            PathError::NoHome => write!(f, "could not determine a home directory"),
        }
    }
}

impl std::error::Error for PathError {}

pub fn validate_base_dir(dir: &Path) -> Result<(), PathError> {
    if !dir.is_absolute() {
        return Err(PathError::NotAbsolute(dir.to_path_buf()));
    }
    if dir.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(PathError::Traversal(dir.to_path_buf()));
    }
    if let Ok(meta) = std::fs::symlink_metadata(dir)
        && meta.file_type().is_symlink()
    {
        return Err(PathError::Symlink(dir.to_path_buf()));
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Layout {
    pub config_file: PathBuf,
    pub state_file: PathBuf,
    pub sits: PathBuf,
    pub trash: PathBuf,
    pub journal: PathBuf,
    pub raw: PathBuf,
    pub logs: PathBuf,
}

impl Layout {
    pub fn new(config_dir: &Path, data_dir: &Path) -> Layout {
        Layout {
            config_file: config_dir.join("config.toml"),
            state_file: data_dir.join("state.toml"),
            sits: data_dir.join("sits"),
            trash: data_dir.join("trash"),
            journal: data_dir.join("journal"),
            raw: data_dir.join("raw"),
            logs: data_dir.join("logs"),
        }
    }

    pub fn system() -> Result<Layout, PathError> {
        Ok(Layout::new(&config_dir()?, &data_dir()?))
    }

    pub fn simulated(&self) -> Layout {
        let root = self
            .sits
            .parent()
            .expect("sits lives inside the data directory")
            .join("simulated");
        Layout {
            config_file: self.config_file.clone(),
            state_file: self.state_file.clone(),
            sits: root.join("sits"),
            trash: root.join("trash"),
            journal: root.join("journal"),
            raw: root.join("raw"),
            logs: root.join("logs"),
        }
    }
}

pub fn config_dir() -> Result<PathBuf, PathError> {
    resolve("XDG_CONFIG_HOME", ".config", |dirs| {
        dirs.config_dir().to_path_buf()
    })
}

pub fn data_dir() -> Result<PathBuf, PathError> {
    resolve("XDG_DATA_HOME", ".local/share", |dirs| {
        dirs.data_dir().to_path_buf()
    })
}

fn resolve(
    env_var: &str,
    home_subdir: &str,
    native: impl Fn(&directories::ProjectDirs) -> PathBuf,
) -> Result<PathBuf, PathError> {
    if let Some(base) = base_from_env(env_var) {
        validate_base_dir(&base)?;
        return Ok(base.join(APP));
    }
    if let Some(dir) = home_based(home_subdir) {
        return Ok(dir);
    }
    let dirs = directories::ProjectDirs::from("", "", APP).ok_or(PathError::NoHome)?;
    Ok(native(&dirs))
}

#[cfg(unix)]
fn home_based(subdir: &str) -> Option<PathBuf> {
    let mut dir = directories::BaseDirs::new()?.home_dir().to_path_buf();
    for part in subdir.split('/') {
        dir.push(part);
    }
    dir.push(APP);
    Some(dir)
}

#[cfg(not(unix))]
fn home_based(_subdir: &str) -> Option<PathBuf> {
    None
}

fn base_from_env(env_var: &str) -> Option<PathBuf> {
    std::env::var_os(env_var)
        .map(PathBuf::from)
        .filter(|p| !p.as_os_str().is_empty())
}
```

**File:** `src/store.rs`
```rust
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, bail};
use chrono::{DateTime, SecondsFormat, TimeDelta};
use pulse_core::journal::{Entry, assemble, last_at};
use pulse_core::session::{Session, file_name};

use crate::journal;

pub fn save(sits_dir: &Path, session: &Session) -> Result<PathBuf> {
    fs::create_dir_all(sits_dir)
        .with_context(|| format!("couldn't create {}", sits_dir.display()))?;
    let target = unique_path(
        sits_dir,
        &file_name(&session.started_at, &session.practice)?,
    );
    let temp = sits_dir.join(format!(".{}.tmp", session.id));
    write_synced(&temp, &session.to_json()?)
        .with_context(|| format!("couldn't write {}", temp.display()))?;
    fs::rename(&temp, &target)
        .with_context(|| format!("couldn't move the sit into {}", target.display()))?;
    sync_dir(sits_dir).with_context(|| format!("couldn't save {}", sits_dir.display()))?;
    Ok(target)
}

/// Moves a sit out of the sits folder into the trash, under a unique name.
/// Nothing is ever erased; returns the name it has in the trash.
pub fn trash(sits_dir: &Path, trash_dir: &Path, file: &str) -> Result<String> {
    move_sit(sits_dir, trash_dir, file)
}

/// Moves a sit back from the trash, under a unique name; returns its new name.
pub fn restore(trash_dir: &Path, sits_dir: &Path, name: &str) -> Result<String> {
    move_sit(trash_dir, sits_dir, name)
}

pub fn trashed(trash_dir: &Path) -> Result<Vec<String>> {
    let listing = match fs::read_dir(trash_dir) {
        Ok(listing) => listing,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => {
            return Err(err).with_context(|| format!("couldn't list {}", trash_dir.display()));
        }
    };
    let mut names = Vec::new();
    for entry in listing {
        let entry = entry.with_context(|| format!("couldn't list {}", trash_dir.display()))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if plain_session_name(&name) {
            names.push(name);
        }
    }
    names.sort();
    Ok(names)
}

fn move_sit(from_dir: &Path, to_dir: &Path, name: &str) -> Result<String> {
    if !plain_session_name(name) {
        bail!("{name:?} isn't the name of a sit");
    }
    let from = from_dir.join(name);
    if !from.is_file() {
        bail!("no sit called {name} in {}", from_dir.display());
    }
    fs::create_dir_all(to_dir).with_context(|| format!("couldn't create {}", to_dir.display()))?;
    let to = unique_path(to_dir, name);
    fs::rename(&from, &to)
        .with_context(|| format!("couldn't move {} to {}", from.display(), to.display()))?;
    sync_dir(to_dir).with_context(|| format!("couldn't save {}", to_dir.display()))?;
    sync_dir(from_dir).with_context(|| format!("couldn't save {}", from_dir.display()))?;
    Ok(to
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default())
}

fn plain_session_name(name: &str) -> bool {
    name.ends_with(".pulse.json")
        && !name.starts_with('.')
        && !name.contains(['/', '\\'])
        && !name.contains("..")
}

fn write_synced(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = File::create(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

#[cfg(unix)]
fn sync_dir(dir: &Path) -> io::Result<()> {
    File::open(dir)?.sync_all()
}

#[cfg(not(unix))]
fn sync_dir(_dir: &Path) -> io::Result<()> {
    Ok(())
}

fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let stem = name.trim_end_matches(".pulse.json");
    (2..)
        .map(|n| dir.join(format!("{stem}-{n}.pulse.json")))
        .find(|path| !path.exists())
        .expect("an unused file name exists")
}

pub fn finalize(
    journal_path: &Path,
    sits_dir: &Path,
    ended_at: Option<String>,
    note: Option<String>,
) -> Result<PathBuf> {
    let (header, entries) = journal::read(journal_path)?;
    let ended_at = match ended_at {
        Some(ended_at) => ended_at,
        None => end_from_entries(&header.started_at, &entries)?,
    };
    let session = assemble(header, entries, ended_at, note);
    let saved = save(sits_dir, &session)?;
    fs::remove_file(journal_path).with_context(|| {
        format!(
            "saved {} but couldn't remove {}",
            saved.display(),
            journal_path.display()
        )
    })?;
    Ok(saved)
}

pub fn end_from_entries(started_at: &str, entries: &[Entry]) -> Result<String> {
    let start = DateTime::parse_from_rfc3339(started_at)
        .with_context(|| format!("the unfinished sit has a bad start time {started_at:?}"))?;
    let end = start + TimeDelta::milliseconds((last_at(entries) * 1000.0).round() as i64);
    Ok(end.to_rfc3339_opts(SecondsFormat::Secs, false))
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test --test trash`
Expected: `6 passed`.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: all pass, clippy exit 0.

```bash
git add src/paths.rs src/store.rs tests/trash.rs
git commit -m "Move sits to a trash folder and back

Deleting a sit from the dashboard must never erase it. A sit moves to a
trash folder beside the sits, under a unique name, and can be restored
the same way. Only plain session file names are accepted, so a request
can't reach anything outside the two folders.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 8: Serve the dashboard and its API behind a launch token

**Files:**
- Modify: `Cargo.toml` (axum, rust-embed, getrandom, webbrowser; dev: http-body-util, tower)
- Create: `src/open.rs`
- Modify: `src/lib.rs` (adds `open`)
- Test: `tests/open.rs`

**Interfaces:**
- Consumes: `index::refresh` and `Entry.seal` (Task 5); `store::trash`, `restore`, `trashed` (Task 7).
- Produces: `open::CSP: &str`; `open::Asset { bytes: Cow<'static, [u8]>, mime: String }`; `trait open::Assets: Send + Sync { fn get(&self, path: &str) -> Option<Asset>; fn is_empty(&self) -> bool }`; `open::Built` (the web app embedded from `web/dist`); `open::Dashboard { sits, trash, token, port, assets: Box<dyn Assets> }`; `open::router(Arc<Dashboard>) -> axum::Router`; `open::new_token() -> Result<String>` (64 hex characters).

- [ ] **Step 1: Write the failing tests and add the dependencies**

The dependencies come first so the tests can compile far enough to fail on the missing module.

**File:** `Cargo.toml`
```toml
[workspace]
members = ["crates/pulse-core", "crates/pulse-wasm"]

[package]
name = "pilgrim-pulse"
version = "0.1.0"
edition = "2024"
rust-version = "1.99"
license = "MIT"
description = "Record a Polar H10 while you meditate and turn each sit into art and insight."
repository = "https://github.com/walktalkmeditate/pilgrim-pulse"
keywords = ["meditation", "heart-rate", "hrv", "polar", "cli"]
categories = ["command-line-utilities"]

[features]
default = ["audio"]
audio = ["dep:cpal"]

[[bin]]
name = "pulse"
path = "src/main.rs"

[lib]
name = "pulse"
path = "src/lib.rs"

[dependencies]
pilgrim-pulse-core = { path = "crates/pulse-core", version = "0.1.0" }
anyhow = "1"
axum = "0.8"
btleplug = "0.13"
chrono = { version = "0.4", default-features = false, features = ["clock", "std"] }
clap = { version = "4", features = ["derive"] }
cpal = { version = "0.15", optional = true }
crossterm = { version = "0.29", features = ["event-stream"] }
directories = "6"
futures = "0.3"
getrandom = "0.3"
rust-embed = { version = "8", features = ["mime-guess"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["macros", "rt-multi-thread", "sync", "time"] }
toml = "1"
uuid = { version = "1", features = ["v4"] }
webbrowser = "1"

[dev-dependencies]
http-body-util = "0.1"
tempfile = "3"
tokio = { version = "1", features = ["macros", "rt-multi-thread", "sync", "time", "test-util"] }
tower = { version = "0.5", features = ["util"] }

[profile.release]
opt-level = 3
lto = true
codegen-units = 1
strip = true
```

**File:** `tests/open.rs`
```rust
use std::borrow::Cow;
use std::fs;
use std::path::Path;
use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, Response, StatusCode};
use http_body_util::BodyExt;
use pulse::open::{Asset, Assets, CSP, Dashboard, new_token, router};
use pulse::store::save;
use pulse_core::sim::simulated_session;
use serde_json::Value;
use tempfile::{TempDir, tempdir};
use tower::ServiceExt;

const TOKEN: &str = "launch-token";
const HOST: &str = "127.0.0.1:4321";
const NAME: &str = "2026-12-16_0730_breath.pulse.json";

struct Files;

impl Assets for Files {
    fn get(&self, path: &str) -> Option<Asset> {
        let (bytes, mime): (&'static [u8], &str) = match path {
            "index.html" => (b"<!doctype html><title>pulse</title>", "text/html"),
            "pulse_wasm_bg.wasm" => (b"\0asm", "application/wasm"),
            _ => return None,
        };
        Some(Asset {
            bytes: Cow::Borrowed(bytes),
            mime: mime.to_string(),
        })
    }

    fn is_empty(&self) -> bool {
        false
    }
}

fn dashboard(dir: &Path) -> Arc<Dashboard> {
    Arc::new(Dashboard {
        sits: dir.join("sits"),
        trash: dir.join("trash"),
        token: TOKEN.to_string(),
        port: 4321,
        assets: Box::new(Files),
    })
}

fn with_sit() -> (TempDir, Arc<Dashboard>) {
    let dir = tempdir().unwrap();
    let start = "2026-12-16T07:30:00-08:00";
    save(
        &dir.path().join("sits"),
        &simulated_session(1, 120.0, start, start, "breath"),
    )
    .unwrap();
    let served = dashboard(dir.path());
    (dir, served)
}

async fn send(
    served: &Arc<Dashboard>,
    method: &str,
    uri: &str,
    host: Option<&str>,
    token: Option<&str>,
) -> Response<Body> {
    let mut request = Request::builder().method(method).uri(uri);
    if let Some(host) = host {
        request = request.header("host", host);
    }
    if let Some(token) = token {
        request = request.header("x-pulse-token", token);
    }
    router(served.clone())
        .oneshot(request.body(Body::empty()).unwrap())
        .await
        .unwrap()
}

async fn api(served: &Arc<Dashboard>, method: &str, uri: &str) -> Response<Body> {
    send(served, method, uri, Some(HOST), Some(TOKEN)).await
}

async fn json(response: Response<Body>) -> Value {
    serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes()).unwrap()
}

#[tokio::test]
async fn the_api_needs_the_launch_token() {
    let (_dir, served) = with_sit();
    let missing = send(&served, "GET", "/api/sits", Some(HOST), None).await;
    assert_eq!(missing.status(), StatusCode::UNAUTHORIZED);
    let wrong = send(
        &served,
        "GET",
        "/api/sits",
        Some(HOST),
        Some("launch-tokeN"),
    )
    .await;
    assert_eq!(wrong.status(), StatusCode::UNAUTHORIZED);
    let longer = send(
        &served,
        "GET",
        "/api/sits",
        Some(HOST),
        Some("launch-token!"),
    )
    .await;
    assert_eq!(longer.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        api(&served, "GET", "/api/sits").await.status(),
        StatusCode::OK
    );
}

#[tokio::test]
async fn requests_for_any_other_host_are_refused() {
    let (_dir, served) = with_sit();
    for host in [
        Some("evil.example:4321"),
        Some("127.0.0.1:9999"),
        Some("localhost.evil.example:4321"),
        Some("127.0.0.1"),
        None,
    ] {
        for uri in ["/", "/api/sits"] {
            let response = send(&served, "GET", uri, host, Some(TOKEN)).await;
            assert_eq!(response.status(), StatusCode::FORBIDDEN, "{host:?} {uri}");
        }
    }
    for host in ["127.0.0.1:4321", "localhost:4321"] {
        let response = send(&served, "GET", "/api/sits", Some(host), Some(TOKEN)).await;
        assert_eq!(response.status(), StatusCode::OK, "{host}");
    }
}

#[tokio::test]
async fn the_list_carries_each_sits_summary_and_seal() {
    let (_dir, served) = with_sit();
    let listed = json(api(&served, "GET", "/api/sits").await).await;
    assert_eq!(listed["sits"][0]["file"], NAME);
    assert_eq!(listed["sits"][0]["summary"]["practice"], "breath");
    assert!(listed["sits"][0]["seal"]["guides"].is_array());
    assert_eq!(listed["problems"], serde_json::json!([]));
}

#[tokio::test]
async fn a_sit_is_served_only_by_a_name_in_the_list() {
    let (dir, served) = with_sit();
    fs::write(dir.path().join("outside.pulse.json"), b"{}").unwrap();
    let response = api(&served, "GET", &format!("/api/sits/{NAME}")).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["content-type"], "application/json");
    let body = response.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(
        body.as_ref(),
        fs::read(dir.path().join("sits").join(NAME)).unwrap()
    );
    for uri in [
        "/api/sits/..%2Foutside.pulse.json",
        "/api/sits/%2e%2e",
        "/api/sits/missing.pulse.json",
        "/api/sits/a%5Cb.pulse.json",
        "/api/sits/index.json",
    ] {
        assert_eq!(
            api(&served, "GET", uri).await.status(),
            StatusCode::NOT_FOUND,
            "{uri}"
        );
    }
}

#[tokio::test]
async fn a_sit_moves_to_the_trash_and_back() {
    let (dir, served) = with_sit();
    let trashed = api(&served, "POST", &format!("/api/sits/{NAME}/trash")).await;
    assert_eq!(trashed.status(), StatusCode::OK);
    assert_eq!(json(trashed).await["trashed"], NAME);
    assert!(dir.path().join("trash").join(NAME).is_file());
    let listed = json(api(&served, "GET", "/api/sits").await).await;
    assert_eq!(listed["sits"], serde_json::json!([]));
    let restored = api(&served, "POST", &format!("/api/trash/{NAME}/restore")).await;
    assert_eq!(restored.status(), StatusCode::OK);
    assert_eq!(json(restored).await["restored"], NAME);
    assert!(dir.path().join("sits").join(NAME).is_file());
}

#[tokio::test]
async fn only_listed_names_can_be_trashed_or_restored() {
    let (dir, served) = with_sit();
    fs::write(dir.path().join("outside.pulse.json"), b"{}").unwrap();
    for uri in [
        "/api/sits/missing.pulse.json/trash",
        "/api/sits/..%2Foutside.pulse.json/trash",
        "/api/trash/..%2Foutside.pulse.json/restore",
        &format!("/api/trash/{NAME}/restore"),
    ] {
        assert_eq!(
            api(&served, "POST", uri).await.status(),
            StatusCode::NOT_FOUND,
            "{uri}"
        );
    }
    assert!(dir.path().join("outside.pulse.json").is_file());
    assert!(dir.path().join("sits").join(NAME).is_file());
}

#[tokio::test]
async fn every_response_is_locked_down_and_grants_no_cross_site_access() {
    let (_dir, served) = with_sit();
    for (uri, token) in [("/", None), ("/api/sits", Some(TOKEN)), ("/api/sits", None)] {
        let response = send(&served, "GET", uri, Some(HOST), token).await;
        let headers = response.headers();
        assert_eq!(headers["content-security-policy"], CSP, "{uri}");
        assert_eq!(headers["x-content-type-options"], "nosniff");
        assert_eq!(headers["referrer-policy"], "no-referrer");
        assert!(
            headers
                .keys()
                .all(|name| !name.as_str().starts_with("access-control-")),
            "{uri}"
        );
    }
    let listed = api(&served, "GET", "/api/sits").await;
    assert_eq!(listed.headers()["cache-control"], "no-store");
    let preflight = send(&served, "OPTIONS", "/api/sits", Some(HOST), None).await;
    assert!(!preflight.status().is_success());
}

#[tokio::test]
async fn the_app_is_served_from_its_built_files() {
    let (_dir, served) = with_sit();
    let page = send(&served, "GET", "/", Some(HOST), None).await;
    assert_eq!(page.status(), StatusCode::OK);
    assert_eq!(page.headers()["content-type"], "text/html");
    let wasm = send(&served, "GET", "/pulse_wasm_bg.wasm", Some(HOST), None).await;
    assert_eq!(wasm.headers()["content-type"], "application/wasm");
    let missing = send(&served, "GET", "/missing.js", Some(HOST), None).await;
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    let posted = send(&served, "POST", "/", Some(HOST), None).await;
    assert_eq!(posted.status(), StatusCode::NOT_FOUND);
}

#[test]
fn each_launch_gets_a_fresh_256_bit_token() {
    let (a, b) = (new_token().unwrap(), new_token().unwrap());
    assert_eq!(a.len(), 64);
    assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
    assert_ne!(a, b);
}

#[tokio::test]
async fn a_file_copied_in_by_hand_opens_and_moves_like_any_other() {
    let (dir, served) = with_sit();
    let copy = "2026-12-16_0730_breath copy #2.pulse.json";
    fs::copy(
        dir.path().join("sits").join(NAME),
        dir.path().join("sits").join(copy),
    )
    .unwrap();
    let escaped = "2026-12-16_0730_breath%20copy%20%232.pulse.json";
    let opened = api(&served, "GET", &format!("/api/sits/{escaped}")).await;
    assert_eq!(opened.status(), StatusCode::OK);
    let trashed = api(&served, "POST", &format!("/api/sits/{escaped}/trash")).await;
    assert_eq!(json(trashed).await["trashed"], copy);
    let restored = api(&served, "POST", &format!("/api/trash/{escaped}/restore")).await;
    assert_eq!(json(restored).await["restored"], copy);
}

#[tokio::test]
async fn a_sits_folder_that_cannot_be_read_is_explained() {
    let dir = tempdir().unwrap();
    fs::write(dir.path().join("sits"), b"not a folder").unwrap();
    let served = dashboard(dir.path());
    let response = api(&served, "GET", "/api/sits").await;
    assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let said = json(response).await;
    assert!(
        said["error"].as_str().unwrap().contains("couldn't list"),
        "{said}"
    );
}

#[tokio::test]
async fn deleting_twice_moves_the_sit_once() {
    let (dir, served) = with_sit();
    let first = api(&served, "POST", &format!("/api/sits/{NAME}/trash")).await;
    assert_eq!(first.status(), StatusCode::OK);
    let second = api(&served, "POST", &format!("/api/sits/{NAME}/trash")).await;
    assert_eq!(second.status(), StatusCode::NOT_FOUND);
    assert_eq!(fs::read_dir(dir.path().join("trash")).unwrap().count(), 1);
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test open`
Expected: FAIL to compile: `unresolved import pulse::open`.

- [ ] **Step 3: Implement**

The guard checks the Host on every request and the token on every `/api/` request, then locks every response down. Handlers accept only names already in the listing (sits) or already in the trash (restore).

**File:** `src/open.rs`
```rust
//! The dashboard behind `pulse open`: the web app built into the binary and a
//! small API over the sits folder, for 127.0.0.1 only. Every request must name
//! this server's own host and port, and every API call must carry the token
//! printed at launch.

use std::borrow::Cow;
use std::path::PathBuf;
use std::sync::Arc;

use anyhow::{Context, Result};
use axum::Router;
use axum::body::Body;
use axum::extract::{Path as UrlPath, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use pulse_core::analysis::summary::Summary;
use pulse_core::seal::Seal;
use serde::Serialize;
use serde_json::json;

use crate::index;
use crate::store;

pub const CSP: &str = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; \
style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; \
connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
pub const TOKEN_HEADER: &str = "x-pulse-token";

pub struct Asset {
    pub bytes: Cow<'static, [u8]>,
    pub mime: String,
}

pub trait Assets: Send + Sync {
    fn get(&self, path: &str) -> Option<Asset>;
    fn is_empty(&self) -> bool;
}

#[derive(rust_embed::Embed)]
#[folder = "web/dist/"]
#[allow_missing = true]
struct Dist;

/// The web app as built into this binary from `web/dist`.
pub struct Built;

impl Assets for Built {
    fn get(&self, path: &str) -> Option<Asset> {
        Dist::get(path).map(|file| Asset {
            mime: file.metadata.mimetype().to_string(),
            bytes: file.data,
        })
    }

    fn is_empty(&self) -> bool {
        Dist::iter().next().is_none()
    }
}

pub struct Dashboard {
    pub sits: PathBuf,
    pub trash: PathBuf,
    pub token: String,
    pub port: u16,
    pub assets: Box<dyn Assets>,
}

impl Dashboard {
    fn serves(&self, host: &str) -> bool {
        host == format!("127.0.0.1:{}", self.port) || host == format!("localhost:{}", self.port)
    }

    fn admits(&self, headers: &HeaderMap) -> bool {
        headers
            .get(TOKEN_HEADER)
            .is_some_and(|token| same(token.as_bytes(), self.token.as_bytes()))
    }
}

pub fn new_token() -> Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|err| anyhow::anyhow!("couldn't make a token: {err}"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn router(dashboard: Arc<Dashboard>) -> Router {
    Router::new()
        .route("/api/sits", get(list))
        .route("/api/sits/{file}", get(sit))
        .route("/api/sits/{file}/trash", post(trash))
        .route("/api/trash/{name}/restore", post(restore))
        .fallback(asset)
        .layer(middleware::from_fn_with_state(dashboard.clone(), guard))
        .with_state(dashboard)
}

async fn guard(State(dashboard): State<Arc<Dashboard>>, request: Request, next: Next) -> Response {
    let api = request.uri().path().starts_with("/api/");
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|host| host.to_str().ok());
    let response = if !host.is_some_and(|host| dashboard.serves(host)) {
        problem(StatusCode::FORBIDDEN, "this address isn't served here")
    } else if api && !dashboard.admits(request.headers()) {
        problem(
            StatusCode::UNAUTHORIZED,
            "this page's key no longer works. Run `pulse open` again.",
        )
    } else {
        next.run(request).await
    };
    locked_down(response, api)
}

fn locked_down(mut response: Response, api: bool) -> Response {
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(CSP),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    if api {
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    response
}

#[derive(Serialize)]
struct Listed<'a> {
    sits: Vec<ListedSit<'a>>,
    problems: &'a [String],
}

#[derive(Serialize)]
struct ListedSit<'a> {
    file: &'a str,
    summary: &'a Summary,
    seal: &'a Seal,
}

async fn list(State(dashboard): State<Arc<Dashboard>>) -> Response {
    match index::refresh(&dashboard.sits) {
        Ok(listing) => axum::Json(Listed {
            sits: listing
                .entries
                .iter()
                .map(|entry| ListedSit {
                    file: &entry.file,
                    summary: &entry.summary,
                    seal: &entry.seal,
                })
                .collect(),
            problems: &listing.problems,
        })
        .into_response(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn sit(State(dashboard): State<Arc<Dashboard>>, UrlPath(file): UrlPath<String>) -> Response {
    match listed(&dashboard, &file) {
        Ok(true) => match std::fs::read(dashboard.sits.join(&file))
            .with_context(|| format!("couldn't read {file}"))
        {
            Ok(bytes) => ([(header::CONTENT_TYPE, "application/json")], bytes).into_response(),
            Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        },
        Ok(false) => not_found(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn trash(
    State(dashboard): State<Arc<Dashboard>>,
    UrlPath(file): UrlPath<String>,
) -> Response {
    match listed(&dashboard, &file) {
        Ok(true) => match store::trash(&dashboard.sits, &dashboard.trash, &file) {
            Ok(name) => axum::Json(json!({ "trashed": name })).into_response(),
            Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        },
        Ok(false) => not_found(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn restore(
    State(dashboard): State<Arc<Dashboard>>,
    UrlPath(name): UrlPath<String>,
) -> Response {
    let in_trash = match store::trashed(&dashboard.trash) {
        Ok(names) => names.contains(&name),
        Err(err) => return problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    };
    if !in_trash {
        return not_found();
    }
    match store::restore(&dashboard.trash, &dashboard.sits, &name) {
        Ok(file) => axum::Json(json!({ "restored": file })).into_response(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn asset(State(dashboard): State<Arc<Dashboard>>, method: Method, uri: Uri) -> Response {
    if method != Method::GET {
        return not_found();
    }
    let path = match uri.path().trim_start_matches('/') {
        "" => "index.html",
        path => path,
    };
    match dashboard.assets.get(path) {
        Some(asset) => (
            [(header::CONTENT_TYPE, asset.mime)],
            Body::from(asset.bytes.into_owned()),
        )
            .into_response(),
        None => not_found(),
    }
}

fn listed(dashboard: &Dashboard, file: &str) -> Result<bool> {
    let listing = index::refresh(&dashboard.sits)?;
    Ok(listing.entries.iter().any(|entry| entry.file == file))
}

fn not_found() -> Response {
    problem(StatusCode::NOT_FOUND, "not here")
}

fn problem(status: StatusCode, message: &str) -> Response {
    (status, axum::Json(json!({ "error": message }))).into_response()
}

fn same(given: &[u8], expected: &[u8]) -> bool {
    given.len() == expected.len()
        && given
            .iter()
            .zip(expected)
            .fold(0u8, |differs, (a, b)| differs | (a ^ b))
            == 0
}
```

**File:** `src/lib.rs`
```rust
#[cfg(feature = "audio")]
pub mod audio;
pub mod beat;
pub mod bell;
pub mod ble;
pub mod canvas;
pub mod cli;
pub mod commands;
pub mod config;
pub mod corona;
pub mod darkroom;
pub mod device;
pub mod diagnostics;
pub mod help;
pub mod index;
pub mod journal;
pub mod keys;
pub mod note;
pub mod open;
pub mod painter;
pub mod paths;
pub mod report;
pub mod simulated;
pub mod sit;
pub mod store;
pub mod term;
pub mod wall;

pub async fn run(cli: cli::Cli) -> anyhow::Result<()> {
    match cli.command {
        cli::Command::Sit(args) => commands::sit(args).await,
        cli::Command::Devices => commands::devices().await,
        cli::Command::Summary(args) => commands::summary(args),
        cli::Command::Wall(args) => commands::wall(args),
    }
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test --test open`
Expected: `12 passed`.

Then prove the two security tests can fail: temporarily make `Dashboard::serves` return `true` for any non-empty host and run again (Expected: `requests_for_any_other_host_are_refused` FAILS); restore it; temporarily make the guard skip the token check and run again (Expected: `the_api_needs_the_launch_token` FAILS); restore it and run once more (Expected: `12 passed`).

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: all pass, clippy exit 0.

```bash
git add Cargo.toml Cargo.lock src/open.rs src/lib.rs tests/open.rs
git commit -m "Serve the dashboard and its API behind a launch token

pulse open exposes health data over HTTP, so every request must name
this server's own address and port, which blocks DNS rebinding, and
every API call must carry the token printed at launch. Responses carry a
strict content policy and no CORS headers. The API lists sits with
their seals, serves a listed sit's file, and moves sits to the trash
and back; names outside the listing are never touched.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 9: Add pulse open

**Files:**
- Modify: `Cargo.toml` (tokio `net`, `signal`; tests add `io-util`)
- Modify: `src/index.rs` (`pending`)
- Modify: `src/open.rs` (`Browser`, `Started`, `start`, `serve`)
- Modify: `src/cli.rs` (`Command::Open(OpenArgs { simulated, no_browser })`)
- Modify: `src/commands.rs` (`open`; a saved sit points to `pulse open`)
- Modify: `src/report.rs` (`after_save`)
- Modify: `src/lib.rs` (dispatch)
- Test: `tests/open_launch.rs`, `tests/index.rs`, `tests/report.rs`

**Interfaces:**
- Consumes: `open::router`, `Dashboard`, `Assets`, `Built`, `new_token` (Task 8); `Layout.trash` (Task 7).
- Produces: `index::pending(sits_dir) -> Result<usize>`; `open::Browser<'a> = &'a dyn Fn(&str) -> io::Result<()>`; `open::Started { url: String, port: u16, .. }`; `open::start(sits, trash, Box<dyn Assets>, &mut dyn Write, Option<Browser>) -> Result<Started>`; `open::serve(Started, shutdown: impl Future<Output = ()> + Send + 'static) -> Result<()>`; `report::after_save(simulated: bool) -> String`; `pulse open [--simulated] [--no-browser]`.

- [ ] **Step 1: Write the failing tests**

**File:** `Cargo.toml`
```toml
[workspace]
members = ["crates/pulse-core", "crates/pulse-wasm"]

[package]
name = "pilgrim-pulse"
version = "0.1.0"
edition = "2024"
rust-version = "1.99"
license = "MIT"
description = "Record a Polar H10 while you meditate and turn each sit into art and insight."
repository = "https://github.com/walktalkmeditate/pilgrim-pulse"
keywords = ["meditation", "heart-rate", "hrv", "polar", "cli"]
categories = ["command-line-utilities"]

[features]
default = ["audio"]
audio = ["dep:cpal"]

[[bin]]
name = "pulse"
path = "src/main.rs"

[lib]
name = "pulse"
path = "src/lib.rs"

[dependencies]
pilgrim-pulse-core = { path = "crates/pulse-core", version = "0.1.0" }
anyhow = "1"
axum = "0.8"
btleplug = "0.13"
chrono = { version = "0.4", default-features = false, features = ["clock", "std"] }
clap = { version = "4", features = ["derive"] }
cpal = { version = "0.15", optional = true }
crossterm = { version = "0.29", features = ["event-stream"] }
directories = "6"
futures = "0.3"
getrandom = "0.3"
rust-embed = { version = "8", features = ["mime-guess"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["macros", "net", "rt-multi-thread", "signal", "sync", "time"] }
toml = "1"
uuid = { version = "1", features = ["v4"] }
webbrowser = "1"

[dev-dependencies]
http-body-util = "0.1"
tempfile = "3"
tokio = { version = "1", features = ["io-util", "macros", "net", "rt-multi-thread", "signal", "sync", "time", "test-util"] }
tower = { version = "0.5", features = ["util"] }

[profile.release]
opt-level = 3
lto = true
codegen-units = 1
strip = true
```

**File:** `tests/open_launch.rs`
```rust
use std::borrow::Cow;
use std::io;
use std::path::Path;
use std::sync::{Arc, Mutex};

use clap::Parser;
use pulse::cli::{Cli, Command};
use pulse::open::{Asset, Assets, serve, start};
use pulse::store::save;
use pulse_core::sim::simulated_session;
use tempfile::tempdir;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::oneshot;

struct Files(bool);

impl Assets for Files {
    fn get(&self, path: &str) -> Option<Asset> {
        (self.0 && path == "index.html").then(|| Asset {
            bytes: Cow::Borrowed(b"<!doctype html>"),
            mime: "text/html".to_string(),
        })
    }

    fn is_empty(&self) -> bool {
        !self.0
    }
}

fn save_sits(sits: &Path, count: u64) {
    for day in 1..=count {
        let start = format!("2026-12-{day:02}T07:30:00-08:00");
        save(
            sits,
            &simulated_session(day, 60.0, &start, &start, "breath"),
        )
        .unwrap();
    }
}

fn token_of(url: &str) -> &str {
    url.split("#token=").nth(1).unwrap()
}

async fn get(port: u16, path: &str, token: Option<&str>) -> String {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let token = token.map_or(String::new(), |t| format!("x-pulse-token: {t}\r\n"));
    let request = format!(
        "GET {path} HTTP/1.1\r\nhost: 127.0.0.1:{port}\r\n{token}connection: close\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut response = String::new();
    stream.read_to_string(&mut response).await.unwrap();
    response
}

#[tokio::test]
async fn the_dashboard_answers_at_the_printed_address_with_its_token() {
    let dir = tempdir().unwrap();
    save_sits(&dir.path().join("sits"), 1);
    let mut out = Vec::new();
    let started = start(
        &dir.path().join("sits"),
        &dir.path().join("trash"),
        Box::new(Files(true)),
        &mut out,
        None,
    )
    .await
    .unwrap();
    let printed = String::from_utf8(out).unwrap();
    assert!(printed.contains(&format!(
        "pulse is open at {} · ctrl-c to close",
        started.url
    )));
    assert!(
        started
            .url
            .starts_with(&format!("http://127.0.0.1:{}/#token=", started.port))
    );
    let port = started.port;
    let token = token_of(&started.url).to_string();
    let (stop, stopped) = oneshot::channel::<()>();
    let server = tokio::spawn(serve(started, async {
        stopped.await.ok();
    }));
    let listed = get(port, "/api/sits", Some(&token)).await;
    assert!(listed.starts_with("HTTP/1.1 200"), "{listed}");
    assert!(listed.contains("2026-12-01_0730_breath.pulse.json"));
    let refused = get(port, "/api/sits", None).await;
    assert!(refused.starts_with("HTTP/1.1 401"), "{refused}");
    stop.send(()).unwrap();
    server.await.unwrap().unwrap();
}

#[tokio::test]
async fn the_browser_opens_at_the_printed_address() {
    let dir = tempdir().unwrap();
    let opened = Arc::new(Mutex::new(Vec::<String>::new()));
    let record = {
        let opened = opened.clone();
        move |url: &str| -> io::Result<()> {
            opened.lock().unwrap().push(url.to_string());
            Ok(())
        }
    };
    let mut out = Vec::new();
    let started = start(
        &dir.path().join("sits"),
        &dir.path().join("trash"),
        Box::new(Files(true)),
        &mut out,
        Some(&record),
    )
    .await
    .unwrap();
    assert_eq!(*opened.lock().unwrap(), vec![started.url.clone()]);
}

#[tokio::test]
async fn a_browser_that_wont_open_leaves_the_address_to_open_by_hand() {
    let dir = tempdir().unwrap();
    let fail = |_: &str| -> io::Result<()> { Err(io::Error::other("no browser")) };
    let mut out = Vec::new();
    start(
        &dir.path().join("sits"),
        &dir.path().join("trash"),
        Box::new(Files(true)),
        &mut out,
        Some(&fail),
    )
    .await
    .unwrap();
    let printed = String::from_utf8(out).unwrap();
    assert!(printed.ends_with("couldn't open a browser; open the address above\n"));
}

#[tokio::test]
async fn many_new_sits_are_announced_while_they_are_read() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    save_sits(&sits, 6);
    let mut out = Vec::new();
    start(
        &sits,
        &dir.path().join("trash"),
        Box::new(Files(true)),
        &mut out,
        None,
    )
    .await
    .unwrap();
    assert!(
        String::from_utf8(out)
            .unwrap()
            .starts_with("reading 6 sits…\n")
    );
    let mut again = Vec::new();
    start(
        &sits,
        &dir.path().join("trash"),
        Box::new(Files(true)),
        &mut again,
        None,
    )
    .await
    .unwrap();
    assert!(!String::from_utf8(again).unwrap().contains("reading"));
}

#[tokio::test]
async fn a_build_without_the_dashboard_says_how_to_build_it() {
    let dir = tempdir().unwrap();
    let mut out = Vec::new();
    let err = start(
        &dir.path().join("sits"),
        &dir.path().join("trash"),
        Box::new(Files(false)),
        &mut out,
        None,
    )
    .await
    .err()
    .unwrap();
    assert_eq!(
        err.to_string(),
        "this pulse was built without its dashboard. Build it with `npm run build` in web/, then rebuild pulse."
    );
}

#[test]
fn open_is_a_command() {
    let cli = Cli::try_parse_from(["pulse", "open", "--simulated", "--no-browser"]).unwrap();
    let Command::Open(args) = cli.command else {
        panic!("expected pulse open");
    };
    assert!(args.simulated && args.no_browser);
}
```

**File:** `tests/index.rs`
```rust
use std::fs;
use std::path::{Path, PathBuf};

use pulse::index::{INDEX_FILE, Index, find_sit, pending, refresh};
use pulse::store;
use pulse_core::analysis::analyze;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::Session;
use pulse_core::sim::simulated_session;
use tempfile::tempdir;

fn save_sit(dir: &Path, seed: u64, started_at: &str) -> PathBuf {
    store::save(
        dir,
        &simulated_session(seed, 120.0, started_at, started_at, "breath"),
    )
    .unwrap()
}

fn read_index(dir: &Path) -> Index {
    serde_json::from_slice(&fs::read(dir.join(INDEX_FILE)).unwrap()).unwrap()
}

fn write_index(dir: &Path, index: &Index) {
    fs::write(dir.join(INDEX_FILE), serde_json::to_vec(index).unwrap()).unwrap();
}

#[test]
fn a_missing_folder_lists_nothing_and_writes_nothing() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let listing = refresh(&sits).unwrap();
    assert!(listing.entries.is_empty());
    assert!(!sits.exists());
}

#[test]
fn new_sits_are_analyzed_and_listed_newest_first() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let files: Vec<&str> = listing.entries.iter().map(|e| e.file.as_str()).collect();
    assert_eq!(
        files,
        vec![
            "2026-12-16_0730_breath.pulse.json",
            "2026-12-15_0730_breath.pulse.json"
        ]
    );
    assert_eq!(read_index(dir.path()).sits.len(), 2);
}

#[test]
fn unchanged_sits_come_from_the_index() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut index = read_index(dir.path());
    index.sits[0].summary.practice = "from the cache".into();
    write_index(dir.path(), &index);
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].summary.practice, "from the cache");
}

#[test]
fn a_changed_file_is_analyzed_again() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut index = read_index(dir.path());
    index.sits[0].summary.practice = "stale".into();
    write_index(dir.path(), &index);
    let longer = simulated_session(1, 180.0, "2026-12-16T07:30:00-08:00", "x", "breath");
    fs::write(&path, longer.to_json().unwrap()).unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].summary.practice, "breath");
    assert_eq!(listing.entries[0].summary.duration_secs, 180.0);
}

#[test]
fn an_index_from_another_analysis_version_is_rebuilt() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut index = read_index(dir.path());
    index.analysis_version = 0;
    index.sits[0].summary.practice = "old analysis".into();
    write_index(dir.path(), &index);
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].summary.practice, "breath");
}

#[test]
fn deleted_sits_leave_the_index() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    fs::remove_file(path).unwrap();
    assert!(refresh(dir.path()).unwrap().entries.is_empty());
    assert!(read_index(dir.path()).sits.is_empty());
}

#[test]
fn an_unreadable_sit_is_reported_and_the_rest_still_list() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    fs::write(
        dir.path().join("2026-12-17_0730_broken.pulse.json"),
        "not json",
    )
    .unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries.len(), 1);
    assert_eq!(listing.problems.len(), 1);
    assert!(listing.problems[0].starts_with("2026-12-17_0730_broken.pulse.json: "));
}

#[test]
fn sits_can_be_found_by_last_name_or_path() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    let newest = save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(find_sit("last", dir.path(), &listing).unwrap(), newest);
    assert_eq!(
        find_sit("2026-12-16_0730_breath", dir.path(), &listing).unwrap(),
        newest
    );
    assert_eq!(
        find_sit(newest.to_str().unwrap(), dir.path(), &listing).unwrap(),
        newest
    );
    assert!(find_sit("nope", dir.path(), &listing).is_err());
}

#[test]
fn last_with_no_sits_says_so() {
    let dir = tempdir().unwrap();
    let listing = refresh(dir.path()).unwrap();
    let err = find_sit("last", dir.path(), &listing).unwrap_err();
    assert!(err.to_string().contains("no sits yet"));
}

#[test]
fn every_entry_carries_the_seal_its_session_draws() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 3, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let session = Session::from_json(&fs::read(path).unwrap()).unwrap();
    let drawn = Seal::build(&SealInput::from_analysis(&session, &analyze(&session)));
    assert_eq!(listing.entries[0].seal, drawn);
    assert_eq!(read_index(dir.path()).sits[0].seal, drawn);
}

#[test]
fn an_index_from_before_seals_is_rebuilt_with_them() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut old: serde_json::Value =
        serde_json::from_slice(&fs::read(dir.path().join(INDEX_FILE)).unwrap()).unwrap();
    old["analysisVersion"] = 1.into();
    for sit in old["sits"].as_array_mut().unwrap() {
        sit.as_object_mut().unwrap().remove("seal");
    }
    fs::write(dir.path().join(INDEX_FILE), old.to_string()).unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert!(!listing.entries[0].seal.marks.is_empty());
    assert_eq!(read_index(dir.path()).analysis_version, 2);
}

#[test]
fn pending_counts_the_sits_a_refresh_will_read() {
    let dir = tempdir().unwrap();
    assert_eq!(pending(&dir.path().join("missing")).unwrap(), 0);
    let path = save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    assert_eq!(pending(dir.path()).unwrap(), 2);
    refresh(dir.path()).unwrap();
    assert_eq!(pending(dir.path()).unwrap(), 0);
    let longer = simulated_session(1, 180.0, "2026-12-15T07:30:00-08:00", "x", "breath");
    fs::write(&path, longer.to_json().unwrap()).unwrap();
    assert_eq!(pending(dir.path()).unwrap(), 1);
}
```

**File:** `tests/report.rs`
```rust
use pulse::report::{after_save, clock, details, list_line};
use pulse_core::analysis::summary::{ANALYSIS_VERSION, Measure, Measures, Summary};
use pulse_core::sim::simulated_session;

fn measures() -> Measures {
    Measures {
        mean_heart_rate: Measure::Measured(64.2),
        plateau_heart_rate: Measure::Measured(60.4),
        rmssd_ms: Measure::Measured(48.3),
        sdnn_ms: Measure::Measured(61.7),
        breath_rate: Measure::Measured(6.84),
        swing_bpm: Measure::Measured(9.2),
        settling_secs: Measure::Measured(330.0),
        movement_count: 2,
        corrected_percent: 1.23,
        low_signal_secs: 0.0,
        in_step_count: 3,
        in_step_secs: 250.0,
    }
}

fn summary(measures: Measures) -> Summary {
    Summary {
        analysis_version: ANALYSIS_VERSION,
        started_at: "2026-12-16T07:30:00-08:00".into(),
        practice: "metta".into(),
        duration_secs: 1200.0,
        measures,
    }
}

#[test]
fn clocks_read_as_minutes_or_hours() {
    assert_eq!(clock(330.0), "5:30");
    assert_eq!(clock(59.6), "1:00");
    assert_eq!(clock(3725.0), "1:02:05");
}

#[test]
fn a_list_line_shows_when_what_and_the_key_measures() {
    assert_eq!(
        list_line(&summary(measures())),
        "2026-12-16 07:30  metta         20 min  settled 5:30  6.8 breaths/min  swing 9 bpm"
    );
}

#[test]
fn missing_measures_say_so_in_plain_words() {
    let mut m = measures();
    m.settling_secs = Measure::NoSettlingPoint;
    m.breath_rate = Measure::NoBreathData;
    m.swing_bpm = Measure::NoBreathData;
    assert_eq!(
        list_line(&summary(m)),
        "2026-12-16 07:30  metta         20 min  no settling point  no breath data"
    );
}

#[test]
fn details_explain_each_measure() {
    let mut session = simulated_session(1, 60.0, "2026-12-16T07:30:00-08:00", "x", "metta");
    session.note = Some("restless first ten minutes".into());
    let lines = details(&session, &summary(measures()));
    assert_eq!(
        lines[0],
        "metta · Wednesday 16 December 2026, 7:30 am · 20 min"
    );
    assert_eq!(lines[1], "\"restless first ten minutes\"");
    assert_eq!(lines[2], "");
    assert_eq!(
        lines[3],
        "heart rate        64 bpm on average, settling to 60"
    );
    assert_eq!(
        lines[4],
        "settling time     5:30   when your heart rate came within 3 bpm of where it settled"
    );
    assert_eq!(
        lines[7],
        "in step           3 stretches, 4:10 in total   breaths where heart and breath moved together"
    );
    assert_eq!(lines[10], "movement          2 moments");
    assert_eq!(
        lines[11],
        "signal            1.2% of beats corrected; no low-signal stretches"
    );
}

#[test]
fn details_never_print_a_missing_measure_as_a_number() {
    let session = simulated_session(1, 60.0, "2026-12-16T07:30:00-08:00", "x", "metta");
    let mut m = measures();
    m.breath_rate = Measure::NoBreathData;
    m.swing_bpm = Measure::NoBreathData;
    m.rmssd_ms = Measure::TooShort;
    m.settling_secs = Measure::TooShort;
    let lines = details(&session, &summary(m)).join("\n");
    assert!(
        lines.contains("settling time     too short to say   needs a sit of at least 5 minutes")
    );
    assert!(lines.contains("breathing         no breath data"));
    assert!(lines.contains("HRV (RMSSD)       too short to say"));
    assert!(lines.contains("movement          no movement data"));
}

#[test]
fn a_saved_sit_points_to_pulse_open() {
    assert_eq!(after_save(false), "look at it with `pulse open`");
    assert_eq!(after_save(true), "look at it with `pulse open --simulated`");
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test open_launch --test index --test report`
Expected: FAIL to compile: `unresolved import pulse::index::pending`, `unresolved imports pulse::open::serve, pulse::open::start`, `no variant … named Open found for enum pulse::cli::Command`, `unresolved import pulse::report::after_save`.

- [ ] **Step 3: Implement**

**File:** `src/index.rs`
```rust
//! The summary cache in the sits folder: each sit's summary and seal, so lists
//! and the seal wall never reopen session files. It's rebuilt from the session
//! files whenever it's missing, stale, or from an older analysis version.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use anyhow::{Context, Result, bail};
use pulse_core::analysis::summary::{ANALYSIS_VERSION, Summary};
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::Session;
use serde::{Deserialize, Serialize};

pub const INDEX_FILE: &str = "index.json";
pub const SESSION_SUFFIX: &str = ".pulse.json";

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Index {
    pub analysis_version: u32,
    pub sits: Vec<Entry>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub file: String,
    pub size: u64,
    pub modified_secs: u64,
    pub summary: Summary,
    pub seal: Seal,
}

#[derive(Debug, Default)]
pub struct Listing {
    pub entries: Vec<Entry>,
    pub problems: Vec<String>,
}

pub fn refresh(sits_dir: &Path) -> Result<Listing> {
    let Some(files) = session_files(sits_dir)? else {
        return Ok(Listing::default());
    };
    let index_path = sits_dir.join(INDEX_FILE);
    let previous = read_index(&index_path);
    let mut listing = Listing::default();
    for (file, size, modified_secs) in files {
        if let Some(entry) = cached(&previous, &file, size, modified_secs) {
            listing.entries.push(entry.clone());
            continue;
        }
        match summarize_file(&sits_dir.join(&file)) {
            Ok((summary, seal)) => listing.entries.push(Entry {
                file,
                size,
                modified_secs,
                summary,
                seal,
            }),
            Err(err) => listing.problems.push(format!("{file}: {err:#}")),
        }
    }
    listing.entries.sort_by(|a, b| b.file.cmp(&a.file));
    write_index(
        &index_path,
        &Index {
            analysis_version: ANALYSIS_VERSION,
            sits: listing.entries.clone(),
        },
    )?;
    Ok(listing)
}

/// How many sits the next refresh will have to read and analyze.
pub fn pending(sits_dir: &Path) -> Result<usize> {
    let Some(files) = session_files(sits_dir)? else {
        return Ok(0);
    };
    let previous = read_index(&sits_dir.join(INDEX_FILE));
    Ok(files
        .iter()
        .filter(|(file, size, modified_secs)| {
            cached(&previous, file, *size, *modified_secs).is_none()
        })
        .count())
}

fn cached<'a>(index: &'a Index, file: &str, size: u64, modified_secs: u64) -> Option<&'a Entry> {
    index
        .sits
        .iter()
        .find(|e| e.file == file && e.size == size && e.modified_secs == modified_secs)
}

pub fn find_sit(which: &str, sits_dir: &Path, listing: &Listing) -> Result<PathBuf> {
    if which == "last" {
        return listing
            .entries
            .first()
            .map(|entry| sits_dir.join(&entry.file))
            .context("no sits yet. record one with `pulse sit`.");
    }
    let candidates = [
        PathBuf::from(which),
        sits_dir.join(which),
        sits_dir.join(format!("{which}{SESSION_SUFFIX}")),
    ];
    match candidates.into_iter().find(|path| path.is_file()) {
        Some(path) => Ok(path),
        None => bail!(
            "couldn't find a sit called {which:?} in {}",
            sits_dir.display()
        ),
    }
}

fn summarize_file(path: &Path) -> Result<(Summary, Seal)> {
    let bytes = fs::read(path).with_context(|| format!("couldn't read {}", path.display()))?;
    let session = Session::from_json(&bytes)?;
    let analysis = analyze(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let summary = Summary::new(&session, analysis.measures, session_duration(&session));
    Ok((summary, seal))
}

fn session_files(dir: &Path) -> Result<Option<Vec<(String, u64, u64)>>> {
    let listing = match fs::read_dir(dir) {
        Ok(listing) => listing,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(err).with_context(|| format!("couldn't list {}", dir.display())),
    };
    let mut files = Vec::new();
    for entry in listing {
        let entry = entry.with_context(|| format!("couldn't list {}", dir.display()))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || !name.ends_with(SESSION_SUFFIX) {
            continue;
        }
        let meta = entry
            .metadata()
            .with_context(|| format!("couldn't inspect {name}"))?;
        let modified_secs = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_secs());
        files.push((name, meta.len(), modified_secs));
    }
    files.sort();
    Ok(Some(files))
}

fn read_index(path: &Path) -> Index {
    fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Index>(&bytes).ok())
        .filter(|index| index.analysis_version == ANALYSIS_VERSION)
        .unwrap_or_default()
}

fn write_index(path: &Path, index: &Index) -> Result<()> {
    let temp = path.with_file_name(format!(".{INDEX_FILE}.tmp"));
    let bytes = serde_json::to_vec(index).context("couldn't serialize the summary index")?;
    fs::write(&temp, bytes).with_context(|| format!("couldn't write {}", temp.display()))?;
    fs::rename(&temp, path).with_context(|| format!("couldn't replace {}", path.display()))
}
```

**File:** `src/open.rs`
```rust
//! The dashboard behind `pulse open`: the web app built into the binary and a
//! small API over the sits folder, for 127.0.0.1 only. Every request must name
//! this server's own host and port, and every API call must carry the token
//! printed at launch.

use std::borrow::Cow;
use std::future::Future;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::{Context, Result, bail};
use axum::Router;
use axum::body::Body;
use axum::extract::{Path as UrlPath, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use pulse_core::analysis::summary::Summary;
use pulse_core::seal::Seal;
use serde::Serialize;
use serde_json::json;
use tokio::net::TcpListener;

use crate::index;
use crate::store;

pub const CSP: &str = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; \
style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; \
connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
pub const TOKEN_HEADER: &str = "x-pulse-token";
const ANNOUNCE_OVER: usize = 5;
const NO_DASHBOARD: &str = "this pulse was built without its dashboard. \
Build it with `npm run build` in web/, then rebuild pulse.";

pub struct Asset {
    pub bytes: Cow<'static, [u8]>,
    pub mime: String,
}

pub trait Assets: Send + Sync {
    fn get(&self, path: &str) -> Option<Asset>;
    fn is_empty(&self) -> bool;
}

#[derive(rust_embed::Embed)]
#[folder = "web/dist/"]
#[allow_missing = true]
struct Dist;

/// The web app as built into this binary from `web/dist`.
pub struct Built;

impl Assets for Built {
    fn get(&self, path: &str) -> Option<Asset> {
        Dist::get(path).map(|file| Asset {
            mime: file.metadata.mimetype().to_string(),
            bytes: file.data,
        })
    }

    fn is_empty(&self) -> bool {
        Dist::iter().next().is_none()
    }
}

pub struct Dashboard {
    pub sits: PathBuf,
    pub trash: PathBuf,
    pub token: String,
    pub port: u16,
    pub assets: Box<dyn Assets>,
}

impl Dashboard {
    fn serves(&self, host: &str) -> bool {
        host == format!("127.0.0.1:{}", self.port) || host == format!("localhost:{}", self.port)
    }

    fn admits(&self, headers: &HeaderMap) -> bool {
        headers
            .get(TOKEN_HEADER)
            .is_some_and(|token| same(token.as_bytes(), self.token.as_bytes()))
    }
}

/// Opens an address in a browser; `pulse open` uses the system's default.
pub type Browser<'a> = &'a dyn Fn(&str) -> io::Result<()>;

pub struct Started {
    pub url: String,
    pub port: u16,
    listener: TcpListener,
    dashboard: Arc<Dashboard>,
}

/// Brings the index up to date, binds a free port on 127.0.0.1, prints the
/// address with its token, and opens the browser there when asked.
pub async fn start(
    sits: &Path,
    trash: &Path,
    assets: Box<dyn Assets>,
    out: &mut dyn Write,
    browser: Option<Browser<'_>>,
) -> Result<Started> {
    if assets.is_empty() {
        bail!(NO_DASHBOARD);
    }
    let waiting = index::pending(sits)?;
    if waiting > ANNOUNCE_OVER {
        writeln!(out, "reading {waiting} sits…")?;
    }
    index::refresh(sits)?;
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .context("couldn't start the dashboard")?;
    let port = listener.local_addr()?.port();
    let token = new_token()?;
    let url = format!("http://127.0.0.1:{port}/#token={token}");
    writeln!(out, "pulse is open at {url} · ctrl-c to close")?;
    if let Some(open) = browser
        && open(&url).is_err()
    {
        writeln!(out, "couldn't open a browser; open the address above")?;
    }
    Ok(Started {
        url,
        port,
        listener,
        dashboard: Arc::new(Dashboard {
            sits: sits.to_path_buf(),
            trash: trash.to_path_buf(),
            token,
            port,
            assets,
        }),
    })
}

pub async fn serve(
    started: Started,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> Result<()> {
    axum::serve(started.listener, router(started.dashboard))
        .with_graceful_shutdown(shutdown)
        .await
        .context("the dashboard stopped")
}

pub fn new_token() -> Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|err| anyhow::anyhow!("couldn't make a token: {err}"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn router(dashboard: Arc<Dashboard>) -> Router {
    Router::new()
        .route("/api/sits", get(list))
        .route("/api/sits/{file}", get(sit))
        .route("/api/sits/{file}/trash", post(trash))
        .route("/api/trash/{name}/restore", post(restore))
        .fallback(asset)
        .layer(middleware::from_fn_with_state(dashboard.clone(), guard))
        .with_state(dashboard)
}

async fn guard(State(dashboard): State<Arc<Dashboard>>, request: Request, next: Next) -> Response {
    let api = request.uri().path().starts_with("/api/");
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|host| host.to_str().ok());
    let response = if !host.is_some_and(|host| dashboard.serves(host)) {
        problem(StatusCode::FORBIDDEN, "this address isn't served here")
    } else if api && !dashboard.admits(request.headers()) {
        problem(
            StatusCode::UNAUTHORIZED,
            "this page's key no longer works. Run `pulse open` again.",
        )
    } else {
        next.run(request).await
    };
    locked_down(response, api)
}

fn locked_down(mut response: Response, api: bool) -> Response {
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(CSP),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    if api {
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    response
}

#[derive(Serialize)]
struct Listed<'a> {
    sits: Vec<ListedSit<'a>>,
    problems: &'a [String],
}

#[derive(Serialize)]
struct ListedSit<'a> {
    file: &'a str,
    summary: &'a Summary,
    seal: &'a Seal,
}

async fn list(State(dashboard): State<Arc<Dashboard>>) -> Response {
    match index::refresh(&dashboard.sits) {
        Ok(listing) => axum::Json(Listed {
            sits: listing
                .entries
                .iter()
                .map(|entry| ListedSit {
                    file: &entry.file,
                    summary: &entry.summary,
                    seal: &entry.seal,
                })
                .collect(),
            problems: &listing.problems,
        })
        .into_response(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn sit(State(dashboard): State<Arc<Dashboard>>, UrlPath(file): UrlPath<String>) -> Response {
    match listed(&dashboard, &file) {
        Ok(true) => match std::fs::read(dashboard.sits.join(&file))
            .with_context(|| format!("couldn't read {file}"))
        {
            Ok(bytes) => ([(header::CONTENT_TYPE, "application/json")], bytes).into_response(),
            Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        },
        Ok(false) => not_found(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn trash(
    State(dashboard): State<Arc<Dashboard>>,
    UrlPath(file): UrlPath<String>,
) -> Response {
    match listed(&dashboard, &file) {
        Ok(true) => match store::trash(&dashboard.sits, &dashboard.trash, &file) {
            Ok(name) => axum::Json(json!({ "trashed": name })).into_response(),
            Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        },
        Ok(false) => not_found(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn restore(
    State(dashboard): State<Arc<Dashboard>>,
    UrlPath(name): UrlPath<String>,
) -> Response {
    let in_trash = match store::trashed(&dashboard.trash) {
        Ok(names) => names.contains(&name),
        Err(err) => return problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    };
    if !in_trash {
        return not_found();
    }
    match store::restore(&dashboard.trash, &dashboard.sits, &name) {
        Ok(file) => axum::Json(json!({ "restored": file })).into_response(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn asset(State(dashboard): State<Arc<Dashboard>>, method: Method, uri: Uri) -> Response {
    if method != Method::GET {
        return not_found();
    }
    let path = match uri.path().trim_start_matches('/') {
        "" => "index.html",
        path => path,
    };
    match dashboard.assets.get(path) {
        Some(asset) => (
            [(header::CONTENT_TYPE, asset.mime)],
            Body::from(asset.bytes.into_owned()),
        )
            .into_response(),
        None => not_found(),
    }
}

fn listed(dashboard: &Dashboard, file: &str) -> Result<bool> {
    let listing = index::refresh(&dashboard.sits)?;
    Ok(listing.entries.iter().any(|entry| entry.file == file))
}

fn not_found() -> Response {
    problem(StatusCode::NOT_FOUND, "not here")
}

fn problem(status: StatusCode, message: &str) -> Response {
    (status, axum::Json(json!({ "error": message }))).into_response()
}

fn same(given: &[u8], expected: &[u8]) -> bool {
    given.len() == expected.len()
        && given
            .iter()
            .zip(expected)
            .fold(0u8, |differs, (a, b)| differs | (a ^ b))
            == 0
}
```

**File:** `src/cli.rs`
```rust
use clap::{Args, Parser, Subcommand, ValueEnum};
use pulse_core::scene::SceneKind;
use serde::Deserialize;

#[derive(Debug, Parser)]
#[command(
    name = "pulse",
    version,
    about = "Record a Polar H10 while you meditate."
)]
pub struct Cli {
    #[command(subcommand)]
    pub command: Command,
}

#[derive(Debug, Subcommand)]
pub enum Command {
    /// Record a sit.
    Sit(SitArgs),
    /// Find your heart rate strap and remember it.
    Devices,
    /// Show what your sits found: a list, or one sit in detail.
    Summary(SummaryArgs),
    /// Show the seals of your recent sits.
    Wall(WallArgs),
    /// Look at your sits in the browser.
    Open(OpenArgs),
}

#[derive(Debug, Args)]
pub struct OpenArgs {
    /// Read simulated sits instead of real ones.
    #[arg(long)]
    pub simulated: bool,
    /// Print the address without opening a browser.
    #[arg(long)]
    pub no_browser: bool,
}

#[derive(Debug, Args)]
pub struct WallArgs {
    /// How many recent sits to show.
    #[arg(long, default_value_t = 24)]
    pub count: usize,
    /// Read simulated sits instead of real ones.
    #[arg(long)]
    pub simulated: bool,
}

#[derive(Debug, Default, Args)]
pub struct SummaryArgs {
    /// `last`, a file name, or a path. Leave it out to list every sit.
    pub sit: Option<String>,
    /// Read simulated sits instead of real ones.
    #[arg(long)]
    pub simulated: bool,
}

#[derive(Debug, Default, Args)]
pub struct SitArgs {
    /// What you're practicing: breath, zazen, metta, body-scan, open-awareness, or your own word.
    #[arg(long)]
    pub practice: Option<String>,
    /// Ring the closing bell after this many minutes. Without it, the sit lasts until you press q.
    #[arg(long, value_parser = clap::value_parser!(u32).range(1..=600))]
    pub minutes: Option<u32>,
    /// What the screen shows while you sit.
    #[arg(long, value_enum)]
    pub scene: Option<Scene>,
    /// The opening and closing bell.
    #[arg(long, value_enum)]
    pub bell: Option<BellMode>,
    /// Write a log file for bug reports.
    #[arg(long)]
    pub verbose: bool,
    /// Save raw Bluetooth bytes for building test fixtures.
    #[arg(long, hide = true)]
    pub raw_log: bool,
    /// Sit with a simulated strap instead of Bluetooth. Simulated sits are saved apart from real ones.
    #[arg(long)]
    pub simulate: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Scene {
    Corona,
    Darkroom,
}

impl Scene {
    pub fn as_str(self) -> &'static str {
        match self {
            Scene::Corona => "corona",
            Scene::Darkroom => "darkroom",
        }
    }

    pub fn kind(self) -> SceneKind {
        match self {
            Scene::Corona => SceneKind::Corona,
            Scene::Darkroom => SceneKind::Darkroom,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BellMode {
    Plain,
    Off,
}
```

**File:** `src/commands.rs`
```rust
use std::fs;
use std::io::{self, IsTerminal, Write};
use std::time::{SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, bail};
use chrono::SecondsFormat;
use pulse_core::analysis::summary::Summary;
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::scene::Motion;
use pulse_core::session::Session;
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::bell::{Bell, SilentBell};
use crate::ble;
use crate::cli::{BellMode, OpenArgs, Scene, SitArgs, SummaryArgs, WallArgs};
use crate::config::{load_config, load_state, resolve_sit, save_state};
use crate::corona::CoronaView;
use crate::darkroom::{DarkroomView, TerminalGuard};
use crate::diagnostics::Diagnostics;
use crate::help;
use crate::index;
use crate::journal;
use crate::keys;
use crate::open::{self as dashboard, Built};
use crate::paths::Layout;
use crate::report;
use crate::simulated;
use crate::sit::{SitOutcome, SitSetup, SitView, run_sit};
use crate::store;
use crate::term::caps::{Caps, SystemEnv};
use crate::wall;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Recovery {
    Recover,
    Discard,
    Later,
}

pub fn parse_recovery(answer: &str) -> Recovery {
    match answer.trim().to_lowercase().as_str() {
        "" | "y" | "yes" => Recovery::Recover,
        "d" | "discard" => Recovery::Discard,
        _ => Recovery::Later,
    }
}

pub fn parse_choice(answer: &str, count: usize) -> Option<usize> {
    let n: usize = answer.trim().parse().ok()?;
    if (1..=count).contains(&n) {
        Some(n - 1)
    } else {
        None
    }
}

pub fn parse_yes(answer: &str) -> bool {
    matches!(answer.trim().to_lowercase().as_str(), "" | "y" | "yes")
}

pub async fn sit(args: SitArgs) -> Result<()> {
    let layout = if args.simulate {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let config = load_config(&layout.config_file)?;
    let mut state = load_state(&layout.state_file)?;
    let settings = resolve_sit(&args, &config, &state)?;
    recover_unfinished(&layout)?;

    let id = Uuid::new_v4().to_string();
    let mut diag = Diagnostics::open(&layout, &id, args.verbose, args.raw_log)?;
    let link = if args.simulate {
        println!("starting a simulated strap…");
        simulated::connect(seed())
    } else {
        println!(
            "looking for {}…",
            state.device.as_deref().unwrap_or("your heart rate strap")
        );
        let link = ble::connect(state.device.as_deref()).await?;
        if state.device.as_deref() != Some(link.info.name.as_str()) {
            state.device = Some(link.info.name.clone());
            save_state(&layout.state_file, &state)?;
        }
        link
    };
    let bell = make_bell(settings.bell);
    let caps = Caps::detect(&SystemEnv);
    let setup = SitSetup {
        id,
        settings,
        journal_dir: layout.journal.clone(),
        clock: now_rfc3339,
        motion: if caps.reduce_motion {
            Motion::Reduced
        } else {
            Motion::Full
        },
    };

    let (outcome, key_task) = {
        let _terminal = TerminalGuard::enter().context("couldn't take over the terminal")?;
        let (keys, key_task) = keys::spawn();
        let mut view: Box<dyn SitView> = match setup.settings.scene {
            Scene::Corona => Box::new(CoronaView::new(caps)),
            Scene::Darkroom => Box::new(DarkroomView::new(caps)),
        };
        let outcome = run_sit(&setup, link, keys, view.as_mut(), bell.as_ref(), &mut diag).await;
        (outcome, key_task)
    };
    report_key_task(key_task).await;
    report_problems(&mut diag);

    match outcome? {
        SitOutcome::Quit => println!("no sit recorded."),
        SitOutcome::Saved {
            journal,
            ended_at,
            note,
        } => {
            let saved = store::finalize(&journal, &layout.sits, Some(ended_at), note)?;
            if !args.simulate {
                state.last_practice = Some(setup.settings.practice.clone());
                save_state(&layout.state_file, &state)?;
            }
            println!("saved {}", saved.display());
            println!("{}", report::after_save(args.simulate));
            if let Err(err) = index::refresh(&layout.sits) {
                eprintln!("pulse: saved the sit but couldn't update the summary index: {err:#}");
            }
        }
    }
    Ok(())
}

pub fn summary(args: SummaryArgs) -> Result<()> {
    let layout = if args.simulated {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let listing = index::refresh(&layout.sits)?;
    for problem in &listing.problems {
        eprintln!("pulse: couldn't read {problem}");
    }
    let Some(which) = args.sit.as_deref() else {
        if listing.entries.is_empty() {
            println!("no sits yet. record one with `pulse sit`.");
        }
        for entry in &listing.entries {
            println!("{}", report::list_line(&entry.summary));
        }
        return Ok(());
    };
    let path = index::find_sit(which, &layout.sits, &listing)?;
    let bytes = fs::read(&path).with_context(|| format!("couldn't read {}", path.display()))?;
    let session =
        Session::from_json(&bytes).with_context(|| format!("couldn't read {}", path.display()))?;
    let analysis = analyze(&session);
    if io::stdout().is_terminal() {
        let tile = wall::tile(&session);
        let width = crossterm::terminal::size().map_or(80, |(width, _)| width);
        print!(
            "{}",
            wall::still(
                &Caps::detect(&SystemEnv),
                &tile.seal,
                wall::summary_cols(width)
            )
        );
        println!();
    }
    let summary = Summary::new(&session, analysis.measures, session_duration(&session));
    for line in report::details(&session, &summary) {
        println!("{line}");
    }
    if analysis.skipped > 0 {
        println!("{} malformed records were skipped.", analysis.skipped);
    }
    Ok(())
}

pub async fn open(args: OpenArgs) -> Result<()> {
    let layout = if args.simulated {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let browser = |url: &str| webbrowser::open(url);
    let started = dashboard::start(
        &layout.sits,
        &layout.trash,
        Box::new(Built),
        &mut io::stdout(),
        (!args.no_browser).then_some(&browser as dashboard::Browser),
    )
    .await?;
    dashboard::serve(started, async {
        let _ = tokio::signal::ctrl_c().await;
    })
    .await
}

pub fn wall(args: WallArgs) -> Result<()> {
    let layout = if args.simulated {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let listing = index::refresh(&layout.sits)?;
    for problem in &listing.problems {
        eprintln!("pulse: couldn't read {problem}");
    }
    if listing.entries.is_empty() {
        println!("no sits yet. record one with `pulse sit`.");
        return Ok(());
    }
    let (tiles, problems) = wall::load(&layout.sits, &listing, args.count);
    for problem in &problems {
        eprintln!("pulse: couldn't read {problem}");
    }
    if io::stdout().is_terminal() {
        let width = crossterm::terminal::size().map_or(80, |(width, _)| width);
        print!("{}", wall::render(&Caps::detect(&SystemEnv), &tiles, width));
    } else {
        for tile in &tiles {
            println!("{}", tile.line);
        }
    }
    Ok(())
}

pub async fn devices() -> Result<()> {
    let layout = Layout::system()?;
    let mut state = load_state(&layout.state_file)?;
    println!(
        "scanning for heart rate straps for {} seconds. make sure yours is on and damp…",
        ble::SCAN_TIMEOUT.as_secs()
    );
    let names = ble::scan(ble::SCAN_TIMEOUT).await?;
    if names.is_empty() {
        bail!("{}", help::not_found(None));
    }
    let chosen = if names.len() == 1 {
        if !parse_yes(&ask(&format!("found {}. remember it? [Y/n]: ", names[0]))?) {
            println!("nothing changed.");
            return Ok(());
        }
        0
    } else {
        for (i, name) in names.iter().enumerate() {
            println!("  {}. {name}", i + 1);
        }
        let answer = ask(&format!("which one? [1-{}]: ", names.len()))?;
        parse_choice(&answer, names.len())
            .with_context(|| format!("{:?} isn't one of the listed straps", answer.trim()))?
    };
    state.device = Some(names[chosen].clone());
    save_state(&layout.state_file, &state)?;
    println!("pulse will use {} from now on.", names[chosen]);
    Ok(())
}

fn recover_unfinished(layout: &Layout) -> Result<()> {
    for path in journal::unfinished(&layout.journal)? {
        let header = match journal::read(&path) {
            Ok((header, _)) => header,
            Err(err) => {
                eprintln!("pulse: skipping an unreadable unfinished sit: {err:#}");
                continue;
            }
        };
        let prompt = format!(
            "found an unfinished {} sit from {}. recover it? [Y]es / [d]iscard / [l]ater: ",
            header.practice, header.started_at
        );
        match parse_recovery(&ask(&prompt)?) {
            Recovery::Recover => {
                let saved = store::finalize(&path, &layout.sits, None, None)?;
                println!("recovered {}", saved.display());
            }
            Recovery::Discard => fs::remove_file(&path)
                .with_context(|| format!("couldn't remove {}", path.display()))?,
            Recovery::Later => {}
        }
    }
    Ok(())
}

fn ask(prompt: &str) -> io::Result<String> {
    print!("{prompt}");
    io::stdout().flush()?;
    let mut answer = String::new();
    io::stdin().read_line(&mut answer)?;
    Ok(answer)
}

fn make_bell(mode: BellMode) -> Box<dyn Bell> {
    match mode {
        BellMode::Off => Box::new(SilentBell),
        BellMode::Plain => open_audio_bell().unwrap_or_else(|| {
            eprintln!("pulse: no audio output found, so the bells will be silent.");
            Box::new(SilentBell)
        }),
    }
}

#[cfg(feature = "audio")]
fn open_audio_bell() -> Option<Box<dyn Bell>> {
    crate::audio::CpalBell::try_open().map(|bell| Box::new(bell) as Box<dyn Bell>)
}

#[cfg(not(feature = "audio"))]
fn open_audio_bell() -> Option<Box<dyn Bell>> {
    None
}

async fn report_key_task(task: JoinHandle<io::Result<()>>) {
    if !task.is_finished() {
        task.abort();
        return;
    }
    match task.await {
        Ok(Ok(())) => {}
        Ok(Err(err)) => eprintln!("pulse: keyboard input failed: {err}"),
        Err(err) => eprintln!("pulse: the keyboard reader stopped: {err}"),
    }
}

fn report_problems(diag: &mut Diagnostics) {
    let summary = diag.summary();
    for line in &summary {
        eprintln!("pulse: during the sit: {line}");
    }
    if !summary.is_empty() && !diag.is_logging() {
        eprintln!("pulse: run with --verbose to log every occurrence.");
    }
    for failure in diag.finish() {
        eprintln!("pulse: {failure}");
    }
}

fn seed() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_nanos() as u64)
}

fn now_rfc3339() -> String {
    chrono::Local::now().to_rfc3339_opts(SecondsFormat::Secs, false)
}
```

**File:** `src/report.rs`
```rust
//! Plain-text views of a sit's summary for `pulse summary`. Numbers come
//! with a plain explanation and no judgment.

use chrono::DateTime;
pub use pulse_core::analysis::summary::clock;
use pulse_core::analysis::summary::{Measure, Summary, rows};
use pulse_core::seal::Caption;
use pulse_core::session::Session;

const LABEL_WIDTH: usize = 18;
const PRACTICE_WIDTH: usize = 12;

pub fn list_line(summary: &Summary) -> String {
    let m = &summary.measures;
    let when = summary
        .started_at
        .get(..16)
        .map_or_else(|| summary.started_at.clone(), |s| s.replacen('T', " ", 1));
    let mut parts = vec![format!(
        "{when}  {:<PRACTICE_WIDTH$}  {}",
        summary.practice,
        minutes(summary.duration_secs)
    )];
    parts.push(match m.settling_secs {
        Measure::Measured(t) => format!("settled {}", clock(t)),
        Measure::NoSettlingPoint => "no settling point".to_string(),
        _ => "settling too short to say".to_string(),
    });
    parts.push(match m.breath_rate {
        Measure::Measured(rate) => format!("{rate:.1} breaths/min"),
        Measure::NoBreathData => "no breath data".to_string(),
        _ => "breathing too short to say".to_string(),
    });
    match m.swing_bpm {
        Measure::Measured(swing) => parts.push(format!("swing {swing:.0} bpm")),
        Measure::NoBreathData => {}
        _ => parts.push("swing too short to say".to_string()),
    }
    parts.join("  ")
}

pub fn details(session: &Session, summary: &Summary) -> Vec<String> {
    let mut lines = vec![format!(
        "{} · {} · {}",
        summary.practice,
        long_date(&summary.started_at),
        minutes(summary.duration_secs)
    )];
    if let Some(note) = &session.note {
        lines.push(format!("\"{note}\""));
    }
    lines.push(String::new());
    for row in rows(summary) {
        let text = if row.explanation.is_empty() {
            row.value
        } else {
            format!("{}   {}", row.value, row.explanation)
        };
        lines.push(format!("{:<LABEL_WIDTH$}{text}", row.label));
    }
    lines
}

pub fn after_save(simulated: bool) -> String {
    let flag = if simulated { " --simulated" } else { "" };
    format!("look at it with `pulse open{flag}`")
}

pub fn seal_caption(caption: &Caption) -> String {
    format!(
        "{} · {} · {}",
        caption.practice,
        long_date(&caption.started_at),
        sit_length(caption.minutes)
    )
}

pub fn sit_length(minutes: u32) -> String {
    if minutes == 0 {
        "<1 min".to_string()
    } else {
        format!("{minutes} min")
    }
}

fn minutes(secs: f64) -> String {
    if secs < 60.0 {
        "<1 min".to_string()
    } else {
        format!("{} min", (secs / 60.0).round())
    }
}

fn long_date(started_at: &str) -> String {
    DateTime::parse_from_rfc3339(started_at).map_or_else(
        |_| started_at.to_string(),
        |t| t.format("%A %-d %B %Y, %-I:%M %P").to_string(),
    )
}
```

**File:** `src/lib.rs`
```rust
#[cfg(feature = "audio")]
pub mod audio;
pub mod beat;
pub mod bell;
pub mod ble;
pub mod canvas;
pub mod cli;
pub mod commands;
pub mod config;
pub mod corona;
pub mod darkroom;
pub mod device;
pub mod diagnostics;
pub mod help;
pub mod index;
pub mod journal;
pub mod keys;
pub mod note;
pub mod open;
pub mod painter;
pub mod paths;
pub mod report;
pub mod simulated;
pub mod sit;
pub mod store;
pub mod term;
pub mod wall;

pub async fn run(cli: cli::Cli) -> anyhow::Result<()> {
    match cli.command {
        cli::Command::Sit(args) => commands::sit(args).await,
        cli::Command::Devices => commands::devices().await,
        cli::Command::Summary(args) => commands::summary(args),
        cli::Command::Wall(args) => commands::wall(args),
        cli::Command::Open(args) => commands::open(args).await,
    }
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test --test open_launch --test index --test report`
Expected: `6 passed`, `12 passed`, `6 passed`.

Then try the binary on a build without the dashboard (no `web/dist` yet): `cargo build && S=$(mktemp -d) && HOME=$S XDG_DATA_HOME=$S/data XDG_CONFIG_HOME=$S/config ./target/debug/pulse open --simulated --no-browser`
Expected: it prints "pulse: this pulse was built without its dashboard. Build it with \`npm run build\` in web/, then rebuild pulse." and exits with status 1. `./target/debug/pulse --help` lists `open  Look at your sits in the browser`.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: all pass, clippy exit 0.

```bash
git add Cargo.toml Cargo.lock src/index.rs src/open.rs src/cli.rs src/commands.rs src/report.rs src/lib.rs tests/open_launch.rs tests/index.rs tests/report.rs
git commit -m "Add pulse open

pulse open brings the index up to date, announcing a long first read,
binds a free port on 127.0.0.1, prints the address with its token, and
opens the browser there; ctrl-c closes it. A build without the web app
says how to build it instead of serving an empty page, and a saved sit
now points to pulse open, as the main spec says.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 10: Show every sit's seal on a season-tinted wall

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html` (and `web/package-lock.json`, written by npm)
- Create: `web/src/types.ts`, `token.ts`, `routes.ts`, `store.ts`, `theme.ts`, `season.ts`, `dom.ts`, `wasm.ts`, `wall.ts`, `sit.ts`, `main.ts`, `style.css`
- Modify: `docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md` (the token lives in `localStorage`, section 4)
- Test: `web/src/token.test.ts`, `routes.test.ts`, `store.test.ts`, `theme.test.ts`, `season.test.ts`, `wall.test.ts`, `sit.test.ts`, `pages.test.ts`

**Interfaces:**
- Consumes: the JS exports of `pulse-wasm` (Task 6); the API of Tasks 8–9.
- Produces: `captureToken(hash, storage) -> { token, route }`; `parseRoute(hash) -> Route`, `sitHref(file)`; `SessionStore { list, get, trash, restore }`, `FolderStore(token, fetcher?)`, `StoreError { kind: 'key' | 'closed' | 'missing' | 'failed' }`; `Theme`, `chosenTheme`, `otherTheme`, `THEME_KEY`; `Hemisphere`, `TINTS`, `guessHemisphere`, `seasonTint(date, hemisphere, theme)`, `HEMISPHERE_KEY`; `el(tag, props, ...children)`, `picture(svg, className)`; `loadCore`, `open`, `sealPicture`, `plotterPicture`, `hankoPicture`; `byMonth`, `tileDate`, `clockTime`, `lengthText`, `wallPage(listing, look)`; `metaLine`, `sitPage(opened, look)` (completed in Task 11); the types in `types.ts`.

- [ ] **Step 1: Set up the web app**

**File:** `web/package.json`
```json
{
  "name": "pulse-web",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "description": "The pulse dashboard: every sit's seal and details, in the browser.",
  "scripts": {
    "build:wasm": "bash scripts/build-wasm.sh",
    "dev": "vite",
    "build": "npm run build:wasm && tsc --noEmit && vite build",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@fontsource/cormorant-garamond": "^5.3.1",
    "@fontsource/lato": "^5.3.1"
  },
  "devDependencies": {
    "jsdom": "^31.3.0",
    "typescript": "^7.0.2",
    "vite": "^8.4.4",
    "vitest": "^5.1.2"
  }
}
```

**File:** `web/tsconfig.json`
```json
{
  "compilerOptions": {
    "target": "esnext",
    "module": "esnext",
    "moduleResolution": "bundler",
    "lib": ["esnext", "dom", "dom.iterable"],
    "types": ["vite/client"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src"]
}
```

**File:** `web/vite.config.ts`
```typescript
import { defineConfig } from 'vite';

// Served at the root of 127.0.0.1:<port> by `pulse open`, and later at the
// root of pulse.pilgrimapp.org. Pages live in the hash, so no path ever has to
// exist on the server.
export default defineConfig({
  base: '/',
  build: {
    target: 'esnext',
    outDir: 'dist',
  },
});
```

**File:** `web/index.html`
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="referrer" content="no-referrer" />
    <title>pulse</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

Run: `cd web && npm install`
Expected: `node_modules/.bin` has `tsc`, `vite`, and `vitest`; `package-lock.json` is written (commit it).

- [ ] **Step 2: Write the failing tests**

**File:** `web/src/token.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { captureToken } from './token';

function memory(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe('captureToken', () => {
  it('keeps the launch token for the tab and sends the page to the wall', () => {
    const storage = memory();
    expect(captureToken('#token=abc123', storage)).toEqual({ token: 'abc123', route: '#/' });
    expect(storage.getItem('pulse-token')).toBe('abc123');
  });

  it('finds the token again after the address bar was cleaned', () => {
    const storage = memory({ 'pulse-token': 'abc123' });
    expect(captureToken('#/sit/a.pulse.json', storage)).toEqual({
      token: 'abc123',
      route: '#/sit/a.pulse.json',
    });
  });

  it('has no token when the page was opened without one', () => {
    expect(captureToken('', memory())).toEqual({ token: null, route: '#/' });
  });
});
```

**File:** `web/src/routes.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { parseRoute, sitHref } from './routes';

describe('routes', () => {
  it('opens on the wall', () => {
    expect(parseRoute('')).toEqual({ page: 'wall' });
    expect(parseRoute('#/')).toEqual({ page: 'wall' });
    expect(parseRoute('#/elsewhere')).toEqual({ page: 'wall' });
  });

  it('links to a sit by its file name', () => {
    const file = '2026-12-17_0640_open awareness.pulse.json';
    expect(parseRoute(sitHref(file))).toEqual({ page: 'sit', file });
  });

  it('treats a broken sit link as the wall', () => {
    expect(parseRoute('#/sit/%E0%A4%A')).toEqual({ page: 'wall' });
    expect(parseRoute('#/sit/')).toEqual({ page: 'wall' });
  });
});
```

**File:** `web/src/store.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { FolderStore, StoreError } from './store';

interface Call {
  url: string;
  method: string;
  token: string | null;
}

function fake(status: number, body: unknown, calls: Call[] = []) {
  const fetcher = async (url: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(url), method: init?.method ?? 'GET', token: headers.get('X-Pulse-Token') });
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(text, { status });
  };
  return fetcher as typeof fetch;
}

async function failure(promise: Promise<unknown>): Promise<StoreError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof StoreError) return err;
    throw err;
  }
  throw new Error('expected a StoreError');
}

describe('FolderStore', () => {
  it('sends the token with every call', async () => {
    const calls: Call[] = [];
    const store = new FolderStore('secret', fake(200, { sits: [], problems: [] }, calls));
    await store.list();
    expect(calls).toEqual([{ url: '/api/sits', method: 'GET', token: 'secret' }]);
  });

  it('asks for sits, trash, and restore by escaped file name', async () => {
    const calls: Call[] = [];
    const file = 'a b#c.pulse.json';
    await new FolderStore('t', fake(200, '{"version":1}', calls)).get(file);
    expect(await new FolderStore('t', fake(200, { trashed: 'x.pulse.json' }, calls)).trash(file)).toBe(
      'x.pulse.json',
    );
    expect(await new FolderStore('t', fake(200, { restored: 'y.pulse.json' }, calls)).restore(file)).toBe(
      'y.pulse.json',
    );
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET /api/sits/a%20b%23c.pulse.json',
      'POST /api/sits/a%20b%23c.pulse.json/trash',
      'POST /api/trash/a%20b%23c.pulse.json/restore',
    ]);
  });

  it('says plainly when the key no longer works', async () => {
    const err = await failure(new FolderStore('old', fake(401, { error: 'nope' })).list());
    expect(err.kind).toBe('key');
    expect(err.message).toBe("This page's key no longer works. Run `pulse open` again.");
  });

  it('says plainly when pulse open has closed', async () => {
    const closed = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const err = await failure(new FolderStore('t', closed).list());
    expect(err.kind).toBe('closed');
    expect(err.message).toBe('pulse open has closed. Run it again to keep looking.');
  });

  it('passes on what the server said went wrong', async () => {
    const err = await failure(new FolderStore('t', fake(500, { error: "couldn't move it" })).trash('a.pulse.json'));
    expect(err.kind).toBe('failed');
    expect(err.message).toBe("couldn't move it");
    expect((await failure(new FolderStore('t', fake(404, { error: 'not here' })).get('a'))).kind).toBe('missing');
  });
});
```

**File:** `web/src/theme.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { chosenTheme, otherTheme } from './theme';

describe('theme', () => {
  it('follows the system until a choice is saved', () => {
    expect(chosenTheme(null, true)).toBe('dark');
    expect(chosenTheme(null, false)).toBe('light');
    expect(chosenTheme('light', true)).toBe('light');
    expect(chosenTheme('dark', false)).toBe('dark');
    expect(chosenTheme('sepia', true)).toBe('dark');
  });

  it('toggles between light and dark', () => {
    expect(otherTheme('light')).toBe('dark');
    expect(otherTheme('dark')).toBe('light');
  });
});
```

**File:** `web/src/season.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { guessHemisphere, seasonTint, TINTS } from './season';

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

describe('seasons', () => {
  it('uses each season’s own tint at its center', () => {
    expect(seasonTint('2026-01-15', 'north', 'light')).toBe(TINTS.light.winter);
    expect(seasonTint('2026-04-15', 'north', 'dark')).toBe(TINTS.dark.spring);
    expect(seasonTint('2026-07-15', 'north', 'light')).toBe(TINTS.light.summer);
    expect(seasonTint('2026-10-15', 'north', 'dark')).toBe(TINTS.dark.autumn);
  });

  it('turns the year around in the south', () => {
    expect(seasonTint('2026-07-15', 'south', 'light')).toBe(TINTS.light.winter);
    expect(seasonTint('2026-01-15', 'south', 'dark')).toBe(TINTS.dark.summer);
  });

  it('drifts between seasons rather than jumping', () => {
    const tint = seasonTint('2026-05-30', 'north', 'light');
    expect(tint).not.toBe(TINTS.light.spring);
    expect(tint).not.toBe(TINTS.light.summer);
    expect(seasonTint('2026-05-30', 'north', 'light')).toBe(tint);
  });

  it('blends across the new year', () => {
    const late = seasonTint('2026-12-31', 'north', 'dark');
    const early = seasonTint('2026-01-01', 'north', 'dark');
    expect(late).not.toBe(TINTS.dark.autumn);
    channels(late).forEach((value, i) => {
      expect(Math.abs(value - channels(early)[i]!)).toBeLessThanOrEqual(2);
    });
  });

  it('guesses the hemisphere from the time zone and defaults to north', () => {
    expect(guessHemisphere('Australia/Sydney')).toBe('south');
    expect(guessHemisphere('America/Argentina/Buenos_Aires')).toBe('south');
    expect(guessHemisphere('Pacific/Auckland')).toBe('south');
    expect(guessHemisphere('America/Sao_Paulo')).toBe('south');
    expect(guessHemisphere('Asia/Tokyo')).toBe('north');
    expect(guessHemisphere('Europe/London')).toBe('north');
    expect(guessHemisphere('')).toBe('north');
  });
});
```

**File:** `web/src/wall.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { byMonth, lengthText, tileDate } from './wall';
import type { Listed } from './types';

function sit(file: string, startedAt: string): Listed {
  return { file, summary: { startedAt, practice: 'zazen', durationSecs: 1200 }, seal: {} } as unknown as Listed;
}

describe('the seal wall', () => {
  it('groups sits by the month they were sat in, newest first', () => {
    const groups = byMonth([
      sit('c', '2026-12-17T06:40:00+09:00'),
      sit('b', '2026-12-01T00:10:00-08:00'),
      sit('a', '2026-11-30T23:50:00-08:00'),
    ]);
    expect(groups.map((g) => [g.label, g.sits.map((s) => s.file)])).toEqual([
      ['December 2026', ['c', 'b']],
      ['November 2026', ['a']],
    ]);
  });

  it('dates each tile in the sit’s own local time', () => {
    expect(tileDate('2026-12-17T06:40:00+09:00')).toBe('Thu 17 · 6:40 am');
    expect(tileDate('2026-12-16T21:10:00-08:00')).toBe('Wed 16 · 9:10 pm');
    expect(tileDate('2026-12-16T00:05:00Z')).toBe('Wed 16 · 12:05 am');
    expect(tileDate('2026-12-16T12:00:00+00:00')).toBe('Wed 16 · 12:00 pm');
  });

  it('says how long a sit was the way captions do', () => {
    expect(lengthText(1199.6)).toBe('20 min');
    expect(lengthText(59)).toBe('<1 min');
    expect(lengthText(90)).toBe('2 min');
  });
});
```

**File:** `web/src/sit.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { metaLine } from './sit';

describe('the sit page', () => {
  it('says when, what, and how long in the sit’s own local time', () => {
    expect(metaLine('2026-12-17T06:40:00+09:00', 'zazen', 1200)).toBe(
      'Thursday 17 December 2026 · 6:40 am · zazen · 20 min',
    );
    expect(metaLine('2026-12-16T21:10:00-08:00', 'metta', 30)).toBe(
      'Wednesday 16 December 2026 · 9:10 pm · metta · <1 min',
    );
  });
});
```

The page test runs in jsdom and checks that text from sit files stays text (Review Focus 1).

**File:** `web/src/pages.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sitPage } from './sit';
import type { Listed, Opened } from './types';
import { wallPage } from './wall';

const MARKUP = '<img src=x onerror="alert(1)"> & <b>';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g stroke="#123456"></g></svg>';

function listed(practice: string): Listed {
  return {
    file: '2026-12-17_0640_zazen.pulse.json',
    summary: { startedAt: '2026-12-17T06:40:00+09:00', practice, durationSecs: 1200 },
    seal: {},
  } as unknown as Listed;
}

function opened(note: string | null): Opened {
  return {
    summary: { startedAt: '2026-12-17T06:40:00+09:00', practice: MARKUP, durationSecs: 1200 },
    rows: [],
    seal: { practice: 'zazen', startAngle: 0, caption: { minutes: 20, practice: 'zazen', startedAt: '', note } },
    legend: { radius: 0.494, start: 0, sweep: 6 },
  } as unknown as Opened;
}

describe('text from sit files', () => {
  it('shows on the wall as text, never as markup', () => {
    const page = wallPage(
      { sits: [listed(MARKUP)], problems: [`<b>odd</b>.pulse.json: not a pulse session file`] },
      { theme: 'light', hemisphere: 'north', draw: () => SVG },
    );
    expect(page.querySelector('img, b')).toBeNull();
    expect(page.querySelector('.tile-about')?.textContent).toBe(`${MARKUP} · 20 min`);
    expect(page.querySelector('.problems li')?.textContent).toContain('<b>odd</b>');
  });

  it('shows on the sit page as text, never as markup', () => {
    const page = sitPage(opened(`<script>alert(1)</script> & rain`), { theme: 'dark', draw: () => SVG });
    expect(page.querySelector('script, img, b')).toBeNull();
    expect(page.querySelector('.note')?.textContent).toBe('<script>alert(1)</script> & rain');
    expect(page.querySelector('.meta')?.textContent).toContain(MARKUP);
  });
});
```

- [ ] **Step 3: Run them and watch them fail**

Run: `cd web && npx vitest run`
Expected: `8 failed (8)` test files, each failing to resolve its module.

- [ ] **Step 4: Implement**

**File:** `web/src/types.ts`
```typescript
// The shapes pulse's core sends as JSON: index entries from `pulse open`, and
// what pulse-wasm returns when a sit is opened.

export type Measure = { measured: number } | 'tooShort' | 'noBreathData' | 'noSettlingPoint';

export interface Summary {
  analysisVersion: number;
  startedAt: string;
  practice: string;
  durationSecs: number;
  meanHeartRate: Measure;
  settlingSecs: Measure;
  breathRate: Measure;
}

export interface Caption {
  minutes: number;
  practice: string;
  startedAt: string;
  note: string | null;
}

export interface Seal {
  practice: string;
  caption: Caption;
  startAngle: number;
}

export interface Row {
  label: string;
  value: string;
  explanation: string;
}

export interface Legend {
  radius: number;
  start: number;
  sweep: number;
}

export interface Listed {
  file: string;
  summary: Summary;
  seal: Seal;
}

export interface Listing {
  sits: Listed[];
  problems: string[];
}

export interface Opened {
  summary: Summary;
  rows: Row[];
  seal: Seal;
  legend: Legend;
}
```

**File:** `web/src/token.ts`
```typescript
const KEY = 'pulse-token';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/**
 * `pulse open` hands the page its key in the address as `#token=…`. The key is
 * kept in this origin's storage, so tabs opened from the page share it; each
 * launch listens on its own port, which makes it its own origin. The page then
 * moves on to the wall, so the key doesn't sit in the address bar or history.
 */
export function captureToken(hash: string, storage: Storage): { token: string | null; route: string } {
  if (hash.startsWith('#token=')) {
    const token = hash.slice('#token='.length);
    storage.setItem(KEY, token);
    return { token, route: '#/' };
  }
  return { token: storage.getItem(KEY), route: hash || '#/' };
}
```

**File:** `web/src/routes.ts`
```typescript
export type Route = { page: 'wall' } | { page: 'sit'; file: string };

const SIT = '#/sit/';

export function parseRoute(hash: string): Route {
  if (!hash.startsWith(SIT)) return { page: 'wall' };
  try {
    const file = decodeURIComponent(hash.slice(SIT.length));
    return file ? { page: 'sit', file } : { page: 'wall' };
  } catch {
    return { page: 'wall' };
  }
}

export function sitHref(file: string): string {
  return SIT + encodeURIComponent(file);
}
```

**File:** `web/src/store.ts`
```typescript
import type { Listing } from './types';

export interface SessionStore {
  list(): Promise<Listing>;
  get(file: string): Promise<string>;
  trash(file: string): Promise<string>;
  restore(name: string): Promise<string>;
}

export type StoreErrorKind = 'key' | 'closed' | 'missing' | 'failed';

export class StoreError extends Error {
  constructor(
    readonly kind: StoreErrorKind,
    message: string,
  ) {
    super(message);
  }
}

/** Sits in the folder that `pulse open` serves on 127.0.0.1. */
export class FolderStore implements SessionStore {
  private readonly fetcher: typeof fetch;

  constructor(
    private readonly token: string | null,
    fetcher?: typeof fetch,
  ) {
    this.fetcher = fetcher ?? fetch.bind(globalThis);
  }

  async list(): Promise<Listing> {
    return (await this.call('GET', '/api/sits')).json();
  }

  async get(file: string): Promise<string> {
    return (await this.call('GET', `/api/sits/${encodeURIComponent(file)}`)).text();
  }

  async trash(file: string): Promise<string> {
    const answer = await (await this.call('POST', `/api/sits/${encodeURIComponent(file)}/trash`)).json();
    return answer.trashed;
  }

  async restore(name: string): Promise<string> {
    const answer = await (await this.call('POST', `/api/trash/${encodeURIComponent(name)}/restore`)).json();
    return answer.restored;
  }

  private async call(method: string, path: string): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(path, {
        method,
        headers: this.token ? { 'X-Pulse-Token': this.token } : {},
      });
    } catch {
      throw new StoreError('closed', 'pulse open has closed. Run it again to keep looking.');
    }
    if (response.status === 401) {
      throw new StoreError('key', "This page's key no longer works. Run `pulse open` again.");
    }
    if (response.status === 404) {
      throw new StoreError('missing', 'That sit isn’t here any more.');
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new StoreError('failed', body.error ?? `pulse open answered ${response.status}`);
    }
    return response;
  }
}
```

**File:** `web/src/theme.ts`
```typescript
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'pulse-theme';

export function chosenTheme(saved: string | null, prefersDark: boolean): Theme {
  if (saved === 'light' || saved === 'dark') return saved;
  return prefersDark ? 'dark' : 'light';
}

export function otherTheme(theme: Theme): Theme {
  return theme === 'light' ? 'dark' : 'light';
}
```

**File:** `web/src/season.ts`
```typescript
import type { Theme } from './theme';

export type Hemisphere = 'north' | 'south';
type Season = 'winter' | 'spring' | 'summer' | 'autumn';

export const HEMISPHERE_KEY = 'pulse-hemisphere';

export const TINTS: Record<Theme, Record<Season, string>> = {
  light: { winter: '#ECEEEE', spring: '#EEF1E6', summer: '#F5EFE0', autumn: '#F3E9DE' },
  dark: { winter: '#151B25', spring: '#141D19', summer: '#1E1C15', autumn: '#201914' },
};

// Day of the year (0-based) at each season's center in the northern hemisphere:
// 15 January, 15 April, 15 July, 15 October.
const CENTERS: [number, Season][] = [
  [14, 'winter'],
  [104, 'spring'],
  [195, 'summer'],
  [287, 'autumn'],
];
const YEAR = 365;

const SOUTHERN_PREFIXES = ['Australia/', 'Antarctica/', 'America/Argentina/'];
const SOUTHERN_ZONES = new Set([
  'America/Santiago',
  'America/Sao_Paulo',
  'America/Montevideo',
  'America/Asuncion',
  'America/La_Paz',
  'America/Lima',
  'Africa/Johannesburg',
  'Africa/Maputo',
  'Africa/Windhoek',
  'Africa/Harare',
  'Africa/Lusaka',
  'Indian/Mauritius',
  'Indian/Reunion',
  'Pacific/Auckland',
  'Pacific/Chatham',
  'Pacific/Fiji',
  'Pacific/Tongatapu',
]);

export function guessHemisphere(timeZone: string): Hemisphere {
  const southern = SOUTHERN_PREFIXES.some((prefix) => timeZone.startsWith(prefix)) || SOUTHERN_ZONES.has(timeZone);
  return southern ? 'south' : 'north';
}

/** The paper tint for a sit on `date` (YYYY-MM-DD, the sit's own local date). */
export function seasonTint(date: string, hemisphere: Hemisphere, theme: Theme): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const dayOfYear = (Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86_400_000;
  const shifted = hemisphere === 'north' ? dayOfYear : (dayOfYear + YEAR / 2) % YEAR;
  const next = CENTERS.findIndex(([center]) => center > shifted);
  const [toCenter, to] = CENTERS[next === -1 ? 0 : next]!;
  const [fromCenter, from] = CENTERS[next <= 0 ? CENTERS.length - 1 : next - 1]!;
  const span = (toCenter - fromCenter + YEAR) % YEAR;
  const into = (shifted - fromCenter + YEAR) % YEAR;
  return blend(TINTS[theme][from], TINTS[theme][to], into / span);
}

function blend(a: string, b: string, t: number): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const mixed = [0, 1, 2].map((i) => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t));
  return `#${mixed.map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join('')}`;
}
```

**File:** `web/src/dom.ts`
```typescript
type Child = Node | string | null | undefined | false;

/** Builds an element. Strings become text nodes, never markup. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value !== undefined) node.setAttribute(name, value);
  }
  for (const child of children) {
    if (child) node.append(child);
  }
  return node;
}

/** A picture drawn by pulse's core. Only the core's own SVG goes through here. */
export function picture(svg: string, className: string): HTMLElement {
  const holder = el('div', { class: className });
  holder.innerHTML = svg;
  return holder;
}
```

**File:** `web/src/wasm.ts`
```typescript
import init, { hankoSvg, openSit, plotterSvg, sealSvg } from './wasm/pulse_wasm.js';
import type { Theme } from './theme';
import type { Opened, Seal } from './types';

export function loadCore(): Promise<unknown> {
  return init();
}

export function open(sessionJson: string): Opened {
  return JSON.parse(openSit(sessionJson));
}

export function sealPicture(seal: Seal, theme: Theme): string {
  return sealSvg(JSON.stringify(seal), theme);
}

export function plotterPicture(seal: Seal): string {
  return plotterSvg(JSON.stringify(seal));
}

export function hankoPicture(seal: Seal): string {
  return hankoSvg(JSON.stringify(seal));
}
```

**File:** `web/src/wall.ts`
```typescript
import { el, picture } from './dom';
import { sitHref } from './routes';
import { type Hemisphere, seasonTint } from './season';
import type { Theme } from './theme';
import type { Listed, Listing } from './types';

export interface MonthGroup {
  label: string;
  sits: Listed[];
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Sits grouped by the month of their own local date, keeping the listing's newest-first order. */
export function byMonth(sits: Listed[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  for (const sit of sits) {
    const [year, month] = sit.summary.startedAt.split('-');
    const label = `${MONTHS[Number(month) - 1]} ${year}`;
    const last = groups[groups.length - 1];
    if (last?.label === label) last.sits.push(sit);
    else groups.push({ label, sits: [sit] });
  }
  return groups;
}

/** "Thu 17 · 6:40 am", in the sit's own local time. */
export function tileDate(startedAt: string): string {
  const [year, month, day] = startedAt.slice(0, 10).split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday} ${day} · ${clockTime(startedAt)}`;
}

export function clockTime(startedAt: string): string {
  const hour = Number(startedAt.slice(11, 13));
  const minute = startedAt.slice(14, 16);
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? 'am' : 'pm'}`;
}

export function lengthText(secs: number): string {
  return secs < 60 ? '<1 min' : `${Math.round(secs / 60)} min`;
}

export interface WallLook {
  theme: Theme;
  hemisphere: Hemisphere;
  draw: (sit: Listed, theme: Theme) => string;
}

export function wallPage(listing: Listing, look: WallLook): HTMLElement {
  const page = el('section', { class: 'wall-page' });
  if (listing.sits.length === 0) {
    page.append(el('p', { class: 'empty' }, 'No sits yet. Record one with ', el('code', {}, 'pulse sit'), '.'));
  }
  for (const group of byMonth(listing.sits)) {
    page.append(el('h2', { class: 'month' }, group.label));
    const grid = el('div', { class: 'wall' });
    for (const sit of group.sits) grid.append(tile(sit, look));
    page.append(grid);
  }
  if (listing.problems.length > 0) {
    const list = el('ul', { class: 'problems' });
    for (const problem of listing.problems) list.append(el('li', {}, problem));
    page.append(el('p', { class: 'problems-title' }, 'Couldn’t read:'), list);
  }
  return page;
}

function tile(sit: Listed, look: WallLook): HTMLElement {
  const about = `${sit.summary.practice} · ${lengthText(sit.summary.durationSecs)}`;
  const link = el(
    'a',
    { class: 'tile', href: sitHref(sit.file), 'aria-label': `${tileDate(sit.summary.startedAt)}, ${about}` },
    picture(look.draw(sit, look.theme), 'tile-seal'),
    el('span', { class: 'tile-date' }, tileDate(sit.summary.startedAt)),
    el('span', { class: 'tile-about', 'aria-hidden': 'true' }, about),
  );
  link.style.background = seasonTint(sit.summary.startedAt.slice(0, 10), look.hemisphere, look.theme);
  return link;
}
```

**File:** `web/src/sit.ts`
```typescript
import { el, picture } from './dom';
import type { Theme } from './theme';
import type { Opened } from './types';
import { clockTime, lengthText } from './wall';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "Thursday 17 December 2026 · 6:40 am · zazen · 20 min", in the sit's own local time. */
export function metaLine(startedAt: string, practice: string, durationSecs: number): string {
  const [year, month, day] = startedAt.slice(0, 10).split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  const date = `${weekday} ${day} ${MONTHS[month - 1]} ${year}`;
  return `${date} · ${clockTime(startedAt)} · ${practice} · ${lengthText(durationSecs)}`;
}

export interface SitLook {
  theme: Theme;
  draw: (opened: Opened, theme: Theme) => string;
}

export function sitPage(opened: Opened, look: SitLook): HTMLElement {
  const { summary, seal } = opened;
  return el(
    'article',
    { class: 'sit-page' },
    picture(look.draw(opened, look.theme), 'cover'),
    el('p', { class: 'meta' }, metaLine(summary.startedAt, summary.practice, summary.durationSecs)),
    seal.caption.note ? el('p', { class: 'note' }, seal.caption.note) : null,
  );
}
```

**File:** `web/src/main.ts`
```typescript
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import './style.css';

import { el } from './dom';
import { parseRoute } from './routes';
import { guessHemisphere, type Hemisphere, HEMISPHERE_KEY } from './season';
import { sitPage } from './sit';
import { FolderStore, type SessionStore, StoreError } from './store';
import { chosenTheme, otherTheme, type Theme, THEME_KEY } from './theme';
import { captureToken } from './token';
import { wallPage } from './wall';
import { loadCore, open, sealPicture } from './wasm';

interface Page {
  store: SessionStore;
  theme: Theme;
  hemisphere: Hemisphere;
}

async function boot(): Promise<void> {
  const { token, route } = captureToken(location.hash, localStorage);
  if (location.hash !== route) history.replaceState(null, '', route);
  const prefersDark = matchMedia('(prefers-color-scheme: dark)').matches;
  const saved = localStorage.getItem(HEMISPHERE_KEY);
  const page: Page = {
    store: new FolderStore(token),
    theme: chosenTheme(localStorage.getItem(THEME_KEY), prefersDark),
    hemisphere:
      saved === 'north' || saved === 'south'
        ? saved
        : guessHemisphere(Intl.DateTimeFormat().resolvedOptions().timeZone),
  };
  await loadCore();
  addEventListener('hashchange', () => void render(page));
  await render(page);
}

async function render(page: Page): Promise<void> {
  document.documentElement.dataset.theme = page.theme;
  const app = document.getElementById('app')!;
  const main = el('main', {});
  app.replaceChildren(header(page), main, footer(page));
  const route = parseRoute(location.hash);
  try {
    if (route.page === 'wall') {
      const listing = await page.store.list();
      main.append(
        wallPage(listing, {
          theme: page.theme,
          hemisphere: page.hemisphere,
          draw: (sit, theme) => sealPicture(sit.seal, theme),
        }),
      );
    } else {
      const opened = open(await page.store.get(route.file));
      main.append(
        el('a', { class: 'back', href: '#/' }, '← all sits'),
        sitPage(opened, { theme: page.theme, draw: (o, theme) => sealPicture(o.seal, theme) }),
      );
    }
  } catch (err) {
    const message = err instanceof StoreError || err instanceof Error ? err.message : String(err);
    main.append(el('p', { class: 'notice' }, message), el('a', { class: 'back', href: '#/' }, '← all sits'));
  }
}

function header(page: Page): HTMLElement {
  const toggle = el('button', { class: 'theme', type: 'button', 'aria-label': 'Switch light and dark' }, '◐');
  toggle.addEventListener('click', () => {
    page.theme = otherTheme(page.theme);
    localStorage.setItem(THEME_KEY, page.theme);
    void render(page);
  });
  return el('header', {}, el('a', { class: 'word', href: '#/' }, 'pulse'), toggle);
}

function footer(page: Page): HTMLElement {
  const other: Hemisphere = page.hemisphere === 'north' ? 'south' : 'north';
  const flip = el('button', { class: 'link', type: 'button' }, `use the ${other}ern seasons`);
  flip.addEventListener('click', () => {
    page.hemisphere = other;
    localStorage.setItem(HEMISPHERE_KEY, other);
    void render(page);
  });
  return el('footer', {}, `Seasons follow the ${page.hemisphere}ern hemisphere · `, flip);
}

void boot();
```

**File:** `web/src/style.css`
```css
:root {
  --paper: #f3f1eb;
  --ink: #2c241e;
  --quiet: rgba(44, 36, 30, 0.62);
  --line: rgba(128, 120, 110, 0.22);
  --display: 'Cormorant Garamond', Georgia, serif;
  --ui: 'Lato', 'Helvetica Neue', sans-serif;
  color-scheme: light;
}

[data-theme='dark'] {
  --paper: #12161d;
  --ink: #e8e1d5;
  --quiet: rgba(232, 225, 213, 0.62);
  color-scheme: dark;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--ui);
}

a {
  color: inherit;
}

#app {
  max-width: 960px;
  margin: 0 auto;
  padding: 16px 24px 32px;
}

header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.word {
  font-family: var(--display);
  font-size: 28px;
  text-decoration: none;
}

button.theme,
button.link {
  background: none;
  border: none;
  color: var(--quiet);
  cursor: pointer;
  font: inherit;
  padding: 4px;
}

button.theme {
  font-size: 18px;
}

button.link {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.month {
  font-family: var(--display);
  font-weight: 400;
  font-size: 24px;
  margin: 24px 0 10px;
}

.wall {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 12px;
}

.tile {
  position: relative;
  display: block;
  border-radius: 6px;
  padding: 8px 8px 6px;
  text-decoration: none;
  text-align: center;
}

.tile-seal svg {
  display: block;
  width: 100%;
  height: auto;
}

.tile-date {
  font-size: 11px;
  color: var(--quiet);
}

.tile-about {
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translateX(-50%);
  background: var(--ink);
  color: var(--paper);
  font-size: 11px;
  padding: 4px 8px;
  border-radius: 4px;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.15s;
}

.tile:hover .tile-about,
.tile:focus-visible .tile-about {
  opacity: 1;
}

.empty,
.notice {
  font-family: var(--display);
  font-size: 21px;
  margin: 48px 0 16px;
}

.problems-title,
.problems {
  color: var(--quiet);
  font-size: 12px;
}

footer {
  margin-top: 40px;
  color: var(--quiet);
  font-size: 12px;
}

.back {
  display: inline-block;
  margin: 12px 0;
  font-size: 13px;
  color: var(--quiet);
}

.sit-page {
  max-width: 640px;
  margin: 0 auto;
  text-align: center;
}

.cover svg {
  display: block;
  width: 100%;
  height: auto;
}

.meta {
  font-size: 11px;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  color: var(--quiet);
  margin: 6px 0 4px;
}

.note {
  font-family: var(--display);
  font-style: italic;
  font-size: 22px;
  margin: 4px 0 20px;
}

@media (prefers-reduced-motion: reduce) {
  * {
    transition: none !important;
    animation: none !important;
  }
}
```

In `docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md`, section 4, replace:

```markdown
- `pulse open` opens `http://127.0.0.1:<port>/#token=<token>`. On boot the app moves the token into `sessionStorage`, replaces the hash with `#/`, and sends it as `X-Pulse-Token` on every API call.
```

with:

```markdown
- `pulse open` opens `http://127.0.0.1:<port>/#token=<token>`. On boot the app moves the token into `localStorage`, replaces the hash with `#/`, and sends it as `X-Pulse-Token` on every API call. `localStorage` rather than `sessionStorage`, because a tile opened in a new tab starts with empty session storage; each launch has its own random port and so its own origin, so a stored token never outlives its launch's origin.
```

- [ ] **Step 5: Run them and watch them pass**

Run: `cd web && npx vitest run && npm run build`
Expected: `8 passed (8)` files, `24 passed` tests; the build runs the wasm script, `tsc --noEmit` passes, and Vite writes `dist/` with the fonts, the wasm, one CSS and one JS file.

Then look at it: `cargo build`, then with `HOME`, `XDG_DATA_HOME` and `XDG_CONFIG_HOME` pointed at a scratch folder holding a few simulated sits (`pulse sit --simulate --minutes 1` a few times, or copies of session files), run `./target/debug/pulse open --simulated` and open the printed address.
Expected: the wall shows each seal on winter-tinted paper under its month, hovering shows "practice · minutes", a click opens the sit's seal, meta line, and note.

- [ ] **Step 6: Check and commit**

Run: `cd web && npx vitest run && npx tsc --noEmit && cd .. && cargo test --workspace`
Expected: all pass. `git status` shows no `web/node_modules`, `web/dist`, or `web/src/wasm`.

```bash
git add web docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md
git commit -m "Show every sit's seal on a season-tinted wall

pulse open lands on the seal wall: sits grouped by the month they were
sat in, each seal drawn by the core on paper tinted for its season, with
the hemisphere guessed from the browser's time zone and a toggle to flip
it. The page takes its key from the address, keeps it for this launch,
and sends it with every request; when the key or the server is gone it says
so plainly. Text from sit files is always inserted as text.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 11: Finish the sit page: legend, details, downloads, and delete

**Files:**
- Create: `web/src/legend.ts`, `downloads.ts`, `trash.ts`, `words.ts`
- Modify: `web/src/sit.ts` (legend on the cover, details, Keep), `main.ts` (fonts, downloads, delete, toast, live theme), `theme.ts` (`PAPER`, `TEXT`), `style.css`
- Test: `web/src/legend.test.ts`, `downloads.test.ts`, `trash.test.ts`, `pages.test.ts`

**Interfaces:**
- Consumes: Task 10's modules; `plotterPicture`, `hankoPicture` (Task 10's `wasm.ts`).
- Produces: `LEGEND_FONT_SIZE`, `LEGEND_FONT`, `fitLegend(note, room, measure)`, `legendPath(legend)`; `downloadName(startedAt, practice, kind, extension)`, `saveFile`, `svgImage`, `canvas`, `png`, `sealPng`; `trashWithUndo(store, file, feedback)`, `Feedback { show, goTo }`; `wordsPng(words)`; `legendText(opened, measure)`, `sitPage(opened, look, actions)` with `SitLook { theme, draw, measure }` and `SitActions { download, downloadSession, remove }`; `PAPER`, `TEXT`.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/legend.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { fitLegend, legendPath } from './legend';

const byChars = (text: string) => Array.from(text).length;

describe('the legend', () => {
  it('keeps a note that fits', () => {
    expect(fitLegend('rain on the roof', 20, byChars)).toBe('rain on the roof');
    expect(fitLegend('', 20, byChars)).toBe('');
  });

  it('cuts a long note where it stops fitting and ends it with an ellipsis', () => {
    const fitted = fitLegend('the first ten minutes were all planning', 14, byChars);
    expect(fitted).toBe('the first ten…');
    expect(byChars(fitted)).toBeLessThanOrEqual(14);
  });

  it('never leaves a space before the ellipsis or splits a character', () => {
    expect(fitLegend('one two three', 9, byChars)).toBe('one two…');
    expect(fitLegend('🌧🌧🌧🌧🌧', 4, byChars)).toBe('🌧🌧🌧…');
  });

  it('runs clockwise from the start of the legend circle', () => {
    const d = legendPath({ radius: 0.494, start: 0, sweep: Math.PI * 1.5 });
    expect(d.startsWith('M0.9940 0.5000 A0.494 0.494 0 0 1')).toBe(true);
    expect(d.match(/A/g)).toHaveLength(2);
    expect(d.endsWith('0.5000 0.0060')).toBe(true);
  });
});
```

**File:** `web/src/downloads.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { downloadName } from './downloads';

describe('download names', () => {
  it('name the sit by its local start, practice, and kind', () => {
    expect(downloadName('2026-12-17T06:40:00+09:00', 'zazen', 'hanko', 'png')).toBe(
      'pulse-2026-12-17-0640-zazen-hanko.png',
    );
    expect(downloadName('2026-12-16T21:10:00-08:00', 'body-scan', 'plotter', 'svg')).toBe(
      'pulse-2026-12-16-2110-body-scan-plotter.svg',
    );
  });

  it('keep any practice name safe for a file name', () => {
    expect(downloadName('2026-12-17T06:40:00Z', 'Open Awareness / evening!', 'seal', 'png')).toBe(
      'pulse-2026-12-17-0640-open-awareness-evening-seal.png',
    );
    expect(downloadName('2026-12-17T06:40:00Z', '../..', 'seal', 'png')).toBe('pulse-2026-12-17-0640-sit-seal.png');
  });
});
```

**File:** `web/src/trash.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { trashWithUndo } from './trash';
import { StoreError } from './store';

function fakeStore(failTrash = false) {
  const calls: string[] = [];
  return {
    calls,
    trash: async (file: string) => {
      calls.push(`trash ${file}`);
      if (failTrash) throw new StoreError('failed', "couldn't move it");
      return 'in-trash.pulse.json';
    },
    restore: async (name: string) => {
      calls.push(`restore ${name}`);
      return 'back.pulse.json';
    },
  };
}

describe('deleting a sit', () => {
  it('moves it to the trash, goes back to the wall, and offers undo', async () => {
    const store = fakeStore();
    const shown: { message: string; undo?: () => Promise<void> }[] = [];
    const moves: string[] = [];
    await trashWithUndo(store, 'a.pulse.json', {
      show: (message, undo) => void shown.push({ message, undo }),
      goTo: (hash) => void moves.push(hash),
    });
    expect(store.calls).toEqual(['trash a.pulse.json']);
    expect(moves).toEqual(['#/']);
    expect(shown[0]?.message).toBe('moved to trash');
    await shown[0]?.undo?.();
    expect(store.calls).toEqual(['trash a.pulse.json', 'restore in-trash.pulse.json']);
    expect(moves).toEqual(['#/', '#/']);
  });

  it('keeps the sit where it was and says why when the move fails', async () => {
    const store = fakeStore(true);
    const shown: { message: string; undo?: () => Promise<void> }[] = [];
    const moves: string[] = [];
    await trashWithUndo(store, 'a.pulse.json', {
      show: (message, undo) => void shown.push({ message, undo }),
      goTo: (hash) => void moves.push(hash),
    });
    expect(moves).toEqual([]);
    expect(shown).toEqual([{ message: "couldn't move it", undo: undefined }]);
  });
});
```

**File:** `web/src/pages.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sitPage } from './sit';
import type { Listed, Opened } from './types';
import { wallPage } from './wall';

const MARKUP = '<img src=x onerror="alert(1)"> & <b>';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g stroke="#123456"></g></svg>';

function listed(practice: string): Listed {
  return {
    file: '2026-12-17_0640_zazen.pulse.json',
    summary: { startedAt: '2026-12-17T06:40:00+09:00', practice, durationSecs: 1200 },
    seal: {},
  } as unknown as Listed;
}

const LOOK = { theme: 'dark' as const, draw: () => SVG, measure: (text: string) => text.length * 0.01 };
const ACTIONS = { download: () => {}, downloadSession: () => {}, remove: () => {} };

function opened(note: string | null): Opened {
  return {
    summary: { startedAt: '2026-12-17T06:40:00+09:00', practice: MARKUP, durationSecs: 1200 },
    rows: [{ label: 'movement', value: '<i>1 moment</i>', explanation: '' }],
    seal: { practice: 'zazen', startAngle: 0, caption: { minutes: 20, practice: 'zazen', startedAt: '', note } },
    legend: { radius: 0.494, start: 0, sweep: 6 },
  } as unknown as Opened;
}

describe('text from sit files', () => {
  it('shows on the wall as text, never as markup', () => {
    const page = wallPage(
      { sits: [listed(MARKUP)], problems: [`<b>odd</b>.pulse.json: not a pulse session file`] },
      { theme: 'light', hemisphere: 'north', draw: () => SVG },
    );
    expect(page.querySelector('img, b')).toBeNull();
    expect(page.querySelector('.tile-about')?.textContent).toBe(`${MARKUP} · 20 min`);
    expect(page.querySelector('.problems li')?.textContent).toContain('<b>odd</b>');
  });

  it('shows on the sit page, its legend, and its details as text, never as markup', () => {
    const note = '<script>alert(1)</script> & rain';
    const page = sitPage(opened(note), LOOK, ACTIONS);
    expect(page.querySelector('script, img, b, i')).toBeNull();
    expect(page.querySelector('.note')?.textContent).toBe(note);
    expect(page.querySelector('.meta')?.textContent).toContain(MARKUP);
    expect(page.querySelector('.cover textPath')?.textContent).toBe(note);
    expect(page.querySelector('.cover text')?.getAttribute('fill')).toBe('#123456');
    expect(page.querySelector('table.rows')?.textContent).toContain('<i>1 moment</i>');
  });
});

describe('a sit without a note', () => {
  it('has no legend and no note line', () => {
    const page = sitPage(opened(null), LOOK, ACTIONS);
    expect(page.querySelector('.cover text')).toBeNull();
    expect(page.querySelector('.note')).toBeNull();
    expect(page.querySelector('.meta')).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run`
Expected: `4 failed | 7 passed (11)` files: legend, downloads, and trash fail to resolve their modules, and `pages.test.ts` fails "shows on the sit page, its legend, and its details as text, never as markup" (no legend and no details yet).

- [ ] **Step 3: Implement**

**File:** `web/src/legend.ts`
```typescript
import type { Legend } from './types';

export const LEGEND_FONT_SIZE = 0.026;
export const LEGEND_FONT = "'Cormorant Garamond', Georgia, serif";

/**
 * The note as it fits on the legend circle: whole if it fits, otherwise cut at
 * the last whole character that leaves room for an ellipsis.
 */
export function fitLegend(note: string, room: number, measure: (text: string) => number): string {
  if (measure(note) <= room) return note;
  const chars = Array.from(note);
  const cut = (count: number) => `${chars.slice(0, count).join('').trimEnd()}…`;
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measure(cut(mid)) <= room) low = mid;
    else high = mid - 1;
  }
  return low === 0 ? '' : cut(low);
}

/** The circle the legend runs along, clockwise from `start` through `sweep`. */
export function legendPath(legend: Legend): string {
  const point = (angle: number) =>
    `${(0.5 + legend.radius * Math.cos(angle)).toFixed(4)} ${(0.5 + legend.radius * Math.sin(angle)).toFixed(4)}`;
  const arc = (angle: number) => `A${legend.radius} ${legend.radius} 0 0 1 ${point(angle)}`;
  const middle = legend.start + legend.sweep / 2;
  return `M${point(legend.start)} ${arc(middle)} ${arc(legend.start + legend.sweep)}`;
}
```

**File:** `web/src/downloads.ts`
```typescript
export type Kind = 'seal' | 'words' | 'plotter' | 'hanko';

/** "pulse-2026-12-17-0640-zazen-hanko.png", from the sit's own local start. */
export function downloadName(startedAt: string, practice: string, kind: Kind, extension: string): string {
  const date = startedAt.slice(0, 10);
  const time = startedAt.slice(11, 13) + startedAt.slice(14, 16);
  const slug =
    practice
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'sit';
  return `pulse-${date}-${time}-${slug}-${kind}.${extension}`;
}

export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function svgImage(svg: string, size: number): Promise<HTMLImageElement> {
  const sized = svg.replace('<svg ', `<svg width="${size}" height="${size}" `);
  const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }));
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  return image;
}

export function canvas(width: number, height: number, paper: string | null): CanvasRenderingContext2D {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const context = element.getContext('2d')!;
  if (paper) {
    context.fillStyle = paper;
    context.fillRect(0, 0, width, height);
  }
  return context;
}

export function png(context: CanvasRenderingContext2D): Promise<Blob> {
  return new Promise((resolve, reject) =>
    context.canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("couldn't draw the picture"))), 'image/png'),
  );
}

/** A seal SVG drawn alone on a square canvas. */
export async function sealPng(svg: string, size: number, paper: string | null): Promise<Blob> {
  const context = canvas(size, size, paper);
  context.drawImage(await svgImage(svg, size), 0, 0, size, size);
  return png(context);
}
```

**File:** `web/src/trash.ts`
```typescript
import type { SessionStore } from './store';

export interface Feedback {
  show(message: string, undo?: () => Promise<void>): void;
  goTo(hash: string): void;
}

/**
 * Deleting a sit moves it to the trash and returns to the wall with an undo.
 * If the move fails, the sit stays where it was and the page says why.
 */
export async function trashWithUndo(
  store: Pick<SessionStore, 'trash' | 'restore'>,
  file: string,
  feedback: Feedback,
): Promise<void> {
  let name: string;
  try {
    name = await store.trash(file);
  } catch (err) {
    feedback.show(err instanceof Error ? err.message : String(err));
    return;
  }
  feedback.goTo('#/');
  feedback.show('moved to trash', async () => {
    try {
      await store.restore(name);
      feedback.goTo('#/');
    } catch (err) {
      feedback.show(err instanceof Error ? err.message : String(err));
    }
  });
}
```

**File:** `web/src/words.ts`
```typescript
import { canvas, png, svgImage } from './downloads';
import { LEGEND_FONT, LEGEND_FONT_SIZE } from './legend';
import type { Legend } from './types';

const WIDTH = 2048;
const HEIGHT = 2560;
// The page's seal SVG spans -0.06 to 1.06 of the seal's unit square.
const VIEW_START = -0.06;
const VIEW_SIZE = 1.12;
const NOTE_LINES = 4;

export interface Words {
  seal: string;
  legend: Legend;
  legendText: string;
  meta: string;
  note: string;
  paper: string;
  ink: string;
  text: string;
}

/** The cover as a picture: the seal with its legend, then the meta line and the note. */
export async function wordsPng(words: Words): Promise<Blob> {
  const context = canvas(WIDTH, HEIGHT, words.paper);
  context.drawImage(await svgImage(words.seal, WIDTH), 0, 0, WIDTH, WIDTH);
  const scale = WIDTH / VIEW_SIZE;
  const center = (0.5 - VIEW_START) * scale;
  drawLegend(context, words, center, words.legend.radius * scale, LEGEND_FONT_SIZE * scale);

  context.globalAlpha = 1;
  context.fillStyle = words.text;
  context.textAlign = 'center';
  context.font = '700 30px Lato, sans-serif';
  context.letterSpacing = '4px';
  context.fillText(words.meta.toUpperCase(), WIDTH / 2, WIDTH + 70);
  context.letterSpacing = '0px';
  context.font = `italic 64px ${LEGEND_FONT}`;
  wrap(context, words.note, WIDTH - 320).forEach((line, i) => {
    context.fillText(line, WIDTH / 2, WIDTH + 170 + i * 82);
  });
  return png(context);
}

function drawLegend(
  context: CanvasRenderingContext2D,
  words: Words,
  center: number,
  radius: number,
  size: number,
): void {
  context.fillStyle = words.ink;
  context.globalAlpha = 0.85;
  context.font = `italic ${size}px ${LEGEND_FONT}`;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  let angle = words.legend.start;
  for (const char of Array.from(words.legendText)) {
    const width = context.measureText(char).width;
    const middle = angle + width / 2 / radius;
    context.save();
    context.translate(center + radius * Math.cos(middle), center + radius * Math.sin(middle));
    context.rotate(middle + Math.PI / 2);
    context.fillText(char, 0, 0);
    context.restore();
    angle += width / radius;
  }
}

function wrap(context: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && context.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= NOTE_LINES) return lines;
  const kept = lines.slice(0, NOTE_LINES);
  kept[NOTE_LINES - 1] = `${kept[NOTE_LINES - 1]}…`;
  return kept;
}
```

**File:** `web/src/theme.ts`
```typescript
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'pulse-theme';

export function chosenTheme(saved: string | null, prefersDark: boolean): Theme {
  if (saved === 'light' || saved === 'dark') return saved;
  return prefersDark ? 'dark' : 'light';
}

export function otherTheme(theme: Theme): Theme {
  return theme === 'light' ? 'dark' : 'light';
}

export const PAPER: Record<Theme, string> = { light: '#F3F1EB', dark: '#12161D' };
export const TEXT: Record<Theme, string> = { light: '#2C241E', dark: '#E8E1D5' };
```

**File:** `web/src/sit.ts`
```typescript
import { el, picture } from './dom';
import type { Kind } from './downloads';
import { fitLegend, LEGEND_FONT, LEGEND_FONT_SIZE, legendPath } from './legend';
import type { Theme } from './theme';
import type { Legend, Opened, Row } from './types';
import { clockTime, lengthText } from './wall';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SVG = 'http://www.w3.org/2000/svg';

/** "Thursday 17 December 2026 · 6:40 am · zazen · 20 min", in the sit's own local time. */
export function metaLine(startedAt: string, practice: string, durationSecs: number): string {
  const [year, month, day] = startedAt.slice(0, 10).split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  const date = `${weekday} ${day} ${MONTHS[month - 1]} ${year}`;
  return `${date} · ${clockTime(startedAt)} · ${practice} · ${lengthText(durationSecs)}`;
}

export interface SitLook {
  theme: Theme;
  draw: (opened: Opened, theme: Theme) => string;
  measure: (text: string) => number;
}

export interface SitActions {
  download(kind: Kind): void;
  downloadSession(): void;
  remove(): void;
}

/** The note as it runs around this sit's cover. */
export function legendText(opened: Opened, measure: (text: string) => number): string {
  const note = opened.seal.caption.note ?? '';
  return fitLegend(note, opened.legend.sweep * opened.legend.radius, measure);
}

export function sitPage(opened: Opened, look: SitLook, actions: SitActions): HTMLElement {
  const { summary, seal } = opened;
  const cover = picture(look.draw(opened, look.theme), 'cover');
  addLegend(cover, opened.legend, legendText(opened, look.measure));
  return el(
    'article',
    { class: 'sit-page' },
    cover,
    el('p', { class: 'meta' }, metaLine(summary.startedAt, summary.practice, summary.durationSecs)),
    seal.caption.note ? el('p', { class: 'note' }, seal.caption.note) : null,
    details(opened.rows),
    keep(actions),
  );
}

function addLegend(cover: HTMLElement, legend: Legend, text: string): void {
  const svg = cover.querySelector('svg');
  if (!svg || !text) return;
  const ink = svg.querySelector('g')?.getAttribute('stroke') ?? 'currentColor';
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('id', 'legend');
  path.setAttribute('d', legendPath(legend));
  path.setAttribute('fill', 'none');
  const defs = document.createElementNS(SVG, 'defs');
  defs.append(path);
  const along = document.createElementNS(SVG, 'textPath');
  along.setAttribute('href', '#legend');
  along.textContent = text;
  const label = document.createElementNS(SVG, 'text');
  label.setAttribute('font-family', LEGEND_FONT);
  label.setAttribute('font-style', 'italic');
  label.setAttribute('font-size', String(LEGEND_FONT_SIZE));
  label.setAttribute('fill', ink);
  label.setAttribute('fill-opacity', '0.85');
  label.append(along);
  svg.append(defs, label);
}

function details(rows: Row[]): HTMLElement {
  const table = el('table', { class: 'rows' });
  for (const row of rows) {
    table.append(
      el(
        'tr',
        {},
        el('td', { class: 'label' }, row.label),
        el('td', {}, row.value, row.explanation ? el('span', { class: 'why' }, row.explanation) : null),
      ),
    );
  }
  return el('details', { class: 'details' }, el('summary', {}, 'Details'), table);
}

function keep(actions: SitActions): HTMLElement {
  const button = (label: string, run: () => void, className = 'link') => {
    const node = el('button', { class: className, type: 'button' }, label);
    node.addEventListener('click', run);
    return node;
  };
  return el(
    'section',
    { class: 'keep' },
    el('h3', {}, 'Keep'),
    el(
      'p',
      {},
      button('seal as PNG', () => actions.download('seal')),
      button('with its words', () => actions.download('words')),
      button('plotter SVG', () => actions.download('plotter')),
      button('hanko', () => actions.download('hanko')),
      button('session file', () => actions.downloadSession()),
    ),
    el('p', {}, button('delete this sit…', () => actions.remove(), 'link quiet')),
  );
}
```

**File:** `web/src/main.ts`
```typescript
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import './style.css';

import { el } from './dom';
import { downloadName, type Kind, saveFile, sealPng } from './downloads';
import { LEGEND_FONT, LEGEND_FONT_SIZE } from './legend';
import { parseRoute } from './routes';
import { guessHemisphere, type Hemisphere, HEMISPHERE_KEY } from './season';
import { legendText, metaLine, sitPage } from './sit';
import { FolderStore, type SessionStore } from './store';
import { chosenTheme, otherTheme, PAPER, TEXT, type Theme, THEME_KEY } from './theme';
import { captureToken } from './token';
import { type Feedback, trashWithUndo } from './trash';
import type { Opened } from './types';
import { wallPage } from './wall';
import { hankoPicture, loadCore, open, plotterPicture, sealPicture } from './wasm';
import { wordsPng } from './words';

const TOAST_MS = 8000;

interface Page {
  store: SessionStore;
  theme: Theme;
  hemisphere: Hemisphere;
}

async function boot(): Promise<void> {
  const { token, route } = captureToken(location.hash, localStorage);
  if (location.hash !== route) history.replaceState(null, '', route);
  const system = matchMedia('(prefers-color-scheme: dark)');
  const saved = localStorage.getItem(HEMISPHERE_KEY);
  const page: Page = {
    store: new FolderStore(token),
    theme: chosenTheme(localStorage.getItem(THEME_KEY), system.matches),
    hemisphere:
      saved === 'north' || saved === 'south'
        ? saved
        : guessHemisphere(Intl.DateTimeFormat().resolvedOptions().timeZone),
  };
  await loadCore();
  addEventListener('hashchange', () => void render(page));
  system.addEventListener('change', () => {
    const theme = chosenTheme(localStorage.getItem(THEME_KEY), system.matches);
    if (theme !== page.theme) {
      page.theme = theme;
      void render(page);
    }
  });
  await render(page);
}

async function render(page: Page): Promise<void> {
  document.documentElement.dataset.theme = page.theme;
  const app = document.getElementById('app')!;
  const main = el('main', {});
  app.replaceChildren(header(page), main, footer(page));
  const route = parseRoute(location.hash);
  try {
    if (route.page === 'wall') {
      const listing = await page.store.list();
      main.append(
        wallPage(listing, {
          theme: page.theme,
          hemisphere: page.hemisphere,
          draw: (sit, theme) => sealPicture(sit.seal, theme),
        }),
      );
    } else {
      const session = await page.store.get(route.file);
      const opened = open(session);
      await document.fonts.load(`italic 100px ${LEGEND_FONT}`);
      const measure = measurer();
      main.append(
        el('a', { class: 'back', href: '#/' }, '← all sits'),
        sitPage(
          opened,
          { theme: page.theme, draw: (o, theme) => sealPicture(o.seal, theme), measure },
          {
            download: (kind) => void download(kind, opened, page.theme, measure).catch(failed),
            downloadSession: () => saveFile(new Blob([session], { type: 'application/json' }), route.file),
            remove: () => void trashWithUndo(page.store, route.file, feedback(page)),
          },
        ),
      );
    }
  } catch (err) {
    main.append(el('p', { class: 'notice' }, message(err)), el('a', { class: 'back', href: '#/' }, '← all sits'));
  }
}

function measurer(): (text: string) => number {
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = `italic 100px ${LEGEND_FONT}`;
  return (text) => (context.measureText(text).width / 100) * LEGEND_FONT_SIZE;
}

async function download(kind: Kind, opened: Opened, theme: Theme, measure: (text: string) => number): Promise<void> {
  const { summary, seal } = opened;
  const name = (extension: string) => downloadName(summary.startedAt, summary.practice, kind, extension);
  if (kind === 'seal') {
    saveFile(await sealPng(sealPicture(seal, theme), 2048, PAPER[theme]), name('png'));
  } else if (kind === 'hanko') {
    saveFile(await sealPng(hankoPicture(seal), 1024, null), name('png'));
  } else if (kind === 'plotter') {
    saveFile(new Blob([plotterPicture(seal)], { type: 'image/svg+xml' }), name('svg'));
  } else {
    await document.fonts.load('700 30px Lato');
    const svg = sealPicture(seal, theme);
    const words = await wordsPng({
      seal: svg,
      legend: opened.legend,
      legendText: legendText(opened, measure),
      meta: metaLine(summary.startedAt, summary.practice, summary.durationSecs),
      note: seal.caption.note ?? '',
      paper: PAPER[theme],
      ink: svg.match(/stroke="(#[0-9a-f]{6})"/)?.[1] ?? TEXT[theme],
      text: TEXT[theme],
    });
    saveFile(words, name('png'));
  }
}

function feedback(page: Page): Feedback {
  return {
    show: toast,
    goTo: (hash) => {
      if (location.hash === hash) void render(page);
      else location.hash = hash;
    },
  };
}

function toast(text: string, undo?: () => Promise<void>): void {
  document.querySelector('.toast')?.remove();
  const note = el('div', { class: 'toast', role: 'status' }, text);
  if (undo) {
    const button = el('button', { class: 'link', type: 'button' }, 'undo');
    button.addEventListener('click', () => {
      note.remove();
      void undo();
    });
    note.append(' · ', button);
  }
  document.body.append(note);
  setTimeout(() => note.remove(), TOAST_MS);
}

function failed(err: unknown): void {
  toast(message(err));
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function header(page: Page): HTMLElement {
  const toggle = el('button', { class: 'theme', type: 'button', 'aria-label': 'Switch light and dark' }, '◐');
  toggle.addEventListener('click', () => {
    page.theme = otherTheme(page.theme);
    localStorage.setItem(THEME_KEY, page.theme);
    void render(page);
  });
  return el('header', {}, el('a', { class: 'word', href: '#/' }, 'pulse'), toggle);
}

function footer(page: Page): HTMLElement {
  const other: Hemisphere = page.hemisphere === 'north' ? 'south' : 'north';
  const flip = el('button', { class: 'link', type: 'button' }, `use the ${other}ern seasons`);
  flip.addEventListener('click', () => {
    page.hemisphere = other;
    localStorage.setItem(HEMISPHERE_KEY, other);
    void render(page);
  });
  return el('footer', {}, `Seasons follow the ${page.hemisphere}ern hemisphere · `, flip);
}

void boot();
```

**File:** `web/src/style.css`
```css
:root {
  --paper: #f3f1eb;
  --ink: #2c241e;
  --quiet: rgba(44, 36, 30, 0.62);
  --line: rgba(128, 120, 110, 0.22);
  --display: 'Cormorant Garamond', Georgia, serif;
  --ui: 'Lato', 'Helvetica Neue', sans-serif;
  color-scheme: light;
}

[data-theme='dark'] {
  --paper: #12161d;
  --ink: #e8e1d5;
  --quiet: rgba(232, 225, 213, 0.62);
  color-scheme: dark;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--ui);
}

a {
  color: inherit;
}

#app {
  max-width: 960px;
  margin: 0 auto;
  padding: 16px 24px 32px;
}

header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.word {
  font-family: var(--display);
  font-size: 28px;
  text-decoration: none;
}

button.theme,
button.link {
  background: none;
  border: none;
  color: var(--quiet);
  cursor: pointer;
  font: inherit;
  padding: 4px;
}

button.theme {
  font-size: 18px;
}

button.link {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.month {
  font-family: var(--display);
  font-weight: 400;
  font-size: 24px;
  margin: 24px 0 10px;
}

.wall {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 12px;
}

.tile {
  position: relative;
  display: block;
  border-radius: 6px;
  padding: 8px 8px 6px;
  text-decoration: none;
  text-align: center;
}

.tile-seal svg {
  display: block;
  width: 100%;
  height: auto;
}

.tile-date {
  font-size: 11px;
  color: var(--quiet);
}

.tile-about {
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translateX(-50%);
  background: var(--ink);
  color: var(--paper);
  font-size: 11px;
  padding: 4px 8px;
  border-radius: 4px;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.15s;
}

.tile:hover .tile-about,
.tile:focus-visible .tile-about {
  opacity: 1;
}

.empty,
.notice {
  font-family: var(--display);
  font-size: 21px;
  margin: 48px 0 16px;
}

.problems-title,
.problems {
  color: var(--quiet);
  font-size: 12px;
}

footer {
  margin-top: 40px;
  color: var(--quiet);
  font-size: 12px;
}

.back {
  display: inline-block;
  margin: 12px 0;
  font-size: 13px;
  color: var(--quiet);
}

.sit-page {
  max-width: 640px;
  margin: 0 auto;
  text-align: center;
}

.cover svg {
  display: block;
  width: 100%;
  height: auto;
}

.meta {
  font-size: 11px;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  color: var(--quiet);
  margin: 6px 0 4px;
}

.note {
  font-family: var(--display);
  font-style: italic;
  font-size: 22px;
  margin: 4px 0 20px;
}

.details {
  text-align: left;
  margin: 8px 0 16px;
}

.details summary {
  font-family: var(--display);
  font-size: 19px;
  cursor: pointer;
}

table.rows {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  margin-top: 6px;
}

table.rows td {
  padding: 5px 4px;
  vertical-align: top;
  border-top: 1px solid var(--line);
}

table.rows td.label {
  width: 130px;
  color: var(--quiet);
}

table.rows .why {
  display: block;
  color: var(--quiet);
  font-size: 12px;
}

.keep {
  text-align: left;
  font-size: 13px;
}

.keep h3 {
  font-family: var(--display);
  font-weight: 400;
  font-size: 19px;
  margin: 14px 0 4px;
}

.keep button.link {
  color: var(--ink);
  margin-right: 10px;
}

.keep button.quiet {
  color: var(--quiet);
}

.toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  background: var(--ink);
  color: var(--paper);
  font-size: 13px;
  padding: 8px 14px;
  border-radius: 6px;
}

.toast button.link {
  color: var(--paper);
  padding: 0;
}

@media (prefers-reduced-motion: reduce) {
  * {
    transition: none !important;
    animation: none !important;
  }
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run && npm run build`
Expected: `11 passed (11)` files, `33 passed` tests; the build passes.

Then look at it with `pulse open --simulated` as in Task 10: open a sit; the note runs around the rim from the hour-hand gap, outside the settling line; Details opens to the rows with their explanations; each Keep link downloads a file named like `pulse-2026-12-17-0640-zazen-hanko.png`; "with its words" shows the cover, legend, meta line, and note; delete returns to the wall with "moved to trash · undo", and undo brings the sit back (check `sits/` and `trash/`); switching the system between light and dark switches the page until ◐ is used.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run && npx tsc --noEmit && cd .. && cargo test --workspace`
Expected: all pass.

```bash
git add web
git commit -m "Finish the sit page: legend, details, downloads, and delete

The cover sets the note as a legend from the hour-hand gap, measured in
the real font so a long note ends cleanly at one full turn. Details show
the core's rows with their plain explanations. Keep offers the seal as a
PNG, the cover with its words, plotter line art, the vermilion hanko, and
the session file, each named for the sit. Delete moves the sit to the
trash and returns to the wall with an undo. The page now follows the
system's light or dark setting until one is chosen.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 12: Say what went wrong plainly on the page

**Files:**
- Modify: `web/src/dom.ts` (`spans`, `prose`), `main.ts` (messages through `prose`; the back link only on a sit page), `style.css` (`code`)
- Modify: `IMPLEMENTATION_PLAN.md` (Stage 3b-1 status)
- Test: `web/src/dom.test.ts`

**Interfaces:**
- Produces: `spans(message) -> { code: boolean; text: string }[]`; `prose(message) -> Node[]`.

- [ ] **Step 1: Write the failing test**

**File:** `web/src/dom.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { spans } from './dom';

describe('messages on the page', () => {
  it('set commands in backticks as code', () => {
    expect(spans("This page's key no longer works. Run `pulse open` again.")).toEqual([
      { code: false, text: "This page's key no longer works. Run " },
      { code: true, text: 'pulse open' },
      { code: false, text: ' again.' },
    ]);
  });

  it('leave plain messages and stray backticks as text', () => {
    expect(spans('moved to trash')).toEqual([{ code: false, text: 'moved to trash' }]);
    expect(spans('a `b')).toEqual([{ code: false, text: 'a `b' }]);
    expect(spans('`pulse sit`')).toEqual([{ code: true, text: 'pulse sit' }]);
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd web && npx vitest run`
Expected: `1 failed | 11 passed (12)` files; both `dom.test.ts` tests fail with `spans is not a function`.

- [ ] **Step 3: Implement**

**File:** `web/src/dom.ts`
```typescript
type Child = Node | string | null | undefined | false;

/** Builds an element. Strings become text nodes, never markup. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value !== undefined) node.setAttribute(name, value);
  }
  for (const child of children) {
    if (child) node.append(child);
  }
  return node;
}

/** A picture drawn by pulse's core. Only the core's own SVG goes through here. */
export function picture(svg: string, className: string): HTMLElement {
  const holder = el('div', { class: className });
  holder.innerHTML = svg;
  return holder;
}

/** A message split into plain text and `code` spans, as pulse writes its messages. */
export function spans(message: string): { code: boolean; text: string }[] {
  const parts = message.split('`');
  if (parts.length % 2 === 0) return [{ code: false, text: message }];
  return parts.map((text, i) => ({ code: i % 2 === 1, text })).filter((part) => part.text !== '');
}

/** A message as page content, with its `code` spans set as code. */
export function prose(message: string): Node[] {
  return spans(message).map((part) => (part.code ? el('code', {}, part.text) : document.createTextNode(part.text)));
}
```

**File:** `web/src/main.ts`
```typescript
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import './style.css';

import { el, prose } from './dom';
import { downloadName, type Kind, saveFile, sealPng } from './downloads';
import { LEGEND_FONT, LEGEND_FONT_SIZE } from './legend';
import { parseRoute } from './routes';
import { guessHemisphere, type Hemisphere, HEMISPHERE_KEY } from './season';
import { legendText, metaLine, sitPage } from './sit';
import { FolderStore, type SessionStore } from './store';
import { chosenTheme, otherTheme, PAPER, TEXT, type Theme, THEME_KEY } from './theme';
import { captureToken } from './token';
import { type Feedback, trashWithUndo } from './trash';
import type { Opened } from './types';
import { wallPage } from './wall';
import { hankoPicture, loadCore, open, plotterPicture, sealPicture } from './wasm';
import { wordsPng } from './words';

const TOAST_MS = 8000;

interface Page {
  store: SessionStore;
  theme: Theme;
  hemisphere: Hemisphere;
}

async function boot(): Promise<void> {
  const { token, route } = captureToken(location.hash, localStorage);
  if (location.hash !== route) history.replaceState(null, '', route);
  const system = matchMedia('(prefers-color-scheme: dark)');
  const saved = localStorage.getItem(HEMISPHERE_KEY);
  const page: Page = {
    store: new FolderStore(token),
    theme: chosenTheme(localStorage.getItem(THEME_KEY), system.matches),
    hemisphere:
      saved === 'north' || saved === 'south'
        ? saved
        : guessHemisphere(Intl.DateTimeFormat().resolvedOptions().timeZone),
  };
  await loadCore();
  addEventListener('hashchange', () => void render(page));
  system.addEventListener('change', () => {
    const theme = chosenTheme(localStorage.getItem(THEME_KEY), system.matches);
    if (theme !== page.theme) {
      page.theme = theme;
      void render(page);
    }
  });
  await render(page);
}

async function render(page: Page): Promise<void> {
  document.documentElement.dataset.theme = page.theme;
  const app = document.getElementById('app')!;
  const main = el('main', {});
  app.replaceChildren(header(page), main, footer(page));
  const route = parseRoute(location.hash);
  try {
    if (route.page === 'wall') {
      const listing = await page.store.list();
      main.append(
        wallPage(listing, {
          theme: page.theme,
          hemisphere: page.hemisphere,
          draw: (sit, theme) => sealPicture(sit.seal, theme),
        }),
      );
    } else {
      const session = await page.store.get(route.file);
      const opened = open(session);
      await document.fonts.load(`italic 100px ${LEGEND_FONT}`);
      const measure = measurer();
      main.append(
        el('a', { class: 'back', href: '#/' }, '← all sits'),
        sitPage(
          opened,
          { theme: page.theme, draw: (o, theme) => sealPicture(o.seal, theme), measure },
          {
            download: (kind) => void download(kind, opened, page.theme, measure).catch(failed),
            downloadSession: () => saveFile(new Blob([session], { type: 'application/json' }), route.file),
            remove: () => void trashWithUndo(page.store, route.file, feedback(page)),
          },
        ),
      );
    }
  } catch (err) {
    main.append(el('p', { class: 'notice' }, ...prose(message(err))));
    if (route.page === 'sit') main.append(el('a', { class: 'back', href: '#/' }, '← all sits'));
  }
}

function measurer(): (text: string) => number {
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = `italic 100px ${LEGEND_FONT}`;
  return (text) => (context.measureText(text).width / 100) * LEGEND_FONT_SIZE;
}

async function download(kind: Kind, opened: Opened, theme: Theme, measure: (text: string) => number): Promise<void> {
  const { summary, seal } = opened;
  const name = (extension: string) => downloadName(summary.startedAt, summary.practice, kind, extension);
  if (kind === 'seal') {
    saveFile(await sealPng(sealPicture(seal, theme), 2048, PAPER[theme]), name('png'));
  } else if (kind === 'hanko') {
    saveFile(await sealPng(hankoPicture(seal), 1024, null), name('png'));
  } else if (kind === 'plotter') {
    saveFile(new Blob([plotterPicture(seal)], { type: 'image/svg+xml' }), name('svg'));
  } else {
    await document.fonts.load('700 30px Lato');
    const svg = sealPicture(seal, theme);
    const words = await wordsPng({
      seal: svg,
      legend: opened.legend,
      legendText: legendText(opened, measure),
      meta: metaLine(summary.startedAt, summary.practice, summary.durationSecs),
      note: seal.caption.note ?? '',
      paper: PAPER[theme],
      ink: svg.match(/stroke="(#[0-9a-f]{6})"/)?.[1] ?? TEXT[theme],
      text: TEXT[theme],
    });
    saveFile(words, name('png'));
  }
}

function feedback(page: Page): Feedback {
  return {
    show: toast,
    goTo: (hash) => {
      if (location.hash === hash) void render(page);
      else location.hash = hash;
    },
  };
}

function toast(text: string, undo?: () => Promise<void>): void {
  document.querySelector('.toast')?.remove();
  const note = el('div', { class: 'toast', role: 'status' }, ...prose(text));
  if (undo) {
    const button = el('button', { class: 'link', type: 'button' }, 'undo');
    button.addEventListener('click', () => {
      note.remove();
      void undo();
    });
    note.append(' · ', button);
  }
  document.body.append(note);
  setTimeout(() => note.remove(), TOAST_MS);
}

function failed(err: unknown): void {
  toast(message(err));
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function header(page: Page): HTMLElement {
  const toggle = el('button', { class: 'theme', type: 'button', 'aria-label': 'Switch light and dark' }, '◐');
  toggle.addEventListener('click', () => {
    page.theme = otherTheme(page.theme);
    localStorage.setItem(THEME_KEY, page.theme);
    void render(page);
  });
  return el('header', {}, el('a', { class: 'word', href: '#/' }, 'pulse'), toggle);
}

function footer(page: Page): HTMLElement {
  const other: Hemisphere = page.hemisphere === 'north' ? 'south' : 'north';
  const flip = el('button', { class: 'link', type: 'button' }, `use the ${other}ern seasons`);
  flip.addEventListener('click', () => {
    page.hemisphere = other;
    localStorage.setItem(HEMISPHERE_KEY, other);
    void render(page);
  });
  return el('footer', {}, `Seasons follow the ${page.hemisphere}ern hemisphere · `, flip);
}

void boot();
```

**File:** `web/src/style.css`
```css
:root {
  --paper: #f3f1eb;
  --ink: #2c241e;
  --quiet: rgba(44, 36, 30, 0.62);
  --line: rgba(128, 120, 110, 0.22);
  --display: 'Cormorant Garamond', Georgia, serif;
  --ui: 'Lato', 'Helvetica Neue', sans-serif;
  color-scheme: light;
}

[data-theme='dark'] {
  --paper: #12161d;
  --ink: #e8e1d5;
  --quiet: rgba(232, 225, 213, 0.62);
  color-scheme: dark;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--ui);
}

a {
  color: inherit;
}

#app {
  max-width: 960px;
  margin: 0 auto;
  padding: 16px 24px 32px;
}

header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.word {
  font-family: var(--display);
  font-size: 28px;
  text-decoration: none;
}

button.theme,
button.link {
  background: none;
  border: none;
  color: var(--quiet);
  cursor: pointer;
  font: inherit;
  padding: 4px;
}

button.theme {
  font-size: 18px;
}

button.link {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.month {
  font-family: var(--display);
  font-weight: 400;
  font-size: 24px;
  margin: 24px 0 10px;
}

.wall {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 12px;
}

.tile {
  position: relative;
  display: block;
  border-radius: 6px;
  padding: 8px 8px 6px;
  text-decoration: none;
  text-align: center;
}

.tile-seal svg {
  display: block;
  width: 100%;
  height: auto;
}

.tile-date {
  font-size: 11px;
  color: var(--quiet);
}

.tile-about {
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translateX(-50%);
  background: var(--ink);
  color: var(--paper);
  font-size: 11px;
  padding: 4px 8px;
  border-radius: 4px;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.15s;
}

.tile:hover .tile-about,
.tile:focus-visible .tile-about {
  opacity: 1;
}

.empty,
.notice {
  font-family: var(--display);
  font-size: 21px;
  margin: 48px 0 16px;
}

code {
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 0.85em;
}

.problems-title,
.problems {
  color: var(--quiet);
  font-size: 12px;
}

footer {
  margin-top: 40px;
  color: var(--quiet);
  font-size: 12px;
}

.back {
  display: inline-block;
  margin: 12px 0;
  font-size: 13px;
  color: var(--quiet);
}

.sit-page {
  max-width: 640px;
  margin: 0 auto;
  text-align: center;
}

.cover svg {
  display: block;
  width: 100%;
  height: auto;
}

.meta {
  font-size: 11px;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  color: var(--quiet);
  margin: 6px 0 4px;
}

.note {
  font-family: var(--display);
  font-style: italic;
  font-size: 22px;
  margin: 4px 0 20px;
}

.details {
  text-align: left;
  margin: 8px 0 16px;
}

.details summary {
  font-family: var(--display);
  font-size: 19px;
  cursor: pointer;
}

table.rows {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  margin-top: 6px;
}

table.rows td {
  padding: 5px 4px;
  vertical-align: top;
  border-top: 1px solid var(--line);
}

table.rows td.label {
  width: 130px;
  color: var(--quiet);
}

table.rows .why {
  display: block;
  color: var(--quiet);
  font-size: 12px;
}

.keep {
  text-align: left;
  font-size: 13px;
}

.keep h3 {
  font-family: var(--display);
  font-weight: 400;
  font-size: 19px;
  margin: 14px 0 4px;
}

.keep button.link {
  color: var(--ink);
  margin-right: 10px;
}

.keep button.quiet {
  color: var(--quiet);
}

.toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  background: var(--ink);
  color: var(--paper);
  font-size: 13px;
  padding: 8px 14px;
  border-radius: 6px;
}

.toast button.link {
  color: var(--paper);
  padding: 0;
}

@media (prefers-reduced-motion: reduce) {
  * {
    transition: none !important;
    animation: none !important;
  }
}
```

In `IMPLEMENTATION_PLAN.md`, under `## Stage 3b-1: Open`, replace:

```markdown
**Spec**: `docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md`
**Status**: Not Started
```

with:

```markdown
**Spec**: `docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md`
**Plan**: `docs/superpowers/plans/2026-12-17-pulse-stage-3b1-open.md`
**Status**: Complete (checked on simulated sits in headless Chrome at desktop and phone widths, light and dark; a real browser and real sits still to look at)
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd web && npx vitest run && npm run build`
Expected: `12 passed (12)` files, `35 passed` tests; the build passes.

Then look at it with `pulse open --simulated`: open the printed address with a wrong token (`#token=0000`); the page says "This page's key no longer works. Run `pulse open` again." with `pulse open` set as code and no link back. Stop `pulse open` and click a tile; the page says "pulse open has closed. Run it again to keep looking." with a link back. Put a file named `2026-12-01_0700_zazen.pulse.json` containing `{}` in the sits folder; the wall lists it under "Couldn't read" with its reason.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run && npx tsc --noEmit && cd .. && cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: all pass.

```bash
git add web IMPLEMENTATION_PLAN.md
git commit -m "Say what went wrong plainly on the page

Messages name commands in backticks, as the CLI does; the page now sets
them as code instead of showing the backticks. A refused key or a closed
server no longer offers a link back to a wall that would fail the same
way. Stage 3b-1 is marked complete in the plan.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

