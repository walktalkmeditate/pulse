# pulse Stage 3c (Export and import) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sits move between machines, and between the CLI and the dashboard: `pulse export` writes a zip of every sit (or copies one session file), `pulse import` adds sits from zips and session files, and the dashboard's "export all sits · import sits" does the same through `pulse open`.

**Architecture:** The CLI owns every rule. `export.rs` writes zips through a hidden file and never overwrites; `import.rs` checks every file before writing any (by what it holds, through a size limit, by sit id); `store::save_raw` writes each sit's own bytes under a name made from its start and practice. `pulse open` gains `GET /api/export` and `POST /api/import`, which run the same code on temporary files beside the sits folder. The page's store gains `exportAll` and `importFile`, and `transfer.ts` holds the dashboard's controls and flows. The core changes in one place: a practice slug is at most 48 characters.

**Tech Stack:** Rust 1.99.1 (edition 2024), axum, tokio; `zip` 9 (Deflate only) and `tokio-util` 0.7 (`io`) as new CLI dependencies; Vite 8, TypeScript 7, Vitest 5, jsdom.

**Spec:** `docs/superpowers/specs/2026-12-17-pulse-stage-3c-export-import-design.md` (parent: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`; builds on `docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md`)

## Global Constraints

- Edition 2024, toolchain 1.99.1.
- pulse-core stays pure: no I/O, no clock, no environment, no randomness. Its dependencies stay `serde` and `serde_json`, and it must still build for `wasm32-unknown-unknown`. Its only change here is the 48-character practice slug.
- New dependencies, all in the CLI crate: `zip = { version = "9", default-features = false, features = ["deflate"] }`, `tokio-util = { version = "0.7", features = ["io"] }`, and tokio's `fs` and `io-util` features. None in the core, `pulse-wasm` or `web/`.
- Zip entries are `sits/<name>.pulse.json`, each the file's bytes exactly as on disk, compressed with Deflate. The zip is named `pulse-sits-YYYY-MM-DD.zip` for today's local date.
- A file is a zip when it starts with `PK\x03\x04`; names and extensions are never trusted for this. Only entries whose name ends in `.pulse.json` are read; entries under `__MACOSX/` or whose last part starts with `._` are skipped without a word.
- A sit is at most 512 MB (`MAX_SIT_BYTES`), checked against an entry's stated size and by reading through 512 MB + 1 byte. An upload to `pulse open` is at most 4 GB (`UPLOAD_LIMIT`).
- Paths inside a zip never choose where a sit is written: each sit is written as `file_name(started_at, practice)`, with `-2`, `-3`… when that is taken.
- Everything pulse writes goes through a hidden temporary file and a rename. No temporary file outlives a failure, or a request the browser abandons.
- Wording, exactly: `no sits to export`; `too large to be a sit`; `not a zip pulse can open (…)`; `too large to import`; `exported 214 sits to pulse-sits-2026-12-17.zip (612 MB)`; `added 12 sits · 3 were already here`; `nothing new to add`; `couldn't read 1:`. On the page: `export all sits · import sits`, `Gathering your sits…`, `Downloaded pulse-sits-2026-12-17.zip`, `Importing 2 files…`, `Added 12 sits · 3 were already here`, `Nothing new to add`, `Couldn’t import:`.
- File and entry names, and reasons, are text on the page, never markup.
- American English. No comments that restate code.
- Rust: `cargo fmt --all` before every commit; `cargo clippy --workspace --all-targets -- -D warnings` must pass (check its exit status, not a piped tail). Web: `npx vitest run` and `npx tsc --noEmit` in `web/` must pass.
- Web tests use `// #given`, `// #when`, `// #then`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never run `pulse` against the real `~/.local/share/pulse` or `~/.config/pulse`; try it with `XDG_DATA_HOME`, `XDG_CONFIG_HOME` and `HOME` pointed at a scratch folder.

## Review Focus

1. **Zips made by Finder or by hand**: `__MACOSX/` resource forks, `._` files, folders, notes, sits at any depth, `../../` and absolute entry names, a zip called `.json` or a session called `.zip`. Only sits are read, quietly, and each is written under its own derived name inside the sits folder. Tests: Task 3 `entry_names_never_choose_where_a_sit_is_written` and `a_file_is_read_by_what_it_holds_not_what_it_is_called`.
2. **The same sits imported twice, or one sit in two files of one import**: the second copy is counted as already here, never written as `-2`. Tests: Task 3 `importing_the_same_sits_again_adds_nothing` and `a_sit_that_appears_twice_is_added_once`; Task 7 "sends them one at a time, in order, and adds up what each did".
3. **A disk that fills, or a folder that refuses writes, partway through an import**: the sits already written stay, the error names them, the rest stay out, and no temporary file is left; through `pulse open` the same failure answers 500 with that error. Tests: Task 3 `a_failed_write_says_what_was_added_and_leaves_no_temporary_file`; Task 5 `an_import_that_cannot_write_says_what_it_added_and_leaves_nothing`.
4. **Very large files**: a zip-bomb entry claiming 2 GB is refused unread; an entry holding more than it claims, and a session file over 512 MB, are refused; an upload over 4 GB answers 413 and leaves nothing; an export the browser abandons leaves no hidden zip. Tests: Task 3 `an_entry_larger_than_a_sit_can_be_is_refused`, `an_entry_holding_more_than_it_claims_is_refused` and `a_session_file_larger_than_a_sit_can_be_is_refused`; Task 5 `an_upload_over_the_limit_is_refused_and_leaves_nothing` and `an_export_abandoned_while_it_is_gathered_leaves_no_file_behind`.
5. **A practice name hundreds of characters long**, which would make a file name no file system accepts: its slug stops at 48 characters, and such a sit imports under the shortened name. Tests: Task 3 `a_long_practice_makes_a_slug_short_enough_for_any_file_system` and `a_very_long_practice_imports_under_a_shortened_name`.

## File Structure

```
Cargo.toml                         zip; tokio fs and io-util; tokio-util
crates/pulse-core/src/session.rs   practice_slug stops at 48 characters
src/
├── index.rs      Entry.id; session_files becomes pub
├── export.rs     zip_name, destination, export_all, export_one
├── import.rs     MAX_SIT_BYTES, Source, ImportReport, Invalid, import
├── store.rs      save_raw
├── cli.rs        Command::Export, Command::Import
├── commands.rs   export, import
├── report.rs     exported_all_line, exported_one_line, size_text, import_lines
├── open.rs       GET /api/export, POST /api/import, UPLOAD_LIMIT, Dashboard.upload_limit
└── lib.rs        the export and import modules and commands
web/src/
├── types.ts      ImportReport
├── store.ts      SessionStore.exportAll, SessionStore.importFile
├── transfer.ts   importSummary, importFiles, exportAll, couldntImport, acceptDrops, transferControls
├── main.ts       the controls at the foot of the home page, drops, the "Couldn’t import" list
└── style.css     .transfer, .import-problems
```

---

### Task 1: Keep each sit's id in the index

**Files:**
- Modify: `src/index.rs` (`Entry.id`; `summarize_file` returns a `Summarized`)
- Test: `tests/index.rs`

**Interfaces:**
- Produces: `index::Entry { file, id: String, … }`, serialized in `index.json` as `"id"`. An `index.json` without ids fails to parse and is rebuilt once.

- [ ] **Step 1: Write the failing tests**

In `tests/index.rs`, add after `an_index_from_before_curves_is_rebuilt_with_them`:

```rust
#[test]
fn every_entry_carries_its_sits_id() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 3, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let session = Session::from_json(&fs::read(path).unwrap()).unwrap();
    assert_eq!(listing.entries[0].id, session.id);
    assert_eq!(read_index(dir.path()).sits[0].id, session.id);
}

#[test]
fn an_index_from_before_ids_is_rebuilt_with_them() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut old: serde_json::Value =
        serde_json::from_slice(&fs::read(dir.path().join(INDEX_FILE)).unwrap()).unwrap();
    for sit in old["sits"].as_array_mut().unwrap() {
        sit.as_object_mut().unwrap().remove("id");
    }
    fs::write(dir.path().join(INDEX_FILE), old.to_string()).unwrap();
    let session = Session::from_json(&fs::read(path).unwrap()).unwrap();
    assert_eq!(refresh(dir.path()).unwrap().entries[0].id, session.id);
    assert_eq!(read_index(dir.path()).sits[0].id, session.id);
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test index`
Expected: FAIL to compile: ``no field `id` on type `pulse::index::Entry` `` (four times).

- [ ] **Step 3: Implement**

Import (Task 3) learns which sits are present from the index, without opening their files. `summarize_file` already reads each session; it now hands back the id with the rest.

**File:** `src/index.rs`
```rust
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

fn session_files(dir: &Path) -> Result<Option<Vec<(String, u64, u64)>>> {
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
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test --test index`
Expected: `20 passed`.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: 471 Rust tests pass; clippy exits 0.

```bash
git add src/index.rs tests/index.rs
git commit -m "Keep each sit's id in the index

Import skips sits that are already here by id, and should learn which
ones are here without opening every file. An index from before ids
fails to parse and is rebuilt once, as with seals and curves.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2: Export every sit as a zip, or one sit as its file

**Files:**
- Modify: `Cargo.toml` (adds `zip`; `Cargo.lock` follows)
- Create: `src/export.rs`
- Modify: `src/index.rs` (`session_files` becomes `pub`)
- Modify: `src/lib.rs` (adds `pub mod export;`)
- Test: `tests/export.rs`

**Interfaces:**
- Consumes: `index::session_files(dir) -> Result<Option<Vec<(String, u64, u64)>>>` (name, size, modified), `index::SESSION_SUFFIX`.
- Produces: `export::SITS_FOLDER = "sits"`; `export::Exported { path: PathBuf, count: usize, bytes: u64 }`; `export::zip_name(date: &str) -> String`; `export::destination(to: Option<&Path>, cwd: &Path, name: &str) -> PathBuf`; `export::export_all(sits_dir: &Path, dest: &Path) -> Result<Option<Exported>>` (`None` when there are no sits, and nothing is written); `export::export_one(session_file: &Path, dest: &Path) -> Result<Exported>`.

- [ ] **Step 1: Write the failing tests**

**File:** `tests/export.rs`
```rust
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use pulse::export::{destination, export_all, export_one, zip_name};
use pulse::store;
use pulse_core::sim::simulated_session;
use tempfile::tempdir;

fn save_sit(dir: &Path, seed: u64, started_at: &str) -> PathBuf {
    store::save(
        dir,
        &simulated_session(seed, 120.0, started_at, started_at, "breath"),
    )
    .unwrap()
}

fn entries(zip: &Path) -> Vec<(String, Vec<u8>)> {
    let mut archive = zip::ZipArchive::new(fs::File::open(zip).unwrap()).unwrap();
    let mut out = Vec::new();
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).unwrap();
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).unwrap();
        out.push((entry.name().unwrap().to_string(), bytes));
    }
    out.sort();
    out
}

fn files_in(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

#[test]
fn an_export_holds_every_sit_under_sits_byte_for_byte() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let saved = [
        save_sit(sits.path(), 1, "2026-12-14T07:30:00-08:00"),
        save_sit(sits.path(), 2, "2026-12-15T07:30:00-08:00"),
        save_sit(sits.path(), 3, "2026-12-16T07:30:00-08:00"),
    ];
    let dest = out.path().join("all.zip");
    let exported = export_all(sits.path(), &dest).unwrap().expect("an export");
    assert_eq!(exported.count, 3);
    assert_eq!(exported.path, dest);
    assert_eq!(exported.bytes, fs::metadata(&dest).unwrap().len());
    let expected: Vec<(String, Vec<u8>)> = saved
        .iter()
        .map(|path| {
            let name = path.file_name().unwrap().to_string_lossy();
            (format!("sits/{name}"), fs::read(path).unwrap())
        })
        .collect();
    assert_eq!(entries(&dest), expected);
}

#[test]
fn the_index_hidden_files_and_other_files_stay_out_and_unreadable_sits_go_in() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    save_sit(sits.path(), 1, "2026-12-14T07:30:00-08:00");
    pulse::index::refresh(sits.path()).unwrap();
    fs::write(sits.path().join(".hidden.pulse.json"), b"{}").unwrap();
    fs::write(sits.path().join("notes.txt"), b"hello").unwrap();
    fs::write(sits.path().join("broken.pulse.json"), b"{}").unwrap();
    let dest = out.path().join("all.zip");
    export_all(sits.path(), &dest).unwrap();
    let names: Vec<String> = entries(&dest).into_iter().map(|(name, _)| name).collect();
    assert_eq!(
        names,
        [
            "sits/2026-12-14_0730_breath.pulse.json",
            "sits/broken.pulse.json"
        ]
    );
}

#[test]
fn no_sits_export_nothing() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let dest = out.path().join("all.zip");
    assert!(export_all(sits.path(), &dest).unwrap().is_none());
    assert!(
        export_all(&sits.path().join("missing"), &dest)
            .unwrap()
            .is_none()
    );
    assert!(files_in(out.path()).is_empty());
}

#[test]
fn the_zip_is_named_for_the_day() {
    assert_eq!(zip_name("2026-12-17"), "pulse-sits-2026-12-17.zip");
}

#[test]
fn an_export_goes_to_the_current_folder_a_given_folder_or_a_given_name() {
    let cwd = tempdir().unwrap();
    let elsewhere = tempdir().unwrap();
    let name = "pulse-sits-2026-12-17.zip";
    assert_eq!(destination(None, cwd.path(), name), cwd.path().join(name));
    assert_eq!(
        destination(Some(elsewhere.path()), cwd.path(), name),
        elsewhere.path().join(name)
    );
    let chosen = elsewhere.path().join("mine.zip");
    assert_eq!(destination(Some(&chosen), cwd.path(), name), chosen);
}

#[test]
fn an_export_never_overwrites_a_file() {
    let cwd = tempdir().unwrap();
    let name = "pulse-sits-2026-12-17.zip";
    fs::write(cwd.path().join(name), b"older").unwrap();
    assert_eq!(
        destination(None, cwd.path(), name),
        cwd.path().join("pulse-sits-2026-12-17-2.zip")
    );
    fs::write(cwd.path().join("pulse-sits-2026-12-17-2.zip"), b"older").unwrap();
    assert_eq!(
        destination(None, cwd.path(), name),
        cwd.path().join("pulse-sits-2026-12-17-3.zip")
    );
    let session = "2026-12-14_0730_breath.pulse.json";
    fs::write(cwd.path().join(session), b"older").unwrap();
    assert_eq!(
        destination(None, cwd.path(), session),
        cwd.path().join("2026-12-14_0730_breath-2.pulse.json")
    );
}

#[test]
fn one_sit_is_exported_as_its_own_file() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let path = save_sit(sits.path(), 1, "2026-12-14T07:30:00-08:00");
    let dest = out.path().join("2026-12-14_0730_breath.pulse.json");
    let exported = export_one(&path, &dest).unwrap();
    assert_eq!(exported.count, 1);
    assert_eq!(fs::read(&dest).unwrap(), fs::read(&path).unwrap());
    assert_eq!(files_in(out.path()), ["2026-12-14_0730_breath.pulse.json"]);
}

#[test]
fn a_failed_export_leaves_nothing_that_looks_complete() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    save_sit(sits.path(), 1, "2026-12-14T07:30:00-08:00");
    fs::create_dir(sits.path().join("z-folder.pulse.json")).unwrap();
    let dest = out.path().join("all.zip");
    let err = export_all(sits.path(), &dest).unwrap_err();
    assert!(
        format!("{err:#}").contains("z-folder.pulse.json"),
        "{err:#}"
    );
    assert!(files_in(out.path()).is_empty());
    let missing = out.path().join("no-such-folder").join("all.zip");
    let err = export_all(sits.path(), &missing).unwrap_err();
    assert!(format!("{err:#}").contains("no-such-folder"), "{err:#}");
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test export`
Expected: FAIL to compile: ``unresolved import `pulse::export` `` and ``cannot find module or crate `zip` in this scope``.

- [ ] **Step 3: Implement**

In `Cargo.toml`, under `[dependencies]`, after `webbrowser = "1"`:

```toml
zip = { version = "9", default-features = false, features = ["deflate"] }
```

In `src/index.rs`, make the listing of session files public, so export lists exactly the files the index reads:

```rust
pub fn session_files(dir: &Path) -> Result<Option<Vec<(String, u64, u64)>>> {
```

In `src/lib.rs`, add `pub mod export;` in alphabetical order among the modules.

`write_atomically` writes into `.{name}.part` beside the destination and renames it into place; on any failure the part file is removed. `unused` adds `-2`, `-3`… before the extension, treating `.pulse.json` as one extension.

**File:** `src/export.rs`
```rust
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
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test --test export`
Expected: `8 passed`.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo tree -p pilgrim-pulse-core -e normal --depth 1`
Expected: 479 Rust tests pass; clippy exits 0; the core's tree shows only `serde` and `serde_json`.

```bash
git add Cargo.toml Cargo.lock src/export.rs src/index.rs src/lib.rs tests/export.rs
git commit -m "Export every sit as a zip, or one sit as its file

The zip holds sits/<name>.pulse.json, each file's bytes as on disk, so
unzipping gives a folder like pulse's own. It is written through a
hidden file and renamed, so a failed export never leaves a file that
looks complete, and it never takes the name of a file already there.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3: Import sits from zips and session files, trusting nothing inside them

**Files:**
- Modify: `crates/pulse-core/src/session.rs` (`practice_slug` stops at 48 characters)
- Modify: `src/store.rs` (`save_raw`)
- Create: `src/import.rs`
- Modify: `src/lib.rs` (adds `pub mod import;`)
- Test: `crates/pulse-core/tests/session.rs`, `tests/import.rs`

**Interfaces:**
- Consumes: `index::refresh(sits_dir) -> Result<Listing>` with `Entry.id` (Task 1); `index::SESSION_SUFFIX`; `Session::from_json`; `session::file_name(started_at, practice) -> Result<String>`; `export::export_all` (Task 2, in the tests).
- Produces: `import::MAX_SIT_BYTES: u64 = 512 MiB`; `import::Source<'a> { path: &'a Path, name: &'a str }` (`name` labels the report); `import::ImportReport { added: Vec<String>, skipped: usize, invalid: Vec<Invalid> }` and `import::Invalid { name: String, reason: String }`, both `Serialize` with these field names; `import::import(sits_dir: &Path, sources: &[Source], limit: u64) -> Result<ImportReport>`; `store::save_raw(sits_dir: &Path, name: &str, bytes: &[u8]) -> Result<String>` (returns the name it was written under).

- [ ] **Step 1: Write the failing tests**

In `crates/pulse-core/tests/session.rs`, add after `slugs_practice_names_for_file_names`:

```rust
#[test]
fn a_long_practice_makes_a_slug_short_enough_for_any_file_system() {
    assert_eq!(practice_slug(&"a".repeat(300)), "a".repeat(48));
    let cut_at_a_dash = format!("{} {}", "a".repeat(47), "bbbb");
    assert_eq!(practice_slug(&cut_at_a_dash), "a".repeat(47));
}
```

`claiming` rewrites an entry's stated size in the zip's central directory, which is how a zip bomb lies; the zip crate's own check then catches an entry that holds more than it claims.

**File:** `tests/import.rs`
```rust
use std::fs;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

use pulse::export::export_all;
use pulse::import::{ImportReport, Invalid, MAX_SIT_BYTES, Source, import};
use pulse::store;
use pulse_core::session::Session;
use pulse_core::sim::simulated_session;
use tempfile::tempdir;
use zip::write::{SimpleFileOptions, ZipWriter};

fn sit_bytes(seed: u64, started_at: &str, practice: &str) -> Vec<u8> {
    simulated_session(seed, 120.0, started_at, started_at, practice)
        .to_json()
        .unwrap()
}

fn zip_of(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in entries {
        zip.start_file(*name, SimpleFileOptions::default()).unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

fn put(dir: &Path, name: &str, bytes: &[u8]) -> PathBuf {
    let path = dir.join(name);
    fs::write(&path, bytes).unwrap();
    path
}

fn names_in(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .map(|listing| {
            listing
                .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
                .collect()
        })
        .unwrap_or_default();
    names.sort();
    names
}

fn sits_in(dir: &Path) -> Vec<String> {
    names_in(dir)
        .into_iter()
        .filter(|name| name.ends_with(".pulse.json"))
        .collect()
}

fn import_files(sits: &Path, paths: &[&Path]) -> anyhow::Result<ImportReport> {
    let labels: Vec<String> = paths
        .iter()
        .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
        .collect();
    let sources: Vec<Source> = paths
        .iter()
        .zip(&labels)
        .map(|(path, name)| Source { path, name })
        .collect();
    import(sits, &sources, MAX_SIT_BYTES)
}

fn invalid(name: &str, reason: &str) -> Invalid {
    Invalid {
        name: name.to_string(),
        reason: reason.to_string(),
    }
}

/// A zip whose central directory says `entry` holds `claimed` bytes.
fn claiming(mut zip: Vec<u8>, claimed: u32) -> Vec<u8> {
    let at = zip
        .windows(4)
        .position(|w| w == b"PK\x01\x02")
        .expect("a central directory");
    zip[at + 24..at + 28].copy_from_slice(&claimed.to_le_bytes());
    zip
}

#[test]
fn an_export_imported_into_an_empty_folder_gives_the_same_files() {
    let a = tempdir().unwrap();
    let b = tempdir().unwrap();
    let out = tempdir().unwrap();
    for (seed, day) in [(1, 14), (2, 15), (3, 16)] {
        store::save(
            a.path(),
            &simulated_session(
                seed,
                120.0,
                &format!("2026-12-{day}T07:30:00-08:00"),
                "",
                "breath",
            ),
        )
        .unwrap();
    }
    let zip = out.path().join("all.zip");
    export_all(a.path(), &zip).unwrap();
    let report = import_files(b.path(), &[&zip]).unwrap();
    assert_eq!(report.added, sits_in(a.path()));
    assert_eq!((report.skipped, report.invalid.len()), (0, 0));
    assert_eq!(sits_in(b.path()), sits_in(a.path()));
    for name in sits_in(a.path()) {
        assert_eq!(
            fs::read(b.path().join(&name)).unwrap(),
            fs::read(a.path().join(&name)).unwrap()
        );
    }
}

#[test]
fn importing_the_same_sits_again_adds_nothing() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let zip = put(
        out.path(),
        "sits.zip",
        &zip_of(&[
            (
                "sits/a.pulse.json",
                &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
            ),
            (
                "sits/b.pulse.json",
                &sit_bytes(2, "2026-12-15T07:30:00-08:00", "zazen"),
            ),
        ]),
    );
    import_files(sits.path(), &[&zip]).unwrap();
    let again = import_files(sits.path(), &[&zip]).unwrap();
    assert!(again.added.is_empty());
    assert_eq!(again.skipped, 2);
    assert_eq!(sits_in(sits.path()).len(), 2);
}

#[test]
fn a_session_file_imports_by_itself_under_its_own_name() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let file = put(
        out.path(),
        "whatever.pulse.json",
        &sit_bytes(1, "2026-12-14T07:30:00-08:00", "Body Scan"),
    );
    let report = import_files(sits.path(), &[&file]).unwrap();
    assert_eq!(report.added, ["2026-12-14_0730_body-scan.pulse.json"]);
}

#[test]
fn entry_names_never_choose_where_a_sit_is_written() {
    let parent = tempdir().unwrap();
    let sits = parent.path().join("sits");
    let zip = put(
        parent.path(),
        "hostile.zip",
        &zip_of(&[
            (
                "../../evil.pulse.json",
                &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
            ),
            (
                "/abs/x.pulse.json",
                &sit_bytes(2, "2026-12-15T07:30:00-08:00", "../../etc"),
            ),
            (
                "__MACOSX/sits/._a.pulse.json",
                b"\x00\x05\x16\x07 resource fork",
            ),
            ("sits/._b.pulse.json", b"\x00\x05\x16\x07 resource fork"),
            ("notes.txt", b"hello"),
            ("sits/", b""),
        ]),
    );
    let report = import_files(&sits, &[&zip]).unwrap();
    assert_eq!(
        report.added,
        [
            "2026-12-14_0730_zazen.pulse.json",
            "2026-12-15_0730_etc.pulse.json"
        ]
    );
    assert!(report.invalid.is_empty());
    assert_eq!(names_in(&sits), report.added);
    assert_eq!(names_in(parent.path()), ["hostile.zip", "sits"]);
}

#[test]
fn a_file_is_read_by_what_it_holds_not_what_it_is_called() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let zip_called_json = put(
        out.path(),
        "backup.json",
        &zip_of(&[(
            "sits/a.pulse.json",
            &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
        )]),
    );
    let session_called_zip = put(
        out.path(),
        "sit.zip",
        &sit_bytes(2, "2026-12-15T07:30:00-08:00", "zazen"),
    );
    let report = import_files(sits.path(), &[&zip_called_json, &session_called_zip]).unwrap();
    assert_eq!(report.added.len(), 2);
}

#[test]
fn an_entry_larger_than_a_sit_can_be_is_refused() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let zip = put(
        out.path(),
        "big.zip",
        &zip_of(&[("sits/big.pulse.json", &vec![b' '; 2000])]),
    );
    let sources = [Source {
        path: &zip,
        name: "big.zip",
    }];
    let report = import(sits.path(), &sources, 1000).unwrap();
    assert_eq!(
        report.invalid,
        [invalid("sits/big.pulse.json", "too large to be a sit")]
    );
}

#[test]
fn an_entry_holding_more_than_it_claims_is_refused() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let zip = put(
        out.path(),
        "liar.zip",
        &claiming(zip_of(&[("sits/liar.pulse.json", &vec![b' '; 2000])]), 10),
    );
    let sources = [Source {
        path: &zip,
        name: "liar.zip",
    }];
    let report = import(sits.path(), &sources, 1000).unwrap();
    assert!(report.added.is_empty());
    assert_eq!(report.invalid.len(), 1);
    assert_eq!(report.invalid[0].name, "sits/liar.pulse.json");
}

#[test]
fn a_session_file_larger_than_a_sit_can_be_is_refused() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let file = put(out.path(), "big.pulse.json", &vec![b' '; 2000]);
    let sources = [Source {
        path: &file,
        name: "big.pulse.json",
    }];
    let report = import(sits.path(), &sources, 1000).unwrap();
    assert_eq!(
        report.invalid,
        [invalid("big.pulse.json", "too large to be a sit")]
    );
}

#[test]
fn files_that_cannot_be_read_are_listed_and_the_rest_import() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let newer = String::from_utf8(sit_bytes(2, "2026-12-15T07:30:00-08:00", "zazen"))
        .unwrap()
        .replacen("\"version\":1", "\"version\":99", 1);
    let mut no_time: Session =
        simulated_session(3, 120.0, "2026-12-16T07:30:00-08:00", "", "zazen");
    no_time.started_at = "someday".into();
    let zip = put(
        out.path(),
        "mixed.zip",
        &zip_of(&[
            (
                "sits/good.pulse.json",
                &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
            ),
            ("sits/newer.pulse.json", newer.as_bytes()),
            ("sits/other.pulse.json", b"{\"hello\": 1}"),
            ("sits/no-time.pulse.json", &no_time.to_json().unwrap()),
        ]),
    );
    let report = import_files(sits.path(), &[&zip]).unwrap();
    assert_eq!(report.added, ["2026-12-14_0730_zazen.pulse.json"]);
    assert_eq!(
        report.invalid,
        [
            invalid(
                "sits/newer.pulse.json",
                "made by a newer pulse; update to open it"
            ),
            invalid("sits/other.pulse.json", "not a pulse session file"),
            invalid(
                "sits/no-time.pulse.json",
                &pulse_core::session::file_name("someday", "zazen")
                    .unwrap_err()
                    .to_string()
            ),
        ]
    );
}

#[test]
fn a_broken_zip_is_listed_and_adds_nothing() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let mut broken = zip_of(&[(
        "sits/a.pulse.json",
        &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
    )]);
    broken.truncate(broken.len() / 2);
    let zip = put(out.path(), "broken.zip", &broken);
    let report = import_files(sits.path(), &[&zip]).unwrap();
    assert!(report.added.is_empty());
    assert_eq!(report.invalid.len(), 1);
    assert_eq!(report.invalid[0].name, "broken.zip");
    assert!(
        report.invalid[0]
            .reason
            .starts_with("not a zip pulse can open ("),
        "{}",
        report.invalid[0].reason
    );
    assert!(sits_in(sits.path()).is_empty());
}

#[test]
fn a_sit_that_appears_twice_is_added_once() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let bytes = sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen");
    let zip = put(
        out.path(),
        "twice.zip",
        &zip_of(&[("sits/a.pulse.json", &bytes), ("copy/a.pulse.json", &bytes)]),
    );
    let report = import_files(sits.path(), &[&zip]).unwrap();
    assert_eq!(report.added.len(), 1);
    assert_eq!(report.skipped, 1);
}

#[test]
fn a_missing_path_stops_the_import_before_anything_is_written() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let good = put(
        out.path(),
        "good.pulse.json",
        &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
    );
    let missing = out.path().join("missing.zip");
    let err = import_files(sits.path(), &[&good, &missing]).unwrap_err();
    assert!(format!("{err:#}").contains("missing.zip"), "{err:#}");
    assert!(sits_in(sits.path()).is_empty());
}

#[cfg(unix)]
#[test]
fn a_failed_write_says_what_was_added_and_leaves_no_temporary_file() {
    use std::os::unix::fs::PermissionsExt;
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let good = put(
        out.path(),
        "good.pulse.json",
        &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
    );
    pulse::index::refresh(sits.path()).unwrap();
    fs::set_permissions(sits.path(), fs::Permissions::from_mode(0o555)).unwrap();
    let result = import_files(sits.path(), &[&good]);
    fs::set_permissions(sits.path(), fs::Permissions::from_mode(0o755)).unwrap();
    let err = result.unwrap_err();
    assert!(
        format!("{err:#}").contains("after adding 0 sits"),
        "{err:#}"
    );
    assert!(
        names_in(sits.path())
            .iter()
            .all(|name| !name.ends_with(".tmp"))
    );
}

#[test]
fn a_very_long_practice_imports_under_a_shortened_name() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let file = put(
        out.path(),
        "long.pulse.json",
        &sit_bytes(1, "2026-12-14T07:30:00-08:00", &"a".repeat(300)),
    );
    let report = import_files(sits.path(), &[&file]).unwrap();
    assert_eq!(
        report.added,
        [format!("2026-12-14_0730_{}.pulse.json", "a".repeat(48))]
    );
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test session`
Expected: FAIL: `a_long_practice_makes_a_slug_short_enough_for_any_file_system`, `left` 300 `a`s against `right` 48; `10 passed; 1 failed`.

Run: `cargo test --test import`
Expected: FAIL to compile: ``unresolved import `pulse::import` ``.

- [ ] **Step 3: Implement**

In `crates/pulse-core/src/session.rs`, give `practice_slug` its limit and a doc. Above it:

```rust
const MAX_SLUG: usize = 48;

/// The practice as it appears in file names: lowercase letters, digits and
/// dashes, at most 48 of them, so any file system takes the name.
```

and, in its body, before the loop that trims trailing dashes:

```rust
    slug.truncate(MAX_SLUG);
```

In `src/store.rs`, add after `save` (it uses the module's existing `unique_path`, `write_synced` and `sync_dir`):

```rust
/// Writes a session file's own bytes as `name` in the sits folder, or as
/// `name-2`… when that is taken, through a hidden temporary file, so the sit
/// appears whole or not at all; returns the name it was given.
pub fn save_raw(sits_dir: &Path, name: &str, bytes: &[u8]) -> Result<String> {
    fs::create_dir_all(sits_dir)
        .with_context(|| format!("couldn't create {}", sits_dir.display()))?;
    let target = unique_path(sits_dir, name);
    let temp = sits_dir.join(format!(".import-{}.tmp", uuid::Uuid::new_v4().simple()));
    if let Err(err) = write_synced(&temp, bytes).and_then(|()| fs::rename(&temp, &target)) {
        if temp.exists() {
            fs::remove_file(&temp)
                .with_context(|| format!("couldn't remove the unfinished {}", temp.display()))?;
        }
        return Err(err).with_context(|| format!("couldn't write {}", target.display()));
    }
    sync_dir(sits_dir).with_context(|| format!("couldn't save {}", sits_dir.display()))?;
    Ok(target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default())
}
```

In `src/lib.rs`, add `pub mod import;` in alphabetical order among the modules.

The import runs in two passes. The first opens every path (a missing one stops everything before anything is written), reads every candidate through the limit, checks it with `Session::from_json` and `file_name`, and plans the sits whose ids are new. The second reads each planned sit again and writes its bytes with `save_raw`; a failure there names what was already added.

**File:** `src/import.rs`
```rust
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
        Err(err) => Err(err.to_string()),
    };
    Some((name, checked))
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
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test -p pilgrim-pulse-core --test session && cargo test --test import`
Expected: `11 passed` for session, `14 passed` for import.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: 494 Rust tests pass; clippy exits 0; the core builds for wasm.

```bash
git add crates/pulse-core/src/session.rs crates/pulse-core/tests/session.rs src/store.rs src/import.rs src/lib.rs tests/import.rs
git commit -m "Import sits from zips and session files, trusting nothing inside them

A file is a zip by its first bytes, not its name. Only entries named
like sits are read, through a 512 MB limit, so a zip bomb is refused
unread; each sit is written under a name made from its own start and
practice, never the entry's path, and a sit already here by id is
skipped. Every file is checked before any is written, and a write that
fails partway says what was added and leaves no temporary file.

A practice slug now stops at 48 characters, so a long practice name
can't make a file name the file system refuses.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4: Add pulse export and pulse import

**Files:**
- Modify: `src/cli.rs` (`Command::Export(ExportArgs)`, `Command::Import(ImportArgs)`)
- Modify: `src/lib.rs` (dispatches both)
- Modify: `src/commands.rs` (`export`, `import`)
- Modify: `src/report.rs` (`exported_all_line`, `exported_one_line`, `size_text`, `import_lines`)
- Test: `tests/report.rs`, `tests/transfer_cli.rs`

**Interfaces:**
- Consumes: `export::{zip_name, destination, export_all, export_one, Exported}` (Task 2); `import::{import, Source, ImportReport, MAX_SIT_BYTES}` (Task 3); `index::{refresh, find_sit}`.
- Produces: `cli::ExportArgs { sit: Option<String>, to: Option<PathBuf>, simulated: bool }`; `cli::ImportArgs { files: Vec<PathBuf> (at least one), simulated: bool }`; `commands::export(ExportArgs) -> Result<()>`; `commands::import(ImportArgs) -> Result<()>`; `report::exported_all_line(&Exported, cwd: &Path) -> String`; `report::exported_one_line(sit: &str, &Exported, cwd: &Path) -> String`; `report::size_text(bytes: u64) -> String`; `report::import_lines(&ImportReport) -> Vec<String>`.

- [ ] **Step 1: Write the failing tests**

**File:** `tests/transfer_cli.rs`
```rust
use std::path::PathBuf;

use clap::Parser;
use pulse::cli::{Cli, Command};

#[test]
fn export_takes_an_optional_sit_and_destination() {
    let Command::Export(all) = Cli::try_parse_from(["pulse", "export"]).unwrap().command else {
        panic!("export");
    };
    assert_eq!((all.sit, all.to, all.simulated), (None, None, false));
    let Command::Export(one) =
        Cli::try_parse_from(["pulse", "export", "last", "--to", "/tmp/out", "--simulated"])
            .unwrap()
            .command
    else {
        panic!("export");
    };
    assert_eq!(one.sit.as_deref(), Some("last"));
    assert_eq!(one.to, Some(PathBuf::from("/tmp/out")));
    assert!(one.simulated);
}

#[test]
fn import_takes_one_or_more_files() {
    let Command::Import(args) =
        Cli::try_parse_from(["pulse", "import", "a.zip", "b.pulse.json", "--simulated"])
            .unwrap()
            .command
    else {
        panic!("import");
    };
    assert_eq!(
        args.files,
        [PathBuf::from("a.zip"), PathBuf::from("b.pulse.json")]
    );
    assert!(args.simulated);
    assert!(Cli::try_parse_from(["pulse", "import"]).is_err());
}
```

**File:** `tests/report.rs`
```rust
use std::path::{Path, PathBuf};

use pulse::export::Exported;
use pulse::import::{ImportReport, Invalid};
use pulse::report::{
    after_save, clock, details, exported_all_line, exported_one_line, import_lines, list_line,
    size_text,
};
use pulse_core::analysis::summary::{ANALYSIS_VERSION, Measure, Measures, Summary};
use pulse_core::sim::simulated_session;

fn measures() -> Measures {
    Measures {
        mean_heart_rate: Measure::Measured(64.2),
        plateau_heart_rate: Measure::Measured(60.4),
        rmssd_ms: Measure::Measured(48.3),
        sdnn_ms: Measure::Measured(61.7),
        breath_rate: Measure::Measured(6.84),
        swing_bpm: Measure::Measured(9.2),
        settling_secs: Measure::Measured(330.0),
        movement_count: 2,
        corrected_percent: 1.23,
        low_signal_secs: 0.0,
        in_step_count: 3,
        in_step_secs: 250.0,
    }
}

fn summary(measures: Measures) -> Summary {
    Summary {
        analysis_version: ANALYSIS_VERSION,
        started_at: "2026-12-16T07:30:00-08:00".into(),
        practice: "metta".into(),
        duration_secs: 1200.0,
        measures,
    }
}

#[test]
fn clocks_read_as_minutes_or_hours() {
    assert_eq!(clock(330.0), "5:30");
    assert_eq!(clock(59.6), "1:00");
    assert_eq!(clock(3725.0), "1:02:05");
}

#[test]
fn a_list_line_shows_when_what_and_the_key_measures() {
    assert_eq!(
        list_line(&summary(measures())),
        "2026-12-16 07:30  metta         20 min  settled 5:30  6.8 breaths/min  swing 9 bpm"
    );
}

#[test]
fn missing_measures_say_so_in_plain_words() {
    let mut m = measures();
    m.settling_secs = Measure::NoSettlingPoint;
    m.breath_rate = Measure::NoBreathData;
    m.swing_bpm = Measure::NoBreathData;
    assert_eq!(
        list_line(&summary(m)),
        "2026-12-16 07:30  metta         20 min  no settling point  no breath data"
    );
}

#[test]
fn details_explain_each_measure() {
    let mut session = simulated_session(1, 60.0, "2026-12-16T07:30:00-08:00", "x", "metta");
    session.note = Some("restless first ten minutes".into());
    let lines = details(&session, &summary(measures()));
    assert_eq!(
        lines[0],
        "metta · Wednesday 16 December 2026, 7:30 am · 20 min"
    );
    assert_eq!(lines[1], "\"restless first ten minutes\"");
    assert_eq!(lines[2], "");
    assert_eq!(
        lines[3],
        "heart rate        64 bpm on average, settling to 60"
    );
    assert_eq!(
        lines[4],
        "settling time     5:30   when your heart rate came within 3 bpm of where it settled"
    );
    assert_eq!(
        lines[7],
        "in step           3 stretches, 4:10 in total   breaths where heart and breath moved together"
    );
    assert_eq!(lines[10], "movement          2 moments");
    assert_eq!(
        lines[11],
        "signal            1.2% of beats corrected; no low-signal stretches"
    );
}

#[test]
fn details_never_print_a_missing_measure_as_a_number() {
    let session = simulated_session(1, 60.0, "2026-12-16T07:30:00-08:00", "x", "metta");
    let mut m = measures();
    m.breath_rate = Measure::NoBreathData;
    m.swing_bpm = Measure::NoBreathData;
    m.rmssd_ms = Measure::TooShort;
    m.settling_secs = Measure::TooShort;
    let lines = details(&session, &summary(m)).join("\n");
    assert!(
        lines.contains("settling time     too short to say   needs a sit of at least 5 minutes")
    );
    assert!(lines.contains("breathing         no breath data"));
    assert!(lines.contains("HRV (RMSSD)       too short to say"));
    assert!(lines.contains("movement          no movement data"));
}

#[test]
fn a_saved_sit_points_to_pulse_open() {
    assert_eq!(after_save(false), "look at it with `pulse open`");
    assert_eq!(after_save(true), "look at it with `pulse open --simulated`");
}

fn exported(path: &str, count: usize, bytes: u64) -> Exported {
    Exported {
        path: PathBuf::from(path),
        count,
        bytes,
    }
}

#[test]
fn an_export_of_every_sit_says_how_many_went_where() {
    let cwd = Path::new("/home/me");
    assert_eq!(
        exported_all_line(
            &exported("/home/me/pulse-sits-2026-12-17.zip", 214, 612_400_000),
            cwd
        ),
        "exported 214 sits to pulse-sits-2026-12-17.zip (612 MB)"
    );
    assert_eq!(
        exported_all_line(
            &exported("/backups/pulse-sits-2026-12-17.zip", 1, 900_000),
            cwd
        ),
        "exported 1 sit to /backups/pulse-sits-2026-12-17.zip (900 KB)"
    );
}

#[test]
fn an_export_of_one_sit_names_it() {
    let cwd = Path::new("/home/me");
    assert_eq!(
        exported_one_line(
            "2026-12-17_0640_zazen.pulse.json",
            &exported("/home/me/2026-12-17_0640_zazen-2.pulse.json", 1, 3_100_000),
            cwd
        ),
        "exported 2026-12-17_0640_zazen.pulse.json to 2026-12-17_0640_zazen-2.pulse.json (3 MB)"
    );
}

#[test]
fn sizes_read_in_kilobytes_megabytes_or_gigabytes() {
    assert_eq!(size_text(1_234), "2 KB");
    assert_eq!(size_text(999_999), "1000 KB");
    assert_eq!(size_text(3_100_000), "3 MB");
    assert_eq!(size_text(2_500_000_000), "2.5 GB");
}

fn report(added: usize, skipped: usize, invalid: &[(&str, &str)]) -> ImportReport {
    ImportReport {
        added: (0..added).map(|i| format!("{i}.pulse.json")).collect(),
        skipped,
        invalid: invalid
            .iter()
            .map(|&(name, reason)| Invalid {
                name: name.into(),
                reason: reason.into(),
            })
            .collect(),
    }
}

#[test]
fn an_import_says_what_was_added_skipped_and_unreadable() {
    assert_eq!(
        import_lines(&report(
            12,
            3,
            &[(
                "2026-11-03_0700_zazen.pulse.json",
                "made by a newer pulse; update to open it"
            )]
        )),
        [
            "added 12 sits · 3 were already here",
            "couldn't read 1:",
            "  2026-11-03_0700_zazen.pulse.json: made by a newer pulse; update to open it",
        ]
    );
}

#[test]
fn an_import_counts_in_plain_words() {
    assert_eq!(
        import_lines(&report(1, 1, &[])),
        ["added 1 sit · 1 was already here"]
    );
    assert_eq!(import_lines(&report(3, 0, &[])), ["added 3 sits"]);
    assert_eq!(
        import_lines(&report(0, 2, &[])),
        ["nothing new to add · 2 were already here"]
    );
    assert_eq!(import_lines(&report(0, 0, &[])), ["nothing new to add"]);
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test report --test transfer_cli`
Expected: FAIL to compile: ``unresolved imports `pulse::report::exported_all_line`, `pulse::report::exported_one_line`, `pulse::report::import_lines`, `pulse::report::size_text` ``, and ``no variant, associated function, or constant named `Export` found for enum `pulse::cli::Command` `` (and the same for `Import`).

- [ ] **Step 3: Implement**

**File:** `src/cli.rs`
```rust
use std::path::PathBuf;

use clap::{Args, Parser, Subcommand, ValueEnum};
use pulse_core::scene::SceneKind;
use serde::Deserialize;

#[derive(Debug, Parser)]
#[command(
    name = "pulse",
    version,
    about = "Record a Polar H10 while you meditate."
)]
pub struct Cli {
    #[command(subcommand)]
    pub command: Command,
}

#[derive(Debug, Subcommand)]
pub enum Command {
    /// Record a sit.
    Sit(SitArgs),
    /// Find your heart rate strap and remember it.
    Devices,
    /// Show what your sits found: a list, or one sit in detail.
    Summary(SummaryArgs),
    /// Show the seals of your recent sits.
    Wall(WallArgs),
    /// Look at your sits in the browser.
    Open(OpenArgs),
    /// Save every sit as a zip, or one sit as its session file.
    Export(ExportArgs),
    /// Add sits from zips and session files.
    Import(ImportArgs),
}

#[derive(Debug, Args)]
pub struct ExportArgs {
    /// `last`, a file name, or a path, to export one sit. Leave it out to export them all.
    pub sit: Option<String>,
    /// Where to save it: a folder, or a file name.
    #[arg(long)]
    pub to: Option<PathBuf>,
    /// Export simulated sits instead of real ones.
    #[arg(long)]
    pub simulated: bool,
}

#[derive(Debug, Args)]
pub struct ImportArgs {
    /// Zips and session files to add.
    #[arg(required = true)]
    pub files: Vec<PathBuf>,
    /// Import into the simulated sits instead of the real ones.
    #[arg(long)]
    pub simulated: bool,
}

#[derive(Debug, Args)]
pub struct OpenArgs {
    /// Read simulated sits instead of real ones.
    #[arg(long)]
    pub simulated: bool,
    /// Print the address without opening a browser.
    #[arg(long)]
    pub no_browser: bool,
}

#[derive(Debug, Args)]
pub struct WallArgs {
    /// How many recent sits to show.
    #[arg(long, default_value_t = 24)]
    pub count: usize,
    /// Read simulated sits instead of real ones.
    #[arg(long)]
    pub simulated: bool,
}

#[derive(Debug, Default, Args)]
pub struct SummaryArgs {
    /// `last`, a file name, or a path. Leave it out to list every sit.
    pub sit: Option<String>,
    /// Read simulated sits instead of real ones.
    #[arg(long)]
    pub simulated: bool,
}

#[derive(Debug, Default, Args)]
pub struct SitArgs {
    /// What you're practicing: breath, zazen, metta, body-scan, open-awareness, or your own word.
    #[arg(long)]
    pub practice: Option<String>,
    /// Ring the closing bell after this many minutes. Without it, the sit lasts until you press q.
    #[arg(long, value_parser = clap::value_parser!(u32).range(1..=600))]
    pub minutes: Option<u32>,
    /// What the screen shows while you sit.
    #[arg(long, value_enum)]
    pub scene: Option<Scene>,
    /// The opening and closing bell.
    #[arg(long, value_enum)]
    pub bell: Option<BellMode>,
    /// Write a log file for bug reports.
    #[arg(long)]
    pub verbose: bool,
    /// Save raw Bluetooth bytes for building test fixtures.
    #[arg(long, hide = true)]
    pub raw_log: bool,
    /// Sit with a simulated strap instead of Bluetooth. Simulated sits are saved apart from real ones.
    #[arg(long)]
    pub simulate: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Scene {
    Corona,
    Darkroom,
}

impl Scene {
    pub fn as_str(self) -> &'static str {
        match self {
            Scene::Corona => "corona",
            Scene::Darkroom => "darkroom",
        }
    }

    pub fn kind(self) -> SceneKind {
        match self {
            Scene::Corona => SceneKind::Corona,
            Scene::Darkroom => SceneKind::Darkroom,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BellMode {
    Plain,
    Off,
}
```

**File:** `src/lib.rs`
```rust
#[cfg(feature = "audio")]
pub mod audio;
pub mod beat;
pub mod bell;
pub mod ble;
pub mod canvas;
pub mod cli;
pub mod commands;
pub mod config;
pub mod corona;
pub mod darkroom;
pub mod device;
pub mod diagnostics;
pub mod export;
pub mod help;
pub mod import;
pub mod index;
pub mod journal;
pub mod keys;
pub mod note;
pub mod open;
pub mod painter;
pub mod paths;
pub mod report;
pub mod simulated;
pub mod sit;
pub mod store;
pub mod term;
pub mod wall;

pub async fn run(cli: cli::Cli) -> anyhow::Result<()> {
    match cli.command {
        cli::Command::Sit(args) => commands::sit(args).await,
        cli::Command::Devices => commands::devices().await,
        cli::Command::Summary(args) => commands::summary(args),
        cli::Command::Wall(args) => commands::wall(args),
        cli::Command::Open(args) => commands::open(args).await,
        cli::Command::Export(args) => commands::export(args),
        cli::Command::Import(args) => commands::import(args),
    }
}
```

Sizes read like a person would say them: kilobytes rounded up (a tiny file is never "0 KB"), megabytes rounded, gigabytes to one decimal. Paths in the report are shown relative to the current folder when they are inside it.

**File:** `src/report.rs`
```rust
//! Plain-text views for the terminal: a sit's summary for `pulse summary`,
//! with each number explained and never judged, and what `pulse export` and
//! `pulse import` did.

use std::path::Path;

use chrono::DateTime;
pub use pulse_core::analysis::summary::clock;
use pulse_core::analysis::summary::{Measure, Summary, rows};
use pulse_core::seal::Caption;
use pulse_core::session::Session;

use crate::export::Exported;
use crate::import::ImportReport;

const LABEL_WIDTH: usize = 18;
const PRACTICE_WIDTH: usize = 12;

pub fn list_line(summary: &Summary) -> String {
    let m = &summary.measures;
    let when = summary
        .started_at
        .get(..16)
        .map_or_else(|| summary.started_at.clone(), |s| s.replacen('T', " ", 1));
    let mut parts = vec![format!(
        "{when}  {:<PRACTICE_WIDTH$}  {}",
        summary.practice,
        minutes(summary.duration_secs)
    )];
    parts.push(match m.settling_secs {
        Measure::Measured(t) => format!("settled {}", clock(t)),
        Measure::NoSettlingPoint => "no settling point".to_string(),
        _ => "settling too short to say".to_string(),
    });
    parts.push(match m.breath_rate {
        Measure::Measured(rate) => format!("{rate:.1} breaths/min"),
        Measure::NoBreathData => "no breath data".to_string(),
        _ => "breathing too short to say".to_string(),
    });
    match m.swing_bpm {
        Measure::Measured(swing) => parts.push(format!("swing {swing:.0} bpm")),
        Measure::NoBreathData => {}
        _ => parts.push("swing too short to say".to_string()),
    }
    parts.join("  ")
}

pub fn details(session: &Session, summary: &Summary) -> Vec<String> {
    let mut lines = vec![format!(
        "{} · {} · {}",
        summary.practice,
        long_date(&summary.started_at),
        minutes(summary.duration_secs)
    )];
    if let Some(note) = &session.note {
        lines.push(format!("\"{note}\""));
    }
    lines.push(String::new());
    for row in rows(summary) {
        let text = if row.explanation.is_empty() {
            row.value
        } else {
            format!("{}   {}", row.value, row.explanation)
        };
        lines.push(format!("{:<LABEL_WIDTH$}{text}", row.label));
    }
    lines
}

pub fn after_save(simulated: bool) -> String {
    let flag = if simulated { " --simulated" } else { "" };
    format!("look at it with `pulse open{flag}`")
}

pub fn seal_caption(caption: &Caption) -> String {
    format!(
        "{} · {} · {}",
        caption.practice,
        long_date(&caption.started_at),
        sit_length(caption.minutes)
    )
}

pub fn sit_length(minutes: u32) -> String {
    if minutes == 0 {
        "<1 min".to_string()
    } else {
        format!("{minutes} min")
    }
}

fn minutes(secs: f64) -> String {
    if secs < 60.0 {
        "<1 min".to_string()
    } else {
        format!("{} min", (secs / 60.0).round())
    }
}

fn long_date(started_at: &str) -> String {
    DateTime::parse_from_rfc3339(started_at).map_or_else(
        |_| started_at.to_string(),
        |t| t.format("%A %-d %B %Y, %-I:%M %P").to_string(),
    )
}

/// "exported 214 sits to pulse-sits-2026-12-17.zip (612 MB)".
pub fn exported_all_line(exported: &Exported, cwd: &Path) -> String {
    format!(
        "exported {} {} to {} ({})",
        exported.count,
        if exported.count == 1 { "sit" } else { "sits" },
        shown(&exported.path, cwd),
        size_text(exported.bytes)
    )
}

/// "exported 2026-12-17_0640_zazen.pulse.json to … (3 MB)".
pub fn exported_one_line(sit: &str, exported: &Exported, cwd: &Path) -> String {
    format!(
        "exported {sit} to {} ({})",
        shown(&exported.path, cwd),
        size_text(exported.bytes)
    )
}

/// A file size in decimal kilobytes, megabytes or gigabytes.
pub fn size_text(bytes: u64) -> String {
    let bytes = bytes as f64;
    if bytes < 1e6 {
        format!("{} KB", (bytes / 1e3).ceil().max(1.0))
    } else if bytes < 1e9 {
        format!("{} MB", (bytes / 1e6).round())
    } else {
        format!("{:.1} GB", bytes / 1e9)
    }
}

/// "added 12 sits · 3 were already here", then each file that couldn't be read.
pub fn import_lines(report: &ImportReport) -> Vec<String> {
    let mut first = match report.added.len() {
        0 => "nothing new to add".to_string(),
        1 => "added 1 sit".to_string(),
        n => format!("added {n} sits"),
    };
    match report.skipped {
        0 => {}
        1 => first.push_str(" · 1 was already here"),
        n => first.push_str(&format!(" · {n} were already here")),
    }
    let mut lines = vec![first];
    if !report.invalid.is_empty() {
        lines.push(format!("couldn't read {}:", report.invalid.len()));
        lines.extend(
            report
                .invalid
                .iter()
                .map(|invalid| format!("  {}: {}", invalid.name, invalid.reason)),
        );
    }
    lines
}

/// A path as typed: relative to `cwd` when it lies inside it.
fn shown(path: &Path, cwd: &Path) -> String {
    path.strip_prefix(cwd).map_or_else(
        |_| path.display().to_string(),
        |inside| inside.display().to_string(),
    )
}
```

`export` names the zip for today's local date; `import` labels each file in its report by the file's own name.

**File:** `src/commands.rs`
```rust
use std::fs;
use std::io::{self, IsTerminal, Write};
use std::time::{SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, bail};
use chrono::SecondsFormat;
use pulse_core::analysis::summary::Summary;
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::scene::Motion;
use pulse_core::session::Session;
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::bell::{Bell, SilentBell};
use crate::ble;
use crate::cli::{
    BellMode, ExportArgs, ImportArgs, OpenArgs, Scene, SitArgs, SummaryArgs, WallArgs,
};
use crate::config::{load_config, load_state, resolve_sit, save_state};
use crate::corona::CoronaView;
use crate::darkroom::{DarkroomView, TerminalGuard};
use crate::diagnostics::Diagnostics;
use crate::export;
use crate::help;
use crate::import::{self, MAX_SIT_BYTES, Source};
use crate::index;
use crate::journal;
use crate::keys;
use crate::open::{self as dashboard, Built};
use crate::paths::Layout;
use crate::report;
use crate::simulated;
use crate::sit::{SitOutcome, SitSetup, SitView, run_sit};
use crate::store;
use crate::term::caps::{Caps, SystemEnv};
use crate::wall;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Recovery {
    Recover,
    Discard,
    Later,
}

pub fn parse_recovery(answer: &str) -> Recovery {
    match answer.trim().to_lowercase().as_str() {
        "" | "y" | "yes" => Recovery::Recover,
        "d" | "discard" => Recovery::Discard,
        _ => Recovery::Later,
    }
}

pub fn parse_choice(answer: &str, count: usize) -> Option<usize> {
    let n: usize = answer.trim().parse().ok()?;
    if (1..=count).contains(&n) {
        Some(n - 1)
    } else {
        None
    }
}

pub fn parse_yes(answer: &str) -> bool {
    matches!(answer.trim().to_lowercase().as_str(), "" | "y" | "yes")
}

pub async fn sit(args: SitArgs) -> Result<()> {
    let layout = if args.simulate {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let config = load_config(&layout.config_file)?;
    let mut state = load_state(&layout.state_file)?;
    let settings = resolve_sit(&args, &config, &state)?;
    recover_unfinished(&layout)?;

    let id = Uuid::new_v4().to_string();
    let mut diag = Diagnostics::open(&layout, &id, args.verbose, args.raw_log)?;
    let link = if args.simulate {
        println!("starting a simulated strap…");
        simulated::connect(seed())
    } else {
        println!(
            "looking for {}…",
            state.device.as_deref().unwrap_or("your heart rate strap")
        );
        let link = ble::connect(state.device.as_deref()).await?;
        if state.device.as_deref() != Some(link.info.name.as_str()) {
            state.device = Some(link.info.name.clone());
            save_state(&layout.state_file, &state)?;
        }
        link
    };
    let bell = make_bell(settings.bell);
    let caps = Caps::detect(&SystemEnv);
    let setup = SitSetup {
        id,
        settings,
        journal_dir: layout.journal.clone(),
        clock: now_rfc3339,
        motion: if caps.reduce_motion {
            Motion::Reduced
        } else {
            Motion::Full
        },
    };

    let (outcome, key_task) = {
        let _terminal = TerminalGuard::enter().context("couldn't take over the terminal")?;
        let (keys, key_task) = keys::spawn();
        let mut view: Box<dyn SitView> = match setup.settings.scene {
            Scene::Corona => Box::new(CoronaView::new(caps)),
            Scene::Darkroom => Box::new(DarkroomView::new(caps)),
        };
        let outcome = run_sit(&setup, link, keys, view.as_mut(), bell.as_ref(), &mut diag).await;
        (outcome, key_task)
    };
    report_key_task(key_task).await;
    report_problems(&mut diag);

    match outcome? {
        SitOutcome::Quit => println!("no sit recorded."),
        SitOutcome::Saved {
            journal,
            ended_at,
            note,
        } => {
            let saved = store::finalize(&journal, &layout.sits, Some(ended_at), note)?;
            if !args.simulate {
                state.last_practice = Some(setup.settings.practice.clone());
                save_state(&layout.state_file, &state)?;
            }
            println!("saved {}", saved.display());
            println!("{}", report::after_save(args.simulate));
            if let Err(err) = index::refresh(&layout.sits) {
                eprintln!("pulse: saved the sit but couldn't update the summary index: {err:#}");
            }
        }
    }
    Ok(())
}

pub fn summary(args: SummaryArgs) -> Result<()> {
    let layout = if args.simulated {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let listing = index::refresh(&layout.sits)?;
    for problem in &listing.problems {
        eprintln!("pulse: couldn't read {problem}");
    }
    let Some(which) = args.sit.as_deref() else {
        if listing.entries.is_empty() {
            println!("no sits yet. record one with `pulse sit`.");
        }
        for entry in &listing.entries {
            println!("{}", report::list_line(&entry.summary));
        }
        return Ok(());
    };
    let path = index::find_sit(which, &layout.sits, &listing)?;
    let bytes = fs::read(&path).with_context(|| format!("couldn't read {}", path.display()))?;
    let session =
        Session::from_json(&bytes).with_context(|| format!("couldn't read {}", path.display()))?;
    let analysis = analyze(&session);
    if io::stdout().is_terminal() {
        let tile = wall::tile(&session);
        let width = crossterm::terminal::size().map_or(80, |(width, _)| width);
        print!(
            "{}",
            wall::still(
                &Caps::detect(&SystemEnv),
                &tile.seal,
                wall::summary_cols(width)
            )
        );
        println!();
    }
    let summary = Summary::new(&session, analysis.measures, session_duration(&session));
    for line in report::details(&session, &summary) {
        println!("{line}");
    }
    if analysis.skipped > 0 {
        println!("{} malformed records were skipped.", analysis.skipped);
    }
    Ok(())
}

pub async fn open(args: OpenArgs) -> Result<()> {
    let layout = if args.simulated {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let browser = |url: &str| webbrowser::open(url);
    let started = dashboard::start(
        &layout.sits,
        &layout.trash,
        Box::new(Built),
        &mut io::stdout(),
        (!args.no_browser).then_some(&browser as dashboard::Browser),
    )
    .await?;
    dashboard::serve(started, async {
        let _ = tokio::signal::ctrl_c().await;
    })
    .await
}

pub fn export(args: ExportArgs) -> Result<()> {
    let layout = if args.simulated {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let cwd = std::env::current_dir().context("couldn't find the current folder")?;
    let Some(which) = args.sit.as_deref() else {
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        let dest = export::destination(args.to.as_deref(), &cwd, &export::zip_name(&today));
        match export::export_all(&layout.sits, &dest)? {
            Some(exported) => println!("{}", report::exported_all_line(&exported, &cwd)),
            None => println!("no sits to export"),
        }
        return Ok(());
    };
    let listing = index::refresh(&layout.sits)?;
    let path = index::find_sit(which, &layout.sits, &listing)?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let dest = export::destination(args.to.as_deref(), &cwd, &name);
    let exported = export::export_one(&path, &dest)?;
    println!("{}", report::exported_one_line(&name, &exported, &cwd));
    Ok(())
}

pub fn import(args: ImportArgs) -> Result<()> {
    let layout = if args.simulated {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let names: Vec<String> = args
        .files
        .iter()
        .map(|path| {
            path.file_name().map_or_else(
                || path.display().to_string(),
                |n| n.to_string_lossy().into_owned(),
            )
        })
        .collect();
    let sources: Vec<Source> = args
        .files
        .iter()
        .zip(&names)
        .map(|(path, name)| Source { path, name })
        .collect();
    let report = import::import(&layout.sits, &sources, MAX_SIT_BYTES)?;
    for line in report::import_lines(&report) {
        println!("{line}");
    }
    Ok(())
}

pub fn wall(args: WallArgs) -> Result<()> {
    let layout = if args.simulated {
        Layout::system()?.simulated()
    } else {
        Layout::system()?
    };
    let listing = index::refresh(&layout.sits)?;
    for problem in &listing.problems {
        eprintln!("pulse: couldn't read {problem}");
    }
    if listing.entries.is_empty() {
        println!("no sits yet. record one with `pulse sit`.");
        return Ok(());
    }
    let (tiles, problems) = wall::load(&layout.sits, &listing, args.count);
    for problem in &problems {
        eprintln!("pulse: couldn't read {problem}");
    }
    if io::stdout().is_terminal() {
        let width = crossterm::terminal::size().map_or(80, |(width, _)| width);
        print!("{}", wall::render(&Caps::detect(&SystemEnv), &tiles, width));
    } else {
        for tile in &tiles {
            println!("{}", tile.line);
        }
    }
    Ok(())
}

pub async fn devices() -> Result<()> {
    let layout = Layout::system()?;
    let mut state = load_state(&layout.state_file)?;
    println!(
        "scanning for heart rate straps for {} seconds. make sure yours is on and damp…",
        ble::SCAN_TIMEOUT.as_secs()
    );
    let names = ble::scan(ble::SCAN_TIMEOUT).await?;
    if names.is_empty() {
        bail!("{}", help::not_found(None));
    }
    let chosen = if names.len() == 1 {
        if !parse_yes(&ask(&format!("found {}. remember it? [Y/n]: ", names[0]))?) {
            println!("nothing changed.");
            return Ok(());
        }
        0
    } else {
        for (i, name) in names.iter().enumerate() {
            println!("  {}. {name}", i + 1);
        }
        let answer = ask(&format!("which one? [1-{}]: ", names.len()))?;
        parse_choice(&answer, names.len())
            .with_context(|| format!("{:?} isn't one of the listed straps", answer.trim()))?
    };
    state.device = Some(names[chosen].clone());
    save_state(&layout.state_file, &state)?;
    println!("pulse will use {} from now on.", names[chosen]);
    Ok(())
}

fn recover_unfinished(layout: &Layout) -> Result<()> {
    for path in journal::unfinished(&layout.journal)? {
        let header = match journal::read(&path) {
            Ok((header, _)) => header,
            Err(err) => {
                eprintln!("pulse: skipping an unreadable unfinished sit: {err:#}");
                continue;
            }
        };
        let prompt = format!(
            "found an unfinished {} sit from {}. recover it? [Y]es / [d]iscard / [l]ater: ",
            header.practice, header.started_at
        );
        match parse_recovery(&ask(&prompt)?) {
            Recovery::Recover => {
                let saved = store::finalize(&path, &layout.sits, None, None)?;
                println!("recovered {}", saved.display());
            }
            Recovery::Discard => fs::remove_file(&path)
                .with_context(|| format!("couldn't remove {}", path.display()))?,
            Recovery::Later => {}
        }
    }
    Ok(())
}

fn ask(prompt: &str) -> io::Result<String> {
    print!("{prompt}");
    io::stdout().flush()?;
    let mut answer = String::new();
    io::stdin().read_line(&mut answer)?;
    Ok(answer)
}

fn make_bell(mode: BellMode) -> Box<dyn Bell> {
    match mode {
        BellMode::Off => Box::new(SilentBell),
        BellMode::Plain => open_audio_bell().unwrap_or_else(|| {
            eprintln!("pulse: no audio output found, so the bells will be silent.");
            Box::new(SilentBell)
        }),
    }
}

#[cfg(feature = "audio")]
fn open_audio_bell() -> Option<Box<dyn Bell>> {
    crate::audio::CpalBell::try_open().map(|bell| Box::new(bell) as Box<dyn Bell>)
}

#[cfg(not(feature = "audio"))]
fn open_audio_bell() -> Option<Box<dyn Bell>> {
    None
}

async fn report_key_task(task: JoinHandle<io::Result<()>>) {
    if !task.is_finished() {
        task.abort();
        return;
    }
    match task.await {
        Ok(Ok(())) => {}
        Ok(Err(err)) => eprintln!("pulse: keyboard input failed: {err}"),
        Err(err) => eprintln!("pulse: the keyboard reader stopped: {err}"),
    }
}

fn report_problems(diag: &mut Diagnostics) {
    let summary = diag.summary();
    for line in &summary {
        eprintln!("pulse: during the sit: {line}");
    }
    if !summary.is_empty() && !diag.is_logging() {
        eprintln!("pulse: run with --verbose to log every occurrence.");
    }
    for failure in diag.finish() {
        eprintln!("pulse: {failure}");
    }
}

fn seed() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_nanos() as u64)
}

fn now_rfc3339() -> String {
    chrono::Local::now().to_rfc3339_opts(SecondsFormat::Secs, false)
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test --test report --test transfer_cli`
Expected: `11 passed` for report, `2 passed` for transfer_cli.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: 501 Rust tests pass; clippy exits 0.

Then try the two ends that need no sits, on an empty scratch folder (`$SCRATCH` is any folder outside the repository; Task 8 moves real sits):

```bash
export XDG_DATA_HOME=$SCRATCH/xdg/data XDG_CONFIG_HOME=$SCRATCH/xdg/config HOME=$SCRATCH/xdg/home
cargo run -q -- export --simulated; echo "exit $?"
cargo run -q -- import --simulated $SCRATCH/missing.zip; echo "exit $?"
```

Expected: `no sits to export` and `exit 0`, with no file written; then `pulse: couldn't read <SCRATCH>/missing.zip: No such file or directory (os error 2)` and `exit 1`.

```bash
git add src/cli.rs src/lib.rs src/commands.rs src/report.rs tests/report.rs tests/transfer_cli.rs
git commit -m "Add pulse export and pulse import

pulse export writes every sit to pulse-sits-<date>.zip in the current
folder, or copies one sit's file; --to names a folder or a file, and an
existing file is never overwritten. pulse import takes any mix of zips
and session files and says what was added, what was already here, and
what couldn't be read and why.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5: Export and import through pulse open

**Files:**
- Modify: `Cargo.toml` (tokio `fs` and `io-util`; `tokio-util`)
- Modify: `src/open.rs` (`/api/export`, `/api/import`, `UPLOAD_LIMIT`, `FILE_NAME_HEADER`, `Dashboard.upload_limit`, which `start` sets to `UPLOAD_LIMIT`)
- Modify: `tests/open.rs` (its dashboard sets `upload_limit`)
- Test: `tests/open_transfer.rs`

**Interfaces:**
- Consumes: `export::{export_all, zip_name}` (Task 2); `import::{import, Source, MAX_SIT_BYTES}` (Task 3).
- Produces: `GET /api/export` → 200 `application/zip`, `Content-Disposition: attachment; filename="pulse-sits-YYYY-MM-DD.zip"`; 409 `{ "error": "no sits to export" }` with no sits. `POST /api/import` (raw body, `X-Pulse-File-Name` percent-encoded) → 200 with `ImportReport` as JSON; 413 `{ "error": "too large to import" }` over the limit; 500 `{ "error": … }` when the import stops. `open::UPLOAD_LIMIT: u64 = 4 GiB`; `open::FILE_NAME_HEADER = "x-pulse-file-name"`; `Dashboard { …, upload_limit: u64 }`.

- [ ] **Step 1: Write the failing tests**

In `tests/open.rs`, the `dashboard` helper's `Dashboard { … }` gains the new field after `assets`:

```rust
        upload_limit: pulse::open::UPLOAD_LIMIT,
```

The round trip at the end is the stage's success criterion: CLI export from A, upload into B, download from B, CLI import into C, and all three hold the same files. The abandoned export is polled once, so it is surely mid-gather, then dropped; shutting the runtime down waits for the gathering to finish.

**File:** `tests/open_transfer.rs`
```rust
use std::borrow::Cow;
use std::fs;
use std::io::Read;
use std::path::Path;
use std::sync::Arc;
use std::task::Poll;
use std::time::Duration;

use axum::body::Body;
use axum::http::{Request, Response, StatusCode, header};
use http_body_util::BodyExt;
use pulse::export::export_all;
use pulse::import::{MAX_SIT_BYTES, Source, import};
use pulse::open::{Asset, Assets, Dashboard, UPLOAD_LIMIT, router};
use pulse::store::save;
use pulse_core::sim::simulated_session;
use serde_json::{Value, json};
use tempfile::tempdir;
use tower::ServiceExt;

const TOKEN: &str = "launch-token";
const HOST: &str = "127.0.0.1:4321";

struct NoFiles;

impl Assets for NoFiles {
    fn get(&self, _path: &str) -> Option<Asset> {
        Some(Asset {
            bytes: Cow::Borrowed(b""),
            mime: "text/html".to_string(),
        })
    }

    fn is_empty(&self) -> bool {
        false
    }
}

fn dashboard(dir: &Path, upload_limit: u64) -> Arc<Dashboard> {
    Arc::new(Dashboard {
        sits: dir.join("sits"),
        trash: dir.join("trash"),
        token: TOKEN.to_string(),
        port: 4321,
        assets: Box::new(NoFiles),
        upload_limit,
    })
}

fn save_sits(sits: &Path, days: &[u32]) {
    for (seed, day) in days.iter().enumerate() {
        let start = format!("2026-12-{day:02}T07:30:00-08:00");
        save(
            sits,
            &simulated_session(seed as u64, 120.0, &start, &start, "breath"),
        )
        .unwrap();
    }
}

fn sits_in(dir: &Path) -> Vec<(String, Vec<u8>)> {
    let mut sits: Vec<(String, Vec<u8>)> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.to_string_lossy().ends_with(".pulse.json"))
        .map(|p| {
            (
                p.file_name().unwrap().to_string_lossy().into_owned(),
                fs::read(&p).unwrap(),
            )
        })
        .collect();
    sits.sort();
    sits
}

fn hidden_in(dir: &Path) -> Vec<String> {
    fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.starts_with('.'))
        .collect()
}

async fn send(served: &Arc<Dashboard>, request: Request<Body>) -> Response<Body> {
    router(served.clone()).oneshot(request).await.unwrap()
}

fn export_request() -> Request<Body> {
    Request::get("/api/export")
        .header("host", HOST)
        .header("x-pulse-token", TOKEN)
        .body(Body::empty())
        .unwrap()
}

fn import_request(name: &str, bytes: Vec<u8>) -> Request<Body> {
    Request::post("/api/import")
        .header("host", HOST)
        .header("x-pulse-token", TOKEN)
        .header("x-pulse-file-name", name)
        .body(Body::from(bytes))
        .unwrap()
}

async fn body(response: Response<Body>) -> Vec<u8> {
    response
        .into_body()
        .collect()
        .await
        .unwrap()
        .to_bytes()
        .to_vec()
}

async fn json(response: Response<Body>) -> Value {
    serde_json::from_slice(&body(response).await).unwrap()
}

fn zip_entries(bytes: &[u8]) -> Vec<String> {
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    let mut names: Vec<String> = (0..archive.len())
        .map(|i| {
            let mut entry = archive.by_index(i).unwrap();
            let mut sink = Vec::new();
            entry.read_to_end(&mut sink).unwrap();
            entry.name().unwrap().to_string()
        })
        .collect();
    names.sort();
    names
}

#[tokio::test]
async fn export_downloads_every_sit_as_a_zip_and_leaves_no_temporary_file() {
    let dir = tempdir().unwrap();
    save_sits(&dir.path().join("sits"), &[14, 15]);
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let response = send(&served, export_request()).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()[header::CONTENT_TYPE], "application/zip");
    let disposition = response.headers()[header::CONTENT_DISPOSITION]
        .to_str()
        .unwrap()
        .to_string();
    assert!(
        disposition.starts_with("attachment; filename=\"pulse-sits-"),
        "{disposition}"
    );
    assert!(disposition.ends_with(".zip\""), "{disposition}");
    let zip = body(response).await;
    assert_eq!(
        zip_entries(&zip),
        [
            "sits/2026-12-14_0730_breath.pulse.json",
            "sits/2026-12-15_0730_breath.pulse.json"
        ]
    );
    assert!(
        hidden_in(dir.path()).is_empty(),
        "{:?}",
        hidden_in(dir.path())
    );
}

#[tokio::test]
async fn export_without_sits_says_so() {
    let dir = tempdir().unwrap();
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let response = send(&served, export_request()).await;
    assert_eq!(response.status(), StatusCode::CONFLICT);
    assert_eq!(
        json(response).await,
        json!({ "error": "no sits to export" })
    );
}

#[tokio::test]
async fn import_adds_an_uploaded_zips_sits_and_answers_the_report() {
    let from = tempdir().unwrap();
    save_sits(from.path(), &[14, 15]);
    let zip = from.path().join("upload.zip");
    export_all(from.path(), &zip).unwrap();
    let dir = tempdir().unwrap();
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let response = send(
        &served,
        import_request("my%20sits.zip", fs::read(&zip).unwrap()),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        json(response).await,
        json!({
            "added": ["2026-12-14_0730_breath.pulse.json", "2026-12-15_0730_breath.pulse.json"],
            "skipped": 0,
            "invalid": []
        })
    );
    assert_eq!(sits_in(&dir.path().join("sits")).len(), 2);
    assert!(
        hidden_in(dir.path()).is_empty(),
        "{:?}",
        hidden_in(dir.path())
    );
}

#[tokio::test]
async fn an_unreadable_upload_is_named_as_it_was_called() {
    let dir = tempdir().unwrap();
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let response = send(
        &served,
        import_request("%E7%9E%91%E6%83%B3.pulse.json", b"{\"hello\": 1}".to_vec()),
    )
    .await;
    assert_eq!(
        json(response).await["invalid"],
        json!([{ "name": "瞑想.pulse.json", "reason": "not a pulse session file" }])
    );
}

#[tokio::test]
async fn import_takes_a_body_well_over_two_megabytes() {
    let dir = tempdir().unwrap();
    let start = "2026-12-14T07:30:00-08:00";
    let big = simulated_session(1, 2400.0, start, start, "zazen")
        .to_json()
        .unwrap();
    assert!(big.len() > 2 * 1024 * 1024, "{}", big.len());
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let response = send(&served, import_request("big.pulse.json", big)).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        json(response).await["added"],
        json!(["2026-12-14_0730_zazen.pulse.json"])
    );
}

#[tokio::test]
async fn an_upload_over_the_limit_is_refused_and_leaves_nothing() {
    let dir = tempdir().unwrap();
    let served = dashboard(dir.path(), 1000);
    let response = send(&served, import_request("big.zip", vec![b' '; 2000])).await;
    assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(
        json(response).await,
        json!({ "error": "too large to import" })
    );
    assert!(
        hidden_in(dir.path()).is_empty(),
        "{:?}",
        hidden_in(dir.path())
    );
}

#[cfg(unix)]
#[tokio::test]
async fn an_import_that_cannot_write_says_what_it_added_and_leaves_nothing() {
    use std::os::unix::fs::PermissionsExt;
    let from = tempdir().unwrap();
    save_sits(from.path(), &[14]);
    let zip = from.path().join("upload.zip");
    export_all(from.path(), &zip).unwrap();
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    fs::create_dir(&sits).unwrap();
    pulse::index::refresh(&sits).unwrap();
    fs::set_permissions(&sits, fs::Permissions::from_mode(0o555)).unwrap();
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let response = send(
        &served,
        import_request("upload.zip", fs::read(&zip).unwrap()),
    )
    .await;
    fs::set_permissions(&sits, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let error = json(response).await["error"].as_str().unwrap().to_string();
    assert!(error.contains("after adding 0 sits"), "{error}");
    assert!(
        hidden_in(dir.path()).is_empty(),
        "{:?}",
        hidden_in(dir.path())
    );
}

#[tokio::test]
async fn export_and_import_need_the_token_and_this_host() {
    let dir = tempdir().unwrap();
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let no_token = Request::get("/api/export")
        .header("host", HOST)
        .body(Body::empty())
        .unwrap();
    assert_eq!(
        send(&served, no_token).await.status(),
        StatusCode::UNAUTHORIZED
    );
    let foreign = Request::post("/api/import")
        .header("host", "evil.example:4321")
        .header("x-pulse-token", TOKEN)
        .body(Body::from("{}"))
        .unwrap();
    assert_eq!(send(&served, foreign).await.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn sits_go_from_the_cli_through_the_dashboard_and_back_unchanged() {
    let a = tempdir().unwrap();
    save_sits(a.path(), &[14, 15, 16]);
    let first = a.path().join("from-cli.zip");
    export_all(a.path(), &first).unwrap();

    let b = tempdir().unwrap();
    let served = dashboard(b.path(), UPLOAD_LIMIT);
    let uploaded = send(
        &served,
        import_request("from-cli.zip", fs::read(&first).unwrap()),
    )
    .await;
    assert_eq!(uploaded.status(), StatusCode::OK);
    let second = body(send(&served, export_request()).await).await;
    let downloaded = a.path().join("from-dashboard.zip");
    fs::write(&downloaded, second).unwrap();

    let c = tempdir().unwrap();
    let sources = [Source {
        path: &downloaded,
        name: "from-dashboard.zip",
    }];
    import(c.path(), &sources, MAX_SIT_BYTES).unwrap();

    let original = sits_in(a.path());
    assert_eq!(original.len(), 3);
    assert_eq!(sits_in(&b.path().join("sits")), original);
    assert_eq!(sits_in(c.path()), original);
}

#[test]
fn an_export_abandoned_while_it_is_gathered_leaves_no_file_behind() {
    let dir = tempdir().unwrap();
    save_sits(&dir.path().join("sits"), &[14, 15]);
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let runtime = tokio::runtime::Runtime::new().unwrap();
    runtime.block_on(async {
        let mut export = Box::pin(send(&served, export_request()));
        let first = std::future::poll_fn(|cx| Poll::Ready(export.as_mut().poll(cx))).await;
        assert!(first.is_pending(), "the export was ready at once");
    });
    runtime.shutdown_timeout(Duration::from_secs(30));
    assert!(
        hidden_in(dir.path()).is_empty(),
        "{:?}",
        hidden_in(dir.path())
    );
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test --test open_transfer --test open`
Expected: FAIL to compile: ``unresolved import `pulse::open::UPLOAD_LIMIT` ``, ``cannot find value `UPLOAD_LIMIT` in module `pulse::open` ``, and ``struct `Dashboard` has no field named `upload_limit` `` (in both files).

- [ ] **Step 3: Implement**

In `Cargo.toml`, tokio gains `fs` and `io-util`, and `tokio-util` streams the zip from disk:

```toml
tokio = { version = "1", features = ["fs", "io-util", "macros", "net", "rt-multi-thread", "signal", "sync", "time"] }
tokio-util = { version = "0.7", features = ["io"] }
```

The temporary files live in the data folder (the sits folder's parent), never in the sits folder, so a listing never sees them. A `Removing` guard deletes each one when dropped. The export's guard is made inside the blocking task that writes the zip and handed back with it: if the browser gives up before the zip is ready, the runtime drops the task's result, and the guard with it, so the file still goes. The upload is streamed to its file and stops reading past the limit.

**File:** `src/open.rs`
```rust
//! The dashboard behind `pulse open`: the web app built into the binary and a
//! small API over the sits folder, for 127.0.0.1 only. Every request must name
//! this server's own host and port, and every API call must carry the token
//! printed at launch. Exports and imports run through the same code as
//! `pulse export` and `pulse import`.

use std::borrow::Cow;
use std::fs;
use std::future::Future;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::{Context, Result, bail};
use axum::Router;
use axum::body::Body;
use axum::extract::{Path as UrlPath, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use futures::StreamExt;
use pulse_core::analysis::summary::Summary;
use pulse_core::seal::Seal;
use serde::Serialize;
use serde_json::json;
use tokio::io::AsyncWriteExt;
use tokio::net::TcpListener;
use tokio_util::io::ReaderStream;
use uuid::Uuid;

use crate::export;
use crate::import::{self, MAX_SIT_BYTES, Source};
use crate::index;
use crate::store;

pub const CSP: &str = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; \
style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; \
connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
pub const TOKEN_HEADER: &str = "x-pulse-token";
/// The uploaded file's own name, percent-encoded; it only labels the report.
pub const FILE_NAME_HEADER: &str = "x-pulse-file-name";
/// The largest upload `POST /api/import` takes.
pub const UPLOAD_LIMIT: u64 = 4 * 1024 * 1024 * 1024;
const ANNOUNCE_OVER: usize = 5;
const NO_DASHBOARD: &str = "this pulse was built without its dashboard. \
Build it with `npm run build` in web/, then rebuild pulse.";

pub struct Asset {
    pub bytes: Cow<'static, [u8]>,
    pub mime: String,
}

pub trait Assets: Send + Sync {
    fn get(&self, path: &str) -> Option<Asset>;
    fn is_empty(&self) -> bool;
}

#[derive(rust_embed::Embed)]
#[folder = "web/dist/"]
#[allow_missing = true]
struct Dist;

/// The web app as built into this binary from `web/dist`.
pub struct Built;

impl Assets for Built {
    fn get(&self, path: &str) -> Option<Asset> {
        Dist::get(path).map(|file| Asset {
            mime: file.metadata.mimetype().to_string(),
            bytes: file.data,
        })
    }

    fn is_empty(&self) -> bool {
        Dist::iter().next().is_none()
    }
}

pub struct Dashboard {
    pub sits: PathBuf,
    pub trash: PathBuf,
    pub token: String,
    pub port: u16,
    pub assets: Box<dyn Assets>,
    pub upload_limit: u64,
}

impl Dashboard {
    /// Where exports and uploads are kept while they are worked on: beside the
    /// sits folder, never inside it.
    fn work_dir(&self) -> PathBuf {
        self.sits
            .parent()
            .map_or_else(|| self.sits.clone(), Path::to_path_buf)
    }

    fn serves(&self, host: &str) -> bool {
        host == format!("127.0.0.1:{}", self.port) || host == format!("localhost:{}", self.port)
    }

    fn admits(&self, headers: &HeaderMap) -> bool {
        headers
            .get(TOKEN_HEADER)
            .is_some_and(|token| same(token.as_bytes(), self.token.as_bytes()))
    }
}

/// Opens an address in a browser; `pulse open` uses the system's default.
pub type Browser<'a> = &'a dyn Fn(&str) -> io::Result<()>;

pub struct Started {
    pub url: String,
    pub port: u16,
    listener: TcpListener,
    dashboard: Arc<Dashboard>,
}

/// Brings the index up to date, binds a free port on 127.0.0.1, prints the
/// address with its token, and opens the browser there when asked.
pub async fn start(
    sits: &Path,
    trash: &Path,
    assets: Box<dyn Assets>,
    out: &mut dyn Write,
    browser: Option<Browser<'_>>,
) -> Result<Started> {
    if assets.is_empty() {
        bail!(NO_DASHBOARD);
    }
    let waiting = index::pending(sits)?;
    if waiting > ANNOUNCE_OVER {
        writeln!(out, "reading {waiting} sits…")?;
    }
    index::refresh(sits)?;
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .context("couldn't start the dashboard")?;
    let port = listener.local_addr()?.port();
    let token = new_token()?;
    let url = format!("http://127.0.0.1:{port}/#token={token}");
    writeln!(out, "pulse is open at {url} · ctrl-c to close")?;
    if let Some(open) = browser
        && open(&url).is_err()
    {
        writeln!(out, "couldn't open a browser; open the address above")?;
    }
    Ok(Started {
        url,
        port,
        listener,
        dashboard: Arc::new(Dashboard {
            sits: sits.to_path_buf(),
            trash: trash.to_path_buf(),
            token,
            port,
            assets,
            upload_limit: UPLOAD_LIMIT,
        }),
    })
}

pub async fn serve(
    started: Started,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> Result<()> {
    axum::serve(started.listener, router(started.dashboard))
        .with_graceful_shutdown(shutdown)
        .await
        .context("the dashboard stopped")
}

pub fn new_token() -> Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|err| anyhow::anyhow!("couldn't make a token: {err}"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn router(dashboard: Arc<Dashboard>) -> Router {
    Router::new()
        .route("/api/sits", get(list))
        .route("/api/sits/{file}", get(sit))
        .route("/api/sits/{file}/trash", post(trash))
        .route("/api/trash/{name}/restore", post(restore))
        .route("/api/export", get(export_sits))
        .route("/api/import", post(import_sits))
        .fallback(asset)
        .layer(middleware::from_fn_with_state(dashboard.clone(), guard))
        .with_state(dashboard)
}

async fn guard(State(dashboard): State<Arc<Dashboard>>, request: Request, next: Next) -> Response {
    let api = request.uri().path().starts_with("/api/");
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|host| host.to_str().ok());
    let response = if !host.is_some_and(|host| dashboard.serves(host)) {
        problem(StatusCode::FORBIDDEN, "this address isn't served here")
    } else if api && !dashboard.admits(request.headers()) {
        problem(
            StatusCode::UNAUTHORIZED,
            "this page's key no longer works. Run `pulse open` again.",
        )
    } else {
        next.run(request).await
    };
    locked_down(response, api)
}

fn locked_down(mut response: Response, api: bool) -> Response {
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(CSP),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    if api {
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    response
}

#[derive(Serialize)]
struct Listed<'a> {
    sits: Vec<ListedSit<'a>>,
    problems: &'a [String],
}

#[derive(Serialize)]
struct ListedSit<'a> {
    file: &'a str,
    summary: &'a Summary,
    seal: &'a Seal,
    curve: &'a [Option<f64>],
}

async fn list(State(dashboard): State<Arc<Dashboard>>) -> Response {
    match index::refresh(&dashboard.sits) {
        Ok(listing) => axum::Json(Listed {
            sits: listing
                .entries
                .iter()
                .map(|entry| ListedSit {
                    file: &entry.file,
                    summary: &entry.summary,
                    seal: &entry.seal,
                    curve: &entry.curve,
                })
                .collect(),
            problems: &listing.problems,
        })
        .into_response(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn sit(State(dashboard): State<Arc<Dashboard>>, UrlPath(file): UrlPath<String>) -> Response {
    match listed(&dashboard, &file) {
        Ok(true) => match std::fs::read(dashboard.sits.join(&file))
            .with_context(|| format!("couldn't read {file}"))
        {
            Ok(bytes) => ([(header::CONTENT_TYPE, "application/json")], bytes).into_response(),
            Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        },
        Ok(false) => not_found(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn trash(
    State(dashboard): State<Arc<Dashboard>>,
    UrlPath(file): UrlPath<String>,
) -> Response {
    match listed(&dashboard, &file) {
        Ok(true) => match store::trash(&dashboard.sits, &dashboard.trash, &file) {
            Ok(name) => axum::Json(json!({ "trashed": name })).into_response(),
            Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        },
        Ok(false) => not_found(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn restore(
    State(dashboard): State<Arc<Dashboard>>,
    UrlPath(name): UrlPath<String>,
) -> Response {
    let in_trash = match store::trashed(&dashboard.trash) {
        Ok(names) => names.contains(&name),
        Err(err) => return problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    };
    if !in_trash {
        return not_found();
    }
    match store::restore(&dashboard.trash, &dashboard.sits, &name) {
        Ok(file) => axum::Json(json!({ "restored": file })).into_response(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn export_sits(State(dashboard): State<Arc<Dashboard>>) -> Response {
    let work = dashboard.work_dir();
    let sits = dashboard.sits.clone();
    let built = tokio::task::spawn_blocking(move || {
        fs::create_dir_all(&work).with_context(|| format!("couldn't create {}", work.display()))?;
        let zip = Removing(work.join(format!(".export-{}.zip", Uuid::new_v4().simple())));
        Ok::<_, anyhow::Error>(export::export_all(&sits, &zip.0)?.map(|_| zip))
    })
    .await;
    match built {
        Ok(Ok(Some(zip))) => match download(zip).await {
            Ok(response) => response,
            Err(err) => problem(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("couldn't send the export: {err}"),
            ),
        },
        Ok(Ok(None)) => problem(StatusCode::CONFLICT, "no sits to export"),
        Ok(Err(err)) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &err.to_string()),
    }
}

/// Streams the zip from disk; it is removed once the download ends or is dropped.
async fn download(zip: Removing) -> io::Result<Response> {
    let file = tokio::fs::File::open(&zip.0).await?;
    let stream = ReaderStream::new(file).map(move |chunk| {
        let _streaming = &zip;
        chunk
    });
    let name = export::zip_name(&chrono::Local::now().format("%Y-%m-%d").to_string());
    Ok((
        [
            (header::CONTENT_TYPE, "application/zip".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{name}\""),
            ),
        ],
        Body::from_stream(stream),
    )
        .into_response())
}

async fn import_sits(
    State(dashboard): State<Arc<Dashboard>>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let name = headers
        .get(FILE_NAME_HEADER)
        .and_then(|value| value.to_str().ok())
        .map(percent_decoded)
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "upload".to_string());
    let work = dashboard.work_dir();
    if let Err(err) = tokio::fs::create_dir_all(&work).await {
        return problem(
            StatusCode::INTERNAL_SERVER_ERROR,
            &format!("couldn't create {}: {err}", work.display()),
        );
    }
    let upload = Removing(work.join(format!(".import-{}.upload", Uuid::new_v4().simple())));
    match receive(&upload.0, body, dashboard.upload_limit).await {
        Ok(true) => {}
        Ok(false) => return problem(StatusCode::PAYLOAD_TOO_LARGE, "too large to import"),
        Err(err) => {
            return problem(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("couldn't receive {name}: {err}"),
            );
        }
    }
    let sits = dashboard.sits.clone();
    let imported = tokio::task::spawn_blocking(move || {
        let sources = [Source {
            path: &upload.0,
            name: &name,
        }];
        import::import(&sits, &sources, MAX_SIT_BYTES)
    })
    .await;
    match imported {
        Ok(Ok(report)) => axum::Json(report).into_response(),
        Ok(Err(err)) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &err.to_string()),
    }
}

/// Writes the request body to `path`; false, and nothing kept, once it passes `limit` bytes.
async fn receive(path: &Path, body: Body, limit: u64) -> io::Result<bool> {
    let mut file = tokio::fs::File::create(path).await?;
    let mut chunks = body.into_data_stream();
    let mut total = 0u64;
    while let Some(chunk) = chunks.next().await {
        let chunk = chunk.map_err(io::Error::other)?;
        total += chunk.len() as u64;
        if total > limit {
            return Ok(false);
        }
        file.write_all(&chunk).await?;
    }
    file.flush().await?;
    Ok(true)
}

/// A temporary file, removed when this is dropped, even by a task whose caller
/// has gone. Nothing is left to report a failed removal to by then; the file
/// sits hidden beside the sits folder.
struct Removing(PathBuf);

impl Drop for Removing {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

/// `value` with each `%XX` turned back into its byte, read as UTF-8.
fn percent_decoded(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = bytes
            .get(i + 1..i + 3)
            .and_then(|pair| std::str::from_utf8(pair).ok())
            .and_then(|pair| u8::from_str_radix(pair, 16).ok());
        match (bytes[i], hex) {
            (b'%', Some(byte)) => {
                out.push(byte);
                i += 3;
            }
            (byte, _) => {
                out.push(byte);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

async fn asset(State(dashboard): State<Arc<Dashboard>>, method: Method, uri: Uri) -> Response {
    if method != Method::GET {
        return not_found();
    }
    let path = match uri.path().trim_start_matches('/') {
        "" => "index.html",
        path => path,
    };
    match dashboard.assets.get(path) {
        Some(asset) => (
            [(header::CONTENT_TYPE, asset.mime)],
            Body::from(asset.bytes.into_owned()),
        )
            .into_response(),
        None => not_found(),
    }
}

fn listed(dashboard: &Dashboard, file: &str) -> Result<bool> {
    let listing = index::refresh(&dashboard.sits)?;
    Ok(listing.entries.iter().any(|entry| entry.file == file))
}

fn not_found() -> Response {
    problem(StatusCode::NOT_FOUND, "not here")
}

fn problem(status: StatusCode, message: &str) -> Response {
    (status, axum::Json(json!({ "error": message }))).into_response()
}

fn same(given: &[u8], expected: &[u8]) -> bool {
    given.len() == expected.len()
        && given
            .iter()
            .zip(expected)
            .fold(0u8, |differs, (a, b)| differs | (a ^ b))
            == 0
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cargo test --test open_transfer --test open`
Expected: `13 passed` for open, `10 passed` for open_transfer.

- [ ] **Step 5: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: 511 Rust tests pass; clippy exits 0.

```bash
git add Cargo.toml Cargo.lock src/open.rs tests/open.rs tests/open_transfer.rs
git commit -m "Export and import through pulse open

GET /api/export builds the zip with the CLI's own code into a hidden
file beside the sits folder and streams it as a download; POST
/api/import takes one file as the raw body, up to 4 GB, and answers
the report. Both sit behind the token and the Host check, and neither
leaves a temporary file, even when the browser gives up midway.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 6: Let the page's store export every sit and import a file

**Files:**
- Modify: `web/src/types.ts` (`ImportReport`)
- Modify: `web/src/store.ts` (`SessionStore.exportAll`, `SessionStore.importFile`)
- Test: `web/src/store.test.ts`

**Interfaces:**
- Consumes: `GET /api/export` and `POST /api/import` (Task 5).
- Produces: `ImportReport { added: string[]; skipped: number; invalid: { name: string; reason: string }[] }`; `SessionStore.exportAll(): Promise<{ blob: Blob; name: string }>` (the name from `Content-Disposition`, or `pulse-sits.zip`); `SessionStore.importFile(file: File): Promise<ImportReport>` (sends `X-Pulse-File-Name: encodeURIComponent(file.name)`). Errors are `StoreError`s with the server's own reason, as for every other call.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/store.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import { FolderStore, StoreError } from './store';

interface Call {
  url: string;
  method: string;
  token: string | null;
}

function fake(status: number, body: unknown, calls: Call[] = []) {
  const fetcher = async (url: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(url), method: init?.method ?? 'GET', token: headers.get('X-Pulse-Token') });
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(text, { status });
  };
  return fetcher as typeof fetch;
}

async function failure(promise: Promise<unknown>): Promise<StoreError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof StoreError) return err;
    throw err;
  }
  throw new Error('expected a StoreError');
}

describe('FolderStore', () => {
  it('sends the token with every call', async () => {
    const calls: Call[] = [];
    const store = new FolderStore('secret', fake(200, { sits: [], problems: [] }, calls));
    await store.list();
    expect(calls).toEqual([{ url: '/api/sits', method: 'GET', token: 'secret' }]);
  });

  it('asks for sits, trash, and restore by escaped file name', async () => {
    const calls: Call[] = [];
    const file = 'a b#c.pulse.json';
    await new FolderStore('t', fake(200, '{"version":1}', calls)).get(file);
    expect(await new FolderStore('t', fake(200, { trashed: 'x.pulse.json' }, calls)).trash(file)).toBe(
      'x.pulse.json',
    );
    expect(await new FolderStore('t', fake(200, { restored: 'y.pulse.json' }, calls)).restore(file)).toBe(
      'y.pulse.json',
    );
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET /api/sits/a%20b%23c.pulse.json',
      'POST /api/sits/a%20b%23c.pulse.json/trash',
      'POST /api/trash/a%20b%23c.pulse.json/restore',
    ]);
  });

  it('says plainly when the key no longer works', async () => {
    const err = await failure(new FolderStore('old', fake(401, { error: 'nope' })).list());
    expect(err.kind).toBe('key');
    expect(err.message).toBe("This page's key no longer works. Run `pulse open` again.");
  });

  it('says plainly when pulse open has closed', async () => {
    const closed = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const err = await failure(new FolderStore('t', closed).list());
    expect(err.kind).toBe('closed');
    expect(err.message).toBe('pulse open has closed. Run it again to keep looking.');
  });

  it('passes on what the server said went wrong', async () => {
    const err = await failure(new FolderStore('t', fake(500, { error: "couldn't move it" })).trash('a.pulse.json'));
    expect(err.kind).toBe('failed');
    expect(err.message).toBe("couldn't move it");
    const gone = await failure(new FolderStore('t', fake(404, { error: 'not here' })).get('a'));
    expect(gone.kind).toBe('missing');
    expect(gone.message).toBe('That sit isn’t here anymore.');
  });
});

describe('moving sits in and out', () => {
  it('downloads the export under the name pulse open gives it', async () => {
    // #given
    const fetcher = (async () =>
      new Response(new Blob(['PK zip']), {
        status: 200,
        headers: { 'content-disposition': 'attachment; filename="pulse-sits-2026-12-17.zip"' },
      })) as typeof fetch;
    // #when
    const exported = await new FolderStore('t', fetcher).exportAll();
    // #then
    expect(exported.name).toBe('pulse-sits-2026-12-17.zip');
    expect(await exported.blob.text()).toBe('PK zip');
  });

  it('says what pulse open said when there is nothing to export', async () => {
    // #given
    const store = new FolderStore('t', fake(409, { error: 'no sits to export' }));
    // #when
    const err = await failure(store.exportAll());
    // #then
    expect(err.message).toBe('no sits to export');
  });

  it('sends one file to import with its name, and reads back the report', async () => {
    // #given
    const sent: { url: string; method: string; token: string | null; name: string | null; body: unknown }[] = [];
    const report = { added: ['2026-12-14_0730_zazen.pulse.json'], skipped: 1, invalid: [] };
    const fetcher = (async (url: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      sent.push({
        url: String(url),
        method: init?.method ?? 'GET',
        token: headers.get('X-Pulse-Token'),
        name: headers.get('X-Pulse-File-Name'),
        body: init?.body,
      });
      return new Response(JSON.stringify(report), { status: 200 });
    }) as typeof fetch;
    const file = new File(['{}'], '瞑想 sits.zip');
    // #when
    const answer = await new FolderStore('t', fetcher).importFile(file);
    // #then
    expect(answer).toEqual(report);
    expect(sent).toEqual([
      { url: '/api/import', method: 'POST', token: 't', name: '%E7%9E%91%E6%83%B3%20sits.zip', body: file },
    ]);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/store.test.ts`
Expected: FAIL: 3 failed, 5 passed (8): `TypeError: … exportAll is not a function` (twice) and `TypeError: … importFile is not a function`.

- [ ] **Step 3: Implement**

**File:** `web/src/types.ts`
```typescript
// The shapes pulse's core sends as JSON: index entries from `pulse open`, and
// what pulse-wasm returns when a sit is opened or drawn.

export type Measure = { measured: number } | 'tooShort' | 'noBreathData' | 'noSettlingPoint';

export interface Summary {
  analysisVersion: number;
  startedAt: string;
  practice: string;
  durationSecs: number;
  meanHeartRate: Measure;
  settlingSecs: Measure;
  breathRate: Measure;
  rmssdMs: Measure;
}

export interface Caption {
  minutes: number;
  practice: string;
  startedAt: string;
  note: string | null;
}

export interface Seal {
  practice: string;
  caption: Caption;
  startAngle: number;
}

export interface Row {
  label: string;
  value: string;
  explanation: string;
}

export interface Legend {
  radius: number;
  start: number;
  sweep: number;
}

export interface Listed {
  file: string;
  summary: Summary;
  seal: Seal;
  /** Heart rate in each 30 s of the first 20 minutes; null where there is none. */
  curve: (number | null)[];
}

/** What an import added, skipped as already there, and couldn't read. */
export interface ImportReport {
  added: string[];
  skipped: number;
  invalid: { name: string; reason: string }[];
}

export interface Listing {
  sits: Listed[];
  problems: string[];
}

export interface Opened {
  summary: Summary;
  rows: Row[];
  seal: Seal;
  legend: Legend;
  rings: RingSpan[];
  reading: Reading;
}

/** Where a ring lies on the seal (unit square) and which seconds it holds. */
export interface RingSpan {
  radius: number;
  reach: number;
  from: number;
  to: number;
}

export interface Breath {
  start: number;
  inhale: number;
  exhale: number | null;
  inStep: boolean;
}

export interface Beat {
  at: number;
  rrMs: number;
  corrected: boolean;
}

export type Span = [number, number];

export interface Reading {
  duration: number;
  ringSecs: number;
  heart: Span[];
  breath: Span[];
  beats: Beat[];
  breaths: Breath[];
  movements: Span[];
  lowSignal: Span[];
  heartGaps: Span[];
  motionGaps: Span[];
  inStep: Span[];
  settling: number | null;
  wobble: unknown;
}

/** Seconds `from`..`to` of the sit run from `left` to `right` in the picture's viewBox. */
export interface Scale {
  from: number;
  to: number;
  left: number;
  right: number;
}

export interface Picture {
  svg: string;
  scale: Scale;
}

export interface Cloud {
  svg: string;
  range: [number, number] | null;
}

export type MissingKind = 'tooShort' | 'noBreathData' | 'noSettlingPoint';

export interface Weeks {
  dots: { startedAt: string; value: number }[];
  line: { week: string; median: number; count: number }[][];
  missing: { startedAt: string; kind: MissingKind }[];
}

export interface Band {
  median: number;
  low: number;
  high: number;
}
```

**File:** `web/src/store.ts`
```typescript
import type { ImportReport, Listing } from './types';

const EXPORT_NAME = 'pulse-sits.zip';

export interface SessionStore {
  list(): Promise<Listing>;
  get(file: string): Promise<string>;
  trash(file: string): Promise<string>;
  restore(name: string): Promise<string>;
  /** Every sit as a zip, and the name to save it under. */
  exportAll(): Promise<{ blob: Blob; name: string }>;
  /** Adds the sits in one zip or session file. */
  importFile(file: File): Promise<ImportReport>;
}

export type StoreErrorKind = 'key' | 'closed' | 'missing' | 'failed';

export class StoreError extends Error {
  constructor(
    readonly kind: StoreErrorKind,
    message: string,
  ) {
    super(message);
  }
}

/** Sits in the folder that `pulse open` serves on 127.0.0.1. */
export class FolderStore implements SessionStore {
  private readonly fetcher: typeof fetch;

  constructor(
    private readonly token: string | null,
    fetcher?: typeof fetch,
  ) {
    this.fetcher = fetcher ?? fetch.bind(globalThis);
  }

  async list(): Promise<Listing> {
    return (await this.call('GET', '/api/sits')).json();
  }

  async get(file: string): Promise<string> {
    return (await this.call('GET', `/api/sits/${encodeURIComponent(file)}`)).text();
  }

  async trash(file: string): Promise<string> {
    const answer = await (await this.call('POST', `/api/sits/${encodeURIComponent(file)}/trash`)).json();
    return answer.trashed;
  }

  async restore(name: string): Promise<string> {
    const answer = await (await this.call('POST', `/api/trash/${encodeURIComponent(name)}/restore`)).json();
    return answer.restored;
  }

  async exportAll(): Promise<{ blob: Blob; name: string }> {
    const response = await this.call('GET', '/api/export');
    const named = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '');
    return { blob: await response.blob(), name: named?.[1] ?? EXPORT_NAME };
  }

  async importFile(file: File): Promise<ImportReport> {
    const named = { 'X-Pulse-File-Name': encodeURIComponent(file.name) };
    return (await this.call('POST', '/api/import', file, named)).json();
  }

  private async call(method: string, path: string, body?: Blob, extra: Record<string, string> = {}): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(path, {
        method,
        headers: { ...(this.token ? { 'X-Pulse-Token': this.token } : {}), ...extra },
        body,
      });
    } catch {
      throw new StoreError('closed', 'pulse open has closed. Run it again to keep looking.');
    }
    if (response.status === 401) {
      throw new StoreError('key', "This page's key no longer works. Run `pulse open` again.");
    }
    if (response.status === 404) {
      throw new StoreError('missing', 'That sit isn’t here anymore.');
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new StoreError('failed', body.error ?? `pulse open answered ${response.status}`);
    }
    return response;
  }
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/store.test.ts`
Expected: `8 passed`.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run && npx tsc --noEmit`
Expected: 126 web tests pass; tsc exits 0.

```bash
git add web/src/types.ts web/src/store.ts web/src/store.test.ts
git commit -m "Let the page's store export every sit and import a file

The page asks pulse open for the zip and saves it under the name the
server gives, and sends one file at a time to import with its name in a
header. Stage 4's browser store will answer the same two calls.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 7: Export and import from the dashboard

**Files:**
- Create: `web/src/transfer.ts`
- Modify: `web/src/main.ts` (the controls at the foot of the home page; drops; the "Couldn’t import" list; waiting toasts)
- Modify: `web/src/style.css` (`.transfer`, `.import-problems`)
- Test: `web/src/transfer.test.ts`

**Interfaces:**
- Consumes: `SessionStore.exportAll`, `SessionStore.importFile`, `ImportReport` (Task 6); `saveFile(blob, name)` from `downloads.ts`; `el` from `dom.ts`; `StoreError` from `store.ts` (in the tests).
- Produces: `type Show = (message: string, waiting?: boolean) => void` (a waiting message stays until the next replaces it); `ImportTotals { added: number; skipped: number; invalid: ImportReport['invalid'] }`; `importSummary(totals) -> string`; `importFiles(store, files, show) -> Promise<ImportTotals>`; `exportAll(store, save, show) -> Promise<void>`; `couldntImport(invalid) -> HTMLElement | null`; `acceptDrops(target: EventTarget, onFiles: (files: File[]) => void)`; `transferControls(onExport, onImport) -> HTMLElement`.

- [ ] **Step 1: Write the failing tests**

jsdom has no `DataTransfer`, so `dragEvent` gives a plain event the one property the page reads.

**File:** `web/src/transfer.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { StoreError } from './store';
import { acceptDrops, couldntImport, exportAll, importFiles, importSummary, transferControls } from './transfer';
import type { ImportReport } from './types';

type Shown = [message: string, waiting: boolean];

function recorder(): { shown: Shown[]; show: (message: string, waiting?: boolean) => void } {
  const shown: Shown[] = [];
  return { shown, show: (message, waiting = false) => void shown.push([message, waiting]) };
}

function dragEvent(type: string, files: File[]): Event {
  return Object.assign(new Event(type, { cancelable: true }), {
    dataTransfer: { files, types: files.length > 0 ? ['Files'] : ['text/plain'] },
  });
}

function report(added: number, skipped: number, invalid: [string, string][] = []): ImportReport {
  return {
    added: Array.from({ length: added }, (_, i) => `${i}.pulse.json`),
    skipped,
    invalid: invalid.map(([name, reason]) => ({ name, reason })),
  };
}

describe('the import summary', () => {
  it('says what was added and what was already here, in plain counts', () => {
    // #given
    const cases = [
      { added: 12, skipped: 3, invalid: [] },
      { added: 1, skipped: 1, invalid: [] },
      { added: 0, skipped: 2, invalid: [] },
      { added: 0, skipped: 0, invalid: [] },
    ];
    // #when
    const lines = cases.map(importSummary);
    // #then
    expect(lines).toEqual([
      'Added 12 sits · 3 were already here',
      'Added 1 sit · 1 was already here',
      'Nothing new to add · 2 were already here',
      'Nothing new to add',
    ]);
  });
});

describe('importing files', () => {
  it('sends them one at a time, in order, and adds up what each did', async () => {
    // #given
    const order: string[] = [];
    let busy = false;
    const store = {
      importFile: async (file: File) => {
        expect(busy).toBe(false);
        busy = true;
        order.push(file.name);
        await new Promise((resolve) => setTimeout(resolve, 1));
        busy = false;
        return file.name === 'a.zip' ? report(2, 1, [['x.pulse.json', 'not a pulse session file']]) : report(1, 2);
      },
    };
    const { shown, show } = recorder();
    // #when
    const totals = await importFiles(store, [new File([''], 'a.zip'), new File([''], 'b.pulse.json')], show);
    // #then
    expect(order).toEqual(['a.zip', 'b.pulse.json']);
    expect(totals).toEqual({
      added: 3,
      skipped: 3,
      invalid: [{ name: 'x.pulse.json', reason: 'not a pulse session file' }],
    });
    expect(shown).toEqual([
      ['Importing 2 files…', true],
      ['Added 3 sits · 3 were already here', false],
    ]);
  });

  it('stops at a failure, says why, and keeps what was done before it', async () => {
    // #given
    const store = {
      importFile: async (file: File) => {
        if (file.name === 'b.zip') throw new StoreError('closed', 'pulse open has closed. Run it again to keep looking.');
        return report(1, 0);
      },
    };
    const { shown, show } = recorder();
    // #when
    const totals = await importFiles(store, [new File([''], 'a.zip'), new File([''], 'b.zip'), new File([''], 'c.zip')], show);
    // #then
    expect(totals.added).toBe(1);
    expect(shown.at(-1)).toEqual(['pulse open has closed. Run it again to keep looking.', false]);
  });
});

describe('exporting every sit', () => {
  it('says it is gathering them until the zip is saved under the name it was given', async () => {
    // #given
    const blob = new Blob(['PK']);
    const saved: [Blob, string][] = [];
    const { shown, show } = recorder();
    // #when
    await exportAll(
      { exportAll: async () => ({ blob, name: 'pulse-sits-2026-12-17.zip' }) },
      (b, name) => void saved.push([b, name]),
      show,
    );
    // #then
    expect(shown).toEqual([
      ['Gathering your sits…', true],
      ['Downloaded pulse-sits-2026-12-17.zip', false],
    ]);
    expect(saved).toEqual([[blob, 'pulse-sits-2026-12-17.zip']]);
  });

  it('says why when there is nothing to export', async () => {
    // #given
    const { shown, show } = recorder();
    // #when
    await exportAll(
      {
        exportAll: async () => {
          throw new StoreError('failed', 'no sits to export');
        },
      },
      () => {},
      show,
    );
    // #then
    expect(shown.at(-1)).toEqual(['no sits to export', false]);
  });
});

describe('files that could not be imported', () => {
  it('are listed with their reasons, as text', () => {
    // #given
    const invalid = [{ name: '<b>odd</b>.pulse.json', reason: 'not a pulse session file' }];
    // #when
    const list = couldntImport(invalid)!;
    // #then
    expect(list.querySelector('b')).toBeNull();
    expect(list.textContent).toBe('Couldn’t import:<b>odd</b>.pulse.json: not a pulse session file');
  });

  it('show nothing when every file could be read', () => {
    // #given
    const invalid: ImportReport['invalid'] = [];
    // #when
    const list = couldntImport(invalid);
    // #then
    expect(list).toBeNull();
  });
});

describe('the export and import controls', () => {
  it('export everything, or hand over the files picked', () => {
    // #given
    let exported = 0;
    const picked: string[][] = [];
    const controls = transferControls(
      () => void exported++,
      (files) => void picked.push(files.map((f) => f.name)),
    );
    const input = controls.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File([''], 'a.zip'), new File([''], 'b.pulse.json')] });
    // #when
    [...controls.querySelectorAll('button')].find((b) => b.textContent === 'export all sits')!.click();
    input.dispatchEvent(new Event('change'));
    // #then
    expect(exported).toBe(1);
    expect(picked).toEqual([['a.zip', 'b.pulse.json']]);
    expect(input.getAttribute('accept')).toBe('.zip,.json,application/zip,application/json');
    expect(input.multiple).toBe(true);
  });
});

describe('files dropped on the page', () => {
  it('are handed over, and the browser does not open them itself', () => {
    // #given
    const target = new EventTarget();
    const received: string[][] = [];
    acceptDrops(target, (files) => void received.push(files.map((file) => file.name)));
    const file = new File(['{}'], 'a.pulse.json');
    const dragged = dragEvent('dragover', [file]);
    const dropped = dragEvent('drop', [file]);
    // #when
    target.dispatchEvent(dragged);
    target.dispatchEvent(dropped);
    // #then
    expect(dragged.defaultPrevented).toBe(true);
    expect(dropped.defaultPrevented).toBe(true);
    expect(received).toEqual([['a.pulse.json']]);
  });

  it('leave a drag of anything but files to the browser', () => {
    // #given
    const target = new EventTarget();
    const received: File[][] = [];
    acceptDrops(target, (files) => void received.push(files));
    const dragged = dragEvent('dragover', []);
    const dropped = dragEvent('drop', []);
    // #when
    target.dispatchEvent(dragged);
    target.dispatchEvent(dropped);
    // #then
    expect(dragged.defaultPrevented).toBe(false);
    expect(dropped.defaultPrevented).toBe(false);
    expect(received).toEqual([]);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/transfer.test.ts`
Expected: FAIL: `Failed to resolve import "./transfer" from "src/transfer.test.ts". Does the file exist?`; no tests run.

- [ ] **Step 3: Implement**

Files go one at a time, so a sit in two of them is skipped the second time. "Gathering your sits…" and "Importing 2 files…" wait for their result to replace them: a large export takes longer than a toast lasts.

**File:** `web/src/transfer.ts`
```typescript
import { el } from './dom';
import type { SessionStore } from './store';
import type { ImportReport } from './types';

const ACCEPT = '.zip,.json,application/zip,application/json';

/** Shows a message; a waiting one stays until the next message replaces it. */
export type Show = (message: string, waiting?: boolean) => void;

export interface ImportTotals {
  added: number;
  skipped: number;
  invalid: ImportReport['invalid'];
}

/** "Added 12 sits · 3 were already here", or "Nothing new to add". */
export function importSummary(totals: ImportTotals): string {
  const added =
    totals.added === 0 ? 'Nothing new to add' : `Added ${totals.added} ${totals.added === 1 ? 'sit' : 'sits'}`;
  if (totals.skipped === 0) return added;
  return `${added} · ${totals.skipped} ${totals.skipped === 1 ? 'was' : 'were'} already here`;
}

/**
 * Sends the files one at a time, in the order given, so a sit in two of them
 * is skipped the second time; adds up what each did. A failure stops the rest
 * and is said plainly; what was done before it stays.
 */
export async function importFiles(
  store: Pick<SessionStore, 'importFile'>,
  files: File[],
  show: Show,
): Promise<ImportTotals> {
  const totals: ImportTotals = { added: 0, skipped: 0, invalid: [] };
  show(`Importing ${files.length} ${files.length === 1 ? 'file' : 'files'}…`, true);
  for (const file of files) {
    try {
      const report = await store.importFile(file);
      totals.added += report.added.length;
      totals.skipped += report.skipped;
      totals.invalid.push(...report.invalid);
    } catch (err) {
      show(err instanceof Error ? err.message : String(err));
      return totals;
    }
  }
  show(importSummary(totals));
  return totals;
}

/** Downloads every sit as one zip, under the name pulse open gives it. */
export async function exportAll(
  store: Pick<SessionStore, 'exportAll'>,
  save: (blob: Blob, name: string) => void,
  show: Show,
): Promise<void> {
  show('Gathering your sits…', true);
  try {
    const { blob, name } = await store.exportAll();
    save(blob, name);
    show(`Downloaded ${name}`);
  } catch (err) {
    show(err instanceof Error ? err.message : String(err));
  }
}

/** "Couldn’t import:" and each file's name and reason, always as text. */
export function couldntImport(invalid: ImportReport['invalid']): HTMLElement | null {
  if (invalid.length === 0) return null;
  const list = el('ul', { class: 'problems' });
  for (const { name, reason } of invalid) list.append(el('li', {}, `${name}: ${reason}`));
  return el('section', { class: 'import-problems' }, el('p', { class: 'problems-title' }, 'Couldn’t import:'), list);
}

/** Files dropped on `target` go to `onFiles` instead of being opened by the browser. */
export function acceptDrops(target: EventTarget, onFiles: (files: File[]) => void): void {
  target.addEventListener('dragover', (event) => {
    if ((event as DragEvent).dataTransfer?.types.includes('Files')) event.preventDefault();
  });
  target.addEventListener('drop', (event) => {
    const files = [...((event as DragEvent).dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    event.preventDefault();
    onFiles(files);
  });
}

/** "export all sits · import sits", the second opening a picker for zips and session files. */
export function transferControls(onExport: () => void, onImport: (files: File[]) => void): HTMLElement {
  const exportButton = el('button', { class: 'link', type: 'button' }, 'export all sits');
  exportButton.addEventListener('click', onExport);
  const picker = el('input', { type: 'file', accept: ACCEPT, hidden: '' });
  picker.multiple = true;
  picker.addEventListener('change', () => {
    const files = [...(picker.files ?? [])];
    picker.value = '';
    if (files.length > 0) onImport(files);
  });
  const importButton = el('button', { class: 'link', type: 'button' }, 'import sits');
  importButton.addEventListener('click', () => picker.click());
  return el('p', { class: 'transfer' }, exportButton, ' · ', importButton, picker);
}
```

`home` puts the "Couldn’t import" list first (shown once, then cleared) and the controls last, above the footer. Files dropped anywhere are kept from the browser, and imported when the home page is showing. After an import the kept wall is forgotten and the home page is drawn again from a fresh listing.

**File:** `web/src/main.ts`
```typescript
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import './style.css';

import { el, prose } from './dom';
import { downloadName, type Kind, saveFile, sealPng } from './downloads';
import { LEGEND_FONT, LEGEND_FONT_SIZE } from './legend';
import { prefCookie, readPref } from './prefs';
import { exposureSeals, type Practice, practicePage, practiceRow, practices } from './practices';
import { parseRoute } from './routes';
import { guessHemisphere, type Hemisphere, HEMISPHERE_KEY } from './season';
import { legendText, metaLine, sitPage } from './sit';
import { cantStart } from './start';
import type { Stretch } from './stretch';
import { FolderStore, type SessionStore } from './store';
import { chosenTheme, otherTheme, PAPER, TEXT, type Theme, THEME_KEY } from './theme';
import { captureToken } from './token';
import { acceptDrops, couldntImport, exportAll, importFiles, type Show, transferControls } from './transfer';
import { type Feedback, trashWithUndo } from './trash';
import type { ImportReport, Listing, Opened } from './types';
import { KeptWall, wallPage } from './wall';
import {
  braidPicture,
  cloudPicture,
  hankoPicture,
  inkOf,
  inkScrollPicture,
  loadCore,
  open,
  plotterPicture,
  portraitOf,
  practiceSealPixels,
  sealPicture,
  weeksOf,
} from './wasm';
import { wordsPng } from './words';

const TOAST_MS = 8000;
const ROW_SEAL_PX = 120;
const LARGE_SEAL_PX = 320;
const APP_PADDING_PX = 48;
const CHART_PX = { least: 300, most: 860 };

interface Page {
  store: SessionStore;
  theme: Theme;
  hemisphere: Hemisphere;
  kept: KeptWall;
  showing: { element: HTMLElement; look: string } | null;
  sit: OpenedSit | null;
  practiceSeals: Map<string, HTMLCanvasElement>;
  /** Files the last import couldn't read, shown once on the home page. */
  importProblems: ImportReport['invalid'];
}

/** The sit on the page, kept so a new theme or stretch never analyzes it again. */
interface OpenedSit {
  file: string;
  session: string;
  opened: Opened;
  reading: string;
  stretch: Stretch | null;
}

async function boot(): Promise<void> {
  const { token, route } = captureToken(location.hash, localStorage);
  if (location.hash !== route) history.replaceState(null, '', route);
  const system = matchMedia('(prefers-color-scheme: dark)');
  const saved = readPref(document.cookie, HEMISPHERE_KEY);
  const page: Page = {
    store: new FolderStore(token),
    theme: chosenTheme(readPref(document.cookie, THEME_KEY), system.matches),
    hemisphere:
      saved === 'north' || saved === 'south'
        ? saved
        : guessHemisphere(Intl.DateTimeFormat().resolvedOptions().timeZone),
    kept: new KeptWall(),
    showing: null,
    sit: null,
    practiceSeals: new Map(),
    importProblems: [],
  };
  document.documentElement.dataset.theme = page.theme;
  await loadCore();
  addEventListener('hashchange', () => void render(page));
  acceptDrops(window, (files) => {
    if (parseRoute(location.hash).page === 'wall') void importInto(page, files);
  });
  system.addEventListener('change', () => {
    const theme = chosenTheme(readPref(document.cookie, THEME_KEY), system.matches);
    if (theme !== page.theme) {
      page.theme = theme;
      void render(page);
    }
  });
  await render(page);
}

async function render(page: Page): Promise<void> {
  if (page.showing) {
    page.kept.keep(page.showing.element, page.showing.look, scrollY);
    page.showing = null;
  }
  document.documentElement.dataset.theme = page.theme;
  const app = document.getElementById('app')!;
  const main = el('main', {});
  app.replaceChildren(header(page), main, footer(page));
  const route = parseRoute(location.hash);
  try {
    if (route.page !== 'sit') {
      page.sit = null;
      const look = `${page.theme}|${page.hemisphere}|${route.page === 'wall' ? '' : route.name}`;
      const kept = page.kept.take(look);
      const built = kept
        ? null
        : route.page === 'wall'
          ? home(page, await page.store.list())
          : practiceView(page, await page.store.list(), route.name);
      const shown = kept?.element ?? built!.element;
      main.append(shown);
      page.showing = { element: shown, look };
      scrollTo(0, kept?.scrollY ?? 0);
      if (built) setTimeout(() => void built.paint(), 0);
    } else {
      if (page.sit?.file !== route.file) scrollTo(0, 0);
      const sit = await openedSit(page, route.file);
      const { opened, session } = sit;
      const practice = opened.summary.practice;
      const theme = page.theme;
      await document.fonts.load(`italic 100px ${LEGEND_FONT}`);
      const measure = measurer();
      main.append(
        el('a', { class: 'back', href: '#/' }, '← all sits'),
        sitPage(
          opened,
          {
            theme,
            draw: (o, t) => sealPicture(o.seal, t),
            measure,
            closely: {
              draw: {
                inkScroll: () => inkScrollPicture(sit.reading, practice, theme),
                braid: (stretch) => braidPicture(sit.reading, practice, theme, stretch),
                cloud: (stretch) => cloudPicture(sit.reading, practice, theme, stretch),
              },
              stretch: sit.stretch,
              chose: (stretch) => (sit.stretch = stretch),
            },
          },
          {
            download: (kind) => void download(kind, opened, theme, measure).catch(failed),
            downloadSession: () => saveFile(new Blob([session], { type: 'application/json' }), route.file),
            remove: () => trashWithUndo(page.store, route.file, feedback(page)),
          },
        ),
      );
    }
  } catch (err) {
    main.append(el('p', { class: 'notice' }, ...prose(message(err))));
    if (route.page === 'sit') main.append(el('a', { class: 'back', href: '#/' }, '← all sits'));
  }
}

function home(page: Page, listing: Listing): { element: HTMLElement; paint: () => void } {
  const row = practiceRow(practices(listing), (practice) => practiceCanvas(page, practice, ROW_SEAL_PX));
  const wall = wallPage(listing, {
    theme: page.theme,
    hemisphere: page.hemisphere,
    draw: (sit, theme) => sealPicture(sit.seal, theme),
  });
  const problems = couldntImport(page.importProblems);
  page.importProblems = [];
  const controls = transferControls(
    () => void exportAll(page.store, saveFile, progress),
    (files) => void importInto(page, files),
  );
  return { element: el('div', { class: 'home' }, problems, row.element, wall, controls), paint: row.paint };
}

/** Imports the files, then draws the home page again from a fresh listing. */
async function importInto(page: Page, files: File[]): Promise<void> {
  const totals = await importFiles(page.store, files, progress);
  page.importProblems = totals.invalid;
  page.kept.forget();
  page.showing = null;
  if (parseRoute(location.hash).page === 'wall') void render(page);
  else location.hash = '#/';
}

function practiceView(page: Page, listing: Listing, name: string): { element: HTMLElement; paint: () => void } {
  const view = practicePage(
    practices(listing),
    name,
    {
      theme: page.theme,
      hemisphere: page.hemisphere,
      draw: (sit, theme) => sealPicture(sit.seal, theme),
      seal: (practice) => practiceCanvas(page, practice, LARGE_SEAL_PX),
      numbers: { weeks: weeksOf, portrait: portraitOf, ink: (practice) => inkOf(practice, page.theme) },
      chartWidth: chartWidth(),
    },
  );
  return { element: el('div', {}, el('a', { class: 'back', href: '#/' }, '← all sits'), view.element), paint: view.paint };
}

/** The width the page's charts are drawn at: the page's own, so their text stays readable on a phone. */
function chartWidth(): number {
  const room = (document.getElementById('app')?.clientWidth ?? CHART_PX.most) - APP_PADDING_PX;
  return Math.round(Math.min(CHART_PX.most, Math.max(CHART_PX.least, room)));
}

/** A practice's long exposure, drawn at twice its size and kept for this theme until its sits change. */
function practiceCanvas(page: Page, practice: Practice, cssSize: number): HTMLCanvasElement {
  const key = [page.theme, cssSize, practice.name, practice.sits.length, practice.sits[0]?.file].join('|');
  const kept = page.practiceSeals.get(key);
  if (kept) return kept;
  const size = cssSize * 2;
  const pixels = practiceSealPixels(exposureSeals(practice), size, page.theme);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), size, size), 0, 0);
  page.practiceSeals.set(key, canvas);
  return canvas;
}

async function openedSit(page: Page, file: string): Promise<OpenedSit> {
  if (page.sit?.file === file) return page.sit;
  const session = await page.store.get(file);
  const opened = open(session);
  page.sit = { file, session, opened, reading: JSON.stringify(opened.reading), stretch: null };
  return page.sit;
}

function measurer(): (text: string) => number {
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = `italic 100px ${LEGEND_FONT}`;
  return (text) => (context.measureText(text).width / 100) * LEGEND_FONT_SIZE;
}

async function download(kind: Kind, opened: Opened, theme: Theme, measure: (text: string) => number): Promise<void> {
  const { summary, seal } = opened;
  const name = (extension: string) => downloadName(summary.startedAt, summary.practice, kind, extension);
  if (kind === 'seal') {
    saveFile(await sealPng(sealPicture(seal, theme), 2048, PAPER[theme]), name('png'));
  } else if (kind === 'hanko') {
    saveFile(await sealPng(hankoPicture(seal), 1024, null), name('png'));
  } else if (kind === 'plotter') {
    saveFile(new Blob([plotterPicture(seal)], { type: 'image/svg+xml' }), name('svg'));
  } else {
    await document.fonts.load('700 30px Lato');
    const svg = sealPicture(seal, theme);
    const words = await wordsPng({
      seal: svg,
      legend: opened.legend,
      legendText: legendText(opened, measure),
      meta: metaLine(summary.startedAt, summary.practice, summary.durationSecs),
      note: seal.caption.note ?? '',
      paper: PAPER[theme],
      ink: svg.match(/stroke="(#[0-9a-f]{6})"/)?.[1] ?? TEXT[theme],
      text: TEXT[theme],
    });
    saveFile(words, name('png'));
  }
}

function feedback(page: Page): Feedback {
  return {
    show: toast,
    goTo: (hash) => {
      page.kept.forget();
      page.showing = null;
      if (location.hash === hash) void render(page);
      else location.hash = hash;
    },
  };
}

function toast(text: string, undo?: () => Promise<void>, waiting = false): void {
  document.querySelector('.toast')?.remove();
  const note = el('div', { class: 'toast', role: 'status' }, ...prose(text));
  if (undo) {
    const button = el('button', { class: 'link', type: 'button' }, 'undo');
    button.addEventListener('click', () => {
      note.remove();
      void undo();
    });
    note.append(' · ', button);
  }
  document.body.append(note);
  if (!waiting) setTimeout(() => note.remove(), TOAST_MS);
}

const progress: Show = (text, waiting) => toast(text, undefined, waiting);

function failed(err: unknown): void {
  toast(message(err));
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function header(page: Page): HTMLElement {
  const toggle = el('button', { class: 'theme', type: 'button', 'aria-label': 'Switch light and dark' }, '◐');
  toggle.addEventListener('click', () => {
    page.theme = otherTheme(page.theme);
    document.cookie = prefCookie(THEME_KEY, page.theme);
    void render(page);
  });
  return el('header', {}, el('a', { class: 'word', href: '#/' }, 'pulse'), toggle);
}

function footer(page: Page): HTMLElement {
  const other: Hemisphere = page.hemisphere === 'north' ? 'south' : 'north';
  const flip = el('button', { class: 'link', type: 'button' }, `use the ${other}ern seasons`);
  flip.addEventListener('click', () => {
    page.hemisphere = other;
    document.cookie = prefCookie(HEMISPHERE_KEY, other);
    void render(page);
  });
  return el('footer', {}, `Seasons follow the ${page.hemisphere}ern hemisphere · `, flip);
}

boot().catch((err) => cantStart(document.getElementById('app')!, err));
```

In `web/src/style.css`, between the `footer` rule and `.back`:

```css
.transfer {
  margin: 32px 0 0;
  font-size: 13px;
  color: var(--quiet);
}

.import-problems {
  margin: 16px 0 8px;
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/transfer.test.ts`
Expected: `10 passed`.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run && npx tsc --noEmit`
Expected: 136 web tests pass; tsc exits 0.

```bash
git add web/src/transfer.ts web/src/transfer.test.ts web/src/main.ts web/src/style.css
git commit -m "Export and import from the dashboard

\"export all sits · import sits\" at the foot of the home page, and files
dropped on it, do the work through pulse open. Imports go one file at a
time so a sit in two files is skipped the second time; files that aren't
sits are listed by name with the reason. Progress messages stay until the
result replaces them, so a long export never looks finished early.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 8: Look at the whole stage, and mark it done

**Files:**
- Modify: `IMPLEMENTATION_PLAN.md` (Stage 3c status)

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Build the dashboard and pulse**

Run: `cd web && npm run build && cd .. && cargo build --release`
Expected: the WASM, the type check and the Vite build succeed; `web/dist` exists; pulse builds. (A debug build gathers a large export about ten times slower; look with the release build.)

- [ ] **Step 2: Make a year of simulated sits to move around**

In a scratch folder outside the repository (never committed), make a crate `simsits` whose `Cargo.toml` is:

```toml
[package]
name = "simsits"
version = "0.0.0"
edition = "2024"
publish = false

[dependencies]
pilgrim-pulse-core = { path = "<repository>/crates/pulse-core" }

[workspace]
```

and whose `src/main.rs` is:

```rust
use pulse_core::session::file_name;
use pulse_core::sim::simulated_session;

fn main() {
    let dir = std::path::PathBuf::from(std::env::args().nth(1).expect("a folder"));
    std::fs::create_dir_all(&dir).unwrap();
    let practices = ["zazen", "breath", "metta", "walking \"slow\""];
    for i in 0..60u64 {
        let (month, day) = (1 + (i * 5 / 28) % 11, 1 + (i * 5) % 28);
        let start = format!("2026-{month:02}-{day:02}T06:{:02}:00+09:00", (i * 7) % 60);
        let practice = practices[(i % 4) as usize];
        let minutes = [20.0, 30.0, 45.0, 60.0][(i % 4) as usize];
        let session = simulated_session(i, minutes * 60.0, &start, &start, practice);
        let name = file_name(&start, practice).unwrap();
        std::fs::write(dir.join(name), session.to_json().unwrap()).unwrap();
    }
}
```

Run: `cargo run --release -- "$SCRATCH/a/data/pulse/simulated/sits"` in that crate, with `$SCRATCH` your scratch folder.
Expected: 60 `.pulse.json` files in that folder.

- [ ] **Step 3: Move them through the CLI**

With `XDG_DATA_HOME=$SCRATCH/a/data XDG_CONFIG_HOME=$SCRATCH/a/config HOME=$SCRATCH/a/home`, from `$SCRATCH`:

Run: `<repository>/target/release/pulse export --simulated`, then again, then `<repository>/target/release/pulse export last --simulated`
Expected: `exported 60 sits to pulse-sits-<today>.zip (47 MB)`; then `exported 60 sits to pulse-sits-<today>-2.zip (47 MB)`; then `exported 2026-11-16_0653_walking-slow.pulse.json to 2026-11-16_0653_walking-slow.pulse.json (5 MB)`.

With `XDG_DATA_HOME=$SCRATCH/b/data XDG_CONFIG_HOME=$SCRATCH/b/config HOME=$SCRATCH/b/home`:

Run: `<repository>/target/release/pulse import --simulated $SCRATCH/pulse-sits-<today>.zip`, then the same again
Expected: `added 60 sits`; then `nothing new to add · 60 were already here`. `$SCRATCH/b/data/pulse/simulated/sits` holds 60 sits and `index.json`, nothing hidden.

- [ ] **Step 4: Move them through the dashboard**

Write `{"hello": 1}` to `$SCRATCH/odd.pulse.json`. With the `b` variables, run `<repository>/target/release/pulse open --simulated`.
Expected: the address (the second import already indexed every sit). In the browser:

- At the foot of the home page, above the hemisphere line: `export all sits · import sits`.
- "export all sits": `Gathering your sits…` for a moment (about two seconds in a release build), then `Downloaded pulse-sits-<today>.zip`, and the browser saves a zip of 60 entries. No `.export-…` file stays in `$SCRATCH/b/data/pulse/simulated/`.
- "import sits", choosing the `-2` zip and `odd.pulse.json`: `Importing 2 files…`, then `Nothing new to add · 60 were already here`, and above the practice seals `Couldn’t import:` with `odd.pulse.json: not a pulse session file`. Opening a practice and coming back clears it.
- Dropping `2026-11-16_0653_walking-slow.pulse.json` (from Step 3) onto the page: `Nothing new to add · 1 was already here`.

- [ ] **Step 5: Mark the stage**

In `IMPLEMENTATION_PLAN.md`, under `## Stage 3c: Export and import`, replace:

```markdown
**Status**: Not Started
```

with:

```markdown
**Status**: Complete (checked on simulated sits through the CLI and in headless Chrome; a real browser's download and drop, and real sits, still to try)
```

- [ ] **Step 6: Check and commit**

Run: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && (cd web && npx vitest run && npx tsc --noEmit)`
Expected: 511 Rust tests and 136 web tests pass; clippy exits 0.

```bash
git add IMPLEMENTATION_PLAN.md
git commit -m "Mark Stage 3c done

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

