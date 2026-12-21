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

mod live;

pub use live::{Simulated, Sitting, assemble_journal, read_journal};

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
