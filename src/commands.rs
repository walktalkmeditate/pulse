use std::fs;
use std::io::{self, IsTerminal, Write};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, bail};
use chrono::{DateTime, SecondsFormat};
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
use crate::config::{State, load_config, load_state, resolve_sit, save_state};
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
use crate::teach;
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
    if args.teach {
        println!(
            "teaching pulse your breath: press Space as each in-breath begins, at least 8 times"
        );
    }
    let link = if args.simulate {
        println!("starting a simulated strap…");
        simulated::connect(seed())
    } else {
        println!(
            "looking for {}…",
            state.device.as_deref().unwrap_or("your heart rate strap")
        );
        let link = ble::connect(state.device.as_deref()).await?;
        if state.remember(&link.info.name) {
            save_state(&layout.state_file, &state)?;
        }
        link
    };
    if args.teach && !link.info.has_pmd {
        bail!(
            "{} doesn't sense the chest's motion, so it can't learn your breath; teaching needs a Polar H10",
            link.info.name
        );
    }
    let bell = make_bell(settings.bell);
    let caps = Caps::detect(&SystemEnv);
    let marks = (args.mark_breaths || args.teach).then(|| layout.marks.join(format!("{id}.jsonl")));
    let inhale = if args.simulate { None } else { state.inhale };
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
        marks: marks.clone(),
        inhale,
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
            if args.teach {
                report_teaching(&saved, marks.as_deref(), &layout, &mut state)?;
            }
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
    state.remember(&names[chosen]);
    save_state(&layout.state_file, &state)?;
    println!("pulse will use {} from now on.", names[chosen]);
    Ok(())
}

pub fn recovery_prompt(practice: &str, started_at: &str) -> String {
    let when = DateTime::parse_from_rfc3339(started_at).map_or_else(
        |_| started_at.to_string(),
        |t| t.format("%A %-d %B, %-I:%M %P").to_string(),
    );
    format!(
        "found an unfinished {practice} sit from {when}. recover it? [Y]es / [d]iscard / [l]ater: "
    )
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
        let prompt = recovery_prompt(&header.practice, &header.started_at);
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

fn report_teaching(
    saved: &Path,
    marks: Option<&Path>,
    layout: &Layout,
    state: &mut State,
) -> Result<()> {
    let taught = match marks {
        Some(marks) if marks.exists() => teach::teach(saved, marks, &layout.sits, state)?,
        _ => None,
    };
    match taught {
        Some(taught) => {
            save_state(&layout.state_file, state)?;
            println!(
                "pulse learned which way you breathe in from {} marked breaths, and reads your sits with it from now on",
                taught.marks
            );
            match taught.earlier_sits {
                0 => {}
                1 => println!("it reads your one earlier sit from this strap with it too"),
                n => println!("it reads your {n} earlier sits from this strap with it too"),
            }
            for problem in &taught.unwritten {
                eprintln!("pulse: couldn't add it to an earlier sit: {problem}");
            }
        }
        None => println!(
            "pulse couldn't learn which way you breathe in: mark at least 8 in-breaths with Space, as each begins"
        ),
    }
    Ok(())
}
