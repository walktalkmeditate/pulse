use std::fs::{self, File, OpenOptions};
use std::io::{self, BufWriter, Write};
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use pulse_core::journal::{Entry, Header, parse_journal};
use serde::Serialize;

pub struct JournalWriter {
    writer: BufWriter<File>,
    path: PathBuf,
}

impl JournalWriter {
    pub fn create(dir: &Path, header: &Header) -> Result<JournalWriter> {
        fs::create_dir_all(dir).with_context(|| format!("couldn't create {}", dir.display()))?;
        let path = dir.join(format!("{}.jsonl", header.id));
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .with_context(|| format!("couldn't create {}", path.display()))?;
        let mut journal = JournalWriter {
            writer: BufWriter::new(file),
            path,
        };
        journal.write_line(header)?;
        journal.flush()?;
        Ok(journal)
    }

    pub fn append(&mut self, entry: &Entry) -> Result<()> {
        self.write_line(entry)
    }

    pub fn flush(&mut self) -> Result<()> {
        self.writer
            .flush()
            .and_then(|()| self.writer.get_ref().sync_data())
            .with_context(|| format!("couldn't save {}", self.path.display()))
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    fn write_line<T: Serialize>(&mut self, value: &T) -> Result<()> {
        serde_json::to_writer(&mut self.writer, value)
            .map_err(io::Error::from)
            .and_then(|()| self.writer.write_all(b"\n"))
            .with_context(|| format!("couldn't write {}", self.path.display()))
    }
}

pub fn read(path: &Path) -> Result<(Header, Vec<Entry>)> {
    let text =
        fs::read_to_string(path).with_context(|| format!("couldn't read {}", path.display()))?;
    parse_journal(&text).with_context(|| format!("couldn't read {}", path.display()))
}

pub fn unfinished(dir: &Path) -> Result<Vec<PathBuf>> {
    let listing = match fs::read_dir(dir) {
        Ok(listing) => listing,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => return Err(err).with_context(|| format!("couldn't list {}", dir.display())),
    };
    let mut paths = Vec::new();
    for entry in listing {
        let path = entry
            .with_context(|| format!("couldn't list {}", dir.display()))?
            .path();
        if path.extension().is_some_and(|ext| ext == "jsonl") {
            paths.push(path);
        }
    }
    paths.sort();
    Ok(paths)
}
