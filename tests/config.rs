use std::fs;

use pulse::cli::{BellMode, Scene, SitArgs};
use pulse::config::{
    Config, DEFAULT_PRACTICE, State, load_config, load_state, resolve_sit, save_state,
};
use tempfile::tempdir;

#[test]
fn flags_override_config_and_state() {
    let args = SitArgs {
        practice: Some("zazen".into()),
        minutes: Some(10),
        bell: Some(BellMode::Off),
        ..SitArgs::default()
    };
    let config = Config {
        minutes: Some(20),
        bell: Some(BellMode::Plain),
        ..Config::default()
    };
    let state = State {
        last_practice: Some("metta".into()),
        ..State::default()
    };
    let settings = resolve_sit(&args, &config, &state).unwrap();
    assert_eq!(settings.practice, "zazen");
    assert_eq!(settings.minutes, Some(10));
    assert_eq!(settings.bell, BellMode::Off);
}

#[test]
fn practice_falls_back_to_the_last_one_used_then_breath() {
    let remembered = State {
        last_practice: Some("metta".into()),
        ..State::default()
    };
    assert_eq!(
        resolve_sit(&SitArgs::default(), &Config::default(), &remembered)
            .unwrap()
            .practice,
        "metta"
    );
    assert_eq!(
        resolve_sit(&SitArgs::default(), &Config::default(), &State::default())
            .unwrap()
            .practice,
        DEFAULT_PRACTICE
    );
}

#[test]
fn defaults_to_the_corona_a_plain_bell_and_the_dot() {
    let settings = resolve_sit(&SitArgs::default(), &Config::default(), &State::default()).unwrap();
    assert_eq!(settings.scene, Scene::Corona);
    assert_eq!(settings.bell, BellMode::Plain);
    assert_eq!(settings.minutes, None);
    assert!(settings.dot);
}

#[test]
fn rejects_a_blank_practice() {
    let args = SitArgs {
        practice: Some("   ".into()),
        ..SitArgs::default()
    };
    assert!(resolve_sit(&args, &Config::default(), &State::default()).is_err());
}

#[test]
fn rejects_out_of_range_minutes_in_the_config() {
    let config = Config {
        minutes: Some(0),
        ..Config::default()
    };
    assert!(resolve_sit(&SitArgs::default(), &config, &State::default()).is_err());
}

#[test]
fn missing_files_load_as_defaults() {
    let dir = tempdir().unwrap();
    assert_eq!(
        load_config(&dir.path().join("config.toml")).unwrap(),
        Config::default()
    );
    assert_eq!(
        load_state(&dir.path().join("state.toml")).unwrap(),
        State::default()
    );
}

#[test]
fn reads_a_config_file() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("config.toml");
    fs::write(
        &path,
        "scene = \"darkroom\"\nbell = \"off\"\nminutes = 20\ndot = false\n",
    )
    .unwrap();
    assert_eq!(
        load_config(&path).unwrap(),
        Config {
            scene: Some(Scene::Darkroom),
            bell: Some(BellMode::Off),
            minutes: Some(20),
            dot: Some(false),
        }
    );
}

#[test]
fn an_unknown_config_key_names_the_file() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("config.toml");
    fs::write(&path, "colour = \"blue\"\n").unwrap();
    let err = load_config(&path).unwrap_err();
    assert!(format!("{err:#}").contains("config.toml"));
}

#[test]
fn state_round_trips() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("nested/state.toml");
    let state = State {
        device: Some("Polar H10 A1B2C3D4".into()),
        last_practice: Some("metta".into()),
        inhale: Some([-0.1, -0.4, -0.9]),
    };
    save_state(&path, &state).unwrap();
    assert_eq!(load_state(&path).unwrap(), state);
}

#[test]
fn remembering_another_strap_forgets_the_in_breath_taught_with_the_last() {
    let mut state = State {
        device: Some("Polar H10 A1B2C3D4".into()),
        last_practice: None,
        inhale: Some([-0.1, -0.4, -0.9]),
    };
    assert!(state.remember("Polar H10 E5F6A7B8"));
    assert_eq!(state.device.as_deref(), Some("Polar H10 E5F6A7B8"));
    assert_eq!(state.inhale, None);
}

#[test]
fn remembering_the_same_strap_keeps_its_in_breath() {
    let mut state = State {
        device: Some("Polar H10 A1B2C3D4".into()),
        last_practice: None,
        inhale: Some([-0.1, -0.4, -0.9]),
    };
    assert!(!state.remember("Polar H10 A1B2C3D4"));
    assert_eq!(state.inhale, Some([-0.1, -0.4, -0.9]));
}

#[test]
fn a_state_from_before_teaching_loads_without_a_direction() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("state.toml");
    fs::write(
        &path,
        "device = \"Polar H10 A1B2C3D4\"\nlast_practice = \"metta\"\n",
    )
    .unwrap();
    assert_eq!(load_state(&path).unwrap().inhale, None);
}
