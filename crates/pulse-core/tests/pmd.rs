use pulse_core::error::DecodeError;
use pulse_core::pmd::{
    MEASUREMENT_ACC, MEASUREMENT_ECG, decode_control_response, start_acc_command, start_ecg_command,
};

#[test]
fn the_ecg_start_command_requests_130hz_at_14_bits() {
    assert_eq!(
        start_ecg_command(),
        vec![0x02, 0x00, 0x00, 0x01, 0x82, 0x00, 0x01, 0x01, 0x0E, 0x00]
    );
}

#[test]
fn the_accelerometer_start_command_requests_50hz_16_bits_2g() {
    assert_eq!(
        start_acc_command(),
        vec![
            0x02, 0x02, 0x00, 0x01, 0x32, 0x00, 0x01, 0x01, 0x10, 0x00, 0x02, 0x01, 0x02, 0x00
        ]
    );
}

#[test]
fn decodes_a_successful_start_response() {
    let r = decode_control_response(&[0xF0, 0x02, 0x00, 0x00, 0x00]).unwrap();
    assert!(r.is_start());
    assert_eq!(r.measurement, MEASUREMENT_ECG);
    assert!(r.accepted());
    assert!(!r.more);
}

#[test]
fn treats_already_streaming_as_accepted() {
    let r = decode_control_response(&[0xF0, 0x02, MEASUREMENT_ACC, 0x06, 0x00]).unwrap();
    assert!(r.accepted());
}

#[test]
fn reports_a_refused_start() {
    let r = decode_control_response(&[0xF0, 0x02, MEASUREMENT_ACC, 0x05, 0x00]).unwrap();
    assert!(!r.accepted());
    assert_eq!(r.status, 5);
}

#[test]
fn keeps_response_parameters() {
    let r =
        decode_control_response(&[0xF0, 0x01, 0x00, 0x00, 0x00, 0x00, 0x01, 0x82, 0x00]).unwrap();
    assert!(!r.is_start());
    assert_eq!(r.params, vec![0x00, 0x01, 0x82, 0x00]);
}

#[test]
fn rejects_bytes_that_are_not_a_response() {
    assert_eq!(
        decode_control_response(&[0x0F, 0x02, 0x00, 0x00]),
        Err(DecodeError::NotAControlResponse { first_byte: 0x0F })
    );
}

#[test]
fn rejects_a_short_response() {
    assert_eq!(
        decode_control_response(&[0xF0, 0x02]),
        Err(DecodeError::TooShort { needed: 4, got: 2 })
    );
}
