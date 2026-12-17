use pulse_core::sit::Input;
use tokio::sync::mpsc;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeviceEvent {
    HeartRate(Vec<u8>),
    PmdControl(Vec<u8>),
    PmdData(Vec<u8>),
    Disconnected,
    Reconnected,
    Problem(String),
}

impl DeviceEvent {
    pub fn raw(&self) -> Option<(&'static str, &[u8])> {
        match self {
            DeviceEvent::HeartRate(bytes) => Some(("hr", bytes.as_slice())),
            DeviceEvent::PmdControl(bytes) => Some(("pmd-control", bytes.as_slice())),
            DeviceEvent::PmdData(bytes) => Some(("pmd-data", bytes.as_slice())),
            _ => None,
        }
    }

    pub fn into_input(self) -> Result<Input, String> {
        match self {
            DeviceEvent::HeartRate(bytes) => Ok(Input::HeartRate(bytes)),
            DeviceEvent::PmdControl(bytes) => Ok(Input::PmdControl(bytes)),
            DeviceEvent::PmdData(bytes) => Ok(Input::PmdData(bytes)),
            DeviceEvent::Disconnected => Ok(Input::Disconnected),
            DeviceEvent::Reconnected => Ok(Input::Reconnected),
            DeviceEvent::Problem(message) => Err(message),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeviceInfo {
    pub name: String,
    pub has_pmd: bool,
    pub firmware: Option<String>,
}

pub struct DeviceLink {
    pub info: DeviceInfo,
    pub events: mpsc::Receiver<DeviceEvent>,
    pub commands: mpsc::Sender<Vec<u8>>,
}
