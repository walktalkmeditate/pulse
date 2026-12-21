# pulse Stage 4a (Keep) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The web app keeps sits in the browser: `BrowserStore` over IndexedDB lists, opens, trashes, exports and imports sits by the 3c rules; the website greets a first visit with an example seal; every seal gets a "How to read" key; the hosted site is made ready for GitHub Pages without going live.

**Architecture:** The core gains one function, `history::summarize`, shared by the CLI's index and pulse-wasm, which gains `readSit`, `analysisVersion` and `exampleSeal`. On the page, `zip.ts` reads and writes the zip container while the browser's `CompressionStream`/`DecompressionStream` do the Deflate; `shelf.ts` keeps sits in IndexedDB; `importing.ts` applies pulse import's rules onto the shelf; `browser-store.ts` puts them behind the existing `SessionStore`. `main.ts` uses `FolderStore` when the page has a `pulse open` token and `BrowserStore` otherwise. `key.ts`, `first-visit.ts`, `keeping.ts` and `colophon.ts` are the new page parts. A `<meta>` content policy, a hand-started Pages workflow and a CI web job make the site ready.

**Tech Stack:** Rust 1.99.1 (edition 2024), wasm-bindgen 0.2.130; Vite 8, TypeScript 7, Vitest 5, jsdom; `fake-indexeddb` 6 as a new web dev dependency; Node 24 in CI (Node 23.6 or later to remake fixtures).

**Spec:** `docs/superpowers/specs/2026-12-20-pulse-stage-4a-keep-design.md` (parent: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`; carries `docs/superpowers/specs/2026-12-17-pulse-stage-3c-export-import-design.md`'s rules into the browser)

## Global Constraints

- Edition 2024, toolchain 1.99.1.
- pulse-core stays pure: no I/O, no clock, no environment, no randomness. Its dependencies stay `serde` and `serde_json`, and it must still build for `wasm32-unknown-unknown`. Its only change here is `history::summarize`.
- `wasm-bindgen` stays pinned at `=0.2.130`, matching the CLI that `web/scripts/build-wasm.sh` runs.
- No new runtime dependency anywhere. The one new dependency is `fake-indexeddb` (`^6.2.9`) as a web dev dependency, for the tests.
- Zip rules, as in 3c: a file is a zip when it starts with `PK\x03\x04`; only entries whose name ends in `.pulse.json` are read; entries under `__MACOSX/` or whose last part starts with `._` are skipped without a word; a sit is at most 512 MB (`MAX_SIT_BYTES`), checked against an entry's stated size before reading and never read past its stated size; names inside a zip never name a sit, which is kept as `file_name(started_at, practice)` with `-2`, `-3`… when taken.
- Exports are `sits/<name>.pulse.json` entries in file-name order, each the sit's exact bytes compressed with Deflate and dated 1980-01-01 00:00, in `pulse-sits-YYYY-MM-DD.zip` for today's local date. Zip64 records only past 4 GB or 65,535 entries.
- IndexedDB: database `pulse`, version 1, with stores `sits` (key `file`, unique index `id`), `summaries` (key `file`) and `trash` (key `file`). A sit and its summary are written in one transaction. Nothing is ever erased automatically.
- The page uses `FolderStore` when it has a `pulse open` token and `BrowserStore` otherwise.
- Wording, exactly: `too large to be a sit`; `not a zip pulse can open (…)` with `its directory is missing; it may be cut short`, `its directory points past its end; it may be cut short`, `it is split across several files`, `its directory is damaged`; `damaged inside the zip`; `encrypted; pulse can’t open it`; `compressed in a way pulse can’t read`; `no sits to export`; `That sit isn’t here anymore.`; `That sit is already here.`; `This browser has no more room for sits. The import stopped after adding 1 sit (…).`; `This browser may clear your sits when it runs short of space. Export them now and then to keep a copy. Got it`; `pulse can’t keep sits in this browser (…). It may be blocking sites from storing data: allow it for this site, or try another browser.`; `pulse couldn't start in this browser (…). Reload the page, or try another browser.`; `Every sit leaves a seal.`; `How to read a seal`; `How to read this seal`; `pulse is not a medical device · source`; the key's lines as in the spec's section 6.
- Names and reasons are text on the page, never markup.
- Fixtures are made of simulated sits only. Never commit real heart data.
- Nothing goes public: don't create the GitHub repository, push, or turn on Pages. The launch is the author's, after Stage 4b.
- American English. No comments that restate code.
- Rust: `cargo fmt --all` before every commit; `cargo clippy --workspace --all-targets -- -D warnings` must pass (check its exit status, not a piped tail). Web: `npx vitest run` and `npx tsc --noEmit` in `web/` must pass; in a fresh checkout run `npm run build:wasm` first, or `tsc` can't find `src/wasm/`.
- Web tests use `// #given`, `// #when`, `// #then`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never run `pulse` against the real `~/.local/share/pulse` or `~/.config/pulse`; try it with `XDG_DATA_HOME`, `XDG_CONFIG_HOME` and `HOME` pointed at a scratch folder.

## Review Focus

1. **Zips made by other tools**: Finder's (`__MACOSX/` resource forks, folder entries, data descriptors) and Info-ZIP's zip64 with stored entries. The same sits come in, and what macOS adds is skipped without a word. Tests: Task 2 "reads a zip as Finder makes it, with folders, resource forks and data descriptors" and "reads a zip64 zip made by Info-ZIP, its sits stored rather than compressed"; Task 4 "adds the sits of a zip Finder made, and says nothing of what macOS added" and "never lets a name inside a zip choose what a sit is called".
2. **Lying and very large sizes**: an entry stated over 512 MB is refused unread; one holding more than it claims is refused; a session file over the limit is refused unread. Tests: Task 2 "gives nothing for an entry stated larger than the limit, without reading it" and "gives nothing for an entry that holds more than it claims"; Task 4 "refuses a sit larger than a sit can be, in a zip or by itself, without reading it".
3. **Two tabs at once**: one sit kept twice at the same moment is kept once; two imports of one zip add each sit once. Tests: Task 3 "keeps a sit once when two tabs keep it at the same moment"; Task 4 "adds each sit once when two tabs import the same zip at once".
4. **A browser that runs out of room or refuses storage**: nothing is half-kept; what was added stays and is named; a refused database says so plainly; refused persistence brings the note. Tests: Task 3 "keeps nothing of a sit that won’t fit"; Task 4 "keeps what was added when the browser runs out of room, and says so"; Task 6 "says so, with the browser’s reason, and what to try" and the `needsKeepNote` tests.
5. **A key that claims a mark the seal doesn't have**: the sit page's key lists only that sit's marks, its own ring count and practice. Tests: Task 7 "leaves out marks the sit doesn’t have", "says a seal without breath is drawn in solid rings of the heart", "gives a breath seal without heartbeats no line about weight", "reads the marks from an opened sit", and the sit page assertions in `pages.test.ts`.

## File Structure

```
crates/pulse-core/src/history.rs   Summarized, summarize (shared by the CLI index and pulse-wasm)
crates/pulse-wasm/src/lib.rs       readSit, analysisVersion, exampleSeal
src/index.rs                       summarize_file uses history::summarize
examples/zip_fixtures.rs           three short simulated sits and a pulse export zip of them
tests/fixtures/browser-export.zip  a zip written by the page's zip code (made by the script)
tests/import.rs, tests/open.rs     the browser zip imports; the page carries the server's policy
web/
├── index.html                     the <meta> content policy
├── vite.config.ts                 zips count as assets, for the test fixtures
├── scripts/make-zip-fixtures.sh   remakes every zip fixture
├── scripts/browser-zip.ts         writes a zip with the page's zip code (for the script)
└── src/
    ├── fixtures/                  cli-export.zip, finder.zip, zip64.zip (made by the script)
    ├── types.ts, wasm.ts          ReadSit; readSit, analysisVersion, exampleSeal
    ├── zip.ts                     the zip container: crc32, startsAsZip, zipEntries, entryBytes, writeZip
    ├── idb.ts                     the database, requested, transact
    ├── shelf.ts                   Core, Shelved, Shelf: list, get, trash, restore, ids, keep, every
    ├── fake-core.ts               FakeCore and session(), for tests
    ├── importing.ts               MAX_SIT_BYTES, importInto
    ├── browser-store.ts           BrowserStore, exportName
    ├── store.ts                   SessionStore.kind, GONE
    ├── start.ts                   chooseStore, cantStart (by kind), cantKeep
    ├── keeping.ts                 needsKeepNote, dismissKeepNote, keepNote
    ├── key.ts                     Marks, EVERY_MARK, marksOf, keyLines, sealKey
    ├── colophon.ts                colophon
    ├── first-visit.ts             firstVisit
    ├── transfer.ts                importButton, shared by the transfer controls and the first visit
    ├── closely.ts, sit.ts         ringMinutes; the key on the sit page
    ├── main.ts                    the store choice, the note, the first visit, the footer
    └── style.css                  .keep-note, .seal-key, .first-visit, button.begin, footer p
.github/workflows/pages.yml        build and deploy, started by hand
.github/workflows/ci.yml           a web job
IMPLEMENTATION_PLAN.md             launch steps under 4b; 4a's status
```

---

### Task 1: Share how a sit is summarized, and let the page check and summarize sits

**Files:**
- Modify: `crates/pulse-core/src/history.rs` (`Summarized`, `summarize`)
- Modify: `src/index.rs` (`summarize_file` uses `summarize`)
- Modify: `crates/pulse-wasm/src/lib.rs` (`readSit`, `analysisVersion`, `exampleSeal`)
- Modify: `web/src/types.ts` (`ReadSit`), `web/src/wasm.ts` (the three wrappers)
- Test: `crates/pulse-core/tests/history.rs`, `crates/pulse-wasm/tests/facade.rs`

**Interfaces:**
- Produces: `pulse_core::history::{Summarized { summary: Summary, seal: Seal, curve: Vec<Option<f64>> }, summarize(&Session) -> Summarized}`.
- Produces: `pulse_wasm::{read_sit(&[u8]) -> Result<String, String>, analysis_version() -> u32, example_seal() -> Result<String, String>}`, exported to JS as `readSit(Uint8Array): string` (JSON `{ id, name, summary, seal, curve }`, or throws the core's reason), `analysisVersion(): number`, `exampleSeal(): string` (seal JSON).
- Produces: in `web/src/types.ts`, `interface ReadSit { id: string; name: string; summary: Summary; seal: Seal; curve: (number | null)[] }`; in `web/src/wasm.ts`, `readSit(bytes: Uint8Array): ReadSit`, `analysisVersion(): number`, `exampleSeal(): Seal`.

- [ ] **Step 1: Write the failing tests**

In `crates/pulse-core/tests/history.rs`, replace the first three `use` lines:

```rust
use pulse_core::analysis::summary::Measure;
use pulse_core::analysis::{GapKind, Output, analyze};
use pulse_core::history::{Band, curve, portrait, weeks};
```

with:

```rust
use pulse_core::analysis::summary::{Measure, Summary};
use pulse_core::analysis::{GapKind, Output, analyze, session_duration};
use pulse_core::history::{Band, curve, portrait, summarize, weeks};
use pulse_core::seal::{Seal, SealInput};
```

and add after `a_curve_is_forty_steps_of_thirty_seconds_of_heart_rate`:

```rust
#[test]
fn a_sit_summarized_for_a_list_keeps_its_summary_seal_and_curve() {
    let session = simulated_session(7, 1200.0, START, START, "zazen");
    let analysis = analyze(&session);
    let duration = session_duration(&session);
    let summarized = summarize(&session);
    assert_eq!(
        summarized.summary,
        Summary::new(&session, analysis.measures.clone(), duration)
    );
    assert_eq!(
        summarized.seal,
        Seal::build(&SealInput::from_analysis(&session, &analysis))
    );
    assert_eq!(summarized.curve, curve(&analysis, duration));
}
```

In `crates/pulse-wasm/tests/facade.rs`, replace the imports above `use serde_json::Value;` with:

```rust
use pulse_core::analysis::analyze;
use pulse_core::analysis::summary::ANALYSIS_VERSION;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::sim::simulated_session;
use pulse_wasm::{
    analysis_version, braid_picture, example_seal, hanko, ink_scroll_picture, open, plotter,
    poincare_picture, practice_ink, practice_portrait, practice_seal, practice_weeks, read_sit,
    seal_picture,
};
```

and add after `a_file_that_is_not_a_sit_says_why`:

```rust
#[test]
fn reading_a_sit_gives_its_id_its_name_and_what_a_list_keeps() {
    let session = simulated_session(7, 600.0, START, START, "zazen");
    let read: Value =
        serde_json::from_str(&read_sit(&session.to_json().unwrap()).unwrap()).unwrap();
    assert_eq!(read["id"], session.id.as_str());
    assert_eq!(read["name"], "2026-12-17_0640_zazen.pulse.json");
    assert_eq!(read["summary"]["practice"], "zazen");
    assert_eq!(read["summary"]["startedAt"], START);
    assert_eq!(read["seal"]["practice"], "zazen");
    assert_eq!(read["curve"].as_array().unwrap().len(), 40);
}

#[test]
fn reading_a_file_that_is_not_a_sit_says_why_in_the_cores_words() {
    assert_eq!(
        read_sit(br#"{"hello":1}"#).unwrap_err(),
        "not a pulse session file"
    );
    let newer = session_json().replacen("\"version\":1", "\"version\":99", 1);
    assert_eq!(
        read_sit(newer.as_bytes()).unwrap_err(),
        "made by a newer pulse; update to open it"
    );
    let undated = session_json().replacen(START, "soon", 2);
    assert_eq!(
        read_sit(undated.as_bytes()).unwrap_err(),
        "start time \"soon\" is not an RFC 3339 timestamp"
    );
}

#[test]
fn summaries_are_checked_against_the_cores_analysis_version() {
    assert_eq!(analysis_version(), ANALYSIS_VERSION);
}

#[test]
fn the_example_seal_is_a_twenty_minute_zazen_that_never_changes() {
    let seal = example_seal().unwrap();
    let read: Value = serde_json::from_str(&seal).unwrap();
    assert_eq!(read["practice"], "zazen");
    assert_eq!(read["caption"]["minutes"], 20);
    assert_eq!(read["caption"]["note"], Value::Null);
    assert_eq!(seal, example_seal().unwrap());
    assert!(seal_picture(&seal, "light").unwrap().starts_with("<svg"));
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cargo test -p pilgrim-pulse-core --test history; cargo test -p pulse-wasm --test facade`
Expected: both fail to compile: ``unresolved import `pulse_core::history::summarize` ``, and ``unresolved imports `pulse_wasm::analysis_version`, `pulse_wasm::example_seal`, `pulse_wasm::read_sit` ``.

- [ ] **Step 3: Share the summary in the core and use it in the CLI's index**

The browser will keep its own list of sits, so what a list keeps of a sit moves into the core, and the CLI's index uses the same function.

In `crates/pulse-core/src/history.rs`, replace:

```rust
use crate::analysis::summary::Measure;
use crate::analysis::{Analysis, GapKind, Output};
use crate::seal::within;
```

with:

```rust
use crate::analysis::summary::{Measure, Summary};
use crate::analysis::{Analysis, GapKind, Output, analyze, session_duration};
use crate::seal::{Seal, SealInput, within};
use crate::session::Session;
```

and add above `/// The mean heart rate in each 30 s of the first 20 minutes, outside low`:

```rust
/// What a list of sits keeps of each one, so that lists, the seal wall and
/// the practice pages never reopen a session.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summarized {
    pub summary: Summary,
    pub seal: Seal,
    pub curve: Vec<Option<f64>>,
}

pub fn summarize(session: &Session) -> Summarized {
    let analysis = analyze(session);
    let duration = session_duration(session);
    let seal = Seal::build(&SealInput::from_analysis(session, &analysis));
    let curve = curve(&analysis, duration);
    Summarized {
        summary: Summary::new(session, analysis.measures, duration),
        seal,
        curve,
    }
}

```

In `src/index.rs`, replace:

```rust
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::history::curve;
use pulse_core::seal::{Seal, SealInput};
```

with:

```rust
use pulse_core::history::{self, summarize};
use pulse_core::seal::Seal;
```

and in `summarize_file`, replace:

```rust
    let analysis = analyze(&session);
    let duration = session_duration(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let curve = curve(&analysis, duration);
    let summary = Summary::new(&session, analysis.measures, duration);
```

with:

```rust
    let history::Summarized {
        summary,
        seal,
        curve,
    } = summarize(&session);
```

- [ ] **Step 4: Add the three calls to pulse-wasm**

`readSit` takes the file's bytes, not a string, so it reads exactly what the CLI reads.

**File:** `crates/pulse-wasm/src/lib.rs`
```rust
//! The dashboard's way into pulse's core: JSON strings in, JSON or SVG strings
//! out. Each export wraps a plain function, so native tests can drive the
//! same code the browser runs.

use pulse_core::analysis::summary::{ANALYSIS_VERSION, Measure, Row, Summary, rows};
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::closely::{braid, ink_scroll, poincare};
use pulse_core::exposure::long_exposure;
use pulse_core::history::{Summarized, portrait, summarize, weeks};
use pulse_core::palette::{Theme, practice_ink as ink};
use pulse_core::reading::Reading;
use pulse_core::seal::{Legend, RingSpan, Seal, SealInput};
use pulse_core::session::{Session, file_name};
use pulse_core::sim::simulated_session;
use pulse_core::svg;
use serde::Serialize;
use wasm_bindgen::prelude::*;

const MAX_PRACTICE_SEAL: usize = 2048;
const EXAMPLE_SEED: u64 = 7;
const EXAMPLE_SECS: f64 = 1200.0;
const EXAMPLE_START: &str = "2026-12-17T06:40:00+09:00";

/// A session checked for keeping: its id, the name it is kept under, and
/// what a list keeps of it.
#[derive(Serialize)]
struct ReadSit {
    id: String,
    name: String,
    #[serde(flatten)]
    summarized: Summarized,
}

#[derive(Serialize)]
struct Opened {
    summary: Summary,
    rows: Vec<Row>,
    seal: Seal,
    legend: Legend,
    rings: Vec<RingSpan>,
    reading: Reading,
}

#[wasm_bindgen(js_name = openSit)]
pub fn open_sit(session_json: &str) -> Result<String, JsError> {
    open(session_json).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = readSit)]
pub fn read_sit_json(session: &[u8]) -> Result<String, JsError> {
    read_sit(session).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = analysisVersion)]
pub fn analysis_version() -> u32 {
    ANALYSIS_VERSION
}

#[wasm_bindgen(js_name = exampleSeal)]
pub fn example_seal_json() -> Result<String, JsError> {
    example_seal().map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = sealSvg)]
pub fn seal_svg(seal_json: &str, theme: &str) -> Result<String, JsError> {
    seal_picture(seal_json, theme).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = plotterSvg)]
pub fn plotter_svg(seal_json: &str) -> Result<String, JsError> {
    plotter(seal_json).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = hankoSvg)]
pub fn hanko_svg(seal_json: &str) -> Result<String, JsError> {
    hanko(seal_json).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = inkScrollSvg)]
pub fn ink_scroll_svg(reading_json: &str, practice: &str, theme: &str) -> Result<String, JsError> {
    ink_scroll_picture(reading_json, practice, theme).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = braidSvg)]
pub fn braid_svg(
    reading_json: &str,
    practice: &str,
    theme: &str,
    from: f64,
    to: f64,
) -> Result<String, JsError> {
    braid_picture(reading_json, practice, theme, from, to).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = poincareSvg)]
pub fn poincare_svg(
    reading_json: &str,
    practice: &str,
    theme: &str,
    from: f64,
    to: f64,
) -> Result<String, JsError> {
    poincare_picture(reading_json, practice, theme, from, to).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = practiceSeal)]
pub fn practice_seal_pixels(
    seals_json: &str,
    size: usize,
    theme: &str,
) -> Result<Vec<u8>, JsError> {
    practice_seal(seals_json, size, theme).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = practiceWeeks)]
pub fn practice_weeks_json(points_json: &str) -> Result<String, JsError> {
    practice_weeks(points_json).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = practicePortrait)]
pub fn practice_portrait_json(curves_json: &str) -> Result<String, JsError> {
    practice_portrait(curves_json).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = practiceInk)]
pub fn practice_ink_css(practice: &str, theme: &str) -> Result<String, JsError> {
    practice_ink(practice, theme).map_err(|err| JsError::new(&err))
}

pub fn open(session_json: &str) -> Result<String, String> {
    let session = Session::from_json(session_json.as_bytes()).map_err(|err| err.to_string())?;
    let analysis = analyze(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let reading = Reading::from_analysis(&session, &analysis, &seal);
    let summary = Summary::new(&session, analysis.measures, session_duration(&session));
    let opened = Opened {
        rows: rows(&summary),
        legend: seal.legend(),
        rings: seal.ring_spans(),
        reading,
        summary,
        seal,
    };
    to_json(&opened)
}

pub fn read_sit(session: &[u8]) -> Result<String, String> {
    let session = Session::from_json(session).map_err(|err| err.to_string())?;
    let name = file_name(&session.started_at, &session.practice).map_err(|err| err.to_string())?;
    to_json(&ReadSit {
        name,
        summarized: summarize(&session),
        id: session.id,
    })
}

/// The seal of one simulated sit that never changes, for a first visit.
pub fn example_seal() -> Result<String, String> {
    let session = simulated_session(
        EXAMPLE_SEED,
        EXAMPLE_SECS,
        EXAMPLE_START,
        EXAMPLE_START,
        "zazen",
    );
    to_json(&Seal::build(&SealInput::from_analysis(
        &session,
        &analyze(&session),
    )))
}

pub fn seal_picture(seal_json: &str, theme: &str) -> Result<String, String> {
    Ok(svg::seal(&read_seal(seal_json)?, read_theme(theme)?))
}

pub fn plotter(seal_json: &str) -> Result<String, String> {
    Ok(svg::plotter(&read_seal(seal_json)?))
}

pub fn hanko(seal_json: &str) -> Result<String, String> {
    Ok(svg::hanko(&read_seal(seal_json)?))
}

pub fn ink_scroll_picture(
    reading_json: &str,
    practice: &str,
    theme: &str,
) -> Result<String, String> {
    let theme = read_theme(theme)?;
    to_json(&ink_scroll(&read_reading(reading_json)?, practice, theme))
}

pub fn braid_picture(
    reading_json: &str,
    practice: &str,
    theme: &str,
    from: f64,
    to: f64,
) -> Result<String, String> {
    let theme = read_theme(theme)?;
    to_json(&braid(
        &read_reading(reading_json)?,
        practice,
        theme,
        from,
        to,
    ))
}

pub fn poincare_picture(
    reading_json: &str,
    practice: &str,
    theme: &str,
    from: f64,
    to: f64,
) -> Result<String, String> {
    let theme = read_theme(theme)?;
    to_json(&poincare(
        &read_reading(reading_json)?,
        practice,
        theme,
        from,
        to,
    ))
}

/// RGBA pixels, `size × size`, of the long exposure of `seals_json`.
pub fn practice_seal(seals_json: &str, size: usize, theme: &str) -> Result<Vec<u8>, String> {
    if !(1..=MAX_PRACTICE_SEAL).contains(&size) {
        return Err(format!(
            "a practice seal is 1 to {MAX_PRACTICE_SEAL} pixels across"
        ));
    }
    let theme = read_theme(theme)?;
    let seals: Vec<Seal> = serde_json::from_str(seals_json)
        .map_err(|err| format!("couldn't read the seals: {err}"))?;
    Ok(long_exposure(&seals, size, theme).rgba)
}

pub fn practice_weeks(points_json: &str) -> Result<String, String> {
    let points: Vec<(String, Measure)> = serde_json::from_str(points_json)
        .map_err(|err| format!("couldn't read the weeks: {err}"))?;
    to_json(&weeks(&points))
}

pub fn practice_portrait(curves_json: &str) -> Result<String, String> {
    let curves: Vec<Vec<Option<f64>>> = serde_json::from_str(curves_json)
        .map_err(|err| format!("couldn't read the curves: {err}"))?;
    to_json(&portrait(&curves))
}

pub fn practice_ink(practice: &str, theme: &str) -> Result<String, String> {
    Ok(ink(practice, read_theme(theme)?).css())
}

fn read_seal(seal_json: &str) -> Result<Seal, String> {
    serde_json::from_str(seal_json).map_err(|err| format!("couldn't read the seal: {err}"))
}

fn read_reading(reading_json: &str) -> Result<Reading, String> {
    serde_json::from_str(reading_json).map_err(|err| format!("couldn't read the reading: {err}"))
}

fn read_theme(theme: &str) -> Result<Theme, String> {
    match theme {
        "light" => Ok(Theme::Light),
        "dark" => Ok(Theme::Dark),
        other => Err(format!("unknown theme {other:?}; use light or dark")),
    }
}

fn to_json(value: &impl Serialize) -> Result<String, String> {
    serde_json::to_string(value).map_err(|err| err.to_string())
}
```

- [ ] **Step 5: Run them and watch them pass**

Run: `cargo fmt --all && cargo test -p pilgrim-pulse-core --test history && cargo test -p pulse-wasm --test facade && cargo test --test index`
Expected: `12 passed`, `13 passed`, `20 passed`.

- [ ] **Step 6: Give the page the three calls**

In `web/src/types.ts`, add above `/** What an import added, skipped as already there, and couldn't read. */`:

```typescript
/** A session file checked for keeping: its id, the name it is kept under, and what a list keeps of it. */
export interface ReadSit {
  id: string;
  name: string;
  summary: Summary;
  seal: Seal;
  curve: (number | null)[];
}

```

**File:** `web/src/wasm.ts`
```typescript
import init, {
  analysisVersion as coreAnalysisVersion,
  braidSvg,
  exampleSeal as coreExampleSeal,
  hankoSvg,
  inkScrollSvg,
  openSit,
  plotterSvg,
  poincareSvg,
  practiceInk,
  practicePortrait,
  practiceSeal,
  practiceWeeks,
  readSit as coreReadSit,
  sealSvg,
} from './wasm/pulse_wasm.js';
import type { Stretch } from './stretch';
import type { Theme } from './theme';
import type { Band, Cloud, Measure, Opened, Picture, ReadSit, Seal, Weeks } from './types';

export function loadCore(): Promise<unknown> {
  return init();
}

export function open(sessionJson: string): Opened {
  return JSON.parse(openSit(sessionJson));
}

/** Checks a session file's bytes; throws the core's reason when they aren't a sit pulse can keep. */
export function readSit(bytes: Uint8Array): ReadSit {
  return JSON.parse(coreReadSit(bytes));
}

export function analysisVersion(): number {
  return coreAnalysisVersion();
}

export function exampleSeal(): Seal {
  return JSON.parse(coreExampleSeal());
}

export function sealPicture(seal: Seal, theme: Theme): string {
  return sealSvg(JSON.stringify(seal), theme);
}

export function plotterPicture(seal: Seal): string {
  return plotterSvg(JSON.stringify(seal));
}

export function hankoPicture(seal: Seal): string {
  return hankoSvg(JSON.stringify(seal));
}

/** `reading` is the opened sit's reading as JSON, kept so it isn't serialized for every picture. */
export function inkScrollPicture(reading: string, practice: string, theme: Theme): Picture {
  return JSON.parse(inkScrollSvg(reading, practice, theme));
}

export function braidPicture(reading: string, practice: string, theme: Theme, stretch: Stretch): Picture {
  return JSON.parse(braidSvg(reading, practice, theme, stretch.from, stretch.to));
}

export function cloudPicture(reading: string, practice: string, theme: Theme, stretch: Stretch): Cloud {
  return JSON.parse(poincareSvg(reading, practice, theme, stretch.from, stretch.to));
}

/** RGBA pixels, `size` square, of the long exposure of `seals`. */
export function practiceSealPixels(seals: Seal[], size: number, theme: Theme): Uint8Array {
  return practiceSeal(JSON.stringify(seals), size, theme);
}

export function weeksOf(points: [string, Measure][]): Weeks {
  return JSON.parse(practiceWeeks(JSON.stringify(points)));
}

export function portraitOf(curves: (number | null)[][]): (Band | null)[] {
  return JSON.parse(practicePortrait(JSON.stringify(curves)));
}

export function inkOf(practice: string, theme: Theme): string {
  return practiceInk(practice, theme);
}
```

- [ ] **Step 7: Check and commit**

Run: `cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && (cd web && npm run build:wasm && npx tsc --noEmit && npx vitest run)`
Expected: 523 Rust tests pass; clippy exits 0; the WASM builds (a note that `wasm-opt` is missing is fine); `tsc` is silent; 140 web tests pass.

```bash
git add crates/pulse-core/src/history.rs crates/pulse-core/tests/history.rs crates/pulse-wasm/src/lib.rs crates/pulse-wasm/tests/facade.rs src/index.rs web/src/types.ts web/src/wasm.ts
git commit -m "Share how a sit is summarized, and let the page check and summarize sits

The browser will keep its own list of sits, so the core now owns what a
list keeps of each one, and the CLI's index uses the same function.
pulse-wasm gains readSit (the sit's id, the name it is kept under, its
summary, seal and curve, or the core's reason it isn't a sit),
analysisVersion, and exampleSeal for the website's first visit.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2: Read and write zips in the page, on the browser's own Deflate

**Files:**
- Create: `web/src/zip.ts`, `web/src/zip.test.ts`
- Create: `examples/zip_fixtures.rs`, `web/scripts/make-zip-fixtures.sh`, `web/scripts/browser-zip.ts`
- Create (by the script): `web/src/fixtures/cli-export.zip`, `web/src/fixtures/finder.zip`, `web/src/fixtures/zip64.zip`, `tests/fixtures/browser-export.zip`
- Modify: `web/vite.config.ts` (zips count as assets), `tests/import.rs`

**Interfaces:**
- Produces, from `web/src/zip.ts`: `type Bytes = Uint8Array<ArrayBuffer>`; `interface ZipEntry { name; method; flags; crc; compressedSize; size; offset }`; `interface ZipFile { name: string; data: Blob }`; `class ZipError extends Error` (the whole zip can't be opened; its message is the reason); `class EntryError extends Error` (one entry can't be read); `crc32(bytes, crc = 0): number`; `startsAsZip(file: Blob): Promise<boolean>`; `zipEntries(zip: Blob): Promise<ZipEntry[]>`; `entryBytes(zip: Blob, entry: ZipEntry, limit: number): Promise<Bytes | null>` (null when stated over `limit` or holding more than stated); `writeZip(files: ZipFile[], options?: { zip64?: boolean }): Promise<Blob>`.

- [ ] **Step 1: Write the failing tests**

The fixtures are read with Vite's `?inline`, which gives a `data:` URL that `fetch` turns into a Blob; the web tests have no Node types to read files with.

**File:** `web/src/zip.test.ts`
```typescript
import { describe, expect, it } from 'vitest';
import cliExportUrl from './fixtures/cli-export.zip?inline';
import finderUrl from './fixtures/finder.zip?inline';
import zip64Url from './fixtures/zip64.zip?inline';
import { type Bytes, crc32, EntryError, entryBytes, startsAsZip, ZipError, type ZipEntry, writeZip, zipEntries } from './zip';

const SITS = [
  'sits/2026-12-15_0530_metta.pulse.json',
  'sits/2026-12-16_2110_breath.pulse.json',
  'sits/2026-12-17_0640_zazen.pulse.json',
];
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64 = 0x06064b50;
const NO_LIMIT = 512 * 1024 * 1024;
const text = new TextDecoder();

async function fixture(url: string): Promise<Blob> {
  return (await fetch(url)).blob();
}

async function bytesOf(blob: Blob): Promise<Bytes> {
  return new Uint8Array(await blob.arrayBuffer());
}

/** Where `signature` first appears in `bytes`, or -1. */
function find(bytes: Uint8Array, signature: number): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 0; at + 4 <= bytes.length; at += 1) {
    if (view.getUint32(at, true) === signature) return at;
  }
  return -1;
}

/** `zip` with one record changed in place: `edit` gets the bytes and the record's position. */
async function edited(zip: Blob, signature: number, edit: (view: DataView, at: number) => void): Promise<Blob> {
  const bytes = await bytesOf(zip);
  edit(new DataView(bytes.buffer), find(bytes, signature));
  return new Blob([bytes]);
}

function files(...contents: string[]): { name: string; data: Blob }[] {
  return contents.map((content, i) => ({ name: `sits/${i}.pulse.json`, data: new Blob([content]) }));
}

async function onlyEntry(zip: Blob): Promise<ZipEntry> {
  const [entry] = await zipEntries(zip);
  if (!entry) throw new Error('expected an entry');
  return entry;
}

async function sitsIn(zip: Blob): Promise<Map<string, string>> {
  const sits = new Map<string, string>();
  for (const entry of await zipEntries(zip)) {
    if (!SITS.includes(entry.name)) continue;
    const bytes = await entryBytes(zip, entry, NO_LIMIT);
    sits.set(entry.name, bytes ? text.decode(bytes) : '');
  }
  return sits;
}

async function failure<E extends Error>(promise: Promise<unknown>, kind: new (...args: never[]) => E): Promise<E> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof kind) return err;
    throw err;
  }
  throw new Error(`expected a ${kind.name}`);
}

describe('reading a zip', () => {
  it('lists every entry of a zip made by pulse export, and reads each sit', async () => {
    // #given
    const zip = await fixture(cliExportUrl);
    // #when
    const entries = await zipEntries(zip);
    const sits = await sitsIn(zip);
    // #then
    expect(entries.map((entry) => entry.name)).toEqual(SITS);
    expect(entries.every((entry) => entry.method === 8)).toBe(true);
    expect([...sits.values()].map((sit) => JSON.parse(sit).format)).toEqual([
      'pulse-session',
      'pulse-session',
      'pulse-session',
    ]);
  });

  it('reads a zip as Finder makes it, with folders, resource forks and data descriptors', async () => {
    // #given
    const zip = await fixture(finderUrl);
    // #when
    const entries = await zipEntries(zip);
    // #then
    expect(entries.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['sits/', '__MACOSX/sits/._2026-12-17_0640_zazen.pulse.json', ...SITS]),
    );
    expect(entries.some((entry) => (entry.flags & 0x8) !== 0)).toBe(true);
    expect(await sitsIn(zip)).toEqual(await sitsIn(await fixture(cliExportUrl)));
  });

  it('reads a zip64 zip made by Info-ZIP, its sits stored rather than compressed', async () => {
    // #given
    const zip = await fixture(zip64Url);
    // #when
    const sits = (await zipEntries(zip)).filter((entry) => SITS.includes(entry.name));
    // #then
    expect(sits.map((entry) => entry.method)).toEqual([0, 0, 0]);
    expect(await sitsIn(zip)).toEqual(await sitsIn(await fixture(cliExportUrl)));
  });

  it('reads back what it writes, in the usual form and in the zip64 form', async () => {
    // #given
    const written = files('{"one":1}', 'a longer second file, '.repeat(500), '');
    // #when
    const usual = await writeZip(written);
    const wide = await writeZip(written, { zip64: true });
    // #then
    for (const zip of [usual, wide]) {
      const entries = await zipEntries(zip);
      expect(entries.map((entry) => [entry.name, entry.size])).toEqual([
        ['sits/0.pulse.json', 9],
        ['sits/1.pulse.json', 11000],
        ['sits/2.pulse.json', 0],
      ]);
      const read = await Promise.all(entries.map(async (entry) => text.decode((await entryBytes(zip, entry, NO_LIMIT)) ?? undefined)));
      expect(read).toEqual(['{"one":1}', 'a longer second file, '.repeat(500), '']);
    }
  });

  it('keeps a name as the CLI reads it, as UTF-8', async () => {
    // #given
    const zip = await writeZip([{ name: 'sits/café.pulse.json', data: new Blob(['x']) }]);
    // #when
    const entry = await onlyEntry(zip);
    // #then
    expect(entry.name).toBe('sits/café.pulse.json');
  });

  it('tells a zip by what it holds, not by its name', async () => {
    // #given
    const zip = new File([await writeZip(files('x'))], 'sits.json');
    const session = new File(['{"format":"pulse-session"}'], 'sits.zip');
    // #when
    const answers = await Promise.all([zip, session, new File([], 'empty.zip')].map(startsAsZip));
    // #then
    expect(answers).toEqual([true, false, false]);
  });
});

describe('reading an entry', () => {
  it('gives nothing for an entry stated larger than the limit, without reading it', async () => {
    // #given
    const zip = await writeZip(files('a sit'.repeat(100)));
    const bytes = await bytesOf(zip);
    bytes.fill(0xff, 30 + 'sits/0.pulse.json'.length, find(bytes, CENTRAL));
    const claiming = await edited(new Blob([bytes]), CENTRAL, (view, at) => view.setUint32(at + 24, 0x7fffffff, true));
    // #when
    const read = await entryBytes(claiming, await onlyEntry(claiming), 1_000_000);
    // #then
    expect(read).toBeNull();
  });

  it('gives nothing for an entry that holds more than it claims', async () => {
    // #given
    const zip = await writeZip(files('a sit'.repeat(100)));
    const lying = await edited(zip, CENTRAL, (view, at) => view.setUint32(at + 24, 10, true));
    // #when
    const read = await entryBytes(lying, await onlyEntry(lying), NO_LIMIT);
    // #then
    expect(read).toBeNull();
  });

  it('reads an entry exactly as large as the limit', async () => {
    // #given
    const zip = await writeZip(files('12345'));
    // #when
    const read = await entryBytes(zip, await onlyEntry(zip), 5);
    // #then
    expect(read && text.decode(read)).toBe('12345');
  });

  it('says an entry is damaged when its checksum is wrong', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    const wrong = await edited(zip, CENTRAL, (view, at) => view.setUint32(at + 16, 12345, true));
    // #when
    const err = await failure(entryBytes(wrong, await onlyEntry(wrong), NO_LIMIT), EntryError);
    // #then
    expect(err.message).toBe('damaged inside the zip');
  });

  it('says an entry is damaged when its compressed data is broken', async () => {
    // #given
    const zip = await writeZip(files('a sit that compresses, '.repeat(200)));
    const bytes = await bytesOf(zip);
    const dataStart = 30 + 'sits/0.pulse.json'.length;
    bytes.fill(0xff, dataStart + 4, dataStart + 40);
    const broken = new Blob([bytes]);
    // #when
    const err = await failure(entryBytes(broken, await onlyEntry(broken), NO_LIMIT), EntryError);
    // #then
    expect(err.message).toBe('damaged inside the zip');
  });

  it('refuses an encrypted entry', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    const locked = await edited(zip, CENTRAL, (view, at) => view.setUint16(at + 8, view.getUint16(at + 8, true) | 1, true));
    // #when
    const err = await failure(entryBytes(locked, await onlyEntry(locked), NO_LIMIT), EntryError);
    // #then
    expect(err.message).toBe('encrypted; pulse can’t open it');
  });

  it('refuses an entry compressed in a way it can’t read', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    const bzip2 = await edited(zip, CENTRAL, (view, at) => view.setUint16(at + 10, 12, true));
    // #when
    const err = await failure(entryBytes(bzip2, await onlyEntry(bzip2), NO_LIMIT), EntryError);
    // #then
    expect(err.message).toBe('compressed in a way pulse can’t read');
  });
});

describe('a zip that can’t be opened', () => {
  it('is cut short when its directory is missing', async () => {
    // #given
    const zip = await writeZip(files('a sit', 'another sit'));
    const cut = zip.slice(0, zip.size - 10);
    // #when
    const err = await failure(zipEntries(cut), ZipError);
    // #then
    expect(err.message).toBe('its directory is missing; it may be cut short');
  });

  it('is cut short when its directory points past its end', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    const pointing = await edited(zip, END, (view, at) => view.setUint32(at + 16, 999_999, true));
    // #when
    const err = await failure(zipEntries(pointing), ZipError);
    // #then
    expect(err.message).toBe('its directory points past its end; it may be cut short');
  });

  it('is damaged when its directory doesn’t hold what it says', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    const counted = await edited(zip, END, (view, at) => {
      view.setUint16(at + 8, 2, true);
      view.setUint16(at + 10, 2, true);
    });
    // #when
    const err = await failure(zipEntries(counted), ZipError);
    // #then
    expect(err.message).toBe('its directory is damaged');
  });

  it('is split across several files', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    const split = await edited(zip, END, (view, at) => view.setUint16(at + 4, 1, true));
    // #when
    const err = await failure(zipEntries(split), ZipError);
    // #then
    expect(err.message).toBe('it is split across several files');
  });
});

describe('writing a zip', () => {
  it('compresses with Deflate and dates every entry 1980-01-01, as pulse export does', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    // #when
    const bytes = await bytesOf(zip);
    const view = new DataView(bytes.buffer);
    const at = find(bytes, CENTRAL);
    // #then
    expect([view.getUint16(at + 10, true), view.getUint16(at + 12, true), view.getUint16(at + 14, true)]).toEqual([
      8, 0, 0x21,
    ]);
  });

  it('writes zip64 records only when asked to or when it must', async () => {
    // #given
    const written = files('a sit');
    // #when
    const usual = await bytesOf(await writeZip(written));
    const wide = await bytesOf(await writeZip(written, { zip64: true }));
    // #then
    expect([find(usual, END64), find(wide, END64) > 0]).toEqual([-1, true]);
  });
});

describe('the checksum', () => {
  it('is the standard CRC-32, and continues across pieces', () => {
    // #given
    const all = new TextEncoder().encode('123456789');
    // #when
    const whole = crc32(all);
    const pieces = crc32(all.subarray(4), crc32(all.subarray(0, 4)));
    // #then
    expect([whole, pieces]).toEqual([0xcbf43926, 0xcbf43926]);
  });
});
```

In `tests/import.rs`, replace `use std::io::{Cursor, Write};` with `use std::io::{Cursor, Read, Write};`, add `use zip::ZipArchive;` above `use zip::write::{SimpleFileOptions, ZipWriter};`, and add after `an_export_imported_into_an_empty_folder_gives_the_same_files`:

```rust
#[test]
fn a_zip_written_by_the_page_imports_byte_for_byte() {
    let zip = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/browser-export.zip");
    let dir = tempdir().unwrap();
    let report = import_files(dir.path(), &[&zip]).unwrap();
    assert_eq!(
        report.added,
        [
            "2026-12-15_0530_metta.pulse.json",
            "2026-12-16_2110_breath.pulse.json",
            "2026-12-17_0640_zazen.pulse.json",
        ]
    );
    assert_eq!((report.skipped, report.invalid.len()), (0, 0));
    let mut archive = ZipArchive::new(fs::File::open(&zip).unwrap()).unwrap();
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).unwrap();
        let name = entry
            .name()
            .unwrap()
            .trim_start_matches("sits/")
            .to_string();
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).unwrap();
        assert_eq!(fs::read(dir.path().join(name)).unwrap(), bytes);
    }
}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `(cd web && npx vitest run src/zip.test.ts); cargo test --test import a_zip_written`
Expected: Vitest fails the suite: `Cannot find module './fixtures/cli-export.zip?inline'`. The Rust test fails: `called Result::unwrap() on an Err value: couldn't read …/tests/fixtures/browser-export.zip`.

- [ ] **Step 3: Write the zip module**

The directory at the end of the zip is the truth about its entries (Finder writes sizes after the data, in data descriptors); local headers only say where each entry's data starts. Reading stops at an entry's stated size, so a zip bomb can't run the page out of memory. Writing builds the zip from Blob parts, each entry compressed before its header is written, so sizes and checksums are known and no data descriptors are needed.

**File:** `web/src/zip.ts`
```typescript
/**
 * The zip container, read and written here while the browser does the
 * compressing. Entries are read where they lie in the file, one at a time, so
 * a large zip never has to be in memory at once.
 */

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;
const LOCAL_LEN = 30;
const CENTRAL_LEN = 46;
const END_LEN = 22;
const END64_LEN = 56;
const LOCATOR64_LEN = 20;
const MAX_COMMENT = 0xffff;
const MAX16 = 0xffff;
const MAX32 = 0xffffffff;
const ZIP64_EXTRA = 0x0001;
const ZIP64_LOCAL_EXTRA_LEN = 16;
const ZIP64_CENTRAL_EXTRA_LEN = 24;
const STORED = 0;
const DEFLATED = 8;
const ENCRYPTED = 0x0001;
const UTF8_NAMES = 0x0800;
const VERSION = 20;
const VERSION_ZIP64 = 45;
const DOS_1980_01_01 = 0x0021;

const NO_DIRECTORY = 'its directory is missing; it may be cut short';
const PAST_END = 'its directory points past its end; it may be cut short';
const SPLIT = 'it is split across several files';
const BAD_DIRECTORY = 'its directory is damaged';
const DAMAGED = 'damaged inside the zip';
const ENCRYPTED_ENTRY = 'encrypted; pulse can’t open it';
const UNKNOWN_METHOD = 'compressed in a way pulse can’t read';

/** Bytes in memory of their own, which a Blob can be made from. */
export type Bytes = Uint8Array<ArrayBuffer>;

export interface ZipEntry {
  name: string;
  method: number;
  flags: number;
  crc: number;
  compressedSize: number;
  size: number;
  offset: number;
}

export interface ZipFile {
  name: string;
  data: Blob;
}

/** Why a whole zip can't be opened. */
export class ZipError extends Error {}

/** Why one entry of a zip can't be read. */
export class EntryError extends Error {}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** The CRC-32 of `bytes`, continuing from `crc` for data that comes in pieces. */
export function crc32(bytes: Uint8Array, crc = 0): number {
  let c = crc ^ MAX32;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ MAX32) >>> 0;
}

export async function startsAsZip(file: Blob): Promise<boolean> {
  const start = await bytesOf(file, 0, 4);
  return start.length === 4 && u32(start, 0) === LOCAL;
}

/** Every entry the zip's directory lists. Throws `ZipError` when the zip can't be opened. */
export async function zipEntries(zip: Blob): Promise<ZipEntry[]> {
  const tailStart = Math.max(0, zip.size - END_LEN - MAX_COMMENT);
  const tail = await bytesOf(zip, tailStart, zip.size);
  const at = endRecordIn(tail);
  if (at === null) throw new ZipError(NO_DIRECTORY);
  const endAt = tailStart + at;
  let split = u16(tail, at + 4) !== 0 || u16(tail, at + 6) !== 0;
  let count = u16(tail, at + 10);
  let size = u32(tail, at + 12);
  let offset = u32(tail, at + 16);
  let directoryEnd = endAt;
  const locator = await bytesOf(zip, Math.max(0, endAt - LOCATOR64_LEN), endAt);
  if (locator.length === LOCATOR64_LEN && u32(locator, 0) === LOCATOR64) {
    const recordAt = u64(locator, 8);
    const record = await bytesOf(zip, recordAt, recordAt + END64_LEN);
    if (record.length < END64_LEN || u32(record, 0) !== END64) throw new ZipError(BAD_DIRECTORY);
    split = u32(locator, 4) !== 0 || u32(locator, 16) > 1 || u32(record, 16) !== 0 || u32(record, 20) !== 0;
    count = u64(record, 32);
    size = u64(record, 40);
    offset = u64(record, 48);
    directoryEnd = recordAt;
  }
  if (split) throw new ZipError(SPLIT);
  if (offset + size > directoryEnd) throw new ZipError(PAST_END);
  return centralEntries(await bytesOf(zip, offset, offset + size), count);
}

/**
 * An entry's bytes, checked against its checksum; nothing when it is stated
 * as larger than `limit`, or holds more than it claims. Throws `EntryError`
 * when the entry can't be read.
 */
export async function entryBytes(zip: Blob, entry: ZipEntry, limit: number): Promise<Bytes | null> {
  if (entry.size > limit) return null;
  if (entry.flags & ENCRYPTED) throw new EntryError(ENCRYPTED_ENTRY);
  if (entry.method !== STORED && entry.method !== DEFLATED) throw new EntryError(UNKNOWN_METHOD);
  const local = await bytesOf(zip, entry.offset, entry.offset + LOCAL_LEN);
  if (local.length < LOCAL_LEN || u32(local, 0) !== LOCAL) throw new EntryError(DAMAGED);
  const start = entry.offset + LOCAL_LEN + u16(local, 26) + u16(local, 28);
  const end = start + entry.compressedSize;
  if (end > zip.size) throw new EntryError(DAMAGED);
  const data = zip.slice(start, end).stream();
  const stream = entry.method === DEFLATED ? data.pipeThrough(new DecompressionStream('deflate-raw')) : data;
  const bytes = await gathered(stream, entry.size);
  if (bytes === null) return null;
  if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) throw new EntryError(DAMAGED);
  return bytes;
}

/**
 * A zip of `files`, each compressed with Deflate and dated 1980-01-01 as
 * pulse export writes them. Zip64 records are written only when sizes or
 * offsets don't fit, or when `zip64` asks for them.
 */
export async function writeZip(files: ZipFile[], options: { zip64?: boolean } = {}): Promise<Blob> {
  const parts: BlobPart[] = [];
  const directory: Bytes[] = [];
  let offset = 0;
  for (const file of files) {
    const { compressed, crc, size } = await deflated(file.data);
    const name = encoder.encode(file.name);
    const wide = options.zip64 === true || size >= MAX32 || compressed.size >= MAX32 || offset >= MAX32;
    const sized = { name, crc, size, compressedSize: compressed.size, wide };
    const local = localHeader(sized);
    parts.push(local, compressed);
    directory.push(centralHeader({ ...sized, offset }));
    offset += local.length + compressed.size;
  }
  const directorySize = directory.reduce((sum, header) => sum + header.length, 0);
  parts.push(...directory);
  const wide = options.zip64 === true || files.length >= MAX16 || offset >= MAX32 || directorySize >= MAX32;
  if (wide) parts.push(end64(files.length, directorySize, offset), locator64(offset + directorySize));
  parts.push(endRecord(files.length, directorySize, offset, wide));
  return new Blob(parts, { type: 'application/zip' });
}

function endRecordIn(tail: Uint8Array): number | null {
  for (let at = tail.length - END_LEN; at >= 0; at -= 1) {
    if (u32(tail, at) === END && at + END_LEN + u16(tail, at + 20) <= tail.length) return at;
  }
  return null;
}

function centralEntries(directory: Uint8Array, count: number): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count; i += 1) {
    if (at + CENTRAL_LEN > directory.length || u32(directory, at) !== CENTRAL) throw new ZipError(BAD_DIRECTORY);
    const nameEnd = at + CENTRAL_LEN + u16(directory, at + 28);
    const extraEnd = nameEnd + u16(directory, at + 30);
    const next = extraEnd + u16(directory, at + 32);
    if (next > directory.length) throw new ZipError(BAD_DIRECTORY);
    const entry: ZipEntry = {
      name: decoder.decode(directory.subarray(at + CENTRAL_LEN, nameEnd)),
      flags: u16(directory, at + 8),
      method: u16(directory, at + 10),
      crc: u32(directory, at + 16),
      compressedSize: u32(directory, at + 20),
      size: u32(directory, at + 24),
      offset: u32(directory, at + 42),
    };
    entries.push(widened(entry, directory.subarray(nameEnd, extraEnd)));
    at = next;
  }
  return entries;
}

/** An entry whose sizes or offset didn't fit 32 bits, with them read from its zip64 extra field. */
function widened(entry: ZipEntry, extra: Uint8Array): ZipEntry {
  if (entry.size !== MAX32 && entry.compressedSize !== MAX32 && entry.offset !== MAX32) return entry;
  for (let at = 0; at + 4 <= extra.length; at += 4 + u16(extra, at + 2)) {
    if (u16(extra, at) !== ZIP64_EXTRA) continue;
    let field = at + 4;
    const end = Math.min(field + u16(extra, at + 2), extra.length);
    const next = (stated: number): number => {
      if (stated !== MAX32) return stated;
      if (field + 8 > end) throw new ZipError(BAD_DIRECTORY);
      field += 8;
      return u64(extra, field - 8);
    };
    const size = next(entry.size);
    const compressedSize = next(entry.compressedSize);
    return { ...entry, size, compressedSize, offset: next(entry.offset) };
  }
  throw new ZipError(BAD_DIRECTORY);
}

/** Everything `stream` holds, or nothing once it holds more than `size` bytes. */
async function gathered(stream: ReadableStream<Uint8Array>, size: number): Promise<Bytes | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    let read: ReadableStreamReadResult<Uint8Array>;
    try {
      read = await reader.read();
    } catch {
      throw new EntryError(DAMAGED);
    }
    if (read.done) break;
    length += read.value.length;
    if (length > size) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(read.value);
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

async function deflated(data: Blob): Promise<{ compressed: Blob; crc: number; size: number }> {
  let crc = 0;
  let size = 0;
  const counted = data.stream().pipeThrough(
    new TransformStream<Bytes, Bytes>({
      transform(chunk, out) {
        crc = crc32(chunk, crc);
        size += chunk.length;
        out.enqueue(chunk);
      },
    }),
  );
  const compressed = await new Response(counted.pipeThrough(new CompressionStream('deflate-raw'))).blob();
  return { compressed, crc, size };
}

interface Sized {
  name: Bytes;
  crc: number;
  size: number;
  compressedSize: number;
  wide: boolean;
}

function localHeader({ name, crc, size, compressedSize, wide }: Sized): Bytes {
  const extra = wide ? ZIP64_LOCAL_EXTRA_LEN + 4 : 0;
  return record(LOCAL_LEN + name.length + extra, (view) => {
    view.setUint32(0, LOCAL, true);
    view.setUint16(4, wide ? VERSION_ZIP64 : VERSION, true);
    view.setUint16(6, UTF8_NAMES, true);
    view.setUint16(8, DEFLATED, true);
    view.setUint16(12, DOS_1980_01_01, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, wide ? MAX32 : compressedSize, true);
    view.setUint32(22, wide ? MAX32 : size, true);
    view.setUint16(26, name.length, true);
    view.setUint16(28, extra, true);
    new Uint8Array(view.buffer).set(name, LOCAL_LEN);
    if (wide) {
      const at = LOCAL_LEN + name.length;
      view.setUint16(at, ZIP64_EXTRA, true);
      view.setUint16(at + 2, ZIP64_LOCAL_EXTRA_LEN, true);
      view.setBigUint64(at + 4, BigInt(size), true);
      view.setBigUint64(at + 12, BigInt(compressedSize), true);
    }
  });
}

function centralHeader({ name, crc, size, compressedSize, wide, offset }: Sized & { offset: number }): Bytes {
  const extra = wide ? ZIP64_CENTRAL_EXTRA_LEN + 4 : 0;
  return record(CENTRAL_LEN + name.length + extra, (view) => {
    view.setUint32(0, CENTRAL, true);
    view.setUint16(4, wide ? VERSION_ZIP64 : VERSION, true);
    view.setUint16(6, wide ? VERSION_ZIP64 : VERSION, true);
    view.setUint16(8, UTF8_NAMES, true);
    view.setUint16(10, DEFLATED, true);
    view.setUint16(14, DOS_1980_01_01, true);
    view.setUint32(16, crc, true);
    view.setUint32(20, wide ? MAX32 : compressedSize, true);
    view.setUint32(24, wide ? MAX32 : size, true);
    view.setUint16(28, name.length, true);
    view.setUint16(30, extra, true);
    view.setUint32(42, wide ? MAX32 : offset, true);
    new Uint8Array(view.buffer).set(name, CENTRAL_LEN);
    if (wide) {
      const at = CENTRAL_LEN + name.length;
      view.setUint16(at, ZIP64_EXTRA, true);
      view.setUint16(at + 2, ZIP64_CENTRAL_EXTRA_LEN, true);
      view.setBigUint64(at + 4, BigInt(size), true);
      view.setBigUint64(at + 12, BigInt(compressedSize), true);
      view.setBigUint64(at + 20, BigInt(offset), true);
    }
  });
}

function end64(count: number, directorySize: number, directoryOffset: number): Bytes {
  return record(END64_LEN, (view) => {
    view.setUint32(0, END64, true);
    view.setBigUint64(4, BigInt(END64_LEN - 12), true);
    view.setUint16(12, VERSION_ZIP64, true);
    view.setUint16(14, VERSION_ZIP64, true);
    view.setBigUint64(24, BigInt(count), true);
    view.setBigUint64(32, BigInt(count), true);
    view.setBigUint64(40, BigInt(directorySize), true);
    view.setBigUint64(48, BigInt(directoryOffset), true);
  });
}

function locator64(end64Offset: number): Bytes {
  return record(LOCATOR64_LEN, (view) => {
    view.setUint32(0, LOCATOR64, true);
    view.setBigUint64(8, BigInt(end64Offset), true);
    view.setUint32(16, 1, true);
  });
}

function endRecord(count: number, directorySize: number, directoryOffset: number, wide: boolean): Bytes {
  return record(END_LEN, (view) => {
    view.setUint32(0, END, true);
    view.setUint16(8, wide ? MAX16 : count, true);
    view.setUint16(10, wide ? MAX16 : count, true);
    view.setUint32(12, wide ? MAX32 : directorySize, true);
    view.setUint32(16, wide ? MAX32 : directoryOffset, true);
  });
}

function record(length: number, fill: (view: DataView) => void): Bytes {
  const bytes = new Uint8Array(length);
  fill(new DataView(bytes.buffer));
  return bytes;
}

async function bytesOf(blob: Blob, start: number, end: number): Promise<Bytes> {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

function u16(bytes: Uint8Array, at: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(at, true);
}

function u32(bytes: Uint8Array, at: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(at, true);
}

function u64(bytes: Uint8Array, at: number): number {
  return Number(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(at, true));
}
```

- [ ] **Step 4: Let the tests read zips as assets**

**File:** `web/vite.config.ts`
```typescript
import { defineConfig } from 'vite';

// Served at the root of 127.0.0.1:<port> by `pulse open`, and later at the
// root of pulse.pilgrimapp.org. Pages live in the hash, so no path ever has to
// exist on the server. Nothing is inlined as a data: URL, which the server's
// font-src 'self' would block. Zips count as assets so the tests can read their
// fixtures with `?inline`; the app itself imports none.
export default defineConfig({
  base: '/',
  assetsInclude: ['**/*.zip'],
  build: {
    target: 'esnext',
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
});
```

- [ ] **Step 5: Add the fixture maker**

The fixtures hold three short simulated sits (20, 30 and 40 seconds), so they stay small: the CLI's own export, Finder's form (made with `ditto`, after an extended attribute gives one sit a resource fork) and Info-ZIP's zip64 with stored entries, for the web tests; and the page's own zip, for `pulse import`.

**File:** `examples/zip_fixtures.rs`
```rust
//! Writes three short simulated sits into `<folder>/sits` and a zip of them
//! made by `pulse export` as `<folder>/cli-export.zip`, for the zip fixtures
//! that `web/scripts/make-zip-fixtures.sh` remakes.

use std::fs;
use std::path::PathBuf;

use pulse::export::export_all;
use pulse_core::session::file_name;
use pulse_core::sim::simulated_session;

const SITS: [(u64, f64, &str, &str); 3] = [
    (3, 20.0, "2026-12-15T05:30:00+09:00", "metta"),
    (11, 40.0, "2026-12-16T21:10:00+09:00", "breath"),
    (7, 30.0, "2026-12-17T06:40:00+09:00", "zazen"),
];

fn main() {
    let folder = PathBuf::from(std::env::args().nth(1).expect("a folder to write into"));
    let sits = folder.join("sits");
    fs::create_dir_all(&sits).expect("couldn't create the sits folder");
    for (seed, secs, start, practice) in SITS {
        let session = simulated_session(seed, secs, start, start, practice);
        let name = file_name(start, practice).expect("a well-formed start time");
        let bytes = session.to_json().expect("a session serializes");
        fs::write(sits.join(name), bytes).expect("couldn't write a sit");
    }
    export_all(&sits, &folder.join("cli-export.zip")).expect("couldn't export the sits");
}
```

**File:** `web/scripts/browser-zip.ts`
```typescript
// Writes the session files in a folder as a zip, with the page's own zip code,
// the way "export all sits" names them. Run by make-zip-fixtures.sh.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeZip } from '../src/zip.ts';

const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error('usage: browser-zip.ts <sits folder> <zip>');
const names = readdirSync(from)
  .filter((name) => name.endsWith('.pulse.json'))
  .sort();
const zip = await writeZip(names.map((name) => ({ name: `sits/${name}`, data: new Blob([readFileSync(join(from, name))]) })));
writeFileSync(to, new Uint8Array(await zip.arrayBuffer()));
```

**File:** `web/scripts/make-zip-fixtures.sh`
```bash
#!/usr/bin/env bash
# Remakes the zips the tests read, every sit in them simulated. Into
# web/src/fixtures/: one made by `pulse export`, one as Finder makes them
# (ditto, with a resource fork), and a zip64 one from Info-ZIP's zip. Into
# tests/fixtures/: one written by the page's own zip code, for `pulse import`
# to read. Needs macOS (ditto, xattr) and Node 23.6 or later.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WEB="$ROOT/web/src/fixtures"
CLI="$ROOT/tests/fixtures"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

cargo run --quiet --example zip_fixtures --manifest-path "$ROOT/Cargo.toml" -- "$WORK"
xattr -w com.apple.metadata:kMDItemComment simulated "$WORK"/sits/*_zazen.pulse.json
mkdir -p "$WEB" "$CLI"
rm -f "$WEB/cli-export.zip" "$WEB/finder.zip" "$WEB/zip64.zip" "$CLI/browser-export.zip"
cp "$WORK/cli-export.zip" "$WEB/cli-export.zip"
(cd "$WORK" && ditto -c -k --sequesterRsrc --keepParent sits "$WEB/finder.zip")
(cd "$WORK" && zip -q -fz -0 -r "$WEB/zip64.zip" sits)
node "$ROOT/web/scripts/browser-zip.ts" "$WORK/sits" "$CLI/browser-export.zip"
echo "zip fixtures written to $WEB and $CLI"
```

Run: `chmod +x web/scripts/make-zip-fixtures.sh && web/scripts/make-zip-fixtures.sh && unzip -t tests/fixtures/browser-export.zip`
Expected: `zip fixtures written to …/web/src/fixtures and …/tests/fixtures`; four zips (about 36 KB, 37 KB, 119 KB and 35 KB); `No errors detected in compressed data of tests/fixtures/browser-export.zip.`

- [ ] **Step 6: Run the tests and watch them pass**

Run: `(cd web && npx vitest run src/zip.test.ts && npx tsc --noEmit) && cargo test --test import`
Expected: `20 passed`; `tsc` is silent; `17 passed`.

- [ ] **Step 7: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && (cd web && npx vitest run)`
Expected: 524 Rust tests pass; clippy exits 0; 160 web tests pass.

```bash
git add examples tests/fixtures tests/import.rs web/scripts/browser-zip.ts web/scripts/make-zip-fixtures.sh web/src/fixtures web/src/zip.ts web/src/zip.test.ts web/vite.config.ts
git commit -m "Read and write zips in the page, on the browser's own Deflate

The browser store will export and import the same zips as pulse export
and pulse import. zip.ts reads a zip's directory (zip64 too) and each
entry where it lies, checked against its checksum and never read past
its stated size or a limit; it writes zips from Blob parts, dated
1980-01-01 as the CLI's are. Fixtures from pulse export, ditto and
Info-ZIP are read in the web tests, and pulse import reads a zip the
page wrote; all are made of simulated sits by make-zip-fixtures.sh.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3: Keep sits in the browser's IndexedDB

**Files:**
- Modify: `web/package.json`, `web/package-lock.json` (`fake-indexeddb`)
- Create: `web/src/idb.ts`, `web/src/shelf.ts`, `web/src/fake-core.ts`, `web/src/shelf.test.ts`
- Modify: `web/src/store.ts` (`GONE`, shared by both stores)

**Interfaces:**
- Consumes: `ReadSit` (Task 1); `Bytes` (Task 2).
- Produces, from `web/src/idb.ts`: `SITS`, `SUMMARIES`, `TRASH`, `BY_ID`; `openDatabase(factory: IDBFactory): Promise<IDBDatabase>`; `requested<T>(request: IDBRequest<T>): Promise<T>`; `transact<T>(db, stores, mode, work: (tx) => Promise<T>): Promise<T>`.
- Produces, from `web/src/shelf.ts`: `interface Core { readSit(bytes: Bytes): ReadSit; analysisVersion(): number }`; `interface Shelved { file: string; id: string; bytes: Blob }`; `class Shelf` with `static open(factory, core): Promise<Shelf>`, `list(): Promise<Listing>`, `get(file): Promise<string>`, `trash(file): Promise<string>`, `restore(name): Promise<string>`, `ids(): Promise<Set<string>>`, `keep(read: ReadSit, bytes: Blob): Promise<string | null>` (null when the id is already kept), `every(): Promise<Shelved[]>`.
- Produces, from `web/src/store.ts`: `GONE = 'That sit isn’t here anymore.'`.
- Produces, from `web/src/fake-core.ts` (tests only): `class FakeCore implements Core` (`version`, `reads`, `unreadable`), `session(id, startedAt, practice = 'zazen', more = {}): string`.

- [ ] **Step 1: Add the test dependency**

Run: `cd web && npm install -D fake-indexeddb@^6.2.9`
Expected: `web/package.json` lists `"fake-indexeddb": "^6.2.9"` under `devDependencies`, and the lockfile follows.

- [ ] **Step 2: Write the failing tests**

`fake-indexeddb` implements IndexedDB's transactions, unique indexes and aborts; each test opens a fresh `IDBFactory`, so nothing leaks between tests. `FakeCore` stands in for the WASM, which the web tests never load: it reads any JSON with an id, a start and a practice, real sessions included.

**File:** `web/src/fake-core.ts`
```typescript
import type { Core } from './shelf';
import type { ReadSit } from './types';

/**
 * A stand-in for pulse's core in tests: a "session" is any JSON with an id,
 * a start and a practice, read without analysis, as real sessions are too.
 */
export class FakeCore implements Core {
  version = 1;
  reads = 0;
  unreadable = new Set<string>();

  readSit(bytes: Uint8Array): ReadSit {
    this.reads += 1;
    let parsed: { id?: string; startedAt?: string; practice?: string; version?: number };
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new Error('couldn’t read the session');
    }
    const { id, startedAt = '', practice = '', version = 1 } = parsed;
    if (version > 1) throw new Error('made by a newer pulse; update to open it');
    if (!id || this.unreadable.has(id)) throw new Error('not a pulse session file');
    const name = `${startedAt.slice(0, 10)}_${startedAt.slice(11, 13)}${startedAt.slice(14, 16)}_${practice}.pulse.json`;
    return {
      id,
      name,
      summary: {
        analysisVersion: this.version,
        startedAt,
        practice,
        durationSecs: 600,
        meanHeartRate: 'tooShort',
        settlingSecs: 'tooShort',
        breathRate: 'tooShort',
        rmssdMs: 'tooShort',
      },
      seal: { practice, caption: { minutes: 10, practice, startedAt, note: null }, startAngle: 0 },
      curve: [],
    };
  }

  analysisVersion(): number {
    return this.version;
  }
}

/** A "session" FakeCore reads: just enough to name, summarize and tell it apart. */
export function session(id: string, startedAt: string, practice = 'zazen', more: Record<string, unknown> = {}): string {
  return JSON.stringify({ id, startedAt, practice, note: 'rain on the roof — 雨', ...more });
}
```

**File:** `web/src/shelf.test.ts`
```typescript
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeCore, session } from './fake-core';
import { Shelf } from './shelf';
import { StoreError } from './store';

async function keep(shelf: Shelf, core: FakeCore, text: string): Promise<string | null> {
  const bytes = new TextEncoder().encode(text);
  return shelf.keep(core.readSit(bytes), new Blob([bytes]));
}

async function opened(): Promise<{ shelf: Shelf; core: FakeCore; factory: IDBFactory }> {
  const factory = new IDBFactory();
  const core = new FakeCore();
  return { shelf: await Shelf.open(factory, core), core, factory };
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

const MORNING = '2026-12-17T06:40:00+09:00';
const EVENING = '2026-12-16T21:10:00+09:00';
const DAWN = '2026-12-15T05:30:00+09:00';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the shelf', () => {
  it('lists nothing in a new browser', async () => {
    // #given
    const { shelf } = await opened();
    // #when
    const listing = await shelf.list();
    // #then
    expect(listing).toEqual({ sits: [], problems: [] });
  });

  it('keeps sits with their summaries and lists them newest first', async () => {
    // #given
    const { shelf, core } = await opened();
    await keep(shelf, core, session('a', EVENING));
    await keep(shelf, core, session('b', MORNING));
    await keep(shelf, core, session('c', DAWN, 'metta'));
    // #when
    const listing = await shelf.list();
    // #then
    expect(listing.sits.map((sit) => [sit.file, sit.summary.practice])).toEqual([
      ['2026-12-17_0640_zazen.pulse.json', 'zazen'],
      ['2026-12-16_2110_zazen.pulse.json', 'zazen'],
      ['2026-12-15_0530_metta.pulse.json', 'metta'],
    ]);
    expect(listing.problems).toEqual([]);
  });

  it('gives a kept sit back exactly as it was given', async () => {
    // #given
    const { shelf, core } = await opened();
    const text = session('a', MORNING);
    const file = await keep(shelf, core, text);
    // #when
    const back = await shelf.get(file ?? '');
    // #then
    expect(back).toBe(text);
  });

  it('keeps a second sit with the same name under the next free name', async () => {
    // #given
    const { shelf, core } = await opened();
    // #when
    const names = [
      await keep(shelf, core, session('a', MORNING)),
      await keep(shelf, core, session('b', MORNING)),
      await keep(shelf, core, session('c', MORNING)),
    ];
    // #then
    expect(names).toEqual([
      '2026-12-17_0640_zazen.pulse.json',
      '2026-12-17_0640_zazen-2.pulse.json',
      '2026-12-17_0640_zazen-3.pulse.json',
    ]);
  });

  it('keeps a sit once, however often its id comes', async () => {
    // #given
    const { shelf, core } = await opened();
    await keep(shelf, core, session('a', MORNING));
    // #when
    const again = await keep(shelf, core, session('a', EVENING));
    // #then
    expect(again).toBeNull();
    expect((await shelf.list()).sits).toHaveLength(1);
    expect(await shelf.ids()).toEqual(new Set(['a']));
  });

  it('keeps a sit once when two tabs keep it at the same moment', async () => {
    // #given
    const { core, factory } = await opened();
    const tabs = [await Shelf.open(factory, core), await Shelf.open(factory, core)];
    // #when
    const kept = await Promise.all(tabs.map((tab) => keep(tab, core, session('a', MORNING))));
    // #then
    expect(kept.filter((name) => name !== null)).toEqual(['2026-12-17_0640_zazen.pulse.json']);
    expect((await tabs[0]?.list())?.sits).toHaveLength(1);
  });

  it('keeps nothing of a sit that won’t fit', async () => {
    // #given
    const { shelf, core } = await opened();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    // #when
    const kept = keep(shelf, core, session('a', MORNING));
    // #then
    await expect(kept).rejects.toThrow(expect.objectContaining({ name: 'QuotaExceededError' }));
    vi.restoreAllMocks();
    expect(await shelf.list()).toEqual({ sits: [], problems: [] });
  });

  it('says a sit that isn’t here is missing', async () => {
    // #given
    const { shelf } = await opened();
    // #when
    const err = await failure(shelf.get('2026-12-17_0640_zazen.pulse.json'));
    // #then
    expect([err.kind, err.message]).toEqual(['missing', 'That sit isn’t here anymore.']);
  });

  it('rebuilds summaries made by another analysis version, once', async () => {
    // #given
    const { shelf, core } = await opened();
    await keep(shelf, core, session('a', MORNING));
    await keep(shelf, core, session('b', EVENING));
    core.version = 2;
    core.reads = 0;
    // #when
    const first = await shelf.list();
    const second = await shelf.list();
    // #then
    expect(core.reads).toBe(2);
    expect(first.sits.map((sit) => sit.summary.analysisVersion)).toEqual([2, 2]);
    expect(second).toEqual(first);
  });

  it('lists a sit that can no longer be read as a problem, and keeps it', async () => {
    // #given
    const { shelf, core } = await opened();
    const file = await keep(shelf, core, session('a', MORNING));
    core.version = 2;
    core.unreadable.add('a');
    // #when
    const listing = await shelf.list();
    // #then
    expect(listing).toEqual({ sits: [], problems: [`${file}: not a pulse session file`] });
    expect(await shelf.get(file ?? '')).toBe(session('a', MORNING));
  });

  it('moves a sit to the trash and back, under names free on each side', async () => {
    // #given
    const { shelf, core } = await opened();
    const file = (await keep(shelf, core, session('a', MORNING))) ?? '';
    // #when
    const trashed = await shelf.trash(file);
    const emptied = await shelf.list();
    await keep(shelf, core, session('b', MORNING));
    const restored = await shelf.restore(trashed);
    // #then
    expect([trashed, emptied.sits.length, restored]).toEqual([
      '2026-12-17_0640_zazen.pulse.json',
      0,
      '2026-12-17_0640_zazen-2.pulse.json',
    ]);
    expect((await shelf.list()).sits.map((sit) => sit.file)).toEqual([
      '2026-12-17_0640_zazen.pulse.json',
      '2026-12-17_0640_zazen-2.pulse.json',
    ]);
    expect(await shelf.get(restored)).toBe(session('a', MORNING));
  });

  it('gives two trashed sits of the same name names of their own in the trash', async () => {
    // #given
    const { shelf, core } = await opened();
    const first = (await keep(shelf, core, session('a', MORNING))) ?? '';
    const second = (await keep(shelf, core, session('b', MORNING))) ?? '';
    // #when
    const names = [await shelf.trash(first), await shelf.trash(second)];
    // #then
    expect(names).toEqual(['2026-12-17_0640_zazen.pulse.json', '2026-12-17_0640_zazen-2.pulse.json']);
  });

  it('doesn’t count a sit in the trash as kept', async () => {
    // #given
    const { shelf, core } = await opened();
    await shelf.trash((await keep(shelf, core, session('a', MORNING))) ?? '');
    // #when
    const ids = await shelf.ids();
    const again = await keep(shelf, core, session('a', MORNING));
    // #then
    expect([ids.size, again]).toEqual([0, '2026-12-17_0640_zazen.pulse.json']);
  });

  it('won’t restore a sit that has been kept again since, and leaves it in the trash', async () => {
    // #given
    const { shelf, core } = await opened();
    const trashed = await shelf.trash((await keep(shelf, core, session('a', MORNING))) ?? '');
    await keep(shelf, core, session('a', MORNING));
    // #when
    const first = await failure(shelf.restore(trashed));
    const second = await failure(shelf.restore(trashed));
    // #then
    expect([first.kind, first.message]).toEqual(['failed', 'That sit is already here.']);
    expect(second.message).toBe('That sit is already here.');
    expect((await shelf.list()).sits).toHaveLength(1);
  });

  it('says a sit to trash or restore that isn’t there is missing', async () => {
    // #given
    const { shelf } = await opened();
    // #when
    const errors = [await failure(shelf.trash('gone.pulse.json')), await failure(shelf.restore('gone.pulse.json'))];
    // #then
    expect(errors.map((err) => err.kind)).toEqual(['missing', 'missing']);
  });

  it('gives every kept sit in file-name order', async () => {
    // #given
    const { shelf, core } = await opened();
    await keep(shelf, core, session('b', MORNING));
    await keep(shelf, core, session('c', DAWN));
    await keep(shelf, core, session('a', EVENING));
    // #when
    const every = await shelf.every();
    // #then
    expect(every.map((sit) => [sit.file, sit.id])).toEqual([
      ['2026-12-15_0530_zazen.pulse.json', 'c'],
      ['2026-12-16_2110_zazen.pulse.json', 'a'],
      ['2026-12-17_0640_zazen.pulse.json', 'b'],
    ]);
  });
});
```

- [ ] **Step 3: Run them and watch them fail**

Run: `cd web && npx vitest run src/shelf.test.ts`
Expected: the suite fails: `Cannot find module './shelf'`.

- [ ] **Step 4: Write the database helpers and the shelf**

`transact` resolves only once the transaction has committed, so a quota error at commit is the answer, and a failure inside `work` aborts everything it did. `keep` names the sit inside its own transaction, so two tabs can't take the same name, and the unique `id` index turns a second copy of a sit into a `ConstraintError`, answered as "already kept".

**File:** `web/src/idb.ts`
```typescript
/** The database the browser keeps sits in, and small promise wrappers over IndexedDB. */

const DATABASE = 'pulse';
const VERSION = 1;
export const SITS = 'sits';
export const SUMMARIES = 'summaries';
export const TRASH = 'trash';
export const BY_ID = 'id';

/** Opens the database, making its stores the first time. */
export function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore(SITS, { keyPath: 'file' }).createIndex(BY_ID, 'id', { unique: true });
      db.createObjectStore(SUMMARIES, { keyPath: 'file' });
      db.createObjectStore(TRASH, { keyPath: 'file' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function requested<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Runs `work` in one transaction and resolves once it has committed. If
 * `work` fails, nothing it did is kept; if the commit fails (a full disk),
 * that failure is the answer.
 */
export async function transact<T>(
  db: IDBDatabase,
  stores: string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const tx = db.transaction(stores, mode);
  const committed = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new DOMException('The transaction was aborted.', 'AbortError'));
  });
  let result: T;
  try {
    result = await work(tx);
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // Already aborted by the request that failed.
    }
    await committed.catch(() => undefined);
    throw err;
  }
  await committed;
  return result;
}
```

**File:** `web/src/shelf.ts`
```typescript
import { BY_ID, openDatabase, requested, SITS, SUMMARIES, TRASH, transact } from './idb';
import { GONE, StoreError } from './store';
import type { Listed, Listing, ReadSit } from './types';
import type { Bytes } from './zip';

const SUFFIX = '.pulse.json';
const ALREADY_HERE = 'That sit is already here.';

/** What the shelf needs from pulse's core. */
export interface Core {
  /** Checks a session file's bytes; throws the core's reason when they aren't a sit. */
  readSit(bytes: Bytes): ReadSit;
  analysisVersion(): number;
}

/** A sit as the browser keeps it: its file's exact bytes, under the name the CLI would give it. */
export interface Shelved {
  file: string;
  id: string;
  bytes: Blob;
}

/**
 * The sits this browser keeps, in IndexedDB: each sit with what a list keeps
 * of it, and a trash that is never emptied. A sit's id is kept once only, so
 * two tabs can never keep the same sit twice.
 */
export class Shelf {
  constructor(
    private readonly db: IDBDatabase,
    private readonly core: Core,
  ) {}

  static async open(factory: IDBFactory, core: Core): Promise<Shelf> {
    return new Shelf(await openDatabase(factory), core);
  }

  /** Every sit newest first, rebuilding summaries an older analysis made; sits that can't be read are problems. */
  async list(): Promise<Listing> {
    const { kept, summaries } = await transact(this.db, [SITS, SUMMARIES], 'readonly', async (tx) => ({
      kept: await requested<Shelved[]>(tx.objectStore(SITS).getAll()),
      summaries: await requested<Listed[]>(tx.objectStore(SUMMARIES).getAll()),
    }));
    const version = this.core.analysisVersion();
    const fresh = new Map(
      summaries.filter((listed) => listed.summary.analysisVersion === version).map((listed) => [listed.file, listed]),
    );
    const listing: Listing = { sits: [], problems: [] };
    for (const sit of kept) {
      try {
        listing.sits.push(fresh.get(sit.file) ?? (await this.summarize(sit)));
      } catch (err) {
        listing.problems.push(`${sit.file}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    listing.sits.sort((a, b) => descending(a.summary.startedAt, b.summary.startedAt) || descending(a.file, b.file));
    return listing;
  }

  async get(file: string): Promise<string> {
    const sit = await transact(this.db, [SITS], 'readonly', (tx) =>
      requested<Shelved | undefined>(tx.objectStore(SITS).get(file)),
    );
    if (!sit) throw new StoreError('missing', GONE);
    return sit.bytes.text();
  }

  /** Moves a sit to the trash under a name free there; returns that name. */
  async trash(file: string): Promise<string> {
    return transact(this.db, [SITS, SUMMARIES, TRASH], 'readwrite', async (tx) => {
      const sit = await requested<Shelved | undefined>(tx.objectStore(SITS).get(file));
      if (!sit) throw new StoreError('missing', GONE);
      const name = freeName(file, await requested(tx.objectStore(TRASH).getAllKeys()));
      await requested(tx.objectStore(TRASH).add({ ...sit, file: name }));
      await requested(tx.objectStore(SITS).delete(file));
      await requested(tx.objectStore(SUMMARIES).delete(file));
      return name;
    });
  }

  /** Moves a sit back from the trash under a name free among the sits; its summary is rebuilt when next listed. */
  async restore(name: string): Promise<string> {
    return transact(this.db, [SITS, TRASH], 'readwrite', async (tx) => {
      const sit = await requested<Shelved | undefined>(tx.objectStore(TRASH).get(name));
      if (!sit) throw new StoreError('missing', GONE);
      if ((await requested(tx.objectStore(SITS).index(BY_ID).count(sit.id))) > 0) {
        throw new StoreError('failed', ALREADY_HERE);
      }
      const file = freeName(name, await requested(tx.objectStore(SITS).getAllKeys()));
      await requested(tx.objectStore(SITS).add({ ...sit, file }));
      await requested(tx.objectStore(TRASH).delete(name));
      return file;
    });
  }

  /** The ids of the sits kept now, leaving out the trash. */
  async ids(): Promise<Set<string>> {
    const kept = await transact(this.db, [SITS], 'readonly', (tx) =>
      requested<Shelved[]>(tx.objectStore(SITS).getAll()),
    );
    return new Set(kept.map((sit) => sit.id));
  }

  /**
   * Keeps a sit and what a list keeps of it, together, under its name or the
   * next free one; returns that name, or nothing when its id is already kept.
   */
  async keep(read: ReadSit, bytes: Blob): Promise<string | null> {
    try {
      return await transact(this.db, [SITS, SUMMARIES], 'readwrite', async (tx) => {
        const file = freeName(read.name, await requested(tx.objectStore(SITS).getAllKeys()));
        await requested(tx.objectStore(SITS).add({ file, id: read.id, bytes } satisfies Shelved));
        await requested(
          tx.objectStore(SUMMARIES).put({ file, summary: read.summary, seal: read.seal, curve: read.curve } satisfies Listed),
        );
        return file;
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'ConstraintError') return null;
      throw err;
    }
  }

  /** Every kept sit, in file-name order. */
  async every(): Promise<Shelved[]> {
    return transact(this.db, [SITS], 'readonly', (tx) => requested<Shelved[]>(tx.objectStore(SITS).getAll()));
  }

  private async summarize(sit: Shelved): Promise<Listed> {
    const read = this.core.readSit(new Uint8Array(await sit.bytes.arrayBuffer()));
    const listed: Listed = { file: sit.file, summary: read.summary, seal: read.seal, curve: read.curve };
    await transact(this.db, [SITS, SUMMARIES], 'readwrite', async (tx) => {
      if (await requested(tx.objectStore(SITS).getKey(sit.file))) {
        await requested(tx.objectStore(SUMMARIES).put(listed));
      }
    });
    return listed;
  }
}

/** `name`, or the first of `name-2`, `name-3`… that isn't taken, as the CLI names files. */
function freeName(name: string, taken: IDBValidKey[]): string {
  const names = new Set(taken.map(String));
  if (!names.has(name)) return name;
  const stem = name.endsWith(SUFFIX) ? name.slice(0, -SUFFIX.length) : name;
  for (let n = 2; ; n += 1) {
    const candidate = `${stem}-${n}${SUFFIX}`;
    if (!names.has(candidate)) return candidate;
  }
}

/** Orders by character codes, as the CLI does, largest first. */
function descending(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? 1 : -1;
}
```

**File:** `web/src/store.ts`
```typescript
import type { ImportReport, Listing } from './types';

const EXPORT_NAME = 'pulse-sits.zip';
/** The most pulse open takes in one upload. */
const UPLOAD_LIMIT = 4 * 1024 ** 3;
const TOO_LARGE = 'too large to import here (over 4 GB); use pulse import';
export const GONE = 'That sit isn’t here anymore.';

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
    if (file.size > UPLOAD_LIMIT) return { added: [], skipped: 0, invalid: [{ name: file.name, reason: TOO_LARGE }] };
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
      throw new StoreError('missing', GONE);
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new StoreError('failed', body.error ?? `pulse open answered ${response.status}`);
    }
    return response;
  }
}
```

- [ ] **Step 5: Run them and watch them pass**

Run: `cd web && npx vitest run src/shelf.test.ts && npx tsc --noEmit`
Expected: `16 passed`; `tsc` is silent.

- [ ] **Step 6: Check and commit**

Run: `cd web && npx vitest run`
Expected: 176 web tests pass.

```bash
git add web/package.json web/package-lock.json web/src/idb.ts web/src/shelf.ts web/src/shelf.test.ts web/src/fake-core.ts web/src/store.ts
git commit -m "Keep sits in the browser's IndexedDB

The website has no folder, so the page needs its own place for sits.
The shelf keeps each sit's exact bytes under the name the CLI would give
it, with what a list keeps of it, in one transaction; ids are unique, so
two tabs can't keep a sit twice; summaries from another analysis version
are rebuilt when listed; the trash is never emptied, and a sit kept again
since it was trashed isn't restored over itself. fake-indexeddb, a dev
dependency, gives the tests IndexedDB's real transactions and indexes.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4: Import zips and session files into the browser by pulse import's rules

**Files:**
- Create: `web/src/importing.ts`, `web/src/importing.test.ts`

**Interfaces:**
- Consumes: `Shelf`, `Core` (Task 3); `startsAsZip`, `zipEntries`, `entryBytes`, `ZipError`, `EntryError` (Task 2); `StoreError`.
- Produces: `MAX_SIT_BYTES = 512 * 1024 * 1024`; `importInto(shelf: Shelf, core: Core, file: File, limit = MAX_SIT_BYTES): Promise<ImportReport>`. A failure to keep a sit throws `StoreError('failed', …)` naming what was added.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/importing.test.ts`
```typescript
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeCore, session } from './fake-core';
import cliExportUrl from './fixtures/cli-export.zip?inline';
import finderUrl from './fixtures/finder.zip?inline';
import { importInto } from './importing';
import { Shelf } from './shelf';
import { StoreError } from './store';
import { entryBytes, writeZip, zipEntries } from './zip';

const SITS = [
  '2026-12-15_0530_metta.pulse.json',
  '2026-12-16_2110_breath.pulse.json',
  '2026-12-17_0640_zazen.pulse.json',
];
const MORNING = '2026-12-17T06:40:00+09:00';
const EVENING = '2026-12-16T21:10:00+09:00';
const DAWN = '2026-12-15T05:30:00+09:00';

async function opened(): Promise<{ shelf: Shelf; core: FakeCore; factory: IDBFactory }> {
  const factory = new IDBFactory();
  const core = new FakeCore();
  return { shelf: await Shelf.open(factory, core), core, factory };
}

async function fixture(url: string, name: string): Promise<File> {
  return new File([await (await fetch(url)).blob()], name);
}

async function zipFile(name: string, entries: [string, string][]): Promise<File> {
  return new File([await writeZip(entries.map(([entry, text]) => ({ name: entry, data: new Blob([text]) })))], name);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('importing into the browser', () => {
  it('adds the sits of a zip made by pulse export, byte for byte', async () => {
    // #given
    const { shelf, core } = await opened();
    const zip = await fixture(cliExportUrl, 'pulse-sits-2026-12-17.zip');
    // #when
    const report = await importInto(shelf, core, zip);
    // #then
    expect(report).toEqual({ added: SITS, skipped: 0, invalid: [] });
    for (const entry of await zipEntries(zip)) {
      const bytes = (await entryBytes(zip, entry, Number.MAX_SAFE_INTEGER)) ?? new Uint8Array();
      expect(await shelf.get(entry.name.replace('sits/', ''))).toBe(new TextDecoder().decode(bytes));
    }
  });

  it('adds the sits of a zip Finder made, and says nothing of what macOS added', async () => {
    // #given
    const { shelf, core } = await opened();
    // #when
    const report = await importInto(shelf, core, await fixture(finderUrl, 'sits.zip'));
    // #then
    expect([[...report.added].sort(), report.skipped, report.invalid]).toEqual([SITS, 0, []]);
  });

  it('tells a zip from a session file by what it holds, not what it’s called', async () => {
    // #given
    const { shelf, core } = await opened();
    const sessionNamedZip = new File([session('a', MORNING)], 'notes.zip');
    const zipNamedJson = await zipFile('sits.pulse.json', [['sits/b.pulse.json', session('b', EVENING)]]);
    // #when
    const reports = [await importInto(shelf, core, sessionNamedZip), await importInto(shelf, core, zipNamedJson)];
    // #then
    expect(reports.map((report) => report.added)).toEqual([
      ['2026-12-17_0640_zazen.pulse.json'],
      ['2026-12-16_2110_zazen.pulse.json'],
    ]);
  });

  it('never lets a name inside a zip choose what a sit is called', async () => {
    // #given
    const { shelf, core } = await opened();
    const zip = await zipFile('hostile.zip', [
      ['../../evil.pulse.json', session('a', MORNING)],
      ['/abs/x.pulse.json', session('b', EVENING)],
      ['deep/down/far/y.pulse.json', session('c', DAWN, 'metta')],
      ['__MACOSX/sits/._y.pulse.json', 'resource fork'],
      ['__MACOSX/sits/w.pulse.json', session('d', '2026-12-14T07:15:00+09:00')],
      ['sits/._z.pulse.json', 'resource fork'],
      ['sits/', ''],
      ['notes.txt', 'not a sit'],
    ]);
    // #when
    const report = await importInto(shelf, core, zip);
    // #then
    expect(report).toEqual({
      added: ['2026-12-17_0640_zazen.pulse.json', '2026-12-16_2110_zazen.pulse.json', '2026-12-15_0530_metta.pulse.json'],
      skipped: 0,
      invalid: [],
    });
    expect((await shelf.list()).sits.map((sit) => sit.file).sort()).toEqual([
      '2026-12-15_0530_metta.pulse.json',
      '2026-12-16_2110_zazen.pulse.json',
      '2026-12-17_0640_zazen.pulse.json',
    ]);
  });

  it('counts sits already here and adds nothing twice', async () => {
    // #given
    const { shelf, core } = await opened();
    await importInto(shelf, core, await fixture(cliExportUrl, 'a.zip'));
    // #when
    const again = await importInto(shelf, core, await fixture(cliExportUrl, 'a.zip'));
    // #then
    expect(again).toEqual({ added: [], skipped: 3, invalid: [] });
    expect((await shelf.list()).sits).toHaveLength(3);
  });

  it('adds a sit that appears twice in one zip once', async () => {
    // #given
    const { shelf, core } = await opened();
    const zip = await zipFile('twice.zip', [
      ['one/a.pulse.json', session('a', MORNING)],
      ['two/a.pulse.json', session('a', MORNING)],
    ]);
    // #when
    const report = await importInto(shelf, core, zip);
    // #then
    expect(report).toEqual({ added: ['2026-12-17_0640_zazen.pulse.json'], skipped: 1, invalid: [] });
  });

  it('lists what it can’t read with the reason, and adds the rest', async () => {
    // #given
    const { shelf, core } = await opened();
    const zip = await zipFile('mixed.zip', [
      ['sits/newer.pulse.json', session('n', MORNING, 'zazen', { version: 99 })],
      ['sits/hello.pulse.json', '{"hello": 1}'],
      ['sits/broken.pulse.json', '{"id": '],
      ['sits/good.pulse.json', session('g', EVENING)],
    ]);
    // #when
    const report = await importInto(shelf, core, zip);
    // #then
    expect(report).toEqual({
      added: ['2026-12-16_2110_zazen.pulse.json'],
      skipped: 0,
      invalid: [
        { name: 'sits/newer.pulse.json', reason: 'made by a newer pulse; update to open it' },
        { name: 'sits/hello.pulse.json', reason: 'not a pulse session file' },
        { name: 'sits/broken.pulse.json', reason: 'couldn’t read the session' },
      ],
    });
  });

  it('lists a zip it can’t open and adds nothing from it', async () => {
    // #given
    const { shelf, core } = await opened();
    const whole = await zipFile('whole.zip', [['sits/a.pulse.json', session('a', MORNING)]]);
    const cut = new File([whole.slice(0, whole.size - 30)], 'broken.zip');
    // #when
    const report = await importInto(shelf, core, cut);
    // #then
    expect(report).toEqual({
      added: [],
      skipped: 0,
      invalid: [{ name: 'broken.zip', reason: 'not a zip pulse can open (its directory is missing; it may be cut short)' }],
    });
  });

  it('refuses a sit larger than a sit can be, in a zip or by itself, without reading it', async () => {
    // #given
    const { shelf, core } = await opened();
    const big = session('a', MORNING, 'zazen', { padding: 'x'.repeat(2000) });
    const zip = await zipFile('big.zip', [['sits/big.pulse.json', big]]);
    const loose = new File(['not even json, '.repeat(200)], 'big.pulse.json');
    // #when
    const reports = [await importInto(shelf, core, zip, 1000), await importInto(shelf, core, loose, 1000)];
    // #then
    expect(reports.map((report) => report.invalid)).toEqual([
      [{ name: 'sits/big.pulse.json', reason: 'too large to be a sit' }],
      [{ name: 'big.pulse.json', reason: 'too large to be a sit' }],
    ]);
    expect(core.reads).toBe(0);
  });

  it('adds a sit back that was in the trash', async () => {
    // #given
    const { shelf, core } = await opened();
    const file = new File([session('a', MORNING)], 'a.pulse.json');
    const [name] = (await importInto(shelf, core, file)).added;
    await shelf.trash(name ?? '');
    // #when
    const again = await importInto(shelf, core, file);
    // #then
    expect(again.added).toEqual(['2026-12-17_0640_zazen.pulse.json']);
  });

  it('keeps what was added when the browser runs out of room, and says so', async () => {
    // #given
    const { shelf, core } = await opened();
    const keep = shelf.keep.bind(shelf);
    let kept = 0;
    vi.spyOn(shelf, 'keep').mockImplementation(async (read, bytes) => {
      kept += 1;
      if (kept === 2) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return keep(read, bytes);
    });
    // #when
    const err = await importInto(shelf, core, await fixture(cliExportUrl, 'a.zip')).catch((e: unknown) => e);
    // #then
    expect(err).toBeInstanceOf(StoreError);
    expect((err as StoreError).message).toBe(
      'This browser has no more room for sits. The import stopped after adding 1 sit (2026-12-15_0530_metta.pulse.json).',
    );
    expect((await shelf.list()).sits.map((sit) => sit.file)).toEqual(['2026-12-15_0530_metta.pulse.json']);
  });

  it('says why when keeping a sit fails for another reason', async () => {
    // #given
    const { shelf, core } = await opened();
    vi.spyOn(shelf, 'keep').mockRejectedValue(new DOMException('The database connection is closing.', 'InvalidStateError'));
    // #when
    const err = await importInto(shelf, core, new File([session('a', MORNING)], 'a.pulse.json')).catch((e: unknown) => e);
    // #then
    expect((err as StoreError).message).toBe(
      'The import stopped before adding any sits: The database connection is closing.',
    );
  });

  it('adds each sit once when two tabs import the same zip at once', async () => {
    // #given
    const { core, factory } = await opened();
    const tabs = [await Shelf.open(factory, core), await Shelf.open(factory, core)];
    const zip = await fixture(cliExportUrl, 'a.zip');
    // #when
    const reports = await Promise.all(tabs.map((tab) => importInto(tab, core, zip)));
    // #then
    expect(reports.flatMap((report) => report.added).sort()).toEqual(SITS);
    expect(reports.reduce((sum, report) => sum + report.skipped, 0)).toBe(3);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/importing.test.ts`
Expected: the suite fails: `Cannot find module './importing'`.

- [ ] **Step 3: Write the import**

Two passes, as in the CLI: the first checks every candidate and plans it, keeping only its small summary; the second reads each planned sit again and keeps it. Memory holds about one sit at a time, whatever the zip's size.

**File:** `web/src/importing.ts`
```typescript
import type { Core, Shelf } from './shelf';
import { StoreError } from './store';
import type { ImportReport, ReadSit } from './types';
import { type Bytes, EntryError, entryBytes, startsAsZip, ZipError, type ZipEntry, zipEntries } from './zip';

/** The most a session file may hold; a day-long sit is about 200 MB. */
export const MAX_SIT_BYTES = 512 * 1024 * 1024;
const SUFFIX = '.pulse.json';
const TOO_LARGE = 'too large to be a sit';
const FULL = 'This browser has no more room for sits.';

/** A sit found in a file: what the report calls it, and how to read its bytes, again if need be. */
interface Candidate {
  label: string;
  /** Its bytes, or nothing when it is larger than a sit can be; throws `EntryError`. */
  read(): Promise<Bytes | null>;
}

/**
 * Adds the sits in one zip or session file to the shelf, by the rules pulse
 * import keeps: a file is a zip by what it holds; only sits are read, and
 * what macOS adds is skipped without a word; nothing is read past `limit`;
 * every sit is checked before any is kept; a sit already here, by id, is
 * counted and skipped. Names inside a zip never name a sit.
 */
export async function importInto(shelf: Shelf, core: Core, file: File, limit = MAX_SIT_BYTES): Promise<ImportReport> {
  const report: ImportReport = { added: [], skipped: 0, invalid: [] };
  const present = await shelf.ids();
  const planned: { candidate: Candidate; read: ReadSit }[] = [];
  for (const candidate of await candidatesIn(file, limit, report)) {
    const checked = await check(candidate, core);
    if (typeof checked === 'string') report.invalid.push({ name: candidate.label, reason: checked });
    else if (present.has(checked.id)) report.skipped += 1;
    else {
      present.add(checked.id);
      planned.push({ candidate, read: checked });
    }
  }
  for (const { candidate, read } of planned) {
    let name: string | null;
    try {
      const bytes = await candidate.read();
      if (bytes === null) throw new Error(`${candidate.label} has grown ${TOO_LARGE}`);
      name = await shelf.keep(read, new Blob([bytes]));
    } catch (err) {
      throw new StoreError('failed', stopped(report.added, err));
    }
    if (name === null) report.skipped += 1;
    else report.added.push(name);
  }
  return report;
}

async function candidatesIn(file: File, limit: number, report: ImportReport): Promise<Candidate[]> {
  if (!(await startsAsZip(file))) {
    return [{ label: file.name, read: async () => (file.size > limit ? null : new Uint8Array(await file.arrayBuffer())) }];
  }
  let entries: ZipEntry[];
  try {
    entries = await zipEntries(file);
  } catch (err) {
    if (!(err instanceof ZipError)) throw err;
    report.invalid.push({ name: file.name, reason: `not a zip pulse can open (${err.message})` });
    return [];
  }
  return entries
    .filter((entry) => isSit(entry.name))
    .map((entry) => ({ label: entry.name, read: () => entryBytes(file, entry, limit) }));
}

/** The sit a candidate holds, or why it isn't one. */
async function check(candidate: Candidate, core: Core): Promise<ReadSit | string> {
  let bytes: Bytes | null;
  try {
    bytes = await candidate.read();
  } catch (err) {
    if (err instanceof EntryError) return err.message;
    throw err;
  }
  if (bytes === null) return TOO_LARGE;
  try {
    return core.readSit(bytes);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** Entries that are sits: not folders, not other files, and not what macOS adds when it zips a folder. */
function isSit(name: string): boolean {
  const parts = name.split(/[/\\]/);
  const last = parts.at(-1) ?? '';
  return last.endsWith(SUFFIX) && !last.startsWith('._') && !parts.includes('__MACOSX');
}

function stopped(added: string[], err: unknown): string {
  const sits = added.length === 1 ? 'sit' : 'sits';
  const soFar =
    added.length === 0
      ? 'The import stopped before adding any sits'
      : `The import stopped after adding ${added.length} ${sits} (${added.join(', ')})`;
  if (err instanceof DOMException && err.name === 'QuotaExceededError') return `${FULL} ${soFar}.`;
  return `${soFar}: ${err instanceof Error ? err.message : String(err)}`;
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/importing.test.ts && npx tsc --noEmit`
Expected: `13 passed`; `tsc` is silent.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run`
Expected: 189 web tests pass.

```bash
git add web/src/importing.ts web/src/importing.test.ts
git commit -m "Import zips and session files into the browser by pulse import's rules

The website imports without a CLI behind it. A file is a zip by what it
holds; only sits are read, and what macOS adds is skipped quietly; no
entry is read past its stated size or 512 MB; every sit is checked
before any is kept, then kept under its own name; sits already here are
counted. If the browser runs out of room, what was added stays and the
page says what that was.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5: Add BrowserStore, the second SessionStore

**Files:**
- Create: `web/src/browser-store.ts`, `web/src/browser-store.test.ts`
- Modify: `web/src/store.ts` (`SessionStore.kind`)

**Interfaces:**
- Consumes: `Shelf`, `Core` (Task 3); `importInto` (Task 4); `writeZip` (Task 2).
- Produces: `SessionStore.kind: 'folder' | 'browser'` (`FolderStore.kind = 'folder'`); `class BrowserStore implements SessionStore` with `kind = 'browser'` and `static open(factory: IDBFactory, core: Core, today?: () => Date): Promise<BrowserStore>`; `exportName(day: Date): string`.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/browser-store.test.ts`
```typescript
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { BrowserStore, exportName } from './browser-store';
import { FakeCore, session } from './fake-core';
import cliExportUrl from './fixtures/cli-export.zip?inline';
import { FolderStore, StoreError } from './store';
import { entryBytes, zipEntries } from './zip';

const SOLSTICE = new Date(2026, 11, 21, 7, 30);

async function opened(): Promise<BrowserStore> {
  return BrowserStore.open(new IDBFactory(), new FakeCore(), () => SOLSTICE);
}

async function contents(zip: Blob): Promise<[string, string][]> {
  const read: [string, string][] = [];
  for (const entry of await zipEntries(zip)) {
    const bytes = (await entryBytes(zip, entry, Number.MAX_SAFE_INTEGER)) ?? new Uint8Array();
    read.push([entry.name, new TextDecoder().decode(bytes)]);
  }
  return read;
}

describe('the browser store', () => {
  it('is the browser’s; pulse open’s is the folder’s', async () => {
    // #given
    const stores = [await opened(), new FolderStore('key')];
    // #when
    const kinds = stores.map((store) => store.kind);
    // #then
    expect(kinds).toEqual(['browser', 'folder']);
  });

  it('lists what it imports', async () => {
    // #given
    const store = await opened();
    await store.importFile(new File([session('a', '2026-12-17T06:40:00+09:00')], 'a.pulse.json'));
    // #when
    const listing = await store.list();
    // #then
    expect(listing.sits.map((sit) => sit.file)).toEqual(['2026-12-17_0640_zazen.pulse.json']);
  });

  it('exports every sit as pulse export does: sits/<name>, in name order, named for today', async () => {
    // #given
    const store = await opened();
    const sits = [session('b', '2026-12-17T06:40:00+09:00'), session('a', '2026-12-15T05:30:00+09:00', 'metta')];
    for (const [i, text] of sits.entries()) await store.importFile(new File([text], `${i}.pulse.json`));
    // #when
    const { blob, name } = await store.exportAll();
    // #then
    expect(name).toBe('pulse-sits-2026-12-21.zip');
    expect(await contents(blob)).toEqual([
      ['sits/2026-12-15_0530_metta.pulse.json', sits[1]],
      ['sits/2026-12-17_0640_zazen.pulse.json', sits[0]],
    ]);
  });

  it('exports the same sits, byte for byte, as the pulse export zip it imported', async () => {
    // #given
    const store = await opened();
    const zip = new File([await (await fetch(cliExportUrl)).blob()], 'pulse-sits.zip');
    await store.importFile(zip);
    // #when
    const { blob } = await store.exportAll();
    // #then
    expect(await contents(blob)).toEqual(await contents(zip));
  });

  it('leaves the trash out of an export', async () => {
    // #given
    const store = await opened();
    await store.importFile(new File([session('a', '2026-12-17T06:40:00+09:00')], 'a.pulse.json'));
    await store.importFile(new File([session('b', '2026-12-16T21:10:00+09:00')], 'b.pulse.json'));
    await store.trash('2026-12-17_0640_zazen.pulse.json');
    // #when
    const { blob } = await store.exportAll();
    // #then
    expect((await contents(blob)).map(([entry]) => entry)).toEqual(['sits/2026-12-16_2110_zazen.pulse.json']);
  });

  it('says there are no sits to export', async () => {
    // #given
    const store = await opened();
    // #when
    const err = await store.exportAll().catch((e: unknown) => e);
    // #then
    expect(err).toBeInstanceOf(StoreError);
    expect((err as StoreError).message).toBe('no sits to export');
  });
});

describe('the name of an export', () => {
  it('is the local date, as pulse export names it', () => {
    // #given
    const lateEvening = new Date(2026, 0, 5, 23, 59);
    // #when
    const name = exportName(lateEvening);
    // #then
    expect(name).toBe('pulse-sits-2026-01-05.zip');
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/browser-store.test.ts`
Expected: the suite fails: `Cannot find module './browser-store'`.

- [ ] **Step 3: Write the store, and say which store is which**

The page will need to know which store it has, because the first visit, the storage note and the empty wall differ between the website and `pulse open`.

**File:** `web/src/browser-store.ts`
```typescript
import { importInto } from './importing';
import { type Core, Shelf } from './shelf';
import { type SessionStore, StoreError } from './store';
import type { ImportReport, Listing } from './types';
import { writeZip } from './zip';

const NO_SITS = 'no sits to export';

/** Sits kept in this browser, for the website, where no folder lies behind the page. */
export class BrowserStore implements SessionStore {
  readonly kind = 'browser';

  constructor(
    private readonly shelf: Shelf,
    private readonly core: Core,
    private readonly today: () => Date = () => new Date(),
  ) {}

  static async open(factory: IDBFactory, core: Core, today?: () => Date): Promise<BrowserStore> {
    return new BrowserStore(await Shelf.open(factory, core), core, today);
  }

  list(): Promise<Listing> {
    return this.shelf.list();
  }

  get(file: string): Promise<string> {
    return this.shelf.get(file);
  }

  trash(file: string): Promise<string> {
    return this.shelf.trash(file);
  }

  restore(name: string): Promise<string> {
    return this.shelf.restore(name);
  }

  /** Every sit, not the trash, as `sits/<name>` in a zip named for today, as pulse export writes it. */
  async exportAll(): Promise<{ blob: Blob; name: string }> {
    const sits = await this.shelf.every();
    if (sits.length === 0) throw new StoreError('failed', NO_SITS);
    const blob = await writeZip(sits.map((sit) => ({ name: `sits/${sit.file}`, data: sit.bytes })));
    return { blob, name: exportName(this.today()) };
  }

  importFile(file: File): Promise<ImportReport> {
    return importInto(this.shelf, this.core, file);
  }
}

/** `pulse-sits-YYYY-MM-DD.zip` for `day`'s local date. */
export function exportName(day: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `pulse-sits-${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}.zip`;
}
```

**File:** `web/src/store.ts`
```typescript
import type { ImportReport, Listing } from './types';

const EXPORT_NAME = 'pulse-sits.zip';
/** The most pulse open takes in one upload. */
const UPLOAD_LIMIT = 4 * 1024 ** 3;
const TOO_LARGE = 'too large to import here (over 4 GB); use pulse import';
export const GONE = 'That sit isn’t here anymore.';

export interface SessionStore {
  /** Whether sits live in a folder behind `pulse open`, or in this browser. */
  readonly kind: 'folder' | 'browser';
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
  readonly kind = 'folder';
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
    if (file.size > UPLOAD_LIMIT) return { added: [], skipped: 0, invalid: [{ name: file.name, reason: TOO_LARGE }] };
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
      throw new StoreError('missing', GONE);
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

Run: `cd web && npx vitest run src/browser-store.test.ts && npx tsc --noEmit`
Expected: `7 passed`; `tsc` is silent.

- [ ] **Step 5: Check and commit**

Run: `cd web && npx vitest run`
Expected: 196 web tests pass.

```bash
git add web/src/browser-store.ts web/src/browser-store.test.ts web/src/store.ts
git commit -m "Add BrowserStore, the second SessionStore

The page can now be given sits kept in this browser instead of a folder
behind pulse open: the shelf lists, opens, trashes and restores them,
imports follow pulse import's rules, and an export is the zip pulse
export would write, named for today. Each store says which it is, since
the website's first visit and its storage note differ from pulse open's.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 6: Keep sits in the browser when the page has no pulse open key

**Files:**
- Create: `web/src/keeping.ts`, `web/src/keeping.test.ts`
- Modify: `web/src/start.ts` (`chooseStore`, `cantStart` by kind, `cantKeep`), `web/src/start.test.ts`
- Modify: `web/src/main.ts` (the store choice; the note), `web/src/style.css` (`.keep-note`)

**Interfaces:**
- Consumes: `BrowserStore` (Task 5); `readSit`, `analysisVersion` (Task 1).
- Produces: `needsKeepNote(storage: Pick<StorageManager, 'persisted' | 'persist'> | undefined, prefs: Pick<Storage, 'getItem' | 'setItem'>, ask: boolean): Promise<boolean>`; `dismissKeepNote(prefs): void`; `keepNote(onExport: () => void, onDismiss: () => void): HTMLElement`; `chooseStore(token: string | null, browser: () => Promise<SessionStore>): Promise<SessionStore>`; `cantStart(app, err, kind: SessionStore['kind'] = 'folder')`; `cantKeep(app, err)`.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/keeping.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { dismissKeepNote, keepNote, needsKeepNote } from './keeping';

type Answer = boolean | Error;

function browser(persisted: Answer, persist: Answer): { asked: number; storage: Pick<StorageManager, 'persisted' | 'persist'> } {
  const answer = async (value: Answer) => {
    if (value instanceof Error) throw value;
    return value;
  };
  const probe = {
    asked: 0,
    storage: {
      persisted: () => answer(persisted),
      persist: () => {
        probe.asked += 1;
        return answer(persist);
      },
    },
  };
  return probe;
}

function prefs(): Pick<Storage, 'getItem' | 'setItem'> {
  const kept = new Map<string, string>();
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) };
}

describe('keeping sits for good', () => {
  it('asks the browser to keep its storage, and needs no note when it agrees', async () => {
    // #given
    const probe = browser(false, true);
    // #when
    const needed = await needsKeepNote(probe.storage, prefs(), true);
    // #then
    expect([needed, probe.asked]).toEqual([false, 1]);
  });

  it('needs the note when the browser says no', async () => {
    // #given
    const probe = browser(false, false);
    // #when
    const needed = await needsKeepNote(probe.storage, prefs(), true);
    // #then
    expect(needed).toBe(true);
  });

  it('asks nothing more, and needs no note, when the storage is already kept', async () => {
    // #given
    const probe = browser(true, false);
    // #when
    const needed = await needsKeepNote(probe.storage, prefs(), true);
    // #then
    expect([needed, probe.asked]).toEqual([false, 0]);
  });

  it('needs the note when the browser can’t be asked', async () => {
    // #given
    const failing = browser(new Error('not allowed'), new Error('not allowed'));
    // #when
    const needed = [await needsKeepNote(undefined, prefs(), true), await needsKeepNote(failing.storage, prefs(), true)];
    // #then
    expect(needed).toEqual([true, true]);
  });

  it('only asks when told to, as when the page is first drawn', async () => {
    // #given
    const probe = browser(false, true);
    // #when
    const needed = await needsKeepNote(probe.storage, prefs(), false);
    // #then
    expect([needed, probe.asked]).toEqual([true, 0]);
  });

  it('never needs the note again once it is dismissed, though it still asks', async () => {
    // #given
    const probe = browser(false, false);
    const saved = prefs();
    dismissKeepNote(saved);
    // #when
    const needed = await needsKeepNote(probe.storage, saved, true);
    // #then
    expect([needed, probe.asked]).toEqual([false, 1]);
  });

  it('says what may happen, offers the export, and can be dismissed', () => {
    // #given
    const done: string[] = [];
    const note = keepNote(
      () => done.push('export'),
      () => done.push('dismiss'),
    );
    // #when
    const buttons = [...note.querySelectorAll('button')];
    for (const button of buttons) button.click();
    // #then
    expect(note.textContent).toBe(
      'This browser may clear your sits when it runs short of space. Export them now and then to keep a copy. Got it',
    );
    expect(buttons.map((button) => button.textContent)).toEqual(['Export them', 'Got it']);
    expect(done).toEqual(['export', 'dismiss']);
  });
});
```

**File:** `web/src/start.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cantKeep, cantStart, chooseStore } from './start';
import type { SessionStore } from './store';

describe('a dashboard that could not start', () => {
  it('says why and what to try instead of leaving the page blank', () => {
    // #given
    const app = document.createElement('div');
    // #when
    cantStart(app, new TypeError('Failed to fetch'));
    // #then
    expect(app.textContent).toBe(
      "pulse couldn't start in this browser (Failed to fetch). Reload the page, or open the address pulse open printed in another browser.",
    );
  });

  it('says the website couldn’t start without sending anyone to pulse open', () => {
    // #given
    const app = document.createElement('div');
    // #when
    cantStart(app, new TypeError('Failed to fetch'), 'browser');
    // #then
    expect(app.textContent).toBe("pulse couldn't start in this browser (Failed to fetch). Reload the page, or try another browser.");
  });
});

describe('a browser that won’t keep sits', () => {
  it('says so, with the browser’s reason, and what to try', () => {
    // #given
    const app = document.createElement('div');
    // #when
    cantKeep(app, new DOMException('The operation is insecure.', 'SecurityError'));
    // #then
    expect(app.textContent).toBe(
      'pulse can’t keep sits in this browser (The operation is insecure.). It may be blocking sites from storing data: allow it for this site, or try another browser.',
    );
  });
});

describe('the store the page uses', () => {
  it('is pulse open’s folder when the page has its key, and this browser’s storage otherwise', async () => {
    // #given
    const kept = { kind: 'browser' } as SessionStore;
    let opened = 0;
    const browser = async () => {
      opened += 1;
      return kept;
    };
    // #when
    const stores = [await chooseStore('key', browser), await chooseStore(null, browser)];
    // #then
    expect(stores.map((store) => store.kind)).toEqual(['folder', 'browser']);
    expect([stores[1] === kept, opened]).toEqual([true, 1]);
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/keeping.test.ts src/start.test.ts`
Expected: `keeping.test.ts` fails to resolve `./keeping`; in `start.test.ts` the three new tests fail (`cantKeep` and `chooseStore` aren't functions, and the website's start failure still names `pulse open`).

- [ ] **Step 3: Write the note and the store choice**

`needsKeepNote` asks the browser to keep its storage only when told to (after sits are added); on drawing the page it only looks. A dismissed note never comes back, but the browser is still asked. jsdom's `DOMException` isn't an `Error`, though it is in browsers, so `start.ts` reads the message from both.

**File:** `web/src/keeping.ts`
```typescript
import { el } from './dom';

const NOTE_KEY = 'pulse-keep-note';
const DISMISSED = 'dismissed';

type Keeper = Pick<StorageManager, 'persisted' | 'persist'>;
type Prefs = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Whether the note that this browser may clear its sits is needed: when its
 * storage isn't kept for good and the note hasn't been dismissed. With `ask`,
 * as after sits are added, the browser is first asked to keep it for good.
 */
export async function needsKeepNote(storage: Keeper | undefined, prefs: Prefs, ask: boolean): Promise<boolean> {
  let kept: boolean;
  try {
    kept = storage !== undefined && ((await storage.persisted()) || (ask && (await storage.persist())));
  } catch {
    kept = false;
  }
  return !kept && prefs.getItem(NOTE_KEY) !== DISMISSED;
}

export function dismissKeepNote(prefs: Prefs): void {
  prefs.setItem(NOTE_KEY, DISMISSED);
}

/** "This browser may clear your sits…", whose "Export them" starts the export. */
export function keepNote(onExport: () => void, onDismiss: () => void): HTMLElement {
  const exportButton = el('button', { class: 'link', type: 'button' }, 'Export them');
  exportButton.addEventListener('click', onExport);
  const dismiss = el('button', { class: 'link', type: 'button' }, 'Got it');
  dismiss.addEventListener('click', onDismiss);
  return el(
    'aside',
    { class: 'keep-note' },
    'This browser may clear your sits when it runs short of space. ',
    exportButton,
    ' now and then to keep a copy. ',
    dismiss,
  );
}
```

**File:** `web/src/start.ts`
```typescript
import { el, prose } from './dom';
import { FolderStore, type SessionStore } from './store';

/** `pulse open`'s folder when the page has its key; otherwise this browser's own storage. */
export async function chooseStore(token: string | null, browser: () => Promise<SessionStore>): Promise<SessionStore> {
  return token ? new FolderStore(token) : browser();
}

/**
 * Replaces the page with why the dashboard couldn't start. Under `pulse open`
 * the key has left the address bar by then, so another browser needs the
 * address pulse printed.
 */
export function cantStart(app: HTMLElement, err: unknown, kind: SessionStore['kind'] = 'folder'): void {
  const elsewhere =
    kind === 'folder' ? 'open the address `pulse open` printed in another browser' : 'try another browser';
  notice(app, `pulse couldn't start in this browser (${reasonOf(err)}). Reload the page, or ${elsewhere}.`);
}

/** Replaces the page with why this browser won't keep sits. */
export function cantKeep(app: HTMLElement, err: unknown): void {
  notice(
    app,
    `pulse can’t keep sits in this browser (${reasonOf(err)}). It may be blocking sites from storing data: allow it for this site, or try another browser.`,
  );
}

function notice(app: HTMLElement, message: string): void {
  app.replaceChildren(el('p', { class: 'notice' }, ...prose(message)));
}

function reasonOf(err: unknown): string {
  return err instanceof Error || err instanceof DOMException ? err.message : String(err);
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/keeping.test.ts src/start.test.ts`
Expected: `11 passed`.

- [ ] **Step 5: Use the browser store on the page**

`boot` now loads the core before choosing the store, opens `BrowserStore` when there is no token, and says so plainly when IndexedDB won't open. The page remembers whether the note is needed: it looks when the page first draws, and asks after an import adds sits. A boot failure says what to try by which store the page was heading for.

**File:** `web/src/main.ts`
```typescript
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import './style.css';

import { BrowserStore } from './browser-store';
import { el, prose } from './dom';
import { downloadName, type Kind, saveFile, sealPng } from './downloads';
import { LEGEND_FONT, LEGEND_FONT_SIZE } from './legend';
import { prefCookie, readPref } from './prefs';
import { exposureSeals, type Practice, practicePage, practiceRow, practices } from './practices';
import { parseRoute } from './routes';
import { guessHemisphere, type Hemisphere, HEMISPHERE_KEY } from './season';
import { dismissKeepNote, keepNote, needsKeepNote } from './keeping';
import { legendText, metaLine, sitPage } from './sit';
import { cantKeep, cantStart, chooseStore } from './start';
import type { Stretch } from './stretch';
import type { SessionStore } from './store';
import { chosenTheme, otherTheme, PAPER, TEXT, type Theme, THEME_KEY } from './theme';
import { captureToken } from './token';
import { acceptDrops, couldntImport, exportAll, importFiles, type Show, transferControls } from './transfer';
import { type Feedback, trashWithUndo } from './trash';
import type { ImportReport, Listing, Opened } from './types';
import { KeptWall, wallPage } from './wall';
import {
  analysisVersion,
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
  readSit,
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
  /** Whether the home page says this browser may clear its sits. */
  keepNote: boolean;
}

/** The sit on the page, kept so a new theme or stretch never analyzes it again. */
interface OpenedSit {
  file: string;
  session: string;
  opened: Opened;
  reading: string;
  stretch: Stretch | null;
}

/** Where this page's sits live, as far as is known yet; a page that can't start says what to try by it. */
let kind: SessionStore['kind'] = 'browser';

async function boot(): Promise<void> {
  const { token, route } = captureToken(location.hash, localStorage);
  if (token) kind = 'folder';
  if (location.hash !== route) history.replaceState(null, '', route);
  await loadCore();
  let store: SessionStore;
  try {
    store = await chooseStore(token, () => BrowserStore.open(indexedDB, { readSit, analysisVersion }));
  } catch (err) {
    cantKeep(document.getElementById('app')!, err);
    return;
  }
  const system = matchMedia('(prefers-color-scheme: dark)');
  const saved = readPref(document.cookie, HEMISPHERE_KEY);
  const page: Page = {
    store,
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
    keepNote: store.kind === 'browser' && (await needsKeepNote(navigator.storage, localStorage, false)),
  };
  document.documentElement.dataset.theme = page.theme;
  addEventListener('hashchange', () => void render(page));
  acceptDrops(window, (files, folders) => {
    if (parseRoute(location.hash).page === 'wall') void importInto(page, files, folders);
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
  const note = keepNoteFor(page, listing);
  return { element: el('div', { class: 'home' }, problems, note, row.element, wall, controls), paint: row.paint };
}

/** The note that this browser may clear its sits, while there are sits to lose and it hasn't been dismissed. */
function keepNoteFor(page: Page, listing: Listing): HTMLElement | null {
  if (!page.keepNote || listing.sits.length === 0) return null;
  const note = keepNote(
    () => void exportAll(page.store, saveFile, progress),
    () => {
      dismissKeepNote(localStorage);
      page.keepNote = false;
      note.remove();
    },
  );
  return note;
}

/** Imports the files, then draws the home page again from a fresh listing. */
async function importInto(page: Page, files: File[], folders: string[] = []): Promise<void> {
  const totals = await importFiles(page.store, files, progress, folders);
  page.importProblems = totals.invalid;
  if (totals.added > 0 && page.store.kind === 'browser') {
    page.keepNote = await needsKeepNote(navigator.storage, localStorage, true);
  }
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

boot().catch((err) => cantStart(document.getElementById('app')!, err, kind));
```

In `web/src/style.css`, add after the `.import-problems` rule:

```css
.keep-note {
  margin: 16px 0 8px;
  color: var(--quiet);
  font-size: 13px;
}

.keep-note button.link {
  padding: 0;
}
```

- [ ] **Step 6: Check and commit**

Run: `cd web && npx tsc --noEmit && npx vitest run`
Expected: `tsc` is silent; 206 web tests pass.

```bash
git add web/src/keeping.ts web/src/keeping.test.ts web/src/start.ts web/src/start.test.ts web/src/main.ts web/src/style.css
git commit -m "Keep sits in the browser when the page has no pulse open key

The website and the dev server now use the browser store. Adding sits
asks the browser to keep its storage for good; if it won't, a note above
the wall suggests exporting now and then, until dismissed. A browser
that refuses storage, or a website that can't start, says so without
sending anyone to pulse open.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 7: Explain how to read a seal, and say pulse is not a medical device

**Files:**
- Create: `web/src/key.ts`, `web/src/key.test.ts`, `web/src/colophon.ts`, `web/src/colophon.test.ts`
- Modify: `web/src/closely.ts` (`ringMinutes`), `web/src/sit.ts` (the key under the note), `web/src/pages.test.ts`
- Modify: `web/src/main.ts` (the footer), `web/src/style.css` (`footer p`, `.seal-key`)

**Interfaces:**
- Consumes: `Opened` and its `Reading` (3b); `SENTENCES` in `closely.ts`.
- Produces: `ringMinutes(ringSecs: number): string` in `closely.ts`; from `key.ts`: `interface Marks { ringSecs; rings: number | null; breath; heart; inStep; settled; moved; practice: string | null }`, `EVERY_MARK`, `marksOf(opened: Opened): Marks`, `keyLines(marks: Marks): KeyLine[]` (`{ glyph, text }`), `sealKey(lines: KeyLine[], title: string): HTMLElement` (a folded `details.seal-key`); `colophon(): HTMLElement`.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/key.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { EVERY_MARK, keyLines, type Marks, marksOf, sealKey } from './key';
import type { Opened } from './types';

const SIT: Marks = {
  ringSecs: 300,
  rings: 9,
  breath: true,
  heart: true,
  inStep: true,
  settled: true,
  moved: true,
  practice: 'metta',
};

function texts(marks: Marks): string[] {
  return keyLines(marks).map((line) => line.text);
}

describe('the seal key', () => {
  it('gives every line on the first visit', () => {
    // #given
    const marks = EVERY_MARK;
    // #when
    const lines = texts(marks);
    // #then
    expect(lines).toEqual([
      'A ring for every five minutes, from the outside in.',
      'A dash for every in-breath; the gap after it is the out-breath.',
      'Heavier rings where your heart beat faster.',
      'Bold where your heart and breath moved together.',
      'A line where your heart settled.',
      'A dot where you moved.',
      'The gap is where the hour hand was when you began. The ink is your practice’s color.',
    ]);
  });

  it('counts a sit’s own rings, in words, at their own length', () => {
    // #given
    const sits = [SIT, { ...SIT, rings: 1 }, { ...SIT, ringSecs: 600, rings: 7 }, { ...SIT, ringSecs: 2700, rings: 12 }];
    // #when
    const first = sits.map((marks) => texts(marks)[0]);
    // #then
    expect(first).toEqual([
      'A ring for every five minutes, from the outside in: nine here.',
      'A ring for every five minutes, from the outside in: one here.',
      'A ring for every ten minutes, from the outside in: seven here.',
      'A ring for every 45 minutes, from the outside in: twelve here.',
    ]);
  });

  it('names the sit’s practice in its last line', () => {
    // #given
    const marks = SIT;
    // #when
    const last = texts(marks).at(-1);
    // #then
    expect(last).toBe('The gap is where the hour hand was when you began. The ink is metta’s color.');
  });

  it('leaves out marks the sit doesn’t have', () => {
    // #given
    const quiet = { ...SIT, inStep: false, settled: false, moved: false };
    // #when
    const lines = texts(quiet);
    // #then
    expect(lines).toEqual([
      'A ring for every five minutes, from the outside in: nine here.',
      'A dash for every in-breath; the gap after it is the out-breath.',
      'Heavier rings where your heart beat faster.',
      'The gap is where the hour hand was when you began. The ink is metta’s color.',
    ]);
  });

  it('says a seal without breath is drawn in solid rings of the heart', () => {
    // #given
    const heartOnly = { ...SIT, breath: false, inStep: false };
    // #when
    const lines = texts(heartOnly);
    // #then
    expect(lines.slice(1, 3)).toEqual([
      'No breath was recorded, so each ring is a solid line, heavier where your heart beat faster.',
      'A line where your heart settled.',
    ]);
  });

  it('gives a breath seal without heartbeats no line about weight', () => {
    // #given
    const breathOnly = { ...SIT, heart: false, inStep: false, settled: false };
    // #when
    const lines = texts(breathOnly);
    // #then
    expect(lines.slice(1, 3)).toEqual([
      'A dash for every in-breath; the gap after it is the out-breath.',
      'A dot where you moved.',
    ]);
  });

  it('says a seal with neither heart nor breath is only outlines', () => {
    // #given
    const empty = { ...SIT, breath: false, heart: false, inStep: false, settled: false, moved: false };
    // #when
    const lines = texts(empty);
    // #then
    expect(lines.slice(1)).toEqual([
      'No heartbeat or breath was recorded, so only the rings’ outlines are drawn.',
      'The gap is where the hour hand was when you began. The ink is metta’s color.',
    ]);
  });

  it('reads the marks from an opened sit', () => {
    // #given
    const opened = {
      summary: { practice: 'zazen' },
      rings: [{}, {}, {}, {}],
      reading: { ringSecs: 300, breaths: [{}], beats: [{}], inStep: [], settling: null, movements: [[3, 4]] },
    } as unknown as Opened;
    // #when
    const marks = marksOf(opened);
    // #then
    expect(marks).toEqual({
      ringSecs: 300,
      rings: 4,
      breath: true,
      heart: true,
      inStep: false,
      settled: false,
      moved: true,
      practice: 'zazen',
    });
  });

  it('folds the lines away under its title, each beside its mark', () => {
    // #given
    const lines = keyLines(SIT);
    // #when
    const key = sealKey(lines, 'How to read this seal');
    // #then
    expect(key.tagName).toBe('DETAILS');
    expect(key.hasAttribute('open')).toBe(false);
    expect(key.querySelector('summary')?.textContent).toBe('How to read this seal');
    expect([...key.querySelectorAll('li')].map((item) => [item.querySelector('svg') !== null, item.textContent])).toEqual(
      lines.map((line) => [true, line.text]),
    );
  });
});
```

**File:** `web/src/colophon.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { colophon } from './colophon';

describe('the colophon', () => {
  it('says pulse is not a medical device and links to its source', () => {
    // #given
    const line = colophon();
    // #when
    const link = line.querySelector('a');
    // #then
    expect(line.textContent).toBe('pulse is not a medical device · source');
    expect(link?.getAttribute('href')).toBe('https://github.com/walktalkmeditate/pilgrim-pulse');
  });
});
```

In `web/src/pages.test.ts`, the sit fixture's reading gains the fields the key reads. Replace:

```typescript
    reading: { duration: 600, ringSecs: 600, heart: [], breath: [], breaths: [], settling: null },
```

with:

```typescript
    reading: {
      duration: 600,
      ringSecs: 600,
      heart: [],
      breath: [],
      breaths: [],
      beats: [],
      inStep: [],
      movements: [],
      settling: null,
    },
```

and in "shows on the sit page, its legend, and its details as text, never as markup", add after the `.cover text` assertion:

```typescript
    expect(page.querySelector('.note + .seal-key summary')?.textContent).toBe('How to read this seal');
    expect(page.querySelector('.seal-key li:last-child')?.textContent).toContain(`${MARKUP}’s color`);
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/key.test.ts src/colophon.test.ts src/pages.test.ts`
Expected: `key.test.ts` and `colophon.test.ts` fail to resolve `./key` and `./colophon`; the sit page test fails: no `.note + .seal-key`.

- [ ] **Step 3: Write the key and the colophon**

The key describes and never grades. On a sit page it lists only the marks the seal has, read from the opened sit: breath dashes when breaths were found, weight only with heartbeats too, solid rings for a heart-only seal, outlines for neither, bold, the settling line and dots only when present.

**File:** `web/src/key.ts`
```typescript
import { ringMinutes } from './closely';
import { el } from './dom';
import type { Opened } from './types';

const SVG = 'http://www.w3.org/2000/svg';
const COUNTS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const GLYPH_WIDTH = 18;
const GLYPH_HEIGHT = 14;

/** What a seal shows, which decides the lines of its key. */
export interface Marks {
  ringSecs: number;
  /** How many rings the seal has; none on the first visit, where the key is general. */
  rings: number | null;
  breath: boolean;
  heart: boolean;
  inStep: boolean;
  settled: boolean;
  moved: boolean;
  /** The sit's practice; none on the first visit. */
  practice: string | null;
}

export const EVERY_MARK: Marks = {
  ringSecs: 300,
  rings: null,
  breath: true,
  heart: true,
  inStep: true,
  settled: true,
  moved: true,
  practice: null,
};

export type Glyph = 'ring' | 'dash' | 'weight' | 'solid' | 'outline' | 'bold' | 'settle' | 'dot' | 'gap';

export interface KeyLine {
  glyph: Glyph;
  text: string;
}

export function marksOf(opened: Opened): Marks {
  const { reading } = opened;
  return {
    ringSecs: reading.ringSecs,
    rings: opened.rings.length,
    breath: reading.breaths.length > 0,
    heart: reading.beats.length > 0,
    inStep: reading.inStep.length > 0,
    settled: reading.settling !== null,
    moved: reading.movements.length > 0,
    practice: opened.summary.practice,
  };
}

/** How to read a seal with these marks: a line for each mark it has, describing and never grading. */
export function keyLines(marks: Marks): KeyLine[] {
  const count = marks.rings === null ? '' : `: ${COUNTS[marks.rings - 1] ?? marks.rings} here`;
  const lines: KeyLine[] = [
    { glyph: 'ring', text: `A ring for every ${ringMinutes(marks.ringSecs)} minutes, from the outside in${count}.` },
  ];
  if (marks.breath) {
    lines.push({ glyph: 'dash', text: 'A dash for every in-breath; the gap after it is the out-breath.' });
    if (marks.heart) lines.push({ glyph: 'weight', text: 'Heavier rings where your heart beat faster.' });
  } else if (marks.heart) {
    lines.push({
      glyph: 'solid',
      text: 'No breath was recorded, so each ring is a solid line, heavier where your heart beat faster.',
    });
  } else {
    lines.push({ glyph: 'outline', text: 'No heartbeat or breath was recorded, so only the rings’ outlines are drawn.' });
  }
  if (marks.inStep) lines.push({ glyph: 'bold', text: 'Bold where your heart and breath moved together.' });
  if (marks.settled) lines.push({ glyph: 'settle', text: 'A line where your heart settled.' });
  if (marks.moved) lines.push({ glyph: 'dot', text: 'A dot where you moved.' });
  const ink = marks.practice === null ? 'your practice’s' : `${marks.practice}’s`;
  lines.push({ glyph: 'gap', text: `The gap is where the hour hand was when you began. The ink is ${ink} color.` });
  return lines;
}

/** The key folded under `title`, each line beside a small drawing of its mark. */
export function sealKey(lines: KeyLine[], title: string): HTMLElement {
  const list = el('ul', {});
  for (const line of lines) list.append(el('li', {}, glyph(line.glyph), line.text));
  return el('details', { class: 'seal-key' }, el('summary', {}, title), list);
}

function glyph(kind: Glyph): SVGElement {
  const svg = shape('svg', {
    width: String(GLYPH_WIDTH),
    height: String(GLYPH_HEIGHT),
    viewBox: `0 0 ${GLYPH_WIDTH} ${GLYPH_HEIGHT}`,
    'aria-hidden': 'true',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-linecap': 'round',
  });
  const line = (y: number, width: number) =>
    shape('line', { x1: '3', y1: String(y), x2: '15', y2: String(y), 'stroke-width': String(width) });
  const parts: Record<Glyph, SVGElement[]> = {
    ring: [shape('circle', { cx: '9', cy: '7', r: '6', 'stroke-width': '1' })],
    dash: [line(7, 1.2)],
    weight: [line(4, 0.8), line(10, 2.4)],
    solid: [shape('path', { d: 'M3 11 A7 7 0 0 1 15 11', 'stroke-width': '2' })],
    outline: [shape('circle', { cx: '9', cy: '7', r: '6', 'stroke-width': '0.6', 'stroke-opacity': '0.5' })],
    bold: [line(7, 3.2)],
    settle: [shape('line', { x1: '9', y1: '1', x2: '9', y2: '13', 'stroke-width': '1' })],
    dot: [shape('circle', { cx: '9', cy: '7', r: '2', fill: 'currentColor', stroke: 'none' })],
    gap: [shape('path', { d: 'M5 11.5 A6 6 0 1 1 13 11.5', 'stroke-width': '1' })],
  };
  svg.append(...parts[kind]);
  return svg;
}

function shape(tag: string, attributes: Record<string, string>): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node as SVGElement;
}
```

**File:** `web/src/colophon.ts`
```typescript
import { el } from './dom';

const SOURCE = 'https://github.com/walktalkmeditate/pilgrim-pulse';

/** "pulse is not a medical device · source", at the foot of every page. */
export function colophon(): HTMLElement {
  return el('p', { class: 'colophon' }, 'pulse is not a medical device · ', el('a', { href: SOURCE }, 'source'));
}
```

In `web/src/closely.ts`, replace:

```typescript
export const SENTENCES = {
  stretches: (ringSecs: number) =>
    `Each ring is ${MINUTE_WORDS[ringSecs / 60] ?? String(ringSecs / 60)} minutes of the sit; choose one to look closer.`,
```

with:

```typescript
/** A ring's length in minutes, in words where the ring sentence and the key can say it: "five", "ten"… */
export function ringMinutes(ringSecs: number): string {
  return MINUTE_WORDS[ringSecs / 60] ?? String(ringSecs / 60);
}

export const SENTENCES = {
  stretches: (ringSecs: number) => `Each ring is ${ringMinutes(ringSecs)} minutes of the sit; choose one to look closer.`,
```

- [ ] **Step 4: Put the key under the note, and the colophon in the footer**

In `web/src/sit.ts`, add `import { keyLines, marksOf, sealKey } from './key';` below `import type { Kind } from './downloads';`, and in `sitPage` add the key right after the note:

```typescript
    seal.caption.note ? el('p', { class: 'note' }, seal.caption.note) : null,
    sealKey(keyLines(marksOf(opened)), 'How to read this seal'),
    section,
```

In `web/src/main.ts`, add `import { colophon } from './colophon';` below `import { BrowserStore } from './browser-store';`, and in `footer` replace:

```typescript
  return el('footer', {}, `Seasons follow the ${page.hemisphere}ern hemisphere · `, flip);
```

with:

```typescript
  return el('footer', {}, el('p', {}, `Seasons follow the ${page.hemisphere}ern hemisphere · `, flip), colophon());
```

In `web/src/style.css`, add after the `footer` rule:

```css
footer p {
  margin: 4px 0;
}

.seal-key {
  max-width: 420px;
  margin: 4px auto 12px;
  color: var(--quiet);
  font-size: 13px;
  text-align: left;
}

.seal-key summary {
  cursor: pointer;
  text-align: center;
}

.seal-key ul {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
}

.seal-key li {
  display: grid;
  grid-template-columns: 18px 1fr;
  gap: 10px;
  align-items: center;
  margin: 6px 0;
  color: var(--ink);
}
```

- [ ] **Step 5: Run them and watch them pass**

Run: `cd web && npx vitest run src/key.test.ts src/colophon.test.ts src/pages.test.ts && npx tsc --noEmit`
Expected: all pass (9, 1 and the page tests); `tsc` is silent.

- [ ] **Step 6: Check and commit**

Run: `cd web && npx vitest run`
Expected: 216 web tests pass.

```bash
git add web/src/key.ts web/src/key.test.ts web/src/colophon.ts web/src/colophon.test.ts web/src/closely.ts web/src/sit.ts web/src/pages.test.ts web/src/main.ts web/src/style.css
git commit -m "Explain how to read a seal, and say pulse is not a medical device

Nothing said what a seal's weight, bold dashes, settling line, dots or
gap mean. Each sit page now folds a key under its note, listing only the
marks that sit has, with its own ring count and practice; the first
visit will show the same key whole. Every page's footer says pulse is
not a medical device and links to its source.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 8: Greet a first visit to the website with an example seal

**Files:**
- Create: `web/src/first-visit.ts`, `web/src/first-visit.test.ts`
- Modify: `web/src/transfer.ts` (`importButton`, shared), `web/src/main.ts` (the first visit on an empty browser store), `web/src/style.css` (`.first-visit`, `.first-seal`, `button.begin`)

**Interfaces:**
- Consumes: `EVERY_MARK`, `keyLines`, `sealKey` (Task 7); `exampleSeal`, `sealPicture` (Task 1, 3b).
- Produces: `importButton(label: string, className: string, onImport: (files: File[]) => void): HTMLElement[]` (the button and its hidden picker); `firstVisit(sealSvg: string, onImport: (files: File[]) => void): HTMLElement`.

- [ ] **Step 1: Write the failing tests**

**File:** `web/src/first-visit.test.ts`
```typescript
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { firstVisit } from './first-visit';

const SEAL = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g stroke="#7a5c36"></g></svg>';

function visit(picked: string[][] = []): HTMLElement {
  return firstVisit(SEAL, (files) => void picked.push(files.map((file) => file.name)));
}

describe('the first visit', () => {
  it('shows an example seal, says what pulse does, and that nothing leaves the browser', () => {
    // #given
    const page = visit();
    // #when
    const seal = page.querySelector('.first-seal');
    const paragraphs = [...page.querySelectorAll('p')].map((p) => p.textContent);
    // #then
    expect([seal?.getAttribute('role'), seal?.getAttribute('aria-label'), seal?.querySelector('svg') !== null]).toEqual([
      'img',
      'An example seal',
      true,
    ]);
    expect(page.querySelector('h1')?.textContent).toBe('Every sit leaves a seal.');
    expect(paragraphs).toEqual([
      'pulse listens to a Polar H10 strap while you meditate, then draws what your heart and breath did. Nothing is scored and nothing is better than anything else.',
      'Import sits',
      'Recording in your terminal? Bring your sits here with pulse export.',
      'Your sits stay in this browser; nothing is uploaded.',
    ]);
    expect(page.querySelector('code')?.textContent).toBe('pulse export');
  });

  it('unfolds the whole key under “How to read a seal”', () => {
    // #given
    const page = visit();
    // #when
    const key = page.querySelector('details.seal-key');
    // #then
    expect(key?.querySelector('summary')?.textContent).toBe('How to read a seal');
    expect(key?.querySelectorAll('li')).toHaveLength(7);
    expect(key?.querySelector('li')?.textContent).toBe('A ring for every five minutes, from the outside in.');
  });

  it('imports the zips and session files picked', () => {
    // #given
    const picked: string[][] = [];
    const page = visit(picked);
    const input = page.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File([''], 'pulse-sits.zip')] });
    // #when
    input.dispatchEvent(new Event('change'));
    // #then
    expect(picked).toEqual([['pulse-sits.zip']]);
    expect(page.querySelector('button.begin')?.textContent).toBe('Import sits');
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd web && npx vitest run src/first-visit.test.ts`
Expected: the suite fails to resolve `./first-visit`.

- [ ] **Step 3: Share the import picker, and write the first visit**

**File:** `web/src/transfer.ts`
```typescript
import { el } from './dom';
import type { SessionStore } from './store';
import type { ImportReport } from './types';

const ACCEPT = '.zip,.json,application/zip,application/json';
const FOLDER = 'a folder; drop the zip, or the sits inside it';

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
 * and is said plainly; what was done before it stays. Folders can't be sent:
 * each is listed with what to drop instead.
 */
export async function importFiles(
  store: Pick<SessionStore, 'importFile'>,
  files: File[],
  show: Show,
  folders: string[] = [],
): Promise<ImportTotals> {
  const totals: ImportTotals = { added: 0, skipped: 0, invalid: folders.map((name) => ({ name, reason: FOLDER })) };
  if (files.length > 0) show(`Importing ${files.length} ${files.length === 1 ? 'file' : 'files'}…`, true);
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

/**
 * Files dropped on `target` go to `onDrop` instead of being opened by the
 * browser, with the folders among them named apart.
 */
export function acceptDrops(target: EventTarget, onDrop: (files: File[], folders: string[]) => void): void {
  target.addEventListener('dragover', (event) => {
    if ((event as DragEvent).dataTransfer?.types.includes('Files')) event.preventDefault();
  });
  target.addEventListener('drop', (event) => {
    const transfer = (event as DragEvent).dataTransfer;
    if (!transfer || transfer.files.length === 0) return;
    event.preventDefault();
    const files: File[] = [];
    const folders: string[] = [];
    for (const item of transfer.items) {
      const entry = item.webkitGetAsEntry();
      const file = item.getAsFile();
      if (entry?.isDirectory) folders.push(entry.name);
      else if (file) files.push(file);
    }
    onDrop(files, folders);
  });
}

/** "export all sits · import sits", the second opening a picker for zips and session files. */
export function transferControls(onExport: () => void, onImport: (files: File[]) => void): HTMLElement {
  const exportButton = el('button', { class: 'link', type: 'button' }, 'export all sits');
  exportButton.addEventListener('click', onExport);
  return el('p', { class: 'transfer' }, exportButton, ' · ', ...importButton('import sits', 'link', onImport));
}

/** A button that opens a picker for zips and session files, several at once, and the picker. */
export function importButton(label: string, className: string, onImport: (files: File[]) => void): HTMLElement[] {
  const picker = el('input', { type: 'file', accept: ACCEPT, hidden: '' });
  picker.multiple = true;
  picker.addEventListener('change', () => {
    const files = [...(picker.files ?? [])];
    picker.value = '';
    if (files.length > 0) onImport(files);
  });
  const button = el('button', { class: className, type: 'button' }, label);
  button.addEventListener('click', () => picker.click());
  return [button, picker];
}
```

**File:** `web/src/first-visit.ts`
```typescript
import { el, picture, prose } from './dom';
import { EVERY_MARK, keyLines, sealKey } from './key';
import { importButton } from './transfer';

/**
 * The website's home page before this browser holds any sits: an example
 * seal, what pulse does, how to read a seal, and the way in.
 */
export function firstVisit(sealSvg: string, onImport: (files: File[]) => void): HTMLElement {
  const seal = picture(sealSvg, 'first-seal');
  seal.setAttribute('role', 'img');
  seal.setAttribute('aria-label', 'An example seal');
  return el(
    'section',
    { class: 'first-visit' },
    seal,
    el('h1', {}, 'Every sit leaves a seal.'),
    el(
      'p',
      {},
      'pulse listens to a Polar H10 strap while you meditate, then draws what your heart and breath did. Nothing is scored and nothing is better than anything else.',
    ),
    sealKey(keyLines(EVERY_MARK), 'How to read a seal'),
    el('p', { class: 'actions' }, ...importButton('Import sits', 'begin', onImport)),
    el('p', {}, ...prose('Recording in your terminal? Bring your sits here with `pulse export`.')),
    el('p', { class: 'small' }, 'Your sits stay in this browser; nothing is uploaded.'),
  );
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: `cd web && npx vitest run src/first-visit.test.ts src/transfer.test.ts && npx tsc --noEmit`
Expected: all pass; `tsc` is silent.

- [ ] **Step 5: Show it when this browser holds no sits**

In `web/src/main.ts`, add `import { firstVisit } from './first-visit';` below the `downloads` import, add `exampleSeal,` to the `./wasm` import list after `cloudPicture,`, and make `home` begin:

```typescript
function home(page: Page, listing: Listing): { element: HTMLElement; paint: () => void } {
  const problems = couldntImport(page.importProblems);
  if (page.store.kind === 'browser' && listing.sits.length === 0 && listing.problems.length === 0) {
    page.importProblems = [];
    const welcome = firstVisit(sealPicture(exampleSeal(), page.theme), (files) => void importInto(page, files));
    return { element: el('div', { class: 'home' }, problems, welcome), paint: () => {} };
  }
  const row = practiceRow(practices(listing), (practice) => practiceCanvas(page, practice, ROW_SEAL_PX));
```

removing the later `const problems = couldntImport(page.importProblems);` line, so `home` reads the import problems once. `pulse open`'s empty wall stays as it was.

In `web/src/style.css`, add before the `.keep-note` rule:

```css
.first-visit {
  max-width: 560px;
  margin: 24px auto 0;
  text-align: center;
}

.first-seal {
  width: 100%;
  max-width: 280px;
  margin: 0 auto;
}

.first-visit h1 {
  font-family: var(--display);
  font-weight: 400;
  font-size: 32px;
  margin: 16px 0 8px;
}

.first-visit p {
  font-size: 15px;
  line-height: 1.55;
  margin: 10px 0;
}

.first-visit .small {
  color: var(--quiet);
  font-size: 13px;
}

button.begin {
  background: var(--ink);
  border: 1px solid var(--ink);
  border-radius: 3px;
  color: var(--paper);
  cursor: pointer;
  font: inherit;
  padding: 8px 18px;
}

```

- [ ] **Step 6: Check and commit**

Run: `cd web && npx tsc --noEmit && npx vitest run`
Expected: `tsc` is silent; 219 web tests pass.

```bash
git add web/src/first-visit.ts web/src/first-visit.test.ts web/src/transfer.ts web/src/main.ts web/src/style.css
git commit -m "Greet a first visit to the website with an example seal

A browser with no sits showed the CLI's empty wall. It now shows an
example seal drawn by the core, what pulse does, the whole key folded
under \"How to read a seal\", Import sits, a line for CLI users, and
that sits stay in the browser. pulse open's empty wall is unchanged.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 9: Make the site ready for GitHub Pages, without going live

**Files:**
- Modify: `web/index.html` (the `<meta>` content policy), `tests/open.rs`
- Create: `.github/workflows/pages.yml`
- Modify: `.github/workflows/ci.yml` (a web job), `IMPLEMENTATION_PLAN.md` (launch steps under 4b)

**Interfaces:**
- Consumes: `pulse::open::CSP`.

- [ ] **Step 1: Write the failing test**

In `tests/open.rs`, add above `every_response_is_locked_down_and_grants_no_cross_site_access`:

```rust
#[test]
fn the_page_carries_the_servers_policy_for_hosts_that_send_no_headers() {
    let page =
        fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("web/index.html")).unwrap();
    let without_framing = CSP
        .strip_suffix("; frame-ancestors 'none'")
        .expect("the policy ends with frame-ancestors");
    let meta =
        format!(r#"<meta http-equiv="Content-Security-Policy" content="{without_framing}" />"#);
    assert!(page.contains(&meta), "{page}");
}
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cargo test --test open the_page_carries`
Expected: FAIL: the assertion prints `web/index.html`, which has no such `<meta>`.

- [ ] **Step 3: Carry the policy in the page**

GitHub Pages can't send headers. A `<meta>` policy can't carry `frame-ancestors`; everything else is the server's, so under `pulse open` the two agree.

**File:** `web/index.html`
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="referrer" content="no-referrer" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'" />
    <title>pulse</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

Run: `cargo test --test open`
Expected: `14 passed`.

- [ ] **Step 4: Add the Pages workflow and the CI web job**

**File:** `.github/workflows/pages.yml`
```yaml
name: pages

# Builds the site and deploys it to GitHub Pages. Until the launch after Stage
# 4b it runs only when started by hand: Pages is off until then, and without
# its custom domain the site would sit under /pilgrim-pulse/, where its root
# paths break. The custom domain (pulse.pilgrimapp.org) is set in the
# repository's Pages settings, not by a committed CNAME, which Actions deploys
# ignore.
on:
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: dtolnay/rust-toolchain@master
        with:
          toolchain: 1.99.1
          targets: wasm32-unknown-unknown
      # The wasm-bindgen CLI must match the library pinned in crates/pulse-wasm/Cargo.toml.
      - uses: actions/cache@v6
        with:
          path: target/tools
          key: wasm-bindgen-cli-0.2.130
      - run: test -x target/tools/bin/wasm-bindgen || cargo install wasm-bindgen-cli --version 0.2.130 --locked --root target/tools
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: npm
          cache-dependency-path: web/package-lock.json
      - run: npm ci
        working-directory: web
      - run: npm run build
        working-directory: web
      - uses: actions/upload-pages-artifact@v5
        with:
          path: web/dist

  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v5
```

**File:** `.github/workflows/ci.yml`
```yaml
name: ci

on:
  push:
    branches: [main]
  pull_request:

jobs:
  gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: dtolnay/rust-toolchain@master
        with:
          toolchain: 1.99.1
          components: rustfmt, clippy
      - name: Install Linux Bluetooth and audio headers
        run: sudo apt-get update && sudo apt-get install -y libdbus-1-dev libasound2-dev pkg-config
      - run: cargo fmt --all --check
      - run: cargo clippy --workspace --all-targets -- -D warnings
      - run: cargo test --workspace --locked

  macos:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v6
      - uses: dtolnay/rust-toolchain@master
        with:
          toolchain: 1.99.1
      - run: cargo test --workspace --locked

  wasm:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: dtolnay/rust-toolchain@master
        with:
          toolchain: 1.99.1
          targets: wasm32-unknown-unknown
      - run: cargo build --locked -p pilgrim-pulse-core --target wasm32-unknown-unknown

  web:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: dtolnay/rust-toolchain@master
        with:
          toolchain: 1.99.1
          targets: wasm32-unknown-unknown
      # The wasm-bindgen CLI must match the library pinned in crates/pulse-wasm/Cargo.toml.
      - uses: actions/cache@v6
        with:
          path: target/tools
          key: wasm-bindgen-cli-0.2.130
      - run: test -x target/tools/bin/wasm-bindgen || cargo install wasm-bindgen-cli --version 0.2.130 --locked --root target/tools
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: npm
          cache-dependency-path: web/package-lock.json
      - run: npm ci
        working-directory: web
      - run: npm run build
        working-directory: web
      - run: npm test
        working-directory: web
```

Run: `for f in .github/workflows/pages.yml .github/workflows/ci.yml; do ruby -e 'require "yaml"; d = YAML.load_file(ARGV[0]); puts "#{ARGV[0]}: #{d["jobs"].keys.join(", ")}"' "$f"; done`
Expected: `pages.yml: build, deploy` and `ci.yml: gate, macos, wasm, web`. (Any YAML parser will do; the workflows run only once the repository is on GitHub.)

- [ ] **Step 5: Write down the launch**

In `IMPLEMENTATION_PLAN.md`, under `## Stage 4b: Record`, add after its `**Status**: Not Started` line:

```markdown
**Launch** (by the author, once 4b is done):
1. Create `walktalkmeditate/pilgrim-pulse` on GitHub and push `main`.
2. In the repository's Settings → Pages, set the source to GitHub Actions and the custom domain to `pulse.pilgrimapp.org`.
3. Add a DNS CNAME record from `pulse` to `walktalkmeditate.github.io`.
4. Once GitHub has issued the certificate, turn on "Enforce HTTPS".
5. Let `.github/workflows/pages.yml` run on every push to `main` (4b adds `push: branches: [main]` beside `workflow_dispatch`), and run it once.
```

- [ ] **Step 6: Check and commit**

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && (cd web && npm run build && npx vitest run)`
Expected: 525 Rust tests pass; clippy exits 0; the WASM, the type check and the Vite build succeed, and `web/dist/index.html` carries the policy; 219 web tests pass.

```bash
git add web/index.html tests/open.rs .github/workflows/pages.yml .github/workflows/ci.yml IMPLEMENTATION_PLAN.md
git commit -m "Make the site ready for GitHub Pages, without going live

Pages can't send headers, so the page carries pulse open's content
policy itself, less frame-ancestors, which a meta policy can't hold; a
test keeps the two the same. A Pages workflow builds and deploys the
site when started by hand, until the launch after Stage 4b, whose steps
are now in the plan. CI gains a web job: the WASM, the type check, the
Vite build and the web tests.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 10: Look at the whole stage, and mark it done

**Files:**
- Modify: `IMPLEMENTATION_PLAN.md` (Stage 4a's plan and status)

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Build the site and pulse**

Run: `(cd web && npm run build) && cargo build --release`
Expected: `web/dist` is rebuilt; pulse builds and embeds it.

- [ ] **Step 2: Make 60 simulated sits in folder A and export them through the CLI**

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

Run: `cargo run --release -- "$SCRATCH/a/data/pulse/simulated/sits"` in that crate, with `$SCRATCH` your scratch folder; then, with `XDG_DATA_HOME=$SCRATCH/a/data XDG_CONFIG_HOME=$SCRATCH/a/config HOME=$SCRATCH/a/home`, `<repository>/target/release/pulse export --simulated --to $SCRATCH/from-cli.zip`
Expected: 60 `.pulse.json` files; `exported 60 sits to from-cli.zip (47 MB)`.

- [ ] **Step 3: Move them through the built site**

Run: `cd web && npx vite preview --port 4173 --strictPort` (leave it running), and open `http://localhost:4173/` in a browser profile with no data for that address (headless Chrome driven over the DevTools protocol works).
Expected, in light and dark:

- The first visit: the example seal, `Every sit leaves a seal.`, the sentence, `How to read a seal` (folded; it unfolds seven lines, each beside its mark), `Import sits`, `Recording in your terminal? Bring your sits here with pulse export.` with the command as code, and `Your sits stay in this browser; nothing is uploaded.` The footer's second line: `pulse is not a medical device · source`.
- `Import sits`, choosing `$SCRATCH/from-cli.zip`: `Importing 1 file…`, then (within a minute) `Added 60 sits`. The wall shows 60 sits. Unless the browser keeps the site's storage for good (headless Chrome doesn't), the note sits above the wall: `This browser may clear your sits when it runs short of space. Export them now and then to keep a copy. Got it`.
- A sit's page: `How to read this seal` under the note, unfolding only that sit's marks, with `four here` on a 20-minute sit and the practice named in the last line. `delete this sit…` returns to the wall with `moved to trash · undo`; `undo` brings it back.
- `seal as PNG`, `with its words` and `session file` download; `export all sits` shows `Gathering your sits…`, then `Downloaded pulse-sits-<today>.zip`. No content-policy violation is reported in the console.
- `Got it` removes the note, and it stays gone after a reload.

Stop the preview server.

- [ ] **Step 4: Bring them back through the CLI into folder B, and compare**

With `XDG_DATA_HOME=$SCRATCH/b/data XDG_CONFIG_HOME=$SCRATCH/b/config HOME=$SCRATCH/b/home`:

Run: `<repository>/target/release/pulse import --simulated <the downloaded pulse-sits-<today>.zip>`, then the same again, then `diff -r -x index.json $SCRATCH/a/data/pulse/simulated/sits $SCRATCH/b/data/pulse/simulated/sits && echo same`
Expected: `added 60 sits`; then `nothing new to add · 60 were already here`; then `same`.

- [ ] **Step 5: Look at pulse open with folder B**

With the `b` variables, run `<repository>/target/release/pulse open --simulated --no-browser` and open the address it prints.
Expected: the wall of 60 sits, as before 4a: no first visit and no storage note. Sit pages carry `How to read this seal`; the footer carries the colophon. Close it with ctrl-c.

- [ ] **Step 6: Mark the stage**

In `IMPLEMENTATION_PLAN.md`, under `## Stage 4a: Keep`, replace:

```markdown
**Status**: In Progress (spec written)
```

with:

```markdown
**Plan**: `docs/superpowers/plans/2026-12-20-pulse-stage-4a-keep.md`
**Status**: Complete (checked on simulated sits: CLI → built site → CLI byte for byte, and the first visit, key, trash and note in headless Chrome; a real browser's storage prompt, Safari, and real sits still to try)
```

- [ ] **Step 7: Check and commit**

Run: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && (cd web && npx vitest run && npx tsc --noEmit)`
Expected: 525 Rust tests and 219 web tests pass; clippy exits 0.

```bash
git add IMPLEMENTATION_PLAN.md
git commit -m "Mark Stage 4a done

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

