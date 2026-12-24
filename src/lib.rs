#[cfg(feature = "audio")]
pub mod audio;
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
pub mod marks;
pub mod note;
pub mod open;
pub mod painter;
pub mod paths;
pub mod report;
pub mod simulated;
pub mod sit;
pub mod store;
pub mod teach;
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
