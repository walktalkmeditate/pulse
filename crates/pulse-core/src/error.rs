use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DecodeError {
    TooShort {
        needed: usize,
        got: usize,
    },
    OddRrBytes,
    NotAControlResponse {
        first_byte: u8,
    },
    CompressedFrame {
        measurement: u8,
    },
    UnsupportedFrameType {
        measurement: u8,
        frame_type: u8,
    },
    BadFrameLength {
        measurement: u8,
        len: usize,
        sample_size: usize,
    },
}

impl fmt::Display for DecodeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            DecodeError::TooShort { needed, got } => {
                write!(f, "packet too short: needed {needed} bytes, got {got}")
            }
            DecodeError::OddRrBytes => {
                write!(f, "heart rate packet has an odd number of RR bytes")
            }
            DecodeError::NotAControlResponse { first_byte } => write!(
                f,
                "not a PMD control point response (first byte 0x{first_byte:02X}, expected 0xF0)"
            ),
            DecodeError::CompressedFrame { measurement } => write!(
                f,
                "compressed PMD frame for measurement {measurement} is not supported yet"
            ),
            DecodeError::UnsupportedFrameType {
                measurement,
                frame_type,
            } => write!(
                f,
                "unsupported PMD frame type {frame_type} for measurement {measurement}"
            ),
            DecodeError::BadFrameLength {
                measurement,
                len,
                sample_size,
            } => write!(
                f,
                "PMD frame for measurement {measurement} has {len} content bytes, not a non-zero multiple of {sample_size}"
            ),
        }
    }
}

impl std::error::Error for DecodeError {}
