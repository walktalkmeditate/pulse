use std::fs::{self, File};
use std::io::{self, BufWriter, Write};
use std::path::Path;

use anyhow::{Context, Result};
use serde::Serialize;

use crate::paths::Layout;

pub struct Diagnostics {
    log: Option<BufWriter<File>>,
    raw: Option<BufWriter<File>>,
    failures: Vec<String>,
    problems: Vec<Problem>,
}

struct Problem {
    kind: String,
    first: String,
    count: usize,
}

#[derive(Serialize)]
struct RawLine<'a> {
    at: f64,
    source: &'a str,
    hex: String,
}

impl Diagnostics {
    pub fn none() -> Diagnostics {
        Diagnostics {
            log: None,
            raw: None,
            failures: Vec::new(),
            problems: Vec::new(),
        }
    }

    pub fn open(layout: &Layout, id: &str, verbose: bool, raw: bool) -> Result<Diagnostics> {
        Ok(Diagnostics {
            log: if verbose {
                Some(create(&layout.logs, &format!("{id}.log"))?)
            } else {
                None
            },
            raw: if raw {
                Some(create(&layout.raw, &format!("{id}.jsonl"))?)
            } else {
                None
            },
            failures: Vec::new(),
            problems: Vec::new(),
        })
    }

    pub fn line(&mut self, message: &str) {
        self.tally(message);
        if let Some(log) = self.log.as_mut()
            && let Err(err) = writeln!(log, "{message}")
        {
            self.failures
                .push(format!("stopped writing the log file: {err}"));
            self.log = None;
        }
    }

    pub fn summary(&self) -> Vec<String> {
        self.problems
            .iter()
            .map(|problem| format!("{} × {}", problem.count, problem.first))
            .collect()
    }

    pub fn is_logging(&self) -> bool {
        self.log.is_some()
    }

    fn tally(&mut self, message: &str) {
        let kind = message.split(':').next().unwrap_or(message).trim();
        match self
            .problems
            .iter_mut()
            .find(|problem| problem.kind == kind)
        {
            Some(problem) => problem.count += 1,
            None => self.problems.push(Problem {
                kind: kind.to_string(),
                first: message.to_string(),
                count: 1,
            }),
        }
    }

    pub fn raw(&mut self, at: f64, source: &str, bytes: &[u8]) {
        let Some(raw) = self.raw.as_mut() else {
            return;
        };
        let line = RawLine {
            at,
            source,
            hex: to_hex(bytes),
        };
        let result = serde_json::to_writer(&mut *raw, &line)
            .map_err(io::Error::from)
            .and_then(|()| raw.write_all(b"\n"));
        if let Err(err) = result {
            self.failures
                .push(format!("stopped writing the raw Bluetooth log: {err}"));
            self.raw = None;
        }
    }

    pub fn finish(&mut self) -> &[String] {
        if let Some(log) = self.log.as_mut()
            && let Err(err) = log.flush()
        {
            self.failures
                .push(format!("couldn't finish the log file: {err}"));
        }
        if let Some(raw) = self.raw.as_mut()
            && let Err(err) = raw.flush()
        {
            self.failures
                .push(format!("couldn't finish the raw Bluetooth log: {err}"));
        }
        &self.failures
    }
}

pub fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn create(dir: &Path, name: &str) -> Result<BufWriter<File>> {
    fs::create_dir_all(dir).with_context(|| format!("couldn't create {}", dir.display()))?;
    let path = dir.join(name);
    let file =
        File::create(&path).with_context(|| format!("couldn't create {}", path.display()))?;
    Ok(BufWriter::new(file))
}
