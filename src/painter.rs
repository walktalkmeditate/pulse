//! Draws on its own thread, so the sit's recording never waits on the
//! terminal. Views hand over jobs; if the terminal falls behind, a job still
//! waiting is replaced by the newer one.

use std::io::{self, Write};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::Instant;

use pulse_core::draw::Rgb;
use pulse_core::scene::Motion;

use crate::canvas::{Canvas, Job};
use crate::term::caps::{Caps, Graphics};

#[derive(Default)]
struct Slot {
    job: Option<Job>,
    closing: bool,
    error: Option<String>,
}

#[derive(Default)]
struct Shared {
    slot: Mutex<Slot>,
    ready: Condvar,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Slot> {
        self.slot.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub struct Painter {
    shared: Arc<Shared>,
    thread: Option<JoinHandle<()>>,
    graphics: Graphics,
    requested_at: Option<Instant>,
}

impl Painter {
    pub fn spawn(caps: Caps, paper: Rgb, mut out: impl Write + Send + 'static) -> Painter {
        let shared = Arc::new(Shared::default());
        let worker = shared.clone();
        let thread = thread::spawn(move || {
            let mut canvas = Canvas::new(caps, paper);
            while let Some(job) = next_job(&worker) {
                let escapes = canvas.render(&job);
                if let Err(err) = canvas.show(&mut out, escapes) {
                    worker.lock().error.get_or_insert(err.to_string());
                }
            }
        });
        Painter {
            shared,
            thread: Some(thread),
            graphics: caps.graphics,
            requested_at: None,
        }
    }

    pub fn due(&self, motion: Motion) -> bool {
        let interval = match (motion, self.graphics) {
            (Motion::Reduced, _) => 1.0,
            (Motion::Full, Graphics::Kitty) => 0.05,
            (Motion::Full, _) => 0.1,
        };
        self.requested_at
            .is_none_or(|at| at.elapsed().as_secs_f64() >= interval - 0.001)
    }

    pub fn paint(&mut self, job: Job) -> io::Result<()> {
        let mut slot = self.shared.lock();
        if let Some(err) = slot.error.take() {
            return Err(io::Error::other(format!(
                "couldn't draw on the terminal: {err}"
            )));
        }
        slot.job = Some(job);
        drop(slot);
        self.shared.ready.notify_one();
        self.requested_at = Some(Instant::now());
        Ok(())
    }

    pub fn finish(&mut self) {
        let Some(thread) = self.thread.take() else {
            return;
        };
        self.shared.lock().closing = true;
        self.shared.ready.notify_one();
        let _ = thread.join();
    }
}

impl Drop for Painter {
    fn drop(&mut self) {
        self.finish();
    }
}

fn next_job(shared: &Shared) -> Option<Job> {
    let mut slot = shared.lock();
    loop {
        if let Some(job) = slot.job.take() {
            return Some(job);
        }
        if slot.closing {
            return None;
        }
        slot = shared
            .ready
            .wait(slot)
            .unwrap_or_else(PoisonError::into_inner);
    }
}
