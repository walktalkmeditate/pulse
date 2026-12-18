//! Exports: every sit as a zip laid out like the sits folder, or one sit's
//! session file. An export never overwrites a file, and one that fails leaves
//! no file behind that looks complete.

use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use zip::CompressionMethod;
use zip::write::{SimpleFileOptions, ZipWriter};

use crate::index::{SESSION_SUFFIX, session_files};

/// The folder every session sits in inside an export, as in pulse's own data.
pub const SITS_FOLDER: &str = "sits";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Exported {
    pub path: PathBuf,
    pub count: usize,
    pub bytes: u64,
}

/// "pulse-sits-2026-12-17.zip", for a local date written YYYY-MM-DD.
pub fn zip_name(date: &str) -> String {
    format!("pulse-sits-{date}.zip")
}

/// Where an export named `name` goes: inside `to` when it is a folder, at `to`
/// otherwise, in `cwd` without one; never onto an existing file.
pub fn destination(to: Option<&Path>, cwd: &Path, name: &str) -> PathBuf {
    let path = match to {
        Some(to) if to.is_dir() => to.join(name),
        Some(to) => to.to_path_buf(),
        None => cwd.join(name),
    };
    unused(path)
}

/// Every session file in `sits_dir`, byte for byte, as `sits/<name>` in a zip
/// at `dest`; nothing is written when there are no sits.
pub fn export_all(sits_dir: &Path, dest: &Path) -> Result<Option<Exported>> {
    let names: Vec<String> = session_files(sits_dir)?
        .unwrap_or_default()
        .into_iter()
        .map(|(name, _, _)| name)
        .collect();
    if names.is_empty() {
        return Ok(None);
    }
    let bytes = write_atomically(dest, |file| {
        let mut zip = ZipWriter::new(BufWriter::new(file));
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        for name in &names {
            let path = sits_dir.join(name);
            let bytes =
                fs::read(&path).with_context(|| format!("couldn't read {}", path.display()))?;
            zip.start_file(format!("{SITS_FOLDER}/{name}"), options)?;
            zip.write_all(&bytes)?;
        }
        zip.finish()?.flush()?;
        Ok(())
    })?;
    Ok(Some(Exported {
        path: dest.to_path_buf(),
        count: names.len(),
        bytes,
    }))
}

/// One sit's session file, byte for byte, at `dest`.
pub fn export_one(session_file: &Path, dest: &Path) -> Result<Exported> {
    let bytes = fs::read(session_file)
        .with_context(|| format!("couldn't read {}", session_file.display()))?;
    let size = write_atomically(dest, |file| Ok(file.write_all(&bytes)?))?;
    Ok(Exported {
        path: dest.to_path_buf(),
        count: 1,
        bytes: size,
    })
}

/// Writes through `write` into a hidden file beside `dest` and renames it into
/// place, so `dest` appears only when complete; on failure the hidden file goes.
fn write_atomically(dest: &Path, write: impl FnOnce(&mut File) -> Result<()>) -> Result<u64> {
    let name = dest
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let temp = dest.with_file_name(format!(".{name}.part"));
    let written: Result<u64> = (|| {
        let mut file = File::create(&temp)?;
        write(&mut file)?;
        file.sync_all()?;
        fs::rename(&temp, dest)?;
        Ok(fs::metadata(dest)?.len())
    })();
    if written.is_err() && temp.exists() {
        fs::remove_file(&temp)
            .with_context(|| format!("couldn't remove the unfinished {}", temp.display()))?;
    }
    written.with_context(|| format!("couldn't export to {}", dest.display()))
}

/// `path`, or `name-2.ext`, `name-3.ext`…: the first that doesn't exist yet.
fn unused(path: PathBuf) -> PathBuf {
    if !path.exists() {
        return path;
    }
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let (stem, extension) = split_extension(&name);
    (2..)
        .map(|n| path.with_file_name(format!("{stem}-{n}{extension}")))
        .find(|candidate| !candidate.exists())
        .expect("some number is free")
}

fn split_extension(name: &str) -> (&str, &str) {
    if let Some(stem) = name.strip_suffix(SESSION_SUFFIX) {
        return (stem, SESSION_SUFFIX);
    }
    match name.rfind('.') {
        Some(dot) if dot > 0 => name.split_at(dot),
        _ => (name, ""),
    }
}
