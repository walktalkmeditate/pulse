pub const NO_ADAPTER: &str = "no Bluetooth adapter found.";
pub const POWERED_OFF: &str = "Bluetooth is off. Turn it on and try again.";

pub fn terminal_app(term_program: Option<&str>) -> &'static str {
    match term_program {
        Some("Apple_Terminal") => "Terminal",
        Some("iTerm.app") => "iTerm2",
        Some("ghostty") => "Ghostty",
        Some("WezTerm") => "WezTerm",
        Some("vscode") => "Visual Studio Code",
        Some("WarpTerminal") => "Warp",
        _ => "your terminal app",
    }
}

pub fn permission_denied(terminal: &str) -> String {
    format!(
        "{terminal} doesn't have Bluetooth permission.\nOpen System Settings → Privacy & Security → Bluetooth, add {terminal}, then run pulse again."
    )
}

pub fn not_found(wanted: Option<&str>) -> String {
    match wanted {
        Some(name) => format!(
            "couldn't find {name}. Is it on and damp? The H10 only wakes up on skin contact.\nIf another app (Polar Beat, a watch) is connected to it, close that app. To use a different strap, run `pulse devices`."
        ),
        None => "couldn't find a heart rate strap. Is it on and damp? The H10 only wakes up on skin contact.\nIf another app (Polar Beat, a watch) is connected to it, close that app and try again.".to_string(),
    }
}

pub fn not_a_heart_rate_strap(name: &str) -> String {
    format!("{name} doesn't offer a heart rate service, so pulse can't record from it.")
}

pub fn backend(os: &str, detail: &str) -> String {
    if os == "linux" {
        format!(
            "couldn't talk to BlueZ ({detail}).\nCheck that the bluetooth service is running (systemctl status bluetooth) and that your user may use it."
        )
    } else {
        format!("Bluetooth error: {detail}")
    }
}
