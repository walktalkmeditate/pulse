//! Builds a breath fixture from a sit marked with `pulse sit --mark-breaths`:
//! its length, heartbeats and motion, and its marks, written to
//! `crates/pulse-core/tests/fixtures/breath/<name>.json`. Nothing else of the
//! sit is kept: no ECG, date, note, practice or device id.
//!
//! cargo run --example breath_fixture -- <sit file> <marks file> <name> [<from>-<to> ...]
//!
//! Each `<from>-<to>` is a stretch, in seconds into the sit, where breaths went
//! unmarked; it is left out of the scoring.

use std::fs;
use std::path::Path;

use anyhow::{Context, Result, bail};
use pulse::marks::read_marks;
use pulse_core::analysis::agreement::MarkedSit;
use pulse_core::session::Session;

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [sit_path, marks_path, name, stretches @ ..] = args.as_slice() else {
        bail!("usage: breath_fixture <sit file> <marks file> <name> [<from>-<to> ...]");
    };
    if name.is_empty() || name.contains(['/', '\\', '.']) {
        bail!("{name:?} should be a plain name, like natural");
    }
    let unmarked = stretches
        .iter()
        .map(|stretch| stretch_of(stretch))
        .collect::<Result<Vec<_>>>()?;
    let bytes = fs::read(sit_path).with_context(|| format!("couldn't read {sit_path}"))?;
    let session =
        Session::from_json(&bytes).with_context(|| format!("{sit_path} isn't a pulse sit"))?;
    let marks_file = Path::new(marks_path);
    if marks_file
        .file_stem()
        .is_none_or(|stem| *stem != *session.id)
    {
        bail!(
            "{marks_path} isn't this sit's marks: they're kept as marks/{}.jsonl",
            session.id
        );
    }
    let marks = read_marks(marks_file)?;
    if marks.is_empty() {
        bail!("{marks_path} holds no marks");
    }
    let Some(mut marked) = MarkedSit::from_session(&session, marks) else {
        bail!("{sit_path} has no motion recording to tune breath detection against");
    };
    if let Some(stray) = marked
        .marks
        .iter()
        .find(|&&at| !(0.0..=marked.duration_secs).contains(&at))
    {
        bail!(
            "{marks_path} has a mark at {stray:.1} s, outside the sit's {:.0} s",
            marked.duration_secs
        );
    }
    marked.unmarked = unmarked;
    let folder =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/pulse-core/tests/fixtures/breath");
    fs::create_dir_all(&folder).with_context(|| format!("couldn't create {}", folder.display()))?;
    let path = folder.join(format!("{name}.json"));
    fs::write(&path, serde_json::to_vec(&marked)?)
        .with_context(|| format!("couldn't write {}", path.display()))?;
    println!(
        "wrote {} ({} marks over {:.0} s; stretches left unmarked: {})",
        path.display(),
        marked.marks.len(),
        marked.duration_secs,
        marked.unmarked.len()
    );
    Ok(())
}

fn stretch_of(text: &str) -> Result<(f64, f64)> {
    let not_a_stretch = || format!("{text:?} isn't a stretch in seconds, like 189-291");
    let (from, to) = text.split_once('-').with_context(not_a_stretch)?;
    let from: f64 = from.trim().parse().with_context(not_a_stretch)?;
    let to: f64 = to.trim().parse().with_context(not_a_stretch)?;
    if from >= to {
        bail!("{text:?} ends before it starts");
    }
    Ok((from, to))
}
