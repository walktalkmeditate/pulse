use crate::error::DecodeError;
use crate::pmd::{MEASUREMENT_ACC, MEASUREMENT_ECG};

const HEADER_LEN: usize = 10;
const MEASUREMENT_MASK: u8 = 0x3F;
const COMPRESSED_BIT: u8 = 0x80;
const FRAME_TYPE_MASK: u8 = 0x7F;
const ECG_SAMPLE_BYTES: usize = 3;
const ACC_AXES: usize = 3;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DataFrame {
    Ecg { device_time: u64, samples: Vec<i32> },
    Acc { device_time: u64, xyz: Vec<i32> },
    Other { measurement: u8 },
}

pub fn decode_data(bytes: &[u8]) -> Result<DataFrame, DecodeError> {
    if bytes.len() < HEADER_LEN {
        return Err(DecodeError::TooShort {
            needed: HEADER_LEN,
            got: bytes.len(),
        });
    }
    let measurement = bytes[0] & MEASUREMENT_MASK;
    let device_time = u64::from_le_bytes(bytes[1..9].try_into().expect("slice is 8 bytes"));
    let compressed = bytes[9] & COMPRESSED_BIT != 0;
    let frame_type = bytes[9] & FRAME_TYPE_MASK;
    let content = &bytes[HEADER_LEN..];

    match measurement {
        MEASUREMENT_ECG => {
            if compressed {
                return Err(DecodeError::CompressedFrame { measurement });
            }
            if frame_type != 0 {
                return Err(DecodeError::UnsupportedFrameType {
                    measurement,
                    frame_type,
                });
            }
            let samples = split_signed(content, ECG_SAMPLE_BYTES, measurement)?;
            Ok(DataFrame::Ecg {
                device_time,
                samples,
            })
        }
        MEASUREMENT_ACC => {
            if compressed {
                return Err(DecodeError::CompressedFrame { measurement });
            }
            let axis_bytes = match frame_type {
                0 => 1,
                1 => 2,
                2 => 3,
                _ => {
                    return Err(DecodeError::UnsupportedFrameType {
                        measurement,
                        frame_type,
                    });
                }
            };
            check_multiple(content, axis_bytes * ACC_AXES, measurement)?;
            let xyz = split_signed(content, axis_bytes, measurement)?;
            Ok(DataFrame::Acc { device_time, xyz })
        }
        _ => Ok(DataFrame::Other { measurement }),
    }
}

fn check_multiple(content: &[u8], sample_size: usize, measurement: u8) -> Result<(), DecodeError> {
    if content.is_empty() || !content.len().is_multiple_of(sample_size) {
        return Err(DecodeError::BadFrameLength {
            measurement,
            len: content.len(),
            sample_size,
        });
    }
    Ok(())
}

fn split_signed(content: &[u8], width: usize, measurement: u8) -> Result<Vec<i32>, DecodeError> {
    check_multiple(content, width, measurement)?;
    Ok(content.chunks_exact(width).map(signed_le).collect())
}

fn signed_le(bytes: &[u8]) -> i32 {
    let mut raw: u32 = 0;
    for (i, &b) in bytes.iter().enumerate() {
        raw |= u32::from(b) << (8 * i);
    }
    let shift = 32 - 8 * bytes.len() as u32;
    ((raw << shift) as i32) >> shift
}
