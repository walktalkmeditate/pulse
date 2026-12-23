use std::fmt;
use std::pin::Pin;
use std::time::Duration;

use btleplug::api::bleuuid::uuid_from_u16;
use btleplug::api::{
    Central, CentralEvent, CentralState, Characteristic, Manager as _, Peripheral as _, ScanFilter,
    ValueNotification, WriteType,
};
use btleplug::platform::{Adapter, Manager, Peripheral};
use futures::{Stream, StreamExt};
use tokio::sync::mpsc;
use tokio::time::MissedTickBehavior;
use uuid::Uuid;

use crate::device::{DeviceEvent, DeviceInfo, DeviceLink};
use crate::help;

pub const SCAN_TIMEOUT: Duration = Duration::from_secs(10);
const POLL_EVERY: Duration = Duration::from_millis(250);
const RECONNECT_EVERY: Duration = Duration::from_secs(2);

const HEART_RATE_SERVICE: Uuid = uuid_from_u16(0x180D);
const HEART_RATE_MEASUREMENT: Uuid = uuid_from_u16(0x2A37);
const FIRMWARE_REVISION: Uuid = uuid_from_u16(0x2A26);
const PMD_CONTROL: Uuid = Uuid::from_u128(0xFB005C81_02E7_F387_1CAD_8ACD2D8DF0C8);
const PMD_DATA: Uuid = Uuid::from_u128(0xFB005C82_02E7_F387_1CAD_8ACD2D8DF0C8);
const PREFERRED_PREFIX: &str = "Polar H10";

#[derive(Debug)]
pub enum BleError {
    NoAdapter,
    PoweredOff,
    PermissionDenied { terminal: &'static str },
    NotFound { wanted: Option<String> },
    NotAHeartRateStrap(String),
    Backend(btleplug::Error),
}

impl fmt::Display for BleError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            BleError::NoAdapter => f.write_str(help::NO_ADAPTER),
            BleError::PoweredOff => f.write_str(help::POWERED_OFF),
            BleError::PermissionDenied { terminal } => {
                f.write_str(&help::permission_denied(terminal))
            }
            BleError::NotFound { wanted } => f.write_str(&help::not_found(wanted.as_deref())),
            BleError::NotAHeartRateStrap(name) => f.write_str(&help::not_a_heart_rate_strap(name)),
            BleError::Backend(err) => {
                f.write_str(&help::backend(std::env::consts::OS, &err.to_string()))
            }
        }
    }
}

impl std::error::Error for BleError {}

fn classify(err: btleplug::Error) -> BleError {
    match err {
        btleplug::Error::PermissionDenied => BleError::PermissionDenied {
            terminal: help::terminal_app(std::env::var("TERM_PROGRAM").ok().as_deref()),
        },
        other => BleError::Backend(other),
    }
}

pub fn pick_index(names: &[&str], wanted: Option<&str>) -> Option<usize> {
    match wanted {
        Some(name) => names.iter().position(|n| *n == name),
        None => names
            .iter()
            .position(|n| n.starts_with(PREFERRED_PREFIX))
            .or(if names.is_empty() { None } else { Some(0) }),
    }
}

struct Strap {
    name: String,
    peripheral: Peripheral,
}

struct Chars {
    pmd_control: Option<Characteristic>,
}

async fn adapter() -> Result<Adapter, BleError> {
    let manager = Manager::new().await.map_err(classify)?;
    let adapter = manager
        .adapters()
        .await
        .map_err(classify)?
        .into_iter()
        .next()
        .ok_or(BleError::NoAdapter)?;
    if let Ok(CentralState::PoweredOff) = adapter.adapter_state().await {
        return Err(BleError::PoweredOff);
    }
    Ok(adapter)
}

async fn straps(adapter: &Adapter) -> Result<Vec<Strap>, BleError> {
    let mut found = Vec::new();
    for peripheral in adapter.peripherals().await.map_err(classify)? {
        let Ok(Some(properties)) = peripheral.properties().await else {
            continue;
        };
        let Some(name) = properties.local_name else {
            continue;
        };
        if properties.services.contains(&HEART_RATE_SERVICE) || name.starts_with("Polar") {
            found.push(Strap { name, peripheral });
        }
    }
    Ok(found)
}

pub async fn scan(timeout: Duration) -> Result<Vec<String>, BleError> {
    let adapter = adapter().await?;
    adapter
        .start_scan(ScanFilter {
            services: vec![HEART_RATE_SERVICE],
        })
        .await
        .map_err(classify)?;
    tokio::time::sleep(timeout).await;
    let mut names: Vec<String> = straps(&adapter)
        .await?
        .into_iter()
        .map(|s| s.name)
        .collect();
    adapter.stop_scan().await.map_err(classify)?;
    names.sort();
    names.dedup();
    Ok(names)
}

async fn find(adapter: &Adapter, wanted: Option<&str>) -> Result<Strap, BleError> {
    adapter
        .start_scan(ScanFilter {
            services: vec![HEART_RATE_SERVICE],
        })
        .await
        .map_err(classify)?;
    let deadline = tokio::time::Instant::now() + SCAN_TIMEOUT;
    let found = loop {
        let mut candidates = straps(adapter).await?;
        let names: Vec<&str> = candidates.iter().map(|s| s.name.as_str()).collect();
        if let Some(index) = pick_index(&names, wanted) {
            break Some(candidates.swap_remove(index));
        }
        if tokio::time::Instant::now() >= deadline {
            break None;
        }
        tokio::time::sleep(POLL_EVERY).await;
    };
    adapter.stop_scan().await.map_err(classify)?;
    found.ok_or_else(|| BleError::NotFound {
        wanted: wanted.map(str::to_string),
    })
}

async fn subscribe(peripheral: &Peripheral, name: &str) -> Result<Chars, BleError> {
    peripheral.discover_services().await.map_err(classify)?;
    let all = peripheral.characteristics();
    let find = |uuid: Uuid| all.iter().find(|c| c.uuid == uuid).cloned();
    let heart_rate = find(HEART_RATE_MEASUREMENT)
        .ok_or_else(|| BleError::NotAHeartRateStrap(name.to_string()))?;
    peripheral.subscribe(&heart_rate).await.map_err(classify)?;
    let pmd = match (find(PMD_CONTROL), find(PMD_DATA)) {
        (Some(control), Some(data)) => {
            peripheral.subscribe(&control).await.map_err(classify)?;
            peripheral.subscribe(&data).await.map_err(classify)?;
            Some(control)
        }
        _ => None,
    };
    Ok(Chars { pmd_control: pmd })
}

async fn read_firmware(peripheral: &Peripheral) -> Option<String> {
    let characteristic = peripheral
        .characteristics()
        .into_iter()
        .find(|c| c.uuid == FIRMWARE_REVISION)?;
    let bytes = peripheral.read(&characteristic).await.ok()?;
    let text = String::from_utf8(bytes).ok()?;
    let trimmed = text.trim_end_matches('\0').trim();
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

pub async fn connect(wanted: Option<&str>) -> Result<DeviceLink, BleError> {
    let adapter = adapter().await?;
    let strap = find(&adapter, wanted).await?;
    strap.peripheral.connect().await.map_err(classify)?;
    let chars = subscribe(&strap.peripheral, &strap.name).await?;
    let info = DeviceInfo {
        name: strap.name.clone(),
        has_pmd: chars.pmd_control.is_some(),
        firmware: read_firmware(&strap.peripheral).await,
    };
    let (event_tx, event_rx) = mpsc::channel(256);
    let (command_tx, command_rx) = mpsc::channel(8);
    tokio::spawn(pump(adapter, strap, chars, event_tx, command_rx));
    Ok(DeviceLink {
        info,
        events: event_rx,
        commands: command_tx,
    })
}

/// Whether a change in the Mac's (or PC's) Bluetooth means scanning for the
/// strap again: Bluetooth turning off stops the scan, and a scan asked for
/// while it's off is ignored, so nothing would find the strap once it's back.
pub fn rescans_on(state: &CentralState, connected: bool) -> bool {
    !connected && *state == CentralState::PoweredOn
}

const LOG_FAILURE_EVERY: u32 = 30;

pub fn should_log_failure(attempt: u32) -> bool {
    attempt == 1 || attempt.is_multiple_of(LOG_FAILURE_EVERY)
}

type Notifications = Pin<Box<dyn Stream<Item = ValueNotification> + Send>>;

struct Live {
    peripheral: Peripheral,
    chars: Chars,
    notifications: Notifications,
}

async fn reconnect(adapter: &Adapter, name: &str) -> Result<Live, String> {
    let mut candidates = straps(adapter).await.map_err(|e| e.to_string())?;
    let names: Vec<&str> = candidates.iter().map(|s| s.name.as_str()).collect();
    let index =
        pick_index(&names, Some(name)).ok_or_else(|| format!("{name} isn't advertising yet"))?;
    let peripheral = candidates.swap_remove(index).peripheral;
    peripheral.connect().await.map_err(|e| e.to_string())?;
    let chars = subscribe(&peripheral, name)
        .await
        .map_err(|e| e.to_string())?;
    let notifications = peripheral
        .notifications()
        .await
        .map_err(|e| e.to_string())?;
    Ok(Live {
        peripheral,
        chars,
        notifications,
    })
}

fn route(notification: ValueNotification) -> Option<DeviceEvent> {
    if notification.uuid == HEART_RATE_MEASUREMENT {
        Some(DeviceEvent::HeartRate(notification.value))
    } else if notification.uuid == PMD_CONTROL {
        Some(DeviceEvent::PmdControl(notification.value))
    } else if notification.uuid == PMD_DATA {
        Some(DeviceEvent::PmdData(notification.value))
    } else {
        None
    }
}

async fn pump(
    adapter: Adapter,
    strap: Strap,
    chars: Chars,
    events: mpsc::Sender<DeviceEvent>,
    mut commands: mpsc::Receiver<Vec<u8>>,
) {
    let name = strap.name;
    let streams = (
        strap.peripheral.notifications().await,
        adapter.events().await,
    );
    let (Ok(notifications), Ok(mut central_events)) = streams else {
        let _ = events
            .send(DeviceEvent::Problem(
                "couldn't listen to the strap".to_string(),
            ))
            .await;
        let _ = events.send(DeviceEvent::Disconnected).await;
        return;
    };
    let mut live = Live {
        peripheral: strap.peripheral,
        chars,
        notifications,
    };
    let mut connected = true;
    let mut failures = 0u32;
    let mut retry = tokio::time::interval(RECONNECT_EVERY);
    retry.set_missed_tick_behavior(MissedTickBehavior::Delay);

    loop {
        let problem = tokio::select! {
            Some(notification) = live.notifications.next() => {
                let Some(event) = route(notification) else { continue };
                if events.send(event).await.is_err() {
                    break;
                }
                None
            }
            command = commands.recv() => {
                let Some(bytes) = command else { break };
                match live.chars.pmd_control.as_ref() {
                    Some(control) => live
                        .peripheral
                        .write(control, &bytes, WriteType::WithResponse)
                        .await
                        .err()
                        .map(|err| format!("couldn't write to the strap: {err}")),
                    None => None,
                }
            }
            Some(event) = central_events.next() => match event {
                CentralEvent::DeviceDisconnected(gone) if connected && gone == live.peripheral.id() => {
                    connected = false;
                    failures = 0;
                    retry.reset();
                    if events.send(DeviceEvent::Disconnected).await.is_err() {
                        break;
                    }
                    adapter
                        .start_scan(ScanFilter { services: vec![HEART_RATE_SERVICE] })
                        .await
                        .err()
                        .map(|err| format!("couldn't scan for the strap after it dropped: {err}"))
                }
                CentralEvent::StateUpdate(state) if rescans_on(&state, connected) => adapter
                    .start_scan(ScanFilter { services: vec![HEART_RATE_SERVICE] })
                    .await
                    .err()
                    .map(|err| format!("couldn't scan for the strap after Bluetooth came back on: {err}")),
                _ => None,
            },
            _ = retry.tick(), if !connected => match reconnect(&adapter, &name).await {
                Ok(fresh) => {
                    live = fresh;
                    connected = true;
                    if events.send(DeviceEvent::Reconnected).await.is_err() {
                        break;
                    }
                    adapter
                        .stop_scan()
                        .await
                        .err()
                        .map(|err| format!("couldn't stop scanning after reconnecting: {err}"))
                }
                Err(err) => {
                    failures += 1;
                    should_log_failure(failures)
                        .then(|| format!("reconnect attempt {failures} failed: {err}"))
                }
            },
        };
        if let Some(problem) = problem
            && events.send(DeviceEvent::Problem(problem)).await.is_err()
        {
            break;
        }
    }
    let _ = live.peripheral.disconnect().await;
}
