//! Teaching pulse which way a sitter's chest moves as an in-breath begins, from a sit
//! marked with Space (`pulse sit --teach`). The direction is kept with the strap, each
//! later sit records it, and earlier sits from the same strap that lack it gain it, so
//! the terminal, `pulse open` and the website all read them alike.

use std::fs;
use std::path::Path;

use anyhow::{Context, Result};
use pulse_core::analysis::breath::learn_inhale;
use pulse_core::session::Session;

use crate::config::State;
use crate::marks::read_marks;
use crate::store;

/// What teaching came to: how many marks it learned from, and how many earlier sits
/// gained the direction.
#[derive(Debug, PartialEq, Eq)]
pub struct Taught {
    pub marks: usize,
    pub earlier_sits: usize,
}

/// Learns the in-breath direction from the sit at `sit` and its marks, records it in that
/// sit and in `state`, and adds it to the sits in `sits_dir` from the same strap that have
/// none. None, with nothing changed, when the marks don't show a direction clearly.
pub fn teach(
    sit: &Path,
    marks: &Path,
    sits_dir: &Path,
    state: &mut State,
) -> Result<Option<Taught>> {
    let mut session = read_session(sit)?;
    let marked = read_marks(marks)?;
    let Some(inhale) = session
        .streams
        .accelerometer
        .as_ref()
        .and_then(|acc| learn_inhale(acc, &marked))
    else {
        return Ok(None);
    };
    session.inhale = Some(inhale);
    store::rewrite(sit, &session.to_json()?)?;
    state.inhale = Some(inhale);
    let earlier_sits = add_to_sits(sits_dir, &session.device.id, inhale)?;
    Ok(Some(Taught {
        marks: marked.len(),
        earlier_sits,
    }))
}

/// Adds `inhale` to each sit in `sits_dir` from strap `device` that has none, leaving
/// the rest of each file as it was; returns how many it changed.
pub fn add_to_sits(sits_dir: &Path, device: &str, inhale: [f64; 3]) -> Result<usize> {
    if device.is_empty() {
        return Ok(0);
    }
    let mut changed = 0;
    let entries =
        fs::read_dir(sits_dir).with_context(|| format!("couldn't read {}", sits_dir.display()))?;
    for entry in entries {
        let path = entry?.path();
        if !path.to_string_lossy().ends_with(".pulse.json") {
            continue;
        }
        let Ok(mut session) = read_session(&path) else {
            continue;
        };
        if session.device.id != device || session.inhale.is_some() {
            continue;
        }
        session.inhale = Some(inhale);
        store::rewrite(&path, &session.to_json()?)?;
        changed += 1;
    }
    Ok(changed)
}

fn read_session(path: &Path) -> Result<Session> {
    let bytes = fs::read(path).with_context(|| format!("couldn't read {}", path.display()))?;
    Session::from_json(&bytes).with_context(|| format!("{} isn't a pulse sit", path.display()))
}
