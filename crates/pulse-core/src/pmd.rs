use crate::error::DecodeError;

pub const MEASUREMENT_ECG: u8 = 0;
pub const MEASUREMENT_ACC: u8 = 2;

pub const ECG_RATE_HZ: u16 = 130;
pub const ECG_RESOLUTION_BITS: u16 = 14;
pub const ACC_RATE_HZ: u16 = 50;
pub const ACC_RESOLUTION_BITS: u16 = 16;
pub const ACC_RANGE_G: u16 = 2;

const OP_START: u8 = 0x02;
const RESPONSE_CODE: u8 = 0xF0;
const SETTING_SAMPLE_RATE: u8 = 0x00;
const SETTING_RESOLUTION: u8 = 0x01;
const SETTING_RANGE: u8 = 0x02;
const STATUS_SUCCESS: u8 = 0x00;
const STATUS_ALREADY_IN_STATE: u8 = 0x06;

pub fn start_ecg_command() -> Vec<u8> {
    start_command(
        MEASUREMENT_ECG,
        &[
            (SETTING_SAMPLE_RATE, ECG_RATE_HZ),
            (SETTING_RESOLUTION, ECG_RESOLUTION_BITS),
        ],
    )
}

pub fn start_acc_command() -> Vec<u8> {
    start_command(
        MEASUREMENT_ACC,
        &[
            (SETTING_SAMPLE_RATE, ACC_RATE_HZ),
            (SETTING_RESOLUTION, ACC_RESOLUTION_BITS),
            (SETTING_RANGE, ACC_RANGE_G),
        ],
    )
}

fn start_command(measurement: u8, settings: &[(u8, u16)]) -> Vec<u8> {
    let mut bytes = vec![OP_START, measurement];
    for &(setting, value) in settings {
        bytes.push(setting);
        bytes.push(1);
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ControlResponse {
    pub op_code: u8,
    pub measurement: u8,
    pub status: u8,
    pub more: bool,
    pub params: Vec<u8>,
}

impl ControlResponse {
    pub fn is_start(&self) -> bool {
        self.op_code == OP_START
    }

    pub fn accepted(&self) -> bool {
        self.status == STATUS_SUCCESS || self.status == STATUS_ALREADY_IN_STATE
    }
}

pub fn decode_control_response(bytes: &[u8]) -> Result<ControlResponse, DecodeError> {
    if bytes.len() < 4 {
        return Err(DecodeError::TooShort {
            needed: 4,
            got: bytes.len(),
        });
    }
    if bytes[0] != RESPONSE_CODE {
        return Err(DecodeError::NotAControlResponse {
            first_byte: bytes[0],
        });
    }
    Ok(ControlResponse {
        op_code: bytes[1],
        measurement: bytes[2],
        status: bytes[3],
        more: bytes.get(4).is_some_and(|&b| b != 0),
        params: bytes.get(5..).map(<[u8]>::to_vec).unwrap_or_default(),
    })
}
