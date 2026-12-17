use std::fs;
use std::io;
use std::path::Path;

use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};

use crate::cli::{BellMode, Scene, SitArgs};

pub const DEFAULT_PRACTICE: &str = "breath";
const MINUTES_RANGE: std::ops::RangeInclusive<u32> = 1..=600;

#[derive(Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Config {
    pub scene: Option<Scene>,
    pub bell: Option<BellMode>,
    pub minutes: Option<u32>,
    pub dot: Option<bool>,
}

#[derive(Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct State {
    pub device: Option<String>,
    pub last_practice: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SitSettings {
    pub practice: String,
    pub minutes: Option<u32>,
    pub scene: Scene,
    pub bell: BellMode,
    pub dot: bool,
}

pub fn load_config(path: &Path) -> Result<Config> {
    read_toml(path)
}

pub fn load_state(path: &Path) -> Result<State> {
    read_toml(path)
}

pub fn save_state(path: &Path, state: &State) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .with_context(|| format!("couldn't create {}", parent.display()))?;
    }
    let text = toml::to_string(state).context("couldn't serialize state")?;
    let temp = path.with_extension("toml.tmp");
    fs::write(&temp, text).with_context(|| format!("couldn't write {}", temp.display()))?;
    fs::rename(&temp, path).with_context(|| format!("couldn't replace {}", path.display()))
}

pub fn resolve_sit(args: &SitArgs, config: &Config, state: &State) -> Result<SitSettings> {
    let practice = args
        .practice
        .clone()
        .or_else(|| state.last_practice.clone())
        .unwrap_or_else(|| DEFAULT_PRACTICE.to_string())
        .trim()
        .to_string();
    if practice.is_empty() {
        bail!("--practice can't be empty");
    }
    let minutes = args.minutes.or(config.minutes);
    if let Some(m) = minutes
        && !MINUTES_RANGE.contains(&m)
    {
        bail!("minutes must be between 1 and 600, got {m}");
    }
    Ok(SitSettings {
        practice,
        minutes,
        scene: args.scene.or(config.scene).unwrap_or(Scene::Darkroom),
        bell: args.bell.or(config.bell).unwrap_or(BellMode::Plain),
        dot: config.dot.unwrap_or(true),
    })
}

fn read_toml<T: for<'de> Deserialize<'de> + Default>(path: &Path) -> Result<T> {
    match fs::read_to_string(path) {
        Ok(text) => {
            toml::from_str(&text).with_context(|| format!("couldn't read {}", path.display()))
        }
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(T::default()),
        Err(err) => Err(err).with_context(|| format!("couldn't read {}", path.display())),
    }
}
