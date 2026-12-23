//! Builds a breath fixture from a sit marked with `pulse sit --mark-breaths`:
//! its length, heartbeats and motion, and its marks, written to
//! `crates/pulse-core/tests/fixtures/breath/<name>.json`. Nothing else of the
//! sit is kept: no ECG, date, note, practice or device id.
//!
//! cargo run --example breath_fixture -- <sit file> <marks file> <name>

use std::fs;
use std::path::Path;

use anyhow::{Context, Result, bail};
use pulse::marks::read_marks;
use pulse_core::analysis::agreement::MarkedSit;
use pulse_core::session::Session;

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [sit_path, marks_path, name] = args.as_slice() else {
        bail!("usage: breath_fixture <sit file> <marks file> <name>");
    };
    let bytes = fs::read(sit_path).with_context(|| format!("couldn't read {sit_path}"))?;
    let session =
        Session::from_json(&bytes).with_context(|| format!("{sit_path} isn't a pulse sit"))?;
    let marks = read_marks(Path::new(marks_path))?;
    if marks.is_empty() {
        bail!("{marks_path} holds no marks");
    }
    let Some(marked) = MarkedSit::from_session(&session, marks) else {
        bail!("{sit_path} has no motion recording to tune breath detection against");
    };
    let folder =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/pulse-core/tests/fixtures/breath");
    fs::create_dir_all(&folder).with_context(|| format!("couldn't create {}", folder.display()))?;
    let path = folder.join(format!("{name}.json"));
    fs::write(&path, serde_json::to_vec(&marked)?)
        .with_context(|| format!("couldn't write {}", path.display()))?;
    println!(
        "wrote {} ({} marks over {:.0} s)",
        path.display(),
        marked.marks.len(),
        marked.duration_secs
    );
    Ok(())
}
