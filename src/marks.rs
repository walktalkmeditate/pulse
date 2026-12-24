//! Breaths a sitter marks with Space during `pulse sit --mark-breaths`, kept
//! beside the sit for tuning breath detection against.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

/// Presses closer together than this are one mark: a held key repeats, after a
/// delay that can pass half a second, and no breath is this short.
pub const MIN_MARK_GAP_SECS: f64 = 1.0;

#[derive(Serialize, Deserialize)]
struct Mark {
    at: f64,
}

/// Appends each mark to a sit's marks file as it is made, so a sit cut short keeps its marks.
pub struct MarkWriter {
    path: PathBuf,
    last_press: Option<f64>,
}

impl MarkWriter {
    pub fn new(path: PathBuf) -> MarkWriter {
        MarkWriter {
            path,
            last_press: None,
        }
    }

    /// Marks an in-breath `at` seconds into the sit, unless the key was pressed moments before.
    pub fn mark(&mut self, at: f64) -> Result<()> {
        let repeated = self
            .last_press
            .is_some_and(|last| at - last < MIN_MARK_GAP_SECS);
        self.last_press = Some(at);
        if repeated {
            return Ok(());
        }
        if let Some(folder) = self.path.parent() {
            fs::create_dir_all(folder)
                .with_context(|| format!("couldn't create {}", folder.display()))?;
        }
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)
            .with_context(|| format!("couldn't open {}", self.path.display()))?;
        writeln!(file, "{}", serde_json::to_string(&Mark { at })?)
            .with_context(|| format!("couldn't write to {}", self.path.display()))
    }
}

/// The marks in a marks file, in the order they were made.
pub fn read_marks(path: &Path) -> Result<Vec<f64>> {
    let text =
        fs::read_to_string(path).with_context(|| format!("couldn't read {}", path.display()))?;
    text.lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| {
            let mark: Mark = serde_json::from_str(line)
                .with_context(|| format!("{line:?} in {} isn't a mark", path.display()))?;
            Ok(mark.at)
        })
        .collect()
}
