//! What the terminal can show, read from an injected environment so detection
//! is testable without touching the real one. Ported from meditate-cli.

use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Graphics {
    Kitty,
    ITerm2,
    Braille,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ColorDepth {
    Truecolor,
    Ansi256,
    Ansi16,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Caps {
    pub graphics: Graphics,
    pub color: ColorDepth,
    pub reduce_motion: bool,
}

pub trait Env {
    fn get(&self, key: &str) -> Option<String>;

    fn has(&self, key: &str) -> bool {
        self.get(key).is_some()
    }
}

pub struct SystemEnv;

impl Env for SystemEnv {
    fn get(&self, key: &str) -> Option<String> {
        std::env::var(key).ok()
    }
}

#[derive(Default)]
pub struct MapEnv(HashMap<String, String>);

impl MapEnv {
    pub fn new(pairs: &[(&str, &str)]) -> MapEnv {
        MapEnv(
            pairs
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
        )
    }
}

impl Env for MapEnv {
    fn get(&self, key: &str) -> Option<String> {
        self.0.get(key).cloned()
    }
}

impl Caps {
    pub fn detect(env: &impl Env) -> Caps {
        Caps {
            graphics: graphics(env),
            color: color(env),
            reduce_motion: matches!(env.get("REDUCE_MOTION").as_deref(), Some(v) if !v.is_empty() && v != "0"),
        }
    }
}

fn graphics(env: &impl Env) -> Graphics {
    let term = env.get("TERM").unwrap_or_default();
    let program = env.get("TERM_PROGRAM").unwrap_or_default();
    let multiplexed = env.has("TMUX")
        || env.has("STY")
        || env.has("ZELLIJ")
        || term.starts_with("tmux")
        || term.starts_with("screen");
    if multiplexed {
        return Graphics::Braille;
    }
    match program.as_str() {
        "ghostty" | "WezTerm" | "kitty" => Graphics::Kitty,
        "iTerm.app" => Graphics::ITerm2,
        "" if term == "xterm-kitty"
            || term == "xterm-ghostty"
            || env.has("KITTY_WINDOW_ID")
            || env.has("GHOSTTY_RESOURCES_DIR") =>
        {
            Graphics::Kitty
        }
        _ => Graphics::Braille,
    }
}

fn color(env: &impl Env) -> ColorDepth {
    if env.has("NO_COLOR") {
        return ColorDepth::None;
    }
    let term = env.get("TERM").unwrap_or_default();
    if term.is_empty() || term == "dumb" {
        return ColorDepth::None;
    }
    if matches!(env.get("COLORTERM").as_deref(), Some("truecolor" | "24bit")) {
        return ColorDepth::Truecolor;
    }
    if term.contains("256color") {
        return ColorDepth::Ansi256;
    }
    ColorDepth::Ansi16
}
