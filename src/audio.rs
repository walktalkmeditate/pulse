use std::cell::RefCell;
use std::sync::{Arc, Mutex};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

use crate::bell::{Bell, bowl_samples};

pub struct CpalBell {
    stream: RefCell<Option<cpal::Stream>>,
    problem: Arc<Mutex<Option<String>>>,
}

impl CpalBell {
    pub fn try_open() -> Option<CpalBell> {
        let device = cpal::default_host().default_output_device()?;
        device.default_output_config().ok()?;
        Some(CpalBell {
            stream: RefCell::new(None),
            problem: Arc::new(Mutex::new(None)),
        })
    }

    fn play(&self) -> Result<cpal::Stream, String> {
        let device = cpal::default_host()
            .default_output_device()
            .ok_or_else(|| "no audio output device".to_string())?;
        let config = device.default_output_config().map_err(|e| e.to_string())?;
        let channels = usize::from(config.channels()).max(1);
        let samples = bowl_samples(config.sample_rate().0);
        let mut position = 0usize;
        let problem = Arc::clone(&self.problem);
        let stream = device
            .build_output_stream(
                &config.into(),
                move |data: &mut [f32], _: &cpal::OutputCallbackInfo| {
                    for frame in data.chunks_mut(channels) {
                        frame.fill(samples.get(position).copied().unwrap_or(0.0));
                        position = position.saturating_add(1);
                    }
                },
                move |err| {
                    *problem.lock().unwrap_or_else(|p| p.into_inner()) = Some(err.to_string());
                },
                None,
            )
            .map_err(|e| e.to_string())?;
        stream.play().map_err(|e| e.to_string())?;
        Ok(stream)
    }
}

impl Bell for CpalBell {
    fn ring(&self) {
        let mut current = self.stream.borrow_mut();
        *current = None;
        match self.play() {
            Ok(stream) => *current = Some(stream),
            Err(err) => {
                *self.problem.lock().unwrap_or_else(|p| p.into_inner()) =
                    Some(format!("couldn't play the bell: {err}"));
            }
        }
    }

    fn take_problem(&self) -> Option<String> {
        self.problem
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .take()
    }
}
