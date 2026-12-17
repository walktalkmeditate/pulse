use pulse_core::error::DecodeError;
use pulse_core::hr::{Contact, decode};

#[test]
fn decodes_an_8bit_heart_rate_without_extras() {
    let m = decode(&[0x00, 64]).unwrap();
    assert_eq!(m.bpm, 64);
    assert_eq!(m.contact, Contact::NotSupported);
    assert_eq!(m.energy_kj, None);
    assert!(m.rr_1024.is_empty());
}

#[test]
fn decodes_a_16bit_heart_rate() {
    assert_eq!(decode(&[0x01, 0x2C, 0x01]).unwrap().bpm, 300);
}

#[test]
fn reads_contact_detected_when_supported() {
    assert_eq!(decode(&[0x06, 60]).unwrap().contact, Contact::Detected);
}

#[test]
fn reads_contact_lost_when_supported() {
    let m = decode(&[0x04, 60]).unwrap();
    assert_eq!(m.contact, Contact::NotDetected);
    assert!(!m.contact_ok());
}

#[test]
fn decodes_several_rr_intervals_like_the_h10_sends() {
    let m = decode(&[0x16, 59, 0x00, 0x04, 0xC0, 0x03]).unwrap();
    assert_eq!(m.rr_1024, vec![1024, 960]);
    assert_eq!(m.rr_ms(), vec![1000.0, 937.5]);
    assert!(m.contact_ok());
}

#[test]
fn skips_energy_expended_before_rr_intervals() {
    let m = decode(&[0x18, 70, 0x10, 0x00, 0x00, 0x04]).unwrap();
    assert_eq!(m.energy_kj, Some(16));
    assert_eq!(m.rr_1024, vec![1024]);
}

#[test]
fn rejects_an_empty_packet() {
    assert_eq!(
        decode(&[]),
        Err(DecodeError::TooShort { needed: 2, got: 0 })
    );
}

#[test]
fn rejects_a_truncated_16bit_heart_rate() {
    assert_eq!(
        decode(&[0x01, 0x2C]),
        Err(DecodeError::TooShort { needed: 3, got: 2 })
    );
}

#[test]
fn rejects_an_odd_number_of_rr_bytes() {
    assert_eq!(decode(&[0x10, 60, 0x00]), Err(DecodeError::OddRrBytes));
}
