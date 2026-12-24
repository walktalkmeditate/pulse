//! Teaching pulse which way a sitter's chest moves as an in-breath begins, from a sit
//! marked with Space (`pulse sit --teach`). The direction is kept with the strap, each
//! later sit records it, and earlier sit files from the same strap that lack it gain it,
//! so whatever reads those files reads their breaths the same way. Copies the browser
//! already holds keep the guess, since an import passes over a sit it has.

use std::fs;
use std::path::Path;

use anyhow::{Context, Result};
use pulse_core::analysis::breath::learn_inhale;
use pulse_core::session::Session;

use crate::config::State;
use crate::marks::read_marks;
use crate::store;

/// What teaching came to: how many marks it learned from, how many earlier sits gained
/// the direction, and why any that should have couldn't.
#[derive(Debug, PartialEq, Eq)]
pub struct Taught {
    pub marks: usize,
    pub earlier_sits: usize,
    pub unwritten: Vec<String>,
}

/// Learns the in-breath direction from the sit at `sit` and its marks, records it in that
/// sit and in `state`, and adds it to the sits in `sits_dir` from the same strap that have
/// none. None, with nothing changed, when the marks don't show a direction clearly. An
/// earlier sit that can't be written is listed in `unwritten`; the teaching stands.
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
    let (earlier_sits, unwritten) = add_to_sits(sits_dir, &session.device.id, inhale);
    Ok(Some(Taught {
        marks: marked.len(),
        earlier_sits,
        unwritten,
    }))
}

/// Adds `inhale` to each sit in `sits_dir` from strap `device` that has none, leaving
/// the rest of each file as it was, and passing over any file pulse can't write back
/// exactly. Returns how many it changed, and why any it should have changed couldn't
/// be written.
pub fn add_to_sits(sits_dir: &Path, device: &str, inhale: [f64; 3]) -> (usize, Vec<String>) {
    let mut changed = 0;
    let mut unwritten = Vec::new();
    if device.is_empty() {
        return (changed, unwritten);
    }
    let entries = match fs::read_dir(sits_dir) {
        Ok(entries) => entries,
        Err(err) => {
            unwritten.push(format!("couldn't read {}: {err}", sits_dir.display()));
            return (changed, unwritten);
        }
    };
    for path in entries.filter_map(|entry| entry.ok().map(|entry| entry.path())) {
        if !path.to_string_lossy().ends_with(".pulse.json") {
            continue;
        }
        let Some(mut session) = rewritable(&path) else {
            continue;
        };
        if session.device.id != device || session.inhale.is_some() {
            continue;
        }
        session.inhale = Some(inhale);
        let written = session
            .to_json()
            .map_err(anyhow::Error::from)
            .and_then(|bytes| store::rewrite(&path, &bytes));
        match written {
            Ok(()) => changed += 1,
            Err(err) => unwritten.push(format!("{err:#}")),
        }
    }
    (changed, unwritten)
}

/// The sit at `path`, if pulse would write it back byte for byte: a file holding fields
/// this build doesn't know would lose them.
fn rewritable(path: &Path) -> Option<Session> {
    let bytes = fs::read(path).ok()?;
    let session = Session::from_json(&bytes).ok()?;
    (session.to_json().ok()? == bytes).then_some(session)
}

fn read_session(path: &Path) -> Result<Session> {
    let bytes = fs::read(path).with_context(|| format!("couldn't read {}", path.display()))?;
    Session::from_json(&bytes).with_context(|| format!("{} isn't a pulse sit", path.display()))
}
