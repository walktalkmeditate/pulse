use std::fmt;
use std::path::{Component, Path, PathBuf};

const APP: &str = "pulse";

#[derive(Debug)]
pub enum PathError {
    NotAbsolute(PathBuf),
    Traversal(PathBuf),
    Symlink(PathBuf),
    NoHome,
}

impl fmt::Display for PathError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            PathError::NotAbsolute(p) => write!(f, "directory is not absolute: {}", p.display()),
            PathError::Traversal(p) => {
                write!(f, "directory traverses parent directories: {}", p.display())
            }
            PathError::Symlink(p) => write!(f, "directory is a symlink: {}", p.display()),
            PathError::NoHome => write!(f, "could not determine a home directory"),
        }
    }
}

impl std::error::Error for PathError {}

pub fn validate_base_dir(dir: &Path) -> Result<(), PathError> {
    if !dir.is_absolute() {
        return Err(PathError::NotAbsolute(dir.to_path_buf()));
    }
    if dir.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(PathError::Traversal(dir.to_path_buf()));
    }
    if let Ok(meta) = std::fs::symlink_metadata(dir)
        && meta.file_type().is_symlink()
    {
        return Err(PathError::Symlink(dir.to_path_buf()));
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Layout {
    pub config_file: PathBuf,
    pub state_file: PathBuf,
    pub sits: PathBuf,
    pub trash: PathBuf,
    pub journal: PathBuf,
    pub raw: PathBuf,
    pub logs: PathBuf,
    pub marks: PathBuf,
}

impl Layout {
    pub fn new(config_dir: &Path, data_dir: &Path) -> Layout {
        Layout {
            config_file: config_dir.join("config.toml"),
            state_file: data_dir.join("state.toml"),
            sits: data_dir.join("sits"),
            trash: data_dir.join("trash"),
            journal: data_dir.join("journal"),
            raw: data_dir.join("raw"),
            logs: data_dir.join("logs"),
            marks: data_dir.join("marks"),
        }
    }

    pub fn system() -> Result<Layout, PathError> {
        Ok(Layout::new(&config_dir()?, &data_dir()?))
    }

    pub fn simulated(&self) -> Layout {
        let root = self
            .sits
            .parent()
            .expect("sits lives inside the data directory")
            .join("simulated");
        Layout {
            config_file: self.config_file.clone(),
            state_file: self.state_file.clone(),
            sits: root.join("sits"),
            trash: root.join("trash"),
            journal: root.join("journal"),
            raw: root.join("raw"),
            logs: root.join("logs"),
            marks: root.join("marks"),
        }
    }
}

pub fn config_dir() -> Result<PathBuf, PathError> {
    resolve("XDG_CONFIG_HOME", ".config", |dirs| {
        dirs.config_dir().to_path_buf()
    })
}

pub fn data_dir() -> Result<PathBuf, PathError> {
    resolve("XDG_DATA_HOME", ".local/share", |dirs| {
        dirs.data_dir().to_path_buf()
    })
}

fn resolve(
    env_var: &str,
    home_subdir: &str,
    native: impl Fn(&directories::ProjectDirs) -> PathBuf,
) -> Result<PathBuf, PathError> {
    if let Some(base) = base_from_env(env_var) {
        validate_base_dir(&base)?;
        return Ok(base.join(APP));
    }
    if let Some(dir) = home_based(home_subdir) {
        return Ok(dir);
    }
    let dirs = directories::ProjectDirs::from("", "", APP).ok_or(PathError::NoHome)?;
    Ok(native(&dirs))
}

#[cfg(unix)]
fn home_based(subdir: &str) -> Option<PathBuf> {
    let mut dir = directories::BaseDirs::new()?.home_dir().to_path_buf();
    for part in subdir.split('/') {
        dir.push(part);
    }
    dir.push(APP);
    Some(dir)
}

#[cfg(not(unix))]
fn home_based(_subdir: &str) -> Option<PathBuf> {
    None
}

fn base_from_env(env_var: &str) -> Option<PathBuf> {
    std::env::var_os(env_var)
        .map(PathBuf::from)
        .filter(|p| !p.as_os_str().is_empty())
}
