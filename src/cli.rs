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
    /// Mark each in-breath with Space, for tuning breath detection against.
    #[arg(long, hide = true)]
    pub mark_breaths: bool,
    /// Teach pulse which way you breathe in: press Space as each in-breath begins.
    #[arg(long, conflicts_with = "simulate")]
    pub teach: bool,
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
