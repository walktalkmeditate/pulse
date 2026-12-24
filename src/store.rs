use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, bail};
use chrono::{DateTime, SecondsFormat, TimeDelta};
use pulse_core::journal::{Entry, assemble, last_at};
use pulse_core::session::{Session, file_name};

use crate::journal;

pub fn save(sits_dir: &Path, session: &Session) -> Result<PathBuf> {
    fs::create_dir_all(sits_dir)
        .with_context(|| format!("couldn't create {}", sits_dir.display()))?;
    let target = unique_path(
        sits_dir,
        &file_name(&session.started_at, &session.practice)?,
    );
    let temp = sits_dir.join(format!(".{}.tmp", session.id));
    write_synced(&temp, &session.to_json()?)
        .with_context(|| format!("couldn't write {}", temp.display()))?;
    fs::rename(&temp, &target)
        .with_context(|| format!("couldn't move the sit into {}", target.display()))?;
    sync_dir(sits_dir).with_context(|| format!("couldn't save {}", sits_dir.display()))?;
    Ok(target)
}

/// Writes a session file's own bytes as `name` in the sits folder, or as
/// `name-2`… when that is taken, through a hidden temporary file, so the sit
/// appears whole or not at all; returns the name it was given.
pub fn save_raw(sits_dir: &Path, name: &str, bytes: &[u8]) -> Result<String> {
    fs::create_dir_all(sits_dir)
        .with_context(|| format!("couldn't create {}", sits_dir.display()))?;
    let target = unique_path(sits_dir, name);
    let temp = sits_dir.join(format!(".import-{}.tmp", uuid::Uuid::new_v4().simple()));
    if let Err(err) = write_synced(&temp, bytes).and_then(|()| fs::rename(&temp, &target)) {
        let failure =
            anyhow::Error::new(err).context(format!("couldn't write {}", target.display()));
        return Err(discard_unfinished(&temp, failure));
    }
    sync_dir(sits_dir).with_context(|| format!("couldn't save {}", sits_dir.display()))?;
    Ok(target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default())
}

/// Removes the unfinished `temp` that `failure` left. A removal that fails is
/// added to `failure`, never put in its place, so the first cause is kept.
pub(crate) fn discard_unfinished(temp: &Path, failure: anyhow::Error) -> anyhow::Error {
    if !temp.exists() {
        return failure;
    }
    match fs::remove_file(temp) {
        Ok(()) => failure,
        Err(err) => failure.context(format!(
            "couldn't remove the unfinished {} ({err})",
            temp.display()
        )),
    }
}

/// Moves a sit out of the sits folder into the trash, under a unique name.
/// Nothing is ever erased; returns the name it has in the trash.
pub fn trash(sits_dir: &Path, trash_dir: &Path, file: &str) -> Result<String> {
    move_sit(sits_dir, trash_dir, file)
}

/// Moves a sit back from the trash, under a unique name; returns its new name.
pub fn restore(trash_dir: &Path, sits_dir: &Path, name: &str) -> Result<String> {
    move_sit(trash_dir, sits_dir, name)
}

pub fn trashed(trash_dir: &Path) -> Result<Vec<String>> {
    let listing = match fs::read_dir(trash_dir) {
        Ok(listing) => listing,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => {
            return Err(err).with_context(|| format!("couldn't list {}", trash_dir.display()));
        }
    };
    let mut names = Vec::new();
    for entry in listing {
        let entry = entry.with_context(|| format!("couldn't list {}", trash_dir.display()))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if plain_session_name(&name) {
            names.push(name);
        }
    }
    names.sort();
    Ok(names)
}

fn move_sit(from_dir: &Path, to_dir: &Path, name: &str) -> Result<String> {
    if !plain_session_name(name) {
        bail!("{name:?} isn't the name of a sit");
    }
    let from = from_dir.join(name);
    if !from.is_file() {
        bail!("no sit called {name} in {}", from_dir.display());
    }
    fs::create_dir_all(to_dir).with_context(|| format!("couldn't create {}", to_dir.display()))?;
    let to = unique_path(to_dir, name);
    fs::rename(&from, &to)
        .with_context(|| format!("couldn't move {} to {}", from.display(), to.display()))?;
    sync_dir(to_dir).with_context(|| format!("couldn't save {}", to_dir.display()))?;
    sync_dir(from_dir).with_context(|| format!("couldn't save {}", from_dir.display()))?;
    Ok(to
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default())
}

fn plain_session_name(name: &str) -> bool {
    name.ends_with(".pulse.json")
        && !name.starts_with('.')
        && !name.contains(['/', '\\'])
        && !name.contains("..")
}

/// Replaces `path` with `bytes` through a temporary file beside it, so a reader never
/// sees half a file.
pub fn rewrite(path: &Path, bytes: &[u8]) -> Result<()> {
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let temp = path.with_file_name(format!(".{name}.tmp"));
    if let Err(err) = write_synced(&temp, bytes).and_then(|()| fs::rename(&temp, path)) {
        let failure =
            anyhow::Error::new(err).context(format!("couldn't rewrite {}", path.display()));
        return Err(discard_unfinished(&temp, failure));
    }
    let dir = path.parent().unwrap_or(Path::new("."));
    sync_dir(dir).with_context(|| format!("couldn't save {}", dir.display()))
}

fn write_synced(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = File::create(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

#[cfg(unix)]
fn sync_dir(dir: &Path) -> io::Result<()> {
    File::open(dir)?.sync_all()
}

#[cfg(not(unix))]
fn sync_dir(_dir: &Path) -> io::Result<()> {
    Ok(())
}

fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let stem = name.trim_end_matches(".pulse.json");
    (2..)
        .map(|n| dir.join(format!("{stem}-{n}.pulse.json")))
        .find(|path| !path.exists())
        .expect("an unused file name exists")
}

pub fn finalize(
    journal_path: &Path,
    sits_dir: &Path,
    ended_at: Option<String>,
    note: Option<String>,
) -> Result<PathBuf> {
    let (header, entries) = journal::read(journal_path)?;
    let ended_at = match ended_at {
        Some(ended_at) => ended_at,
        None => end_from_entries(&header.started_at, &entries)?,
    };
    let session = assemble(header, entries, ended_at, note);
    let saved = save(sits_dir, &session)?;
    fs::remove_file(journal_path).with_context(|| {
        format!(
            "saved {} but couldn't remove {}",
            saved.display(),
            journal_path.display()
        )
    })?;
    Ok(saved)
}

pub fn end_from_entries(started_at: &str, entries: &[Entry]) -> Result<String> {
    let start = DateTime::parse_from_rfc3339(started_at)
        .with_context(|| format!("the unfinished sit has a bad start time {started_at:?}"))?;
    let end = start + TimeDelta::milliseconds((last_at(entries) * 1000.0).round() as i64);
    Ok(end.to_rfc3339_opts(SecondsFormat::Secs, false))
}
