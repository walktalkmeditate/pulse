use std::path::Path;

use pulse::paths::{Layout, PathError, validate_base_dir};
use tempfile::tempdir;

#[test]
fn the_layout_places_everything_under_the_two_roots() {
    let layout = Layout::new(Path::new("/c/pulse"), Path::new("/d/pulse"));
    assert_eq!(layout.config_file, Path::new("/c/pulse/config.toml"));
    assert_eq!(layout.state_file, Path::new("/d/pulse/state.toml"));
    assert_eq!(layout.sits, Path::new("/d/pulse/sits"));
    assert_eq!(layout.journal, Path::new("/d/pulse/journal"));
    assert_eq!(layout.raw, Path::new("/d/pulse/raw"));
    assert_eq!(layout.logs, Path::new("/d/pulse/logs"));
    assert_eq!(layout.marks, Path::new("/d/pulse/marks"));
}

#[test]
fn rejects_a_relative_base_dir() {
    assert!(matches!(
        validate_base_dir(Path::new("relative/dir")),
        Err(PathError::NotAbsolute(_))
    ));
}

#[test]
fn rejects_a_base_dir_that_climbs_out() {
    let climbing = std::env::temp_dir().join("..").join("etc");
    assert!(matches!(
        validate_base_dir(&climbing),
        Err(PathError::Traversal(_))
    ));
}

#[cfg(unix)]
#[test]
fn rejects_a_symlinked_base_dir() {
    let dir = tempdir().unwrap();
    let target = dir.path().join("real");
    std::fs::create_dir(&target).unwrap();
    let link = dir.path().join("link");
    std::os::unix::fs::symlink(&target, &link).unwrap();
    assert!(matches!(
        validate_base_dir(&link),
        Err(PathError::Symlink(_))
    ));
}

#[test]
fn accepts_a_plain_absolute_dir() {
    let dir = tempdir().unwrap();
    assert!(validate_base_dir(dir.path()).is_ok());
}

#[test]
fn simulated_sits_live_in_their_own_folder() {
    let layout = Layout::new(Path::new("/c/pulse"), Path::new("/d/pulse")).simulated();
    assert_eq!(layout.sits, Path::new("/d/pulse/simulated/sits"));
    assert_eq!(layout.journal, Path::new("/d/pulse/simulated/journal"));
    assert_eq!(layout.raw, Path::new("/d/pulse/simulated/raw"));
    assert_eq!(layout.logs, Path::new("/d/pulse/simulated/logs"));
    assert_eq!(layout.marks, Path::new("/d/pulse/simulated/marks"));
    assert_eq!(layout.config_file, Path::new("/c/pulse/config.toml"));
    assert_eq!(layout.state_file, Path::new("/d/pulse/state.toml"));
}
