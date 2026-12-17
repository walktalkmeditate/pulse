use crate::error::DecodeError;

const FLAG_HR_U16: u8 = 0x01;
const FLAG_CONTACT_DETECTED: u8 = 0x02;
const FLAG_CONTACT_SUPPORTED: u8 = 0x04;
const FLAG_ENERGY_PRESENT: u8 = 0x08;
const FLAG_RR_PRESENT: u8 = 0x10;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Contact {
    NotSupported,
    Detected,
    NotDetected,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeartRateMeasurement {
    pub bpm: u16,
    pub contact: Contact,
    pub energy_kj: Option<u16>,
    pub rr_1024: Vec<u16>,
}

impl HeartRateMeasurement {
    pub fn rr_ms(&self) -> Vec<f64> {
        self.rr_1024
            .iter()
            .map(|&rr| f64::from(rr) * 1000.0 / 1024.0)
            .collect()
    }

    pub fn contact_ok(&self) -> bool {
        self.contact != Contact::NotDetected
    }
}

pub fn decode(bytes: &[u8]) -> Result<HeartRateMeasurement, DecodeError> {
    let flags = *bytes
        .first()
        .ok_or(DecodeError::TooShort { needed: 2, got: 0 })?;
    let mut cursor = 1;

    let bpm = if flags & FLAG_HR_U16 != 0 {
        let value = read_u16(bytes, cursor)?;
        cursor += 2;
        value
    } else {
        let value = *bytes.get(cursor).ok_or(DecodeError::TooShort {
            needed: 2,
            got: bytes.len(),
        })?;
        cursor += 1;
        u16::from(value)
    };

    let contact = match (
        flags & FLAG_CONTACT_SUPPORTED != 0,
        flags & FLAG_CONTACT_DETECTED != 0,
    ) {
        (false, _) => Contact::NotSupported,
        (true, true) => Contact::Detected,
        (true, false) => Contact::NotDetected,
    };

    let energy_kj = if flags & FLAG_ENERGY_PRESENT != 0 {
        let value = read_u16(bytes, cursor)?;
        cursor += 2;
        Some(value)
    } else {
        None
    };

    let mut rr_1024 = Vec::new();
    if flags & FLAG_RR_PRESENT != 0 {
        let rest = &bytes[cursor..];
        if !rest.len().is_multiple_of(2) {
            return Err(DecodeError::OddRrBytes);
        }
        let (pairs, _) = rest.as_chunks::<2>();
        rr_1024 = pairs.iter().map(|&pair| u16::from_le_bytes(pair)).collect();
    }

    Ok(HeartRateMeasurement {
        bpm,
        contact,
        energy_kj,
        rr_1024,
    })
}

fn read_u16(bytes: &[u8], at: usize) -> Result<u16, DecodeError> {
    match bytes.get(at..at + 2) {
        Some(pair) => Ok(u16::from_le_bytes([pair[0], pair[1]])),
        None => Err(DecodeError::TooShort {
            needed: at + 2,
            got: bytes.len(),
        }),
    }
}
