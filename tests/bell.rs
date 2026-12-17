use pulse::bell::{BELL_SECONDS, bowl_samples};

fn rms(samples: &[f32]) -> f32 {
    (samples.iter().map(|s| s * s).sum::<f32>() / samples.len() as f32).sqrt()
}

#[test]
fn the_bowl_lasts_its_full_length() {
    assert_eq!(
        bowl_samples(48_000).len(),
        (48_000.0 * BELL_SECONDS) as usize
    );
}

#[test]
fn the_bowl_never_clips() {
    assert!(bowl_samples(48_000).iter().all(|s| s.abs() <= 0.25));
}

#[test]
fn the_bowl_fades_out() {
    let samples = bowl_samples(48_000);
    let tenth = 4_800;
    assert!(rms(&samples[samples.len() - tenth..]) < rms(&samples[..tenth]) * 0.1);
}
