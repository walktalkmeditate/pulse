//! The dashboard's way into pulse's core: JSON strings in, JSON or SVG strings
//! out. Each export wraps a plain function, so native tests can drive the
//! same code the browser runs.

use pulse_core::analysis::summary::{Row, Summary, rows};
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::palette::Theme;
use pulse_core::seal::{Legend, Seal, SealInput};
use pulse_core::session::Session;
use pulse_core::svg;
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct Opened {
    summary: Summary,
    rows: Vec<Row>,
    seal: Seal,
    legend: Legend,
}

#[wasm_bindgen(js_name = openSit)]
pub fn open_sit(session_json: &str) -> Result<String, JsError> {
    open(session_json).map_err(|err| JsError::new(&err))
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

pub fn open(session_json: &str) -> Result<String, String> {
    let session = Session::from_json(session_json.as_bytes()).map_err(|err| err.to_string())?;
    let analysis = analyze(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let summary = Summary::new(&session, analysis.measures, session_duration(&session));
    let opened = Opened {
        rows: rows(&summary),
        legend: seal.legend(),
        summary,
        seal,
    };
    serde_json::to_string(&opened).map_err(|err| err.to_string())
}

pub fn seal_picture(seal_json: &str, theme: &str) -> Result<String, String> {
    let theme = match theme {
        "light" => Theme::Light,
        "dark" => Theme::Dark,
        other => return Err(format!("unknown theme {other:?}; use light or dark")),
    };
    Ok(svg::seal(&read_seal(seal_json)?, theme))
}

pub fn plotter(seal_json: &str) -> Result<String, String> {
    Ok(svg::plotter(&read_seal(seal_json)?))
}

pub fn hanko(seal_json: &str) -> Result<String, String> {
    Ok(svg::hanko(&read_seal(seal_json)?))
}

fn read_seal(seal_json: &str) -> Result<Seal, String> {
    serde_json::from_str(seal_json).map_err(|err| format!("couldn't read the seal: {err}"))
}
