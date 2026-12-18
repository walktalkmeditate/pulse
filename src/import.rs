//! Imports: sits from zips and session files, trusting no name, path or size
//! inside them. Every file is checked before any is written, each sit is named
//! from its own start time and practice, and each appears whole or not at all.

use std::collections::HashSet;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

use anyhow::{Context, Result, anyhow};
use pulse_core::session::{Session, file_name};
use serde::Serialize;
use zip::ZipArchive;

use crate::index::{self, SESSION_SUFFIX};
use crate::store;

/// The most a session file may hold; a day-long sit is about 200 MB.
pub const MAX_SIT_BYTES: u64 = 512 * 1024 * 1024;
const ZIP_START: &[u8; 4] = b"PK\x03\x04";
const TOO_LARGE: &str = "too large to be a sit";

/// A file to import, and the name the report gives it.
pub struct Source<'a> {
    pub path: &'a Path,
    pub name: &'a str,
}

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize)]
pub struct ImportReport {
    pub added: Vec<String>,
    pub skipped: usize,
    pub invalid: Vec<Invalid>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Invalid {
    pub name: String,
    pub reason: String,
}

/// A sit found in a file: its id and the name it will be written under.
struct Found {
    id: String,
    name: String,
}

/// What checking a file found: a sit, or why it isn't one.
type Checked = std::result::Result<Found, String>;

struct Planned {
    source: usize,
    entry: Option<usize>,
    name: String,
}

/// Adds the sits in `sources` to `sits_dir`. Sits already there, by id, are
/// counted and skipped; files that aren't sits are listed with the reason. A
/// file larger than `limit` bytes is never read past it.
pub fn import(sits_dir: &Path, sources: &[Source], limit: u64) -> Result<ImportReport> {
    let mut files = Vec::with_capacity(sources.len());
    for source in sources {
        let file = File::open(source.path)
            .with_context(|| format!("couldn't read {}", source.path.display()))?;
        files.push(file);
    }
    let mut present: HashSet<String> = index::refresh(sits_dir)?
        .entries
        .into_iter()
        .map(|entry| entry.id)
        .collect();
    let mut report = ImportReport::default();
    let mut planned = Vec::new();
    let mut archives: Vec<Option<ZipArchive<File>>> = Vec::with_capacity(sources.len());
    for (i, (source, mut file)) in sources.iter().zip(files).enumerate() {
        let read = |err: io::Error| {
            anyhow!(err).context(format!("couldn't read {}", source.path.display()))
        };
        if !starts_as_zip(&mut file).map_err(read)? {
            let found = read_limited(&mut file, limit).map_err(read)?;
            let checked = found
                .ok_or_else(|| TOO_LARGE.to_string())
                .and_then(|bytes| check(&bytes));
            plan(
                checked,
                source.name,
                i,
                None,
                &mut present,
                &mut planned,
                &mut report,
            );
            archives.push(None);
            continue;
        }
        match ZipArchive::new(file) {
            Ok(mut archive) => {
                for entry in 0..archive.len() {
                    if let Some((name, checked)) = read_entry(&mut archive, entry, limit) {
                        plan(
                            checked,
                            &name,
                            i,
                            Some(entry),
                            &mut present,
                            &mut planned,
                            &mut report,
                        );
                    }
                }
                archives.push(Some(archive));
            }
            Err(err) => {
                report.invalid.push(Invalid {
                    name: source.name.to_string(),
                    reason: format!("not a zip pulse can open ({err})"),
                });
                archives.push(None);
            }
        }
    }
    for plan in planned {
        let written = reread(
            &sources[plan.source],
            archives[plan.source].as_mut(),
            plan.entry,
            limit,
        )
        .and_then(|bytes| store::save_raw(sits_dir, &plan.name, &bytes));
        match written {
            Ok(name) => report.added.push(name),
            Err(err) => return Err(err.context(stopped_after(&report.added))),
        }
    }
    Ok(report)
}

fn check(bytes: &[u8]) -> Checked {
    let session = Session::from_json(bytes).map_err(|err| err.to_string())?;
    let name = file_name(&session.started_at, &session.practice).map_err(|err| err.to_string())?;
    Ok(Found {
        id: session.id,
        name,
    })
}

fn plan(
    checked: Checked,
    label: &str,
    source: usize,
    entry: Option<usize>,
    present: &mut HashSet<String>,
    planned: &mut Vec<Planned>,
    report: &mut ImportReport,
) {
    match checked {
        Ok(found) => {
            if present.insert(found.id) {
                planned.push(Planned {
                    source,
                    entry,
                    name: found.name,
                });
            } else {
                report.skipped += 1;
            }
        }
        Err(reason) => report.invalid.push(Invalid {
            name: label.to_string(),
            reason,
        }),
    }
}

/// An entry's name and what checking it found; nothing for entries that aren't
/// sits: folders, other files, and what macOS adds when it zips a folder.
fn read_entry(
    archive: &mut ZipArchive<File>,
    index: usize,
    limit: u64,
) -> Option<(String, Checked)> {
    let mut entry = match archive.by_index(index) {
        Ok(entry) => entry,
        Err(err) => return Some((format!("entry {}", index + 1), Err(err.to_string()))),
    };
    let name = String::from_utf8_lossy(entry.name_raw()).into_owned();
    if entry.is_dir() || !is_sit_entry(&name) {
        return None;
    }
    if entry.size() > limit {
        return Some((name, Err(TOO_LARGE.to_string())));
    }
    let checked = match read_limited(&mut entry, limit) {
        Ok(Some(bytes)) => check(&bytes),
        Ok(None) => Err(TOO_LARGE.to_string()),
        Err(err) if holds_more_than_it_claims(&err) => Err(TOO_LARGE.to_string()),
        Err(err) => Err(err.to_string()),
    };
    Some((name, checked))
}

/// The zip crate stops reading an entry that holds more than its stated size,
/// with an error it tells apart only by its wording.
fn holds_more_than_it_claims(err: &io::Error) -> bool {
    err.kind() == io::ErrorKind::InvalidData && err.to_string().contains("larger than its declared")
}

fn is_sit_entry(name: &str) -> bool {
    let parts: Vec<&str> = name.split(['/', '\\']).collect();
    let last = parts.last().copied().unwrap_or_default();
    last.ends_with(SESSION_SUFFIX) && !last.starts_with("._") && !parts.contains(&"__MACOSX")
}

/// The bytes of a sit planned in the first pass, read again for writing.
fn reread(
    source: &Source,
    archive: Option<&mut ZipArchive<File>>,
    entry: Option<usize>,
    limit: u64,
) -> Result<Vec<u8>> {
    let found = match (archive, entry) {
        (Some(archive), Some(entry)) => read_limited(&mut archive.by_index(entry)?, limit)?,
        _ => read_limited(&mut File::open(source.path)?, limit)?,
    };
    found.ok_or_else(|| anyhow!("{} grew {TOO_LARGE}", source.name))
}

fn stopped_after(added: &[String]) -> String {
    match added.len() {
        0 => "couldn't finish the import after adding 0 sits".to_string(),
        n => format!(
            "couldn't finish the import after adding {n} {} ({})",
            if n == 1 { "sit" } else { "sits" },
            added.join(", ")
        ),
    }
}

fn starts_as_zip(file: &mut File) -> io::Result<bool> {
    let mut start = [0u8; 4];
    let read = file.read(&mut start)?;
    file.seek(SeekFrom::Start(0))?;
    Ok(read == 4 && &start == ZIP_START)
}

/// Everything `reader` holds, or nothing when it holds more than `limit` bytes.
fn read_limited(reader: &mut impl Read, limit: u64) -> io::Result<Option<Vec<u8>>> {
    let mut bytes = Vec::new();
    reader.take(limit + 1).read_to_end(&mut bytes)?;
    Ok((bytes.len() as u64 <= limit).then_some(bytes))
}
