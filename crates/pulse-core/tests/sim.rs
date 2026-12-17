use pulse_core::frame::{DataFrame, decode_data};
use pulse_core::hr::{self, Contact, HeartRateMeasurement};
use pulse_core::pmd::{decode_control_response, start_acc_command, start_ecg_command};
use pulse_core::sim::body::{
    MOVEMENT_AT, MOVEMENT_SECS, breath_phase, breath_rate, resting_heart_rate,
};
use pulse_core::sim::{
    ACC_SAMPLES_PER_FRAME, DEVICE_EPOCH_NS, ECG_SAMPLES_PER_FRAME, SimPacket, Simulator,
};

const ECG_HZ: f64 = 130.0;
const ACC_HZ: f64 = 50.0;

fn heart_packets(packets: &[(f64, SimPacket)]) -> Vec<(f64, HeartRateMeasurement)> {
    packets
        .iter()
        .filter_map(|(at, packet)| match packet {
            SimPacket::HeartRate(bytes) => Some((*at, hr::decode(bytes).unwrap())),
            SimPacket::PmdData(_) => None,
        })
        .collect()
}

fn data_frames(packets: &[(f64, SimPacket)]) -> Vec<DataFrame> {
    packets
        .iter()
        .filter_map(|(_, packet)| match packet {
            SimPacket::PmdData(bytes) => Some(decode_data(bytes).unwrap()),
            SimPacket::HeartRate(_) => None,
        })
        .collect()
}

fn streaming(seed: u64) -> Simulator {
    let mut sim = Simulator::new(seed);
    sim.answer(&start_ecg_command());
    sim.answer(&start_acc_command());
    sim
}

/// The simulated heart beats first at t = 0, so summing reported intervals
/// recovers each beat's time.
fn beats(packets: &[(f64, SimPacket)]) -> Vec<(f64, f64)> {
    let mut at = 0.0;
    heart_packets(packets)
        .into_iter()
        .flat_map(|(_, m)| m.rr_ms())
        .map(|rr| {
            at += rr / 1000.0;
            (at, rr)
        })
        .collect()
}

fn ecg_samples(frames: &[DataFrame]) -> Vec<(f64, i32)> {
    frames
        .iter()
        .flat_map(|frame| match frame {
            DataFrame::Ecg {
                device_time,
                samples,
            } => {
                let last = (device_time - DEVICE_EPOCH_NS) as f64 / 1e9;
                let count = samples.len();
                samples
                    .iter()
                    .enumerate()
                    .map(|(i, &v)| (last - (count - 1 - i) as f64 / ECG_HZ, v))
                    .collect::<Vec<_>>()
            }
            _ => Vec::new(),
        })
        .collect()
}

fn acc_samples(frames: &[DataFrame]) -> Vec<(f64, [i32; 3])> {
    frames
        .iter()
        .flat_map(|frame| match frame {
            DataFrame::Acc { device_time, xyz } => {
                let last = (device_time - DEVICE_EPOCH_NS) as f64 / 1e9;
                let count = xyz.len() / 3;
                xyz.chunks_exact(3)
                    .enumerate()
                    .map(|(i, axes)| {
                        let at = last - (count - 1 - i) as f64 / ACC_HZ;
                        (at, [axes[0], axes[1], axes[2]])
                    })
                    .collect::<Vec<_>>()
            }
            _ => Vec::new(),
        })
        .collect()
}

fn mean(values: impl Iterator<Item = f64>) -> f64 {
    let (sum, count) = values.fold((0.0, 0usize), |(s, c), v| (s + v, c + 1));
    sum / count as f64
}

#[test]
fn heart_rate_packets_arrive_once_a_second_with_skin_contact() {
    let packets = heart_packets(&Simulator::new(1).advance(10.0));
    let times: Vec<f64> = packets.iter().map(|(at, _)| *at).collect();
    assert_eq!(times, (1..=10).map(f64::from).collect::<Vec<_>>());
    for (_, m) in &packets {
        assert_eq!(m.contact, Contact::Detected);
        assert!((55..=90).contains(&m.bpm), "bpm {}", m.bpm);
        assert!(!m.rr_1024.is_empty());
    }
}

#[test]
fn the_heart_settles_from_about_72_to_about_60() {
    let beats = beats(&Simulator::new(2).advance(660.0));
    let early = mean(
        beats
            .iter()
            .filter(|(at, _)| *at < 30.0)
            .map(|(_, rr)| 60_000.0 / rr),
    );
    let late = mean(
        beats
            .iter()
            .filter(|(at, _)| *at >= 600.0)
            .map(|(_, rr)| 60_000.0 / rr),
    );
    assert!(early > 68.0, "early heart rate {early}");
    assert!((58.0..64.0).contains(&late), "late heart rate {late}");
}

#[test]
fn the_heart_speeds_up_on_the_inhale_and_slows_on_the_exhale() {
    let beats = beats(&Simulator::new(3).advance(600.0));
    let pairs: Vec<(f64, f64)> = beats
        .iter()
        .filter(|(at, _)| *at > 120.0)
        .map(|&(at, rr)| {
            let middle = at - rr / 2000.0;
            (
                60_000.0 / rr - resting_heart_rate(middle),
                breath_phase(middle).sin(),
            )
        })
        .collect();
    let mx = mean(pairs.iter().map(|p| p.0));
    let my = mean(pairs.iter().map(|p| p.1));
    let cov: f64 = pairs.iter().map(|(x, y)| (x - mx) * (y - my)).sum();
    let vx: f64 = pairs.iter().map(|(x, _)| (x - mx).powi(2)).sum();
    let vy: f64 = pairs.iter().map(|(_, y)| (y - my).powi(2)).sum();
    let correlation = cov / (vx.sqrt() * vy.sqrt());
    assert!(correlation > 0.6, "correlation {correlation}");
}

#[test]
fn ecg_and_accelerometer_stream_only_after_their_start_commands() {
    let mut sim = Simulator::new(4);
    assert!(data_frames(&sim.advance(5.0)).is_empty());

    let ecg_start = decode_control_response(&sim.answer(&start_ecg_command())).unwrap();
    assert!(ecg_start.is_start());
    assert_eq!(ecg_start.status, 0);
    let ecg_only = data_frames(&sim.advance(10.0));
    assert!(!ecg_only.is_empty());
    assert!(ecg_only.iter().all(
        |f| matches!(f, DataFrame::Ecg { samples, .. } if samples.len() == ECG_SAMPLES_PER_FRAME)
    ));

    sim.answer(&start_acc_command());
    let both = data_frames(&sim.advance(15.0));
    assert!(both.iter().any(
        |f| matches!(f, DataFrame::Acc { xyz, .. } if xyz.len() == ACC_SAMPLES_PER_FRAME * 3)
    ));
}

#[test]
fn starting_a_running_stream_answers_already_in_state() {
    let mut sim = streaming(5);
    let again = decode_control_response(&sim.answer(&start_ecg_command())).unwrap();
    assert_eq!(again.status, 6);
    assert!(again.accepted());
}

#[test]
fn unknown_requests_are_refused() {
    let mut sim = Simulator::new(6);
    assert_eq!(
        decode_control_response(&sim.answer(&[0x02, 0x05]))
            .unwrap()
            .status,
        2
    );
    let unknown = decode_control_response(&sim.answer(&[0x09])).unwrap();
    assert_eq!((unknown.op_code, unknown.status), (0x09, 1));
}

#[test]
fn ecg_frames_carry_130_samples_a_second_on_a_steady_device_clock() {
    let frames = data_frames(&streaming(7).advance(20.0));
    let times: Vec<u64> = frames
        .iter()
        .filter_map(|f| match f {
            DataFrame::Ecg { device_time, .. } => Some(*device_time),
            _ => None,
        })
        .collect();
    let samples = ecg_samples(&frames).len();
    assert!(samples >= 19 * 130, "only {samples} ECG samples in 20 s");
    for pair in times.windows(2) {
        let step = (pair[1] - pair[0]) as f64;
        assert!((step - 561_538_461.5).abs() <= 1.0, "frame step {step} ns");
    }
}

#[test]
fn the_ecg_shows_one_r_peak_per_beat() {
    let packets = streaming(8).advance(75.0);
    let samples = ecg_samples(&data_frames(&packets));
    let window = |at: f64| (10.0..70.0).contains(&at);
    let peaks = samples
        .windows(3)
        .filter(|w| window(w[1].0) && w[1].1 > 700 && w[1].1 >= w[0].1 && w[1].1 > w[2].1)
        .count();
    let beat_count = beats(&packets).iter().filter(|(at, _)| window(*at)).count();
    assert!(
        peaks.abs_diff(beat_count) <= 2,
        "{peaks} R peaks for {beat_count} beats"
    );
}

#[test]
fn the_chest_rises_and_falls_at_the_breath_rate() {
    let samples = acc_samples(&data_frames(&streaming(9).advance(660.0)));
    let window: Vec<f64> = samples
        .iter()
        .filter(|(at, _)| (540.0..660.0).contains(at))
        .map(|(_, axes)| f64::from(axes[2]))
        .collect();
    let center = mean(window.iter().copied());
    let mut above = window[0] > center;
    let mut crossings = 0;
    for &z in &window {
        if above && z < center - 5.0 {
            above = false;
            crossings += 1;
        } else if !above && z > center + 5.0 {
            above = true;
            crossings += 1;
        }
    }
    let per_minute = f64::from(crossings) / 2.0 / 2.0;
    let truth = breath_rate(600.0);
    assert!(
        (per_minute - truth).abs() < 0.75,
        "{per_minute} breaths/min, expected about {truth}"
    );
}

#[test]
fn a_fidget_shows_up_as_a_burst_of_movement() {
    let samples = acc_samples(&data_frames(&streaming(10).advance(MOVEMENT_AT + 10.0)));
    let deviation = |range: std::ops::Range<f64>| {
        samples
            .iter()
            .filter(|(at, _)| range.contains(at))
            .map(|(_, axes)| (axes[1] + 990).abs())
            .max()
            .unwrap()
    };
    assert!(deviation(MOVEMENT_AT..MOVEMENT_AT + MOVEMENT_SECS) > 100);
    assert!(deviation(300.0..MOVEMENT_AT - 10.0) < 30);
}

#[test]
fn the_same_seed_gives_the_same_packets_however_time_advances() {
    let whole = streaming(11).advance(30.0);
    let mut sim = streaming(11);
    let mut stepped = Vec::new();
    let mut at = 0.0;
    while at < 30.0 {
        at = f64::min(at + 0.05, 30.0);
        stepped.extend(sim.advance(at));
    }
    assert_eq!(whole, stepped);
    assert_ne!(streaming(11).advance(5.0), streaming(12).advance(5.0));
}
