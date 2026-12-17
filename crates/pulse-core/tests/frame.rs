use pulse_core::error::DecodeError;
use pulse_core::frame::{DataFrame, decode_data};

fn header(measurement: u8, device_time: u64, frame_type: u8) -> Vec<u8> {
    let mut bytes = vec![measurement];
    bytes.extend_from_slice(&device_time.to_le_bytes());
    bytes.push(frame_type);
    bytes
}

#[test]
fn decodes_ecg_samples_as_signed_microvolts() {
    let mut b = header(0x00, 599_000_000_000, 0x00);
    b.extend_from_slice(&[0x10, 0x00, 0x00, 0xF0, 0xFF, 0xFF, 0x20, 0x4E, 0x00]);
    assert_eq!(
        decode_data(&b).unwrap(),
        DataFrame::Ecg {
            device_time: 599_000_000_000,
            samples: vec![16, -16, 20000]
        }
    );
}

#[test]
fn decodes_16bit_accelerometer_frames_as_interleaved_xyz() {
    let mut b = header(0x02, 42, 0x01);
    b.extend_from_slice(&[
        0xE8, 0x03, 0x18, 0xFC, 0x00, 0x00, 0x01, 0x00, 0x02, 0x00, 0x03, 0x00,
    ]);
    assert_eq!(
        decode_data(&b).unwrap(),
        DataFrame::Acc {
            device_time: 42,
            xyz: vec![1000, -1000, 0, 1, 2, 3]
        }
    );
}

#[test]
fn decodes_8bit_and_24bit_accelerometer_frames() {
    let mut narrow = header(0x02, 1, 0x00);
    narrow.extend_from_slice(&[0xFF, 0x01, 0x7F]);
    assert_eq!(
        decode_data(&narrow).unwrap(),
        DataFrame::Acc {
            device_time: 1,
            xyz: vec![-1, 1, 127]
        }
    );

    let mut wide = header(0x02, 1, 0x02);
    wide.extend_from_slice(&[0xFF, 0xFF, 0xFF, 0x00, 0x00, 0x01, 0x02, 0x00, 0x00]);
    assert_eq!(
        decode_data(&wide).unwrap(),
        DataFrame::Acc {
            device_time: 1,
            xyz: vec![-1, 65536, 2]
        }
    );
}

#[test]
fn ignores_the_high_bits_of_the_measurement_byte() {
    let mut b = header(0xC0, 7, 0x00);
    b.extend_from_slice(&[0x01, 0x00, 0x00]);
    assert_eq!(
        decode_data(&b).unwrap(),
        DataFrame::Ecg {
            device_time: 7,
            samples: vec![1]
        }
    );
}

#[test]
fn refuses_compressed_frames_for_now() {
    let mut b = header(0x02, 1, 0x81);
    b.extend_from_slice(&[0; 6]);
    assert_eq!(
        decode_data(&b),
        Err(DecodeError::CompressedFrame { measurement: 2 })
    );
}

#[test]
fn rejects_a_partial_ecg_sample() {
    let mut b = header(0x00, 1, 0x00);
    b.extend_from_slice(&[0x01, 0x02]);
    assert_eq!(
        decode_data(&b),
        Err(DecodeError::BadFrameLength {
            measurement: 0,
            len: 2,
            sample_size: 3
        })
    );
}

#[test]
fn rejects_a_partial_xyz_triplet() {
    let mut b = header(0x02, 1, 0x01);
    b.extend_from_slice(&[0x01, 0x00, 0x02, 0x00]);
    assert_eq!(
        decode_data(&b),
        Err(DecodeError::BadFrameLength {
            measurement: 2,
            len: 4,
            sample_size: 6
        })
    );
}

#[test]
fn rejects_an_unknown_ecg_frame_type() {
    let mut b = header(0x00, 1, 0x03);
    b.extend_from_slice(&[0x01, 0x00, 0x00]);
    assert_eq!(
        decode_data(&b),
        Err(DecodeError::UnsupportedFrameType {
            measurement: 0,
            frame_type: 3
        })
    );
}

#[test]
fn passes_other_measurements_through_without_decoding() {
    let mut b = header(0x03, 1, 0x00);
    b.extend_from_slice(&[0, 0]);
    assert_eq!(
        decode_data(&b).unwrap(),
        DataFrame::Other { measurement: 3 }
    );
}

#[test]
fn rejects_a_short_header() {
    assert_eq!(
        decode_data(&[0x00, 1, 2]),
        Err(DecodeError::TooShort { needed: 10, got: 3 })
    );
}
