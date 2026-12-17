use std::sync::{Arc, Mutex};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

use crate::bell::{Bell, bowl_samples};

pub struct CpalBell {
    playhead: Arc<Mutex<Option<usize>>>,
    _stream: cpal::Stream,
}

impl CpalBell {
    pub fn try_open() -> Option<CpalBell> {
        let host = cpal::default_host();
        let device = host.default_output_device()?;
        let config = device.default_output_config().ok()?;
        let channels = usize::from(config.channels()).max(1);
        let samples = Arc::new(bowl_samples(config.sample_rate().0));
        let playhead = Arc::new(Mutex::new(None::<usize>));
        let stream_playhead = Arc::clone(&playhead);
        let stream = device
            .build_output_stream(
                &config.into(),
                move |data: &mut [f32], _: &cpal::OutputCallbackInfo| {
                    let mut head = stream_playhead.lock().unwrap_or_else(|p| p.into_inner());
                    for frame in data.chunks_mut(channels) {
                        let sample = match *head {
                            Some(i) if i < samples.len() => {
                                *head = Some(i + 1);
                                samples[i]
                            }
                            _ => {
                                *head = None;
                                0.0
                            }
                        };
                        frame.fill(sample);
                    }
                },
                |err| eprintln!("pulse: audio stream error: {err}"),
                None,
            )
            .ok()?;
        stream.play().ok()?;
        Some(CpalBell {
            playhead,
            _stream: stream,
        })
    }
}

impl Bell for CpalBell {
    fn ring(&self) {
        *self.playhead.lock().unwrap_or_else(|p| p.into_inner()) = Some(0);
    }
}
