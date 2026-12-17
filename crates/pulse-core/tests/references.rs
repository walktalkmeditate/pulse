//! Seals and a corona frame for simulated sits, compared with committed reference
//! images. Run with `PULSE_UPDATE_REFERENCES=1` to rewrite them, then look at them.

use std::path::PathBuf;

use pulse_core::analysis::{Output, analyze};
use pulse_core::palette::{Theme, paper, practice_ink};
use pulse_core::raster::{Surface, ink_map};
use pulse_core::scene::{BellStrike, Motion, SceneKind, SceneState};
use pulse_core::seal::{Seal, SealInput};
use pulse_core::sim::simulated_session;

const SIZE: usize = 128;
const CHANNEL_TOLERANCE: i32 = 2;
const PIXEL_TOLERANCE: f64 = 0.005;

fn seal_image(seed: u64, minutes: f64, started_at: &str, practice: &str) -> Surface {
    let session = simulated_session(seed, minutes * 60.0, started_at, started_at, practice);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analyze(&session)));
    ink_map(&seal.drawing(), SIZE, SIZE)
        .paint(practice_ink(practice, Theme::Dark), paper(Theme::Dark))
}

fn output_time(output: &Output) -> f64 {
    match *output {
        Output::Beat { at, .. }
        | Output::HeartRate { at, .. }
        | Output::Rmssd { at, .. }
        | Output::Breath { at, .. }
        | Output::BreathEvent { at, .. } => at,
        Output::LowSignal { end, .. }
        | Output::Movement { end, .. }
        | Output::Swing { end, .. }
        | Output::InStep { end, .. }
        | Output::Gap { end, .. } => end,
    }
}

fn corona_image(seed: u64, at: f64) -> Surface {
    let started_at = "2026-12-17T06:40:00+09:00";
    let session = simulated_session(seed, 1200.0, started_at, started_at, "zazen");
    let mut scene = SceneState::new(
        SceneKind::Corona,
        SealInput::new(&session.id, started_at, "zazen"),
    );
    scene.bell(0.0, BellStrike::Opening);
    for output in analyze(&session).outputs {
        let time = output_time(&output);
        if time > at {
            continue;
        }
        if let Output::Beat { at, .. } = output {
            scene.raw_beat(at);
        }
        scene.push(time, &[output]);
    }
    ink_map(&scene.frame(at, Motion::Full), SIZE, SIZE)
        .paint(practice_ink("zazen", Theme::Dark), paper(Theme::Dark))
}

fn reference_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests/references")
        .join(format!("{name}.ppm"))
}

fn write_ppm(path: &PathBuf, surface: &Surface) {
    let mut bytes = format!("P6\n{} {}\n255\n", surface.width, surface.height).into_bytes();
    for pixel in surface.rgba.chunks(4) {
        bytes.extend_from_slice(&pixel[..3]);
    }
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, bytes).unwrap();
}

fn read_ppm(path: &PathBuf) -> Option<(usize, usize, Vec<u8>)> {
    let bytes = std::fs::read(path).ok()?;
    let mut fields = Vec::new();
    let mut i = 0;
    while fields.len() < 4 {
        while bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        let start = i;
        while !bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        fields.push(String::from_utf8(bytes[start..i].to_vec()).ok()?);
    }
    if fields[0] != "P6" || fields[3] != "255" {
        return None;
    }
    let (width, height) = (fields[1].parse().ok()?, fields[2].parse().ok()?);
    Some((width, height, bytes[i + 1..].to_vec()))
}

fn updating(setting: Option<&str>) -> bool {
    setting == Some("1")
}

#[test]
fn only_one_rewrites_the_references() {
    assert!(updating(Some("1")));
    assert!(!updating(Some("0")));
    assert!(!updating(Some("")));
    assert!(!updating(None));
}

fn check(name: &str, surface: &Surface) {
    let path = reference_path(name);
    if updating(std::env::var("PULSE_UPDATE_REFERENCES").ok().as_deref()) {
        write_ppm(&path, surface);
        return;
    }
    let (width, height, rgb) = read_ppm(&path).unwrap_or_else(|| {
        panic!(
            "no reference image at {}; run with PULSE_UPDATE_REFERENCES=1 and look at it",
            path.display()
        )
    });
    assert_eq!(
        (width, height),
        (surface.width, surface.height),
        "{name}: size"
    );
    let differing = surface
        .rgba
        .chunks(4)
        .zip(rgb.chunks(3))
        .filter(|(actual, expected)| {
            (0..3)
                .any(|c| (i32::from(actual[c]) - i32::from(expected[c])).abs() > CHANNEL_TOLERANCE)
        })
        .count();
    let allowed = (PIXEL_TOLERANCE * (width * height) as f64) as usize;
    assert!(
        differing <= allowed,
        "{name}: {differing} pixels differ (allowed {allowed})"
    );
}

#[test]
fn seal_of_a_twenty_minute_morning_zazen() {
    check(
        "seal-zazen-20min-0640",
        &seal_image(7, 20.0, "2026-12-17T06:40:00+09:00", "zazen"),
    );
}

#[test]
fn seal_of_a_short_evening_breath_sit() {
    check(
        "seal-breath-12min-2110",
        &seal_image(11, 12.0, "2026-12-17T21:10:00+09:00", "breath"),
    );
}

#[test]
fn seal_of_an_hour_before_dawn() {
    check(
        "seal-zazen-60min-0530",
        &seal_image(17, 60.0, "2026-12-17T05:30:00+09:00", "zazen"),
    );
}

#[test]
fn corona_six_minutes_into_a_sit() {
    check("corona-zazen-400s", &corona_image(7, 400.0));
}

#[test]
fn images_render_identically_twice() {
    assert_eq!(
        seal_image(7, 20.0, "2026-12-17T06:40:00+09:00", "zazen"),
        seal_image(7, 20.0, "2026-12-17T06:40:00+09:00", "zazen")
    );
    assert_eq!(corona_image(7, 400.0), corona_image(7, 400.0));
}
