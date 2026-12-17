use std::time::Duration;

use pulse_core::sim::{SimPacket, Simulator};
use tokio::sync::mpsc;
use tokio::time::{Instant, MissedTickBehavior, interval};

use crate::device::{DeviceEvent, DeviceInfo, DeviceLink};

pub const SIMULATED_NAME: &str = "Simulated H10";
const TICK: Duration = Duration::from_millis(100);

pub fn connect(seed: u64) -> DeviceLink {
    let (event_tx, event_rx) = mpsc::channel(256);
    let (command_tx, command_rx) = mpsc::channel(8);
    tokio::spawn(run(Simulator::new(seed), event_tx, command_rx));
    DeviceLink {
        info: DeviceInfo {
            name: SIMULATED_NAME.to_string(),
            has_pmd: true,
            firmware: Some("simulated".to_string()),
        },
        events: event_rx,
        commands: command_tx,
    }
}

async fn run(
    mut sim: Simulator,
    events: mpsc::Sender<DeviceEvent>,
    mut commands: mpsc::Receiver<Vec<u8>>,
) {
    let start = Instant::now();
    let mut ticker = interval(TICK);
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
    loop {
        let command = tokio::select! {
            _ = ticker.tick() => None,
            command = commands.recv() => match command {
                Some(bytes) => Some(bytes),
                None => return,
            },
        };
        for (_, packet) in sim.advance(start.elapsed().as_secs_f64()) {
            let event = match packet {
                SimPacket::HeartRate(bytes) => DeviceEvent::HeartRate(bytes),
                SimPacket::PmdData(bytes) => DeviceEvent::PmdData(bytes),
            };
            if events.send(event).await.is_err() {
                return;
            }
        }
        if let Some(bytes) = command
            && events
                .send(DeviceEvent::PmdControl(sim.answer(&bytes)))
                .await
                .is_err()
        {
            return;
        }
    }
}
