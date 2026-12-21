use pulse_core::beat::BeatPulse;

#[test]
fn there_is_no_glow_before_any_beat() {
    assert_eq!(BeatPulse::default().glow(5.0), 0.0);
}

#[test]
fn a_beat_glows_fully_then_fades() {
    let mut pulse = BeatPulse::default();
    pulse.push(0.0, &[1000.0]);
    assert_eq!(pulse.glow(0.0), 1.0);
    assert!(pulse.glow(0.5) < 0.1);
}

#[test]
fn later_intervals_are_spaced_by_their_length() {
    let mut pulse = BeatPulse::default();
    pulse.push(0.0, &[1000.0, 1000.0]);
    assert!(pulse.glow(0.9) < 0.1);
    assert_eq!(pulse.glow(1.0), 1.0);
}

#[test]
fn a_backlog_of_beats_is_trimmed_to_stay_current() {
    let mut pulse = BeatPulse::default();
    pulse.push(0.0, &[100.0; 10]);
    assert_eq!(pulse.glow(0.0), 0.0);
    assert_eq!(pulse.glow(0.6), 1.0);
}

#[test]
fn each_beat_in_a_packet_lands_at_its_own_time() {
    let mut pulse = BeatPulse::default();
    pulse.push(10.0, &[800.0, 800.0]);
    pulse.glow(10.0);
    assert_eq!(pulse.last_beat(), Some(10.0));
    pulse.glow(10.5);
    assert_eq!(pulse.last_beat(), Some(10.0));
    pulse.glow(10.85);
    assert_eq!(pulse.last_beat(), Some(10.8));
}
