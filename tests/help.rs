use btleplug::api::CentralState;
use pulse::ble::{pick_index, rescans_on, should_log_failure};
use pulse::help::{backend, not_found, permission_denied, terminal_app};

#[test]
fn names_the_terminal_app_from_term_program() {
    assert_eq!(terminal_app(Some("Apple_Terminal")), "Terminal");
    assert_eq!(terminal_app(Some("iTerm.app")), "iTerm2");
    assert_eq!(terminal_app(Some("ghostty")), "Ghostty");
    assert_eq!(terminal_app(Some("WezTerm")), "WezTerm");
    assert_eq!(terminal_app(None), "your terminal app");
}

#[test]
fn the_permission_message_says_exactly_where_to_go() {
    let message = permission_denied("Ghostty");
    assert!(message.contains("System Settings → Privacy & Security → Bluetooth"));
    assert!(message.contains("add Ghostty"));
}

#[test]
fn not_found_suggests_damp_skin_contact_and_other_apps() {
    let message = not_found(None);
    assert!(message.contains("damp"));
    assert!(message.contains("Polar Beat"));
}

#[test]
fn not_found_for_a_remembered_strap_points_to_pulse_devices() {
    let message = not_found(Some("Polar H10 A1B2C3D4"));
    assert!(message.contains("Polar H10 A1B2C3D4"));
    assert!(message.contains("pulse devices"));
}

#[test]
fn backend_errors_on_linux_point_to_bluez() {
    assert!(backend("linux", "dbus failed").contains("systemctl status bluetooth"));
    assert_eq!(backend("macos", "oops"), "Bluetooth error: oops");
}

#[test]
fn picks_the_remembered_strap_by_exact_name() {
    let names = ["TICKR 1234", "Polar H10 A1B2C3D4"];
    assert_eq!(pick_index(&names, Some("Polar H10 A1B2C3D4")), Some(1));
    assert_eq!(pick_index(&names, Some("Polar H10 FFFFFFFF")), None);
}

#[test]
fn without_a_remembered_strap_prefers_an_h10() {
    assert_eq!(
        pick_index(&["TICKR 1234", "Polar H10 A1B2C3D4"], None),
        Some(1)
    );
    assert_eq!(pick_index(&["TICKR 1234"], None), Some(0));
    assert_eq!(pick_index(&[], None), None);
}

#[test]
fn reconnect_failures_are_logged_first_then_about_once_a_minute() {
    let logged: Vec<u32> = (1..=65).filter(|&n| should_log_failure(n)).collect();
    assert_eq!(logged, vec![1, 30, 60]);
}

#[test]
fn bluetooth_coming_back_on_scans_again_for_a_dropped_strap() {
    assert!(rescans_on(&CentralState::PoweredOn, false));
}

#[test]
fn bluetooth_changes_leave_a_connected_strap_alone() {
    assert!(!rescans_on(&CentralState::PoweredOn, true));
    assert!(!rescans_on(&CentralState::PoweredOff, false));
}
