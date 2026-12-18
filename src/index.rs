//! The summary cache in the sits folder: each sit's id, summary, seal and
//! first 20 minutes of heart rate, so lists, the seal wall, the practice pages
//! and imports never reopen session files. It's rebuilt from the session
//! files whenever it's missing, stale, or from an older analysis version.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

use anyhow::{Context, Result, bail};
use pulse_core::analysis::summary::{ANALYSIS_VERSION, Summary};
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::history::curve;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::Session;
use serde::{Deserialize, Serialize};

pub const INDEX_FILE: &str = "index.json";
pub const SESSION_SUFFIX: &str = ".pulse.json";

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Index {
    pub analysis_version: u32,
    pub sits: Vec<Entry>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub file: String,
    pub size: u64,
    pub modified_secs: u64,
    pub id: String,
    pub summary: Summary,
    pub seal: Seal,
    pub curve: Vec<Option<f64>>,
}

#[derive(Debug, Default)]
pub struct Listing {
    pub entries: Vec<Entry>,
    pub problems: Vec<String>,
}

pub fn refresh(sits_dir: &Path) -> Result<Listing> {
    let Some(files) = session_files(sits_dir)? else {
        return Ok(Listing::default());
    };
    let index_path = sits_dir.join(INDEX_FILE);
    let previous = read_index(&index_path);
    let mut listing = Listing::default();
    let mut analyzed = 0;
    for (file, size, modified_secs) in files {
        if let Some(entry) = cached(&previous, &file, size, modified_secs) {
            listing.entries.push(entry.clone());
            continue;
        }
        match summarize_file(&sits_dir.join(&file)) {
            Ok(read) => {
                analyzed += 1;
                listing.entries.push(Entry {
                    file,
                    size,
                    modified_secs,
                    id: read.id,
                    summary: read.summary,
                    seal: read.seal,
                    curve: read.curve,
                });
            }
            Err(err) => listing.problems.push(format!("{file}: {err:#}")),
        }
    }
    listing.entries.sort_by(|a, b| {
        b.summary
            .started_at
            .cmp(&a.summary.started_at)
            .then_with(|| b.file.cmp(&a.file))
    });
    let unchanged = analyzed == 0
        && previous.analysis_version == ANALYSIS_VERSION
        && previous.sits.len() == listing.entries.len();
    if unchanged {
        return Ok(listing);
    }
    write_index(
        &index_path,
        &Index {
            analysis_version: ANALYSIS_VERSION,
            sits: listing.entries.clone(),
        },
    )?;
    Ok(listing)
}

/// How many sits the next refresh will have to read and analyze.
pub fn pending(sits_dir: &Path) -> Result<usize> {
    let Some(files) = session_files(sits_dir)? else {
        return Ok(0);
    };
    let previous = read_index(&sits_dir.join(INDEX_FILE));
    Ok(files
        .iter()
        .filter(|(file, size, modified_secs)| {
            cached(&previous, file, *size, *modified_secs).is_none()
        })
        .count())
}

fn cached<'a>(index: &'a Index, file: &str, size: u64, modified_secs: u64) -> Option<&'a Entry> {
    index
        .sits
        .iter()
        .find(|e| e.file == file && e.size == size && e.modified_secs == modified_secs)
}

pub fn find_sit(which: &str, sits_dir: &Path, listing: &Listing) -> Result<PathBuf> {
    if which == "last" {
        return listing
            .entries
            .first()
            .map(|entry| sits_dir.join(&entry.file))
            .context("no sits yet. record one with `pulse sit`.");
    }
    let candidates = [
        PathBuf::from(which),
        sits_dir.join(which),
        sits_dir.join(format!("{which}{SESSION_SUFFIX}")),
    ];
    match candidates.into_iter().find(|path| path.is_file()) {
        Some(path) => Ok(path),
        None => bail!(
            "couldn't find a sit called {which:?} in {}",
            sits_dir.display()
        ),
    }
}

struct Summarized {
    id: String,
    summary: Summary,
    seal: Seal,
    curve: Vec<Option<f64>>,
}

fn summarize_file(path: &Path) -> Result<Summarized> {
    let bytes = fs::read(path).with_context(|| format!("couldn't read {}", path.display()))?;
    let session = Session::from_json(&bytes)?;
    let analysis = analyze(&session);
    let duration = session_duration(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let curve = curve(&analysis, duration);
    let summary = Summary::new(&session, analysis.measures, duration);
    Ok(Summarized {
        id: session.id,
        summary,
        seal,
        curve,
    })
}

pub fn session_files(dir: &Path) -> Result<Option<Vec<(String, u64, u64)>>> {
    let listing = match fs::read_dir(dir) {
        Ok(listing) => listing,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(err).with_context(|| format!("couldn't list {}", dir.display())),
    };
    let mut files = Vec::new();
    for entry in listing {
        let entry = entry.with_context(|| format!("couldn't list {}", dir.display()))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || !name.ends_with(SESSION_SUFFIX) {
            continue;
        }
        let meta = entry
            .metadata()
            .with_context(|| format!("couldn't inspect {name}"))?;
        let modified_secs = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_secs());
        files.push((name, meta.len(), modified_secs));
    }
    files.sort();
    Ok(Some(files))
}

fn read_index(path: &Path) -> Index {
    fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Index>(&bytes).ok())
        .filter(|index| index.analysis_version == ANALYSIS_VERSION)
        .unwrap_or_default()
}

/// Each write goes through its own temporary file, so refreshes running at
/// once (two tabs, or `pulse summary` beside `pulse open`) never collide.
fn write_index(path: &Path, index: &Index) -> Result<()> {
    static WRITES: AtomicU64 = AtomicU64::new(0);
    let temp = path.with_file_name(format!(
        ".{INDEX_FILE}.{}.{}.tmp",
        std::process::id(),
        WRITES.fetch_add(1, Ordering::Relaxed)
    ));
    let bytes = serde_json::to_vec(index).context("couldn't serialize the summary index")?;
    fs::write(&temp, bytes).with_context(|| format!("couldn't write {}", temp.display()))?;
    fs::rename(&temp, path).with_context(|| format!("couldn't replace {}", path.display()))
}
