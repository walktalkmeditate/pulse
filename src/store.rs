use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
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
