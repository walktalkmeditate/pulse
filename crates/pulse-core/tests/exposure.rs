use std::f64::consts::TAU;

use pulse_core::analysis::analyze;
use pulse_core::exposure::{long_exposure, mean_start_angle};
use pulse_core::palette::{Theme, practice_ink};
use pulse_core::raster::Surface;
use pulse_core::seal::{Seal, SealInput, start_angle};
use pulse_core::sim::simulated_session;

fn sat_at(started_at: &str) -> Seal {
    let mut input = SealInput::new(started_at, started_at, "zazen");
    input.duration = 600.0;
    Seal::build(&input)
}

fn simulated(seed: u64) -> Seal {
    let start = "2026-12-17T06:40:00+09:00";
    let session = simulated_session(seed, 1200.0, start, start, "zazen");
    Seal::build(&SealInput::from_analysis(&session, &analyze(&session)))
}

fn alphas(surface: &Surface) -> Vec<u8> {
    surface.rgba.chunks(4).map(|p| p[3]).collect()
}

#[test]
fn seals_turn_to_the_circular_mean_of_their_start_angles() {
    let seals = [
        sat_at("2026-12-16T23:50:00+09:00"),
        sat_at("2026-12-17T00:10:00+09:00"),
    ];
    let midnight = start_angle("2026-12-17T00:00:00+09:00");
    let apart = (mean_start_angle(&seals) - midnight).rem_euclid(TAU);
    assert!(apart < 1e-9 || TAU - apart < 1e-9, "{apart}");
}

#[test]
fn the_same_sit_twice_gathers_more_ink_than_once() {
    let seal = simulated(7);
    let once = alphas(&long_exposure(
        std::slice::from_ref(&seal),
        160,
        Theme::Light,
    ));
    let twice = alphas(&long_exposure(&[seal.clone(), seal], 160, Theme::Light));
    assert!(once.iter().zip(&twice).all(|(a, b)| b >= a));
    let total = |alphas: &[u8]| alphas.iter().map(|&a| u64::from(a)).sum::<u64>();
    assert!(total(&twice) > total(&once));
}

#[test]
fn the_ink_is_the_practice_ink_with_coverage_as_alpha() {
    let surface = long_exposure(&[simulated(7), simulated(11)], 160, Theme::Dark);
    assert_eq!((surface.width, surface.height), (160, 160));
    let ink = practice_ink("zazen", Theme::Dark);
    let inked: Vec<&[u8]> = surface.rgba.chunks(4).filter(|p| p[3] > 0).collect();
    assert!(!inked.is_empty());
    assert!(inked.iter().all(|p| p[..3] == [ink.0, ink.1, ink.2]));
}

#[test]
fn no_seals_leave_a_clear_surface() {
    let surface = long_exposure(&[], 32, Theme::Light);
    assert_eq!(surface.rgba.len(), 32 * 32 * 4);
    assert!(alphas(&surface).iter().all(|&a| a == 0));
}

#[test]
fn the_same_seals_give_the_same_pixels() {
    let seals = [simulated(7), simulated(11)];
    assert_eq!(
        long_exposure(&seals, 96, Theme::Light),
        long_exposure(&seals, 96, Theme::Light)
    );
}

#[test]
fn many_alike_sits_stay_just_short_of_solid_ink() {
    let seal = simulated(7);
    let many = vec![seal; 40];
    let darkest = *alphas(&long_exposure(&many, 64, Theme::Light))
        .iter()
        .max()
        .unwrap();
    assert!((200..=235).contains(&darkest), "{darkest}");
}
